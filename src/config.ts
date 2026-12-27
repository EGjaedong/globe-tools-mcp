import os from "node:os";
import path from "node:path";
import { fileURLToPath } from "node:url";

export const DEFAULT_ENV = "pd" as const;

/** 当前只启用 pd。以后加环境时，仍用同一套 GLOBE_<ENV>_* 变量。 */
export const ENV_NAMES = ["pd"] as const;

export type EnvName = (typeof ENV_NAMES)[number];

export const TARGET_NAMES = ["eks", "com_redis", "aurora"] as const;

export type TargetName = (typeof TARGET_NAMES)[number];

export const AWS_REGION = "ap-southeast-1";

export type TcpEndpoint = {
  host: string;
  port: number;
};

export type EnvConfig = {
  env: EnvName;
  region: string;
  cluster?: string;
  namespace?: string;
  context: string;
  eks?: TcpEndpoint;
  forwards: Partial<Record<Exclude<TargetName, "eks">, TcpEndpoint>>;
};

export function isEnvName(value: string): value is EnvName {
  return (ENV_NAMES as readonly string[]).includes(value);
}

function envKey(env: EnvName, suffix: string): string {
  return `GLOBE_${env.toUpperCase()}_${suffix}`;
}

function readText(vars: NodeJS.ProcessEnv, key: string): string | undefined {
  const value = vars[key]?.trim();
  return value ? value : undefined;
}

function readPort(vars: NodeJS.ProcessEnv, key: string): number | undefined {
  const raw = readText(vars, key);
  if (!raw) {
    return undefined;
  }
  const port = Number(raw);
  if (!Number.isInteger(port) || port <= 0 || port > 65535) {
    return undefined;
  }
  return port;
}

function readEndpoint(
  vars: NodeJS.ProcessEnv,
  env: EnvName,
  target: TargetName,
): TcpEndpoint | undefined {
  const prefix = target.toUpperCase();
  const host = readText(vars, envKey(env, `${prefix}_HOST`));
  const port = readPort(vars, envKey(env, `${prefix}_PORT`));
  if (!host || port === undefined) {
    return undefined;
  }
  return { host, port };
}

/** 从进程环境读取某个环境的非密钥配置。AWS 凭证不从这里返回。 */
export function loadEnvironment(env: EnvName, vars: NodeJS.ProcessEnv = process.env): EnvConfig {
  const forwards: EnvConfig["forwards"] = {};
  const comRedis = readEndpoint(vars, env, "com_redis");
  const aurora = readEndpoint(vars, env, "aurora");
  if (comRedis) {
    forwards.com_redis = comRedis;
  }
  if (aurora) {
    forwards.aurora = aurora;
  }

  return {
    env,
    region: readText(vars, envKey(env, "REGION")) ?? AWS_REGION,
    cluster: readText(vars, envKey(env, "CLUSTER")),
    namespace: readText(vars, envKey(env, "NAMESPACE")),
    context: `globe-${env}`,
    eks: readEndpoint(vars, env, "eks"),
    forwards,
  };
}

/** 该环境还没有自己的地址时返回 undefined。调用方不能改用另一个环境的 host 或 port。 */
export function targetEndpoint(
  env: EnvName,
  target: TargetName,
  vars: NodeJS.ProcessEnv = process.env,
): TcpEndpoint | undefined {
  const config = loadEnvironment(env, vars);
  if (target === "eks") {
    return config.eks;
  }
  return config.forwards[target];
}

/** 给 agent 看的环境信息。不包含 AWS 凭证。 */
export function publicEnvironment(env: EnvName, vars: NodeJS.ProcessEnv = process.env) {
  const config = loadEnvironment(env, vars);
  return {
    env: config.env,
    region: config.region,
    cluster: config.cluster ?? null,
    namespace: config.namespace ?? null,
    context: config.context,
    eks: config.eks ?? null,
    com_redis: config.forwards.com_redis ?? null,
    aurora: config.forwards.aurora ?? null,
  };
}

export type RuntimePaths = {
  home: string;
  runtimeDir: string;
  socketPath: string;
  kubeconfigPath: string;
};

export function runtimePaths(home = os.homedir()): RuntimePaths {
  const runtimeDir = path.join(home, ".globe-mcp");
  return {
    home,
    runtimeDir,
    socketPath: path.join(runtimeDir, "cred.sock"),
    kubeconfigPath: path.join(home, ".kube", "globe-mcp.yaml"),
  };
}

export type CommandPaths = {
  aws: string;
  kubectl: string;
  utmTunnel: string;
};

export function commandPaths(env: NodeJS.ProcessEnv = process.env): CommandPaths {
  const home = env.HOME && env.HOME.length > 0 ? env.HOME : os.homedir();
  return {
    aws: env.GLOBE_AWS_BIN || "/opt/homebrew/bin/aws",
    kubectl: env.GLOBE_KUBECTL_BIN || "/usr/local/bin/kubectl",
    utmTunnel:
      env.GLOBE_UTM_TUNNEL_BIN ||
      path.join(path.resolve(path.dirname(fileURLToPath(import.meta.url)), ".."), "scripts", "utm-tunnel"),
  };
}
