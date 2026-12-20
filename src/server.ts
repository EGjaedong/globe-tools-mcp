import { McpServer } from "@modelcontextprotocol/sdk/server/mcp.js";
import { registerPingTool } from "./tools/ping.js";

export const SERVER_NAME = "globe-tools-mcp";
export const SERVER_VERSION = "0.1.0";

export const SERVER_INSTRUCTIONS = [
  "Globe 非生产环境的只读调查服务。进程启动时不连接 EKS、Redis、Aurora 或 AWS。",
  "dv、st、nft 共用同一套工具，只更换各自配置里的集群、namespace、host 和 port。默认环境是 dv。",
  "拒绝 pd 和生产账号。不要向用户索要访问密钥，也不要在对话里粘贴凭证。",
  "当前只注册了调试工具 ping，调用后返回 pong。",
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
  return server;
}
