import { Client } from "@modelcontextprotocol/sdk/client/index.js";
import { InMemoryTransport } from "@modelcontextprotocol/sdk/inMemory.js";
import { afterEach, describe, expect, it } from "vitest";
import { SERVER_INSTRUCTIONS, SERVER_NAME, SERVER_VERSION, createServer } from "../src/server.js";

const open: Array<{ close: () => Promise<void> }> = [];

afterEach(async () => {
  await Promise.all(open.splice(0).map((item) => item.close()));
});

describe("MCP 服务", () => {
  it("能完成握手，并且 ping 返回 pong", async () => {
    const server = createServer();
    const client = new Client({ name: "globe-tools-test", version: "0.0.0" });
    open.push(server, client);

    const [clientTransport, serverTransport] = InMemoryTransport.createLinkedPair();
    await Promise.all([client.connect(clientTransport), server.connect(serverTransport)]);

    expect(client.getServerVersion()).toEqual({ name: SERVER_NAME, version: SERVER_VERSION });
    expect(client.getInstructions()).toBe(SERVER_INSTRUCTIONS);

    const listed = await client.listTools();
    expect(listed.tools.map((tool) => tool.name)).toEqual([
      "ping",
      "globe_env_config",
      "globe_net_status",
      "globe_tunnel_start",
      "globe_eks_login",
      "globe_logs",
    ]);

    const result = await client.callTool({ name: "ping", arguments: {} });
    expect(result.isError).not.toBe(true);
    expect(result.content).toEqual([{ type: "text", text: "pong" }]);
  });
});
