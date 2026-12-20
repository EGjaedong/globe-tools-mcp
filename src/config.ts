import os from "node:os";
import path from "node:path";

/** 非生产账号。生产账号不进入这张表。 */
export const AWS_ACCOUNT = "741553940416";

/** Access portal 上的权限集名称。STS 里的实际角色名在登录时再核对。 */
export const AWS_ROLE_NAME = "AC2-ISG-OMCOM-NPD-CORE-EKSWO";

export const DENIED_ACCOUNTS = ["071564830985"] as const;

export const AWS_REGION = "ap-southeast-1";

/** EKS 走 utm-vpn 的网段。dv、st、nft 共用这条路径，主机和端口按环境分开。 */
export const EKS_CIDR = "10.190.0.0/16";

export const ENV_NAMES = ["dv", "st", "nft"] as const;

export type EnvName = (typeof ENV_NAMES)[number];

export const TARGET_NAMES = ["eks", "com_redis", "aurora"] as const;

export type TargetName = (typeof TARGET_NAMES)[number];

export type TcpEndpoint = {
  host: string;
  port: number;
};

export type EksEndpoint = TcpEndpoint & {
  cidr: string;
};

export type EnvConfig = {
  env: EnvName;
  region: typeof AWS_REGION;
  cluster: string;
  namespace: string;
  context: string;
  eks?: EksEndpoint;
  forwards?: Partial<Record<Exclude<TargetName, "eks">, TcpEndpoint>>;
};

export const ENVIRONMENTS: Record<EnvName, EnvConfig> = {
  dv: {
    env: "dv",
    region: AWS_REGION,
    cluster: "isg-com-nonprod-wl-dv-kc-1",
    namespace: "isg-omcom-dv-dno-kns",
    context: "globe-dv",
    eks: {
      host: "891304597DACD540E056C37336DC1FEA.yl4.ap-southeast-1.eks.amazonaws.com",
      port: 443,
      cidr: EKS_CIDR,
    },
  },
  st: {
    env: "st",
    region: AWS_REGION,
    cluster: "isg-com-nonprod-wl-st-kc-1",
    namespace: "isg-omcom-st-dno-kns",
    context: "globe-st",
  },
  nft: {
    env: "nft",
    region: AWS_REGION,
    cluster: "isg-com-nonprod-wl-nft-kc-1",
    namespace: "isg-omcom-nft-dno-kns",
    context: "globe-nft",
    eks: {
      host: "D56AC29569C0711D85D0B35E8E6E0A39.gr7.ap-southeast-1.eks.amazonaws.com",
      port: 443,
      cidr: EKS_CIDR,
    },
    forwards: {
      com_redis: { host: "127.0.0.1", port: 16379 },
      aurora: { host: "127.0.0.1", port: 1769 },
    },
  },
};

export function isEnvName(value: string): value is EnvName {
  return (ENV_NAMES as readonly string[]).includes(value);
}

/** 该环境还没有自己的地址时返回 undefined。调用方不能改用另一个环境的 host 或 port。 */
export function targetEndpoint(env: EnvName, target: TargetName): TcpEndpoint | undefined {
  const config = ENVIRONMENTS[env];
  if (target === "eks") {
    return config.eks;
  }
  return config.forwards?.[target];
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
    utmTunnel: env.GLOBE_UTM_TUNNEL_BIN || path.join(home, "bin", "utm-tunnel"),
  };
}
