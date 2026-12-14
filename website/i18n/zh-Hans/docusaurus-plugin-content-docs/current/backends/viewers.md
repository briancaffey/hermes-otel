---
sidebar_position: 32
title: "otel-desktop-viewer 与 otel-tui"
description: "两个单文件 OTLP 查看器，无需任何配置即可查看一个 Hermes 轮次：otel-desktop-viewer（浏览器 UI、DuckDB、JSON-RPC）和 otel-tui（终端 UI）。通用类型：otlp。"
---

# otel-desktop-viewer 与 otel-tui

两个单文件的 OpenTelemetry 查看器，用来立刻查看一个轮次。两者都是无需登录的普通 OTLP/HTTP 接收器，所以插件使用通用 [`otlp`](/backends/otlp) 类型，并开启全部三种信号。otel-tui 没有读取 API；otel-desktop-viewer 的 JSON-RPC 没有对应的读取适配器。

| `type:` | `otlp` |
|---|---|
| 接受的信号 | trace、指标、日志 |
| 可读回（`mode: read_only`） | 否（无读取适配器） |
| Compose 栈 | `docker-compose/otel-desktop-viewer/`：otel-desktop-viewer v0.9.1；otel-tui v0.7.5 通过 `docker run` 运行 |
| 最近一次在 2.0 上检查 | otel-desktop-viewer 2026-12-14；otel-tui 尚未 |

| | [otel-desktop-viewer](https://github.com/CtrlSpice/otel-desktop-viewer) | [otel-tui](https://github.com/ymtdzzz/otel-tui) |
|---|---|---|
| 是什么 | 基于内嵌 DuckDB 的浏览器 UI；`POST /rpc` 上的 JSON-RPC 2.0 读取 API | 终端 UI，数据在内存中，无读取 API |
| 运行方式 | `docker-compose/otel-desktop-viewer/`（一个容器）或 `brew install --cask otel-desktop-viewer` | `docker run -d -i -t … ymtdzzz/otel-tui:v0.7.5` + `docker attach`，或 `brew install ymtdzzz/tap/otel-tui` |
| 仓库中的端口 | UI **3070**（上游 8000），OTLP/HTTP **4428**（上游 4318） | OTLP/HTTP **4438**（上游 4318） |
| 信号 | trace、指标、日志 | trace、指标（不支持指数直方图）、日志 |
| 存储 | DuckDB；compose 文件传入 `--db`，由具名卷保存 | 内存；固定上限（每个服务 1000 个 span、1000 条日志、3000 个指标） |
| 已验证 | v0.9.1（2026-12-14） | 0.7.5（2026-09-12），镜像 144 MB，常驻内存约 30 MB |
| 许可证 | Apache-2.0 | Apache-2.0 |

## otel-desktop-viewer {#otel-desktop-viewer}

```bash
docker compose -f docker-compose/otel-desktop-viewer/docker-compose.yaml up -d
# UI http://localhost:3070, ready about a second after start
```

```yaml
backends:
  - type: otlp
    name: otel-desktop-viewer
    endpoint: http://localhost:4428/v1/traces   # /v1/metrics and /v1/logs are derived
    metrics: true
    logs: true
logs:
  capture: true   # send Python log lines as OTel logs too
```

一次运行（2026-12-14，hermes-otel 2.0 未发布分支，v0.9.1；在两个模型上运行四个轮次，其中一个轮次有三次工具调用）存储了 4 个 trace（链路追踪），共 28 个 span，148 条日志记录（其中 43 条带有 trace id）和 17 个指标名；通过 SQL 读回的 2.0 树、span kind、状态和 chat span 的 token 与插件的本地记录一致。

不通过 UI 读回数据：

```bash
curl -s -X POST http://localhost:3070/rpc -H 'Content-Type: application/json' \
  -d '{"jsonrpc":"2.0","id":1,"method":"query","params":{"sql":"select name, kind, status_code from spans limit 20","limit":20}}'
```

须知（详见该目录的 [README](https://github.com/briancaffey/hermes-otel/blob/main/docker-compose/otel-desktop-viewer/README.md)）：

- 读取 API 是 `query`：对 `spans`、`logs` 和指标表执行只读的 DuckDB SQL。`rpc.discover` 列出其他方法（`searchTraceSummaries`、`getTraceView`）。v0.9 之前是 `searchTraces` / `searchSpans`。
- 在 SQL 中，`trace_id` 是 UUID，span id 是整数：用 `printf('%016x', span_id)` 格式化。用 `variant_extract` 读取属性。
- 轮次之外产生的日志（插件启动、关闭）不带 trace id。
- 磁盘上的 schema 在不同版本之间会变化：换版本时执行 `down -v`。

## otel-tui {#otel-tui}

这是一个终端程序：在 Docker 中它需要 TTY 和打开的 stdin，并通过 `docker attach` 观看，所以没有 compose 文件。镜像没有 `ENTRYPOINT`；二进制文件是 `/otel-tui`，默认参数为 `--host 0.0.0.0 --http 4318 --grpc 4317`。

```bash
docker run -d -i -t --name hermes-otel-otel-tui -p 4438:4318 ymtdzzz/otel-tui:v0.7.5
docker attach --sig-proxy=false hermes-otel-otel-tui          # detach with Ctrl-p Ctrl-q
# or natively (binds 4317 / 4318: stop Jaeger, LGTM, … first; --http 4438 moves it):
brew install ymtdzzz/tap/otel-tui && otel-tui
```

```yaml
backends:
  - type: otlp
    name: otel-tui
    endpoint: http://localhost:4438/v1/traces
    metrics: true
    logs: true
```

Traces 标签页为每个 trace 列出一行，显示根 span 的名称。按 Enter 打开包含所有 span 的时间线，Details 窗格显示所选 span 的属性（`gen_ai.*`、`hermes.*`）。以下内容于 2026-10-11 用 hermes-otel 1.x 和 otel-tui 0.7.5 截取（1.x 的 span 名称）：

```
││▼agent 2.933087s              │▒▒▒▒▒▒▒▒▒▒▒▒▒▒▒▒▒▒▒▒▒▒▒▒▒▒▒▒▒▒▒▒▒▒▒▒▒▒▒▒▒▒▒▒▒▒▒▒▒▒▒▒▒▒││
││└▼llm.nvidia/nemotron-3-super-│▒▒▒▒▒▒▒▒▒▒▒▒▒▒▒▒▒▒▒▒▒▒▒▒▒▒▒▒▒▒▒▒▒▒▒▒▒▒▒▒▒▒▒▒▒▒▒▒▒▒▒▒▒ ││
││ └ api.nvidia/nemotron-3-super│▒▒▒▒▒▒▒▒▒▒▒▒▒▒▒▒▒▒▒▒▒▒▒▒                              ││
││ └ tool.terminal 880.474ms    │                        ▒▒▒▒▒▒▒▒▒▒▒▒▒▒▒▒▒             ││
││ └ api.nvidia/nemotron-3-super│                                         ▒▒▒▒▒▒▒▒▒▒▒▒ ││
```

须知：

- 只在内存中保存，且有固定上限；进程停止后数据全部丢失。
- Metrics 标签页按每个导出批次中的每个指标显示一行，而不是每个序列一行（在 1.x 的那次运行中，一个轮次后 13 个指标名各出现了三次）。
- 轮次之外的日志记录以 `N/A` 作为 trace id。包含错误 span 的 trace 标记为 `[!]`。
- 可通过 `AUTH_TOKEN` 启用 bearer 认证；在条目上用 `headers: {Authorization: Bearer …}` 设置相同的值。
- otel-tui 停止后，导出会失败，`debug.log` 中出现 `ConnectionError`；向其他后端的分发不受影响。

## 选哪个 {#which-one}

想在轮次运行时于终端中看着 span 到达，用 otel-tui。想保留数据、查看浏览器中的时间线，或通过 `/rpc` 编写脚本检查，用 otel-desktop-viewer。想要能理解 LLM span 的 UI，用 [Phoenix](/backends/phoenix)；想要带仪表盘的全部三种信号，用 [Aspire Dashboard](/backends/aspire) 或 [LGTM](/backends/lgtm)。
