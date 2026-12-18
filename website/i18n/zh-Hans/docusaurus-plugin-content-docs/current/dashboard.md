---
sidebar_position: 3
title: "Web 仪表盘标签页（Hermes 已弃用）"
description: "Hermes 已弃用其 Web 仪表盘。插件的 OTel 标签页在那里仍然可用；Hermes Desktop 是主要界面。"
---

# Web 仪表盘标签页（Hermes 已弃用）

Hermes 已弃用其 Web 仪表盘（`hermes dashboard`）。该命令指出的替代品是网关的 Webapp（`hermes webapp`）和 Hermes Desktop。

插件仍会安装其 **OTel** 标签页，并且在任何运行 Web 仪表盘的地方，该标签页仍然可用。主要界面是 [Hermes Desktop](/desktop)。在同一主机上的原生 Hermes Desktop 加载过一次插件之后，Webapp 也可以在浏览器标签页中显示 Desktop 页面。

## 标签页 {#tabs}

该标签页与 Desktop 页面拥有相同的视图：Live、Traces（含 Sessions）、Metrics、Logs、Settings 和 About。两者读取相同的 [Query API](/reference/query-api)，因此数值一致。标签页把状态保存在 URL 中，因此你可以把某个视图作为链接分享。
