/**
 * 问卷网请求签名：与 wenjuan-survey `scripts/generate_sign.js` 一致，走服务端代签，
 * 本地不持有 appkey/secret。
 *
 * POST `${baseUrl}${signServicePath}`，JSON body: `{ web_site, params }`；
 * 其中 `web_site` 来自 `cfg.signWebSite`，**默认 `ai_skills`**（可用环境变量 `WJW_SIGN_WEB_SITE` 覆盖）。
 * 从响应 `data`（或根对象）读取 appkey、web_site、timestamp、signature。
 * 代签接口不要求、也不携带用户 Bearer 令牌（与 wenjuan-survey `generate_sign.js` 一致）。
 */
import { joinUrl, requestText } from "./http/request.js";
import type { WjwConfig } from "./config.js";

export type SignInput = Record<string, string | number | boolean | null | undefined>;

function strVal(v: unknown): string {
  if (v === null || v === undefined) return "";
  return String(v);
}

function toPlainParams(params: SignInput): Record<string, unknown> {
  const out: Record<string, unknown> = {};
  for (const [k, v] of Object.entries(params)) {
    if (v !== undefined) out[k] = v;
  }
  return out;
}

type JsonObject = Record<string, unknown>;

function unwrapSignData(root: JsonObject): JsonObject {
  if (root.status_code != null && Number(root.status_code) !== 1) {
    const errMsg = root.err_msg ?? root.message ?? root.err_msg_detail ?? "unknown";
    throw new Error(`签名服务业务错误: status_code=${String(root.status_code)} ${String(errMsg)}`);
  }
  let d: JsonObject = root;
  if (root.data != null && typeof root.data === "object" && !Array.isArray(root.data)) {
    d = root.data as JsonObject;
    if (d.data != null && typeof d.data === "object" && !Array.isArray(d.data)) {
      const inner = d.data as JsonObject;
      if ("signature" in inner || "appkey" in inner || "app_key" in inner) d = inner;
    }
  }
  return d;
}

function pickSignFields(d: JsonObject, fallbackWebSite: string): Record<string, string> {
  const appkey = strVal(d.appkey ?? d.app_key ?? d.AppKey);
  const web_site = strVal(d.web_site ?? d.webSite ?? fallbackWebSite);
  const timestamp = strVal(d.timestamp ?? d.time_stamp ?? d.TimeStamp);
  const signature = strVal(d.signature ?? d.Signature);
  return { appkey, web_site, timestamp, signature };
}

/**
 * 请求问卷网签名服务（与 `wenjuan-survey/scripts/generate_sign.js` 中 `requestSignedParams` 对齐）。
 * @param includeTimestamp 为 true 时不由客户端写入 timestamp（由服务端决定）；为 false 时先写入秒级 timestamp 再请求。
 */
export async function requestSignedParams(
  cfg: WjwConfig,
  params: SignInput,
  includeTimestamp: boolean,
): Promise<Record<string, string>> {
  const cleanParams = toPlainParams({ ...params });
  delete cleanParams.signature;
  if (!includeTimestamp) {
    cleanParams.timestamp = String(cleanParams.timestamp ?? Math.floor(Date.now() / 1000));
  }

  const base = cfg.baseUrl.replace(/\/+$/, "") + "/";
  const path = cfg.signServicePath.replace(/^\/+/, "");
  const url = joinUrl(base, path);
  const payload = JSON.stringify({
    web_site: cfg.signWebSite,
    params: cleanParams,
  });

  const res = await requestText(url, {
    method: "POST",
    headers: {
      Accept: "application/json",
      "Content-Type": "application/json",
    },
    body: payload,
    cfg,
    timeoutMs: cfg.signRequestTimeoutMs,
  });

  if (res.status < 200 || res.status >= 300) {
    const snippet = res.body.length > 800 ? `${res.body.slice(0, 800)}…` : res.body;
    throw new Error(`签名服务 HTTP ${res.status}: ${snippet}`);
  }

  let parsed: unknown;
  try {
    parsed = JSON.parse(res.body) as unknown;
  } catch {
    throw new Error("签名服务返回非 JSON");
  }

  const root = parsed && typeof parsed === "object" && !Array.isArray(parsed) ? (parsed as JsonObject) : {};
  const d = unwrapSignData(root);
  const picked = pickSignFields(d, cfg.signWebSite);
  const out = {
    appkey: picked.appkey,
    web_site: picked.web_site || cfg.signWebSite,
    timestamp: picked.timestamp,
    signature: picked.signature,
  };
  if (!out.appkey || !out.signature || !out.timestamp) {
    const keys = Object.keys(d).join(", ");
    const hint = res.body.length > 400 ? `${res.body.slice(0, 400)}…` : res.body;
    throw new Error(
      `签名服务返回缺少必要字段(appkey/timestamp/signature)。响应键: ${keys || "(无)"}。片段: ${hint}`,
    );
  }
  return out;
}

/** 业务参数经代签后得到的完整查询键值（与原先本地 MD5 版输出形状一致，供 URL 编码）。 */
export async function buildSignedQueryParams(cfg: WjwConfig, params: SignInput): Promise<Record<string, string>> {
  const signed = await requestSignedParams(cfg, params, true);
  const merged: Record<string, unknown> = { ...params };
  delete merged.signature;
  Object.assign(merged, signed);
  const out: Record<string, string> = {};
  for (const k of Object.keys(merged)) {
    out[k] = strVal(merged[k]);
  }
  return out;
}
