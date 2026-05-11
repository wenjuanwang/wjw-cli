import * as http from "node:http";
import * as https from "node:https";
import { readFileSync } from "node:fs";
import { URL } from "node:url";
import type { WjwConfig } from "../config.js";

export type HttpResult = { status: number; body: string };

function buildAgent(cfg: WjwConfig): https.Agent | undefined {
  if (cfg.tlsVerify && !cfg.tlsCaBundlePath) return undefined;
  const opts: https.AgentOptions = {
    rejectUnauthorized: cfg.tlsVerify,
  };
  if (cfg.tlsCaBundlePath) {
    try {
      opts.ca = readFileSync(cfg.tlsCaBundlePath, "utf8");
    } catch {
      // ignore
    }
  }
  return new https.Agent(opts);
}

export async function requestText(
  urlStr: string,
  init: {
    method: string;
    headers: Record<string, string>;
    body?: string | Buffer;
    cfg: WjwConfig;
    timeoutMs?: number;
  },
): Promise<HttpResult> {
  const u = new URL(urlStr);
  const isHttps = u.protocol === "https:";
  const agent = isHttps ? buildAgent(init.cfg) : undefined;
  const lib = isHttps ? https : http;

  return await new Promise((resolve, reject) => {
    const req = lib.request(
      {
        protocol: u.protocol,
        hostname: u.hostname,
        port: u.port || (isHttps ? 443 : 80),
        path: `${u.pathname}${u.search}`,
        method: init.method,
        headers: init.headers,
        agent: agent as http.Agent | undefined,
        timeout: init.timeoutMs ?? 20000,
      },
      (res) => {
        const chunks: Buffer[] = [];
        res.on("data", (c) => chunks.push(Buffer.isBuffer(c) ? c : Buffer.from(c)));
        res.on("end", () => {
          const body = Buffer.concat(chunks).toString("utf8");
          resolve({ status: res.statusCode ?? 0, body });
        });
      },
    );
    req.on("error", reject);
    req.on("timeout", () => {
      req.destroy(new Error("Request timeout"));
    });
    if (init.body !== undefined) req.write(init.body);
    req.end();
  });
}

export function joinUrl(base: string, path: string): string {
  const b = base.replace(/\/+$/, "");
  const p = path.replace(/^\/+/, "");
  return `${b}/${p}`;
}

export function urlEncodeForm(data: Record<string, string>): string {
  const sp = new URLSearchParams();
  for (const [k, v] of Object.entries(data)) {
    sp.set(k, v);
  }
  return sp.toString();
}
