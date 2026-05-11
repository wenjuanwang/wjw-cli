/**
 * 问卷网 CLI 固定配置：站点根为 https://www.wenjuan.com ，与 wenjuan-survey-mcp 默认路径一致。
 *
 * 问卷网服务访问令牌仅通过 `wjw init --api-key` 写入 ~/.wjw-cli/api_key ，由 getApiKey() 从同一路径读取。
 * 令牌获取：https://www.wenjuan.com/member/common/mcp/
 *
 * 请求签名走问卷网代签接口（与 wenjuan-survey `scripts/generate_sign.js` 一致），本地无 appkey/secret。
 * 可选环境变量：WJW_SIGN_SERVICE_PATH、WJW_SIGN_WEB_SITE（默认 ai_skills）、WJW_SIGN_TIMEOUT_MS。
 */
import { readStoredApiKey } from "./credentials-store.js";

export type WjwConfig = {
  baseUrl: string;
  /** 与 wenjuan-survey `generate_sign.js` 一致：POST 此路径 JSON 代签 */
  signServicePath: string;
  /** 签名与换票请求中的 `web_site`，默认 `ai_skills` */
  signWebSite: string;
  /** 调用签名服务超时（毫秒） */
  signRequestTimeoutMs: number;
  projectsApiPath: string;
  projectStructureApiPath: string;
  createQuestionApiPath: string;
  updateQuestionApiPath: string;
  deleteQuestionApiPath: string;
  publishSurveyApiPath: string;
  archiveProjectApiPath: string;
  createSurveyApiPath: string;
  reportOverviewStatsApiPath: string;
  reportDownloadApiPath: string;
  reportDownloadInfosApiPath: string;
  reportDownloadFilterCountApiPath: string;
  getWenjuanJwtApiPath: string;
  projectsPageSize: number;
  tlsVerify: boolean;
  tlsCaBundlePath: string | undefined;
  httpLogEnabled: boolean;
};

function envString(key: string): string | undefined {
  const v = process.env[key];
  if (v === undefined || v === "") return undefined;
  return v.trim();
}

function envPositiveInt(key: string, fallback: number): number {
  const raw = envString(key);
  if (!raw) return fallback;
  const n = Number.parseInt(raw, 10);
  return Number.isFinite(n) && n > 0 ? n : fallback;
}

export function loadConfig(): WjwConfig {
  return {
    baseUrl: "https://www.wenjuan.com",
    signServicePath: envString("WJW_SIGN_SERVICE_PATH") ?? "/app_api/create/signature",
    signWebSite: envString("WJW_SIGN_WEB_SITE") ?? "ai_skills",
    signRequestTimeoutMs: envPositiveInt("WJW_SIGN_TIMEOUT_MS", 30_000),
    projectsApiPath: "/app_api/skills/v1/projects/simple",
    projectStructureApiPath: "/app_api/edit/edit_project/",
    createQuestionApiPath: "/app_api/edit/create_question/",
    updateQuestionApiPath: "/app_api/edit/edit_question/",
    deleteQuestionApiPath: "/app_api/edit/delete_question/",
    publishSurveyApiPath: "/edit/api/update_project_status/?jwt=1",
    archiveProjectApiPath: "/report/ajax/project_archive/",
    createSurveyApiPath: "/edit/api/textproject/?jwt=1",
    reportOverviewStatsApiPath: "/report/api/v2/overview/stats/{project_id}/",
    reportDownloadApiPath: "/report/api/download",
    reportDownloadInfosApiPath: "/report/api/download/infos",
    reportDownloadFilterCountApiPath: "/report/api/download/filter_count",
    getWenjuanJwtApiPath: "/login/access_token/get",
    projectsPageSize: 10,
    tlsVerify: true,
    tlsCaBundlePath: undefined,
    httpLogEnabled: false,
  };
}

export function getApiKey(): string {
  const k = readStoredApiKey();
  if (!k) {
    throw new Error(
      "尚未保存问卷网服务访问令牌。请执行：wjw init --api-key <令牌>\n令牌获取：https://www.wenjuan.com/member/common/mcp/",
    );
  }
  return k;
}
