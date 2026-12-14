---
sidebar_position: 5
title: "Dashboard tab (legacy)"
description: "Hermes has deprecated its web dashboard. The plugin's OTel tab still works where the dashboard runs; Hermes Desktop is the documented UI."
---

# Dashboard tab (legacy)

Hermes has deprecated its web dashboard (`hermes dashboard`). Since 2026-12-03 the command prints a deprecation notice that names the gateway's Webapp (`hermes webapp`) and Hermes Desktop as its replacements, and the Hermes docs mark the [web dashboard](https://hermesagent.com/docs/user-guide/features/web-dashboard) page as deprecated. New UI extensions are meant to use the Desktop Plugin SDK.

The plugin still installs its **OTel** tab, and the tab still works wherever the web dashboard runs. It is no longer documented page by page. The documented UI is the [Hermes Desktop page](/desktop): the same data, from the same plugin API, with the same views.

The gateway's Webapp loads the Desktop plugins installed on the host that serves it (Hermes `apps/desktop/src/lib/browser-desktop-plugins.ts`, from Hermes commit `2b10dd274c5`), so the Desktop page also opens in a browser tab once native Desktop on that host has copied the plugin's Desktop half into its `desktop-plugins` folder.

## Tabs

The tab has the views the Desktop page has: Live, Traces (with Sessions), Metrics, Logs, Settings and About. They read the same routes under `/api/plugins/hermes_otel/`, so a number in one UI matches the other. The tab keeps its state in the URL, so a view can be shared as a link; Desktop remembers the view and the source between restarts instead.

What each source and backend can serve, the search fields each adapter honours, and the API routes are in [Query API and backend adapters](/reference/query-api).
