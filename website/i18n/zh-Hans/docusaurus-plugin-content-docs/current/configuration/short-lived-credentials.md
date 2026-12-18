---
sidebar_position: 12
title: "短期凭据"
description: "headers_helper：为后端条目生成 OTLP 请求头的命令；后端返回 401/403 时重新运行一次并重试该批一次。适用于 Google Cloud 访问令牌、vault 签发的 OIDC 令牌、轮换的 API 密钥。"
---

# 短期凭据（`headers_helper`） {#short-lived-credentials-headers_helper}

静态请求头（`headers:`、`*_env` 凭据字段）只在构建导出器时读取一次。会过期的令牌不能放在那里。请改用 `headers_helper:`：一个打印请求头的命令。

```yaml
backends:
  - type: otlp
    name: cloud-trace
    endpoint: https://telemetry.googleapis.com/v1/traces
    headers_helper: /home/me/.hermes/mint-gcp-headers.sh
    headers_helper_timeout_ms: 5000        # 默认值
```

插件在构建该条目的导出器时运行该命令。它在该后端的每种信号上发送打印出的请求头。当后端返回 **401 或 403** 时，插件再运行一次 helper，并**对同一批重试一次**。第二次被拒绝则丢弃该批，与任何失败的导出一样。下一批使用 helper 最后一次打印的请求头。

## 约定 {#the-contract}

| | |
|---|---|
| **命令** | 一个 argv 字符串，按 POSIX `shlex` 规则拆分（`"a b"` 是一个参数），**不经过 shell** 运行。在 Windows 上反斜杠是路径分隔符，因此 `C:\tools\mint.exe --aud x` 可以原样使用；含空格的路径需加引号。管道、`$(...)` 和重定向请放在脚本内。`${VAR}` 在加载配置时展开。 |
| **环境** | Hermes 进程的环境和用户，因此 `gcloud`、`aws` 和 `vault` 能找到它们的配置。 |
| **超时** | `headers_helper_timeout_ms`，默认 5000。更慢的运行算作失败。 |
| **stdout** | 一个 JSON 对象（`{"Authorization": "Bearer …"}`），或每行一个 `Name=value`。跳过空行和 `#` 注释。值可以包含 `=`。 |
| **退出码** | 非零即失败。错误信息带有退出码和 stderr 的前几行（已脱敏）。 |
| **优先级** | 生成的请求头优先于条目的静态 `headers:` 以及类型自行构建的请求头（OpenObserve 的 `Authorization: Basic …`、Honeycomb 的 `x-honeycomb-team`）。每次运行都要打印完整的集合：helper 不再打印的请求头会被移除。 |
| **静态凭据** | 设置了 helper 时可选。原本需要凭据的类型（OpenObserve 的 `user`/`password`、Langfuse 的 `public_key`/`secret_key`、Uptrace 的 `dsn`，以及 Honeycomb、LangSmith、Laminar、LangWatch、Latitude、Weave、Agenta、Parseable 和 ClickStack 的 `api_key`）可以改用 helper。其他必填字段（Latitude 的 `project`）仍然必填。两者都没有时，该条目在启动时被跳过。 |
| **传输** | 仅 OTLP/HTTP。带 helper 的 `protocol: grpc` 在启动时被拒绝（`headers_helper needs protocol: http/protobuf; gRPC cannot refresh it`）。 |
| **信号** | 一个 helper 服务于该条目的 trace、指标和日志导出器。刷新是共享的：同一时刻被拒绝的导出器等待同一次运行。一次轮换在每个条目上花费一次 helper 运行和一个被拒绝的批。 |

## 失败 {#failures}

- **启动时：** 跳过该条目，启动日志显示错误（`✗ cloud-trace traces init failed: headers_helper … exited 1`）。其他条目照常进行。
- **刷新期间：** 保留旧的请求头，丢弃被拒绝的批，下一批再试。
- 智能体从不等待：导出在批处理器的线程上运行。

要调试，设置 `HERMES_OTEL_DEBUG=true`。`debug.log` 记录每次运行，包含请求头**名称**和遮盖后的值：

```
headers_helper cloud-trace: run 1 (412 ms) -> Authorization=••••••, x-goog-user-project=my-project
401 from the backend; re-ran the helper and retrying the batch once with …
```

`another exporter already re-ran the helper` 表示一次并发的拒绝使用了那次运行的请求头。哪些内容会被遮盖，见[隐私](/configuration/privacy)。

Settings 视图把命令和超时显示为该条目请求头的来源，从不显示打印出的值。当类型需要凭据而条目没有设置时，`credential` 行显示 `minted by headers_helper (in place of user / password)`。

## 示例：Google Cloud 访问令牌 {#example-google-cloud-access-token}

Cloud Trace、Monitoring 和 Logging 在 `telemetry.googleapis.com` 接收 OTLP/HTTP，需要 OAuth 访问令牌，并在 `x-goog-user-project` 中提供配额项目。把 helper 保存在插件目录之外，以便升级后保留：

```bash
#!/bin/sh
# ~/.hermes/mint-gcp-headers.sh — chmod +x
set -eu
printf 'Authorization=Bearer %s\n' "$(gcloud auth print-access-token)"
printf 'x-goog-user-project=%s\n' "${GOOGLE_CLOUD_PROJECT:?set GOOGLE_CLOUD_PROJECT}"
```

```yaml
backends:
  - type: otlp
    name: google-cloud
    endpoint: https://telemetry.googleapis.com/v1/traces   # /v1/metrics 和 /v1/logs 由此推导
    headers_helper: /home/me/.hermes/mint-gcp-headers.sh
    metrics: true
    logs: true
logs:
  capture: true
```

尚未针对 Google Cloud 项目运行过。任何带命令行的签发方都以同样方式工作（`vault read -field=token …`、`op read`）。

## 示例：轮换的密码（OpenObserve） {#example-a-rotated-password-openobserve}

```bash
#!/bin/sh
# ~/.hermes/mint-oo-headers.sh
set -eu
auth=$(printf '%s:%s' "$OPENOBSERVE_USER" "$(cat "$HOME/.hermes/oo-password")" | base64 | tr -d '\n')
printf 'Authorization=Basic %s\n' "$auth"
```

```yaml
backends:
  - type: openobserve
    endpoint: http://localhost:5080/api/default/v1/traces
    headers_helper: /home/me/.hermes/mint-oo-headers.sh
logs:
  capture: true
```

该条目不需要 `user` / `password`。修改密码后，把新密码写入该文件；下一批会收到 401，运行一次 helper，然后重试成功。

## 在 Hermes Desktop 和 Web 仪表盘中读取 {#reads-in-hermes-desktop-and-the-web-dashboard}

读取使用同一个 helper。它在第一次读取时运行，而不是在页面加载时。被 401 或 403 拒绝的读取会重新运行 helper 并再发送一次。如果仍被拒绝，视图显示后端的拒绝信息。之后 10 秒内 helper 不再运行，无论页面轮询多频繁。失败的 helper（非零退出、超时、输出错误）显示为配置错误，同样保留 10 秒。

Uptrace 和 SigNoz 读取时使用的凭据与接收数据时不同：用用户令牌（`Authorization: Bearer ...`）而不是 DSN，用 API 密钥（`SIGNOZ-API-KEY`）而不是接收密钥。只打印接收请求头的 helper 不能替代读取用的 `user_token` / `api_key`。请把该密钥保留在条目上，或让 helper 也打印查询请求头。在其中之一存在之前，视图会指出缺少的密钥。

## 何时改用 Collector {#when-to-use-the-collector-instead}

helper 无法对请求体签名。AWS SigV4（X-Ray、CloudWatch）需要 [Collector](/backends/collector)，时间性转换、尾部采样和额外脱敏也需要。

## 参考 {#reference}

| 字段 | 类型 | 默认值 | 说明 |
|---|---|---|---|
| `headers_helper` | string | *（未设置）* | 命令（argv 字符串，不经过 shell）。其 stdout 在每种信号上合并覆盖条目的静态请求头；遇到 401/403 时重新运行一次，并重试该批一次 |
| `headers_helper_timeout_ms` | int | `5000` | 一次运行可用的时间 |

两者都按后端条目设置；没有顶层形式。见[配置 schema](/reference/config-schema#backends-entries)。
