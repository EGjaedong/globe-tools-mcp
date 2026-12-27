import { access } from "node:fs/promises";
import type { McpServer } from "@modelcontextprotocol/sdk/server/mcp.js";
import { z } from "zod";
import {
  DEFAULT_ENV,
  ENV_NAMES,
  commandPaths,
  targetEndpoint,
  type EnvName,
  type TargetName,
} from "../config.js";
import { ErrorCode, toolFailure } from "../errors.js";
import { logger } from "../logger.js";
import { defaultProbeDeps, probeLocalPort, type ProbeDeps } from "../net/probe.js";
import { runCommand, tunnelEnv } from "../proc/spawn.js";
import { toolFailureResult, toolText } from "./result.js";

const TUNNEL_TIMEOUT_MS = 20000;
const FORWARD_TARGETS = ["com_redis", "aurora"] as const;

export type TunnelDeps = {
  probe: ProbeDeps;
  tunnelBin: string;
  run: typeof runCommand;
};

export async function startTunnel(
  env: EnvName,
  target: Exclude<TargetName, "eks">,
  deps: TunnelDeps,
) {
  const endpoint = targetEndpoint(env, target);
  if (!endpoint) {
    return toolFailure(
      ErrorCode.NOT_CONFIGURED,
      `${env} 还没有 ${target} 自己的本地转发`,
      "先给这个环境配置自己的 host 和 port。不要启动其他环境的隧道来代替。",
      { env, target },
    );
  }

  try {
    await probeLocalPort(endpoint.host, endpoint.port, deps.probe);
    return {
      ok: true as const,
      env,
      target,
      action: "already_listening",
      started: false,
      host: endpoint.host,
      port: endpoint.port,
      note: "只确认了请求的这个端口。没有探测另一个后端，也没有检查远端健康。",
    };
  } catch {
    // Port is down; start the forward below.
  }

  try {
    await access(deps.tunnelBin);
  } catch {
    return toolFailure(
      ErrorCode.TUNNEL_BIN_MISSING,
      "找不到 utm-tunnel",
      "确认工程里的 scripts/utm-tunnel 存在且可执行。",
      { env, target },
    );
  }

  let result;
  try {
    result = await deps.run(deps.tunnelBin, ["start", env], TUNNEL_TIMEOUT_MS, tunnelEnv());
  } catch {
    return toolFailure(
      ErrorCode.TUNNEL_START_FAILED,
      "utm-tunnel start 没有启动成功",
      "在本机终端查看 UTM 虚拟机是否可 SSH。MCP 不返回脚本的原始输出。",
      { env, target },
    );
  }

  if (result.timedOut) {
    return toolFailure(ErrorCode.TUNNEL_TIMEOUT, "utm-tunnel start 超时", "稍后只再检查这一个目标。", {
      env,
      target,
    });
  }
  if (result.code !== 0) {
    return toolFailure(
      ErrorCode.TUNNEL_START_FAILED,
      "utm-tunnel start 失败",
      "在本机终端确认能 SSH 到 UTM 虚拟机。关闭转发用 utm-tunnel stop。",
      { env, target },
    );
  }

  try {
    await probeLocalPort(endpoint.host, endpoint.port, deps.probe);
  } catch {
    return toolFailure(
      ErrorCode.PORT_NOT_LISTENING,
      `utm-tunnel 已返回，但 ${endpoint.host}:${endpoint.port} 仍未监听`,
      "现有转发进程可能还在，但这个端口没起来。本期不提供停止工具，需要时在终端执行 utm-tunnel stop。",
      { env, target },
    );
  }

  return {
    ok: true as const,
    env,
    target,
    action: "started",
    started: true,
    host: endpoint.host,
    port: endpoint.port,
    note: "只确认了请求的这个端口。没有探测另一个后端。",
  };
}

export function registerTunnelStartTool(server: McpServer, deps?: Partial<TunnelDeps>): void {
  const resolved: TunnelDeps = {
    probe: deps?.probe ?? defaultProbeDeps,
    tunnelBin: deps?.tunnelBin ?? commandPaths().utmTunnel,
    run: deps?.run ?? runCommand,
  };

  server.registerTool(
    "globe_tunnel_start",
    {
      title: "Start Globe tunnel",
      description:
        "启动指定环境的一个本地转发。端口已在听时直接返回。不启动 utm-vpn，不执行 sudo。默认环境是 pd。关闭转发用 utm-tunnel stop。",
      inputSchema: {
        env: z.enum(ENV_NAMES).default(DEFAULT_ENV),
        target: z.enum(FORWARD_TARGETS),
      },
      annotations: {
        readOnlyHint: false,
        destructiveHint: false,
        idempotentHint: true,
        openWorldHint: true,
      },
    },
    async ({ env, target }) => {
      logger.debug(`globe_tunnel_start env=${env} target=${target}`);
      const result = await startTunnel(env, target, resolved);
      logger.info(`globe_tunnel_start ${result.ok ? result.action : result.code}`);
      return result.ok ? toolText(result) : toolFailureResult(result);
    },
  );
}
