import { mkdtemp, readFile, rm, writeFile } from "node:fs/promises";
import os from "node:os";
import path from "node:path";
import { afterEach, describe, expect, it } from "vitest";
import { loginEks, type EksLoginDeps } from "../src/tools/eksLogin.js";
import type { CaptureResult } from "../src/proc/spawn.js";

const SECRET_KEY = "ASIAEXAMPLEKEY";
const SECRET_VALUE = "super-secret-value";
const SECRET_TOKEN = "session-token-value";

const temps: string[] = [];

afterEach(async () => {
  await Promise.all(temps.splice(0).map((dir) => rm(dir, { recursive: true, force: true })));
});

function pdVars(extra: NodeJS.ProcessEnv = {}): NodeJS.ProcessEnv {
  return {
    GLOBE_PD_CLUSTER: "isg-com-prod-wl-pd-kc-1",
    GLOBE_PD_NAMESPACE: "isg-omcom-pd-dno-kns",
    GLOBE_PD_EKS_HOST: "pd-eks.example",
    GLOBE_PD_EKS_PORT: "443",
    GLOBE_PD_ACCOUNT: "071564830985",
    GLOBE_PD_ROLE: "AC2-ISG-OMCOM-PD-CORE-EKSRO",
    AWS_ACCESS_KEY_ID: SECRET_KEY,
    AWS_SECRET_ACCESS_KEY: SECRET_VALUE,
    AWS_SESSION_TOKEN: SECRET_TOKEN,
    ...extra,
  };
}

function capture(partial: Partial<CaptureResult> = {}): CaptureResult {
  return {
    code: 0,
    timedOut: false,
    stdout: "",
    stderr: "",
    ...partial,
  };
}

async function tempHome(): Promise<string> {
  const dir = await mkdtemp(path.join(os.tmpdir(), "globe-eks-"));
  temps.push(dir);
  return dir;
}

function deps(home: string, overrides: Partial<EksLoginDeps> = {}): EksLoginDeps {
  return {
    vars: pdVars(),
    home,
    awsBin: "/opt/homebrew/bin/aws",
    kubectlBin: "/usr/local/bin/kubectl",
    sshBin: "/usr/bin/ssh",
    probe: {
      lookup: async () => ["10.0.0.1"],
      connect: async () => undefined,
    },
    exists: async () => true,
    run: async () => capture(),
    ...overrides,
  };
}

describe("globe_eks_login", () => {
  it("缺凭证时不调用 STS", async () => {
    const home = await tempHome();
    let stsCalled = false;
    const result = await loginEks(
      "pd",
      deps(home, {
        vars: pdVars({
          AWS_ACCESS_KEY_ID: "",
          AWS_SECRET_ACCESS_KEY: "",
          AWS_SESSION_TOKEN: "",
        }),
        run: async (_file, args) => {
          if (args.includes("get-caller-identity")) {
            stsCalled = true;
          }
          return capture();
        },
      }),
    );

    expect(stsCalled).toBe(false);
    expect(result.ok).toBe(false);
    if (!result.ok) {
      expect(result.code).toBe("MISSING_CREDENTIALS");
    }
    expect(JSON.stringify(result)).not.toContain(SECRET_KEY);
  });

  it("STS 判定凭证过期时不写 kubeconfig", async () => {
    const home = await tempHome();
    let wroteKubeconfig = false;
    const result = await loginEks(
      "pd",
      deps(home, {
        run: async (_file, args) => {
          if (args.includes("update-kubeconfig")) {
            wroteKubeconfig = true;
          }
          if (args.includes("get-caller-identity")) {
            return capture({
              code: 255,
              stderr: "An error occurred (ExpiredToken) when calling the GetCallerIdentity operation: Token expired",
            });
          }
          return capture();
        },
      }),
    );

    expect(wroteKubeconfig).toBe(false);
    expect(result.ok).toBe(false);
    if (!result.ok) {
      expect(result.code).toBe("CREDENTIALS_EXPIRED");
    }
    expect(JSON.stringify(result)).not.toContain(SECRET_TOKEN);
  });

  it("账号或角色不匹配时拒绝登录", async () => {
    const home = await tempHome();
    const result = await loginEks(
      "pd",
      deps(home, {
        run: async (_file, args) => {
          if (args.includes("get-caller-identity")) {
            return capture({
              stdout: JSON.stringify({
                Account: "741553940416",
                Arn: "arn:aws:sts::741553940416:assumed-role/AWSReservedSSO_AC2-ISG-OMCOM-NPD-CORE-EKSWO_abc/user",
                UserId: "AROAEXAMPLE:user",
              }),
            });
          }
          return capture();
        },
      }),
    );

    expect(result.ok).toBe(false);
    if (!result.ok) {
      expect(result.code).toBe("IDENTITY_MISMATCH");
    }
  });

  it("身份通过且 can-i 为 yes 时登录成功，结果不含凭证", async () => {
    const home = await tempHome();
    const kubeconfigPath = path.join(home, ".kube", "globe-mcp.yaml");
    const defaultKube = path.join(home, ".kube", "config");
    await writeFile(defaultKube, "current-context: nft\n", { encoding: "utf8" }).catch(async () => {
      const { mkdir } = await import("node:fs/promises");
      await mkdir(path.dirname(defaultKube), { recursive: true });
      await writeFile(defaultKube, "current-context: nft\n", "utf8");
    });

    const seen: string[] = [];
    const result = await loginEks(
      "pd",
      deps(home, {
        run: async (file, args) => {
          seen.push([file, ...args].join(" "));
          if (args.includes("get-caller-identity")) {
            return capture({
              stdout: JSON.stringify({
                Account: "071564830985",
                Arn: "arn:aws:sts::071564830985:assumed-role/AWSReservedSSO_AC2-ISG-OMCOM-PD-CORE-EKSRO_a801b993301031b8/user",
                UserId: "AROAEXAMPLE:user",
              }),
            });
          }
          if (args.includes("update-kubeconfig")) {
            const kubeconfigIndex = args.indexOf("--kubeconfig");
            const target = args[kubeconfigIndex + 1];
            if (!target) {
              return capture({ code: 1, stderr: "missing kubeconfig" });
            }
            const { mkdir } = await import("node:fs/promises");
            await mkdir(path.dirname(target), { recursive: true });
            await writeFile(
              target,
              [
                "apiVersion: v1",
                "kind: Config",
                "clusters:",
                "- cluster:",
                "    server: https://pd-eks.example",
                "  name: pd",
                "contexts:",
                "- context:",
                "    cluster: pd",
                "    user: pd",
                "    namespace: isg-omcom-pd-dno-kns",
                "  name: globe-pd",
                "current-context: globe-pd",
                "users:",
                "- name: pd",
                "  user:",
                "    exec:",
                "      command: aws",
                "",
              ].join("\n"),
              "utf8",
            );
            return capture();
          }
          if (args.includes("can-i")) {
            return capture({ stdout: "yes\n" });
          }
          return capture();
        },
      }),
    );

    expect(result).toMatchObject({
      ok: true,
      env: "pd",
      account: "071564830985",
      role: "AC2-ISG-OMCOM-PD-CORE-EKSRO",
      context: "globe-pd",
      namespace: "isg-omcom-pd-dno-kns",
      kubeconfig: kubeconfigPath,
      canListPods: true,
    });
    const published = JSON.stringify(result);
    expect(published).not.toContain(SECRET_KEY);
    expect(published).not.toContain(SECRET_VALUE);
    expect(published).not.toContain(SECRET_TOKEN);
    expect(seen.some((item) => item.includes("update-kubeconfig") && item.includes(kubeconfigPath))).toBe(true);
    expect(seen.some((item) => item.includes("can-i") && item.includes("globe-pd"))).toBe(true);
    expect(await readFile(defaultKube, "utf8")).toBe("current-context: nft\n");
    expect(await readFile(kubeconfigPath, "utf8")).toContain("socks5://127.0.0.1:1080");
  });

  it("can-i 为 no 时返回权限不足", async () => {
    const home = await tempHome();
    const result = await loginEks(
      "pd",
      deps(home, {
        run: async (_file, args) => {
          if (args.includes("get-caller-identity")) {
            return capture({
              stdout: JSON.stringify({
                Account: "071564830985",
                Arn: "arn:aws:sts::071564830985:assumed-role/AWSReservedSSO_AC2-ISG-OMCOM-PD-CORE-EKSRO_a801b993301031b8/user",
                UserId: "AROAEXAMPLE:user",
              }),
            });
          }
          if (args.includes("update-kubeconfig")) {
            const kubeconfigIndex = args.indexOf("--kubeconfig");
            const target = args[kubeconfigIndex + 1];
            if (target) {
              const { mkdir } = await import("node:fs/promises");
              await mkdir(path.dirname(target), { recursive: true });
              await writeFile(target, "kind: Config\nclusters:\n- name: pd\n  cluster:\n    server: https://pd-eks.example\n", "utf8");
            }
            return capture();
          }
          if (args.includes("can-i")) {
            return capture({ code: 1, stdout: "no\n" });
          }
          return capture();
        },
      }),
    );

    expect(result.ok).toBe(false);
    if (!result.ok) {
      expect(result.code).toBe("KUBERNETES_FORBIDDEN");
    }
  });

  it("SOCKS 未监听时启动代理，且 SSH 环境不含 AWS 凭证", async () => {
    const home = await tempHome();
    let socksUp = false;
    let sshEnv: NodeJS.ProcessEnv | undefined;
    const result = await loginEks(
      "pd",
      deps(home, {
        probe: {
          lookup: async () => ["10.0.0.1"],
          connect: async (address, port) => {
            if (address === "127.0.0.1" && port === 1080 && !socksUp) {
              throw new Error("down");
            }
          },
        },
        run: async (file, args, _timeout, env) => {
          if (file === "/usr/bin/ssh") {
            sshEnv = env;
            socksUp = true;
            return capture();
          }
          if (args.includes("get-caller-identity")) {
            return capture({
              stdout: JSON.stringify({
                Account: "071564830985",
                Arn: "arn:aws:sts::071564830985:assumed-role/AWSReservedSSO_AC2-ISG-OMCOM-PD-CORE-EKSRO_a801b993301031b8/user",
                UserId: "AROAEXAMPLE:user",
              }),
            });
          }
          if (args.includes("update-kubeconfig")) {
            const target = args[args.indexOf("--kubeconfig") + 1];
            if (target) {
              const { mkdir } = await import("node:fs/promises");
              await mkdir(path.dirname(target), { recursive: true });
              await writeFile(target, "kind: Config\nclusters:\n- cluster:\n    server: https://pd-eks.example\n  name: pd\n", "utf8");
            }
            return capture();
          }
          if (args.includes("can-i")) {
            return capture({ stdout: "yes\n" });
          }
          return capture();
        },
      }),
    );

    expect(result.ok).toBe(true);
    expect(sshEnv?.AWS_ACCESS_KEY_ID).toBeUndefined();
    expect(sshEnv?.AWS_SECRET_ACCESS_KEY).toBeUndefined();
    expect(sshEnv?.AWS_SESSION_TOKEN).toBeUndefined();
  });
});
