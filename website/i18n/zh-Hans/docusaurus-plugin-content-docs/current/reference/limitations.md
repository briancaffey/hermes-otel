---
sidebar_position: 7
title: "限制"
description: "你可能遇到的限制，以及每项限制的说明位置。"
---

# 限制 {#limitations}

## 完整内容采集数据量大 {#full-content-capture-is-the-default-and-large}

`content_capture: full` 是默认值。它在每个 `chat` span 上写入完整提示词和完整回复，每种属性约定各一份。每一轮工具调用都会重复提示词前缀，因此存储量随对话长度的平方增长。在此模式下，导出批降为每个请求 64 个 span。使用 `preview`（1,200 字符的预览）或 `off` 可减少存储。有些后端会不报错地丢弃过大的 span；请检查它们的限制。见[对话采集](/configuration/conversation-capture)。

插件读取 Hermes 的原始 `request_messages`，因此采集到的消息是完整的。`...[truncated N chars]` 标记表示载荷只来自 Hermes 经过清理的副本，而 Hermes 会对该副本设上限。

## Langfuse 需要两个密钥 {#langfuse-needs-both-keys}

Basic Auth 请求头需要公钥和私钥。只有其中一个的 `backends:` 条目会被跳过并记录警告。在环境变量模式下，Langfuse 被跳过且不记录警告，并尝试下一个后端。

## gRPC 仅用于 `type: otlp` {#grpc-only-on-type-otlp}

默认情况下，每个后端都使用基于 HTTP 的 protobuf OTLP。`protocol: grpc` 只在通用的 `type: otlp` 条目上有效；其他类型带上它会被跳过并记录警告。`headers_helper` 只能通过 HTTP 工作。见 [gRPC 和 TLS](/backends/otlp#grpc-and-tls)。

## 一个会话包含多个 trace {#a-session-is-a-group-of-traces-not-one-trace}

在默认的 `trace_scope: turn` 下，每个轮次是一个单独的 trace（链路追踪）。一个会话的各轮次共享 `session.id` 和 `gen_ai.conversation.id`。span 只在结束时导出，而网关会话可能持续数小时，因此贯穿整个会话的根 span 会很晚才到达。`trace_scope: session` 使每个会话一个 trace；会话 span 在会话结束或 `session_idle_timeout_ms` 之后导出。见 [trace 范围](/architecture/span-hierarchy#trace-scope)。

`hermes.turn.number` 按进程计数。会话中途重启的网关会从 1 重新开始。恢复的会话（`hermes -r`）统计 Hermes 传入的用户提示词；压缩之后，该数可能低于实际数。

## 网关停止时会丢失空闲会话的 span {#a-stopped-gateway-loses-an-idle-session-span}

使用 `trace_scope: session` 时，会话 span 在轮次之间保持打开。如果网关在会话空闲时停止，这个 span 永远不会被导出。它的各个轮次仍会导出，位于同一个 trace 中，但其父级永远不会到达。网关的正常停止（SIGTERM、`hermes gateway stop`）只对有轮次正在进行的会话运行 `on_session_finalize`，随后通过 `os._exit` 退出，而这会跳过插件的 `atexit` 关闭流程。只有在会话结束、超过 `session_idle_timeout_ms`，或进程正常退出时，这个 span 才会结束并被导出。默认的 `trace_scope: turn` 不受影响。2026-12-14 的测量（Hermes 检出 0d1146454c1）：在对等测试的 `session` 变体中，gateway-two-turns 的两个轮次在同一个 trace 中，但没有会话 span，因此 `tree.depth_match` 和 `tree.span_count_per_turn` 失败（[NeMo Relay 指南](/guides/nemo-relay#results)）。

## 插件重新加载会拆分正在运行的轮次 {#a-plugin-reload-splits-a-running-turn}

当 Hermes 安装、启用或更新任何插件时，它会在该进程中卸载并重新导入所有插件。Hermes 默认每天自动更新一次插件。如果此时有轮次正在运行，hermes-otel 会以 `hermes.span.ended_by=sweep` 和 `hermes.span.sweep_reason=shutdown` 结束其未结束的 span，该轮次的其余部分会被记录为新的 trace。数据没有丢失，但这一个轮次不再是一棵完整的树。重新加载之后开始的轮次是完整的。2026-12-17 在 Hermes 1.0.6 上观察到：Hermes 在一个委派轮次进行中更新了另一个插件。1.x 的行为相同。

## 未结束的 span 保存在内存中 {#open-spans-live-in-memory}

未结束的 span 保存在内存中。如果 Hermes 崩溃，处于打开状态或已排队但尚未导出的 span 会丢失。在下一个轮次，[孤立 span 清扫](/architecture/orphan-sweep)会以 `hermes.turn.final_status=timed_out` 关闭过期的根 span。

## 子智能体只在同一进程中嵌套 {#sub-agents-nest-only-in-the-same-process}

Hermes 在同一进程中运行委派的子智能体，因此子智能体的会话 span 嵌套在父轮次之下。如果子智能体在另一个进程中运行，它的根 span 会得到一个指向委派 span 的 span link 以及 `hermes.subagent.parent_session_id`，并成为单独的 trace。trace context 不跨进程传播。

## 向使用网关的 CLI 传入图像 {#an-image-passed-to-a-cli-that-uses-the-gateway}

较新的 Hermes 版本在网关进程中运行 `hermes chat` 的轮次。使用 `hermes chat --image` 且聊天模型不能读取图像时，由 CLI 进程描述图像，由网关进程运行轮次。Hermes 在两者之间不传递任何能指明轮次的信息，因此该描述是一个没有会话 id 的独立 trace。通过 Hermes Desktop 或消息平台发送的图像、聊天模型自己读取的图像以及工具打开的图像都在轮次的 trace 中。在 Hermes 1.1.3 上观察到。

## 委派 span 可能比其轮次存活更久 {#delegation-spans-can-outlive-their-turn}

对于后台 `delegate_task`，Hermes 在父轮次结束之后才触发 `subagent_stop`。子智能体 span 因此在父轮次之后结束；这是它的真实时长。没有 stop 的委派会在 `subagent_span_ttl_ms`（24 小时）后以 `hermes.subagent.swept=true` 关闭。超时时，`subagent_stop` 不携带 Hermes 的 `timeout_phase` 或 `last_event_age`，因此 span 上只有 `hermes.subagent.status=timeout`。

## 看板 trace 有两个边界问题 {#kanban-traces-have-two-edges}

一张卡片的一次运行是一个 trace：工作进程通过 `TRACEPARENT` 加入调度器的 `kanban.claim`。

- **环境变量窗口。** 插件在认领和启动之间的几毫秒内，把 `TRACEPARENT` 设置在调度器的环境中。在网关中，这个窗口内由并发聊天启动的命令会继承它。
- **迟到的事件。** 工作进程的运行时间可能超过后端的 trace 组装窗口（Tempo、Jaeger）。一次性的 `hermes kanban dispatch` 退出时会忘记认领，因此之后的 `kanban.worker_exit` 自成一个 trace，通过 `hermes.kanban.task_id` 和 `run_id` 关联。用 `kill -9` 杀死的工作进程永远不会导出其根 span。

## 失败的轮次关闭得晚 {#failed-turns-close-late}

失败的提供方调用通过 `api_request_error` 钩子以 `ERROR` 结束其 `chat` span。当一个轮次的每次尝试都失败时，Hermes 跳过 `on_session_end`。根 span 随后由 finalize、清扫或下一个轮次以 `failed` 关闭。在没有下一条消息的网关中，这最多可能需要 `root_span_ttl_ms`（10 分钟）。

只有 API 失败是 `ERROR`。工具的 `timeout` 和 `blocked` 结果保持 `OK`，因此不会抬高错误率。

## 提供商 SDK 内部的重试不可见 {#retries-inside-the-provider-sdk-are-not-visible}

提供商的 SDK 可能自行重试失败的请求，例如在收到 502 之后。Hermes 把整个过程报告为一次调用，因此 trace 只显示一个没有错误的 `chat` span，其时长包含失败的那次尝试。Hermes 自己发起的重试各有自己的 span。

## 采样是头部采样 {#sampling-is-head-based}

`ParentBased(TraceIdRatioBased(rate))` 在根 span 处决定。没有尾部采样。要保留出错或慢的 trace，请运行带 `tail_sampling` 处理器的 [OpenTelemetry Collector](https://opentelemetry.io/docs/collector/)。见[采样](/configuration/sampling)。

## Weave 只接收 trace {#weave-takes-traces-only}

`weave` 类型默认只发送 trace；Weave 的 OTLP 端点接收 trace。需要指标或日志时，请添加第二个后端。Weave 的项目由资源属性设置，因此一个 Hermes 进程写入一个 Weave 项目。见 [Weave](/backends/weave)。

## 日志要么精确归属，要么不归属 {#logs-are-attributed-exactly-or-not-at-all}

一行日志只从精确的来源获得 trace 和 span id：当前 span、Hermes 的线程级会话标签，或唯一一个有轮次正在进行的会话。繁忙网关中来自工具和日常维护线程的行保持未归属，而不是归属到错误的用户。`hermes.log.attribution` 说明采用了哪个来源。见[日志](/configuration/logs#where-the-ids-come-from)。

## 脱敏覆盖密钥，不覆盖个人数据 {#redaction-covers-secrets-not-personal-data}

日志和本地存储的行会对凭据、认证请求头、URL 用户信息和 vault 值脱敏。姓名、电子邮件地址和其他个人数据不会被识别。这些请使用 `content_capture` 或 Collector 处理器。遮盖后的值保留首尾，因此泄露的密钥仍可被识别。见[隐私](/configuration/privacy)。

## 调试日志不轮转 {#the-debug-log-does-not-rotate}

`HERMES_OTEL_DEBUG=true` 向 `$HERMES_HOME/plugins/hermes_otel/debug.log` 追加内容，没有大小上限。调试结束后请关闭它，或自行轮转。

## 指标标签是低基数的 {#metric-labels-are-low-cardinality}

指标从不携带用户 id、会话 id 或工具参数。开放取值的标签在超过 `metrics_label_limit` 个值后归入 `other`。按会话分析请使用 trace。见[指标](/reference/metrics)。

## 主机指标是采样得到的 {#host-metrics-are-sampled}

- 每个工具的 GPU 数值（`hermes.tool.gpu.utilization.*`）是工具运行期间整个主机的 GPU 负载，不是工具自身的用量。CPU 是 Hermes 进程树的，可以归属。
- 运行时间短于一个采样间隔的工具不会获得主机属性。调低 `host_metrics_interval_ms` 以覆盖它。
- Hermes 进程树之外的模型服务器计为主机负载，而不是进程负载。
- 没有 GPU SDK 时（以及在 macOS 上）没有 GPU 序列。

见[主机与 GPU 指标](/configuration/host-metrics)。

## 费用是 Hermes 的估算 {#cost-is-hermess-estimate-and-only-when-hermes-has-a-price}

插件没有价格表。费用来自 Hermes 的 `estimate_usage_cost`，因此与 Hermes 显示的一致。

- 对于价格表或 models API 给出的价格，`hermes.cost.status` 为 `estimated`；只有当提供方报告实际收费时才为 `actual`。
- 未知模型（`unknown`）或订阅路线（`included`）没有费用，也没有指标数据点，从不记为 `$0`。同时包含已计价和未计价调用的轮次为 `partial`，没有总额。
- 对于只向已认证请求公布价格的端点，插件使用匹配的 `providers:` 条目上 `key_env` 指定的密钥。该密钥只发往那个端点，且从不被记录。存放在其他任何地方的密钥都不会被使用。见[隐私](/configuration/privacy#provider-keys)。
- 辅助调用在它们自己的 span 上计价，并在根 span 上汇总为 `hermes.turn.auxiliary.*`，与轮次总额并列。

## Python 3.10 或更高版本 {#python-310-or-later}

插件需要 Python 3.10 或更高版本。
