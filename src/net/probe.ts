import dns from "node:dns/promises";
import net from "node:net";

export const DNS_TIMEOUT_MS = 3000;
export const TCP_TIMEOUT_MS = 5000;

export type ProbeDeps = {
  lookup: (host: string) => Promise<string[]>;
  connect: (address: string, port: number, timeoutMs: number) => Promise<void>;
};

export class ProbeError extends Error {
  constructor(
    readonly code: "DNS_FAILED" | "TCP_UNREACHABLE" | "UNEXPECTED_ADDRESS",
    message: string,
  ) {
    super(message);
  }
}

/** 本机代理或 Zscaler 给出的合成地址，不能当成集群已经连通。 */
export function isSyntheticAddress(address: string): boolean {
  const parts = address.split(".").map((part) => Number(part));
  if (parts.length !== 4 || parts.some((part) => !Number.isInteger(part))) {
    return false;
  }
  const a = parts[0];
  const b = parts[1];
  if (a === undefined || b === undefined) {
    return false;
  }
  if (a === 198 && (b === 18 || b === 19)) {
    return true;
  }
  if (a === 100 && b >= 64 && b <= 127) {
    return true;
  }
  return false;
}

export function addressInCidr(address: string, cidr: string): boolean {
  const [base, bitsText] = cidr.split("/");
  const bits = Number(bitsText);
  const ip = ipv4ToInt(address);
  const network = ipv4ToInt(base ?? "");
  if (ip === undefined || network === undefined || !Number.isInteger(bits)) {
    return false;
  }
  const mask = bits === 0 ? 0 : (~0 << (32 - bits)) >>> 0;
  return (ip & mask) === (network & mask);
}

function ipv4ToInt(address: string): number | undefined {
  const parts = address.split(".").map((part) => Number(part));
  if (parts.length !== 4 || parts.some((part) => !Number.isInteger(part) || part < 0 || part > 255)) {
    return undefined;
  }
  return ((parts[0]! << 24) >>> 0) + (parts[1]! << 16) + (parts[2]! << 8) + parts[3]!;
}

async function withTimeout<T>(promise: Promise<T>, timeoutMs: number, label: string): Promise<T> {
  let timer: NodeJS.Timeout | undefined;
  try {
    return await Promise.race([
      promise,
      new Promise<T>((_, reject) => {
        timer = setTimeout(() => reject(new Error(label)), timeoutMs);
      }),
    ]);
  } finally {
    if (timer) {
      clearTimeout(timer);
    }
  }
}

export const defaultProbeDeps: ProbeDeps = {
  async lookup(host) {
    const results = await dns.lookup(host, { all: true, family: 4 });
    return results.map((item) => item.address);
  },
  connect(address, port, timeoutMs) {
    return new Promise((resolve, reject) => {
      const socket = net.connect({ host: address, port });
      const timer = setTimeout(() => {
        socket.destroy();
        reject(new Error("tcp timeout"));
      }, timeoutMs);
      socket.once("connect", () => {
        clearTimeout(timer);
        socket.end();
        resolve();
      });
      socket.once("error", (error) => {
        clearTimeout(timer);
        reject(error);
      });
    });
  },
};

export async function resolveIpv4(host: string, deps: ProbeDeps = defaultProbeDeps): Promise<string[]> {
  try {
    const addresses = await withTimeout(deps.lookup(host), DNS_TIMEOUT_MS, "dns timeout");
    if (addresses.length === 0) {
      throw new ProbeError("DNS_FAILED", `没有解析到 ${host} 的 IPv4 地址`);
    }
    return addresses;
  } catch (error) {
    if (error instanceof ProbeError) {
      throw error;
    }
    throw new ProbeError("DNS_FAILED", `解析 ${host} 失败`);
  }
}

export async function probeTcp(
  address: string,
  port: number,
  deps: ProbeDeps = defaultProbeDeps,
): Promise<void> {
  try {
    await deps.connect(address, port, TCP_TIMEOUT_MS);
  } catch {
    throw new ProbeError("TCP_UNREACHABLE", `${address}:${port} 不可达`);
  }
}

export async function probeLocalPort(
  host: string,
  port: number,
  deps: ProbeDeps = defaultProbeDeps,
): Promise<void> {
  await probeTcp(host, port, deps);
}
