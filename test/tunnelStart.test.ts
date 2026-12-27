import { afterEach, describe, expect, it } from "vitest";
import { startTunnel } from "../src/tools/tunnelStart.js";
import type { ProbeDeps } from "../src/net/probe.js";

const saved = { ...process.env };

afterEach(() => {
  process.env = { ...saved };
});

describe("globe_tunnel_start", () => {
  it("pd 没有自己的转发时不启动隧道", async () => {
    delete process.env.GLOBE_PD_COM_REDIS_HOST;
    delete process.env.GLOBE_PD_COM_REDIS_PORT;
    let ran = false;
    const result = await startTunnel("pd", "com_redis", {
      probe: {
        lookup: async () => [],
        connect: async () => undefined,
      },
      tunnelBin: "/tmp/utm-tunnel",
      run: async () => {
        ran = true;
        return { code: 0, timedOut: false };
      },
    });
    expect(ran).toBe(false);
    expect(result.ok).toBe(false);
    if (!result.ok) {
      expect(result.code).toBe("NOT_CONFIGURED");
    }
  });

  it("配置的端口已在听时不启动脚本", async () => {
    process.env.GLOBE_PD_AURORA_HOST = "127.0.0.1";
    process.env.GLOBE_PD_AURORA_PORT = "15432";
    let ran = false;
    const probe: ProbeDeps = {
      lookup: async () => [],
      connect: async () => undefined,
    };
    const result = await startTunnel("pd", "aurora", {
      probe,
      tunnelBin: "/tmp/utm-tunnel",
      run: async () => {
        ran = true;
        return { code: 0, timedOut: false };
      },
    });
    expect(ran).toBe(false);
    expect(result).toMatchObject({ ok: true, action: "already_listening", port: 15432 });
  });
});
