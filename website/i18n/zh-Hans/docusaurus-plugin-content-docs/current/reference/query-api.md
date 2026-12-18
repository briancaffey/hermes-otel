---
sidebar_position: 8
title: "查询 API 和后端适配器"
description: "Hermes Desktop、Web 仪表盘和查询 CLI 能从本地存储和每种后端类型读取什么，以及其背后的插件 API 路由。"
---

# 查询 API 和后端适配器 {#query-api-and-backend-adapters}

[Hermes Desktop](/desktop)、[Web 仪表盘](/dashboard)（Hermes 已弃用）和[查询 CLI](/skill) 通过同一个插件 API 读取数据。网关把它挂载在 `/api/plugins/hermes_otel/`。本页列出它读取的数据源、每个后端读取适配器提供什么，以及各路由。

## 本地存储作为数据源 {#the-local-store-as-a-source}

[本地存储](/configuration/local-store)是默认数据源。

- 指标名称是 OTLP 仪器名称（`hermes.token.usage`）。Prometheus 风格的后端把同一指标显示为 `hermes_token_usage`。
- 行有带索引的列，因此过滤、分组和分桶在 SQLite 中完成。
- 较旧的存储文件在首次打开时被升级或重建。无法打开的文件由 `GET /local/status` 报告为 `live: false` 并附带错误，而不是显示为空存储。
- 根 span 尚未结束的 trace（链路追踪）（正在进行的轮次）以 `partial: true` 列出。其总计是到目前为止的 `chat` span。
- 只有当一个轮次的所有 span 都没有失败时，它才是 `status=ok`。
- 模型过滤匹配 span 的模型属性，而不是提示词中的模型名称。名称和文本过滤中的 `%` 和 `_` 按字面处理。

## 选择数据源 {#choosing-the-source}

每个视图都有一个**数据源**选择器：`Local store` 加上每个能为该视图提供数据的已配置后端。

- 只列出**可读**的目的地。[模式](/configuration/read-write-modes)为 `write_only`，或对该视图的信号为 `off` 的目的地，不是数据源。
- 不是 `read_write` 的数据源会显示徽标（`read only`、`mixed`）。
- 没有适配器的后端类型，或无法提供该视图信号的后端类型，不会列出。
- Desktop 会记住选择。Web 仪表盘按浏览器记住选择；粘贴的链接中的 `source` 优先。
- API 在 `/status`、`/traces/search`、`/traces/{id}`、`/metrics/*` 和 `/logs/*` 上以 `backend=<name or type>` 接受同样的选择。
- 没有选择时，`hermes_otel.yaml` 中的 `query_backend: <name or type>` 决定默认值。否则使用第一个有可用适配器的已配置后端。
- 配置修改在下一个请求时生效。
- 服务多个配置档（profile）的 Web 仪表盘（`?profile=<name>`）读取每个配置档自己的配置和本地存储。

**错误。** 每个后端路由在失败时都返回 `{"detail": "<message>", "kind": "<kind>"}`：

| `kind` | 状态码 | 原因 |
|---|---|---|
| `request` | 400 | 未知的后端名称、无效的指标名称 |
| `config` | 503 | 该类型没有适配器、缺少凭据或 URL、条目无法建立 |
| `auth` | 503 | 后端拒绝了密钥 |
| `not_found` | 404 | 仅在 `/traces/{id}` 上：没有该 trace |
| `backend` | 502 | 不可达、超时、5xx，或适配器无法解析的响应 |

每个请求只联系后端一次。不做任何重试。

## 视图可以查询哪些后端？ {#which-backends-can-the-views-query}

| 后端类型 | trace | 指标 | 日志 | 说明 |
|---|---|---|---|---|
| `phoenix` | 是 | 否 | 否 | 在 Phoenix 端口上使用 GraphQL。只读取 `project_name`；从不读取其他项目。最多读取 200 个项目 |
| `openobserve` | 是 | 是 | 是 | 对 traces、metrics 和 logs 流使用 SQL。需要 `user` 和 `password`。每个 trace 链接到 OpenObserve 的 trace 页面（`ui_url` 覆盖其 origin）。在流接收到第一个事件之前，事件过滤不返回任何结果 |
| `langfuse` | 是 | 否 | 否 | 公共 API，每页 100 条。Langfuse v4（`events_only`）通过 `/api/public/v2/observations` 读取；v4 没有输入、输出或每个 span 的用量。每个 span 读回时都是 `INTERNAL`。API 版本会被探测；`query_api: v3` 或 `v4` 可固定版本 |
| `signoz` | 是 | 是 | 是 | Query-builder API（`/api/v4/query_range`）。需要 `api_key`。适配器自己计算计数器增量，因为 SigNoz 的 `increase` 会对一次性轮次多计 |
| `uptrace` | 是 | 是 | 是 | Uptrace 2.x 的 `/internal/v1` API。需要**用户**令牌（`user_token_env`，或 `UPTRACE_USER_TOKEN`），而不是 DSN 中的项目令牌。指标通过 MQL。日志查询固定到服务名；`service_name: off` 去掉该固定 |
| `lgtm` | 是 | 是 | 是 | trace 用 Tempo，指标用 Prometheus（`prometheus_url`，默认 `:9090`），日志用 Loki（`loki_url`，默认 `:3100`，`off` 关闭）。每页获取 `search_fetch` 个 trace（默认 500）并保留最新的，因为 Tempo 按块顺序返回匹配结果。原生 TraceQL 查询会替代其他过滤条件。把 `ui_url` 设为 Grafana Explore URL 会添加一个"在其中打开"链接（`grafana_datasource_uid`，默认 `tempo`）。Loki 的时间窗口被限制在 30 天内 |
| `tempo` | 是 | 可选 | 可选 | 同 `lgtm`。添加 `prometheus_url` 和 `loki_url` 以获取指标和日志 |
| `jaeger` | 是 | 否 | 否 | Jaeger v1（`/api/traces`）和 v2（`/api/v3`）。API 会被探测；`query_api: v1` 或 `v3` 可固定。每次搜索都指定一个服务：条目的 `service_name`，否则是插件导出时使用的服务 |
| `zipkin` | 是 | 否 | 否 | 需要 `zipkin-otel` 镜像。在接收端口上使用 API v2。每次搜索都指定一个服务，与 Jaeger 相同。Zipkin 把每个标签都存为字符串；适配器会把值转换回来 |
| `greptime` | 是 | 是 | 是 | 一个 HTTP 端口。trace 通过 Jaeger 兼容 API（`/v1/jaeger`），指标和日志通过 SQL。每次搜索都指定一个服务。获取 `search_fetch` 个 trace 后截取一页。除非设置 `ui_url`，否则没有"在其中打开"链接 |
| `clickstack` | 是 | 是 | 是 | 通过 HTTP 读取 ClickHouse（`query_port`，默认 8123；`user` / `password`）。每个搜索字段都是服务端谓词。设置 `ui_url` 时提供到 HyperDX 的链接 |
| `victoria` | 是 | 可选 | 可选 | VictoriaTraces（Jaeger 兼容，`/select/jaeger`）、VictoriaMetrics（`prometheus_url`）和 VictoriaLogs（`logs_url`，LogsQL）。每次搜索都指定一个服务。除非设置 `ui_url`，否则没有"在其中打开"链接 |
| `aspire` | 是 | 否 | 是 | Aspire Dashboard 在其 UI 端口上的读取 API（`query_port`，默认 18888；启用密钥保护时需 `api_key`）。该 API 没有过滤条件，因此适配器在获取的行上应用过滤。没有指标路由 |
| `gigapipe` | 是 | 是 | 是 | 通过 `lgtm` 适配器，使用一个端口。每个 span 读回时都是 `INTERNAL`。logger 过滤为空，因为 Gigapipe 不保留 scope 标签。除非 `ui_url` 指向一个 Grafana，否则没有"在其中打开"链接 |
| `agenta` | 是 | 否 | 否 | `POST /api/spans/query`，使用导出器的项目 `ApiKey`。最小时长在获取的行上应用。接收需要几秒钟。不存储资源属性 |
| `honeycomb`、`weave`、`langsmith`、`parseable`、`elastic`、`openlit`、`mlflow`、`opik`、`laminar`、`langwatch`、`latitude`、`otlp` | 否 | 否 | 否 | 没有适配器。请使用本地存储或后端自己的 UI |

可能导致数据丢失的后端特定行为，见每个[后端页面](/backends/overview)和[后端特殊行为](/backends/quirks)。

### 搜索栏字段能到达哪些后端 {#which-search-bar-fields-reach-each-backend}

`/status` 公布每个适配器对每个字段的处理方式（`available[].filters`）：

- **server**：属于后端执行的查询的一部分。
- **client**：应用于后端返回的行，因此一页可能少于预期条数。
- **none**：被忽略。

每次搜索都会返回 `applied_filters` 和 `ignored_filters`，因此 UI 可以说明哪些字段没有起作用。

| 字段 | `phoenix` | `langfuse` | `jaeger` | `zipkin` | `greptime` | `clickstack` | `victoria` | `aspire` | `gigapipe` | `agenta` | `lgtm` / `tempo` | `signoz` | `uptrace` | `openobserve` |
|---|---|---|---| --- | --- | --- | --- | --- | --- | --- |---|---|---|---|
| 服务 | none（项目即服务） | none | server（默认为智能体的服务） | server（默认为智能体的服务） | server（默认为智能体的服务） | server | server（默认为智能体的服务） | server（`resource=`） | server | none（密钥即项目） | server | server | server | server |
| 类型（span 名称前缀） | client（子串预过滤，在行上检查前缀） | client | client（`operation=` 为精确匹配） | client（`spanName=` 为精确匹配） | client（`operation=` 为精确匹配） | server（`startsWith`） | client（`operation=` 为精确匹配） | client | server | server（`startswith`） | server | server | server（`like "x%"`） | server |
| 模型 / 会话 / 工具 | server | 仅会话 | server（标签） | server（`annotationQuery`） | server（标签） | server（`SpanAttributes[k] =`） | server（标签） | client | server | server（`attributes` `eq`） | server | server | server | server |
| 最小时长 | server | client（最多遍历五页） | server | server（µs） | server | server | server | client | server（TraceQL `duration >=`） | client（没有时长字段） | server（TraceQL 中的 `duration >=`；设置原生查询时在客户端对行过滤） | server | server | server |
| 状态 = error | server | none | server（`error=true`） | server（`otel.status_code=ERROR`） | server（`error=true`） | server | server（`error=true`） | client | server | server（`is`） | server | server | server | server |
| 状态 = ok | server | none | none（不支持否定标签搜索） | none（不支持否定标签搜索） | none（不支持否定标签搜索） | server | none（不支持否定标签搜索） | client | server | server（`is_not`） | server | server | server | server |
| 自由文本 | server（`in input.value`） | none | none | none | none | server（输入和输出值） | none | client（输入和输出值） | server（输入和输出） | server（`contains`，每个目标一个查询） | server（输入和输出） | server（`input.value contains`） | server（`input_value contains`） | server（流中所有文本列） |
| 原生查询 | server（`filterCondition`） | server（`k=v` 查询参数；`page` 和 `limit` 仍由路由决定） | server（`k=v` 标签） | server（以 ` and ` 连接的 `k=v` 对） | server（`k=v` 标签） | server（SQL 谓词，以 AND 组合） | server（`k=v` 标签） | none（没有查询语法） | server（TraceQL） | server（`k=v` 属性对） | server（TraceQL，替代各谓词；其他字段报告为已忽略，最小时长在客户端保留） | server（`k=v` 条目） | server（UQL，追加） | server（SQL，以 AND 组合） |
| 仅根 span | server | none（列表按 trace 组织） | client（根 span 本身必须匹配） | client（根 span 本身必须匹配） | client（根 span 本身必须匹配） | server（`ParentSpanId = ''`） | client（根 span 本身必须匹配） | client（根 span 本身必须匹配） | server（`nestedSetParent < 0`） | server（`parent_id is null`） | server（`nestedSetParent < 0`） | server | 2.1 上为 server（`_parent_id = ""`），2.0 上为 client（根据每行的 `parentId`） | server |

**分页。** 每个数据源的 trace 搜索都采用 keyset 分页。响应带有 `has_more` 和 `next_before_ns`；把它作为 `before_ns` 传回以获取下一页（更早的）。trace 详情带有 `span_count`，在触达后端的 span 上限时带有 `truncated: true`（Phoenix、SigNoz 和 OpenObserve 为 500；Agenta 为 2,000）。

## API {#api}

所有路由都在 `/api/plugins/hermes_otel/` 之下。流式视图轮询游标端点；查询端点在服务端过滤。

| 路由 | 用途 |
|---|---|
| `GET /local/status` | 存储是否可读（`live`；不可读时带 `reason` 和文件 `path`：模块导入失败、无法创建存储或无法打开文件）、存储的占用程度，以及在重试提交期间的 `write_error` / `pending` |
| `GET /local/spans`、`/local/metrics`、`/local/logs`（`since`、`limit`） | 游标之后的原始行，用于流式读取 |
| `GET /local/traces`（`lookback_hours` 或 `start_s`/`end_s`、`session`、`status`、`name`、`kind`、`text`、`trace_id`、`model`、`tool`、`min_duration_ms`、`limit`、`before_ns`、`offset`） | 每个 trace 一行，按开始时间从新到旧，总计只计一次：`{traces, total, has_more, next_before_ns}`。与日志一样采用 keyset 分页：把 `next_before_ns`（所显示最旧一行的开始时间）作为 `before_ns` 传回以获取下一页（更早的），这样期间新到达的轮次不会造成偏移；`offset` 仍然可用。`total` 忽略游标。根 span 缺失时行带有 `partial: true`；轮次有委派时带有 `subagents: {count, tokens, calls, cost}`（否则为 `null`）。`input` 和 `output` 是根 span 的 `input.value` / `output.value` 的前 240 个字符，内容采集未记录时为 `null`。`kind` 接受 UI 显示的所有类型，包括 `other`。`start_s` 晚于 `end_s` 的窗口返回 `422` |
| `GET /local/traces/{trace_id}` | 该 trace 的 span 及其摘要行（包括 `partial`） |
| `GET /local/sessions`（`lookback_hours`、`limit`） | 每个会话一行：轮次、span、错误、token、费用、工具调用、`subagentTokens`（各轮次的委派，在 `tokens` 之外另计），从新到旧；窗口内会话数多于 `limit` 时带 `has_more` |
| `GET /local/metrics/names` | 存储中的每个仪器及其数据点数（整个缓冲区，不是某个窗口） |
| 窗口默认值 | `lookback_hours` 在 trace、指标和日志路由上默认为 1，在 `/local/sessions` 和后端 `/loggers` 路由上默认为 24（`/local/loggers` 不接受窗口，统计整个存储）；`start_s` / `end_s`（unix 秒，`0` 为纪元起点）替代它，`start_s` 晚于 `end_s` 返回 422 |
| `GET /local/metrics/query`（`name`、`group_by`、`agg`、`lookback_hours` 或 `start_s`/`end_s`、`bucket_s`） | 一个仪器的时间桶，可选按某个属性拆分。超过 5,000 个桶（窗口 ÷ `bucket_s`）返回 `422` |
| `GET /local/logs/search`（`trace_id`、`span_id`、`session`、按 Python 级别的 `min_level`：10 debug、20 info、30 warn、40 error、`logger`、`text`、`event_name`、`events_only`、`lookback_hours` 或绝对的 `start_s`/`end_s` 窗口、`limit`、`before_ns`） | 一页过滤后的日志行，从新到旧：`{logs, next_before_ns, has_more}`。把 `next_before_ns` 作为 `before_ns` 传回以获取下一页（更早的）。行在级别旁边带有 OTel 的 `severity_number` |
| `GET /local/loggers` | logger 名称及其计数 |
| `GET /settings`（`reveal`） | 每个设置的值、默认值、来源和说明；原始配置文件和生效后的 YAML；插件读取的环境变量。除非 `reveal=true`，凭据都会被遮盖 |
| `GET /status`（`backend`） | 选定的或默认的后端，以及每个已配置后端及其能力（`available[].supported/metrics/logs`） |
| `GET /traces/search`（`backend`、`q`、`service`、`lookback_hours` 或 `start_s`/`end_s`、`roots_only`、`status`、`min_duration_ms`、`free_text`、`name_prefix`、`name_regex`、`model`、`session`、`tool`、`limit`、`before_ns`） | 后端 trace 搜索，从新到旧：`{traces, has_more, next_before_ns, applied_filters, ignored_filters}`。`model`/`session`/`tool` 变为属性相等条件，`name_prefix` 是类型过滤；每个适配器声明它支持哪些（见上表） |
| `GET /traces/{trace_id}`（`backend`） | 后端 trace 详情，格式为 OTLP JSON，另加 `span_count`、`truncated` 和 `ui_url`；后端没有该 trace 时返回 `404 {"kind": "not_found"}` |
| `GET /metrics/names`、`/metrics/query`（`backend`、`lookback_hours` 或 `start_s`/`end_s`，参数与本地路由相同） | 来自提供指标的后端的指标，形状与本地路由相同；每个名称行都带有 `otlp_name`，即后端写法背后插件的点分仪器名（`hermes_token_usage_total` → `hermes.token.usage`）。每次查询最多 5,000 个桶（否则返回 `422`）；`name` 和 `group_by` 在进入查询前经过校验 |
| `GET /logs/search`、`/loggers`（`backend`、`start_s`/`end_s` 或 `lookback_hours`，参数与本地路由相同，另加 `span_id`） | 来自提供日志的后端的日志，形状与本地存储的记录相同 |

## 故障排查 {#troubleshooting}

**Live 视图显示插件 API 或本地存储不可用。** `GET /local/status` 给出原因和路径。网关无法导入插件、无法创建存储，或无法打开文件。

**Live 视图为空，而 `/local/status` 显示 `live: true`。** 没有写入任何内容。检查 `local_store.enabled` 为 `true`，且 `local_store.mode` 允许写入。检查网关和读取方使用相同的 `HERMES_HOME`（比较 `path`）。

**后端数据源显示 "Not configured"。** 没有任何 `backends:` 条目的类型带有适配器。该消息会列出有适配器的类型。

**同一轮次在本地存储和后端中的数字不同。** 它们应该一致。请提交 issue，附上 trace id 和两张截图。

## 开发 UI {#developing-the-uis}

`dashboard-ui/` 从同一个包构建两个 UI：[Hermes Desktop](/desktop) 页面和 [Web 仪表盘](/dashboard)标签页。共享逻辑位于 `src/core/`；`dashboard-ui/README.md` 描述了目录结构。

- `npm run build` 重新构建 `hermes_otel/desktop/plugin.js` 和 `hermes_otel/dashboard/dist/`。两者都以未压缩形式提交；如果它们过时，CI 会失败。
- `npm run check` 运行 tsc、ESLint 和 Prettier。`npm test` 运行 vitest。`make ci-dashboard` 运行全部。
- Web 仪表盘只能使用 `dashboard-ui/host-classes.txt`（来自 `scripts/host_css_classes.py`）中列出的宿主 class，或它自己的 `dist/style.css`。一个单元测试会强制检查这一点。
- Python 路由在 `tests/unit/test_dashboard_api.py` 中测试。
