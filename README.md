# Globe Tools MCP

给 Mac 上的调查 agent 用的只读 MCP。进程用 stdio 和客户端通信：客户端启动这个进程，双方用标准输入输出交换 JSON-RPC。启动时不连接 EKS、Redis、Aurora 或 AWS。

当前只启用 `pd`。环境名仍是参数，集群、namespace、host 和 port 从 `.env` 的 `GLOBE_PD_*` 读取。AWS 临时凭证也手动写在 `.env` 里，不要发到对话中。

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

## 运行

```bash
node dist/index.js
```

AWS 临时凭证手动写在 `.env` 的 `AWS_ACCESS_KEY_ID`、`AWS_SECRET_ACCESS_KEY`、`AWS_SESSION_TOKEN`。更新凭证后要重启 MCP。不要把密钥发到对话里，也不要让 MCP 去开浏览器取证。

`globe_eks_login` 会核验 `pd` 账号 `071564830985` 和只读角色 `AC2-ISG-OMCOM-PD-CORE-EKSRO`，必要时启动 SOCKS `127.0.0.1:1080`，把上下文写到 `~/.kube/globe-mcp.yaml`，再用 `kubectl auth can-i list pods` 确认能查看目标 namespace。它不改默认 kubeconfig，也不启动 `utm-vpn`。

Redis 或 Aurora 不通时，由 `globe_tunnel_start` 启动对应转发。需要手动拉起 SOCKS 和转发时，仍可运行 `scripts/utm-up pd`。关闭数据库转发用 `scripts/utm-tunnel stop pd`。需要透明路由时才单独运行 `scripts/utm-vpn pd`。

当前的 `globe_net_status` 对 EKS 只检查直连，不能用它判断 SOCKS 路径是否可用。EKS 是否可登录以 `globe_eks_login` 为准。

历史日志用 `globe_logs` 查 Clairvoyance，不查 `kubectl logs`。`pd` 的数据源是 `logs-com-aws-prod`。`pattern` 和 `app` 至少给一个，默认最近 15 分钟、最多 100 行。Clairvoyance 登录态分别写在 `.env` 的 `GLOBE_CLAIRVOYANCE_Host_GCP_IAP_AUTH_TOKEN` 和 `GLOBE_CLAIRVOYANCE_GRAFANA_SESSION`。MCP 会把它们拼成请求 Cookie。更新后要重启 MCP。不要把这些值发到对话里。

## 本机 kubectl 走 SOCKS

MCP 登录写的是独立文件 `~/.kube/globe-mcp.yaml`，已经带了 `socks5://127.0.0.1:1080`。你自己在终端里用默认 kubeconfig 查生产时，需要给**生产这一个 cluster**加上同样的代理。`proxy-url` 只作用在被改的那个 cluster 上，`nft`、`dv`、`orbstack` 等其他 context 不会跟着走 SOCKS。

先保证 SOCKS 在听，再打开代理：

```bash
scripts/utm-up pd
scripts/kube-socks on pd
scripts/kube-socks status pd
```

不用了就删掉生产 cluster 上的代理，不必关 UTM，也不影响其他 cluster：

```bash
scripts/kube-socks off pd
```

等价的手动命令如下。cluster 名以 `kubectl config get-clusters` 里生产那一行为准：

```bash
kubectl config set-cluster arn:aws:eks:ap-southeast-1:071564830985:cluster/isg-com-prod-wl-pd-kc-1 --proxy-url=socks5://127.0.0.1:1080
kubectl config unset clusters.arn:aws:eks:ap-southeast-1:071564830985:cluster/isg-com-prod-wl-pd-kc-1.proxy-url
```

`scripts/kube-socks` 只改 `~/.kube/config`，不改当前 context，也不改 `~/.kube/globe-mcp.yaml`。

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

配置里不要放 AWS 凭证。凭证只留在项目根目录的 `.env`，不经过对话。
