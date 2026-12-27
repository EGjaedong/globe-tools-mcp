import { describe, expect, it } from "vitest";
import { queryLogs, type LogsDeps } from "../src/tools/logs.js";

const IAP_SECRET = "super-secret-iap";
const SESSION_SECRET = "super-secret-session";

function pdVars(extra: NodeJS.ProcessEnv = {}): NodeJS.ProcessEnv {
  return {
    GLOBE_PD_NAMESPACE: "isg-omcom-pd-dno-kns",
    GLOBE_PD_LOGS_DATASOURCE: "logs-com-aws-prod",
    GLOBE_CLAIRVOYANCE_URL: "https://clairvoyance.example",
    GLOBE_CLAIRVOYANCE_ORG_ID: "399",
    "GLOBE_CLAIRVOYANCE_Host_GCP_IAP_AUTH_TOKEN": IAP_SECRET,
    GLOBE_CLAIRVOYANCE_GRAFANA_SESSION: SESSION_SECRET,
    ...extra,
  };
}

function deps(overrides: Partial<LogsDeps> = {}): LogsDeps {
  return {
    vars: pdVars(),
    fetch: async () => {
      throw new Error("fetch should not be called");
    },
    now: () => Date.parse("2026-12-27T12:00:00.000Z"),
    ...overrides,
  };
}

describe("globe_logs", () => {
  it("缺 Clairvoyance 凭证时不发请求", async () => {
    let called = false;
    const result = await queryLogs(
      { env: "pd", pattern: "abc123", limit: 20 },
      deps({
        vars: pdVars({
          "GLOBE_CLAIRVOYANCE_Host_GCP_IAP_AUTH_TOKEN": "",
          GLOBE_CLAIRVOYANCE_GRAFANA_SESSION: "",
        }),
        fetch: async () => {
          called = true;
          return new Response("{}", { status: 200 });
        },
      }),
    );

    expect(called).toBe(false);
    expect(result.ok).toBe(false);
    if (!result.ok) {
      expect(result.code).toBe("MISSING_CREDENTIALS");
    }
    expect(JSON.stringify(result)).not.toContain(IAP_SECRET);
    expect(JSON.stringify(result)).not.toContain(SESSION_SECRET);
  });

  it("pattern 和 app 都缺时拒绝查询", async () => {
    let called = false;
    const result = await queryLogs(
      { env: "pd" },
      deps({
        fetch: async () => {
          called = true;
          return new Response("{}", { status: 200 });
        },
      }),
    );
    expect(called).toBe(false);
    expect(result.ok).toBe(false);
    if (!result.ok) {
      expect(result.code).toBe("QUERY_REJECTED");
    }
  });

  it("按 namespace 和字面量查询，返回脱敏后的匹配行", async () => {
    let requested = "";
    let cookie = "";
    const result = await queryLogs(
      { env: "pd", pattern: "trace-1", app: "lf-orchestration", limit: 2 },
      deps({
        fetch: async (input, init) => {
          requested = String(input);
          cookie = new Headers(init?.headers).get("Cookie") ?? "";
          return Response.json({
            status: "success",
            data: {
              result: [
                {
                  stream: {
                    app: "lf-orchestration",
                    pod: "lf-orchestration-1",
                    container: "lf-orchestration",
                  },
                  values: [
                    ["1735300800000000000", 'ok trace-1 password=hidden AWS_SECRET_ACCESS_KEY=abcd'],
                    ["1735300801000000000", "second trace-1"],
                    ["1735300802000000000", "third should be cut"],
                  ],
                },
              ],
            },
          });
        },
      }),
    );

    expect(requested).toContain("/api/datasources/proxy/uid/logs-com-aws-prod/loki/api/v1/query_range");
    const decoded = decodeURIComponent(requested.replace(/\+/g, " "));
    expect(decoded).toContain('{namespace="isg-omcom-pd-dno-kns",app="lf-orchestration"}');
    expect(decoded).toContain('|= "trace-1"');
    expect(result).toMatchObject({
      ok: true,
      env: "pd",
      truncated: true,
    });
    if (result.ok) {
      expect(result.lines).toHaveLength(2);
      expect(result.lines[0]?.line).toContain("password=[redacted]");
      expect(result.lines[0]?.line).not.toContain("hidden");
      expect(result.lines[0]?.line).not.toContain("abcd");
    }
    expect(cookie).toBe(
      `__Host-GCP_IAP_AUTH_TOKEN_=${IAP_SECRET}; grafana_session=${SESSION_SECRET}`,
    );
    expect(JSON.stringify(result)).not.toContain(IAP_SECRET);
    expect(JSON.stringify(result)).not.toContain(SESSION_SECRET);
  });

  it("Clairvoyance 返回 302 时视为登录失效", async () => {
    const result = await queryLogs(
      { env: "pd", pattern: "trace-1" },
      deps({
        fetch: async () => new Response("Invalid IAP credentials: empty token", { status: 302 }),
      }),
    );
    expect(result.ok).toBe(false);
    if (!result.ok) {
      expect(result.code).toBe("CLAIRVOYANCE_AUTH_FAILED");
    }
  });
});
