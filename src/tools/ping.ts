import type { McpServer } from "@modelcontextprotocol/sdk/server/mcp.js";
import { logger } from "../logger.js";

export const PING_TOOL_NAME = "ping";

/** 调试用工具。客户端调用 ping 时只返回 pong，不连接任何远端。 */
export function registerPingTool(server: McpServer): void {
  server.registerTool(
    PING_TOOL_NAME,
    {
      title: "Ping",
      description: "调试用。收到调用后返回 pong，用来确认 MCP 调用链路是通的。",
      annotations: {
        readOnlyHint: true,
        destructiveHint: false,
        idempotentHint: true,
        openWorldHint: false,
      },
    },
    async () => {
      logger.debug("收到 ping");
      logger.info("ping -> pong");
      return {
        content: [{ type: "text", text: "pong" }],
      };
    },
  );
}
