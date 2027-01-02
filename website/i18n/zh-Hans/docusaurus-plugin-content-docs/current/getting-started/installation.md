---
sidebar_position: 1
title: "安装"
description: "从 Hermes 插件目录、本仓库或通过 pip 安装 hermes-otel，启用、升级，并确认已加载。"
---

# 安装

插件由两部分组成：

1. **插件文件**，位于 `~/.hermes/plugins/hermes_otel/`。Hermes 通过 `plugin.yaml` 找到它们。
2. **Python 依赖**，必须能在 Hermes venv 中导入。Hermes 0.21 及以上版本会根据 `plugin.yaml` 中的 `python_dependencies` 自动安装，版本按 Hermes 自身的 lock 文件固定，并在每次 `hermes update` 后重新安装。

## 哪些数据会离开你的机器 {#what-leaves-your-machine}

span 数据（包括提示词、工具参数和工具输出）只发送到你配置的后端。默认记录完整文本（`content_capture: full`）；`preview` 截断为 1200 个字符，`off` 不记录任何内容（[隐私](/configuration/privacy)）。未配置后端时，插件只写入 `$HERMES_HOME` 下的[本地存储](/configuration/local-store)，不发送任何数据。

安装到 Hermes venv 中的包有 `opentelemetry-api`、`opentelemetry-sdk`、`opentelemetry-exporter-otlp-proto-http`、`opentelemetry-exporter-otlp-proto-grpc`、`opentelemetry-instrumentation-logging`（及其基础包 `opentelemetry-instrumentation`）和 PyYAML。

## 从插件目录安装 {#from-the-plugin-catalog}

```bash
hermes plugins install hermes_otel
hermes plugins enable hermes_otel
```

插件目录中的名称、清单中的名称、安装目录和启用时使用的 id 都是 `hermes_otel`。只有 GitHub 仓库名写作 `hermes-otel`。`hermes plugins list` 将从插件目录安装的插件显示为 `catalog:community@<sha>`；插件目录固定的版本可能落后于最新发布。

## 从本仓库安装 {#from-this-repository}

运行最新的 `main`：

```bash
hermes plugins install briancaffey/hermes-otel/hermes_otel --enable
```

末尾的 `/hermes_otel` 是仓库中的插件包。Hermes 只安装这个目录：Python 模块、`plugin.yaml`、内置技能、Desktop 页面和 Web 仪表盘标签页。文档、测试和 Compose 栈留在仓库中，因此 Hermes 对插件目录树的安全扫描不会看到它们。

## 已安装不等于已启用 {#installed-is-not-enabled}

插件只有在启用后才会加载（`--enable`，或 `hermes plugins enable hermes_otel`）。正在运行的网关在重启后加载它。要在 Hermes Desktop 中看到它，还需[打开它的 Desktop 页面](/desktop#turn-it-on)。

## 手动安装依赖 {#manual-dependency-install}

在以下情况下 Hermes 不会改动 venv：使用 `--no-deps` 安装、设置了 `security.allow_lazy_installs: false`，或 Hermes 版本低于 0.21。此时请自行安装依赖：

```bash
<hermes venv>/bin/pip install -r ~/.hermes/plugins/hermes_otel/requirements.txt
```

## 升级 {#upgrading}

| 安装来源 | 升级方式 |
|---|---|
| 插件目录 | `hermes plugins update hermes_otel`。只有插件目录固定的版本变化时才会更新。 |
| 仓库 | `hermes plugins install briancaffey/hermes-otel/hermes_otel --force`，然后 `hermes plugins enable hermes_otel`（`--force` 重装后插件处于禁用状态）。`hermes plugins update` 不支持从仓库安装的插件。 |
| pip | 修改固定的版本（或归档 URL 中的发布版本），然后重新构建镜像。 |

:::warning 重装会替换插件目录
你放在 `~/.hermes/plugins/hermes_otel/` 中的任何文件都会被删除。插件本身只在其中写入 `debug.log`（开启 `HERMES_OTEL_DEBUG` 时），因此重新安装也会删除调试日志。配置文件是 `$HERMES_HOME/hermes_otel.yaml`，本地存储是 `$HERMES_HOME/hermes_otel_local.db`。如果插件目录中还有旧的 `config.yaml`，请先移出：

```bash
mv ~/.hermes/plugins/hermes_otel/config.yaml ~/.hermes/hermes_otel.yaml
```
:::

从仓库根目录安装的插件（`briancaffey/hermes-otel`，不带 `/hermes_otel`）无法原地升级。请先移除，再从子目录重新安装。

从 1.x 升级到 2.0 会改变 span 名称和配置键：请先阅读[迁移到 2.0](/guides/migrating-to-2)。

## 从克隆的仓库安装 {#installing-from-a-clone}

开发时，以可编辑模式将包安装到 Hermes venv，并把插件目录链接到你的工作副本：

```bash
git clone https://github.com/briancaffey/hermes-otel.git ~/git/hermes-otel
<hermes venv>/bin/pip install -e ~/git/hermes-otel
ln -s ~/git/hermes-otel/hermes_otel ~/.hermes/plugins/hermes_otel
```

## 通过 pip 安装（PyPI、容器镜像） {#pip}

该包会注册到 Hermes 的 `hermes_agent.plugins` entry point 组。只要安装到 Hermes 的 Python 中，Hermes 就能找到它。这适用于根文件系统只读的镜像和内部 PyPI 镜像源。

从 PyPI 安装（装入 Hermes venv）：

```bash
<hermes venv>/bin/pip install "hermes-otel==2.4.0"
```

在镜像或 `requirements.txt` 中固定确切版本；如需按哈希固定，先解析一次哈希，再把该文件提交到你的仓库：

```bash
pip download --no-deps "hermes-otel==2.4.0" -d wheelhouse
pip hash wheelhouse/hermes_otel-2.4.0-*.whl   # 然后用 --require-hashes 和这些哈希行安装
```

官方 Hermes 镜像的 venv 中没有 pip 或 uv，因此需要复制 uv：

```dockerfile
FROM nousresearch/hermes-agent:v0.22.5
COPY --from=ghcr.io/astral-sh/uv:0.9.5 /uv /usr/local/bin/uv
RUN uv pip install --no-cache --python /opt/hermes/.venv/bin/python "hermes-otel==2.4.0"
```

从 2.4.0 起，每个发布版本都会通过 trusted publishing 以 sdist 和 wheel 的形式发布到 PyPI，并附带 PEP 740 attestation（[发布](/development/releasing#pypi)）。更早的版本请改为安装其 GitHub 发布归档：

```dockerfile
RUN uv pip install --no-cache --python /opt/hermes/.venv/bin/python \
      https://github.com/briancaffey/hermes-otel/archive/refs/tags/hermes-otel-v2.3.0.tar.gz
```

然后在 Hermes 的 `config.yaml` 中将 `hermes_otel` 加入 `plugins.enabled`，或运行一次 `hermes plugins enable hermes_otel`。`hermes plugins list` 显示来源为 `entrypoint`。

| 与目录安装的区别 | |
|---|---|
| 没有 Web 仪表盘标签页 | Hermes 只从插件目录读取仪表盘标签页。trace、指标和日志不受影响。 |
| 目录安装优先 | 如果 Hermes home 中存在 `plugins/hermes_otel/`，Hermes 加载该副本并忽略 entry point。 |
| 不在代码旁写入任何文件 | 配置、本地存储和调试日志都位于 `$HERMES_HOME` 下。 |

## 可选扩展 {#optional-extras}

| 扩展 | 安装 | 用途 |
|---|---|---|
| `pynvml`（NVIDIA）或 `amdsmi`（AMD，与你的 ROCm 版本匹配） | 安装到 Hermes venv。 | 为[主机指标](/configuration/host-metrics)提供 GPU 读数。CPU 读数只需要 `psutil`，它随 Hermes 一起提供。 |

## 要求 {#requirements}

- **Python 3.10 或更高版本**用于运行插件（CI 测试 3.10、3.11 和 3.13）。Hermes 自身的 venv 为 3.11 或更高版本。
- **Hermes Agent 0.21 或更高版本**（清单中的 `requires_hermes`）。更早的版本可能也能加载插件，但未经测试，并且需要手动安装依赖。
- **后端是可选的。** 没有后端时插件只写入本地存储。参见[后端](/backends/overview)。

## 验证安装 {#verifying-the-install}

插件启动时会打印一段横幅，例如配置了 Phoenix 时：

```text
[hermes-otel] ✓ Phoenix at http://localhost:6006/v1/traces (traces only)
[hermes-otel] ✓ content_capture=full — complete prompts and responses on every chat span (set content_capture: preview or off to reduce)
[hermes-otel] ✓ Local store active
[hermes-otel] ✓ Phoenix reachable at localhost:6006 (<n> ms)
[hermes-otel] Registered 35 hooks
```

可达性那一行来自后台线程，因此可能稍后出现。35 是 `plugin.yaml` 声明的全部钩子数量。`logs.events.stream_chunks: true` 会再加上 `on_stream_delta`（36 个）。如果某个 Hermes 版本不认识某个钩子名称，注册的数量会更少。

如果看到 `Registered 0 hooks` 或没有横幅：

- 检查 `hermes plugins list` 是否显示 `hermes_otel` 已启用。
- 检查 SDK 能否导入：`<hermes venv>/bin/python -c "import opentelemetry.sdk"`。缺少 SDK 时会记录 `✗ OpenTelemetry packages not available`。
- 打开[调试日志](/development/debug-logging)。

## 卸载 {#uninstalling}

```bash
hermes plugins remove hermes_otel
```

OpenTelemetry 包会留在 Hermes venv 中；如果没有其他程序使用，可用 `pip uninstall` 删除。要保留插件但停止它，运行 `hermes plugins disable hermes_otel` 或设置 `HERMES_OTEL_ENABLED=false`。
