import { readFileSync } from "node:fs";

/** 参数若以 \`@\` 开头则读取该路径文件内容，否则返回原字符串。 */
export function readMaybeFile(raw: string): string {
  const v = raw.trim();
  if (!v.startsWith("@")) return v;
  const path = v.slice(1).trim();
  if (!path) throw new Error("空文件路径（@ 后需要路径）");
  return readFileSync(path, "utf8");
}

export async function readStdinUtf8(): Promise<string> {
  if (process.stdin.isTTY) return "";
  const chunks: Buffer[] = [];
  for await (const chunk of process.stdin) {
    chunks.push(Buffer.isBuffer(chunk) ? chunk : Buffer.from(chunk));
  }
  return Buffer.concat(chunks).toString("utf8").trim();
}

export function parseJson(text: string, label: string): unknown {
  try {
    return JSON.parse(text) as unknown;
  } catch {
    throw new Error(`${label}：不是合法 JSON`);
  }
}

/** 从 \`--flag\` 或 stdin 读取 JSON（stdin 在无 TTY 时使用）。 */
export async function readJsonFromFlagOrStdin(flagValue: string | undefined, label: string): Promise<unknown> {
  let raw = (flagValue ?? "").trim();
  if (!raw) raw = await readStdinUtf8();
  if (!raw) throw new Error(`${label}：请使用标志传入（支持 @文件），或在管道中提供 JSON`);
  const text = readMaybeFile(raw);
  return parseJson(text, label);
}
