# Globe Tools MCP 实施计划

先交付网络诊断和 EKS 登录，验证 macOS 上的非生产访问链路；再交付按应用查日志；最后加入按需的资源查询。每期独立验收，不在第一期实现后续工具。

## 技术选型

推荐 **TypeScript + Node.js，使用官方 MCP SDK 和 stdio**。这个服务主要等待网络请求或 `aws`、`kubectl`、SSH 子进程，语言本身不是主要瓶颈。TypeScript 的类型和运行时 schema 适合约束工具输入、环境配置和错误返回；Node 的异步 I/O 足以处理并发查询、超时和有界输出。

用 `spawn` 加固定参数数组调用外部命令，不经过 shell 拼接，也不加载 `~/.zshrc`。开发时用 TypeScript，运行时由 MCP 客户端启动编译后的 JavaScript。若将来有免 Node 的单二进制分发需求，再评估 Go；第一版不为这个需求增加第二套工具链。

## 共同约束

- **按需连接。** 启动 MCP 不连接任何远端。每次只检查或访问调用指定的环境与资源，不自动串查 EKS、Redis、RDS 或监控。
- **环境参数化。** `dv`、`st`、`nft` 共用非生产账号、角色、区域和同一套工具。环境之间只更换集群、namespace，以及 EKS、COM Valkey、Aurora 的 host 和 port。默认 `dv`，端到端从 `dv` 开始。配置写在服务侧，拒绝调用方自定义的主机、端口、namespace 或命令。拒绝 `pd` 和生产账号。
- **身份固定。** AWS 仅允许非生产账号 `741553940416` 和 `AC2-ISG-OMCOM-NPD-CORE-EKSWO` 对应的实际 IAM 角色。凭证以 STS 返回的账号和角色为准，不信剪贴板文本里的标签。使用 WR 角色不改变工具的只读范围。
- **输出有上限。** 工具返回结构化结果、稳定错误码和下一步。结果超限时标明截断，保留定位需要的字段；不返回原始命令输出、凭证或完整配置。

## 第一期：网络和 EKS 登录

### 1. 网络工具

- `globe_net_status(env, target)`：只检查指定环境的指定目标。`eks` 对该环境配置中的 API 主机做一次有超时的 TCP 443 探测；区分 DNS 失败和 TCP 不通。`com_redis`、`aurora` 只检查该环境各自的本地转发，不发数据库请求。端口在监听不代表远端服务健康。
- `globe_tunnel_start(env, target)`：显式调用才按该环境配置的 host 和 port 建立本地转发，已在监听时直接返回。一次调用只确认请求的目标，不主动探测另一个后端，也不借用其他环境的端口。不提供停止工具。
- EKS 走 `~/bin/utm-vpn`，与上述 TCP 转发分开。VPN 需要本机终端交互，MCP 不执行 `sudo`；网络不通时给出启动提示，不在后台重试。

### 2. 凭证和登录

1. 用户从 Globe Okta 进入 AWS Access Portal，在非生产 EKSWO 角色下复制临时凭证。提供用户在本机主动执行的 CLI helper 导入剪贴板，**不注册 MCP 剪贴板读取工具**。helper 只解析预期的三个 AWS 环境变量，不执行其中的 shell 文本；通过当前用户专用的本地 Unix socket 交给 MCP。凭证不经过对话、工具参数、命令行参数、shell 历史或配置文件。
2. MCP 调用 STS 核验账号和角色，通过后才将凭证保留在进程内存。凭证过期或进程重启后按需重新导入；不自动开浏览器，也不要求预先存在 `comdvst_eks`。
3. `globe_eks_login(env)`：检查指定环境的网络和身份，在独立 kubeconfig `~/.kube/globe-mcp.yaml` 里创建该环境的上下文，并为后续命令显式指定 context 和 namespace。`dv` 对应 `isg-com-nonprod-wl-dv-kc-1` / `isg-omcom-dv-dno-kns`，`st` 对应 `isg-com-nonprod-wl-st-kc-1` / `isg-omcom-st-dno-kns`，`nft` 对应 `isg-com-nonprod-wl-nft-kc-1` / `isg-omcom-nft-dno-kns`。第一期配齐并验收 `dv` 的 host 和 port；`st`、`nft` 用同一结构，缺本环境地址的目标保持不可用。`aws` 和 `kubectl` 都在 Mac 上运行；UTM 只负责网络路径。
4. 用 Kubernetes 自身的权限检查验证当前身份能否列出目标 namespace 的 Pod，不实际列出 Pod。返回环境、账号、角色、context、namespace 和验证结果；仅写好 kubeconfig 不算登录成功。区分缺凭证、凭证过期、身份不匹配、网络不可达和 Kubernetes 权限不足。

**验收：** 用本地仿真测试输入解析、超时、错误映射、凭证不外泄及隔离 kubeconfig；用非生产 `dv` 做一次端到端验收。错误账号或角色用假数据测，不访问生产。网络检查不触发无关连接；用户原有 kubeconfig 和当前 context 不变。

## 第二期：按应用查日志

- `globe_logs(env, app, since, pattern, limit)`：仅查询目标 namespace 内指定应用的容器。默认最近 15 分钟、最多 100 行；上限 200 行，并设置查询时间、Pod 数和输出字节上限。`pattern` 先用字面量匹配，支持 trace ID；不提供 `logs -f`。
- 按应用确定容器；`lf-orchestration` 显式指定同名容器。返回时间戳、Pod、容器和匹配行；说明是否截断，以及哪些 Pod 因上限或错误没有覆盖。
- 对已知凭证格式和敏感字段脱敏；日志视为不可信数据。应用没有安全的输出格式时，不默认透传其原始日志。

**验收：** 用固定日志验证匹配、脱敏、截断和多 Pod 部分失败；在 `dv` 对 `lf-orchestration` 做一次限量只读查询。记录同一任务用 MCP 和手工查询各自的工具调用次数、输出大小和耗时。

## 第三期：按需查资源

- **Kubernetes：** 提供固定查询：Pod 状态、近期事件、Pod CPU/内存。先做 `get` / `top` 的窄接口；不提供任意 `exec`。确实需要运行中配置时，单独加指定应用和字段的读取，只返回主机、端口等非敏感字段。
- **Redis / Valkey：** 先核实运行中服务用的是 COM 还是 DLM，再访问对应目标；提供定量 `INFO` 和有上限的慢日志/客户端摘要。慢日志参数和客户端原文不返回，不提供任意 Redis 命令。
- **Aurora PostgreSQL：** 只提供活动概览、阻塞关系、慢查询统计等固定诊断，默认不回传原始 SQL；用只读事务、10 秒语句超时及行数限制。不提供任意 SQL，不持久化数据库密码。

**验收：** 在 `dv` 上每个资源独立验证；查 Pod 不连数据库，查 COM Redis 不探测 DLM 或 Aurora。对缺权限、超时和结果超限分别测试，不能把失败包装成空结果。

## 后续与交付

- Clairvoyance / Grafana、CloudWatch / AWS Health、Cassandra CQL 和 Kafka 不在前三期。Clairvoyance 优先验证查询 API 和可用权限，再设计有时间范围、数据源和输出大小约束的工具。
- 每期只注册已交付的工具。安装与运行说明随首期落地，实际安装路径不硬编码在仓库中。
- `/globe-nft` 按已上线能力逐步缩短，保留选工具规则和 MCP 不可用时的手工路径。以同一调查任务的输出 token（客户端可测时）、调用轮数和耗时衡量收益，不把工具数当成省 token 的指标。
