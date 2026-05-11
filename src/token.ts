import type { WjwConfig } from "./config.js";
import { joinUrl, requestText } from "./http/request.js";

function extractWenjuanJwtToken(payload: Record<string, unknown>): string {
  const statusCode = payload.status_code;
  if (statusCode !== 1) {
    const errCode = payload.err_code ?? "unknown_err_code";
    const errMsg = payload.err_msg ?? "unknown error";
    throw new Error(`Resolve token business error: ${String(errCode)} ${String(errMsg)}`);
  }
  const data = payload.data;
  if (data && typeof data === "object" && "access_token" in data) {
    const t = (data as { access_token?: unknown }).access_token;
    if (typeof t === "string" && t) return t;
  }
  throw new Error("Invalid token response payload: data.access_token not found");
}

/**
 * POST `/login/access_token/get`
 * - Header：`Authorization: Bearer <服务访问令牌>`
 * - Body：**JSON 对象** `{"web_site":"<cfg.signWebSite>"}`（`Content-Type: application/json; charset=UTF-8`）
 */
export async function resolveWenjuanJwtToken(tempToken: string, cfg: WjwConfig): Promise<string> {
  const base = cfg.baseUrl.replace(/\/+$/, "") + "/";
  const path = cfg.getWenjuanJwtApiPath.replace(/^\/+/, "");
  const fullUrl = joinUrl(base, path);
  const jsonBody: Record<string, string> = { web_site: cfg.signWebSite };
  const body = JSON.stringify(jsonBody);

  const res = await requestText(fullUrl, {
    method: "POST",
    headers: {
      Accept: "application/json",
      "Content-Type": "application/json; charset=UTF-8",
      Authorization: `Bearer ${tempToken}`,
    },
    body,
    cfg,
    timeoutMs: 10000,
  });

  if (res.status === 404) {
    const err = new Error(`Resolve token HTTPError 404: ${res.body}`);
    (err as Error & { status404?: boolean }).status404 = true;
    throw err;
  }
  if (res.status < 200 || res.status >= 300) {
    throw new Error(`Resolve token HTTPError ${res.status}: ${res.body}`);
  }
  let parsed: unknown;
  try {
    parsed = JSON.parse(res.body) as unknown;
  } catch {
    throw new Error("Invalid JSON from token resolver");
  }
  if (!parsed || typeof parsed !== "object") throw new Error("Invalid token response");
  return extractWenjuanJwtToken(parsed as Record<string, unknown>);
}

export async function resolveAuthToken(userTempToken: string, cfg: WjwConfig): Promise<string> {
  if (!userTempToken.trim()) {
    throw new Error(
      "缺少问卷网服务访问令牌。请执行：wjw init --api-key <令牌>\n令牌获取：https://www.wenjuan.com/member/common/mcp/",
    );
  }
  try {
    return await resolveWenjuanJwtToken(userTempToken, cfg);
  } catch (e) {
    const msg = e instanceof Error ? e.message : String(e);
    if (msg.includes("HTTPError 404") || (e as { status404?: boolean })?.status404) {
      return userTempToken;
    }
    throw e;
  }
}
