import { describe, expect, it } from "vitest";
import {
  AWS_ACCOUNT,
  DENIED_ACCOUNTS,
  ENVIRONMENTS,
  commandPaths,
  isEnvName,
  runtimePaths,
  targetEndpoint,
} from "../src/config.js";
import { ErrorCode, toolFailure } from "../src/errors.js";

describe("环境配置", () => {
  it("默认从 dv 开始，并且 dv 有自己的 EKS 主机", () => {
    expect(ENVIRONMENTS.dv.cluster).toBe("isg-com-nonprod-wl-dv-kc-1");
    expect(ENVIRONMENTS.dv.namespace).toBe("isg-omcom-dv-dno-kns");
    expect(targetEndpoint("dv", "eks")?.host).toBe(
      "891304597DACD540E056C37336DC1FEA.yl4.ap-southeast-1.eks.amazonaws.com",
    );
    expect(targetEndpoint("dv", "com_redis")).toBeUndefined();
    expect(targetEndpoint("dv", "aurora")).toBeUndefined();
  });

  it("nft 使用另一组 host 和 port，st 还没有地址", () => {
    expect(targetEndpoint("nft", "eks")?.host).not.toBe(targetEndpoint("dv", "eks")?.host);
    expect(targetEndpoint("nft", "com_redis")).toEqual({ host: "127.0.0.1", port: 16379 });
    expect(targetEndpoint("nft", "aurora")).toEqual({ host: "127.0.0.1", port: 1769 });
    expect(targetEndpoint("st", "eks")).toBeUndefined();
  });

  it("不接受 pd，生产账号只出现在拒绝列表", () => {
    expect(isEnvName("dv")).toBe(true);
    expect(isEnvName("pd")).toBe(false);
    expect(AWS_ACCOUNT).toBe("741553940416");
    expect(DENIED_ACCOUNTS).toContain("071564830985");
  });

  it("运行路径和命令路径可由调用方指定", () => {
    expect(runtimePaths("/tmp/globe-home")).toEqual({
      home: "/tmp/globe-home",
      runtimeDir: "/tmp/globe-home/.globe-mcp",
      socketPath: "/tmp/globe-home/.globe-mcp/cred.sock",
      kubeconfigPath: "/tmp/globe-home/.kube/globe-mcp.yaml",
    });
    expect(
      commandPaths({
        HOME: "/tmp/globe-home",
        GLOBE_AWS_BIN: "/opt/aws",
        GLOBE_KUBECTL_BIN: "/opt/kubectl",
      }),
    ).toEqual({
      aws: "/opt/aws",
      kubectl: "/opt/kubectl",
      utmTunnel: "/tmp/globe-home/bin/utm-tunnel",
    });
  });
});

describe("错误码", () => {
  it("失败结果带稳定错误码和下一步", () => {
    expect(
      toolFailure(ErrorCode.ENV_NOT_ENABLED, "dv 还没有 COM Valkey 的本地端口", "先补这个环境自己的 host 和 port。", {
        env: "dv",
        target: "com_redis",
      }),
    ).toEqual({
      ok: false,
      code: "ENV_NOT_ENABLED",
      message: "dv 还没有 COM Valkey 的本地端口",
      next: "先补这个环境自己的 host 和 port。",
      env: "dv",
      target: "com_redis",
    });
  });
});
