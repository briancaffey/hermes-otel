---
sidebar_position: 6
title: "概览"
description: "插件从头到尾如何串起来：钩子注册、tracer 初始化、span 生命周期、span 导出。"
---

# 架构概览

从 Hermes 启动到一个 span 到达目的地之间发生了什么。本页面向贡献者。

## 1. 注册 {#1-registration}

Hermes 加载插件，并调用 `hermes_otel/__init__.py` 中的 `register(ctx)`：

```python
# hermes_otel/__init__.py（简化）
def register(ctx):
    from . import hooks
    from .debug_utils import debug_log
    from .tracer import get_tracer

    tracer = get_tracer()
    tracer.init()                 # 读取配置、解析后端、构建管道
    if not tracer.is_enabled:
        return                     # enabled: false → 不注册任何钩子

    for hook_name, callback in hooks.HOOKS:
        try:
            ctx.register_hook(hook_name, callback)
        except Exception:
            debug_log(f"{hook_name} hook unavailable")
```

`hooks.HOOKS` 列出 `plugin.yaml` 声明的所有钩子。正在运行的 Hermes 不认识的钩子会被跳过，其余钩子照常注册。

## 2. Tracer 初始化 {#2-tracer-init}

`tracer.init()` 读取 [`hermes_otel.yaml`](/configuration/yaml) 和 `HERMES_OTEL_*` 变量，解析后端（`backends.py`），并调用 `pipeline.build_pipeline()`：

```text
for each backend:
  SpanExporter (OTLP/HTTP, or OTLP/gRPC with protocol: grpc)
  → BatchSpanProcessor (bounded queue + worker thread)
all processors → one TracerProvider
```

每个后端有自己的处理器，因此一个慢后端不会拖慢其他后端。本地存储是另一个处理器。构建完成后，一个后台线程为每个后端端点打开一个 TCP 连接，并记录它是否可达（`probe_backends`，默认开启）。探测从不延迟导出。

## 3. 从钩子到 span {#3-hooks-to-spans}

| 钩子 | 发生什么 |
|---|---|
| `on_session_start` | 启动 `invoke_agent hermes.session` 根 span，并在其下启动 `hermes.turn` |
| `pre_llm_call` | 在 `hermes.turn` 上设置用户消息（在后续轮次中，先启动会话 span 和轮次） |
| `pre_api_request` | 遇到新的 `api_request_id` 时，结束打开的 `hermes.logical_llm_call` 并启动下一个；然后在其下启动 `chat <model>` |
| `post_api_request` | 在 `chat` 上设置 token 数并结束它 |
| `pre_tool_call` | 结束空闲的逻辑调用；在轮次下启动 `execute_tool <name>` |
| `post_tool_call` | 设置结果和结果状态；结束 `execute_tool` span |
| `post_llm_call` | 在 `hermes.turn` 上设置最终回答 |
| `on_session_end` | 设置轮次摘要和用量；结束逻辑调用、轮次和会话 span；刷新 |

`tracer.py` 负责启动和结束 span。`SpanTracker`（`span_tracker.py`）为每个会话保存打开的 span 和一个父 span 栈，因此多个会话的钩子可以交错执行。其他钩子见 [span 层级](/architecture/span-hierarchy)页面。

## 4. 导出 {#4-export}

`span.end()` 只是把 span 放进每个处理器的队列。每个工作线程每隔 `span_batch_schedule_delay_ms`（默认 1000）唤醒一次，把一批 span 发往其端点。慢后端只会填满自己的队列；智能体不会等待。

## 5. 关闭 {#5-shutdown}

- **轮次正常结束。** 在 `force_flush_on_session_end: true`（默认）下，一个后台线程依次刷新每个 span 队列（每个后端 500 ms），然后是指标和日志。轮次最多等待 `force_flush_wait_ms`（默认 1500）。进程退出时，退出处理程序刷新剩余内容。
- **硬崩溃。** 不执行任何刷新。仍在队列中的 span 会丢失，最多相当于 `span_batch_schedule_delay_ms` 时长内的量。

## 文件地图 {#file-map}

路径相对于 `hermes_otel/`。

| 文件 | 作用 |
|---|---|
| `__init__.py` | `register(ctx)`：启动 tracer 并注册 `hooks.HOOKS` |
| `plugin.yaml`、`requirements.txt`、`after-install.md` | Hermes 清单、运行时依赖、安装后说明 |
| `tracer.py` | 每个 Hermes home 一个 tracer：`init()`、`Pipeline`、`record_metric`、`get_tracer()` |
| `pipeline.py` | `build_pipeline()`：Resource、span 处理器、指标读取器、日志管道；`force_flush()`、`shutdown()` |
| `pipeline_env.py` | OTLP 端点和请求头环境、宿主平台、token 用量属性过滤器 |
| `otlp_transport.py` | OTLP 导出器（HTTP 或 gRPC）以及 TLS / mTLS 文件 |
| `flush.py` | `Flusher`：轮次结束时的后台刷新 |
| `probe.py` | 可达性探测 |
| `plugin_config.py` | 每个配置字段及其默认值、环境变量、取值范围和文档 |
| `backend_config.py` | `backends:` 列表：每个目的地一个 `BackendConfig` |
| `backend_specs.py` | 每种后端类型一个 `BackendSpec`：信号、预设、环境变量启用、适配器 |
| `backends.py` | 把配置或环境变量解析为端点和请求头 |
| `modes.py` | 读写模式规则 |
| `relay_config.py` | 把 NeMo Relay 的端点读取为只读目的地（`relay_config`） |
| `settings_report.py` | Settings 和 About 报告：生效值及其来源 |
| `headers_helper.py` | 运行一个为短期 token 打印请求头的命令 |
| `mcp_config.py` | 根据后端构建 `opentelemetry-mcp` 配置 |
| `span_names.py` | span 名称 |
| `hooks/` | 每个钩子族一个模块；`HOOKS` 在 `__init__.py` 中 |
| `span_tracker.py` | 打开的 span、父 span 栈、孤儿清理、`end_all` |
| `session_state.py` | 每个会话在钩子之间保存的状态：token 和费用合计、首个输入、最后输出、本轮次的工具和模型调用 |
| `semconv.py` | 所有属性名和事件名；参考表格的来源 |
| `redaction.py` | `redact_text`：在 Hermes 内使用 Hermes 的脱敏器，否则使用内置规则集 |
| `instruments.py` | 指标仪器表、View、时间性（temporality） |
| `host_bridge.py`、`host_metrics.py`、`gpu_probe.py` | 宿主 CPU 和 GPU 采样 |
| `log_handler.py` | 日志管道：Python `logging` → OTel 日志记录 |
| `log_events.py` | 钩子输出的结构化事件 |
| `severity.py` | 日志级别和 OTel 严重性编号 |
| `local_store.py`、`local_store_registry.py` | [本地存储](/configuration/local-store)（SQLite）以及进程使用哪一个 |
| `local_summary.py` | 基于已存储 span 的 trace（链路追踪）合计 |
| `buckets.py` | 按时间桶聚合 |
| `query_cli.py`、`query_sources.py`、`query_render.py` | `observability` 技能背后的查询 CLI |
| `skills/observability/` | 该技能：`SKILL.md` 和 `scripts/otel.py` |
| `dashboard/` | FastAPI 路由（`plugin_api.py`、`local_api.py`）和构建好的 UI 包 |
| `dashboard/backends/` | 每种后端类型一个读取适配器，以及共享辅助函数 |
| `desktop/` | 构建好的 Hermes Desktop 包 |
| `helpers.py`、`coerce.py` | 文本和值的辅助函数 |
| `hermes_home.py` | 这个插件实例服务于哪个 Hermes home 和配置档 |
| `debug_utils.py` | 调试日志 `$HERMES_HOME/plugins/hermes_otel/debug.log` |
| `testing.py` | 测试辅助：`reset_state`、`build_inmemory_plugin` 等 |
