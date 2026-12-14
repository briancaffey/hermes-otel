---
sidebar_position: 2
title: "快速开始"
description: "安装 hermes-otel，在 Hermes Desktop 中查看第一个 Hermes trace，然后将其发送到本地 Phoenix。"
---

# 快速开始

安装插件，运行一个 Hermes 轮次，然后在 Hermes Desktop 中打开它的 trace（链路追踪）。这一步不需要后端。之后再把同样的 trace 发送到本地 [Phoenix](https://github.com/Arize-ai/phoenix)。

## 1. 安装插件 {#1-install-the-plugin}

```bash
hermes plugins install hermes_otel
hermes plugins enable hermes_otel
```

Hermes 会把 `opentelemetry-*` 包安装到它自己的 venv 中。其他安装方式见[安装](/getting-started/installation)。

## 2. 运行一个轮次 {#2-run-one-turn}

重启网关以加载插件。然后给 Hermes 发送一条会用到工具的消息，例如“list the files in my home directory”：

```bash
hermes
```

插件会打印启动横幅。未配置后端时，横幅包含：

```text
[hermes-otel] ✓ Local store active
[hermes-otel] Registered 35 hooks
```

钩子数量取决于 Hermes 版本（[验证安装](/getting-started/installation#verifying-the-install)）。

## 3. 在 Hermes Desktop 中打开 trace {#3-open-the-trace-in-hermes-desktop}

1. 在 Hermes Desktop 中打开 **Settings → Plugins**，打开 **OpenTelemetry**。
2. 在导航中打开 **OpenTelemetry**（<kbd>Cmd/Ctrl</kbd>+<kbd>Alt</kbd>+<kbd>O</kbd>）。
3. 在 **Live** 或 **Traces** 中打开该轮次。

数据来自[本地存储](/configuration/local-store)，即 Hermes home 中的一个 SQLite 文件。各个视图的说明见 [Hermes Desktop](/desktop)。

![在 Desktop trace 检查器中选中的一个 terminal 工具调用](/img/desktop/trace-tool.png)

trace 的结构如下：

```text
invoke_agent hermes.session
└── hermes.turn
    ├── hermes.logical_llm_call
    │   └── chat <model>          模型请求运行一条命令
    ├── execute_tool terminal     命令运行
    └── hermes.logical_llm_call
        └── chat <model>          模型读取结果并回答
```

[span 树](/architecture/span-hierarchy)解释了每个 span。

## 4. 将 trace 发送到 Phoenix {#4-send-traces-to-phoenix}

启动 Phoenix。Compose 文件在仓库中，不在已安装的插件中：

```bash
mkdir -p ~/hermes-otel-backends && cd ~/hermes-otel-backends
curl -fsSLO https://raw.githubusercontent.com/briancaffey/hermes-otel/main/docker-compose/phoenix/docker-compose.yaml
docker compose -f docker-compose.yaml up -d
```

在 `~/.hermes/.env` 中添加两行：

```bash
OTEL_PHOENIX_ENDPOINT=http://localhost:6006/v1/traces
OTEL_PROJECT_NAME=hermes-agent
```

一个 endpoint 变量选择一个后端。要使用多个后端，请在 `~/.hermes/hermes_otel.yaml` 中使用 `backends:` 列表（[多后端](/backends/multi-backend)）。

重启网关并再运行一个轮次。横幅现在显示：

```text
[hermes-otel] ✓ Phoenix at http://localhost:6006/v1/traces (traces only)
[hermes-otel] ✓ Phoenix reachable at localhost:6006 (<n> ms)
```

如果显示 `Phoenix unreachable`，说明容器尚未启动完成。打开 http://localhost:6006 并选择 `hermes-agent` 项目。Phoenix 现在也会出现在 Desktop 的数据源选择器中。

## 下一步 {#next}

- [后端](/backends/overview)：选择其他目的地。
- [内容采集](/configuration/conversation-capture)和[隐私](/configuration/privacy)：记录哪些文本。
- [配置](/configuration/overview)：配置文件。

:::info 什么都没看到？
在 `~/.hermes/.env` 中设置 `HERMES_OTEL_DEBUG=true`（Hermes 加载该文件时会覆盖 shell 中的值），然后查看 `~/.hermes/plugins/hermes_otel/debug.log`。参见[调试日志](/development/debug-logging)。
:::
