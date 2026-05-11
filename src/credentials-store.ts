import { existsSync, mkdirSync, readFileSync, unlinkSync, writeFileSync } from "node:fs";
import { homedir } from "node:os";
import { join } from "node:path";

const DIR_NAME = ".wjw-cli";
const API_KEY_FILE = "api_key";

export function getCredentialsDir(): string {
  return join(homedir(), DIR_NAME);
}

export function getApiKeyFilePath(): string {
  return join(getCredentialsDir(), API_KEY_FILE);
}

/** 与 `wjw init` 保存位置一致：仅读取该文件。 */
export function readStoredApiKey(): string | null {
  const p = getApiKeyFilePath();
  if (!existsSync(p)) return null;
  const raw = readFileSync(p, "utf8").trim();
  return raw.length > 0 ? raw : null;
}

/** 唯一持久化入口：`wjw init --api-key` 写入本路径（权限 0600，目录 0700）。 */
export function saveApiKey(apiKey: string): void {
  const key = apiKey.trim();
  if (!key) throw new Error("令牌不能为空");
  const dir = getCredentialsDir();
  mkdirSync(dir, { recursive: true, mode: 0o700 });
  const p = getApiKeyFilePath();
  writeFileSync(p, `${key}\n`, { encoding: "utf8", mode: 0o600 });
}

/** 删除本地保存的令牌文件（若不存在则 noop）。 */
export function clearStoredApiKey(): boolean {
  const p = getApiKeyFilePath();
  if (!existsSync(p)) return false;
  unlinkSync(p);
  return true;
}
