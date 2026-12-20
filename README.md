# Globe Tools MCP

给 Mac 上的调查 agent 用的只读 MCP。进程用 stdio 和客户端通信：客户端启动这个进程，双方用标准输入输出交换 JSON-RPC。启动时不连接 EKS、Redis、Aurora 或 AWS。

`dv`、`st`、`nft` 共用同一套工具，只更换各自的集群、namespace、host 和 port。默认环境是 `dv`。当前还没有注册工具，客户端连上后只会完成握手。

## 开发

```bash
npm install
npm test
npm run build
npm start
```

`npm start` 会等待客户端从 stdin 发消息。单独在终端里运行它会一直停着，这是正常的。日志写 stderr；stdout 只留给 MCP 协议。

调试日志的级别来自项目根目录的 `.env`。先复制模板：

```bash
cp .env.template .env
```

`GLOBE_LOG_LEVEL` 可以是 `debug`、`info`、`warn`、`error`。没有 `.env` 时默认 `info`。

## 接到客户端

在 MCP 客户端的配置里增加一个 stdio 服务器。从图形界面启动的客户端读不到 nvm 改过的 `PATH`，`command` 要写 Node 的绝对路径。这台 Mac 上是：

`/Users/zhihenghe/.nvm/versions/node/v22.18.0/bin/node`

```json
{
  "mcpServers": {
    "globe-tools": {
      "command": "/Users/zhihenghe/.nvm/versions/node/v22.18.0/bin/node",
      "args": ["/Users/zhihenghe/workspace/work/repos/globe-tools-mcp/dist/index.js"]
    }
  }
}
```

配置里不要放 AWS 凭证。凭证导入会在后续的本地 helper 里做，不经过对话。
