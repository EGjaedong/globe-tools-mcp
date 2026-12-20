#!/usr/bin/env node
import { StdioServerTransport } from "@modelcontextprotocol/sdk/server/stdio.js";
import { loadProjectEnv } from "./env.js";
import { configureLogger, logger } from "./logger.js";
import { createServer } from "./server.js";

async function main(): Promise<void> {
  loadProjectEnv();
  const level = configureLogger();
  logger.info(`MCP 启动，日志级别 ${level}`);

  const server = createServer();
  const transport = new StdioServerTransport();
  await server.connect(transport);
  logger.debug("stdio 已启动，等待客户端消息");
}

main().catch((error: unknown) => {
  const message = error instanceof Error ? error.message : "MCP 启动失败";
  logger.error(message);
  process.exitCode = 1;
});
