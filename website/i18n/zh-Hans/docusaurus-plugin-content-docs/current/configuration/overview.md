---
sidebar_position: 5
title: "概览"
description: "如何配置 hermes-otel：配置文件、环境变量，以及修改何时生效。"
---

# 配置概览 {#configuration-overview}

hermes-otel 读取两个来源：

1. **环境变量。** 选择一个后端、存放密钥，并覆盖任意标量设置（`HERMES_OTEL_*`）。
2. **配置文件** `hermes_otel.yaml`。决定遥测的内容，并列出多个后端。

两者都是可选的。什么都不设置时，插件只写入[本地存储](/configuration/local-store)。设置一个后端变量（例如 `OTEL_PHOENIX_ENDPOINT`）即可导出。

环境变量优先于文件，文件优先于默认值。详见[环境变量](/configuration/environment-variables)。

## 配置文件的位置 {#where-the-config-file-lives}

插件按以下顺序检查三个位置：

| 顺序 | 位置 | 说明 |
|---|---|---|
| 1 | `$HERMES_OTEL_CONFIG` | 显式路径。即使文件不存在也会使用，因此拼写错误会被报告。 |
| 2 | `$HERMES_HOME/hermes_otel.yaml` | **推荐。** 升级后仍保留。`$HERMES_HOME` 默认为 `~/.hermes`。 |
| 3 | `$HERMES_HOME/plugins/hermes_otel/config.yaml` | 仍会读取，但**每次重新安装都会删除它**，因为重新安装会替换插件目录。见[升级](/getting-started/installation#upgrading)。 |

如果 2 和 3 同时存在，以 2 为准，插件会记录一条警告。

仓库附带一个带注释的模板 `config.yaml.example`：

```bash
curl -o ~/.hermes/hermes_otel.yaml \
  https://raw.githubusercontent.com/briancaffey/hermes-otel/main/config.yaml.example
```

在字符串值中，`${VAR}` 会在文件加载时替换为该环境变量的值。未设置的变量保持为字面文本，并记录一条警告。

该文件需要 `PyYAML`。Hermes 会随插件的其他依赖一起安装它（`hermes plugins enable hermes_otel`）。如果缺少 PyYAML 或 YAML 格式错误，插件记录一条警告，并使用环境变量和默认值。它不会让 Hermes 崩溃。

## 一个后端还是多个 {#one-backend-or-several}

| 方式 | 设置 | 行为 |
|---|---|---|
| 环境变量 | 一个后端的变量 | 如果设置了多个后端，以 `ENV_PRIORITY`（`hermes_otel/backend_specs.py`）中排在最前的为准：LangSmith 第一，Phoenix 最后。 |
| 文件 | `backends:` 列表 | 跳过环境变量检测。无效条目被跳过并记录警告。如果所有条目都在启动时失败（例如缺少端点），插件只写入本地存储（除非本地存储已关闭）。如果所有条目都在加载文件时被丢弃（例如缺少 `type`），则像没有该列表一样运行环境变量检测。见[配置 schema](/reference/config-schema#backends-entries)。见[多后端](/backends/multi-backend)。 |

每个目的地还可以只读、只写或读写。见[读写模式](/configuration/read-write-modes)。

## 在哪里找到某项设置 {#where-to-find-a-setting}

| 我想要… | 参见 |
|---|---|
| 选择后端 | [后端概览](/backends/overview) |
| 发送到多个后端 | [多后端](/backends/multi-backend) |
| 对 trace 采样 | [采样](/configuration/sampling) |
| 隐藏或脱敏内容 | [隐私](/configuration/privacy) |
| 采集完整对话 | [对话采集](/configuration/conversation-capture) |
| 导出日志 | [日志](/configuration/logs) |
| 调整批量导出 | [批量导出](/configuration/batch-export) |
| 查看所有字段 | [配置 schema](/reference/config-schema) |
| 查看所有环境变量 | [环境变量参考](/reference/env-vars) |

## 修改何时生效 {#when-a-change-takes-effect}

Hermes 加载插件时，插件读取其配置：在每个 `hermes` 进程启动时，以及 Hermes 重新加载插件时。编辑之前启动的网关会保留旧值，直到重启或重新加载。

重新加载时，插件比较已解析配置的**指纹**：对文件、`HERMES_OTEL_*` 覆盖项和默认值计算的 SHA-256，忽略键顺序，密钥先做哈希。

- 指纹相同：什么都不变。导出器继续运行。
- 指纹不同：插件刷新并关闭旧管道，然后构建新管道。它记录两个短指纹，例如 `config changed (0a1b2c3d4e5f → 9f8e7d6c5b4a)`。仍未结束的 span 以 `hermes.span.ended_by=sweep` 结束，并由旧管道导出。

Hermes Desktop 的 About 视图显示短指纹，因此你可以确认网关运行的是哪份配置。通过 `<field>_env` 变量读取的凭据不计入指纹；计入的是变量名。

## 不卸载而关闭插件 {#turn-the-plugin-off-without-uninstalling}

```bash
export HERMES_OTEL_ENABLED=false
```

或在配置文件中：

```yaml
enabled: false
```

插件记录 `Disabled via config (enabled=false)`。它不构建管道，也不注册钩子。改回 `true` 后需重启 Hermes。
