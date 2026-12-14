---
sidebar_position: 11
title: "配置档、多路复用网关和 A2A"
description: "在多个 Hermes 配置档（profile）中运行 hermes-otel：按配置档安装和设置、多路复用网关如何处理每个配置档的遥测、hermes.profile 属性和标签，以及转发到另一个配置档的 A2A 轮次如何获得配置。"
---

# 配置档、多路复用网关和 A2A {#profiles-multiplexed-gateways-and-a2a}

Hermes **配置档（profile）**是一个拥有自己 home（位于 `~/.hermes/profiles/<name>`）的智能体：有自己的配置、技能、插件和历史。默认配置档就是 `~/.hermes` 本身。**多路复用网关**在一个进程中服务所有配置档。

## 为每个配置档安装插件 {#install-the-plugin-per-profile}

Hermes 在每个配置档的 home 中查找插件。没有安装并启用该插件的配置档没有遥测，也不会有任何警告。

```bash
hermes -p <name> plugins install hermes_otel        # 从插件目录安装，或用 briancaffey/hermes-otel/hermes_otel
hermes -p <name> plugins enable hermes_otel
```

`hermes -p <name> plugins list` 显示一个配置档拥有哪些插件。不带 `-p` 时，`hermes plugins …` 作用于默认配置档。

## 设置按配置档区分 {#settings-are-per-profile}

插件从其配置档的 home 读取配置：先 `HERMES_OTEL_CONFIG`，再 `<home>/hermes_otel.yaml`，然后是插件目录中的旧副本。环境变量来自该配置档的 `.env`。

- 在每个配置档的 home 中放一个 `hermes_otel.yaml`（或在 `.env` 中设置 `OTEL_*` 变量）。两者都没有时，该配置档不导出任何内容，只保留其本地存储。
- 多个配置档共享一个后端时，给每个配置档设置各自的 `project_name`。`hermes.profile` 属性也能区分它们。
- [本地存储](/configuration/local-store)和调试日志位于配置档的 home 中：`<home>/hermes_otel_local.db`、`<home>/plugins/hermes_otel/debug.log`。

[技能的 `otel.py`](/skill) 读取同一个 home。`otel.py status` 打印它解析出的 home 和配置档；`--db` 让它指向另一个配置档的存储。

## 多路复用网关 {#multiplexed-gateways}

开启 `gateway.multiplex_profiles` 后，Hermes 在同一个网关进程中**为每个配置档**注册一次插件。一个轮次的钩子发给消息被路由到的那个配置档的注册实例。每个配置档有自己的 tracer：

- 自己的 `hermes_otel.yaml`、本地存储、调试日志和后端，开启 [`service_name_from_profile`](#one-service-per-profile) 时还有自己的 `service.name`；
- 每个会话 span、`hermes.turn`、轮次摘要和指标上都带有该配置档的名称；
- 不共享 tracer、队列或存储。一个配置档的导出失败不会影响另一个。

每个配置档一个网关时（`multiplex_profiles: false`，或 `hermes -p <name> gateway run`），每个配置档是单独的进程，本来就是隔离的。

## `hermes.profile` 属性和标签 {#the-hermesprofile-attribute-and-label}

| 位置 | 键 | 值 |
|---|---|---|
| 会话 span 和 `hermes.turn`，在开始和结束时 | `hermes.profile` | `default`、配置档的 id（`coder`、`research-2`），或 home 不在 `~/.hermes/profiles/` 下时为 `custom` |
| 资源（每个 span、指标和日志） | `hermes.profile` | 同上 |
| 每个指标 | `profile` 标签 | 同上 |

名称即 `hermes profile list` 显示的名称（`hermes_cli.profiles.get_active_profile_name`）。每个插件实例只有一个值，因此不增加基数。

按它过滤：在 Phoenix 中对 span 用 `hermes.profile = "coder"`；在 Prometheus 风格的后端中对指标用 `profile="coder"`。`otel.py traces --text coder` 在本地存储中匹配它。

## 每个配置档一个服务 {#one-service-per-profile}

默认情况下，每个配置档都以 `service.name = hermes-agent` 导出，因此服务拓扑图中整个集群只显示一个节点。要把每个命名配置档显示为单独的服务，在每个配置档的 `hermes_otel.yaml` 中设置（或 `HERMES_OTEL_SERVICE_NAME_FROM_PROFILE=true`）：

```yaml
service_name_from_profile: true
```

| 配置档 | `service.name` | `service.namespace` |
|---|---|---|
| 关闭（默认），任意配置档 | `hermes-agent` | 不设置 |
| 开启，命名配置档（`coder`） | `coder` | `hermes-agent` |
| 开启，`default` 或 `custom` | `hermes-agent` | 不设置 |

- `service.name` 取第一个已设置的值：`resource_attributes.service.name`，然后 `OTEL_SERVICE_NAME`，然后 `service_name` / `HERMES_OTEL_SERVICE_NAME`，然后配置档名称，然后 `hermes-agent`。设置了 `OTEL_SERVICE_NAME` 或 `service_name` 时不设置 namespace。使用 `resource_attributes` 时，除非也在那里设置，否则 namespace 保持 `hermes-agent`。
- `service.instance.id` 仍是每个进程一个。
- 只有在此模式下才设置 namespace。Prometheus 风格的后端会把它并入 `job` 标签（`hermes-agent/coder`），因此始终设置会让已有序列改名。
- Hermes Desktop 和 Web 仪表盘按你正在查看的配置档的服务查询后端（`?profile=coder` 查询 `coder`）。也要为该配置档设置此选项。后端条目自己的 `service_name` 仍会固定为一个服务。
- 按 `service.name = "hermes-agent"` 过滤的已保存查询需要改用配置档名称，或用 `service.namespace = "hermes-agent"` 查看整个集群。

另外，轮次根 span 的 `gen_ai.agent.name` 是当前的命名配置档（`coder`），而不是 `hermes-agent`，因此 GenAI 智能体视图（Weave 的 Agents 标签页、Azure 的 Agents 视图）可以区分不同智能体。默认和 custom 配置档保留 `hermes-agent`。宿主传入的 `agent_name` 优先。

## A2A：转发到另一个配置档的轮次 {#a2a-turns-forwarded-to-another-profile}

[A2A 平台](https://github.com/NousResearch/hermes-agent/tree/main/plugins/platforms/a2a)可以把入站任务路由到命名配置档。Hermes 在目标配置档的 home 下以**新进程**运行该轮次（`hermes chat --source a2a`）。

- 目标配置档的插件用目标的设置追踪该轮次。只存在于默认配置档 `.env` 中的变量不会带过去。
- 这是一个新的 trace（链路追踪）。要把它链接到调用方的 `execute_tool a2a_call` span，调用上需要一个 `traceparent`，而 Hermes 尚未向插件提供它。请按时间和 `hermes.profile` 关联。

由默认配置档在运行中的网关里处理的任务照常追踪，带有 `hermes.platform = a2a`。

## 检查一个配置档 {#checking-a-profile}

```bash
hermes -p <name> plugins list                       # 插件存在且已启用？
hermes -p <name> -z "say hi"                        # 一个轮次
python3 ~/.hermes/profiles/<name>/plugins/hermes_otel/skills/observability/scripts/otel.py status
python3 ~/.hermes/profiles/<name>/plugins/hermes_otel/skills/observability/scripts/otel.py trace last --attrs | grep hermes.profile
```

`status` 列出解析出的 home、配置档和后端。`trace last --attrs` 显示根 span 上的 `hermes.profile`。
