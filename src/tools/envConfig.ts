import type { McpServer } from "@modelcontextprotocol/sdk/server/mcp.js";
import { z } from "zod";
import { DEFAULT_ENV, ENV_NAMES, publicEnvironment } from "../config.js";
import { logger } from "../logger.js";
import { toolText } from "./result.js";

export function registerEnvConfigTool(server: McpServer): void {
  server.registerTool(
    "globe_env_config",
    {
      title: "Globe environment config",
      description:
        "返回指定环境已配置的集群、namespace、host 和 port。不返回 AWS 凭证。默认环境是 pd。",
      inputSchema: {
        env: z.enum(ENV_NAMES).default(DEFAULT_ENV),
      },
      annotations: {
        readOnlyHint: true,
        destructiveHint: false,
        idempotentHint: true,
        openWorldHint: false,
      },
    },
    async ({ env }) => {
      logger.debug(`globe_env_config env=${env}`);
      return toolText({ ok: true, ...publicEnvironment(env) });
    },
  );
}
