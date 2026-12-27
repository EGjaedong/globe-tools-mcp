# Globe Tools MCP 实施计划

先交付生产 `pd` 的只读网络诊断和 EKS 登录，供值班查看生产；再交付按应用查日志；最后加入按需的资源查询。每期独立验收，不在第一期实现后续工具。当前只启用 `pd`。环境名保留为参数，其他环境以后再加。

## 技术选型

推荐 **TypeScript + Node.js，使用官方 MCP SDK 和 stdio**。这个服务主要等待网络请求或 `aws`、`kubectl`、SSH 子进程，语言本身不是主要瓶颈。TypeScript 的类型和运行时 schema 适合约束工具输入、环境配置和错误返回；Node 的异步 I/O 足以处理并发查询、超时和有界输出。

用 `spawn` 加固定参数数组调用外部命令，不经过 shell 拼接，也不加载 `~/.zshrc`。开发时用 TypeScript，运行时由 MCP 客户端启动编译后的 JavaScript。若将来有免 Node 的单二进制分发需求，再评估 Go；第一版不为这个需求增加第二套工具链。

## 共同约束

- **按需连接。** 启动 MCP 不连接任何远端。每次只检查或访问调用指定的环境与资源，不自动串查 EKS、Redis、RDS 或监控。
- **环境参数化。** 默认且当前唯一启用的环境是 `pd`。工具仍接收 `env`。每个环境的集群、namespace、host 和 port 写在 `.env` 里，键名是 `GLOBE_<ENV>_...`，例如 `GLOBE_PD_EKS_HOST`。agent 用 `globe_env_config` 读取这些非密钥信息，不自己猜地址。调用方不能传入主机、端口、namespace 或命令。以后加环境时只增加一组同样格式的变量，并把它加入允许列表。
- **身份固定。** `pd` 只允许生产账号 `071564830985`，以及配置里写明的该账号只读角色。AWS 临时凭证由用户手动写在 `.env` 的 `AWS_ACCESS_KEY_ID`、`AWS_SECRET_ACCESS_KEY`、`AWS_SESSION_TOKEN`。凭证以 STS 返回的账号和角色为准。工具和 `globe_env_config` 都不返回这些凭证。工具保持只读；角色本身有写权限也不增加写操作。
- **生产只读。** 对 `pd` 只做查看。不提供重启、扩缩容、删除、改配置、`exec`、任意 SQL 或任意 Redis 命令。
- **输出有上限。** 工具返回结构化结果、稳定错误码和下一步。结果超限时标明截断，保留定位需要的字段；不返回原始命令输出、凭证或完整配置。

## 第一期：网络和 EKS 登录

### 1. 网络工具

- `globe_net_status(env, target)`：只检查指定环境的指定目标。`eks` 当前检查本机 DNS 和直连 TCP，不验证 SOCKS 路径；后续按实际访问路径验证 EKS HTTPS。`com_redis`、`aurora` 只检查该环境各自的本地转发，不发数据库请求。端口在监听不代表远端服务健康。
- `globe_tunnel_start(env, target)`：显式调用才按该环境配置的 host 和 port 建立本地转发，已在监听时直接返回。一次调用只确认请求的目标，不主动探测另一个后端，也不借用其他环境的端口。不提供停止工具。关闭转发仍用 `scripts/utm-tunnel stop`。
- 用户在自己的终端运行 `scripts/utm-up pd`，启动 SOCKS `127.0.0.1:1080` 和已配置的数据库转发后退出，不启动 VPN 或 sudo。只有确实需要透明路由时才单独运行 `scripts/utm-vpn pd`；它读取 `GLOBE_PD_VPN_CIDRS`，如有 sudo 提示，只在那个终端输入。MCP 不执行 `utm-up`、`utm-vpn` 或 `sudo`。
- `globe_env_config(env)`：返回该环境在 `.env` 里已配置的集群、namespace、host 和 port。不返回 AWS 凭证。
- `pd` 的 API 主机写在 `GLOBE_PD_EKS_HOST`，端口写在 `GLOBE_PD_EKS_PORT`。该 API 只开了私网访问。本机若把这个名字解析成 `198.18.0.0/15` 或 `100.64.0.0/10`，这是合成地址，不能当成集群已连通。`pd` 的 COM Valkey 本地端口是 `127.0.0.1:16380`，Aurora 本地端口是 `127.0.0.1:1770`。远端分别是 COM Valkey `6379` 和 Aurora `1769`。

### 2. 凭证和登录

1. 用户把生产只读角色的临时凭证手动写入项目根目录 `.env`：`AWS_ACCESS_KEY_ID`、`AWS_SECRET_ACCESS_KEY`、`AWS_SESSION_TOKEN`。MCP 启动时读取该文件。凭证不经过对话或工具参数，也不返回给 agent。
2. MCP 调用 STS 核验账号和角色。凭证过期后由用户更新 `.env` 并重启 MCP。不自动开浏览器，也不要求预先存在 `compd_eks`。
3. `globe_eks_login(env)`：检查指定环境的网络和身份，在独立 kubeconfig `~/.kube/globe-mcp.yaml` 里创建该环境的上下文，并为后续命令显式指定 context 和 namespace。`pd` 的集群和 namespace 来自 `GLOBE_PD_CLUSTER` 和 `GLOBE_PD_NAMESPACE`，当前值是 `isg-com-prod-wl-pd-kc-1` / `isg-omcom-pd-dno-kns`。账号和只读角色来自 `GLOBE_PD_ACCOUNT` 和 `GLOBE_PD_ROLE`。`aws` 和 `kubectl` 都在 Mac 上运行；UTM 只负责网络路径。
   SOCKS `127.0.0.1:1080` 未监听时由登录工具启动，不启动 `utm-vpn`。生产 Kubernetes API 通过 kubeconfig 中该集群单独配置的 `socks5://127.0.0.1:1080` 访问，保留集群 CA 校验，并以 `kubectl` 的权限检查通过为准；AWS STS 和 EKS 管理 API 不使用这条代理。
4. 用 Kubernetes 自身的权限检查验证当前身份能否列出目标 namespace 的 Pod，不实际列出 Pod。返回环境、账号、角色、context、namespace 和验证结果；仅写好 kubeconfig 不算登录成功。区分缺凭证、凭证过期、身份不匹配、网络不可达和 Kubernetes 权限不足。

**验收：** 用本地仿真测试输入解析、超时、错误映射、凭证不外泄及隔离 kubeconfig；用生产 `pd` 做一次只读端到端验收。错误账号或角色用假数据测。网络检查不触发无关连接；用户原有 kubeconfig 和当前 context 不变。验收只确认能查看，不在生产上做写操作。

## 第二期：按应用查日志

- `globe_logs(env, app, since, pattern, limit)`：仅查询目标 namespace 内指定应用的容器。默认最近 15 分钟、最多 100 行；上限 200 行，并设置查询时间、Pod 数和输出字节上限。`pattern` 先用字面量匹配，支持 trace ID；不提供 `logs -f`。
- 按应用确定容器；`lf-orchestration` 显式指定同名容器。返回时间戳、Pod、容器和匹配行；说明是否截断，以及哪些 Pod 因上限或错误没有覆盖。
- 对已知凭证格式和敏感字段脱敏；日志视为不可信数据。应用没有安全的输出格式时，不默认透传其原始日志。

**验收：** 用固定日志验证匹配、脱敏、截断和多 Pod 部分失败；在 `pd` 对 `lf-orchestration` 做一次限量只读查询。记录同一任务用 MCP 和手工查询各自的工具调用次数、输出大小和耗时。

## 第三期：按需查资源

- **Kubernetes：** 提供固定查询：Pod 状态、近期事件、Pod CPU/内存。先做 `get` / `top` 的窄接口；不提供任意 `exec`。确实需要运行中配置时，单独加指定应用和字段的读取，只返回主机、端口等非敏感字段。
- **Redis / Valkey：** 先核实运行中服务用的是 COM 还是 DLM，再访问对应目标；提供定量 `INFO` 和有上限的慢日志/客户端摘要。慢日志参数和客户端原文不返回，不提供任意 Redis 命令。
- **Aurora PostgreSQL：** 只提供活动概览、阻塞关系、慢查询统计等固定诊断，默认不回传原始 SQL；用只读事务、10 秒语句超时及行数限制。不提供任意 SQL，不持久化数据库密码。

**验收：** 在 `pd` 上每个资源独立验证；查 Pod 不连数据库，查 COM Redis 不探测 DLM 或 Aurora。对缺权限、超时和结果超限分别测试，不能把失败包装成空结果。生产查询保持只读和行数、时间上限。

## 后续与交付

- Clairvoyance / Grafana、CloudWatch / AWS Health、Cassandra CQL 和 Kafka 不在前三期。Clairvoyance 优先验证查询 API 和可用权限，再设计有时间范围、数据源和输出大小约束的工具。
- 每期只注册已交付的工具。安装与运行说明随首期落地，实际安装路径不硬编码在仓库中。
- 调查说明按已上线能力逐步缩短，保留选工具规则和 MCP 不可用时的手工路径。值班查看生产时默认走 `pd`。以同一调查任务的输出 token（客户端可测时）、调用轮数和耗时衡量收益，不把工具数当成省 token 的指标。
