---
sidebar_position: 3
title: "后端特殊行为"
description: "各个后端有哪些不同（接收路径、认证、路由、信号、时间性、token 总量、属性上限、读取 API），以及 hermes-otel 如何处理每一处差异。"
---

# 后端特殊行为：各后端有哪些不同，hermes-otel 如何应对

OTLP 规定了传输格式。它不规定 URL、认证头、存储哪些信号、指标时间性、token 如何在 trace（链路追踪）上汇总、属性上限，也不规定读取 API。插件为每个 `type:` 内置一套处理方式，因此 `backends:` 中的一项仍只需一行意图。

第 1 部分按类别各给一张矩阵。第 2 部分逐个列出每个后端的特殊行为及插件的处理方式。第 3 部分列出插件做的规范化。每条陈述都出自 `hermes_otel/backend_specs.py`、`hermes_otel/backends.py`、`hermes_otel/dashboard/backends/` 下的某个读取适配器、某个 compose 目录的 README 或某个后端页面。代码与本页不一致时，以代码为准。

配套页面：[概览](/backends/overview)帮助你选择后端，各后端页面给出配置方法，[`docker-compose/README.md`](https://github.com/briancaffey/hermes-otel/blob/main/docker-compose/README.md) 是本地栈手册。同一份目录在站点上是[后端特殊行为](/backends/quirks)，在仓库中是 [`docker-compose/QUIRKS.md`](https://github.com/briancaffey/hermes-otel/blob/main/docker-compose/QUIRKS.md)；以站点页面为源。

**哪些数据属于 2.0。** 标注 2026-12-14 的数据来自 hermes-otel 2.0 的运行（两个模型共四个轮次，span 树为 `invoke_agent hermes.session` → `hermes.turn` → `hermes.logical_llm_call` → `chat <model>`，`execute_tool <tool>` 挂在轮次下）。其他所有带日期的数据都是用 hermes-otel 1.x 测得，按原记录保留，使用 1.x 的 span 名：`agent` / `cron`（轮次根）、`llm.<model>`（现为 `hermes.logical_llm_call`）、`api.<model>`（现为 `chat <model>`）和 `tool.<name>`（现为 `execute_tool <name>`）。2.0 的 trace 每个轮次多一个 span（`hermes.turn` 之上的会话 span）。[迁移指南](/guides/migrating-to-2)列出了每个名称的对应关系。

## 第 1 部分：矩阵 {#part-1-the-matrices}

图例：**std** 指标准 OTLP/HTTP 路径 `/v1/traces`、`/v1/metrics`、`/v1/logs`。“补全”指你可以给出基础 URL（或厂商前缀，或完整的 traces URL），由解析器构建各信号的 URL。“派生”指 `/v1/metrics` 和 `/v1/logs` 由 traces URL 替换最后一段路径得到（`pipeline_env.derive_signal_endpoint`）。

### A. OTLP 发往何处 {#a-where-otlp-lands}

| 后端 | `type:` | 接收路径 | 端口说明 | 插件的处理 |
|---|---|---|---|---|
| Phoenix | `phoenix` | std，仅 trace | 接收与 UI 共用 :6006；根路径没有重定向，URL 必须以 `/v1/traces` 结尾 | 按原样使用 endpoint |
| Langfuse | `langfuse` | 厂商前缀 `/api/public/otel/v1/traces` | 接收与 UI 共用 :3000 | 补全根 URL、`/api/public/otel` 或完整 URL |
| LangSmith | `langsmith` | `api.smith.langchain.com` 上的 `/otel/v1/traces`（`region: eu` → `eu.api.smith.langchain.com`） | 仅云服务 | `api_key` → `x-api-key`；`project` → `Langsmith-Project`；仅 trace |
| SigNoz | `signoz` | std | 此处 collector 为 :4328（上游 4318）；UI/API :3301 | 派生 |
| Jaeger v1 / v2 | `jaeger` | std | v1 接收 :4318，UI :16686；v2 接收 :4368，UI :16696 | 按原样使用 endpoint |
| Agenta | `agenta` | 厂商前缀 `/api/otlp/v1/traces`，仅 trace，**仅 protobuf**（JSON → 400），上限 10 MB | UI、API 和接收共用一个入口（此处为 nginx :3060，上游为 Traefik :80） | 补全 origin、`/api` 或 `/api/otlp`；未设置时由 `region` 决定云端主机 |
| Gigapipe | `gigapipe` | std，接收、Tempo / Prometheus / Loki API 和 UI **共用一个端口**（此处 :3110，上游 3100） | 3100 与 LGTM 的 Loki 冲突，因此重映射；ClickHouse 未发布端口 | 补全基础 URL，派生；无默认主机 |
| Aspire Dashboard | `aspire` | OTLP/HTTP 端口上的 std（此处 :4418，容器内 18890） | UI 和读取 API 在 :18888；OTLP/gRPC 18889 和 MCP 18891 未发布 | 补全基础 URL，派生；无默认主机 |
| VictoriaTraces / Logs / Metrics | `victoria` | **三个主机**：:10428 上的 `/insert/opentelemetry/v1/traces`、:8428 上的 `/opentelemetry/v1/metrics`、:9428 上的 `/insert/opentelemetry/v1/logs` | 上游端口 | `endpoint` + `metrics_endpoint` + `logs_endpoint`，各自为 origin 或完整 URL；没有对应存储的信号关闭 |
| ClickStack | `clickstack` | 内置 Collector :4408（容器内 4318）上的 std | UI :3050（8080），ClickHouse :8124（8123）为读取而发布 | 补全基础 URL，派生；无默认主机 |
| GreptimeDB | `greptime` | 厂商前缀 `/v1/otlp/v1/traces`（另有 `/metrics`、`/logs`） | 接收、SQL、PromQL、Jaeger API 和 UI 共用一个 HTTP 端口（此处 :4398，上游 4000） | 补全 origin 或 `/v1/otlp`，派生；**按信号设置请求头**：trace 管道的请求头不会到达指标或日志 |
| Zipkin | `zipkin` | std，仅 trace | 接收、API v2 和 UI 共用 :9411，**仅限 `zipkin-otel` 镜像**（原版 Zipkin 没有 OTLP） | 把 origin 补全为 `/v1/traces`；无默认主机 |
| Tempo | `tempo` | std | 此处接收 :4358，API :3210，Grafana :3020 | 按原样使用 endpoint |
| Grafana LGTM | `lgtm` | std | collector :4318（gRPC :4317），Grafana :3000，Loki :3100，Tempo :3200，Prometheus :9090 | 派生；`lgtm` 是 `otlp` 的自说明别名 |
| Uptrace | `uptrace` | std | 接收与 UI 共用 :14318；gRPC :14317 | 派生 |
| OpenObserve | `openobserve` | 带 org 前缀的 `/api/<org>/v1/traces` | 接收与 UI 共用 :5080；gRPC :5081 | 派生（org 留在路径中）；路径错误会静默返回 404 |
| Parseable Cloud / Enterprise | `parseable` | std，发往 ingestor URL | 在分布式部署中，查询/UI 端点可能拒绝接收 | 派生，每个信号一个 dataset 请求头 |
| Parseable OSS | 经 collector 的 `otlp` | 内置 collector :4348 上的 std | UI :8010 | collector 重新编码为 OTLP/JSON，因为 OSS 拒绝 protobuf |
| Honeycomb | `honeycomb` | `api.honeycomb.io` 或 `api.eu1.honeycomb.io` 上的 std | SaaS | 主机由 `region: us\|eu` 选择，派生 |
| W&B Weave | `weave` | `/otel/v1/traces`（SaaS）或 `/traces/otel/v1/traces`（专用 / 自管） | SaaS | 由 `base_url` 补全 |
| Elastic | `elastic` | std，所有信号一个端点 | 此处 EDOT Collector :14319；ES :19201；Kibana :15602 | 去掉任何 `/v1/<signal>` 后重新追加 `/v1/traces`，派生；无默认主机 |
| OpenLIT | `openlit` | :4338（容器内 4318）上的 std | UI :3010 **不**代理 `/v1/*`（2.1.0） | 补全基础 URL，派生；无默认主机 |
| MLflow | `mlflow` | std，仅 trace，在 tracking server :5001（容器内 5000）上 | UI 与接收共用一个端口 | 补全基础 URL |
| Comet Opik | `opik` | 厂商前缀 `/api/v1/private/otel/v1/traces` | 接收与 UI 共用 :5173（nginx） | 补全基础 URL、`…/api` 或前缀；云端默认主机 |
| Laminar | `laminar` | **app-server** :8100（上游 8000）上的 std | UI :5667 不接收；gRPC :8101 | 补全基础 URL；云端默认 `api.lmnr.ai` |
| LangWatch | `langwatch` | 厂商前缀 `/api/otel/v1/traces` | 接收、API 和 UI 共用 :5560 | 补全基础 URL 或前缀，派生；云端默认主机 |
| Latitude | `latitude` | std，仅 trace，在 **ingest 服务** :3002 上 | web :3000，API :3001，Mailpit :8025 | 补全基础 URL；云端默认 `ingest.latitude.so` |
| telemetry.dev | `otlp` | `ingest.telemetry.dev` 上的 std | SaaS | 通用；派生 |
| Langtrace | `otlp` | 自定义 `/api/trace`（无 `/v1/`） | 接收与 UI 共用 :3040 | 通用，URL 原样使用；不派生 |
| Sigiro | `otlp` | std :4378（gRPC :4377） | SQL API :9999，无 UI | 通用；派生 |
| OpenTelemetry Collector（`collector/`） | `otlp` | std :4448（上游 4318）；健康检查 :13133 | 目的地为 `COLLECTOR_TARGET`（debug、otlphttp、azuremonitor、aws、googlecloud） | 通用；派生；插件只看到 Collector 的 200 |
| otel-desktop-viewer | `otlp` | std :4428（上游 4318） | UI 和 JSON-RPC :3070（上游 8000） | 通用；派生 |
| otel-tui | `otlp` | std :4438（上游 4318） | 无 UI 端口：一个 TTY（`docker attach`） | 通用；派生 |
| Maple Local | `otlp` | std :4388 | 接收与 UI 共用 :4388 | 通用；派生 |

所有 type 都以 protobuf 请求体发送 OTLP/HTTP。只有通用的 `type: otlp` 项可以切换为 OTLP/gRPC（`protocol: grpc`）；具名 type 保留各自的 HTTP URL 规则。Parseable OSS 是唯一拒绝 protobuf 的后端，因此需要它的 collector。

### B. 认证 {#b-authentication}

| 后端 | 请求头与方案 | 是否必需？ | 本地密钥来源 |
|---|---|---|---|
| Phoenix | 本地无；Arize 云端接受 `api_key: <key>` 作为额外请求头 | 否 | 无 |
| Langfuse | `Authorization: Basic base64(public:secret)` 加 `x-langfuse-ingestion-version: 4` | 是，两个密钥都要 | 由无头初始化预置（`lf_pk_hermes_dev` / `lf_sk_hermes_dev`） |
| LangSmith | `x-api-key`（+ `Langsmith-Project`） | 是 | 云端账号 |
| SigNoz | `signoz-ingestion-key`（云端）；自托管无 | 仅云端 | 云端 UI |
| Agenta | `Authorization: ApiKey <project key>`（也接受 Bearer） | 是；缺少密钥会跳过该项 | `agenta/mint-api-key.sh`（SuperTokens 注册、header 会话、`POST /api/keys`）或项目设置 |
| Gigapipe | 默认无；对于设置了 `GIGAPIPE_LOGIN` / `GIGAPIPE_PASSWORD` 的部署，由 `user` + `password` 生成 `Authorization: Basic`；不读取 `X-Scope-OrgID` | 否 | 无 |
| Aspire Dashboard | 匿名模式下无；`DASHBOARD__OTLP__AUTHMODE=ApiKey` 时由 `api_key` 生成 `x-otlp-api-key`（读取 API 需要同一个值作为 `x-api-key`） | 否 | 无 |
| VictoriaTraces / Logs / Metrics | 无；对于 `-httpAuth.*` 部署，由 `user` + `password` 生成 `Authorization: Basic`；日志带 `VL-Stream-Fields: service.name` | 否 | 无 |
| ClickStack | **裸** `authorization: <team ingestion key>`（也接受 `Bearer` 前缀） | **是**：没有则 401；缺少密钥会跳过该项 | `clickstack/mint-api-key.sh`（注册第一个账号，从 all-in-one 的 MongoDB 读取密钥）或 Team Settings → API Keys |
| GreptimeDB | 仅在两者都能解析时发送 `Authorization: Basic base64(user:password)` | 本地否 | 无；`X-Greptime-DB-Name` 选择数据库（默认 `public`） |
| Jaeger、Zipkin、Tempo、LGTM | 无（Grafana Cloud：通过 `headers` 设置 `Authorization: Basic <token>`） | 否 | 无 |
| Uptrace | `uptrace-dsn: http://<project_token>@host:14318?grpc=14317` | 是 | 在 `uptrace.yml` 中预置（`project_tokens[0].token`） |
| OpenObserve | `Authorization: Basic base64(email:password)` | 是 | 预置的 root 用户（`root@example.com` / `Complexpass#123`） |
| Parseable（type） | `X-API-Key` | 是 | Cloud / Enterprise UI。OSS 没有 API 密钥（任何 `X-API-Key` 都返回 401），所以它的 collector 添加 Basic 认证 |
| Honeycomb | `x-honeycomb-team` | 是 | 云端 UI；密钥区分区域（US 密钥在 EU 上返回 401） |
| W&B Weave | `wandb-api-key` | 是 | W&B 账号 |
| Elastic | `Authorization: ApiKey <key>`（不是 Bearer）；解析不到密钥时省略 | 云端是，本地 EDOT 否 | 云端 UI；需要 `apm` 应用的 `event:write` 权限 |
| OpenLIT | `Authorization: Bearer <key>`；没有时省略 | 否（`OTLP_REQUIRE_API_KEY=true` 会使其必需） | UI；没有密钥时数据落入 `INIT_DB_*` 默认值 |
| MLflow | `Authorization: Bearer <tracking token>`；没有时省略 | 否 | 本地无 |
| Comet Opik | `Authorization: <key>`（**裸**，无 Bearer）加 `Comet-Workspace` | 云端是，自托管否 | 云端 UI |
| Laminar | `Authorization: Bearer <project key>` | 是；缺少密钥会跳过该项 | `laminar/mint-api-key.sh`（登录后 `POST /api/cli/api-key`） |
| LangWatch | `Authorization: Bearer sk-lw-…` | 是；缺少密钥会跳过该项 | UI 引导向导、`langwatch/mint-api-key.py`（Playwright；在 3.35.0 上已损坏，见第 2 部分）或 Postgres |
| Latitude | `Authorization: Bearer <key>` | 是；缺少密钥会跳过该项 | 仅 UI（静态加密存储） |
| telemetry.dev | 通过 `headers` 设置 `Authorization: Bearer td_live_…` | 是 | 云端 UI |
| Langtrace | 通过 `headers` 设置 `x-api-key` | 是 | UI，或其 README 中的 NextAuth curl 方法 |
| Sigiro、Maple、otel-desktop-viewer | 无 | 否 | 无 |
| OpenTelemetry Collector | 插件侧无；目标的导出器用容器环境中的凭据签名（通过连接字符串的 Entra、SigV4、OAuth） | 否 | 云端账号 |
| otel-tui | 默认无；设置 `AUTH_TOKEN` 时为 `Authorization: Bearer` | 否 | 你设置的环境变量 |

按 type 的解析器从 `api_key` / `api_key_env` / 厂商环境变量构建正确的请求头：Basic（Langfuse、OpenObserve）、Bearer（OpenLIT、MLflow、Laminar、LangWatch、Latitude、telemetry.dev）、`ApiKey`（Elastic）、裸密钥（Opik）或厂商请求头。全局 `headers:` 块合并在解析器请求头**之下**，因此无法覆盖认证。项上的 `headers_helper`（一个输出请求头的命令，遇到 401/403 时重新运行）合并在两者之上；有它的项不需要静态密钥。

在环境变量模式下，厂商自己的凭据变量（`LANGSMITH_API_KEY`、`LANGFUSE_PUBLIC_KEY`、`WANDB_API_KEY`、`HONEYCOMB_API_KEY`、`ELASTIC_API_KEY`、`OPENLIT_API_KEY`、`MLFLOW_TRACKING_TOKEN`、`OPIK_API_KEY`、`LMNR_PROJECT_API_KEY`、`LANGWATCH_API_KEY`、`LATITUDE_API_KEY`、`AGENTA_API_KEY`、`HYPERDX_API_KEY`）本身永远不会开启导出。这些变量常为其他工具而设置，而 Hermes 会把 `$HERMES_HOME/.env` 加载进进程。开启导出靠的是一个带插件命名空间的 `OTEL_*` 变量。

### C. 路由：数据存放在哪里 {#c-routing-where-it-files-your-data}

| 后端 | 路由机制 | 插件字段 |
|---|---|---|
| Phoenix | project = 资源属性 `openinference.project.name` | 顶层 `project_name` |
| Langfuse | project = 密钥对 | 无 |
| SigNoz | 无 | 无 |
| GreptimeDB | 数据库（`X-Greptime-DB-Name`，默认 `public`），然后是 `service.name` | `db` / `db_env` |
| ClickStack | 密钥 = 团队；`ServiceName` 列 | `api_key` |
| Agenta | 密钥 = 项目；`ag.session.id` 来自 `session.id`；资源属性被丢弃 | `api_key` |
| Gigapipe | `service.name`（Tempo `rootServiceName`、Prometheus `job`、Loki `service_name` 标签） | `resource_attributes`（`service.name`）或 `service_name_from_profile` |
| Aspire Dashboard | 一个 *resource* = `service.name` + `service.instance.id`（每个 Hermes 进程一个）；API 的 `resource=` 只在只有一个实例时接受裸服务名，因此适配器为每个实例命名 | `resource_attributes`（`service.name`）或 `service_name_from_profile` |
| VictoriaTraces / Logs / Metrics | `service.name`（VictoriaTraces 和 VictoriaLogs 的流字段；VictoriaMetrics 的标签） | `resource_attributes`（`service.name`）或 `service_name_from_profile`；日志流键用 `headers: {VL-Stream-Fields: …}` |
| Jaeger / Zipkin / Tempo / LGTM | `service.name` | `resource_attributes`（`service.name`）或 `service_name_from_profile` |
| Uptrace | project = DSN | `dsn` |
| OpenObserve | org 在 URL 路径中，stream 在 `stream-name` 请求头中（默认 `default`；名称错误返回 400） | `stream_name` |
| Parseable | 每个信号一个 dataset：`X-P-Stream: hermes-{traces,metrics,logs}` 加 `X-P-Log-Source: otel-{traces,metrics,logs}` | `traces_dataset`、`metrics_dataset`、`logs_dataset` |
| Honeycomb | `x-honeycomb-dataset` 只对 Classic 密钥生效（在那里每个信号都必需）；Environments 密钥按 `service.name` 路由 trace，指标进入 `Metrics` dataset | `dataset`（新式密钥请保持未设置） |
| W&B Weave | **资源属性** `wandb.entity` 和 `wandb.project`，位于唯一共享的 Resource 上，因此每个进程一个 Weave 项目 | `entity`、`project` |
| Elastic | **资源属性** `data_stream.dataset` / `data_stream.namespace`；collector 会追加 `.otel`，所以 `dataset: hermes_otel` 落入 `traces-hermes_otel.otel-<namespace>`。只允许 `[a-z0-9_.]`（不能有 `-`）；值无效会跳过该项 | `dataset`、`namespace` |
| OpenLIT | org / project / environment = 密钥 | `api_key` |
| MLflow | **必需的** `x-mlflow-experiment-id`（没有则 400；默认 `"0"`，即 Default experiment）；可选 `X-MLFLOW-WORKSPACE` | `experiment_id`、`workspace` |
| Comet Opik | `projectName` 请求头（自动创建，默认 "Default Project"）；云端还需 `Comet-Workspace` | `project`、`workspace` |
| Laminar | project = 密钥 | `api_key` |
| LangWatch | `X-Project-Id`，仅在使用服务密钥时需要 | `project` |
| Latitude | **必需的** `X-Latitude-Project: <slug>`；没有它的 span 会被拒绝，因此缺少 slug 会跳过该项 | `project` |
| Langtrace | project = 密钥；每个项目 id 一张 ClickHouse 表 | `headers` |

Weave 和 Elastic 按**资源属性**路由。插件只有一个 TracerProvider，因此只有一个 Resource：这些属性会到达每一个已配置的后端，同一 type 的两项若取值不同，会在初始化时失败。

### D. 存储哪些信号，其他信号会怎样 {#d-which-signals-it-stores-and-what-happens-to-the-others}

“已存储”指真实 Hermes 轮次实际落地的数据，而不是厂商文档的说法。失败方式很重要，因为插件的调试日志只能看到 HTTP 状态码。

| 后端 | Trace | 指标 | 日志 | 缺失信号的失败方式 | 插件默认值 |
|---|---|---|---|---|---|
| Phoenix | 是 | 否 | 否 | `/v1/metrics` 和 `/v1/logs` 返回 405 | 仅 trace：不创建指标或日志导出器 |
| Langfuse | 是 | 否 | 否 | 没有这些路由 | 仅 trace |
| LangSmith | 是 | 否 | 否 | OTLP 接收只服务 trace | 仅 trace |
| SigNoz | 是 | 是 | 是 | 首次运行设置之前，collector 运行一条 `nop` 管道并重置连接 | 全部开启 |
| Jaeger | 是 | 否 | 否 | 不提供（强制 `metrics: true` 应返回 404） | 仅 trace |
| Agenta | 是 | 否 | 否 | 只挂载了 `/api/otlp/v1/traces`；接收经 Redis stream 异步进行，200 = 已接受 | 仅 trace |
| Gigapipe | 是 | 是（仅累积） | 是 | delta 数据点在 `partial_success` 中被逐个拒绝；`/v1/logs` 返回 204 | 全部开启 |
| Aspire Dashboard | 是 | 是（Gauge、Sum、Histogram；**拒绝指数直方图**） | 是 | — | 全部开启 |
| VictoriaTraces / Logs / Metrics | 是 | 是（各自的存储） | 是（各自的存储） | 没有对应存储却显式设置 `metrics: true` / `logs: true` 时，跳过该项并给出提示 | 按指定的存储开启 |
| ClickStack | 是 | 是 | 是 | 第一个团队存在之前，4317/4318 上没有任何监听（接收器经 OpAMP 下发）；之后没有密钥返回 401 | 全部开启 |
| GreptimeDB | 是 | 是（无指数直方图） | 是 | trace 没有 `X-Greptime-Pipeline-Name: greptime_trace_v1` → 400 "Pipeline is required"；日志**带**上它 → 400 "Unsupported pipeline for logs"（2026-10-11） | 全部开启；pipeline 请求头只加在 trace 上（`metrics_headers` / `logs_headers`）；按信号的请求头集合为空即表示没有 |
| Zipkin | 是 | 否 | 否 | `/v1/metrics` 返回 404；`/v1/logs` 返回 202，但只把记录作为注解保存在一个由 `event.name` 属性命名的 span 上，而插件的记录没有该属性，所以什么都不存（2026-10-11） | 仅 trace |
| Tempo | 是 | 否 | 否 | 不提供 | 仅 trace，即使前面有一个会接受更多信号的 collector；请显式设置 `metrics: true` |
| Grafana LGTM | 是 | 是 | 是 | — | 全部开启 |
| Uptrace | 是 | 是 | 是 | — | 全部开启 |
| OpenObserve | 是 | 是 | 是 | — | 全部开启 |
| Parseable | 是 | 是 | 是 | OSS：没有 collector 时返回 `400 Protobuf ingestion is not supported` | 全部开启 |
| Honeycomb | 是 | 是 | 是 | — | 全部开启 |
| W&B Weave | 是 | 否 | 否 | W&B 只为 trace 记录了该端点 | 仅 trace |
| Elastic | 是 | 是 | 是 | **静默**：导出器报告 SUCCESS，集群为 red 时 collector 的批量索引器失败 | 全部开启，delta 预设 |
| OpenLIT | 是 | 是 | 是 | — | 全部开启 |
| MLflow | 是 | 否 | 否 | `/v1/metrics` 和 `/v1/logs` 返回 404 | 仅 trace |
| Comet Opik | 是 | 否 | 否 | 厂商前缀下返回 404 | 仅 trace |
| Laminar | 是 | **否** | 是 | `/v1/metrics` 返回 **200 但什么都不存** | 指标关闭，日志开启 |
| LangWatch | 是 | 是 | 是 | — | 全部开启 |
| Latitude | 是 | 否 | 否 | ingest 服务只有 `/v1/traces` 和健康检查路由 | 仅 trace |
| telemetry.dev | 是 | 是 | 是 | — | 通用 `otlp`：全部开启 |
| Langtrace | 部分 | 否 | 否 | 不提供 | 通用 `otlp`：设置 `metrics: false`、`logs: false` |
| Sigiro、Maple | 是 | 是 | 是 | — | 通用 `otlp`：全部开启 |
| OpenTelemetry Collector | 是 | 是 | 是 | 取决于目标（`awscloudwatchlogs` 为 alpha）；Collector 的 200 不说明目标的任何情况 | 通用 `otlp`：全部开启 |
| otel-desktop-viewer、otel-tui | 是 | 是 | 是 | —（otel-tui 不接受指数直方图，插件默认也不发送） | 通用 `otlp`：全部开启 |

404/405 或连接重置会出现在调试日志中。Laminar 的“200 但什么都没存”和 Elastic 的 red 集群丢弃则不会。按 type 的默认值（`backend_specs.py` 中每个 `BackendSpec` 上的 `metrics` / `logs`）让用户不必自己踩到这些问题。通用 `otlp` type 无从知晓，所以它开启所有信号，由你关闭接收端拒绝的信号。

`hermes -z`（一次性运行）会在整个进程范围内禁用 Python 日志。插件在其 handler 安装期间把该阈值提升到采集级别，因此一次性运行也会导出全部三种信号。

### E. 指标：时间性、直方图、名称 {#e-metrics-temporality-histograms-names}

| 后端 | 需要的时间性 | 插件预设 | 指数直方图 | 存储后的名称形式 |
|---|---|---|---|---|
| Grafana LGTM（Mimir）、Tempo 侧的 Prometheus | 累积；除非开启 `otlp-deltatocumulative`，否则 delta 被丢弃 | 累积 | Prometheus 3.8+ 原生直方图；Mimir 仅在开启原生直方图接收时支持 | `hermes_token_usage_total`；直方图扩展出 `_sum` / `_count` / `_bucket`；追加单位（`_seconds`、`_milliseconds`） |
| OpenObserve | 累积可用；delta 未记录在文档中 | 累积 | 未记录在文档中 | **每个指标一个 stream**，去掉 `_total`（`hermes_token_usage`），直方图拆成 `_sum` / `_count` / `_bucket` 三个 stream |
| SigNoz | 推荐 delta；指数直方图仅支持 delta 且仅自托管 | **delta** | 仅自托管 | `hermes_token_usage_total`，`.sum` / `.count` / `.bucket` 视图 |
| Uptrace | 偏好 delta，会转换累积 | **delta** | 推荐 | 保留带点的名称；MQL `$m` |
| Elastic | **必须 delta**：ES 不处理累积直方图，转换累积计数器时有损 | **delta** | 接受 | ES 数据流 |
| Honeycomb | 均可 | 累积 | 未验证 | — |
| OpenLIT | 累积原样存储 | 累积 | 存储 | ClickHouse `otel_metrics_*` 表 |
| Gigapipe | **仅累积**（delta 按数据点拒绝） | 累积 | 转换为 `_bucket` / `_sum` / `_count` | Prometheus 写法（`hermes_token_usage_total`、`target_info`、`otel_scope_*`）；PromQL 由 15 s 汇总提供 |
| Aspire Dashboard | 均可，按发送的原样存储 | 累积 | **拒绝** | 带点的 OTel 名称，仅在 UI 中（没有指标读取路由） |
| VictoriaMetrics | 原生累积；自 v1.132 起 delta 原样存储 | 累积 | 转换为 `vmrange` 直方图 | **由服务端标志决定**：带 `-opentelemetry.usePrometheusNaming`（内置栈）时为 `hermes_token_usage_total` / `…_seconds_sum`；不带时为带点的 OTel 名称；默认每个资源属性都成为一个标签 |
| ClickStack | 均可，按发送的原样存储 | 累积 | 存储（`otel_metrics_exponential_histogram`） | 保留**带点的**名称（`hermes.token.usage`）；每种类型一张表（`otel_metrics_sum` / `_gauge` / `_histogram`，含 `Count` + `Sum`），`TimeUnix` 以秒为单位，`Attributes` map 保留原始键 |
| GreptimeDB | 均可，按发送的原样存储 | 累积 | **拒绝**（"not supported yet"） | 每个指标一张表，Prometheus 写法（`hermes_token_usage_total`、`…_seconds_sum` / `_count` / `_bucket`），`greptime_timestamp` ms + `greptime_value`，每个标签一个 TAG 列 |
| OpenTelemetry Collector | 取决于目标：Application Insights 需要 **delta**，所以 `azuremonitor` 运行 `cumulative_to_delta`；AWS 和 Google Cloud 接受累积 | 累积 | — | 取决于目标 |
| Parseable、通用 `otlp`、Sigiro、Maple、otel-desktop-viewer、otel-tui | 取决于其背后的存储 | 累积 | Sigiro 有一张 `exp_histogram` 表 | — |
| Datadog、New Relic、Logfire（通用 `otlp`） | **必须 delta**（Datadog 拒绝累积 sum；Logfire 仪表盘保持空白；New Relic 偏好 delta） | 无：在该项上设置 `metrics_temporality: delta` | Datadog 和 New Relic 接受 | — |
| LangWatch | 存储（一个轮次 73 个指标数据点，2026-10） | 累积 | — | — |

预设是每个 `BackendSpec` 的 `temporality` 字段（`signoz`、`uptrace`、`elastic` → `delta`）。项上显式设置的 `metrics_temporality` 优先；顶层键作用于所有后端。`metrics_histogram: exponential` 是全局的，因此只有在每个已配置后端都接受 base-2 直方图时才使用。

**短时运行。** Prometheus 系列的存储在最后一个样本之后五分钟把序列视为过期，所以一次性轮次唯一的累积数据点会从“当前”查询中消失：请扩大时间范围。Datadog 和 New Relic 把第一个累积数据点视为基线，所以同一个轮次在那里计为零，而以 delta 发送则完整计入。长时间运行的网关不受影响。

### F. 语义：UI 能理解什么，以及如何汇总一个 trace {#f-semantics-what-the-ui-understands-and-how-it-totals-a-trace}

| 后端 | 读取的属性命名空间 | trace 级 token 总量 | 自行为调用计价？ | 会话 / 线程键 |
|---|---|---|---|---|
| Phoenix | OpenInference（`llm.token_count.*`、`input.value`、`openinference.span.kind`） | 读取根 span 自身的汇总 | 是，依据 token 计数 | `session.id` |
| Langfuse | `gen_ai.*`（包括旧版 `gen_ai.system`） | 读取根 span；对非 GENERATION 的 observation 把 `usage` 填零 | 是 | `session.id` |
| LangSmith | 经其 OTLP 接收的 `gen_ai.*` | 未在 OTLP 上验证 | — | 未验证 |
| SigNoz | 其 LLM 视图中用 `gen_ai.*`；其他地方为原始标签 | 不适用（span 表） | 通过派生指标 | 任意属性 |
| Agenta | 服务端有 OpenInference、OpenLLMetry **和** OTel GenAI 适配器：`ag.type.span`（`agent` / `chat` / `tool`）、`ag.metrics.tokens` | **沿树向下累积**；在 1.x 上测得（2026-10-11）：根 span 的总量等于各 `api.*` span 之和，没有重复计数，因此 `root_usage` 保持开启 | 是，针对有价格的模型（`ag.metrics.costs`） | `ag.session.id` ← `session.id` |
| Gigapipe | 无；原始标签，TraceQL | 不适用 | 否 | 任意属性（TraceQL） |
| Aspire Dashboard | 对 chat-completion span 有 **GenAI 可视化器**（`gen_ai.input.messages` / `gen_ai.output.messages`，自 13.1 起含工具定义）；其他为原始属性 | 不适用 | 否 | UI 中任意属性 |
| VictoriaTraces | 无；属性以 `span_attr:` / `resource_attr:` / `scope_attr:` 前缀存储，可在 vmui 中搜索 | 不适用 | 否 | 任意属性（Jaeger `tags`） |
| ClickStack | 无；每个属性都可在 HyperDX 的 Lucene 风格搜索中检索（`SpanAttributes.gen_ai.usage.input_tokens:>1000`） | 不适用 | 否 | 任意属性 |
| GreptimeDB | 无；属性成为带类型的列（`"span_attributes.gen_ai.usage.input_tokens"` Int64） | 不适用 | 否 | 任意列；SQL |
| Jaeger、Zipkin、Tempo、LGTM | 无；原始标签（Zipkin：所有值都是字符串） | 不适用 | 否 | 任意属性（Tempo：TraceQL；Zipkin：`annotationQuery`） |
| Uptrace、OpenObserve | 所有属性均可搜索，键**以下划线展平** | 不适用 | 否 | `hermes_session_id` |
| Honeycomb | 根据到达的内容自动创建列（`gen_ai.*`、`llm.*`） | 不适用 | 否 | 任意列 |
| W&B Weave | `gen_ai.*`；根 span 上的 `wandb.thread_id`、`wandb.is_turn=true` | 按调用 | — | `gen_ai.conversation.id` / `wandb.thread_id` |
| Elastic | 原始字段；Kibana 仪表盘使用 `hermes.token.usage`、`hermes.model.usage`、工具耗时 | 不适用 | 否 | 任意字段 |
| OpenLIT | `gen_ai.request.model`、`gen_ai.usage.*`、`gen_ai.tool.*` | 不适用 | 否 | 日志上的 `hermes.session_id` |
| MLflow | 针对 GenAI 语义约定、OpenInference 和 OpenLLMetry 的转换器 | **自行计算**（`mlflow.trace.tokenUsage`），读取根 span | 是（`mlflow.trace.cost`，仅限有价格的模型） | `mlflow.trace.session` = Hermes 会话 id |
| Comet Opik | GenAI 语义约定和 OpenInference；`gen_ai.request.model`、`gen_ai.provider.name` | **对每个 span 求和** → 不发送根 span 汇总（`root_usage: false`） | 是（`total_estimated_cost`，未知模型为 null） | `thread_id` = Hermes 会话 |
| Laminar | `gen_ai.usage.*`；span 类型 LLM 和 TOOL（在 1.x 上测得：`api.*` 和 `llm.*` 类型为 LLM） | 读取根 span | 是（未知模型为 0） | — |
| LangWatch | `gen_ai.*` | **对每个 span 求和** → 不发送根 span 汇总（`root_usage: false`） | — | `thread_id` = Hermes 会话 |
| Latitude | 明确使用 GenAI 语义约定 | 按 span 的列（`cost_*`） | 是 | session 列 |
| telemetry.dev | 仅 `gen_ai.*`；忽略 OpenInference 属性 | — | — | 根 span 上的 `gen_ai.conversation.id` |
| Langtrace | 其自有的基于 `gen_ai.*` 的模式 | — | — | — |
| Maple | AI trace 索引（模型、token、费用、工具）；是否识别未验证 | — | — | — |

插件在这里做的事：

1. 它在每个 span 上同时发出**两种**约定：OTel GenAI 的 `gen_ai.*` 和 OpenInference 的 `llm.*`，这样 Phoenix、Langfuse 和 OpenLIT 都能找到各自索引的写法。
2. 它把轮次的 token 总量放在会话 span、`hermes.turn` **以及**每个 `chat <model>` span 上。通过对每个 span 求和来汇总 trace 的后端（Opik、LangWatch）会把 token 计算不止一次。对这两个 type（其 `BackendSpec` 上为 `root_usage: false`），绑定到该项的导出器发送会话 span 和轮次 span 时不带 `gen_ai.usage.*` / `llm.token_count.*`。只有该后端收到的副本会变；其他导出器和本地存储都保留汇总。Phoenix、Langfuse、MLflow 和 Laminar 读取根 span 的数值。
3. 它设置 `session.id`、`gen_ai.conversation.id` 和旧版的 `hermes.session_id`，并为 Weave 设置 `wandb.thread_id`，使每个后端的“对话”都对应一个 Hermes 会话。

### G. 属性上限 {#g-attribute-limits}

| 后端 | 上限 | 处理方式 |
|---|---|---|
| Tempo | 默认在 **2048 字节**处截断属性值，在 `content_capture: full` 下会截断 `gen_ai.input.messages` | `tempo/tempo.yaml` 设置 `distributor.max_attribute_bytes: 131072` |
| Agenta | 属性按命名空间存储为**嵌套对象**（`gen_ai.usage.total_tokens` → `{gen_ai: {usage: {total_tokens}}}`），另加 Agenta 的 `ag.*`；资源属性被丢弃；批次上限 10 MB | 适配器展平为带点的键，并丢弃 `ag.data` / `ag.meta` 副本 |
| Gigapipe | 读取时（`/api/traces/{id}`）每个属性值都是**字符串**；日志属性变成 Loki **标签**（点 → 下划线），scope 名称被丢弃；请求上限 64 MiB | 适配器把值转换回来；不支持 logger 过滤和 logger 列表 |
| Aspire Dashboard | 每项 128 个属性（`DASHBOARD__TELEMETRYLIMITS__MAXATTRIBUTECOUNT`），默认不限制值长度；100 000 个 trace 和日志，每个维度 50 000 个指标数据点，最旧的被淘汰 | 已记录在文档中 |
| VictoriaTraces / Logs | 每个 Jaeger tag 的类型都是 `string`（`"23571"`、`"false"`），OTLP 状态是一个 `error` tag；日志字段值为字符串；每行 1000 个字段，每个 trace 请求 64 MiB，`-search.maxTraces` 1000；VictoriaMetrics 每个序列 40 个标签，值 4096 个字符 | 适配器把 tag 值转换回来，并从 `error` 读取状态 |
| ClickStack | `SpanAttributes`、`ResourceAttributes`、`LogAttributes` 和指标的 `Attributes` 都是 `Map(String, String)`：每个值都是**字符串** | 适配器把数字和布尔值转换回来，类 id 的键除外 |
| GreptimeDB | 每个属性键都成为 `opentelemetry_traces` 的一**列**（每出现一个新键，模式就增长；`Int64` 可能拓宽为 `Float64`）；trace 表按 `trace_id` 首字符分为 16 个分区 | 已记录在文档中；在 SQL 中为带点的列名加引号 |
| Zipkin | 每个属性都成为**字符串** tag（数字和布尔值不加引号，数组以逗号连接且没有方括号，kvlist 为 JSON）；span link 被丢弃；INTERNAL span 丢失其 kind | 适配器把数字和布尔字符串转换回来，类 id 的键除外 |
| Langtrace | 只保留**字符串和整数**属性；**丢弃布尔和双精度**；只读取一个批次中的 `resourceSpans[0]` | 已记录在文档中；仅供评估的后端 |
| Langfuse | 在 TOOL observation 上丢弃导出器的 `tool.` 前缀 | 适配器恢复该前缀 |
| OpenObserve、Uptrace、Loki | 存储时属性名中的点变成下划线（`llm.model_name` → `llm_model_name`），不可逆 | 适配器用 `KNOWN_ATTRIBUTES` 表映射回来；冲突时取点更多的名称 |
| Uptrace 2.1 | 读取侧的属性键带类型后缀（`hermes_session_id::str`） | 由适配器去除 |
| LangWatch、Latitude | 请求上限 10 MiB 和 32 MiB | 在 `content_capture: full` 下 span 批次降为 64，因为包含完整提示词的 512 个 span 的 POST 会超出接收端上限 |
| New Relic（通用 `otlp`） | 超过 1 MB 的负载被拒绝；属性值最多 4095 个字符；最多 128 个 span 属性和 64 个资源属性 | 使用 `content_capture: preview` 或更小的 `max_export_batch_size` |
| 全部（插件侧） | 日志属性值受 `max_attribute_length` 限制（默认 4096，在脱敏之后应用） | 可配置 |

### H. 读回：查询 API、认证、版本差异 {#h-reading-it-back-query-api-auth-version-splits}

Hermes Desktop 和其他读取方通过十四个读取适配器读取十五种 type。每种使用不同的 API，其中四个适配器（Phoenix、Langfuse、Jaeger、Uptrace）处理其后端不同版本之间的 API 变化。

| 后端 | 读取 API | 读取侧认证与写入侧对比 | 版本差异 | 适配器如何找到轮次的根 span |
|---|---|---|---|---|
| Phoenix | 仅 **GraphQL**，`POST /graphql` | 可选 Bearer（写入：无） | Phoenix 20 移除了 `rootSpansOnly` / `orphanSpanAsRootSpan`；适配器对每个 URL 内省一次模式，改为发送 `parent_id is None` | `parent_id is None`；从不替换项目 |
| Langfuse | v3：`/api/public/traces`、`/api/public/traces/{id}`、`/api/public/observations`；v4：`/api/public/v2/observations` 加 `/api/public/v2/metrics` | 同一个 Basic 密钥对 | **v3 与 v4**：v4 的 `events_only` 移除了 `/api/public/traces`、`/observations`、`/sessions`（404 中提到 `events_only`）；每个 URL 探测一次，`query_api: v3\|v4` 可固定；Langfuse Cloud 宣布 v3 路由于 2026-11-16 退役 | v3：详情的根 = 没有父级的 observation，否则使用合成根。v4：带 `isRootObservation` 的 AGENT observation |
| SigNoz | 三种信号都用 `POST /api/v4/query_range`（查询构建器）；`GET /api/v1/traces/{id}` | **始终必需**，即使在 localhost：同时以 `SIGNOZ-API-KEY` 和 `Authorization: Bearer` 发送（OSS 版本没有 PAT 端点，因此密钥是一个 30 分钟的会话 JWT） | — | `parentSpanID = ""` |
| Jaeger | v1：`/api/traces`；v2：**`/api/v3/...`**（OTLP-JSON，v2 唯一提供的 API） | 可选 Bearer（写入：无） | **v1 与 v2**：每个 URL 探测一次，先探测 classic，因为 Jaeger 1.x 也有一个参数为 snake_case 的 `/api/v3` 网关；`query_api: v1\|v3` 可固定。v2 对空搜索返回 404 "No traces found" | 客户端：没有 `CHILD_OF` 引用的 span；每次搜索都指定一个服务 |
| Agenta | `POST /api/spans/query`（`TracingQuery`：`windowing` 加由 `{field, key, value, operator}` 组成的 `filtering` 树；没有耗时字段；嵌套的 `or` 组被丢弃） | 与写入侧相同的 `ApiKey` | 在 v0.122 上验证；2026-12-14 检查了 v0.133.3 | 服务端 `parent_id is null` |
| Gigapipe | 一个端口上的三个 Grafana API：Tempo `/api/search`（TraceQL `q`，`start`/`end` 以**秒**为单位）、Prometheus `/api/v1/*`（range-vector 即时查询返回**空**）、Loki `/loki/api/v1/*`（仅标签）；见第 2 部分 | 无（配置后为 Basic） | 2026-12-14 检查了 v5.7.0 | 服务端 `nestedSetParent < 0` |
| Aspire Dashboard | `GET /api/telemetry/{resources,traces,spans,logs}` 和 `/traces/{id}` → **OTLP JSON**，带 `totalCount` / `returnedCount`；过滤器（13.6.1）：`resource`、`limit`、`offset`，日志上还有 `traceId` + `search`；**没有时间窗口，没有指标路由**；`?resource=<unknown>` → 404 | API 受密钥保护时用 `x-api-key` | 13.6+（该 API 是新的） | 客户端：没有 `parentSpanId` 的 span |
| VictoriaTraces / Logs / Metrics | trace：`/select/jaeger` 下的 Jaeger v1 JSON（`service` 必需，`tags` 用于普通键，`operation` 精确匹配，`minDuration` 带单位，`start`/`end` 为 µs；`limit` 的排序未记录在文档中，因此适配器多取 500 条）；指标：VictoriaMetrics 上的 Prometheus API；日志：LogsQL `POST /select/logsql/query` → NDJSON；**没有 Loki 查询 API** | 可选 Basic（与写入相同） | VictoriaTraces 尚未到 1.0 | 客户端：没有 `CHILD_OF` 引用的 span |
| ClickStack | ClickHouse HTTP（`POST /?database=…&default_format=JSON`，`output_format_json_quote_64bit_integers=0`）：对 `otel_traces`、`otel_logs`、`otel_metrics_*` 执行 SQL；错误的查询返回 400/404 和文本正文，因此每个错误都是 `backend` 错误，从不是“未找到” | ClickHouse Basic 认证（all-in-one 上为 `api` / `api`；`default` 仅限 localhost），与写入密钥分开 | — | 服务端 `ParentSpanId = ''` |
| GreptimeDB | trace：`/v1/jaeger` 下的 Jaeger v1 JSON（`service` 必需，`start`/`end` 为 µs，`tags` 为 JSON，`operation` 精确匹配，`minDuration` 带单位；**`limit` 保留的 trace 是任意的**，因此适配器多取 500 条再截取一页）；指标：按指标表读取原始样本的 SQL（PromQL `query_range` 可用，range-vector 即时查询返回空正文）；日志：对 `opentelemetry_logs` 执行 SQL，使用 `json_get_string(log_attributes, '["key"]')` 方括号路径 | 可选 Basic（与写入相同） | — | 客户端：没有 `CHILD_OF` 引用的 span |
| Zipkin | API v2：`/api/v2/traces`（`serviceName`，`spanName` 精确匹配，`annotationQuery` 形如 `k=v and k2=v2`，`endTs` + `lookback` 以 ms 为单位，`minDuration` 以 µs 为单位）、`/api/v2/trace/{id}` | 代理时可选 Bearer（写入：无） | — | 客户端：没有 `parentId` 的 span；`annotationQuery` 匹配任意 span，因此仅根 span 模式会重新检查根 span |
| Tempo / LGTM | Tempo `/api/search`（TraceQL）+ `/api/traces/{id}`；Prometheus `/api/v1/query`（range vector）和 `/api/v1/query_range`；Loki `/loki/api/v1/query_range` | 无 | — | TraceQL `nestedSetParent < 0` 加 `spss=1`；trace id 重新补齐到 32 位十六进制，因为 Tempo 会丢掉前导零 |
| Uptrace | `/internal/v1`，有**两种方言**（2.1：`/spans/{p}`、`/logs/{p}`、`/metrics/{p}`，ms 时间，`::str` 键；2.0：全部在 `/tracing/{p}` 下）；指标用 MQL | **用户** token（`user_token_env`），而不是 DSN 的项目 token | **2.0 与 2.1**，每个进程经 `/internal/v1/logs/{p}/systems` 探测一次（2.0 返回 SPA 的 HTML）；2.2.0 改变了列表行和 trace-id 过滤器（第 2 部分） | 2.1：服务端 `_parent_id = ""`；2.0：客户端根据 `parentId` |
| OpenObserve | 带 SQL 的 `POST /api/{org}/_search?type=traces\|metrics\|logs`；列信息来自 stream schema 端点 | 同一个 Basic 密钥对 | 父级列因版本不同而是 `reference_parent_span_id`、`reference`（JSON 字符串）或 `parent_span_id`；按顺序尝试 | 该列 `IS NULL OR = ''` |
| LangSmith、Honeycomb、Weave、Elastic、Parseable、OpenLIT、MLflow、Opik、Laminar、LangWatch、Latitude、`otlp` | **无读取适配器**：使用本地存储或后端自己的 UI | — | Honeycomb 的 Query Data API 仅限 Enterprise，异步，且限 7 天 | — |

指标读取有其自身的特殊行为，都与**一次性进程**有关：

- PromQL `increase()` 从不计入序列的第一个样本。Prometheus 适配器读取原始 range-vector 样本，当序列在窗口内开始时计入第一个样本（`counter_increases`）。
- SigNoz 的 `increase` 会对共享同一步长的轮次多计，并把每一步标记在按纪元对齐的起点。适配器按进程读取 `latest`，自行求差值。
- Uptrace 会把计数器的累积值向前填充，其直方图的 `count($m)` 是样本数而不是观测数。适配器计算 `sum($m)/avg($m)`。
- OpenObserve 以数字字符串返回数值，列出指标 stream 时不带时间范围。

日志读取的差别在于事件名存放的位置。Loki 和 OpenObserve 有 `event_name` 列；OpenObserve 在第一个事件被接收前查询该列会报错，适配器改为返回空。SigNoz 没有该列，使用 `event.name` 属性。Uptrace 把它保存为 `event_name` 属性，而它自己的 `eventName` 是行的类别。

### I. 运维：资源占用、首次运行，以及各目录打了哪些补丁 {#i-operations-footprint-first-run-and-what-each-folder-patches}

常驻内存是一个轮次之后的值（`docker-compose/README.md`，Disk and memory 一节）；就绪时间来自各目录的 README。

| 后端 | 容器数 | 常驻内存 | 就绪耗时 | 首次运行步骤 | 目录规避的上游问题 | 许可证 |
|---|---|---|---|---|---|---|
| Phoenix | 1 | 低于 100 MB | ~10 s | 无 | 除非添加卷，否则 SQLite 随容器一起消失 | Elastic License 2.0 |
| Langfuse | 6 | ~3 GB | 20-60 s；导出后 10-20 s trace 才出现（经 MinIO 异步） | 无（无头初始化预置用户和密钥） | `LANGFUSE_VERSION=4` 是独立的数据集：切换时执行 `down -v` | MIT 核心 + EE 目录 |
| SigNoz | 4（+2 个一次性任务） | — | 30-60 s；在全新卷上，collector 要在迁移完成后才接受 OTLP（第 2 部分） | **必需**的管理员注册（`POST /api/v1/register`，12 位以上大小写混合密码），否则 collector 保持 `nop` 并重置连接 | — | OSS |
| Jaeger v1 / v2 | 1 | ~25 MB | 数秒 | 无 | v1 分支止于 1.76.0 | Apache-2.0 |
| Agenta | 11（上游 15-17） | ~2 GB（api ~900 MB） | ~1-2 min | 注册并生成密钥（`mint-api-key.sh`） | 去掉了 runner（`SYS_ADMIN` + `/dev/fuse`）、playground 服务、cron、Composio 和 Traefik（Docker socket）；nginx 作为入口；PostHog 密钥置空；镜像约 4 GB | MIT（ee/ 单独） |
| Gigapipe | 2 | ~16 MB + ~300 MB ClickHouse | ~10 s | 无 | `BULK_MAX_AGE_MS=100`，使一次性轮次可立即查询；qryn-view UI 内置于镜像 | AGPL-3.0 |
| Aspire Dashboard | 1 | ~75 MB | ~10 s | 无（匿名模式） | `app` 用户无法写入挂载在新路径上的卷（崩溃循环 "Access to the path is denied"），因此卷放在 `/home/app`；需要 `PERSISTENCE_MODE=Resume`，否则正常关闭后数据消失；没有 shell 可做健康检查 | MIT |
| VictoriaTraces / Logs / Metrics | 3 | 合计 ~35 MB | 数秒（`/health` → `OK`） | 无 | 镜像没有 shell，因此 Compose 无法对其做健康检查；30 s 的 `-search.latencyOffset` 会隐藏最新的样本 | Apache-2.0 |
| ClickStack | 1（四个进程） | ~1.1 GB | ~30 s 达到健康；第一个账号创建后约 20 s OTLP 接收器就绪 | 创建账号（无默认登录）并生成接收密钥：`mint-api-key.sh` | 上游不发布 ClickHouse 端口，且其 `default` 用户仅限 localhost，因此该目录发布 8124 并使用 `api` / `api`；镜像 2.6 GB；TTL 3 天 | MIT |
| GreptimeDB | 1 | ~95 MB | ~10 s | 无 | 主机端口 4398（上游 4000 与开发服务器冲突：`[::1]:4000` 上的 Node 服务器会让 `localhost:4000` 挂起） | Apache-2.0 |
| Zipkin | 1 | ~300 MB | ~20 s（JVM） | 无 | 原版镜像没有 OTLP：该目录运行 `ghcr.io/openzipkin-contrib/zipkin-otel` 0.3.0（Zipkin 3.6.0），上游标为实验性；内存存储上限 500 000 个 span | Apache-2.0 |
| Tempo | 2 | ~260 MB | 搜索滞后 20-30 s | 无 | 从配置中移除了 metrics-generator；提高了属性上限（G） | AGPL-3.0 |
| Grafana LGTM | 1 | — | ~30 s | Grafana admin/admin | `spanmetrics` connector 的维度设为插件的属性名；因端口 3000 / 4318，`all.sh` 跳过它 | AGPL-3.0 |
| Uptrace | 4 | — | ~20 s（上游 compose：~60 s） | 无（DSN 已预置） | 从上游的 12 个服务精简而来 | OSS + 高级功能 |
| OpenObserve | 1 | — | 数秒 | 无 | compose 健康检查是假阴性 | OSS |
| Parseable OSS | 2 | ~190 MB | 数秒 | 无 | 前面加 collector：拒绝 protobuf，没有 API 密钥 | AGPL-3.0 |
| Elastic | 3 | ~1.6 GB | 等待集群变为 `yellow`/`green` | 无 | 禁用磁盘水位线（Docker VM 磁盘使用超过 90 % 时，所有分片都处于未分配状态，插件侧没有任何错误）；`otel.yaml` 中设置 90 s 导出器超时 + 队列 | Elastic |
| OpenLIT | 2 | ~560 MB | ~30 s | 登录 `user@openlit.io` | 挂载了 collector 配置（2.1.0 需要它才能监听 4318；2.2.0 有自己的接收器）；第一个 span 到达之前提示 "Unknown table otel_traces" | Apache-2.0 |
| MLflow | 1 | ~1.2 GB | ~20 s | 无 | 需要 MLflow ≥ 3.6 **和 SQL 存储**（文件存储拒绝 OTLP）；主机端口 5001，因为 macOS AirPlay 占用了 5000 | Apache-2.0 |
| Comet Opik | 7 + 一个 bucket 任务 | ~2.1 GB | ~1-3 min | 无 | 去掉了 python-backend；`OPIK_USAGE_REPORT_ENABLED=false` | Apache-2.0 |
| Laminar | 5 + init 任务 | ~600 MB | ~1 min | 生成密钥（B） | 发布的前端没有创建 Quickwit `spans_v2` 索引：由 `quickwit-init` 任务创建，否则 span 搜索一直为空 | Apache-2.0 |
| LangWatch | 5 | ~1.9 GB | **~5 min** 的 ClickHouse 迁移（`/api/health` → 204） | 引导向导生成密钥 | 去掉了 NLP 和 evaluator 服务 | Apache-2.0 |
| Latitude | 13 | — | 拉取约 18 GB 后 ~2 min | 通过 Mailpit 用 magic link 登录；创建项目；复制密钥 | 自带**自己的** Hermes 插件：两者同时运行会让每个轮次产生两份 trace | MIT |
| Langtrace | 3 | ~780 MB | — | 登录 `admin@langtrace.ai` | 上游 ClickHouse 对 `localhost` 的健康检查解析到 `::1`，永远不通过；镜像 4.45 GB；最后一次发布 2025-04 | AGPL-3.0 |
| Sigiro | 1 | 76 MB | 数秒 | 无 | 闭源 | 专有 |
| OpenTelemetry Collector | 1 | ~40 MB | ~1 s | 选择 `COLLECTOR_TARGET`（默认输出到 `docker logs`） | distroless 镜像（从主机做健康检查）；`${env:}` 只在值中有效，因此自定义请求头名称需要复制一个目标 | Apache-2.0 |
| otel-desktop-viewer | 1 | ~105 MB | ~1 s | 无 | 镜像的 CMD 使用内存存储；该目录在卷上加 `--db`；没有 shell 或 curl（从主机做健康检查） | Apache-2.0 |
| otel-tui | 1（`docker run -d -i -t`，无 compose） | ~30 MB | 数秒 | `docker attach` | 需要 TTY 和打开的 stdin；没有 ENTRYPOINT（`/otel-tui`） | Apache-2.0 |
| Maple Local | 1 | ~340 MB | 数秒（`up -d --build`） | 无 | 从发布 tarball 构建；需要二进制旁有 `libchdb.so` | FSL-1.1（源码可见） |

凡是上游提供开关的 compose 文件，匿名使用遥测都已关闭（OpenLIT、Opik、Laminar、Langtrace、Tempo、Grafana、Parseable；ClickStack 的 Next.js 遥测在镜像中已关闭）。

### J. 不在仓库中的后端及原因 {#j-not-in-the-repo-and-why}

| 候选 | 原因 |
|---|---|
| AgentOps | 需从源码构建，需要 Supabase CLI 和插件无法完成的 JWT 交换 |
| Monocle | 是 SDK，不是服务器 |
| Helicone、Lunary | 没有 OTLP 接收 |
| Pydantic Logfire | 三种信号都在 `logfire-{us,eu}.pydantic.dev/v1/*`；请求头是**裸写入 token**；累积指标下仪表盘保持空白，因此需要 `delta`；自托管仅限企业版；在有账号可供验证之前不提供 type |
| Datadog | 无 agent 接收 `otlp.<site>/v1/*`，每个信号都带 `dd-api-key`，trace 还需 **`dd-otlp-source: llmobs`** 才能进入 LLM Observability；指标接收**仅接受 delta**；负载上限 512 KiB / 5.1 MiB / 15 MiB；延迟 3-5 min |
| New Relic | `otlp.nr-data.net/v1/*`，`api-key: <license key>`；**负载上限 1 MB**，值 4095 个字符，128 个 span 属性；偏好 delta |
| Azure Monitor | 没有静态密钥的 OTLP 端点：需要 Microsoft Entra bearer；要求 delta 和指数直方图。通过 [Collector 的 `azuremonitor` 目标](/backends/azure-monitor)记录在文档中（`azure_monitor` 导出器、连接字符串、`cumulative_to_delta`）；该路径未经验证 |
| （Logfire、Datadog、New Relic、Azure Monitor） | 目前可通过通用 `otlp` 加 `metrics_temporality: delta` 使用 |
| Honeycomb、W&B Weave、LangSmith、telemetry.dev | 仅 SaaS；在站点上有文档，没有可 compose 的内容 |

## 第 2 部分：各后端的特殊行为及处理 {#part-2-each-backends-quirks-and-the-treatment}

格式：**特殊行为** → 处理方式。第 1 部分矩阵中已有的事实不再重复。

### Phoenix（`phoenix`） {#phoenix-phoenix}
- Token：Phoenix 读取 OpenInference 而不是 GenAI → 插件两者都发出；token 在 `chat` span 上，由 Phoenix 自行汇总。
- 没有默认 endpoint → 该项需要设置一个。
- Phoenix 中的 `status=error` 指**根** span 的状态；本地存储中指任意 span 出错。这是语义差异，已记录在文档中。
- Phoenix 20 去掉了 `rootSpansOnly` 参数（在 20.20.0 上每次搜索都是 502）→ 适配器对每个 URL 内省一次 `Project` 类型，并切换为 `parent_id is None`。旧版本默认开启 `orphanSpanAsRootSpan`，会泄出父级已被分页移出的模型提供方调用 span → 强制关闭。
- 一个项目即一个服务 → `service` 过滤器为 `none`。缺少 `project_name` 是一个会列出所有项目的错误，从不静默回退。
- `attributes` 以一个嵌套的 JSON 字符串返回 → 展平为带点的键。
- 2.0（2026-12-14）：在 `trace_scope: turn` 下，会话根 span 带有轮次的模型、提供方、提示词和回答，因此卡片、模型过滤器和自由文本搜索都从那里读取。实时复查（23.0.0，批次 B261214-030734）：32 通过，7 跳过，0 失败。

### Langfuse（`langfuse`，v3 和 v4） {#langfuse-langfuse-v3-and-v4}
- 原样 POST 到根 URL 会得到 405，只有 `opentelemetry` logger 能看到 → 解析器补全厂商前缀；调试日志每个批次有一行 `SUCCESS|FAILURE`。
- `docker.io/minio/minio` 已离开 Docker Hub → compose 与上游一样使用 `cgr.dev/chainguard/minio`。
- v4 的 `events_only` 移除了 v3 的 trace 端点 → 适配器探测 `GET /api/public/traces?limit=1`，把提到 `events_only` 的 404 视为 v4，并读取 `/api/public/v2/observations` 加 `/api/public/v2/metrics`；`query_api: v3|v4` 可固定。v4 的 observation 不带输入、输出或按 span 的用量；trace 总量来自指标查询。
- OTLP observation 把 span 属性保存在 `metadata.attributes` 下，而 Langfuse 对非 GENERATION 类型把自己的 `usage` 填零 → 适配器优先读取属性，并对 OTLP observation 跳过 `usage`。
- 接收经 MinIO 异步进行 → SUCCESS 后 10-20 s trace 才出现。
- 端口 3000 与 Grafana（LGTM）和 Latitude 冲突。
- Span kind：observation 只带 Langfuse 的类型（GENERATION、CHAIN、AGENT、TOOL）；`metadata.attributes` 保留 `openinference.span.kind` / `traceloop.span.kind`，但不保留 OTLP kind → 每个 span 读回都是 INTERNAL。丢弃它的是 Langfuse，不是适配器（在 `/api/public/observations` 上检查，3.227.1，2026-12-14）。
- 2.0（2026-12-14）：会话根 span 带有轮次的模型、提供方、提示词和回答（`trace_scope: turn`）。实时复查（3.227.1，批次 B261214-031408）：28 通过，11 跳过，0 失败。根 span 的类型仍是 AGENT。未运行 v4。

### LangSmith（`langsmith`） {#langsmith-langsmith}
- 经 OTLP 的普通 `backends:` 项，因此与其他后端一起扇出。只有在 `OTEL_LANGSMITH_*` 或某一项指定了该后端之后，`LANGSMITH_API_KEY` / `LANGSMITH_PROJECT` / `LANGSMITH_ENDPOINT` 才会填入值。

### SigNoz（`signoz`） {#signoz-signoz}
- 在全新卷上，管理员存在之前，OpAMP 给 collector 下发一条 `nop` 管道：所有健康检查都是绿色，每个 OTLP POST 都被重置连接 → 使用 README 中的无头 `POST /api/v1/register` 方法；检查 `GET /api/v1/version` → `setupCompleted`。
- 在全新卷上（v0.154.0，collector v0.166.0，2026-12-14），collector 还要等待自身的模式迁移，在负载较高的主机上约三分钟；此时发送的一个批次丢失了（ClickHouse 中 0 个 span）→ 发送前等待 `signoz-otel-collector` 的日志中出现 `Starting health_check extension`。
- SigNoz Cloud 默认不接受指数直方图。
- 查询 API 位于 UI 端口上，即使在 localhost 也需要认证 → `query_port: 3301` 加 `api_key_env`。社区版没有 PAT 端点（`/api/v1/pats` 返回 SPA 页面）；唯一的凭据是来自 `POST /api/v2/sessions/email_password` 的 30 分钟会话 JWT。
- 在 v0.119 上，trace 详情 `POST /api/v1/traces/{id}` 返回 SPA 页面 → 先用 `GET`，4xx 之后才用 POST。直方图的各部分名称**带点**（`hermes.tool.duration.sum` / `.count`）→ 合并为一个直方图。
- 预设为 delta，而目录不说明指标的时间性 → 适配器从条目中取时间性（`metrics_temporality`，否则为 `delta`）。delta Sum 按步长用 `timeAggregation=sum` 读取（v0.154.0，2026-12-14：一个进程导出 2、2、1、3，用 `latest` 读到 3，用 `sum` 读到 8）。设置 `metrics_temporality: cumulative` 时，适配器读取按 `service.instance.id` 分组的 `timeAggregation=latest`，在步长网格上打开窗口，并自行计算增量（见 H）。
- 列表面板只返回所请求的列，数值属性除非以 `float64` 请求，否则返回为空。
- 自动补全目录只有一个有界的页面 → 每个指标命名空间搜索一次。
- 端口已重映射（4318 → 4328，4317 → 4327，8080 → 3301），以便与 LGTM 和 Jaeger 共存。
- 2.0（2026-12-14，批次 B261214-034923）：42 项中 41 项通过；指标总量只读到 8 次模型调用中的 5 次：原因是上面的 delta 读取，已于当天修复。

### Jaeger（`jaeger`，v1 和 v2） {#jaeger-jaeger-v1-and-v2}
- 不理解 LLM → token 和消息都是普通 tag。
- v3 静默忽略 `attributes[k]=v` → tag map 以 JSON 编码放入 `query.attributes`。
- `tags=` 和 `operation=` 匹配一个 trace 中的任意 span → 在仅根 span 模式下，适配器会重新检查根 span。
- 每次搜索都指定一个服务 → 使用该项的 `service_name`，否则用插件导出时使用的 `service.name`（`resource_attributes.service.name`、`OTEL_SERVICE_NAME`、顶层 `service_name`），否则用 `hermes-agent`（使用 `service_name_from_profile` 时为配置档名称）。
- 查询端口是 UI 端口，不是 OTLP 端口 → endpoint 为 `:4318` 时设置 `query_port`（或 `ui_url`）。主机端口 4318 与 LGTM 冲突。
- 2.0（2026-12-14）：适配器丢失了 span kind（v1 的 `span.kind` tag，v3 的 `kind`），其仅根 span 的模型过滤器漏掉了 2.0 的会话根 span → 两者当天都已修复；之后 v1 1.76.0 和 v2 2.23.0 通过 31 项，跳过 8 项。

### Agenta（`agenta`） {#agenta-agenta}
- 注册是开放的，会话是基于 header 的 SuperTokens → `mint-api-key.sh` 注册（或登录），从响应头读取 `st-access-token`，并用 `POST /api/keys` 生成密钥。
- Agenta 服务端为每个 span 定类型，并沿树向下汇总 `ag.metrics.tokens`，不重复计数 → 没有 `root_usage` 预设。
- `POST /api/spans/query` 接受嵌套的 `or` 组，但会静默丢弃它 → 除最小耗时外，所有搜索字段都在服务端处理；自由文本作为两个扁平查询（先输入，再输出）运行，在客户端合并；`service` 为 `none`（密钥即项目）。接收需要几秒钟。
- 前端是 `agenta-web-mobile`，命令为 `node ./mobile/server.js`，与上游的 v0.133 compose 一致。
- 2.0（2026-12-14，v0.133.3）：树 4/4；第一次检查发现卡片没有模型，模型过滤器和自由文本搜索漏掉了 2.0 轮次（PASS 19 / FAIL 9）。根 span 修复（会话根 span 现在带有轮次的模型、提供方、提示词和回答）应能覆盖这些问题；尚未在该后端上实时复查。

### Gigapipe（`gigapipe`，原 qryn） {#gigapipe-gigapipe-formerly-qryn}
- 所有功能共用一个端口 → `lgtm` 适配器子类把每个相关 URL 默认设为该项的 origin。
- 带 TraceQL `q` 的 `/api/search` 每个 trace 返回一行，但 `select()` 不返回属性（不带 `q` 时每个 span 一行）→ 卡片由 `/api/traces/{id}` 构建：取根 span，或在放宽的搜索中取第一个匹配的 span。
- `/api/traces/{id}` 返回 `resourceSpans` → `instrumentationLibrarySpans`，每个属性都是 `stringValue`，没有 `kind`，资源被缩减为 `collector=gigapipe`，服务放在 `serviceName` 上 → 重塑为 `batches` / `scopeSpans`，转换值类型，每个服务一个批次。由于没有 `kind` 字段，每个 span 读回都是 INTERNAL（2026-12-14，v5.7.0）：是 Gigapipe 丢弃了它。
- range-vector 即时查询返回空 → 计数器通过步长 15 的 `query_range` 读取，带五分钟回看和 `counter_increases`；gauge 不变。
- Loki stream 把每个属性都作为标签（`hermes_session_id`、`trace_id`、`span_id`），有一个 `level` 标签，没有 scope 名称 → LogQL 阶段基于这些标签，严重级别下限用 `level=~`。以纳秒游标作为 `end` 会丢掉该秒剩余的记录 → 边界向上取整到下一秒，再由 `strictly_older()` 截断。
- trace id 在 tag 搜索中为大写，在 TraceQL 中为小写 → 转为小写并补齐。
- 2.0（2026-12-14，v5.7.0）：树 4/4，指标总量与本地存储一致；在 harness 修改和根 span 修复之前为 PASS 28 / FAIL 9。根 span 修复后尚未实时复查。

### Aspire Dashboard（`aspire`） {#aspire-dashboard-aspire}
- 一个 resource 是一个 Hermes 进程；一旦有两个，`resource=hermes-agent` 就会失败 → 适配器列出 `/api/telemetry/resources`，并为该服务的每个实例重复 `resource=<displayName>`。
- 读取 API 没有时间窗口，过滤器很少（H）→ 适配器获取一个有界页面（`search_fetch` 500 个 trace，`logs_fetch` 5000 条记录），并自行应用窗口、所有结构化过滤器、仅根 span 和游标。`status = ok` 和自由文本在客户端处理。
- 严重级别以 `Information` / `Warning` / `Critical` 到达 → 级别取自 `severityNumber`；读取时丢弃 `aspire.log_id` 属性。
- `/traces/detail/{traceId}` 是真实的 UI 路由 → 用作“在其中打开”链接。
- 2.0（2026-12-14，13.6.5）：树 4/4，每个轮次的日志行与本地存储一致；PASS 40 / SKIP 2。

### VictoriaTraces / VictoriaLogs / VictoriaMetrics（`victoria`） {#victoriatraces--victorialogs--victoriametrics-victoria}
- 三个主机上的三个存储 → 三个 endpoint（A）；其他所有 type 都由 traces URL 派生 `/v1/metrics` / `/v1/logs`。
- VictoriaLogs 以每个资源属性作为 stream 键，而 `service.instance.id` 随每个 Hermes 进程变化 → 该 type 在日志上发送 `VL-Stream-Fields: service.name`（`headers` 可覆盖）。
- 没有 `-opentelemetry.usePrometheusNaming` 时，VictoriaMetrics 保留带点的名称，Prometheus 读取器看不到计数器 → 内置栈设置了该标志。
- 适配器就是 `/select/jaeger` 上的 Jaeger 适配器，固定为 v1；它转换字符串 tag，并从 `error` 读取状态。
- VictoriaLogs 没有 Loki API → 使用 LogsQL 读取器（`_time:[…)`、字段过滤器、`_msg:~`、`sort by (_time desc)`、`stats by (scope.name) count()`）；字段名保留点。
- 30 s 的 `-search.latencyOffset` 会延迟最新的样本。
- 2.0（2026-12-14）：树 4/4；指标总量（8 次调用、4 次工具、输入 33477）和日志与本地存储一致；PASS 37 / SKIP 5。

### ClickStack（`clickstack`） {#clickstack-clickstack}
- 缺少密钥会跳过该项，因为每个批次都会是 401。密钥回退：`OTEL_CLICKSTACK_API_KEY`、`HYPERDX_API_KEY`。
- 团队存在之后 OTLP 接收器才存在 → `mint-api-key.sh` 注册第一个账号（`POST /api/register/password`），从 MongoDB 读取 `db.teams.findOne().apiKey`，并等待 4318 响应。
- 直方图是一张带 `Count` 和 `Sum` 的表 → 适配器列出 `<name>.sum` / `<name>.count`，并以五分钟回看读取原始累积样本。
- 字符串 map 值在读取时转换回来（`dashboard/backends/shapes.py` 中的 `coerce_tag`，与 Zipkin、Victoria 和 Gigapipe 共用）。
- ClickHouse 的 `default` 用户只在容器内响应 → 在该项上设置 `user: api`、`password: api`。
- Collector 把 `SeverityText` 转为小写 → 读取时转为大写。`otelcol_*` 自身指标落入 `otel_metrics_gauge` → `metrics_match` 只保留插件的命名空间。
- 端口重映射为 3050 / 4407 / 4408 / 8124（上游的 8080 / 4317 / 4318 / 8123 与其他栈冲突）。
- 2.0（2026-12-14，2.48.0）：根 span 修复之后，批次 B261214-030734：42 通过，0 失败。

### GreptimeDB（`greptime`） {#greptimedb-greptime}
- 每个信号都带由 `db` / `db_env` 生成的 `X-Greptime-DB-Name`。
- 适配器用 SQL 把指标作为原始样本读取，并自行完成计数器计算，因为 PromQL 路由对 range-vector 即时查询返回空正文。
- `/v1/jaeger` 下的 Jaeger 兼容 API 使用带类型 tag 的 v1 语法 → 在 `query_path` 上使用 Jaeger 适配器，固定为 v1。
- 日志属性键需要方括号路径 `json_get_string(log_attributes, '["hermes.session_id"]')`；裸的带点路径什么都找不到。
- 默认没有保留期限（在 `headers` 下设置 `x-greptime-hints: ttl=7d`）。没有文档记载的深层链接 → 除非设置 `ui_url`，否则没有“在其中打开”链接。
- 2.0（2026-12-14，v1.3.2）：树 4/4；指标总量（输入 33459，输出 719）和日志与本地存储一致；PASS 37 / SKIP 5。

### Zipkin（`zipkin`） {#zipkin-zipkin}
- `zipkin-otel` 镜像需要 128 位 trace id，而 OTLP 总是发送 128 位。
- 状态是 `otel.status_code` tag 加一个携带消息的 `error` tag；事件是注解，其值为事件名或 `"name":{...}` → 映射回 OTLP 状态和事件。
- `annotationQuery` 不支持引号，因此包含 ` and ` 的值无法搜索。模型、会话、工具、错误状态和原始查询在服务端处理；kind 前缀和仅根 span 在客户端处理。
- 没有 `service.name` 的 span 没有 `localEndpoint`，搜索不可见 → 插件总是设置它。
- 内存存储（`STORAGE_TYPE=mem`），重启即丢失。UI 回看 15 min；`/api/v2/traces` 默认 24 h（`QUERY_LOOKBACK`）。
- 2.0（2026-12-14，0.3.0）：树 4/4，span kind 得以保留；PASS 31 / SKIP 8。

### Grafana Tempo（`tempo`） {#grafana-tempo-tempo}
- 搜索按块顺序返回前 `limit` 个匹配，而不是最新的（3.0.3：在四个 trace 上用 `limit=3`，大约一半的时候会跳过较新的那个）→ 适配器多取 `search_fetch`（默认 500）并排序。
- 与 `q` 同时使用时 `minDuration` 被忽略 → `duration >= Nms` 放入 TraceQL，使用原始查询时在客户端处理。
- span set 没有 `name` 字段，且最多包含三个 span → 通过 `nestedSetParent < 0` 加 `spss=1` 找根 span；自由文本作为第二个 span set，在 trace 级以 AND 组合。
- 旧版本以 4xx 拒绝 `| select(...)` → 去掉它重试一次。
- 没有自己的 UI → 指向 Grafana 的 `ui_url` 提供 Explore 链接（`grafana_datasource_uid`，默认 `tempo`）。
- 2.0（2026-12-14，Tempo 3.1.2）：树 4/4；根 span 修复之前为 PASS 23 / FAIL 5（卡片没有模型、模型过滤器）。修复后尚未实时复查。

### Grafana LGTM（`lgtm`） {#grafana-lgtm-lgtm}
- 功能上就是通用的 `otlp` type → 单独设一个 type，使配置能说明它是什么，横幅显示 `LGTM`。
- 两个 Resource 字节完全相同的进程会交错成一个 Prometheus 序列（锯齿形）→ 每个 Resource 都带 `service.instance.id`、`service.version` 和 `process.pid`。
- 名称被改写（`hermes.token.usage` → `hermes_token_usage_total`，追加单位，丢弃 `{token}` 单位）→ `otlp_metric_name` 在显示时还原。
- Loki 根据 `otlp_config` 把属性存为标签或结构化元数据，并转为下划线 → 每个过滤器都是一个管道阶段；时间窗口限制在 30 天内（`max_query_length`）。
- 一个 `tempo` 项和一个 `lgtm` 项写入同一个 Tempo 时，压缩之前会返回重复的 span id → 在详情中去重。
- 内置 collector 的 `spanmetrics` connector 使用插件的属性名（`llm.provider`、`llm.model_name`、`openinference.span.kind`、`hermes.session.kind`、`hermes.tool.outcome`）→ 无需 Python 发出即可得到 RED 指标。
- 保留端口 3000 和 4318，因此无法与 Langfuse、Latitude 或 Jaeger 同时运行。
- 2.0（2026-12-14，0.43.0）：根 span 修复之后，批次 B261214-030734：42 通过，0 失败。

### Uptrace（`uptrace`） {#uptrace-uptrace}
- 解析器从不解析 DSN。导出器需要在 `dsn` 旁边设置 `endpoint`。
- 方言探测时的认证错误不会缓存任何东西，因此修正 token 后无需重启即可生效。
- Uptrace 把自己的 span（服务 `serve`）和日志写入同一个项目 → trace 和日志查询固定为智能体的服务名；`service_name: off` 取消固定。
- 在 2.2.0 上，计数器的 `$m` 和直方图的 `sum($m)` 是每个 30 秒区间内新增的量，两种时间性都是如此 → 适配器把各区间的值相加。
- 累计导出会丢掉第一个点：Uptrace 用与前一个点的差值把累计点转为 delta。2026-12-14 的探测（一个进程，四次 flush 分别增加 2、2、1、3；2.2.0）：delta 导出读到 8，累计导出读到 6。请保留 `delta` 预设。
- 对于按 span 的日志，`_span_id` 是 "unsupported attr" → 改用 `_parent_id`；结束边界向下取整到秒。
- 精简为 4 个容器。主机端口 5432、8123、9000 与其他 Postgres / ClickHouse 栈冲突。
- 2.2.0（2026-12-14）：列表行带的是 `startTime`（2.1 中为 `time`），`where _trace_id in (...)` 会被结构化错误拒绝 → 适配器读取 `startTime`，并把过滤器改为 `_trace_id = ... or ...` 重试。加上根 span 修复后，批次 B261214-031650：41 通过，1 失败。失败项：每次重新评分时，指标总量只读到 9 次模型调用中的 6 次，以及大约三分之二的 token。原因：适配器把每个区间的值当作累计值折算；已于 2026-12-14 修复（现在改为相加）。

### OpenObserve（`openobserve`） {#openobserve-openobserve}
- 属性名以下划线不可逆地展平；`replace("_", ".")` 会造出 `llm.model.name` 这样的名称 → 使用 `_attrs.KNOWN_ATTRIBUTES`，并针对 `span-attributes.md` 做漂移测试。
- 查询 stream 从未见过的列会返回 400 → 适配器返回空；自由文本只在模式中已有的列上做 OR。
- stream 列表没有时间范围 → `count_scope: stream`。
- trace 详情需要一个时间窗口 → `trace_window_days`（默认 90）。
- 一个容器，没有端口冲突：稳妥的默认选择。
- v1.2.0 会迁移数据卷；之后 v1.1.2 拒绝启动（`Migration file ... is missing`）。不要跨这个版本回退固定。
- 2.0（2026-12-14，v1.2.0）：根 span 修复之后，批次 B261214-030734：42 通过，0 失败。

### Parseable（Cloud / Enterprise 用 `parseable`，OSS 用 `otlp` + collector） {#parseable-parseable-for-cloud--enterprise-otlp--collector-for-oss}
- 永远不要对 OSS 使用 `type: parseable`；对内置 collector 使用 `type: otlp`。
- `type: parseable` 携带三组请求头，每个导出器一组，使每个信号落入各自的 dataset。请使用 ingestor URL，而不是查询 URL。
- 给 `hermes-traces` 打上 `agent-observability` 标签，即可获得 Agents 视图。

### Honeycomb（`honeycomb`） {#honeycomb-honeycomb}
- `dataset` 在三个导出器上都会发送：Classic 密钥需要它，Environments 密钥忽略它。新式密钥请保持未设置。
- `${VAR}` 在请求头值中会展开，因此 `x-honeycomb-team: ${HONEYCOMB_API_KEY}` 可用；按后端的请求头优先于全局块。

### W&B Weave（`weave`） {#wb-weave-weave}
- 仅有 `WANDB_API_KEY` + entity + project 不会开启导出 → 开启方式是 `OTEL_WEAVE_API_KEY` / `_ENDPOINT` / `_BASE_URL`。
- `wandb.entity` / `wandb.project` 从该项（或 `resource_attributes`）复制；环境变量模式下两者都需要。
- Weave 期望根 span 上有 `wandb.thread_id` 和 `wandb.is_turn=true` → 由插件设置。

### Elastic（`elastic`） {#elastic-elastic}
- 仅有密钥永远不会开启导出，因为没有默认主机。
- 多个项之间 `dataset` / `namespace` 冲突会在初始化时失败。
- red 集群上静默丢弃（D）→ compose 禁用磁盘水位线；`otel.yaml` 添加 90 s 超时、重试和队列；首次导出前等待 `yellow`/`green`。
- `hermes.tool.duration` 经 EDOT 时是 `histogram`，在 Elastic Cloud 托管 OTLP 上却是 `exponential_histogram`，所以没有哪个 Lens 中位数能同时适用两者 → Kibana 面板改用对工具 span 的 `duration` 执行的 ES|QL。
- Kibana 是 UI（`dashboards.ndjson` 提供一个五面板的仪表盘）。Elastic Cloud 托管 OTLP 由一位贡献者验证，而不是维护者；`.ingest.` 和经典 `.apm.` 两种主机都接受数据。

### OpenLIT（`openlit`） {#openlit-openlit}
- 2.2.0 运行自己的 OTLP 接收器，在 4318 上接收了全部三种信号（2026-12-14）；内置的 `otel-collector-config.yaml` 挂载仍保留。
- 第一个 span 到达之前会出现无害的 "Unknown table otel_traces" 错误。

### MLflow（`mlflow`） {#mlflow-mlflow}
- experiment id 来自 `experiment_id` / `OTEL_MLFLOW_EXPERIMENT_ID` / `MLFLOW_EXPERIMENT_ID`，默认 `"0"`。
- compose 使用 SQLite tracking 存储，因为文件存储拒绝 OTLP。
- 根据 span 属性计算 trace 的 token 总量和费用，并读取根 span → 保留汇总。2.0（2026-12-14）：trace 的 `tokenUsage` 等于各 chat span 之和。

### Comet Opik（`opik`） {#comet-opik-opik}
- `_opik_traces_url` 可补全 UI 基础地址、SDK 的 `…/api` 覆盖值、前缀或完整 URL。每个请求头都是可选的，解析不到时省略。
- Opik 对每个 span 的 `gen_ai.usage.*` 求和 → `root_usage: false` 预设。在 1.x 上测得：设置预设之前，一个实际 14 280 token 的轮次显示为 28 560 token，费用也翻倍。2.0（2026-12-14）：每个 trace 的用量等于其 chat span 之和；span 类型为 `general`（会话、轮次）、`llm`（逻辑调用、chat）和 `tool`。
- 仅 HTTP；gRPC 会报错。
- 首次启动需要一到三分钟，期间 ClickHouse 和 MySQL 执行迁移。

### Laminar（`laminar`） {#laminar-laminar}
- 缺少密钥会以一条消息跳过该项，而不是产生一连串 401；`mint-api-key.sh` 用脚本生成密钥。
- 指标默认关闭（D）；日志记录会被存储。
- 应用镜像未固定版本：上游只发布 commit 标签。

### LangWatch（`langwatch`） {#langwatch-langwatch}
- 服务密钥还需要 `X-Project-Id` → `project` / `LANGWATCH_PROJECT_ID`。
- LangWatch 对每个 span 的 `gen_ai.usage.*` 求和（在 1.x 上测得：一个各调用合计 24 299 的轮次显示为 48 598）→ `root_usage: false` 预设；设置预设后未重新运行。
- 常见的错误路径（`/v1/traces`、`/api/v1/traces`）会在服务端被改写。
- 密钥只有在完成引导向导之后才存在。
- 3.35.0（2026-12-14）：`mint-api-key.py` 不再能跑完（邮箱字段之前有启动画面，确认密码字段出现较晚，单选按钮是普通 input），而且完成引导后 `Project.apiKey` 存的是一个 `lw-rev…` 值，新的 `ApiKey` 表却一直为空 → 使用 UI（未在 3.35.0 上检查）。2.0 上没有读回任何数据。

### Latitude（`latitude`） {#latitude-latitude}
- 密钥和项目 slug 都是必需的；缺少任何一个都会跳过该项。
- 接收返回 202。从未检查过按 span 的列值。
- Latitude 自带自己的 Hermes 插件 → 两者同时运行会让每个轮次产生两份 trace。
- 13 个容器，镜像约 18 GB；密钥静态加密存储，无法从 Postgres 读取。

### telemetry.dev（通用 `otlp`） {#telemetrydev-generic-otlp}
- 每个项目和环境一个密钥 → 在 `headers` 中使用 `${VAR}`。
- 会话来自根 span 上的 `gen_ai.conversation.id` → 由插件设置。

### Langtrace（通用 `otlp`，仅供评估） {#langtrace-generic-otlp-evaluation-only}
- 自定义路径 → 使用 `type: otlp`，配合完整 URL 和 `headers`；不派生任何 URL，因此设置 `metrics: false`、`logs: false`。
- 丢弃布尔和双精度属性，只读取第一个 `resourceSpans` → 标为“部分”；没有自己的 type。AGPL-3.0，最后一次发布 2025-04。
- compose 健康检查使用 `127.0.0.1`，因为上游的 `localhost` 解析到 `::1`。

### OpenTelemetry Collector（`collector/`，通用 `otlp`） {#opentelemetry-collector-collector-generic-otlp}
- Azure Monitor、AWS 和 Google Cloud 需要签名或交换得到的认证，静态请求头导出器无法生成 → 在前面放一个 contrib Collector，`type: otlp` 指向 `:4448`；`COLLECTOR_TARGET` 选择作为第二个 `--config` 合并的导出器文件（debug、otlphttp、azuremonitor、aws、googlecloud）。五个都能通过校验；debug 和 otlphttp 经真实轮次验证；云端目标仅有文档。
- 插件的 `debug.log` 只记录 Collector 的 200 → 导出器错误、重试和丢弃都在 `docker logs hermes-otel-collector` 中。
- `${env:X}` 在值中有效，在请求头名称中无效 → 带自定义请求头的目标需要复制一份文件。
- 2.0（2026-12-14，contrib 0.167.0，`debug`）：输出中有 28 个 span、17 个指标名和 147 条日志记录。0.167.0 启动时对 `batch` processor 记录 `Deprecated component`；它仍会运行。

### otel-desktop-viewer 和 otel-tui（通用 `otlp`） {#otel-desktop-viewer-and-otel-tui-generic-otlp}
- 标准的无认证 OTLP/HTTP 接收器 → 使用 `type: otlp` 和完整的 `/v1/traces` URL。otel-tui 只有连接到终端时才能工作，因此它是一条 `docker run` 命令，而不是 compose 文件。
- viewer 的 v0.9 移除了 v0.5 的 JSON-RPC 搜索方法（`searchTraces` / `searchSpans`）→ 用 `query` 方法读取：只读的 DuckDB SQL；`trace_id` 是 UUID，span id 是整数，`printf('%016x', span_id)` 得到十六进制 id，属性通过 `variant_extract` 读取。
- otel-tui 的 Metrics 标签页对每个指标**每个导出批次**列出一行（一个轮次后 13 个指标名各出现三次）。仅内存存储，上限固定；轮次之外的日志记录以 `N/A` 作为 trace id；含错误 span 的 trace 标记为 `[!]`。
- 2.0（2026-12-14）：viewer v0.9.1 存储了四个轮次的 28 个 span、148 条日志记录和 17 个指标名（241 个数据点），通过 `query` 读回。otel-tui 0.7.5 最近一次检查是在 2026-10-11（1.x）。

### Sigiro 和 Maple Local（通用 `otlp`） {#sigiro-and-maple-local-generic-otlp}
- 标准路径，无认证，全部三种信号，SQL 查询端点（`POST :9999/v1/query`；`POST :4388/local/query`）→ 通用 `otlp`；无读取适配器。
- Maple v0.6 警告：除非设置 `MAPLE_LOCAL_INGEST_KEY` / `MAPLE_LOCAL_ACCESS_TOKEN`，否则接收、仪表盘和查询对任何能访问该端口的人开放。
- 2.0（2026-12-14，Sigiro 0.1.0，Maple v0.6.4）：两者都存储了四个轮次的 28 个 span，树、kind、状态和 chat span 的 token 都正确，另有日志和指标，均通过 SQL 读回。

## 第 3 部分：插件做了哪些规范化 {#part-3-what-the-plugin-normalizes}

1. **一个 URL 字段。** 给出基础 URL；type 知道厂商前缀（`/api/public/otel`、`/api/v1/private/otel`、`/api/otel`、`/api/<org>`、`/otel`），并派生指标和日志 URL。
2. **一个密钥字段。** `api_key` / `api_key_env` 会变成 Basic、Bearer、`ApiKey`、裸密钥、DSN、`x-honeycomb-team`、`wandb-api-key`、`signoz-ingestion-key` 或 `X-API-Key`，取决于后端读取哪一种。全局 `headers:` 无法覆盖它。
3. **无需查厂商文档的路由。** `project`、`workspace`、`experiment_id`、`dataset`、`namespace`、`stream_name`、`entity` 落入正确的请求头或资源属性。必需字段在启动时检查；缺少时以一条消息跳过该项。
4. **只发送后端存储的信号。** 仅 trace 的 type 不创建指标或日志导出器；Laminar 关闭指标。每个默认值都可按项覆盖。
5. **后端需要的时间性。** SigNoz、Uptrace 和 Elastic 用 delta；其他用累积；可按项或全局覆盖。
6. **在每个 UI 中都正确的 token 总量。** 每个 span 上同时有两种属性约定；对那两个对每个 span 求和的后端不发送根 span 汇总。
7. **隔离。** 每个后端一个 `BatchSpanProcessor`、一个指标读取器和一个日志处理器，各有自己的队列。缓慢或宕机的后端永远不会阻塞智能体或其他后端。
8. **不会出错的请求头。** `${VAR}` 在请求头值中展开；按后端的请求头优先于全局块；仅有厂商凭据永远不会开启导出；`headers_helper` 命令可以生成短期凭据，并在 401/403 时重新运行。
9. **统一的读回方式。** 十四个读取适配器（GraphQL；TraceQL、PromQL 和 LogQL；LogsQL；ClickHouse、GreptimeDB 和 OpenObserve 上的 SQL；SigNoz 的查询构建器；Jaeger v1 和 v3 API；Zipkin v2；MQL 以及 Langfuse、Agenta、Aspire 和 Uptrace 的 REST API）统一在一个搜索栏、一种 trace 详情形态和一个指标面板之后，一次性计数器问题按后端分别解决。

## 未解决（截至 2026-12-14） {#open-as-of-2026-12-14}

- 未在 2.0 上运行：Elastic、Laminar、Langtrace、Latitude、Langfuse v4、otel-tui 以及 SaaS type。LangWatch 3.35.0 已启动，但没有读回任何数据（密钥脚本已损坏）。
- 根 span 修复尚未在 Tempo、Agenta 和 Gigapipe 上实时复查。
- Langfuse 和 Gigapipe 把每个 span 都返回为 INTERNAL（后端丢弃了 kind）。
- `root_usage: false` 只在 Opik 上实时检查过；LangWatch 未重新运行。
- Elastic Cloud 托管 OTLP：仅由贡献者验证。Latitude 按 span 的列从未检查。Uptrace 2.0 方言自 2.0.2 起未重新运行。
- Logfire、Datadog 和 New Relic 需要账号；Collector 的 Azure Monitor 目标未经验证；AgentOps 需要设计 token 交换方案。

## 保持本页准确 {#keeping-this-page-honest}

后端变化时，让一个轮次重新经过它（`docker-compose/README.md`，"The loop" 一节），阅读调试日志，用该目录的 Verify 命令查询存储，并在这里更新对应行的日期和版本。先编辑本站点页面，再用 `python tests/unit/test_quirks_copy.py` 重新生成仓库副本；两者不一致时 `tests/unit/test_quirks_copy.py` 会失败。如果这里的陈述与 `backend_specs.py`、`backends.py` 或某个适配器不一致，以代码为准：在同一次变更中修正本页。
