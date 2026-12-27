import { McpServer } from "@modelcontextprotocol/sdk/server/mcp.js";
import { registerEnvConfigTool } from "./tools/envConfig.js";
import { registerEksLoginTool } from "./tools/eksLogin.js";
import { registerLogsTool } from "./tools/logs.js";
import { registerNetStatusTool } from "./tools/netStatus.js";
import { registerPingTool } from "./tools/ping.js";
import { registerTunnelStartTool } from "./tools/tunnelStart.js";

export const SERVER_NAME = "globe-tools-mcp";
export const SERVER_VERSION = "0.1.0";

export const SERVER_INSTRUCTIONS = [
  "Globe 只读调查服务。进程启动时不连接 EKS、Redis、Aurora 或 AWS。",
  "当前只启用 pd。环境参数保留，host 和 port 从本机 .env 读取。默认环境是 pd。",
  "先用 globe_env_config 查看该环境已配置的 host 和 port。不要向用户索要本机密码或 AWS 密钥。",
  "AWS 临时凭证只从本机 .env 读取。缺凭证或过期时，让用户更新 .env 并重启 MCP。不要打开浏览器，也不要把密钥发到对话里。",
  "查 EKS 前调用 globe_eks_login。它会核验身份，必要时启动 SOCKS 127.0.0.1:1080，并写入独立 kubeconfig。不启动 utm-vpn。",
  "Redis 或 Aurora 本地端口不通时，调用 globe_tunnel_start。查历史日志用 globe_logs，不要用 kubectl logs。",
  "Clairvoyance 凭证只从本机 .env 读取。缺凭证或过期时，让用户更新 .env 并重启 MCP。",
  "当前工具：ping、globe_env_config、globe_net_status、globe_tunnel_start、globe_eks_login、globe_logs。",
].join("\n");

export function createServer(): McpServer {
  const server = new McpServer(
    { name: SERVER_NAME, version: SERVER_VERSION },
    {
      instructions: SERVER_INSTRUCTIONS,
      capabilities: { tools: {} },
    },
  );
  registerPingTool(server);
  registerEnvConfigTool(server);
  registerNetStatusTool(server);
  registerTunnelStartTool(server);
  registerEksLoginTool(server);
  registerLogsTool(server);
  return server;
}
