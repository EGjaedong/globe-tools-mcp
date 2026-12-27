import type { EnvName, TargetName } from "./config.js";

/** 工具失败时返回的稳定错误码。消息可以改，码不能改。 */
export const ErrorCode = {
  MISSING_CREDENTIALS: "MISSING_CREDENTIALS",
  CREDENTIALS_EXPIRED: "CREDENTIALS_EXPIRED",
  CREDENTIALS_INVALID: "CREDENTIALS_INVALID",
  IDENTITY_MISMATCH: "IDENTITY_MISMATCH",
  DNS_FAILED: "DNS_FAILED",
  TCP_UNREACHABLE: "TCP_UNREACHABLE",
  KUBERNETES_FORBIDDEN: "KUBERNETES_FORBIDDEN",
  UNEXPECTED_ADDRESS: "UNEXPECTED_ADDRESS",
  STS_UNREACHABLE: "STS_UNREACHABLE",
  STS_FAILED: "STS_FAILED",
  ENV_NOT_ENABLED: "ENV_NOT_ENABLED",
  NOT_CONFIGURED: "NOT_CONFIGURED",
  AWS_BIN_MISSING: "AWS_BIN_MISSING",
  KUBECTL_BIN_MISSING: "KUBECTL_BIN_MISSING",
  TUNNEL_BIN_MISSING: "TUNNEL_BIN_MISSING",
  TUNNEL_START_FAILED: "TUNNEL_START_FAILED",
  TUNNEL_TIMEOUT: "TUNNEL_TIMEOUT",
  PORT_NOT_LISTENING: "PORT_NOT_LISTENING",
  KUBECONFIG_UNSAFE: "KUBECONFIG_UNSAFE",
  KUBE_CHECK_FAILED: "KUBE_CHECK_FAILED",
  PARSE_ERROR: "PARSE_ERROR",
  SOCKET_UNAVAILABLE: "SOCKET_UNAVAILABLE",
  BUSY: "BUSY",
  CLAIRVOYANCE_UNREACHABLE: "CLAIRVOYANCE_UNREACHABLE",
  CLAIRVOYANCE_AUTH_FAILED: "CLAIRVOYANCE_AUTH_FAILED",
  QUERY_REJECTED: "QUERY_REJECTED",
} as const;

export type ErrorCode = (typeof ErrorCode)[keyof typeof ErrorCode];

export type ToolFailure = {
  ok: false;
  code: ErrorCode;
  message: string;
  next: string;
  env?: EnvName;
  target?: TargetName;
};

export function toolFailure(
  code: ErrorCode,
  message: string,
  next: string,
  extra?: { env?: EnvName; target?: TargetName },
): ToolFailure {
  return {
    ok: false,
    code,
    message,
    next,
    ...extra,
  };
}
