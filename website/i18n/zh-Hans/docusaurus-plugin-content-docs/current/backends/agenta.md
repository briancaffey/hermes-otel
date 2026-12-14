---
sidebar_position: 13
title: "Agenta"
description: "将 Hermes 的 trace 发送到 Agenta：一个开源 LLMOps 平台，原生支持 OTLP 写入，并提供插件可读取的 span 查询 API。"
---

# Agenta

[Agenta](https://github.com/Agenta-AI/agenta)（`ee/` 以外部分为 MIT）是一个开源 LLMOps 平台，原生支持 OTLP trace 写入。它可以在本地运行（docker compose，十一个容器），也可以使用 Agenta Cloud（美国 / 欧盟，有免费套餐）。它能读取 OpenInference、OpenLLMetry 和 OTel GenAI 约定，因此 span 到达时 span 类型、token 汇总和会话都已填好。

| `type:` | `agenta` |
|---|---|
| 接受的信号 | trace |
| 可读回（`mode: read_only`） | trace |
| Compose 栈 | `docker-compose/agenta/`：Agenta v0.133.3 |
| 最近一次在 2.0 上检查 | 2026-12-14 |

:::tip 实测验证
2026-12-14，hermes-otel 2.0（未发布分支），使用自带的 compose 栈。在两个模型上运行四个轮次，其中一个轮次有三次工具调用。**Agenta v0.133.3（api 和 web-mobile）。** 读回结果：trace（链路追踪）：2.0 的树（`invoke_agent hermes.session` → `hermes.turn` → `hermes.logical_llm_call` → `chat <model>`，`execute_tool` 位于轮次之下），状态和 chat span 的 token 与插件的本地记录一致；span kind 得以保留。仪表盘适配器：span 树匹配，但 trace 卡片不显示模型，模型过滤找不到 2.0 的轮次，按提示词进行自由文本搜索也找不到任何结果（未解决）。根 span 修复之后（会话根 span 现在带有其轮次的模型、提供方和提示词），模型和自由文本方面的缺口应已消除；尚未在此后端上再次实测验证。
:::

## 快速开始 {#quick-start}

```bash
docker compose -f docker-compose/agenta/docker-compose.yaml up -d      # 约 1-2 分钟
export OTEL_AGENTA_API_KEY="$(docker-compose/agenta/mint-api-key.sh)"
```

该脚本会创建一个本地账号（全新的栈开放注册），通过 SuperTokens 登录，并用 `POST /api/keys` 生成一个项目 API key。然后声明后端：

```yaml
backends:
  - type: agenta
    endpoint: http://localhost:3060          # 该类型会追加 /api/otlp/v1/traces
    api_key_env: OTEL_AGENTA_API_KEY
```

启动横幅显示 `✓ Agenta at http://localhost:3060/api/otlp/v1/traces (traces only)`。打开 http://localhost:3060 （默认登录 `hermes@example.com` / `HermesOtel-local-1`）。轮次位于默认项目的 Observability 下。

对于 Agenta Cloud，省略 `endpoint`，并设置 `region: us`（默认）或 `eu`。key 来自项目的设置页面。

## `type: agenta` 做了什么 {#what-type-agenta-does}

[通用 OTLP](/backends/otlp) 类型也可以，需要手写 `Authorization` 请求头并设置 `metrics: false`、`logs: false`。`type: agenta` 则会：

1. 将 `endpoint` 补全为 `<origin>/api/otlp/v1/traces`（origin、`/api`、`/api/otlp` 或完整 URL 均可），或根据 `region` 使用云端主机。
2. 从 `api_key` / `api_key_env` 读取 key（其次是 `OTEL_AGENTA_API_KEY`，再次是 SDK 的 `AGENTA_API_KEY`），并发送 `Authorization: ApiKey <key>`。没有 key 时，该条目在启动时被跳过。
3. 保持指标和日志关闭：Agenta 只挂载了 trace 路由。
4. 为该条目开启读取适配器。

## 配置参考 {#configuration-reference}

| 字段 | 含义 |
|---|---|
| `endpoint` | 自托管栈时 Agenta 的 origin，例如 `http://localhost:3060`。也可用 `OTEL_AGENTA_ENDPOINT` 或 SDK 的 `AGENTA_HOST`。未设置表示使用 Agenta Cloud。 |
| `region` | `us`（默认）或 `eu`，在 `endpoint` 未设置时用于选择云端主机。 |
| `api_key` / `api_key_env` | **必填。** 项目 API key → `Authorization: ApiKey <key>`（回退到 `OTEL_AGENTA_API_KEY`、`AGENTA_API_KEY`）。建议使用 `api_key_env`。 |
| `metrics` / `logs` / `traces` | 按信号的开关；指标和日志默认**关闭**（没有对应路由）。 |
| `headers` | 额外请求头，合并覆盖在生成的请求头之上。 |
| `ui_url` | 读取端：项目的 observability 页面 `http://<host>/w/<workspace>/p/<project>/observability`，用于“open in”链接。 |
| `service_name` | 读取端：卡片上和详情资源中显示的服务名，因为 Agenta 不存储资源属性。未设置表示使用插件自身的 `service.name`。 |

无指标时间性预设（没有指标）。根 span 保留其 token 汇总：Agenta 在根 span 上的累积总数等于各提供方调用 span 之和，因此不会重复计数。

## 单一后端（环境变量） {#single-backend-env-vars}

```bash
export OTEL_AGENTA_API_KEY=...                       # 仅设置此项：Agenta Cloud（美国）
export OTEL_AGENTA_ENDPOINT=http://localhost:3060    # 自托管
export OTEL_PROJECT_NAME=hermes-otel-agenta
```

单独设置 `AGENTA_API_KEY` 永远不会开启导出。必须设置一个 `OTEL_AGENTA_*` 变量才算主动启用。

## 你会看到什么 {#what-youll-see}

Agenta 根据 GenAI 属性为每个 span 确定类型，并把轮次归入插件的会话下（`session.id` → `ag.session.id`）。它计算 `ag.metrics.tokens`（`cumulative` 沿树向上累积，`incremental` 为每个 span 自身）、`ag.metrics.duration`，对有定价的模型还计算 `ag.metrics.costs`。原始属性保留在各自的命名空间下（`gen_ai`、`llm`、`hermes`、`openinference`、`input`、`output`），与 Agenta 自己的属性并存。

## 读取适配器 {#read-adapter}

Hermes Desktop 和其他读取方使用同一个项目 key，通过 `POST /api/spans/query` 查询 Agenta。

- **搜索**：一个 `TracingQuery`，带 `windowing`（`oldest` / `newest`，`order: descending`）和 `filtering` 条件：
  - `parent_id is null` 用于仅根 span；
  - `span_name is` / `startswith` 用于名称和 kind 过滤，`span_name is execute_tool <name>` 用于工具过滤；
  - `attributes` 配合带点号的 `key` 和 `eq`（`hermes.session_id`、`llm.model_name` 或 `gen_ai.request.model`，以及原始输入框中的 `k=v` 对）；
  - `status_code is` / `is_not STATUS_CODE_ERROR`；
  - 自由文本作为 `contains`，作用于 `input.value`、`output.value`、`ag.data.outputs` 和 `ag.unsupported.data.inputs`。

  该 API 接受嵌套的 `or` 组，但会将其丢弃，因此每个“或”条件按键各执行一次查询，在客户端合并。该语法没有耗时字段，因此最小耗时在获取到的行上筛选。span 数量来自对当前页 trace id 的再一次查询。
- **详情**：Agenta 的嵌套属性对象被展平为带点号的键。它对输入和输出的 `ag.data.*`、`ag.meta.*` 和 `ag.unsupported.*` 副本会被丢弃（插件的 `input.value` 和 `gen_ai.*.messages` 已包含这些内容）；`ag.metrics.*` 和 `ag.type.*` 保留。资源为条目的 `service_name`。
- 当前版本的 Agenta 不再按原样存储 `llm.model_name`、`tool.name` 或根 span 的 `input.value` / `output.value`。它保留 `gen_ai.request.model`、`gen_ai.tool.name` 和 span 名称，并把文本移到 `ag.data.outputs` / `ag.unsupported.data.inputs`。搜索会同时查询旧键和新键；缺少这四个键之一的 span 会在该键下显示被移走的值。
- `service` 不是过滤条件（key 即代表项目）。除非 `ui_url` 指向 observability 页面，否则没有“open in”链接。

## 注意事项 {#caveats}

- OTLP 路由上**只支持 Protobuf**（插件的默认值）。超过 10 MB 的批次返回 413。
- **异步写入**：span 经过一个 Redis 流，在导出几秒后才出现。返回 200 表示已接受，而非已存储。
- **较重**：十一个容器，镜像约 4 GB，常驻内存约 2 GB（api 约 900 MB）。上游的栈还包括一个沙箱运行器（需要 `SYS_ADMIN` + `/dev/fuse`）、playground 服务、一个移动端 UI 和 Traefik。
- 写入时**资源属性会被丢弃**。
- 查询 API 拒绝 `not_exists`，也拒绝对 `parent_id` / `status_code` 使用 `eq`（"only supports comparison and list operators"）。
- 全新的栈开放注册。compose 文件头部列出了在对外暴露端口之前需要修改的本地密钥。

## 故障排查 {#troubleshooting}

- **`agenta requires api_key`**：没有解析到 key。运行 `mint-api-key.sh`，或从项目设置中复制一个。
- **每次导出都返回 401**：该 key 属于另一个栈或已被删除（`GET /api/keys` 列出现有 key 的前缀）。不带 key 的请求也返回 401；JSON 请求体返回 400。
- **轮次结束后立即查不到 span**：写入是异步的；等待几秒。
- **读取方提示 `Agenta needs api_key`**：适配器读取的是与导出器相同的 `api_key_env`；在条目上设置它。
