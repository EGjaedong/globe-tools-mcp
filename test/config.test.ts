import { describe, expect, it } from "vitest";
import {
  isEnvName,
  loadEnvironment,
  publicEnvironment,
  runtimePaths,
  targetEndpoint,
} from "../src/config.js";
import { ErrorCode, toolFailure } from "../src/errors.js";

const pdVars = {
  GLOBE_PD_CLUSTER: "isg-com-prod-wl-pd-kc-1",
  GLOBE_PD_NAMESPACE: "isg-omcom-pd-dno-kns",
  GLOBE_PD_EKS_HOST: "pd-eks.example",
  GLOBE_PD_EKS_PORT: "443",
  AWS_ACCESS_KEY_ID: "ASIAEXAMPLE",
  AWS_SECRET_ACCESS_KEY: "secret",
  AWS_SESSION_TOKEN: "token",
};

describe("环境配置", () => {
  it("当前只接受 pd", () => {
    expect(isEnvName("pd")).toBe(true);
    expect(isEnvName("dv")).toBe(false);
    expect(isEnvName("nft")).toBe(false);
  });

  it("从环境变量读取 pd 的 host 和 port", () => {
    expect(loadEnvironment("pd", pdVars).cluster).toBe("isg-com-prod-wl-pd-kc-1");
    expect(targetEndpoint("pd", "eks", pdVars)).toEqual({ host: "pd-eks.example", port: 443 });
    expect(targetEndpoint("pd", "com_redis", pdVars)).toBeUndefined();
  });

  it("公开配置不带出 AWS 凭证", () => {
    const published = publicEnvironment("pd", pdVars);
    expect(published.eks).toEqual({ host: "pd-eks.example", port: 443 });
    expect(JSON.stringify(published)).not.toContain("ASIAEXAMPLE");
    expect(JSON.stringify(published)).not.toContain("secret");
    expect(JSON.stringify(published)).not.toContain("token");
  });

  it("运行路径可由调用方指定", () => {
    expect(runtimePaths("/tmp/globe-home").kubeconfigPath).toBe("/tmp/globe-home/.kube/globe-mcp.yaml");
  });
});

describe("错误码", () => {
  it("失败结果带稳定错误码和下一步", () => {
    expect(
      toolFailure(ErrorCode.NOT_CONFIGURED, "pd 还没有 COM Valkey 的本地端口", "先补这个环境自己的 host 和 port。", {
        env: "pd",
        target: "com_redis",
      }),
    ).toMatchObject({
      ok: false,
      code: "NOT_CONFIGURED",
      env: "pd",
      target: "com_redis",
    });
  });
});
