import type { McpServer } from "@modelcontextprotocol/sdk/server/mcp.js";
import { z } from "zod";
import { DEFAULT_ENV, ENV_NAMES, loadEnvironment, type EnvName } from "../config.js";
import { ErrorCode, toolFailure } from "../errors.js";
import { logger } from "../logger.js";
import { buildLogQuery, collectLogLines } from "../logs/query.js";
import { toolFailureResult, toolText } from "./result.js";

export type LogsQuery = {
  env: EnvName;
  pattern?: string;
  app?: string;
  since?: string;
  limit?: number;
};

export type LogsDeps = {
  vars: NodeJS.ProcessEnv;
  fetch: typeof fetch;
  now: () => number;
};

const QUERY_TIMEOUT_MS = 15000;
const FETCH_ATTEMPTS = 3;

function readText(vars: NodeJS.ProcessEnv, key: string): string | undefined {
  const value = vars[key]?.trim();
  return value ? value : undefined;
}

export function clairvoyanceCookie(vars: NodeJS.ProcessEnv): string | undefined {
  const iap = readText(vars, "GLOBE_CLAIRVOYANCE_Host_GCP_IAP_AUTH_TOKEN");
  const session = readText(vars, "GLOBE_CLAIRVOYANCE_GRAFANA_SESSION");
  if (!iap || !session) {
    return undefined;
  }
  return `__Host-GCP_IAP_AUTH_TOKEN_=${iap}; grafana_session=${session}`;
}

export function hasClairvoyanceAuth(vars: NodeJS.ProcessEnv): boolean {
  return Boolean(clairvoyanceCookie(vars));
}

function clairvoyanceHeaders(vars: NodeJS.ProcessEnv): Headers {
  const headers = new Headers({
    Accept: "application/json",
    "X-Grafana-Org-Id": readText(vars, "GLOBE_CLAIRVOYANCE_ORG_ID") ?? "399",
  });
  const cookie = clairvoyanceCookie(vars);
  if (cookie) {
    headers.set("Cookie", cookie);
  }
  return headers;
}

async function fetchWithRetry(deps: LogsDeps, url: string, headers: Headers): Promise<Response> {
  let lastError: unknown;
  for (let attempt = 0; attempt < FETCH_ATTEMPTS; attempt += 1) {
    try {
      return await deps.fetch(url, {
        method: "GET",
        headers,
        redirect: "manual",
        signal: AbortSignal.timeout(QUERY_TIMEOUT_MS),
      });
    } catch (error) {
      lastError = error;
    }
  }
  throw lastError;
}

export async function queryLogs(query: LogsQuery, deps: LogsDeps) {
  if (!hasClairvoyanceAuth(deps.vars)) {
    return toolFailure(
      ErrorCode.MISSING_CREDENTIALS,
      "还没有 Clairvoyance 登录态",
      "把 Clairvoyance 的 IAP token 和 grafana_session 分别写入 .env 后重启 MCP。不要把这些值发到对话里。",
      { env: query.env },
    );
  }

  const config = loadEnvironment(query.env, deps.vars);
  const datasource =
    readText(deps.vars, `GLOBE_${query.env.toUpperCase()}_LOGS_DATASOURCE`) ??
    (query.env === "pd" ? "logs-com-aws-prod" : undefined);
  const baseUrl = readText(deps.vars, "GLOBE_CLAIRVOYANCE_URL") ?? "https://clairvoyance.sre.globe.com.ph";
  if (!config.namespace || !datasource) {
    return toolFailure(
      ErrorCode.NOT_CONFIGURED,
      `${query.env} 还没有日志 namespace 或数据源`,
      "先补这个环境自己的 namespace 和 logs datasource。",
      { env: query.env },
    );
  }

  const built = buildLogQuery(config.namespace, query.pattern, query.app, query.since, query.limit, deps.now());
  if (!built) {
    return toolFailure(
      ErrorCode.QUERY_REJECTED,
      "日志查询缺少 pattern 或 app，或时间范围无效",
      "至少提供 pattern 或 app。since 用 15m、1h 这种写法，最长 6h。",
      { env: query.env },
    );
  }

  const url = new URL(`/api/datasources/proxy/uid/${datasource}/loki/api/v1/query_range`, baseUrl);
  url.searchParams.set("query", built.expr);
  url.searchParams.set("start", built.startNs);
  url.searchParams.set("end", built.endNs);
  url.searchParams.set("limit", String(built.limit));
  url.searchParams.set("direction", "backward");

  let response: Response;
  try {
    response = await fetchWithRetry(deps, url.toString(), clairvoyanceHeaders(deps.vars));
  } catch {
    return toolFailure(
      ErrorCode.CLAIRVOYANCE_UNREACHABLE,
      "无法连接 Clairvoyance",
      "确认本机能打开 Clairvoyance，然后只再查这一个环境。",
      { env: query.env },
    );
  }

  if (response.status === 301 || response.status === 302 || response.status === 401 || response.status === 403) {
    return toolFailure(
      ErrorCode.CLAIRVOYANCE_AUTH_FAILED,
      "Clairvoyance 登录态无效或已过期",
      "重新登录 Clairvoyance，更新 .env 里的 IAP token 和 grafana_session 后重启 MCP。不要把这些值发到对话里。",
      { env: query.env },
    );
  }
  if (!response.ok) {
    return toolFailure(
      ErrorCode.CLAIRVOYANCE_UNREACHABLE,
      "Clairvoyance 日志查询失败",
      "稍后只再查这一个环境。",
      { env: query.env },
    );
  }

  let payload: unknown;
  try {
    payload = await response.json();
  } catch {
    return toolFailure(ErrorCode.PARSE_ERROR, "Clairvoyance 返回的不是 JSON", "稍后重试。", { env: query.env });
  }

  const collected = collectLogLines(payload, built.limit);
  return {
    ok: true as const,
    env: query.env,
    datasource,
    namespace: config.namespace,
    expr: built.expr,
    limit: built.limit,
    truncated: collected.truncated,
    lines: collected.lines,
  };
}

export function defaultLogsDeps(): LogsDeps {
  return {
    vars: process.env,
    fetch,
    now: () => Date.now(),
  };
}

export function registerLogsTool(server: McpServer, deps: LogsDeps = defaultLogsDeps()): void {
  server.registerTool(
    "globe_logs",
    {
      title: "Globe Clairvoyance logs",
      description:
        "查询指定环境在 Clairvoyance 里的历史日志。pattern 和 app 至少给一个。默认最近 15 分钟、最多 100 行。不接受任意 LogQL。默认环境是 pd。",
      inputSchema: {
        env: z.enum(ENV_NAMES).default(DEFAULT_ENV),
        pattern: z.string().min(1).optional(),
        app: z.string().min(1).optional(),
        since: z.string().min(1).optional(),
        limit: z.number().int().positive().max(200).optional(),
      },
      annotations: {
        readOnlyHint: true,
        destructiveHint: false,
        idempotentHint: true,
        openWorldHint: true,
      },
    },
    async ({ env, pattern, app, since, limit }) => {
      logger.debug(`globe_logs env=${env}`);
      const result = await queryLogs({ env, pattern, app, since, limit }, deps);
      logger.info(`globe_logs ${result.ok ? "ok" : `${result.code}`}`);
      return result.ok ? toolText(result) : toolFailureResult(result);
    },
  );
}
