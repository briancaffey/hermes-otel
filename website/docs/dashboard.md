---
sidebar_position: 6
title: "Web dashboard tab (deprecated by Hermes)"
description: "Hermes has deprecated its web dashboard. The plugin's OTel tab still works there; Hermes Desktop is the main UI."
---

# Web dashboard tab (deprecated by Hermes)

Hermes has deprecated its web dashboard (`hermes dashboard`). The command names the gateway's Webapp (`hermes webapp`) and Hermes Desktop as the replacements.

The plugin still installs its **OTel** tab, and the tab still works wherever the web dashboard runs. The main UI is [Hermes Desktop](/desktop). The Webapp can also show the Desktop page in a browser tab, after native Hermes Desktop on the same host has loaded the plugin once.

## Tabs

The tab has the same views as the Desktop page: Live, Traces (with Sessions), Metrics, Logs, Settings and About. Both read the same [Query API](/reference/query-api), so their numbers match. The tab keeps its state in the URL, so you can share a view as a link.
