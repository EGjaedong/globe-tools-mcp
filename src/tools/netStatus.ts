import type { McpServer } from "@modelcontextprotocol/sdk/server/mcp.js";
import { z } from "zod";
import {
  DEFAULT_ENV,
  ENV_NAMES,
  TARGET_NAMES,
  targetEndpoint,
  type EnvName,
  type TargetName,
} from "../config.js";
import { ErrorCode, toolFailure } from "../errors.js";
import { logger } from "../logger.js";
import {
  ProbeError,
  defaultProbeDeps,
  isSyntheticAddress,
  probeLocalPort,
  probeTcp,
  resolveIpv4,
  type ProbeDeps,
} from "../net/probe.js";
import { toolFailureResult, toolText } from "./result.js";

const EKS_DIRECT_NEXT =
  "此工具只检查直连。可在本机运行 scripts/utm-up pd 启动 SOCKS，再单独验证 EKS HTTPS。";

export async function checkNetStatus(
  env: EnvName,
  target: TargetName,
  deps: ProbeDeps = defaultProbeDeps,
) {
  const endpoint = targetEndpoint(env, target);
  if (!endpoint) {
    return toolFailure(
      ErrorCode.NOT_CONFIGURED,
      `${env} 还没有 ${target} 自己的地址`,
      "先补这个环境自己的 host 和 port。不要改用其他环境的地址。",
      { env, target },
    );
  }

  if (target !== "eks") {
    try {
      await probeLocalPort(endpoint.host, endpoint.port, deps);
      return {
        ok: true as const,
        env,
        target,
        check: "local_port",
        host: endpoint.host,
        port: endpoint.port,
        remoteChecked: false,
        note: "本地端口在监听，不代表远端服务健康。",
      };
    } catch {
      return toolFailure(
        ErrorCode.TCP_UNREACHABLE,
        `${env} 的 ${target} 本地端口 ${endpoint.host}:${endpoint.port} 没有在听`,
        "先确认该环境自己的转发已启动。",
        { env, target },
      );
    }
  }

  let addresses: string[];
  try {
    addresses = await resolveIpv4(endpoint.host, deps);
  } catch (error) {
    const message = error instanceof ProbeError ? error.message : "DNS 解析失败";
    return toolFailure(ErrorCode.DNS_FAILED, message, EKS_DIRECT_NEXT, {
      env,
      target,
    });
  }

  if (addresses.every((address) => isSyntheticAddress(address))) {
    return toolFailure(
      ErrorCode.UNEXPECTED_ADDRESS,
      `${endpoint.host} 解析到合成地址 ${addresses.join(", ")}，这不代表集群已连通`,
      EKS_DIRECT_NEXT,
      { env, target },
    );
  }

  const candidates = addresses.filter((address) => !isSyntheticAddress(address));

  if (candidates.length === 0) {
    return toolFailure(
      ErrorCode.UNEXPECTED_ADDRESS,
      `${endpoint.host} 的解析结果不在该环境允许的地址范围内`,
      EKS_DIRECT_NEXT,
      { env, target },
    );
  }

  for (const address of candidates) {
    try {
      await probeTcp(address, endpoint.port, deps);
      return {
        ok: true as const,
        env,
        target,
        check: "tcp",
        host: endpoint.host,
        port: endpoint.port,
        addresses,
        address,
        note: "TCP 连通只说明 443 可达，不代表 API 或工作负载健康。",
      };
    } catch {
      // Try the next resolved address within the same check.
    }
  }

  return toolFailure(
    ErrorCode.TCP_UNREACHABLE,
    `${env} 的 EKS API 直连 TCP 不可达`,
    EKS_DIRECT_NEXT,
    { env, target },
  );
}

export function registerNetStatusTool(server: McpServer, deps: ProbeDeps = defaultProbeDeps): void {
  server.registerTool(
    "globe_net_status",
    {
      title: "Globe network status",
      description:
        "只检查指定环境的一个目标。eks 检查本机 DNS 和直连 TCP，不验证 SOCKS。com_redis 和 aurora 只检查本地转发端口，不访问数据库。默认环境是 pd。",
      inputSchema: {
        env: z.enum(ENV_NAMES).default(DEFAULT_ENV),
        target: z.enum(TARGET_NAMES),
      },
      annotations: {
        readOnlyHint: true,
        destructiveHint: false,
        idempotentHint: true,
        openWorldHint: true,
      },
    },
    async ({ env, target }) => {
      logger.debug(`globe_net_status env=${env} target=${target}`);
      const result = await checkNetStatus(env, target, deps);
      logger.info(`globe_net_status ${result.ok ? "ok" : result.code}`);
      return result.ok ? toolText(result) : toolFailureResult(result);
    },
  );
}
