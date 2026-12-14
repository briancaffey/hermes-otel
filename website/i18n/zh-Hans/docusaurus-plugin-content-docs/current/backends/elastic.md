---
sidebar_position: 27
title: "Elastic"
description: "把 Hermes 的 trace、指标和日志发送到 Elastic：Elastic Cloud 托管 OTLP 或自托管的 EDOT Collector。"
---

# Elastic

[Elastic](https://www.elastic.co/observability) 把 OpenTelemetry 的 trace（链路追踪）、指标和日志存储在 Elasticsearch 数据流中。一个 `type: elastic` 条目同时适用于 Elastic Cloud 和自托管的 EDOT Collector。费用取决于你的 Elastic 许可证或套餐。

| `type:` | `elastic` |
|---|---|
| 接受的信号 | trace、指标、日志 |
| 可读回（`mode: read_only`） | 否（无读取适配器） |
| Compose 栈 | `docker-compose/elastic/`：Elastic 9.6.0 |
| 最近一次在 2.0 上检查 | 尚未 |

两种部署形态：

- **Elastic Cloud（托管 OTLP，“mOTLP”）。** 每个项目或部署有一个 `https://<deployment>.ingest.<region>.<csp>.elastic.cloud` 端点。认证方式是 `Authorization: ApiKey <key>`（不是 `Bearer`）。经典的 APM Server 主机（`https://<hash>.apm.<region>.<csp>.elastic-cloud.com`）接受相同的请求和密钥，所以两个 URL 都可以用。
- **自托管 EDOT Collector。** 你自己的 [Elastic Distribution of OpenTelemetry](https://github.com/elastic/elastic-agent) Collector。通常不需要认证。

## 快速开始 {#quick-start}

### Elastic Cloud（mOTLP） {#elastic-cloud-motlp}

1. 从 Kibana 复制托管 OTLP 端点（**Add data → OpenTelemetry**）。
2. 创建 API 密钥（**Stack Management → API Keys**，或使用 `POST /_security/api_key`，`name: "hermes-otel"`）。它需要 `apm` 应用的 `event:write` 权限，Kibana 的 OpenTelemetry 接入向导会创建该权限。没有它，端点会返回 `401`。
3. 配置：

```yaml
backends:
  - type: elastic
    endpoint: https://<deployment>.ingest.<region>.<csp>.elastic.cloud
    api_key_env: OTEL_ELASTIC_API_KEY
```

```bash
export OTEL_ELASTIC_API_KEY="<base64 api key>"
```

插件会追加 `/v1/traces`、`/v1/metrics` 和 `/v1/logs`，并在每次导出时发送 `Authorization: ApiKey <key>`。Elastic Cloud 尚未实测；自托管路径已实测。

### 自托管 EDOT Collector {#self-hosted-edot-collector}

```yaml
backends:
  - type: elastic
    endpoint: http://localhost:4318   # your collector's OTLP/HTTP port; the bundled stack uses http://127.0.0.1:14319
```

没有密钥时，插件不发送 `Authorization` 头。如果你的 Collector 开启了认证，设置一个密钥即可；请求头格式相同。

本地栈（Elasticsearch、Kibana、EDOT Collector）在 [`docker-compose/elastic/`](https://github.com/briancaffey/hermes-otel/tree/main/docker-compose/elastic) 中。端口绑定到 127.0.0.1：Elasticsearch 19201，Kibana 15602，Collector 14319。

```bash
docker compose -f docker-compose/elastic/docker-compose.yaml up -d
uv run --extra dev python scripts/verify_elastic.py   # export a sample session and check it in ES
./scripts/import_elastic_dashboard.sh                 # optional: the hermes-otel dashboard in Kibana
```

`up -d` 之后等一分钟再进行第一次导出。第一次 bulk 请求会创建索引模板和数据流，可能超过 Collector 的超时时间；此时 Collector 会记录 `bulk indexer flush error: context deadline exceeded` 并丢弃该批次。为此，自带的 `otel.yaml` 设置了 90 秒超时，并配置了重试和队列。compose 文件关闭了磁盘水位线，因此 Docker 虚拟机磁盘占用超过 90% 时集群也不会变红。

Kibana 位于 `http://127.0.0.1:15602`（未开启安全功能）。自带的仪表盘（`docker-compose/elastic/dashboards.ndjson`）有五个面板：最常见的 span 名称、按操作统计的 span、按类型统计的 token 用量（`hermes.token.usage` 之和）、每个工具的工具调用耗时中位数（对 `execute_tool` span 的 `duration` 执行 ES|QL）、每个模型的消息数（`hermes.model.usage` 之和）。[`dashboard.png`](https://github.com/briancaffey/hermes-otel/blob/main/docker-compose/elastic/dashboard.png) 展示了它加载示例会话后的样子。

### 导入到开启安全功能的 Kibana {#importing-into-a-security-enabled-kibana}

开启安全功能的 Kibana（Elastic Cloud，或 `xpack.security.enabled=true`）会以 `401` 拒绝未认证的导入。通过环境变量传入凭据：

```bash
# API key (recommended): Stack Management → API Keys, or
# POST /_security/api_key with {"name": "hermes-otel-dashboard"}
export KIBANA_API_KEY="<base64 api key>"
./scripts/import_elastic_dashboard.sh https://<your-kibana>:5601

# or basic auth
export KIBANA_USERNAME=elastic KIBANA_PASSWORD="<password>"
./scripts/import_elastic_dashboard.sh https://<your-kibana>:5601
```

- 两者都设置时以 `KIBANA_API_KEY` 为准。两者都没有时，请求不带认证。
- 脚本通过 stdin 把凭据传给 `curl`，因此它们不会出现在 `ps` 中。
- 只导入一次。导入使用 `createNewCopies=true`；第二次导入会生成一个副本，其面板会丢失数据视图。如需重新导入，先删除 `hermes-otel` 仪表盘及其两个数据视图。
- 如果 Kibana 无法访问、返回非 200，或返回 `"success": false`（会列出失败的对象 id），脚本以非零状态退出。成功时打印 `successCount`。

## `type: elastic` 做了什么 {#what-type-elastic-does}

[通用 OTLP](/backends/otlp) 配合手写的端点和请求头同样可用。`type: elastic` 额外提供：

1. 从 `api_key:`、`api_key_env:` 或 `OTEL_ELASTIC_API_KEY` / `ELASTIC_API_KEY` 读取密钥。
2. `Authorization: ApiKey <key>`，即 mOTLP 要求的认证方式；没有密钥就不发送该头。
3. 默认 `metrics_temporality: delta`。Elasticsearch 不支持累积型直方图（[Elastic OTel 限制](https://www.elastic.co/docs/reference/opentelemetry/compatibility/limitations#histogram-and-counter-temporality)），并且对累积型计数器的转换有损。如果你的管道在下游做转换，用 `metrics_temporality: cumulative` 覆盖。
4. 把 `dataset` / `namespace` 写入 `data_stream.*` Resource 属性（见 [数据流](#data-streams)）。

## 配置参考 {#configuration-reference}

| 字段 | 类型 | 说明 |
|---|---|---|
| `endpoint` | string | **必填。** mOTLP URL 或 EDOT Collector 的 OTLP/HTTP 基础地址。也可用 `OTEL_ELASTIC_ENDPOINT`。基础 URL 会被追加 `/v1/*` 后缀；`/v1/metrics` 或 `/v1/logs` URL 会先还原为基础地址 |
| `api_key` | string | API 密钥。推荐用 `api_key_env`。以 `Authorization: ApiKey <key>` 发送 |
| `api_key_env` | string | 存放密钥的环境变量（后备为 `OTEL_ELASTIC_API_KEY`、`ELASTIC_API_KEY`） |
| `dataset` | string | `data_stream.dataset` Resource 属性（Collector 会追加 `.otel`） |
| `namespace` | string | `data_stream.namespace` Resource 属性 |
| `metrics_temporality` | string | 该类型默认 `delta`；`cumulative` 可覆盖 |

没有读取适配器，请在 Kibana 中查看数据。

在单后端（环境变量）模式下，`OTEL_ELASTIC_ENDPOINT` 会选中 Elastic。仅有密钥不行，因为没有默认主机。

## 数据流 {#data-streams}

Elasticsearch 根据 `data_stream.*` Resource 属性把数据流命名为 `<type>-<dataset>-<namespace>`。不做路由时，Collector 的 `otel` 映射模式使用 `generic.otel` 和 `default`，所以数据进入 `traces-generic.otel-default`、`metrics-generic.otel-default` 和 `logs-generic.otel-default`。要让 Hermes 使用自己的数据流：

```yaml
backends:
  - type: elastic
    endpoint: https://<hash>.apm.eu-west-1.gcp.elastic-cloud.com:443
    api_key_env: OTEL_ELASTIC_API_KEY
    dataset: hermes_otel
    namespace: agents
```

Collector 会追加 `.otel`，因此 span 进入 `traces-hermes_otel.otel-agents`，指标进入 `metrics-hermes_otel.otel-agents`，日志进入 `logs-hermes_otel.otel-agents`（在 EDOT 9.5.5 上观察到）。

- 有效值：小写字母、数字、`_` 和 `.`，最多 100 个字符，不能有 `-`（Collector 会把它改写为 `_`）。无效值会在启动时记录 `backend 'elastic' skipped: elastic dataset '…' is not a valid data-stream component`，并跳过该条目；Hermes 继续运行。
- 这两个属性都写在插件唯一的共享 Resource 上。在 [多后端](/backends/multi-backend) 配置中，其他后端也会看到它们（无害）；两个取值不同的 `elastic` 条目会在启动时冲突。

## 日志 {#logs}

用 `logs: {capture: true}` 开启日志（默认关闭）。日志记录进入 `logs-<dataset>-<namespace>`。SDK 会批量处理日志记录，因此短会话的最后几条记录可能在退出前来不及刷出。

## 故障排查 {#troubleshooting}

- **`401 Unauthorized`**：密钥错误、已过期或缺少 `event:write`。插件始终使用 `ApiKey`；在 Kibana 中检查密钥（**Stack Management → API Keys**）。
- **`elastic requires endpoint`**：没有 `endpoint:`，也没有 `OTEL_ELASTIC_ENDPOINT`。没有默认主机。
- **指标缺失或桶计数错误**：时间性（temporality）不匹配。保持 `delta` 预设。
- **插件记录 `SUCCESS` 但没有数据**：Collector 接受了批次，但索引失败。在 `docker logs hermes-otel-edot` 中查找 `bulk indexer flush error`，并用 `curl :19201/_cluster/health` 检查是否为 `red`（磁盘水位线触发或冷启动后出现未分配的分片）。
