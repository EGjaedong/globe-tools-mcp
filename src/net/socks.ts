import { probeLocalPort, type ProbeDeps } from "./probe.js";

export const SOCKS_HOST = "127.0.0.1";
export const SOCKS_PORT = 1080;
export const UTM_SSH_TARGET = "zhihenghe@192.168.64.2";

export async function socksListening(deps: ProbeDeps): Promise<boolean> {
  try {
    await probeLocalPort(SOCKS_HOST, SOCKS_PORT, deps);
    return true;
  } catch {
    return false;
  }
}

export function socksStartArgs(): string[] {
  return [
    "-D",
    String(SOCKS_PORT),
    "-N",
    "-f",
    "-o",
    "BatchMode=yes",
    "-o",
    "ExitOnForwardFailure=yes",
    "-o",
    "ServerAliveInterval=30",
    "-o",
    "ServerAliveCountMax=3",
    UTM_SSH_TARGET,
  ];
}
