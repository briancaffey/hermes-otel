---
sidebar_position: 17
title: "通用 OTLP"
description: "把 Hermes 的 trace、指标和日志发送到任意 OTLP/HTTP 或 OTLP/gRPC 端点，可选 TLS 和双向 TLS。"
---

# 通用 OTLP

对任何通过 HTTP 或 gRPC 接收 OTLP 的接收器，都可以使用 `type: otlp`：公司内部的 Collector 或 Grafana Alloy、厂商的 OTLP 摄取端点（New Relic、Datadog），或者你正在做原型的接收端。默认使用 HTTP/protobuf；gRPC 需要按目的地单独开启。

| `type:` | `otlp` |
|---|---|
| 接受的信号 | trace、指标、日志（关闭接收器拒绝的信号） |
| 可读回（`mode: read_only`） | 否（无读取适配器） |
| Compose 栈 | 任意栈；测试时用 `docker-compose/collector/` |
| 最近一次在 2.0 上检查 | 不适用 |

## 配置 {#configuration}

```yaml
backends:
  - type: otlp
    name: my-collector           # shown in log output only
    endpoint: http://collector:4318/v1/traces
    headers:
      X-Auth: secret
      X-Tenant: acme
    metrics: true                # default true; false for a traces-only receiver
    logs: true                   # default true; false if the receiver rejects /v1/logs
```

启动横幅显示 `[hermes-otel] ✓ my-collector at http://collector:4318/v1/traces`。`endpoint` 是完整的 trace（链路追踪）URL。指标和日志的 URL 是把 `/v1/traces` 替换为 `/v1/metrics` 和 `/v1/logs` 得到的。不以 `/v1/traces` 结尾的端点会原样用于所有信号。

### 单独的指标端点 {#metrics-at-a-separate-endpoint}

如果推导出的 URL 不适合你的接收器，在条目上用 `metrics_endpoint:` 设置完整 URL（日志用 `logs_endpoint:`）。

## gRPC 与 TLS {#grpc-and-tls}

在 `type: otlp` 条目上设置 `protocol: grpc`。三种信号共用一个 gRPC 目标（`host:port`，或 `http(s)://host:port` 源地址）。带路径的目标会被拒绝，因为 `/v1/traces` 之类是 HTTP 路径。如需为指标或日志使用不同的目标，设置 `metrics_endpoint` 或 `logs_endpoint`（裸 `host:port` 或源地址）。

```yaml
content_capture: off
backends:
  - type: otlp
    name: secure-telemetry
    protocol: grpc
    endpoint: https://telemetry.example.com:443
    # Optional private CA; omit to use system roots:
    certificate_file: ~/certs/telemetry-ca.pem
    # Optional mTLS identity (both files are required for gRPC):
    client_certificate_file: ~/certs/hermes-client.pem
    client_key_file: ~/certs/hermes-client.key
    headers:
      Authorization: Bearer ${TELEMETRY_TOKEN}
```

- TLS 会校验服务器证书和主机名。`https://host:port` 和裸 `host:port` 目标默认使用 TLS。
- 对于明文的本地接收器，使用 `http://localhost:4317`，或者对裸目标设置 `insecure: true`。`insecure: false` 即使在 `http://` 目标上也强制使用 TLS。
- 以下组合会被拒绝：`insecure: true` 配 HTTPS 目标，以及在明文连接上配置 TLS 文件。`insecure` 选择的是明文传输；它从不关闭校验。
- `insecure` 仅适用于 gRPC。在 `http/protobuf` 条目上设置它会被拒绝：HTTP 根据 `https://` scheme 决定是否使用 TLS，并且始终校验。
- 只有通用 `otlp` 类型支持 `protocol: grpc`；具名的厂商类型保持各自的 HTTP URL。同一个 `backends:` 列表可以混用 HTTP 和 gRPC 条目，每个条目有自己的导出队列。
- 用于 gRPC 元数据时，请求头名称会被转为小写。值和优先级不变。

TLS 文件设置同样适用于 HTTPS/protobuf 条目。HTTP 还接受在 `client_certificate_file` 中放入证书 + 私钥合并的 PEM，而不设置 `client_key_file`。永远不要把私钥内容写进 YAML，并限制这些文件的权限。路径支持 `~` 和 `${VAR_NAME}`。

当条目没有设置任何 TLS 文件时，TLS 目的地（`https://`，或未设置 `insecure` 的 gRPC）使用 SDK 的标准变量。明文条目会忽略这些变量（与 SDK 行为一致），所以为某个 HTTPS Collector 设置的全局 CA 不会影响 `http://` 条目：

| 设置 | 全局环境变量 |
|---|---|
| `certificate_file` | `OTEL_EXPORTER_OTLP_CERTIFICATE` |
| `client_certificate_file` | `OTEL_EXPORTER_OTLP_CLIENT_CERTIFICATE` |
| `client_key_file` | `OTEL_EXPORTER_OTLP_CLIENT_KEY` |
| `insecure`（仅 gRPC） | `OTEL_EXPORTER_OTLP_INSECURE` |

按信号区分的变体（`OTEL_EXPORTER_OTLP_TRACES_CERTIFICATE`、`OTEL_EXPORTER_OTLP_LOGS_CLIENT_KEY` 等）覆盖全局变量；条目上的设置又覆盖这两者。`protocol` 只从 YAML 读取，不读取 `OTEL_EXPORTER_OTLP_PROTOCOL`。

文件缺失、为空或不可读，或者 gRPC 客户端身份不完整，都会让该目的地的导出器在启动时失败。它从不回退到明文，也不会忽略 CA。其他目的地继续导出。证书在启动时加载：轮换证书后请重启 Hermes。

`headers_helper` 需要 `protocol: http/protobuf`。它在 401/403 时重新生成请求头，依赖的是 HTTP 导出器的会话，而 gRPC 没有这个会话，所以带 helper 的 gRPC 条目会在启动时被拒绝。

### macOS 上的 gRPC {#grpc-on-macos}

在 macOS 上，grpcio 1.78.1 及以后的版本不是 fork 安全的：一旦加载，用 `fork()` 创建的子进程可能在运行前就在 Apple 的 Network 框架中因 `SIGSEGV` 崩溃。插件只在某个条目设置了 `protocol: grpc` 时才导入 grpcio，并通过 `posix_spawn` 运行它自己的 `headers_helper`，这是安全的。Hermes 启动的其他子进程（terminal 工具、git、浏览器）可能会间歇性失败。`GRPC_ENABLE_FORK_SUPPORT=false` 无法阻止这种情况。Linux 不受影响。在 Mac 上，除非接收器只接受 gRPC，否则请使用默认的 `http/protobuf`。

## 示例 {#examples}

### Honeycomb {#honeycomb}

```yaml
backends:
  - type: otlp
    name: honeycomb
    endpoint: https://api.honeycomb.io/v1/traces
    headers:
      x-honeycomb-team: ${HONEYCOMB_API_KEY}
      x-honeycomb-dataset: hermes-agent
```

Honeycomb 也有自己的 [`type: honeycomb`](/backends/honeycomb)。

### telemetry.dev {#telemetrydev}

```yaml
backends:
  - type: otlp
    name: telemetry-dev
    endpoint: https://ingest.telemetry.dev/v1/traces
    headers:
      Authorization: Bearer ${TELEMETRY_DEV_API_KEY}
```

参见 [telemetry.dev](/backends/telemetry)。

### New Relic（OTLP 端点） {#new-relic-otlp-endpoint}

```yaml
backends:
  - type: otlp
    name: new-relic
    endpoint: https://otlp.nr-data.net/v1/traces
    headers:
      api-key: ${NEW_RELIC_LICENSE_KEY}
```

### Datadog（经由 Datadog Agent 的 OTLP 摄取） {#datadog-via-the-datadog-agents-otlp-ingest}

```yaml
backends:
  - type: otlp
    name: datadog
    endpoint: http://datadog-agent:4318/v1/traces
    # the local agent needs no auth header
```

### 集中式 OTel Collector {#a-central-otel-collector}

```yaml
backends:
  - type: otlp
    name: central
    endpoint: http://otel-collector.internal:4318/v1/traces
```

对于需要静态请求头之外认证方式的目的地（[Azure Monitor](/backends/azure-monitor)、AWS、Google Cloud），或者要打印原始导出数据，请使用仓库自带的 [OpenTelemetry Collector](/backends/collector)。

## 环境变量认证 {#env-var-auth}

不要把密钥写在 YAML 里：用 `${VAR_NAME}` 插值。顶层 `headers` 发送到每个后端；条目的 `headers` 合并在其上，同名时以条目为准：

```yaml
headers:
  X-Company-Auth: ${SHARED_SECRET}

backends:
  - type: otlp
    endpoint: https://api.honeycomb.io/v1/traces
    headers:
      x-honeycomb-team: ${HONEYCOMB_API_KEY}
```

## 故障排查 {#troubleshooting}

**我的后端使用哪种属性约定？** 插件在每个 span 上同时发出 `gen_ai.*` 和 OpenInference 的 `llm.*`，所以两种都可以。

**trace 能看到，指标看不到**

- 接收器可能不接受 OTLP 指标。设置 `metrics: false` 让指标导出器停止发送。
- 推导出的指标 URL 可能不对。参见[单独的指标端点](#metrics-at-a-separate-endpoint)。

**TLS 握手错误**

- 把 `certificate_file` 设为签发接收器证书的 PEM CA，或者省略它以使用系统信任。使用 mTLS 时，还要设置客户端证书和私钥。
- 核对主机名与证书是否匹配，以及证书是否过期。不要为了绕过握手失败而关闭校验。
