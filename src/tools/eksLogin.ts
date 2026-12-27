import type { McpServer } from "@modelcontextprotocol/sdk/server/mcp.js";
import { access } from "node:fs/promises";
import { z } from "zod";
import {
  DEFAULT_ENV,
  ENV_NAMES,
  commandPaths,
  loadEnvironment,
  runtimePaths,
  type EnvName,
} from "../config.js";
import { readAwsCredentials } from "../creds/credentials.js";
import { awsEnv } from "../creds/env.js";
import { expectedIdentity, identityMatches } from "../creds/identity.js";
import { classifyStsFailure, readStsIdentity } from "../creds/sts.js";
import { ErrorCode, toolFailure } from "../errors.js";
import { logger } from "../logger.js";
import { ensureKubeDir, isolatedKubeconfigPath, setClusterProxyUrl } from "../kube/kubeconfig.js";
import { defaultProbeDeps, type ProbeDeps } from "../net/probe.js";
import { socksListening, socksStartArgs } from "../net/socks.js";
import { runCommandCapture, tunnelEnv, type CaptureResult } from "../proc/spawn.js";
import { toolFailureResult, toolText } from "./result.js";

export type EksLoginDeps = {
  vars: NodeJS.ProcessEnv;
  home: string;
  awsBin: string;
  kubectlBin: string;
  sshBin: string;
  probe: ProbeDeps;
  exists: (file: string) => Promise<boolean>;
  run: (
    file: string,
    args: string[],
    timeoutMs: number,
    env: NodeJS.ProcessEnv,
  ) => Promise<CaptureResult>;
};

const STS_TIMEOUT_MS = 15000;
const KUBECONFIG_TIMEOUT_MS = 20000;
const KUBECTL_TIMEOUT_MS = 20000;
const SOCKS_TIMEOUT_MS = 15000;

export async function loginEks(env: EnvName, deps: EksLoginDeps) {
  const credentials = readAwsCredentials(deps.vars);
  if (!credentials) {
    return toolFailure(
      ErrorCode.MISSING_CREDENTIALS,
      "还没有可用的 AWS 临时凭证",
      "把 Access keys 写入项目根目录 .env 后重启 MCP。不要把密钥发到对话里。",
      { env },
    );
  }

  const config = loadEnvironment(env, deps.vars);
  if (!(await deps.exists(deps.awsBin))) {
    return toolFailure(ErrorCode.AWS_BIN_MISSING, "找不到 aws", "确认本机已安装 AWS CLI。", { env });
  }

  let sts;
  try {
    sts = await deps.run(
      deps.awsBin,
      ["sts", "get-caller-identity", "--output", "json"],
      STS_TIMEOUT_MS,
      awsEnv(credentials, config.region, deps.vars),
    );
  } catch {
    return toolFailure(ErrorCode.STS_UNREACHABLE, "无法调用 STS", "确认本机能访问 AWS STS。", { env });
  }

  const identity = readStsIdentity(sts);
  if (!identity) {
    const code = classifyStsFailure(sts);
    const expired = code === ErrorCode.CREDENTIALS_EXPIRED;
    return toolFailure(
      code,
      expired ? "AWS 临时凭证已过期" : "STS 身份核验失败",
      expired
        ? "更新项目根目录 .env 里的临时凭证后重启 MCP。不要把密钥发到对话里。"
        : "检查 .env 里的临时凭证是否完整，然后重启 MCP。",
      { env },
    );
  }

  const expected = expectedIdentity(env, deps.vars);
  if (!identityMatches(identity, expected)) {
    return toolFailure(
      ErrorCode.IDENTITY_MISMATCH,
      `当前身份不是 ${expected.account} 的 ${expected.role}`,
      "换成该环境的只读角色凭证，更新 .env 后重启 MCP。",
      { env },
    );
  }

  if (!config.cluster || !config.namespace) {
    return toolFailure(
      ErrorCode.NOT_CONFIGURED,
      `${env} 还没有集群或 namespace`,
      "先补这个环境自己的 GLOBE_*_CLUSTER 和 GLOBE_*_NAMESPACE。",
      { env },
    );
  }

  if (!(await deps.exists(deps.kubectlBin))) {
    return toolFailure(ErrorCode.KUBECTL_BIN_MISSING, "找不到 kubectl", "确认本机已安装 kubectl。", { env });
  }

  const socksReady = await ensureSocks(deps);
  if (!socksReady) {
    return toolFailure(
      ErrorCode.TCP_UNREACHABLE,
      "本机 SOCKS 127.0.0.1:1080 没有起来",
      "确认能 SSH 到 UTM 虚拟机。登录工具会尝试启动 SOCKS，不启动 VPN。",
      { env, target: "eks" },
    );
  }

  const kubeconfigPath = isolatedKubeconfigPath(deps.home);
  const commandEnv = awsEnv(credentials, config.region, { ...deps.vars, HOME: deps.home });
  try {
    await ensureKubeDir(kubeconfigPath);
    const updated = await deps.run(
      deps.awsBin,
      [
        "eks",
        "update-kubeconfig",
        "--name",
        config.cluster,
        "--region",
        config.region,
        "--kubeconfig",
        kubeconfigPath,
        "--alias",
        config.context,
      ],
      KUBECONFIG_TIMEOUT_MS,
      commandEnv,
    );
    if (updated.timedOut || updated.code !== 0) {
      return toolFailure(
        ErrorCode.KUBE_CHECK_FAILED,
        "没能写入隔离 kubeconfig",
        "确认凭证仍有效，并且本机能访问 EKS 管理 API。",
        { env },
      );
    }
    await setClusterProxyUrl(kubeconfigPath);
  } catch {
    return toolFailure(
      ErrorCode.KUBECONFIG_UNSAFE,
      "隔离 kubeconfig 写入失败",
      "确认 ~/.kube 可写。这个工具不会改默认 kubeconfig。",
      { env },
    );
  }

  let canI;
  try {
    canI = await deps.run(
      deps.kubectlBin,
      [
        "--kubeconfig",
        kubeconfigPath,
        "--context",
        config.context,
        "--namespace",
        config.namespace,
        "--request-timeout=15s",
        "auth",
        "can-i",
        "list",
        "pods",
      ],
      KUBECTL_TIMEOUT_MS,
      commandEnv,
    );
  } catch {
    return toolFailure(
      ErrorCode.TCP_UNREACHABLE,
      "无法通过 SOCKS 访问 Kubernetes API",
      "确认 127.0.0.1:1080 在听，并且 UTM 能到达该环境的 EKS API。",
      { env, target: "eks" },
    );
  }

  const verdict = canI.stdout.trim();
  if (verdict === "yes") {
    return {
      ok: true as const,
      env,
      account: identity.account,
      role: identity.role,
      context: config.context,
      namespace: config.namespace,
      cluster: config.cluster,
      kubeconfig: kubeconfigPath,
      canListPods: true as const,
    };
  }
  if (verdict === "no") {
    return toolFailure(
      ErrorCode.KUBERNETES_FORBIDDEN,
      `当前身份不能列出 ${config.namespace} 的 Pod`,
      "确认使用的是该环境的只读角色，并且该角色已映射进集群。",
      { env },
    );
  }
  return toolFailure(
    canI.timedOut ? ErrorCode.TCP_UNREACHABLE : ErrorCode.KUBE_CHECK_FAILED,
    "Kubernetes 权限检查没有完成",
    "确认 SOCKS 可用后只再登录这一个环境。",
    { env, target: "eks" },
  );
}

async function ensureSocks(deps: EksLoginDeps): Promise<boolean> {
  if (await socksListening(deps.probe)) {
    return true;
  }
  try {
    const started = await deps.run(deps.sshBin, socksStartArgs(), SOCKS_TIMEOUT_MS, tunnelEnv(deps.vars));
    if (started.timedOut || started.code !== 0) {
      return false;
    }
  } catch {
    return false;
  }
  return socksListening(deps.probe);
}

export function defaultEksLoginDeps(): EksLoginDeps {
  const paths = commandPaths();
  return {
    vars: process.env,
    home: runtimePaths().home,
    awsBin: paths.aws,
    kubectlBin: paths.kubectl,
    sshBin: "/usr/bin/ssh",
    probe: defaultProbeDeps,
    exists: async (file) => {
      try {
        await access(file);
        return true;
      } catch {
        return false;
      }
    },
    run: runCommandCapture,
  };
}

export function registerEksLoginTool(server: McpServer, deps: EksLoginDeps = defaultEksLoginDeps()): void {
  server.registerTool(
    "globe_eks_login",
    {
      title: "Globe EKS login",
      description:
        "核验指定环境的 AWS 身份，写入独立 kubeconfig，并用 Kubernetes 权限检查确认能查看目标 namespace。默认环境是 pd。不返回凭证。",
      inputSchema: {
        env: z.enum(ENV_NAMES).default(DEFAULT_ENV),
      },
      annotations: {
        readOnlyHint: false,
        destructiveHint: false,
        idempotentHint: true,
        openWorldHint: true,
      },
    },
    async ({ env }) => {
      logger.debug(`globe_eks_login env=${env}`);
      const result = await loginEks(env, deps);
      logger.info(`globe_eks_login ${result.ok ? "ok" : result.code}`);
      return result.ok ? toolText(result) : toolFailureResult(result);
    },
  );
}
