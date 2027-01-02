---
sidebar_position: 2
title: "Hermes Desktop"
description: "Hermes Desktop 中的 OpenTelemetry 页面：实时轮次、带瀑布图检查器的 trace 搜索、会话、指标、日志、设置和版本，以及每个聊天旁的遥测面板。"
---

# Hermes Desktop

Hermes Desktop 是 hermes-otel 的主要界面。插件在应用中添加一个 **OpenTelemetry** 页面。该页面读取[本地存储](/configuration/local-store)或已配置的后端，跟随应用的主题，并在每个聊天旁添加一个遥测面板。Hermes 已弃用它的 Web 仪表盘；在仍运行该仪表盘的地方，插件的 [Web 仪表盘标签页](/dashboard)依然可用。

![Hermes Desktop 中的 Traces 列表](/img/desktop/traces-list.png)

## 打开它 {#turn-it-on}

Desktop 部分随插件一起提供（`hermes_otel/desktop/plugin.js`），无需额外下载。

1. [安装并启用插件](/getting-started/installation)，然后重启网关，以挂载插件的 API 路由。
2. 在 Hermes Desktop 中打开 **Settings → Plugins**，找到 **OpenTelemetry** 并打开它。如果安装插件时应用正开着，请先点击 **Rescan**，或在命令面板中运行 **Reload desktop plugins**。

应用的导航中会出现 **OpenTelemetry** 条目。在任何位置按 <kbd>Cmd/Ctrl</kbd>+<kbd>Alt</kbd>+<kbd>O</kbd> 都能打开它；你可以在应用的键盘设置中重新绑定该快捷键。

无需其他配置。未配置后端时，页面读取本地存储。

## 视图 {#the-views}

页头包含数据源选择器、一个停止所有刷新的暂停按钮、一个刷新按钮，以及指向插件设置的链接。

**智能体标签。** 标题旁边显示页面正在读取哪个智能体的遥测数据，并带有它的头像：`This device · Hermes`，或已连接机器上的智能体，如 `hermes.lan · director`。和所有 Desktop 插件一样，页面读取当前聚焦聊天所属的智能体，所以打开另一个智能体的聊天时标签会随之变化。要让页面停留在某个智能体上，见[选择智能体](#choosing-the-agent)。

**时间范围。** 视图标签右端的一个按钮（初始为 `Last 1h`）设置范围。它的菜单按单位列出常用窗口，从 5 分钟到 90 天，也接受以数量和单位输入的任意长度（`90 minutes`、`10 days`，最长一年）。按钮两侧的放大镜切换到下一个更窄或更宽的窗口，菜单会显示窗口的起始时间。该选择为 Live、Traces、Sessions、Metrics 和 Logs 设置范围。在视图之间切换以及重启后它保持不变。Metrics 还会显示与该范围对应的桶大小。需要更宽范围的链接（例如较早会话的日志行）会为整个页面加宽范围。

**数据源选择器。** 它列出 `Local store`，以及每个具有[查询适配器](/reference/query-api#which-backends-can-the-views-query)且[模式](/configuration/read-write-modes)允许读取的已配置后端。模式不是 `read_write` 的目的地会带有模式标记。图中的 `relay-phoenix` 是一个 `read_only` 条目，读取 NeMo Relay 的 Phoenix 项目。

![数据源选择器，包含本地存储、一个读写 Phoenix 条目和一个只读 Phoenix 条目](/img/desktop/source-picker.png)

| 视图 | 显示内容 |
|---|---|
| **Live** | 最近一小时：费用、token、轮次、span、错误、随时间变化的活动、按类型统计的 span，以及最新的轮次（包括仍在运行的轮次）。 |
| **Traces** | 每个轮次一行，包含模型、span 数量、token 和距今时间。筛选条件：状态、类型、工具、模型、会话、最短耗时、自由文本；在后端上还可使用其查询语言、服务和仅根 span。筛选在输入时即时生效。新轮次不会让你正在阅读的页面移位。 |
| **Sessions** | 每个会话一行，包含轮次、工具调用、token、费用、墙钟时间和错误。打开会话会显示其轮次，最早的在前。 |
| **Metrics** | 插件各项指标的仪表盘，时间范围从 15 分钟到 30 天；还有一个可按任意属性分组查看单个指标的浏览器。 |
| **Logs** | 日志行和事件，可按级别、logger、会话、trace 和文本筛选，提供跟随模式以及某一行前后的上下文。打开一行会显示其完整记录，并链接到对应的 trace 和会话。 |
| **Setup** | 每个当前生效的设置及其来源（文件、环境变量或默认值），以及每个后端接收什么、视图能读回什么。只读。 |
| **About** | 来自运行中进程的插件、Hermes、OpenTelemetry SDK 和语义约定版本；模式；每个目的地及其模式、写入和读取的信号；正在使用的配置文件；文档链接。 |

![Live 视图](/img/desktop/live.png)

![Sessions 视图](/img/desktop/sessions.png)

![15 分钟范围的 Metrics 视图](/img/desktop/metrics.png)

![打开了一行的 Logs 视图](/img/desktop/logs.png)

![Setup 视图](/img/desktop/setup.png)

![About 视图](/img/desktop/about.png)

## trace 检查器 {#the-trace-inspector}

打开一个轮次后，它显示在列表旁边，分为三部分：

- **页头**：模型、token 和结果。**Turn details** 还会显示 token 拆分（输入、输出、推理、缓存）、费用、使用的工具，以及指向会话和该 trace 日志行的链接。委派任务的轮次会为每个智能体增加一个表格（参见[每个智能体的费用和 token](#cost-and-tokens-per-agent)）。
- **瀑布图**：时间轴上的 span 树，按 span 类型着色，并标出错误。你可以按名称筛选、只显示错误、折叠子树，并用方向键移动。
- **模型调用阶段**：报告了推理 token 的模型调用，其条形分为三段。细线是等待首个流式分块的时间，这是实测值。斜纹部分是思考，实心部分是回答；这两段是估算，即调用的其余时间按推理 token 与其他输出 token 的比例划分。悬停在条形上可查看数字。未报告推理 token 的调用保持普通条形。span 上方的图例还会显示每个状态的时间，为已划分的调用之和。
- **上下文**：span 之上的一条浅色线显示上下文在该轮次中的增长。它沿着按时间排列的行向下走，横向表示 token 数：越靠右上下文越大，可对照行下方的 token 坐标轴读取。在模型调用所在的行，线先移到该调用的输入 token 数，再倾斜到输入加输出（思考和回答）；两次调用之间垂直向下。线上只有该智能体自己的调用：辅助调用（聊天标题、图片描述、压缩时写的摘要）使用它自己的提示词，不在线上；委派的任务有自己的上下文，画成另一条虚线。上下文被压缩时，线在写出摘要的那一行以虚线向左退回到下一次调用收到的大小，并在那里标注，例如 `compacted 64.0k → 45.8k`（悬停可看详情）。如果上下文变小而 trace 中没有压缩记录，则标注 `context shrank`。调用的推理 token 不会回传，所以下一次输入可能略小于上一次的输入加输出。在一次重试的模型调用的两次尝试之间发出的辅助调用（通常是上下文溢出错误之后写的摘要）列在该调用之内、两次尝试之间，这样各行按事情发生的顺序排列。
- **选中的 span**：按 span 类型给出的摘要（模型调用的消息、工具调用的参数和结果、审批的结果），按命名空间分组的所有属性，span 期间记录的日志行，以及原始记录。

复杂值有三种查看方式，通过开关选择并会被记住：**Structured**（字段可折叠；字符串中的 Markdown、diff、文件内容、链接和 JSON 会按其格式渲染）、**JSON** 和 **Raw**。较长的值可能只记录预览（参见[内容采集](/configuration/conversation-capture)）；检查器会在被截断的字段末尾加上 `…`，并注明该值已被截断。

![在检查器中选中的一个 terminal 工具调用](/img/desktop/trace-tool.png)

![在检查器中选中的一个 chat span](/img/desktop/trace-chat.png)

- Hermes 自行运行的轮次（例如后台的记忆和技能回顾）标记为 **background**。
- 在后台启动的子智能体可能在其轮次结束后继续运行。瀑布图用虚线标出轮次的结束位置。
- 全屏按钮让 trace 占满整个窗口。按 Escape 恢复布局。面板大小会被记住。

下面的 trace 是一个委派了两个任务的轮次：共 35 个 span，其中两个是失败的工具调用。每个子智能体都有自己的 `invoke_agent hermes.session` 和自己的 `hermes.turn`。参见 [span 树](/architecture/span-hierarchy)。

![全屏打开的 35 个 span 的 trace，选中了一个子智能体会话](/img/desktop/trace-fullscreen.png)

页面也会跟随应用的浅色主题。

![浅色主题下的一个工具调用](/img/desktop/trace-tool-light.png)

## 聊天旁 {#beside-the-chat}

- **遥测面板。** 打开聊天时，面板显示该聊天的会话：轮次、token、费用、工具调用、错误、时间及其轮次。如果关闭了面板，命令 **OpenTelemetry: Show the Telemetry pane beside the chat** 可以重新打开它。
  - **实时 trace。** 面板的 **Live trace** 标签在轮次运行时把它画成瀑布图。span 在完成时出现，时间轴随时钟延伸，斜纹条表示仍在运行的步骤（它在结束前没有 span）。span 每秒请求一次。轮次结束后会留在屏幕上，直到下一个轮次运行。新轮次在其第一个 span 完成后才显示。选择一个 span 可在页面上打开该轮次。
- **状态栏项。** 统计最近一小时的轮次和其中失败的轮次，并显示正在运行的轮次。点击它会打开页面。
- **聊天中的按钮。** 智能体可以在回答末尾放一个按钮，打开页面并定位到它的发现：某个视图、时间范围、trace 或日志过滤条件、某个会话，或某个 trace（可要求全屏）。插件自带的 skill 告诉智能体如何做；你也可以直接要求（“给我一个查看本周失败轮次的按钮”）。智能体把 `::otel{view="traces" status="error" range="7d"}` 写成单独的段落，Desktop 在原处绘制按钮。其他界面按原文显示这段文字。
- **命令面板。** 打开页面或某个视图、显示当前聊天的会话、暂停或恢复更新、刷新，以及打开设置。

![聊天旁的遥测面板](/img/desktop/chat-pane.png)

## 每个智能体的费用和 token {#cost-and-tokens-per-agent}

轮次的根 span 只统计父智能体自身的调用。每个子智能体的会话 span 统计其整个子树（`hermes.subagent.usage.*`、`hermes.subagent.api_call_count`、`hermes.subagent.cost.*`）。因此，页面将委派任务的轮次报告为根的数值加上其**顶层**委派。嵌套的委派已经包含在其父级的行中。

| 位置 | 显示内容 |
|---|---|
| trace 详情（所有数据源） | token 和费用标为 *(main)*。**by agent** 表格列出 `main`、每个顶层委派一行（角色、模型、token、调用次数、费用；失败的子任务显示为红色），以及 **whole run**。只有每一行都有费用时，才显示整次运行的费用。 |
| Live、Traces 和 Sessions（本地存储） | 行中增加 `+tokens · +cost · N sub-agents`，Live 的统计卡片包含子智能体。后端搜索只返回根 span，因此后端的行显示轮次自身的数值；打开轮次可查看表格。 |
| 不拆分 | 仍在运行的轮次，或根 span 没有自身汇总的运行（以 `kanban.claim` 为根的 kanban 运行）。这些汇总已经累加了每个 `chat` span。 |

## 设置 {#settings}

**Settings → Plugins → OpenTelemetry** 保存页面自身的偏好设置。应用按机器保存这些设置。它们不会改变插件记录或导出的内容；那些在 `hermes_otel.yaml` 中设置（[配置](/configuration/overview)）。

| 设置 | 默认值 | 含义 |
|---|---|---|
| Refresh every | 3 s | 视图读取新数据的频率。Metrics 每 30 秒刷新一次。 |
| Open on | 上次的视图 | 页面打开时显示的视图。 |
| Context chart | Thousands | trace 的 span 下方上下文线坐标轴的单位：千 token、精确 token，或关闭。 |
| Span rows | Regular | 瀑布图行的高度。Dense 行更矮，长 trace 无需滚动就能显示更多内容。超过 12 个 span 的 trace 还会在行的上方提供 Regular 和 Dense。 |
| MCP connection traffic | 隐藏 | 是否将 Hermes 在轮次之间发给 MCP 服务器的请求（ping、每次重连时的握手、工具列表）列为轮次。 |
| Hide failed MCP traffic too | 开 | 隐藏连接流量时，把失败的请求也隐藏，这样列表里完全没有 MCP 连接流量。不支持较新 MCP 协议的服务器在每次重连时都会有一步握手失败。关闭后，失败的请求仍会列出。若要让这些流量也不进入本地存储和后端，请设置 [`suppress_mcp_traffic_spans`](/configuration/yaml)。 |
| Buttons in chat | 开 | 绘制智能体放在回答中的按钮。关闭时保留智能体写下的文字。 |
| Telemetry pane | 开 | 在聊天旁显示面板。 |
| Status-bar item | 开 | 显示状态栏项。 |
| Agent menu | 关 | 把页头的智能体标签变成菜单。见下文。 |
| Pinned agent label | Pin icon | 页头在已固定智能体名称旁显示的内容：无、图钉，或 `pinned` 一词。智能体菜单打开时显示。 |

后五项位于 **Where the plugin shows up** 下：一幅 Desktop 窗口的示意图，分别是打开聊天时和打开页面时，插件的每个部分都画在它所在的位置。打开的部分为实心；指向某个部分或它所在的行会同时高亮两者，点击任意一个即可打开或关闭。

### 选择智能体 {#choosing-the-agent}

打开 **Agent menu** 后，智能体标签会打开一个菜单，布局与聊天列表相同：每台机器及其智能体，然后是折叠的 **Hidden agents** 部分，列出你在聊天列表中隐藏的智能体。每一行显示该智能体在页面时间范围内的轮次和失败数，读取自它自己的本地存储；短横线表示 hermes-otel 在那里没有响应。选择一个后，页面会固定在该智能体上，你可以同时与其他任何智能体聊天；标签会显示一个图钉。菜单中的 **Follow the chat in focus** 或标签旁的 **×** 会取消固定。

- 固定只在页面打开时生效。聊天旁的 Telemetry 面板始终显示该聊天的智能体。页面打开时，状态栏项统计页面所显示智能体的轮次。
- 从聊天中打开 trace、会话或其日志行或点击聊天中的按钮会取消固定，因为它们属于该聊天的智能体。
- 你选择的智能体也需要启用 hermes-otel。否则页头会提示 hermes-otel 在该智能体上没有响应。
- 此设置默认关闭，因为它依赖 Hermes Desktop 中不属于插件 SDK 的部分：向非聚焦智能体发送请求，以及隐藏智能体列表。Desktop 更新可能改变其中任何一个。设置关闭时，页面只使用 SDK。

## 限制 {#limits}

- 页面与应用所连接的 Hermes 后端通信。如果插件在那里没有启用，或安装后没有重启网关，视图会提示插件的 API 不可用。
- 遥测面板按会话 id 匹配聊天。上下文压缩开始新的会话 id 后，之前的轮次仍留在旧 id 下。
- 早于插件 SDK 的 Desktop 版本不会加载该页面。Web 仪表盘标签页不受影响。
- 两个界面调用相同的 [Query API](/reference/query-api)，因此数值一致。只有 Web 仪表盘把状态保存在 URL 中。
