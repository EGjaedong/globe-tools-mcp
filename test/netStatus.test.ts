import { afterEach, describe, expect, it } from "vitest";
import { checkNetStatus } from "../src/tools/netStatus.js";
import type { ProbeDeps } from "../src/net/probe.js";

const saved = { ...process.env };

afterEach(() => {
  process.env = { ...saved };
});

function deps(partial: Partial<ProbeDeps> & { addresses?: string[]; connectError?: boolean }): ProbeDeps {
  return {
    lookup: partial.lookup ?? (async () => partial.addresses ?? ["10.20.1.8"]),
    connect:
      partial.connect ??
      (async () => {
        if (partial.connectError) {
          throw new Error("down");
        }
      }),
  };
}

describe("globe_net_status", () => {
  it("pd 的合成地址不算集群连通", async () => {
    process.env.GLOBE_PD_EKS_HOST = "pd-eks.example";
    process.env.GLOBE_PD_EKS_PORT = "443";
    const result = await checkNetStatus("pd", "eks", deps({ addresses: ["198.18.2.13"] }));
    expect(result.ok).toBe(false);
    if (!result.ok) {
      expect(result.code).toBe("UNEXPECTED_ADDRESS");
    }
  });

  it("DNS 失败和 TCP 不通分开返回", async () => {
    process.env.GLOBE_PD_EKS_HOST = "pd-eks.example";
    process.env.GLOBE_PD_EKS_PORT = "443";
    const dns = await checkNetStatus(
      "pd",
      "eks",
      deps({
        lookup: async () => {
          throw new Error("nxdomain");
        },
      }),
    );
    expect(dns.ok).toBe(false);
    if (!dns.ok) {
      expect(dns.code).toBe("DNS_FAILED");
    }

    const tcp = await checkNetStatus("pd", "eks", deps({ addresses: ["10.20.1.8"], connectError: true }));
    expect(tcp.ok).toBe(false);
    if (!tcp.ok) {
      expect(tcp.code).toBe("TCP_UNREACHABLE");
    }
  });

  it("pd 的 redis 未配置时不发起连接", async () => {
    delete process.env.GLOBE_PD_COM_REDIS_HOST;
    delete process.env.GLOBE_PD_COM_REDIS_PORT;
    let connected = false;
    const result = await checkNetStatus(
      "pd",
      "com_redis",
      deps({
        connect: async () => {
          connected = true;
        },
      }),
    );
    expect(connected).toBe(false);
    expect(result.ok).toBe(false);
    if (!result.ok) {
      expect(result.code).toBe("NOT_CONFIGURED");
    }
  });
});
