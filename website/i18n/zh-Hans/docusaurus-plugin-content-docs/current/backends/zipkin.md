---
sidebar_position: 9
title: "Zipkin"
description: "通过 zipkin-otel 镜像将 Hermes 的 trace 发送到 Zipkin：一个容器，由读取适配器读回。"
---

# Zipkin

[Zipkin](https://zipkin.io)（Apache-2.0）是一个分布式追踪 UI。官方的 `openzipkin/zipkin` 镜像**没有 OTLP 端点**；请使用 [`zipkin-otel`](https://github.com/openzipkin-contrib/zipkin-otel) 镜像，它在查询端口（9411）上增加了 `POST /v1/traces`，与 UI 和 API v2 并列。开源，无需账号。

| `type:` | `zipkin` |
|---|---|
| 接受的信号 | trace |
| 可读回（`mode: read_only`） | trace |
| Compose 栈 | `docker-compose/zipkin/`：zipkin-otel 0.3.0 |
| 最近一次在 2.0 上检查 | 2026-12-14 |

:::tip 实测验证
2026-12-14，hermes-otel 2.0（未发布分支），使用自带的 compose 栈。在两个模型上运行四个轮次，其中一个轮次有三次工具调用。**zipkin-otel 0.3.0。** 读回结果：trace（链路追踪）：2.0 的树（`invoke_agent hermes.session` → `hermes.turn` → `hermes.logical_llm_call` → `chat <model>`，`execute_tool` 位于轮次之下），状态和 chat span 的 token 与插件的本地记录一致；span kind 得以保留。仪表盘适配器：所有检查均通过。
:::

## 快速开始 {#quick-start}

```bash
docker compose -f docker-compose/zipkin/docker-compose.yaml up -d
```

只填 origin 即可，该类型会追加 `/v1/traces`：

```yaml
backends:
  - type: zipkin
    endpoint: http://localhost:9411
```

启动横幅显示 `✓ Zipkin at http://localhost:9411/v1/traces (traces only)`。打开 http://localhost:9411/zipkin ，必要时把回看时间从默认的 15 分钟调大，然后搜索服务 `hermes-agent`。也可以在 shell 中查询：

```bash
curl -s 'http://localhost:9411/api/v2/traces?serviceName=hermes-agent&limit=5' \
  | python3 -c "import json,sys; [print(len(t),'spans', sorted(s['name'] for s in t)) for t in json.load(sys.stdin)]"
```

对于部署在别处的 Zipkin，把 `endpoint` 指向它的查询端口。它必须运行 `zipkin-otel` 模块：`curl -s http://<host>:9411/health` 的输出中会列出 `OpenTelemetryHttpCollector{}`。

## `type: zipkin` 做了什么 {#what-type-zipkin-does}

使用 `metrics: false` 和 `logs: false` 的[通用 OTLP](/backends/otlp) 也可以。`type: zipkin`：

1. 将 `endpoint` 补全为 trace URL（裸 origin 会加上 `/v1/traces`；`/v1/metrics` 或 `/v1/logs` 的 URL 会被改写）。
2. 保持指标和日志**关闭**。`/v1/metrics` 返回 404。`/v1/logs` 返回 202，但只会把记录作为注解保存在由 `event.name` 属性指定的 span 上，而插件的记录不带这个属性。
3. 启动时打印 `✓ Zipkin at <endpoint> (traces only)`。
4. 启用读取适配器。

## 配置参考 {#configuration-reference}

| 字段 | 含义 |
|---|---|
| `endpoint` | **必填。** Zipkin 的 origin，例如 `http://localhost:9411`。也可用 `OTEL_ZIPKIN_ENDPOINT` |
| `query_port` | 读取路径：提供 API v2 和 UI 的端口（默认为 endpoint 的端口，否则为 `9411`） |
| `service_name` | 读取路径：每次搜索指定的服务（默认为插件导出时使用的 `service.name`） |
| `api_key` / `api_key_env` | 读取路径：用于带认证的代理的 bearer token；Zipkin 本身没有认证 |
| `metrics` / `logs` / `traces` | 按信号的开关。指标和日志默认关闭；`metrics: true` 只在前面有 Collector 时才有意义 |
| `headers` | OTLP 请求上的额外请求头，用于代理 |

无时间性预设（没有指标）。根 span 保留其 token 汇总；Zipkin 不做任何汇总。

## 单一后端（环境变量） {#single-backend-env-vars}

```bash
export OTEL_ZIPKIN_ENDPOINT=http://localhost:9411
export OTEL_PROJECT_NAME=hermes-otel-zipkin
```

## 你会看到什么 {#what-youll-see}

一棵标准的 trace 树。token 数、模型名称和消息内容都是每个 span 上的 tag，两种命名都有：查找 `gen_ai.usage.input_tokens` 或 `llm.token_count.prompt`。

Zipkin 在写入时做的改动（该模块的 `SpanTranslator`）：

- **每个属性都变成字符串 tag**：`"7589"`、`"true"`、`"1442.3"`。数组以逗号连接，不带方括号；kvlist 转为 JSON。
- OTLP 状态变成 `otel.status_code` tag（`OK` / `ERROR`）；为 ERROR 时，`error` tag 携带错误消息。
- span 事件变成注解：事件名，或当事件带属性时为 `"name":{...}`。span link 被丢弃。
- `service.name` 变成 `localEndpoint.serviceName`；没有它的 span 搜索不到。INTERNAL span 没有 kind。

## 读取适配器 {#read-adapter}

Hermes Desktop 和其他读取方使用同一端口上的 API v2：

- 搜索：`/api/v2/traces`，使用 `serviceName`、用于模型/会话/工具/错误过滤的 `annotationQuery`（`key=value and key2=value2`）、`spanName`（精确匹配，不支持前缀）和 `minDuration`，并限定在 `endTs` + `lookback` 窗口内。详情：`/api/v2/trace/{id}`。
- 数字和布尔类型的 tag 值会被转换回原类型（类似 id 的键除外）。注解重新变回 span 事件。根 span 是没有 `parentId` 的 span。
- `annotationQuery` 匹配 trace 中的任意 span，因此仅根 span 的搜索会在根 span 上再次检查过滤条件。
- 无法表达 `status = ok` 和自由文本（API v2 没有否定搜索，也没有正文搜索）。
- 每个 trace 链接到 Zipkin 的 `/zipkin/traces/{id}` 页面。

## 注意事项 {#caveats}

- **使用 `zipkin-otel` 镜像。** `openzipkin/zipkin` 和 `openzipkin/zipkin-slim` 没有 `/v1/traces`。该模块在上游仍属实验性质，且需要 128 位 trace id（OTLP 总是发送 128 位）。
- 默认存储在内存中（`STORAGE_TYPE=mem`，上限 500 000 个 span）：容器停止后数据全部丢失。也支持 Elasticsearch、Cassandra 和 MySQL 存储。
- UI 默认搜索最近 15 分钟；`/api/v2/traces` 默认 24 小时（`QUERY_LOOKBACK`）。
- `annotationQuery` 无法表达包含 ` and ` 的值（不支持引号）。
- 常驻内存约 300 MB。

## 故障排查 {#troubleshooting}

- **`zipkin requires endpoint`**：没有 `endpoint:`，也没有 `OTEL_ZIPKIN_ENDPOINT`。没有默认主机。
- **导出成功但什么都看不到**：服务器是官方镜像（检查 `/health` 中是否有 `OpenTelemetryHttpCollector{}`），或 UI 的回看时间太短。
- **`/v1/traces` 返回 `404`**：官方 Zipkin 镜像，或反向代理只转发 `/zipkin` 和 `/api`。
