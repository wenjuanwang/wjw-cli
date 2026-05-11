import { resolveAuthToken } from "../token.js";
import { buildSignedQueryParams, requestSignedParams, type SignInput } from "../sign.js";
import { joinUrl, requestText, urlEncodeForm } from "../http/request.js";
import type { WjwConfig } from "../config.js";
import {
  ensureCustomAttrShowSeqOn,
  ensureQuestionStructMongoId,
  normalizeQuestionListForCreate,
  normalizeQuestionStructForUpstream,
  PROJECT_TYPE_MAP,
} from "./normalize.js";
import {
  narrowProjectStructureData,
  narrowOptsHasAny,
  coerceStructureNarrowOpts,
  type ProjectStructureNarrowOpts,
} from "./structure-narrow.js";

export type JsonObject = Record<string, unknown>;

export type ApiContext = { cfg: WjwConfig; userTempToken: string };

function log(cfg: WjwConfig, ...args: unknown[]): void {
  if (cfg.httpLogEnabled) console.error("[wjw]", ...args);
}

function extractDataWithStatus(payload: JsonObject, errorPrefix: string): JsonObject {
  if (payload.status_code !== 1) {
    const errCode = payload.err_code ?? "unknown_err_code";
    const errMsg = payload.err_msg ?? "unknown error";
    throw new Error(`${errorPrefix} business error: ${String(errCode)} ${String(errMsg)}`);
  }
  const data = payload.data;
  if (data && typeof data === "object" && !Array.isArray(data)) return data as JsonObject;
  return {};
}

function extractPayloadWithStatus(payload: JsonObject, errorPrefix: string): JsonObject {
  if (payload.status_code !== 1) {
    const errCode = payload.err_code ?? "unknown_err_code";
    const errMsg = payload.err_msg ?? "unknown error";
    throw new Error(`${errorPrefix} business error: ${String(errCode)} ${String(errMsg)}`);
  }
  return payload;
}

function parseJson(text: string, label: string): JsonObject {
  try {
    const v = JSON.parse(text) as unknown;
    if (v && typeof v === "object" && !Array.isArray(v)) return v as JsonObject;
    throw new Error("not an object");
  } catch {
    throw new Error(`${label}: invalid JSON`);
  }
}

function sleep(ms: number): Promise<void> {
  return new Promise((r) => setTimeout(r, ms));
}

function toPublicUrl(cfg: WjwConfig, url: string): string {
  if (!url) return "";
  const siteBase = cfg.baseUrl.replace(/\/+$/, "");
  if (!siteBase) return url;
  try {
    const source = new URL(url);
    const target = new URL(siteBase.startsWith("http") ? siteBase : `https://${siteBase}`);
    if (!source.hostname || !target.hostname) return url;
    return `${target.protocol}//${target.host}${source.pathname}${source.search}${source.hash}`;
  } catch {
    return url;
  }
}

async function requestUpstream(
  ctx: ApiContext,
  init: {
    method: "GET" | "POST";
    path: string;
    params?: SignInput;
    formBody?: SignInput;
    timeoutMs?: number;
  },
): Promise<JsonObject> {
  const authToken = await resolveAuthToken(ctx.userTempToken, ctx.cfg);
  const base = ctx.cfg.baseUrl.replace(/\/+$/, "") + "/";
  const path = init.path.replace(/^\/+/, "");
  const urlBase = joinUrl(base, path);

  let urlStr: string;
  let body: string | undefined;
  const headers: Record<string, string> = {
    Accept: "application/json",
    "Content-Type": "application/x-www-form-urlencoded; charset=UTF-8",
    Authorization: `Bearer ${authToken}`,
  };

  if (init.method === "GET") {
    const finalParams = await buildSignedQueryParams(ctx.cfg, { ...(init.params ?? {}) });
    urlStr = `${urlBase}?${urlEncodeForm(finalParams)}`;
    body = undefined;
  } else {
    urlStr = urlBase;
    const signSource: SignInput = { ...(init.formBody ?? {}), ...(init.params ?? {}) };
    const signedParams = await buildSignedQueryParams(ctx.cfg, signSource);
    body = urlEncodeForm(signedParams);
  }

  log(ctx.cfg, init.method, urlStr);
  const res = await requestText(urlStr, { method: init.method, headers, body, cfg: ctx.cfg, timeoutMs: init.timeoutMs });
  if (res.status < 200 || res.status >= 300) {
    throw new Error(`Upstream HTTPError ${res.status}: ${res.body}`);
  }
  return parseJson(res.body, "upstream");
}

async function requestUpstreamJson(
  ctx: ApiContext,
  init: {
    method: "GET" | "POST";
    path: string;
    jsonBody?: JsonObject;
    params?: SignInput;
    authToken?: string;
    timeoutMs?: number;
  },
): Promise<JsonObject> {
  const authToken = init.authToken ?? (await resolveAuthToken(ctx.userTempToken, ctx.cfg));
  const base = ctx.cfg.baseUrl.replace(/\/+$/, "") + "/";
  const path = init.path.replace(/^\/+/, "");
  let urlStr = joinUrl(base, path);
  if (init.params && Object.keys(init.params).length > 0) {
    const flat: Record<string, string> = {};
    for (const [k, v] of Object.entries(init.params)) {
      flat[k] = String(v ?? "");
    }
    const q = urlEncodeForm(flat);
    urlStr += urlStr.includes("?") ? `&${q}` : `?${q}`;
  }
  const body = JSON.stringify(init.jsonBody ?? {});
  const headers: Record<string, string> = {
    Accept: "application/json",
    "Content-Type": "application/json",
    Authorization: `Bearer ${authToken}`,
  };

  const res = await requestText(urlStr, { method: init.method, headers, body, cfg: ctx.cfg, timeoutMs: init.timeoutMs });
  if (res.status < 200 || res.status >= 300) {
    throw new Error(`Upstream HTTPError ${res.status}: ${res.body}`);
  }
  return parseJson(res.body, "upstream json");
}

/** 仅含 appkey、web_site、timestamp、signature，供拼到 JSON 类请求的 query 上（与 generate_sign 代签结果一致）。 */
async function signatureQueryParams(cfg: WjwConfig, params: SignInput): Promise<Record<string, string>> {
  return requestSignedParams(cfg, params, true);
}

/** 业务 query + 代签四元组，用于 GET 报表等「整段已签 URL」（对齐 wenjuan-survey `buildSignedUrl`）。 */
async function buildSignedActionUrl(cfg: WjwConfig, path: string, params?: SignInput): Promise<string> {
  const base = cfg.baseUrl.replace(/\/+$/, "") + "/";
  const p = path.replace(/^\/+/, "");
  const url = joinUrl(base, p);
  const business: SignInput = { ...(params ?? {}) };
  const signed = await signatureQueryParams(cfg, business);
  const merged: Record<string, string> = {};
  for (const [k, v] of Object.entries(business)) merged[k] = String(v ?? "");
  for (const [k, v] of Object.entries(signed)) merged[k] = v;
  const q = urlEncodeForm(merged);
  return `${url}${url.includes("?") ? "&" : "?"}${q}`;
}

async function requestSignedUrlGet(ctx: ApiContext, url: string, timeoutMs = 20000): Promise<JsonObject> {
  const authToken = await resolveAuthToken(ctx.userTempToken, ctx.cfg);
  const headers: Record<string, string> = {
    Accept: "application/json",
    "Content-Type": "application/json",
    Authorization: `Bearer ${authToken}`,
  };
  const res = await requestText(url, { method: "GET", headers, cfg: ctx.cfg, timeoutMs });
  if (res.status < 200 || res.status >= 300) throw new Error(`Upstream HTTPError ${res.status}: ${res.body}`);
  return parseJson(res.body, "signed GET");
}

async function requestSignedUrlPostForm(
  ctx: ApiContext,
  url: string,
  formBody: SignInput | undefined,
  timeoutMs = 20000,
): Promise<JsonObject> {
  const authToken = await resolveAuthToken(ctx.userTempToken, ctx.cfg);
  const encoded = urlEncodeForm(
    Object.fromEntries(
      Object.entries(formBody ?? {}).map(([k, v]) => [k, String(v ?? "")]),
    ),
  );
  const headers: Record<string, string> = {
    Accept: "application/json",
    "Content-Type": "application/x-www-form-urlencoded; charset=UTF-8",
    Authorization: `Bearer ${authToken}`,
  };
  const res = await requestText(url, { method: "POST", headers, body: encoded, cfg: ctx.cfg, timeoutMs });
  if (res.status < 200 || res.status >= 300) throw new Error(`Upstream HTTPError ${res.status}: ${res.body}`);
  return parseJson(res.body, "signed POST");
}

async function archiveProjectUntilSuccess(ctx: ApiContext, projectId: string): Promise<void> {
  const archiveUrl = await buildSignedActionUrl(ctx.cfg, ctx.cfg.archiveProjectApiPath, { pid: projectId });
  const maxAttempts = 120;
  for (let attempt = 1; attempt <= maxAttempts; attempt++) {
    const payload = await requestSignedUrlPostForm(ctx, archiveUrl, { is_merge: "0" }, 30000);
    const status = String(payload.status ?? "");
    const result = String(payload.result ?? "");
    if (status === "200" && result === "Success") {
      log(ctx.cfg, "project archive success", projectId, attempt);
      return;
    }
    if (status === "200" && result === "Doing") {
      await sleep(2500);
      continue;
    }
    const message = String(payload.message ?? payload.err_msg ?? "archive failed");
    throw new Error(`Archive project failed: ${message}`);
  }
  throw new Error("Archive project timeout: still Doing");
}

async function ensureReadyForEdit(ctx: ApiContext, projectId: string): Promise<void> {
  if (!projectId) throw new Error("Missing project_id");
  const structure = await fetchProjectStructure(ctx, projectId);
  const status = String(structure.status ?? "");
  const projStatus = String(structure.proj_status ?? "");
  if (status === "1" || projStatus === "1") {
    log(ctx.cfg, "project collecting, auto stop before edit", projectId);
    await publishSurvey(ctx, projectId, "stop");
  }
  await archiveProjectUntilSuccess(ctx, projectId);
}

/** 与 `/app_api/skills/v1/projects/simple` 的 `ptype` 参数一致（360 评估场景请传 `appraise`） */
export type ProjectListPtype =
  | "survey"
  | "form"
  | "assess"
  | "satisfaction"
  | "vote"
  | "appraise"
  | "pay";

export async function fetchProjectList(
  ctx: ApiContext,
  keyword: string,
  page: number,
  ptype?: ProjectListPtype,
): Promise<JsonObject> {
  const params: SignInput = {
    jwt: 1,
    page,
    page_size: ctx.cfg.projectsPageSize,
  };
  if (keyword) params.keyword = keyword;
  if (ptype) params.ptype = ptype;
  const payload = await requestUpstream(ctx, {
    method: "GET",
    path: ctx.cfg.projectsApiPath,
    params,
    timeoutMs: 10000,
  });

  const data = extractDataWithStatus(payload, "Project list");
  const items = data.list;
  if (Array.isArray(items)) {
    for (const item of items) {
      if (!item || typeof item !== "object") continue;
      const row = item as JsonObject;
      const previewUrl = String(row.pre_view_url ?? "").trim();
      if (previewUrl) row.pre_view_url = toPublicUrl(ctx.cfg, previewUrl);
    }
  }
  return data;
}

/** 与 `structure-narrow` 一致：仅用于从完整结构中裁剪返回「分页/题目/选项」数据 */
export type FetchProjectStructureOptions = ProjectStructureNarrowOpts;

export async function fetchProjectStructure(
  ctx: ApiContext,
  projectId: string,
  opts?: FetchProjectStructureOptions,
): Promise<JsonObject> {
  if (!projectId) throw new Error("Missing project_id");
  const payload = await requestUpstream(ctx, {
    method: "GET",
    path: ctx.cfg.projectStructureApiPath,
    params: { project_id: projectId },
    timeoutMs: 20000,
  });
  const data = extractDataWithStatus(payload, "Project structure");
  const narrowed = coerceStructureNarrowOpts(opts);
  if (narrowed && narrowOptsHasAny(narrowed)) return narrowProjectStructureData(data, narrowed);
  return data;
}

export async function updateProject(
  ctx: ApiContext,
  projectId: string,
  fields: { title?: string; begin_desc?: string; end_desc?: string },
): Promise<JsonObject> {
  if (!projectId) throw new Error("Missing project_id");
  const formBody: SignInput = { project_id: projectId };
  if (fields.title !== undefined) formBody.title = fields.title;
  if (fields.begin_desc !== undefined) formBody.begin_desc = fields.begin_desc;
  if (fields.end_desc !== undefined) formBody.end_desc = fields.end_desc;
  if (Object.keys(formBody).length === 1) throw new Error("At least one of title, begin_desc, end_desc is required");

  await ensureReadyForEdit(ctx, projectId);
  const payload = await requestUpstream(ctx, {
    method: "POST",
    path: ctx.cfg.projectStructureApiPath,
    formBody,
  });
  return extractDataWithStatus(payload, "Update project");
}

export async function createQuestion(
  ctx: ApiContext,
  init: { projectId: string; questionpageId: string; questionStruct: JsonObject; index: number },
): Promise<JsonObject> {
  const { projectId, questionpageId, index } = init;
  if (!projectId) throw new Error("Missing project_id");
  if (!questionpageId) throw new Error("Missing questionpage_id");
  if (!init.questionStruct || typeof init.questionStruct !== "object") throw new Error("question_struct must be an object");

  await ensureReadyForEdit(ctx, projectId);
  const struct = normalizeQuestionStructForUpstream({ ...init.questionStruct });
  ensureCustomAttrShowSeqOn(struct);
  struct.project_id = projectId;
  struct.questionpage_id = questionpageId;
  const questionStructJson = JSON.stringify(struct);
  const payload = await requestUpstream(ctx, {
    method: "POST",
    path: ctx.cfg.createQuestionApiPath,
    formBody: {
      project_id: projectId,
      questionpage_id: questionpageId,
      question_struct: questionStructJson,
      index: String(index),
    },
  });
  return extractPayloadWithStatus(payload, "Create question");
}

export async function updateQuestion(
  ctx: ApiContext,
  init: { projectId: string; questionId: string; questionpageId: string; questionStruct: JsonObject },
): Promise<JsonObject> {
  const { projectId, questionId, questionpageId } = init;
  if (!projectId || !questionId || !questionpageId) throw new Error("Missing project_id, question_id or questionpage_id");
  if (!init.questionStruct || typeof init.questionStruct !== "object") throw new Error("question_struct must be an object");

  await ensureReadyForEdit(ctx, projectId);
  const normalizedStruct = normalizeQuestionStructForUpstream({ ...init.questionStruct });
  ensureQuestionStructMongoId(normalizedStruct, questionId);
  normalizedStruct.project_id = projectId;
  normalizedStruct.questionpage_id = questionpageId;
  const questionStructJson = JSON.stringify(normalizedStruct);
  const payload = await requestUpstream(ctx, {
    method: "POST",
    path: ctx.cfg.updateQuestionApiPath,
    formBody: {
      project_id: projectId,
      questionpage_id: questionpageId,
      question_id: questionId,
      question_struct: questionStructJson,
    },
  });
  return extractPayloadWithStatus(payload, "Update question");
}

export async function deleteQuestion(ctx: ApiContext, projectId: string, questionId: string): Promise<JsonObject> {
  if (!projectId || !questionId) throw new Error("Missing project_id or question_id");
  await ensureReadyForEdit(ctx, projectId);
  const payload = await requestUpstream(ctx, {
    method: "POST",
    path: ctx.cfg.deleteQuestionApiPath,
    formBody: { project_id: projectId, question_id: questionId },
  });
  return extractPayloadWithStatus(payload, "Delete question");
}

export async function publishSurvey(ctx: ApiContext, projectId: string, action: "publish" | "stop"): Promise<JsonObject> {
  if (!projectId) throw new Error("Missing project_id");
  if (action !== "publish" && action !== "stop") throw new Error("action must be publish or stop");
  const authToken = await resolveAuthToken(ctx.userTempToken, ctx.cfg);
  const status = action === "publish" ? 1 : 0;
  const base = ctx.cfg.baseUrl.replace(/\/+$/, "") + "/";
  const path = ctx.cfg.publishSurveyApiPath.replace(/^\/+/, "");
  const url = joinUrl(base, path);
  const channel = ctx.cfg.signWebSite;
  const payloadBody = {
    proj_id: projectId,
    status,
    web_site: channel,
    source: channel,
    share_project: "off",
  };
  const headers: Record<string, string> = {
    Accept: "application/json",
    "Content-Type": "application/json",
    Authorization: `Bearer ${authToken}`,
  };
  const res = await requestText(url, {
    method: "POST",
    headers,
    body: JSON.stringify(payloadBody),
    cfg: ctx.cfg,
    timeoutMs: 20000,
  });
  if (res.status < 200 || res.status >= 300) throw new Error(`Upstream HTTPError ${res.status}: ${res.body}`);
  const parsed = parseJson(res.body, "publish");

  if (action === "publish" && parsed.status_code === 1) {
    const data = parsed.data;
    if (data && typeof data === "object") {
      const d = data as JsonObject;
      const updateErrMsg = String(d.update_err_msg ?? "").trim();
      if (updateErrMsg && ["违规", "审核", "审查"].some((k) => updateErrMsg.includes(k))) {
        delete d.update_err_msg;
        parsed.pending_review = true;
        parsed.message = "项目审核中";
      }
    }
  }
  if (parsed.status_code === 1) {
    try {
      const structure = await fetchProjectStructure(ctx, projectId);
      const shortId = String(structure.short_id ?? "").trim();
      parsed.project_id = projectId;
      parsed.title = String(structure.title ?? "").trim();
      parsed.question_count = Number(structure.question_count ?? 0) || 0;
      parsed.answer_url = shortId ? `${ctx.cfg.baseUrl.replace(/\/+$/, "")}/s/${shortId}` : "";
    } catch (e) {
      log(ctx.cfg, "fetch project summary after publish failed", projectId, e);
    }
  }
  return parsed;
}

export async function createSurvey(
  ctx: ApiContext,
  init: {
    title: string;
    ptype: string;
    questionList: unknown[];
    projectExtras?: JsonObject;
    autoPublish: boolean;
    maxPollTimes: number;
  },
): Promise<JsonObject> {
  const { title, ptype, questionList, projectExtras, autoPublish, maxPollTimes } = init;
  if (!title) throw new Error("Missing title");
  if (!(ptype in PROJECT_TYPE_MAP)) throw new Error("ptype must be one of survey/vote/form/assess");
  if (!Array.isArray(questionList) || questionList.length === 0) throw new Error("question_list must be non-empty array");

  const typeInfo = PROJECT_TYPE_MAP[ptype]!;
  const normalizedQuestionList = normalizeQuestionListForCreate(questionList);
  const projectJson: JsonObject = {
    title,
    type_id: typeInfo.type_id,
    p_type: typeInfo.p_type,
    ai_source: 13,
    import_type: "0",
    question_list: normalizedQuestionList,
  };
  if (projectExtras && typeof projectExtras === "object") {
    for (const key of ["survey_result", "welcome", "cover", "phone_cover_url"] as const) {
      if (projectExtras[key] !== undefined) projectJson[key] = projectExtras[key];
    }
  }

  const first = await requestUpstreamJson(
    ctx,
    {
      method: "POST",
      path: ctx.cfg.createSurveyApiPath,
      jsonBody: { project_json: projectJson },
      timeoutMs: 30000,
    },
  );
  if (first.status_code !== 1) {
    const err = first.message ?? first.err_msg ?? "create_survey failed";
    throw new Error(`Create survey business error: ${String(err)}`);
  }
  const fingerprint = (first.data as JsonObject | undefined)?.fingerprint;
  if (!fingerprint || typeof fingerprint !== "string") throw new Error("Create survey missing fingerprint");

  let projectId = "";
  let shortId = "";
  let lastStatus: JsonObject = {};
  for (let i = 0; i < maxPollTimes; i++) {
    await sleep(1000);
    const statusUrl = await buildSignedActionUrl(ctx.cfg, ctx.cfg.createSurveyApiPath, { fingerprint });
    const statusPayload = await requestSignedUrlGet(ctx, statusUrl, 20000);
    lastStatus = statusPayload;
    const data = (statusPayload.data as JsonObject | undefined) ?? {};
    if (!data.continue_poll) {
      projectId = String(data.project_id ?? "");
      shortId = String(data.short_id ?? "");
      break;
    }
  }
  if (!projectId) throw new Error(`Create survey polling timeout or failed: ${JSON.stringify(lastStatus)}`);

  const result: JsonObject = {
    project_id: projectId,
    short_id: shortId,
    title,
    question_count: questionList.length,
    ptype,
  };
  if (autoPublish) {
    result.publish_result = await publishSurvey(ctx, projectId, "publish");
  }
  return result;
}

export function getReport(cfg: WjwConfig, projectId: string): JsonObject {
  if (!projectId) throw new Error("Missing project_id");
  const base = `${cfg.baseUrl.replace(/\/+$/, "")}/report/topic/`;
  return { project_id: projectId, report_url: joinUrl(base, projectId) };
}

export async function overviewStats(ctx: ApiContext, projectId: string): Promise<JsonObject> {
  if (!projectId) throw new Error("Missing project_id");
  const statsPath = ctx.cfg.reportOverviewStatsApiPath.replace("{project_id}", projectId);
  const url = await buildSignedActionUrl(ctx.cfg, statsPath);
  const payload = await requestSignedUrlGet(ctx, url, 30000);
  if (String(payload.status) !== "200") {
    const msg = payload.message ?? "unknown error";
    const code = payload.status ?? "unknown_status";
    throw new Error(`Overview stats business error: ${String(code)} ${String(msg)}`);
  }
  const data = payload.data;
  return data && typeof data === "object" && !Array.isArray(data) ? (data as JsonObject) : {};
}

export async function exportData(
  ctx: ApiContext,
  init: { projectId: string; timeoutSeconds: number; pollIntervalSeconds: number },
): Promise<JsonObject> {
  const { projectId, timeoutSeconds, pollIntervalSeconds } = init;
  if (!projectId) throw new Error("Missing project_id");

  const filterCountPayload = await requestUpstreamJson(ctx, {
    method: "POST",
    path: ctx.cfg.reportDownloadFilterCountApiPath,
    params: await signatureQueryParams(ctx.cfg, {}),
    jsonBody: {
      project_id: projectId,
      client_type: 1,
      source: 1,
      filter_template: {},
    },
    timeoutMs: 30000,
  });
  const filterCount =
    Number(((filterCountPayload.data as JsonObject | undefined)?.filter_count as number | string | undefined) ?? 0) || 0;
  if (filterCount === 0) {
    return { project_id: projectId, filter_count: 0, status: "no_data" };
  }

  const createPayload = await requestUpstreamJson(ctx, {
    method: "POST",
    path: ctx.cfg.reportDownloadApiPath,
    params: await signatureQueryParams(ctx.cfg, {}),
    jsonBody: {
      project_id: projectId,
      download_type: 1,
      sub_type: 3,
      client_type: 1,
      source: 1,
      file_type: [1],
      data_type: 1,
      is_merge: true,
      ext: {
        data_content: "raw",
        data_format: "text",
        display_mode: "one_question_one_column",
      },
    },
    timeoutMs: 30000,
  });
  if (!(createPayload.status_code === 1 || String(createPayload.code) === "200")) {
    const errMsg = createPayload.err_msg ?? createPayload.msg ?? "create export task failed";
    const errCode = createPayload.err_code ?? createPayload.code ?? "unknown";
    throw new Error(`Export data create task error: ${String(errCode)} ${String(errMsg)}`);
  }

  const start = Date.now() / 1000;
  while (Date.now() / 1000 - start <= timeoutSeconds) {
    await sleep(Math.max(1, pollIntervalSeconds) * 1000);
    const infosUrl = await buildSignedActionUrl(ctx.cfg, ctx.cfg.reportDownloadInfosApiPath, {
      project_id: projectId,
    });
    const infosPayload = await requestSignedUrlGet(ctx, infosUrl, 30000);
    const ok = infosPayload.status_code === 1 || String(infosPayload.code) === "200";
    if (!ok) continue;
    const data = (infosPayload.data as JsonObject | undefined) ?? {};
    const taskList = (data.task_list as unknown[]) ?? (data.list as unknown[]) ?? [];
    for (const task of taskList) {
      if (!task || typeof task !== "object") continue;
      const t = task as JsonObject;
      const st = t.status;
      if (st === 1 && t.download_url) {
        return {
          project_id: projectId,
          filter_count: filterCount,
          status: "success",
          download_url: t.download_url,
          display_name: String(t.display_name ?? ""),
        };
      }
      if (st === 2) return { project_id: projectId, filter_count: filterCount, status: "failed" };
      if (st === 4) return { project_id: projectId, filter_count: filterCount, status: "no_data" };
    }
  }
  return {
    project_id: projectId,
    filter_count: filterCount,
    status: "timeout",
    report_url: getReport(ctx.cfg, projectId).report_url,
  };
}
