import { chmod, mkdir, readFile, writeFile } from "node:fs/promises";
import path from "node:path";

export const SOCKS_PROXY_URL = "socks5://127.0.0.1:1080";

export function isolatedKubeconfigPath(home: string): string {
  return path.join(home, ".kube", "globe-mcp.yaml");
}

export async function ensureKubeDir(kubeconfigPath: string): Promise<void> {
  await mkdir(path.dirname(kubeconfigPath), { recursive: true, mode: 0o700 });
}

/** 只改隔离 kubeconfig 里该集群的 proxy-url，不碰默认 kubeconfig。 */
export async function setClusterProxyUrl(kubeconfigPath: string, proxyUrl = SOCKS_PROXY_URL): Promise<void> {
  const original = await readFile(kubeconfigPath, "utf8");
  const replaced = original.includes("proxy-url:")
    ? original.replace(/proxy-url:\s*\S+/g, `proxy-url: ${proxyUrl}`)
    : original.replace(/^(\s*)server:\s*.+$/m, `$&\n$1proxy-url: ${proxyUrl}`);
  if (!replaced.includes(`proxy-url: ${proxyUrl}`)) {
    throw new Error("KUBECONFIG_UNSAFE");
  }
  await writeFile(kubeconfigPath, replaced, { encoding: "utf8", mode: 0o600 });
  await chmod(kubeconfigPath, 0o600);
}
