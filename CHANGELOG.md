# Changelog

## [2.4.1](https://github.com/briancaffey/hermes-otel/compare/hermes-otel-v2.4.0...hermes-otel-v2.4.1) (2027-01-02)


### Bug Fixes

* **lifecycle:** keep a running turn's spans open across a plugin reload ([#857](https://github.com/briancaffey/hermes-otel/issues/857)) ([dda18a5](https://github.com/briancaffey/hermes-otel/commit/dda18a592a3437ecd7af0a4806bbb45f27bc3850))

## [2.4.0](https://github.com/briancaffey/hermes-otel/compare/hermes-otel-v2.3.0...hermes-otel-v2.4.0) (2027-01-02)


### Features

* **desktop:** add the theater, a full-screen view of a running turn ([#848](https://github.com/briancaffey/hermes-otel/issues/848)) ([aea268f](https://github.com/briancaffey/hermes-otel/commit/aea268f7b499b44df6b476cdec41ea19156c560f)), refs [#847](https://github.com/briancaffey/hermes-otel/issues/847)


### Bug Fixes

* **deps:** take every open dependency update and clear the security findings ([#849](https://github.com/briancaffey/hermes-otel/issues/849)) ([ac87565](https://github.com/briancaffey/hermes-otel/commit/ac875651d776a40f85f3f5cbc8e00e562e9cf32f))
* **vision:** keep image calls inside the turn they belong to ([#852](https://github.com/briancaffey/hermes-otel/issues/852)) ([d533353](https://github.com/briancaffey/hermes-otel/commit/d53335399c0205ad84825351859ba572345ea77a))

## [2.3.0](https://github.com/briancaffey/hermes-otel/compare/hermes-otel-v2.2.0...hermes-otel-v2.3.0) (2026-12-26)


### Features

* hide all MCP connection traffic, failed requests included ([#839](https://github.com/briancaffey/hermes-otel/issues/839)) ([4e1d322](https://github.com/briancaffey/hermes-otel/commit/4e1d3227f7d2ea0ba0b47b47c214963c151f0892))

## [2.2.0](https://github.com/briancaffey/hermes-otel/compare/hermes-otel-v2.1.1...hermes-otel-v2.2.0) (2026-12-26)


### Features

* **desktop:** name the agent on the page and let it be held on another ([#837](https://github.com/briancaffey/hermes-otel/issues/837)) ([dcee42a](https://github.com/briancaffey/hermes-otel/commit/dcee42a8c20750364bd9b941d087de639935a687))
* **desktop:** show wait, thinking and answer on a model call's bar ([#836](https://github.com/briancaffey/hermes-otel/issues/836)) ([4b5aad1](https://github.com/briancaffey/hermes-otel/commit/4b5aad183d95a12229c5ad3739c7cc3d6af6bb15))


### Bug Fixes

* **logs:** keep one log handler per Hermes home in a shared process ([#838](https://github.com/briancaffey/hermes-otel/issues/838)) ([71d7992](https://github.com/briancaffey/hermes-otel/commit/71d7992442545c920e49a80fd4ef2afba99cf639))
* **otel:** swept_idle exit reason + structured tool-result JSON ([#830](https://github.com/briancaffey/hermes-otel/issues/830)) ([a46abde](https://github.com/briancaffey/hermes-otel/commit/a46abdecf1f050f0501dfbfcded81b44622e1041))
* **redaction:** mask bare Bearer and Basic credentials inside Hermes ([#834](https://github.com/briancaffey/hermes-otel/issues/834)) ([b78d0d9](https://github.com/briancaffey/hermes-otel/commit/b78d0d9f050d0005f79cbe53b49062b40255fd87))
* **redaction:** mask commands, paths and errors before cutting them ([#833](https://github.com/briancaffey/hermes-otel/issues/833)) ([d21e929](https://github.com/briancaffey/hermes-otel/commit/d21e929445aa44534be43e977628e4b901cca6b6))
* **redaction:** mask secrets before cutting content to a preview ([#831](https://github.com/briancaffey/hermes-otel/issues/831)) ([cc50d0c](https://github.com/briancaffey/hermes-otel/commit/cc50d0c5ef03e59e24e62d36ab92840aa5014abb))


### Documentation

* **hooks:** describe the six new Hermes 1.1.0 hooks ([#835](https://github.com/briancaffey/hermes-otel/issues/835)) ([47db88b](https://github.com/briancaffey/hermes-otel/commit/47db88b79bb7e3c4459830695ef1721b9f692fcf))

## [2.1.1](https://github.com/briancaffey/hermes-otel/compare/hermes-otel-v2.1.0...hermes-otel-v2.1.1) (2026-12-21)


### Bug Fixes

* **desktop:** keep the span bar visible under its duration label ([#828](https://github.com/briancaffey/hermes-otel/issues/828)) ([1da844f](https://github.com/briancaffey/hermes-otel/commit/1da844f56c981737bb957eca8832a46f7625d9ce))

## [2.1.0](https://github.com/briancaffey/hermes-otel/compare/hermes-otel-v2.0.2...hermes-otel-v2.1.0) (2026-12-20)


### Features

* **backends:** explicit Datadog backend (type: datadog) ([#815](https://github.com/briancaffey/hermes-otel/issues/815)) ([4154ef6](https://github.com/briancaffey/hermes-otel/commit/4154ef65f371099e68ff4a8a82eb6db387bdef1f))
* **backends:** explicit New Relic backend (type: newrelic) ([#814](https://github.com/briancaffey/hermes-otel/issues/814)) ([97860c3](https://github.com/briancaffey/hermes-otel/commit/97860c345bb56cb71726e0b0ae133e9f39ddae32))
* **backends:** explicit Pydantic Logfire backend (type: logfire) ([#813](https://github.com/briancaffey/hermes-otel/issues/813)) ([1e763a9](https://github.com/briancaffey/hermes-otel/commit/1e763a90954624156d895d39c74bd8c4bee39317))
* **upgrade:** opt-in 1.x metric names and a 1.x leftovers notice in status ([#824](https://github.com/briancaffey/hermes-otel/issues/824)) ([f620275](https://github.com/briancaffey/hermes-otel/commit/f6202755b1d9b54a6d8d3eaaddf44a5079d6d109))


### Bug Fixes

* **local-store:** keep 1.x opt-outs, limits and path after upgrading to 2.x ([#823](https://github.com/briancaffey/hermes-otel/issues/823)) ([d7a3adc](https://github.com/briancaffey/hermes-otel/commit/d7a3adc8be4e8d039ebbde486d6c5f991d5e6ac9))
* **probe:** probe the OTLP path over HTTP, not just the TCP port ([#811](https://github.com/briancaffey/hermes-otel/issues/811)) ([4103fd3](https://github.com/briancaffey/hermes-otel/commit/4103fd357da4c42381cc0aa2e7ed0944fb97817f))


### Documentation

* one data-handling and threat-model page for security reviews ([#816](https://github.com/briancaffey/hermes-otel/issues/816)) ([2a8b710](https://github.com/briancaffey/hermes-otel/commit/2a8b71006784f562c35883ae2c15bfd7c3446923))

## [2.0.2](https://github.com/briancaffey/hermes-otel/compare/hermes-otel-v2.0.1...hermes-otel-v2.0.2) (2026-12-18)


### Bug Fixes

* **deps:** drop Python 3.9 so the locked dependencies can take their security fixes ([#818](https://github.com/briancaffey/hermes-otel/issues/818)) ([87dc375](https://github.com/briancaffey/hermes-otel/commit/87dc3759263d1900b584f4dc97a4c2afae8dcc7d))

## [2.0.1](https://github.com/briancaffey/hermes-otel/compare/hermes-otel-v2.0.0...hermes-otel-v2.0.1) (2026-12-18)


### Bug Fixes

* **deps:** take every open dependency update in one change ([#804](https://github.com/briancaffey/hermes-otel/issues/804)) ([ba960cb](https://github.com/briancaffey/hermes-otel/commit/ba960cb84b7e64716a4ac6c0695a83a2118ead9b))

## [2.0.0](https://github.com/briancaffey/hermes-otel/compare/hermes-otel-v1.35.0...hermes-otel-v2.0.0) (2026-12-18)


### ⚠ BREAKING CHANGES

* **config:** the live store becomes `local_store` (`hermes_otel_local.db`); old `dashboard.live*` keys warn and are ignored
* **config:** `read_write`, `write_only`, `read_only` and `off` modes, per destination and per signal; a bare `false` now means off
* **metrics:** remove the three deprecated millisecond histograms
* the trace tree uses the span names and nesting of Hermes' native NeMo Relay export; the 1.x span names are gone ([#758](https://github.com/briancaffey/hermes-otel/issues/758))

### Features

* **config:** `read_write`, `write_only`, `read_only` and `off` modes, per destination and per signal; a bare `false` now means off ([3a4cc39](https://github.com/briancaffey/hermes-otel/commit/3a4cc39fc519a247a003ca207a63dd8494f522cd))
* **config:** the live store becomes `local_store` (`hermes_otel_local.db`); old `dashboard.live*` keys warn and are ignored ([3a4cc39](https://github.com/briancaffey/hermes-otel/commit/3a4cc39fc519a247a003ca207a63dd8494f522cd))
* **desktop:** an About view, and source pickers that follow the modes ([3a4cc39](https://github.com/briancaffey/hermes-otel/commit/3a4cc39fc519a247a003ca207a63dd8494f522cd))
* **metrics:** remove the three deprecated millisecond histograms ([3a4cc39](https://github.com/briancaffey/hermes-otel/commit/3a4cc39fc519a247a003ca207a63dd8494f522cd))
* **relay:** `relay_config` reads NeMo Relay's `plugins.toml` and adds its exporters as read-only destinations ([3a4cc39](https://github.com/briancaffey/hermes-otel/commit/3a4cc39fc519a247a003ca207a63dd8494f522cd))
* the trace tree uses the span names and nesting of Hermes' native NeMo Relay export; the 1.x span names are gone ([#758](https://github.com/briancaffey/hermes-otel/issues/758)) ([3a4cc39](https://github.com/briancaffey/hermes-otel/commit/3a4cc39fc519a247a003ca207a63dd8494f522cd))


### Bug Fixes

* **llm:** a failed provider call carries its text in `error.message` on the span ([#761](https://github.com/briancaffey/hermes-otel/issues/761)) ([3a4cc39](https://github.com/briancaffey/hermes-otel/commit/3a4cc39fc519a247a003ca207a63dd8494f522cd))
* say at start what an in-place update from 1.x leaves behind ([3a4cc39](https://github.com/briancaffey/hermes-otel/commit/3a4cc39fc519a247a003ca207a63dd8494f522cd))
* **tools:** a failed tool call with a null `error` says why in `error.message` ([#760](https://github.com/briancaffey/hermes-otel/issues/760)) ([3a4cc39](https://github.com/briancaffey/hermes-otel/commit/3a4cc39fc519a247a003ca207a63dd8494f522cd))
* **tools:** parallel tool calls with no `tool_call_id` keep their own spans ([#759](https://github.com/briancaffey/hermes-otel/issues/759)) ([3a4cc39](https://github.com/briancaffey/hermes-otel/commit/3a4cc39fc519a247a003ca207a63dd8494f522cd))


### Documentation

* migration guide from 1.x, a NeMo Relay guide with trade-offs, and a Simplified Chinese translation ([3a4cc39](https://github.com/briancaffey/hermes-otel/commit/3a4cc39fc519a247a003ca207a63dd8494f522cd))

## [1.35.0](https://github.com/briancaffey/hermes-otel/compare/hermes-otel-v1.34.0...hermes-otel-v1.35.0) (2026-12-13)


### Features

* **config:** content_conventions keeps the full prompt and response in one convention ([80767fd](https://github.com/briancaffey/hermes-otel/commit/80767fd0cc6860e7e891a4ee01f028f54f9810b1)), closes [#697](https://github.com/briancaffey/hermes-otel/issues/697)


### Bug Fixes

* **profiles:** give every profile its own tracer when the package is loaded once ([ce3c111](https://github.com/briancaffey/hermes-otel/commit/ce3c11167673349a54a7e575b43655222fc4777e)), closes [#720](https://github.com/briancaffey/hermes-otel/issues/720)
* **skill:** open a trace by the shortened id the tables print ([ed96c0f](https://github.com/briancaffey/hermes-otel/commit/ed96c0f4468e822196a89a539e424a93f2ecd142)), closes [#721](https://github.com/briancaffey/hermes-otel/issues/721)


### Documentation

* compare NeMo Relay's OpenTelemetry export with hermes-otel ([#726](https://github.com/briancaffey/hermes-otel/issues/726)) ([71a3b9e](https://github.com/briancaffey/hermes-otel/commit/71a3b9ed0ccab307f8db03e062c822010d64c04d))

## [1.34.0](https://github.com/briancaffey/hermes-otel/compare/hermes-otel-v1.33.5...hermes-otel-v1.34.0) (2026-12-13)


### Features

* **desktop:** add an OpenTelemetry page for the Hermes Desktop app ([d15b75a](https://github.com/briancaffey/hermes-otel/commit/d15b75a4611259e88c37f1b9b78646975f21661a)), closes [#710](https://github.com/briancaffey/hermes-otel/issues/710)
* **desktop:** label the turns Hermes ran on its own as background ([fa79826](https://github.com/briancaffey/hermes-otel/commit/fa79826a55817dc2fa0c032b6d77cd10d45fb5bf))
* **desktop:** open a trace full screen, with the span beside the waterfall ([05dea1f](https://github.com/briancaffey/hermes-otel/commit/05dea1fb629d9982552102c25739095202dcad9e))
* **desktop:** read span values as structured fields, JSON or raw text ([2207365](https://github.com/briancaffey/hermes-otel/commit/22073655bef459740326e2dac504a86417692be9))


### Bug Fixes

* **desktop:** give the selected span the room in the trace inspector ([6387402](https://github.com/briancaffey/hermes-otel/commit/63874027b2bbb2abb01d6c34e4810d1f84b794cd))
* **desktop:** mark where the turn ended when a background sub-agent ran on ([e48e4f4](https://github.com/briancaffey/hermes-otel/commit/e48e4f441e9c4cba165ccd9894359105aa031bfc))
* **logs:** redact secrets in map, nested and bytes log attributes ([b918e7f](https://github.com/briancaffey/hermes-otel/commit/b918e7f93a6f065cfa3d09c5ffc93bccf998f45f))
* **logs:** redact the strings inside a sequence log attribute ([94de746](https://github.com/briancaffey/hermes-otel/commit/94de7468bf7147a307b89b8f79e1fb4768523c50))
* **sweep:** measure the orphan-sweep TTL from a turn's last activity ([f067046](https://github.com/briancaffey/hermes-otel/commit/f0670466b07a0ee17a086fd3c4ab5247514c3583))


### Documentation

* **desktop:** show full screen, the diff reading, logs and background work ([e7dc938](https://github.com/briancaffey/hermes-otel/commit/e7dc9384e0ef1fb544d4456ef8b18418b61102a1))

## [1.33.5](https://github.com/briancaffey/hermes-otel/compare/hermes-otel-v1.33.4...hermes-otel-v1.33.5) (2026-12-12)


### Bug Fixes

* **dashboard:** a helper that mints only an ingest header is not a query credential ([1eeb05c](https://github.com/briancaffey/hermes-otel/commit/1eeb05c62259b29f229df28e9e7cb4c76a46d5e3)), closes [#600](https://github.com/briancaffey/hermes-otel/issues/600)
* **dashboard:** re-mint a headers_helper's headers when a read is refused ([46ad26a](https://github.com/briancaffey/hermes-otel/commit/46ad26a2761d4b5b75f0108d2c3a46ec4cf49c1b)), closes [#600](https://github.com/briancaffey/hermes-otel/issues/600)
* **dashboard:** read a headers_helper backend with the helper's headers ([1c339b2](https://github.com/briancaffey/hermes-otel/commit/1c339b2869c00d4a0d6fbdc352f47271e83b0054)), closes [#600](https://github.com/briancaffey/hermes-otel/issues/600)
* **dashboard:** remember a failed headers_helper run for 10 seconds ([1324530](https://github.com/briancaffey/hermes-otel/commit/1324530e5494020e4168323cc5f7c9129a65bb2a)), closes [#600](https://github.com/briancaffey/hermes-otel/issues/600)
* **mcp_config:** resolve an alias backend type to its canonical spec ([33e1f41](https://github.com/briancaffey/hermes-otel/commit/33e1f410efac90bdccb43c9bd2bb81c344c44cae)), closes [#594](https://github.com/briancaffey/hermes-otel/issues/594)
* **settings:** claim the helper as the credential only where the type requires one ([2366366](https://github.com/briancaffey/hermes-otel/commit/236636603f2e10cd5027d441646a5b5288882a0a)), closes [#600](https://github.com/briancaffey/hermes-otel/issues/600)
* **settings:** show a headers_helper as the credential of a helper-only entry ([a25eab9](https://github.com/briancaffey/hermes-otel/commit/a25eab982b5c71ffa14aea411e81af03e1a915fa)), closes [#600](https://github.com/briancaffey/hermes-otel/issues/600)
* **usage:** resolve the pricing key through Hermes's get_secret, not the environment ([#714](https://github.com/briancaffey/hermes-otel/issues/714)) ([4d5a94e](https://github.com/briancaffey/hermes-otel/commit/4d5a94e75603710050f6620d958f7127d6f92400))

## [1.33.4](https://github.com/briancaffey/hermes-otel/compare/hermes-otel-v1.33.3...hermes-otel-v1.33.4) (2026-12-09)


### Bug Fixes

* **config:** read hermes_otel.yaml with ruamel.yaml when PyYAML is missing ([b846e1e](https://github.com/briancaffey/hermes-otel/commit/b846e1ed6cfcc4660ce3c4b680f3a7f9aa4c6fde))
* **headers:** send the refreshed headers on every batch with exporter 1.45+ ([#704](https://github.com/briancaffey/hermes-otel/issues/704)) ([5301687](https://github.com/briancaffey/hermes-otel/commit/530168740d8d6df6f561eb25ba1cd02035028790))
* **hooks:** end an idle fork root at its last span and keep late auxiliary links ([f1b311b](https://github.com/briancaffey/hermes-otel/commit/f1b311b0ea6f3fae625342dc53d95f91300f768d))
* **hooks:** export a provider attempt Hermes retried without a terminal hook ([#706](https://github.com/briancaffey/hermes-otel/issues/706)) ([16e3c88](https://github.com/briancaffey/hermes-otel/commit/16e3c88fd89927db78fd8771218a98171685dea3)), closes [#701](https://github.com/briancaffey/hermes-otel/issues/701)
* **hooks:** root the background review fork's spans in one agent trace ([e4c1087](https://github.com/briancaffey/hermes-otel/commit/e4c10878a35527eda2715ac77047fb68592f7fe9)), closes [#695](https://github.com/briancaffey/hermes-otel/issues/695)
* **logs:** keep exporting logs on opentelemetry-sdk 1.46 ([#703](https://github.com/briancaffey/hermes-otel/issues/703)) ([45b79a6](https://github.com/briancaffey/hermes-otel/commit/45b79a65f0a4d95039e66225a9830f6e8b25596a))
* **sessions:** keep an in-flight turn whole when a compaction rotates the session id ([#702](https://github.com/briancaffey/hermes-otel/issues/702)) ([31faead](https://github.com/briancaffey/hermes-otel/commit/31faeadcc7b593d0783edf9432af566e9e8116f0))
* **usage:** price calls whose cache-write buckets are tuples and resolve the endpoint key ([3165ea3](https://github.com/briancaffey/hermes-otel/commit/3165ea30b5b74ca41ce7c7a9b618a5e66065680a))


### Documentation

* **cost:** say that a keyed endpoint is priced with its own key ([ead5009](https://github.com/briancaffey/hermes-otel/commit/ead500947cffdfc8307ec55fb150d9fbc720e781))

## [1.33.3](https://github.com/briancaffey/hermes-otel/compare/hermes-otel-v1.33.2...hermes-otel-v1.33.3) (2026-11-22)


### Bug Fixes

* **headers-helper:** keep backslashes in a Windows helper command ([02f653e](https://github.com/briancaffey/hermes-otel/commit/02f653e3b953762606ea38e4f2047b1c54c34044))

## [1.33.2](https://github.com/briancaffey/hermes-otel/compare/hermes-otel-v1.33.1...hermes-otel-v1.33.2) (2026-11-22)


### Bug Fixes

* **livestore:** keep rows admitted during close, account post-close refusals ([cd0695c](https://github.com/briancaffey/hermes-otel/commit/cd0695c11f61b4cc5442ef3eabb7f5f9000302a6))
* **livestore:** make close atomic, retryable and deadlock-free ([2f87283](https://github.com/briancaffey/hermes-otel/commit/2f87283b503002e604a97eb1cb8a5e1aca9a76e5))
* **livestore:** make shutdown retryable and preserve final records ([367fbf9](https://github.com/briancaffey/hermes-otel/commit/367fbf9ef20b9f6c03bd9fd3a2b3379a93ca3d7e))
* **livestore:** retry a failed store release after the pipeline drains ([efafbac](https://github.com/briancaffey/hermes-otel/commit/efafbac83edd5419d962db4e211829191ae26aa8))

## [1.33.1](https://github.com/briancaffey/hermes-otel/compare/hermes-otel-v1.33.0...hermes-otel-v1.33.1) (2026-11-21)


### Bug Fixes

* **lifecycle:** close live store on plugin unload ([390bcc9](https://github.com/briancaffey/hermes-otel/commit/390bcc98c5561b6fae4da9cb359936a1ff22669b))

## [1.33.0](https://github.com/briancaffey/hermes-otel/compare/hermes-otel-v1.32.6...hermes-otel-v1.33.0) (2026-11-11)


### Features

* **privacy:** settings to leave tool commands, targets and error text out ([#670](https://github.com/briancaffey/hermes-otel/issues/670)) ([cd1ae01](https://github.com/briancaffey/hermes-otel/commit/cd1ae01614121a57c08782d59ba97cbd3253a1df))


### Bug Fixes

* avoid applying span redaction twice in live store ([051431f](https://github.com/briancaffey/hermes-otel/commit/051431feb55413a29b1eb1e58a730c175dce4cb8))
* **pipeline:** redact commands, targets, errors and span events, once per span ([0a06bca](https://github.com/briancaffey/hermes-otel/commit/0a06bcaa04b4b7216ee9254843202e163b281456)), closes [#653](https://github.com/briancaffey/hermes-otel/issues/653)
* redact sensitive span content before export ([e809166](https://github.com/briancaffey/hermes-otel/commit/e809166ff8d300fe6fd835a654418380234d6bee))
* **redaction:** keep JSON content valid and redact values with their key in view ([d53c574](https://github.com/briancaffey/hermes-otel/commit/d53c5744617e36fe12ce738d1351c7eba235125f))


### Documentation

* **privacy:** say what span redaction masks, what it does not, and its cost ([809e096](https://github.com/briancaffey/hermes-otel/commit/809e09682da5f26466c50d16574a6daf05d04353))

## [1.32.6](https://github.com/briancaffey/hermes-otel/compare/hermes-otel-v1.32.5...hermes-otel-v1.32.6) (2026-11-07)


### Bug Fixes

* **llm:** keep conversation-history JSON valid over conversation_history_max_chars ([#651](https://github.com/briancaffey/hermes-otel/issues/651)) ([ffb6708](https://github.com/briancaffey/hermes-otel/commit/ffb6708d17201600abdfc3f55efef2280ca5f7d2)), closes [#650](https://github.com/briancaffey/hermes-otel/issues/650)

## [1.32.5](https://github.com/briancaffey/hermes-otel/compare/hermes-otel-v1.32.4...hermes-otel-v1.32.5) (2026-11-07)


### Bug Fixes

* **semconv:** carry Anthropic and Responses tool rounds and the turn's finish reason into the GenAI parts schema ([314769e](https://github.com/briancaffey/hermes-otel/commit/314769eff3799a7730f4d1e7e1e8c3488335c855)), closes [#647](https://github.com/briancaffey/hermes-otel/issues/647)
* **semconv:** emit gen_ai.*.messages and gen_ai.system_instructions in the GenAI parts schema ([4a6fbf7](https://github.com/briancaffey/hermes-otel/commit/4a6fbf73c11252bc3bc41ca86028019cf2eb3843))

## [1.32.4](https://github.com/briancaffey/hermes-otel/compare/hermes-otel-v1.32.3...hermes-otel-v1.32.4) (2026-11-02)


### Bug Fixes

* register the plugin in Hermes's hermes_agent.plugins entry-point group ([#643](https://github.com/briancaffey/hermes-otel/issues/643)) ([#644](https://github.com/briancaffey/hermes-otel/issues/644)) ([4dbcb28](https://github.com/briancaffey/hermes-otel/commit/4dbcb28db77856def894e968f25c25208647e153))

## [1.32.3](https://github.com/briancaffey/hermes-otel/compare/hermes-otel-v1.32.2...hermes-otel-v1.32.3) (2026-10-28)


### Bug Fixes

* classify gateway-run chat -q turns as oneshot and keep the e2e tier green on hermes-agent main ([#637](https://github.com/briancaffey/hermes-otel/issues/637)) ([#641](https://github.com/briancaffey/hermes-otel/issues/641)) ([0dc1f14](https://github.com/briancaffey/hermes-otel/commit/0dc1f14233f4d089af5898c7e34dd7e12cf8bde5))
* **dashboard:** take the plugins dir off sys.path after importing hermes_otel ([#638](https://github.com/briancaffey/hermes-otel/issues/638)) ([#640](https://github.com/briancaffey/hermes-otel/issues/640)) ([ac17f25](https://github.com/briancaffey/hermes-otel/commit/ac17f252761313dbb3f979627c3843bcd7022971))

## [1.32.2](https://github.com/briancaffey/hermes-otel/compare/hermes-otel-v1.32.1...hermes-otel-v1.32.2) (2026-10-18)


### Bug Fixes

* **backends:** a GreptimeDB pipeline header under headers: goes to traces only ([#606](https://github.com/briancaffey/hermes-otel/issues/606)) ([#620](https://github.com/briancaffey/hermes-otel/issues/620)) ([8ef0964](https://github.com/briancaffey/hermes-otel/commit/8ef0964735c0806c9f1da231353e4ff6da3ae3e7))
* **backends:** an entry's metrics_endpoint / logs_endpoint apply on every type ([#607](https://github.com/briancaffey/hermes-otel/issues/607)) ([#625](https://github.com/briancaffey/hermes-otel/issues/625)) ([a1c697c](https://github.com/briancaffey/hermes-otel/commit/a1c697cb36af60c22b454869e5e32ad628237413))
* **compose:** LangWatch's mint-api-key.py ticks the onboarding checkbox on current builds ([#635](https://github.com/briancaffey/hermes-otel/issues/635)) ([#636](https://github.com/briancaffey/hermes-otel/issues/636)) ([6b1f939](https://github.com/briancaffey/hermes-otel/commit/6b1f9397ddeb87ff3d6cf7441534598c88ecabfe))
* **compose:** the Agenta stack starts on agenta-api:latest again ([#628](https://github.com/briancaffey/hermes-otel/issues/628)) ([#631](https://github.com/briancaffey/hermes-otel/issues/631)) ([5c39595](https://github.com/briancaffey/hermes-otel/commit/5c395951b87f9ec48ef0130173482c5546135de3))
* **dashboard:** a `type: jaeger` entry without query_port queries 16686, not the OTLP port ([#605](https://github.com/briancaffey/hermes-otel/issues/605)) ([#621](https://github.com/briancaffey/hermes-otel/issues/621)) ([8d1049b](https://github.com/briancaffey/hermes-otel/commit/8d1049bb6292ca886034d6246fda7b3472ac7a4f))
* **dashboard:** adapters resolve an entry's settings the way the exporter does ([#614](https://github.com/briancaffey/hermes-otel/issues/614)) ([#624](https://github.com/briancaffey/hermes-otel/issues/624)) ([7dccd7a](https://github.com/briancaffey/hermes-otel/commit/7dccd7a2e61a706ea7bda7b415e64bcbc357485c))
* **dashboard:** name hermes_otel.yaml and tell a failed live store from a failed import ([#616](https://github.com/briancaffey/hermes-otel/issues/616)) ([#626](https://github.com/briancaffey/hermes-otel/issues/626)) ([223d57a](https://github.com/briancaffey/hermes-otel/commit/223d57ae1db0a55160e88f6fb89efa3faa02769f))
* **dashboard:** read current Agenta's moved model, tool and text keys ([#630](https://github.com/briancaffey/hermes-otel/issues/630)) ([#633](https://github.com/briancaffey/hermes-otel/issues/633)) ([06c26ba](https://github.com/briancaffey/hermes-otel/commit/06c26bacb7eb68fb6eb137fe7fb4d6dcf673d013))
* **dashboard:** read the Hermes host ApiError's status and body ([#611](https://github.com/briancaffey/hermes-otel/issues/611)) ([#623](https://github.com/briancaffey/hermes-otel/issues/623)) ([efb4ef3](https://github.com/briancaffey/hermes-otel/commit/efb4ef301c5335e1dc82c73081bd1e8a87ae5385))
* **dashboard:** show the turn's tool sets apart and split targets on | ([#612](https://github.com/briancaffey/hermes-otel/issues/612)) ([#629](https://github.com/briancaffey/hermes-otel/issues/629)) ([3f83754](https://github.com/briancaffey/hermes-otel/commit/3f83754d317b5aef2c40a93f060203273b08fb7b))
* **hooks:** attribute the subagent.stop log event to the parent session ([#613](https://github.com/briancaffey/hermes-otel/issues/613)) ([#619](https://github.com/briancaffey/hermes-otel/issues/619)) ([5414e5c](https://github.com/briancaffey/hermes-otel/commit/5414e5c601a0ae9bfd1362988dbe14e997b796ba))
* **pipeline:** startup banner names the exported signals when traces is off ([#608](https://github.com/briancaffey/hermes-otel/issues/608)) ([#618](https://github.com/briancaffey/hermes-otel/issues/618)) ([9439544](https://github.com/briancaffey/hermes-otel/commit/943954447b39a03692cf83055ed78282e0bb40b1))
* **settings:** say OTEL_SERVICE_NAME is overridden by the plugin ([#609](https://github.com/briancaffey/hermes-otel/issues/609)) ([#622](https://github.com/briancaffey/hermes-otel/issues/622)) ([feccccb](https://github.com/briancaffey/hermes-otel/commit/feccccb61b049a8ee1d2a3f681d70d193b616b8d))
* **tracer:** every backends: entry invalid falls back to live-only ([#610](https://github.com/briancaffey/hermes-otel/issues/610)) ([#627](https://github.com/briancaffey/hermes-otel/issues/627)) ([2f325a4](https://github.com/briancaffey/hermes-otel/commit/2f325a44e7ed85c332261739f5b8696fb50bbf86))


### Documentation

* audit every page, README and comment against the code ([#604](https://github.com/briancaffey/hermes-otel/issues/604)) ([#634](https://github.com/briancaffey/hermes-otel/issues/634)) ([2948eff](https://github.com/briancaffey/hermes-otel/commit/2948effffb50f1a4dcfd6a3142dc86d1d5284a27))

## [1.32.1](https://github.com/briancaffey/hermes-otel/compare/hermes-otel-v1.32.0...hermes-otel-v1.32.1) (2026-10-18)


### Bug Fixes

* **otlp:** SDK TLS variables no longer refuse a plaintext http:// backend ([#602](https://github.com/briancaffey/hermes-otel/issues/602)) ([8dda876](https://github.com/briancaffey/hermes-otel/commit/8dda87608461301f5c2dc1d878781691274fe3dd))

## [1.32.0](https://github.com/briancaffey/hermes-otel/compare/hermes-otel-v1.31.0...hermes-otel-v1.32.0) (2026-10-18)


### Features

* **backends:** a headers_helper stands in for the static credential a type requires ([#583](https://github.com/briancaffey/hermes-otel/issues/583)) ([#599](https://github.com/briancaffey/hermes-otel/issues/599)) ([771d16d](https://github.com/briancaffey/hermes-otel/commit/771d16d6ad751bdbbfc3d43c99359139106c48a3))
* **backends:** headers_helper mints OTLP headers per backend and refreshes them once on 401/403 ([#483](https://github.com/briancaffey/hermes-otel/issues/483)) ([43e4c4e](https://github.com/briancaffey/hermes-otel/commit/43e4c4e22bf57263c77e4aa5076f174f1d252b7d))
* **backends:** one headers_helper refresh serves the traces, metrics and logs sessions of a backend ([#584](https://github.com/briancaffey/hermes-otel/issues/584)) ([#592](https://github.com/briancaffey/hermes-otel/issues/592)) ([dee2864](https://github.com/briancaffey/hermes-otel/commit/dee28649415e1d39b7f9838db9ad5c26e736e418))
* **config:** common_attributes stamped on every span, log record and metric point ([#480](https://github.com/briancaffey/hermes-otel/issues/480)) ([4531c55](https://github.com/briancaffey/hermes-otel/commit/4531c55a953422100d3121cff2f32c302e4cbfda))
* **config:** disable_metrics and disable_spans switch off individual instruments and span families ([#479](https://github.com/briancaffey/hermes-otel/issues/479)) ([8ea922e](https://github.com/briancaffey/hermes-otel/commit/8ea922ed25a1edf42700b1c5c10dbdc9a2b05aff))
* **hooks:** an auxiliary api.* call after the turn links to the ended root ([#588](https://github.com/briancaffey/hermes-otel/issues/588)) ([#590](https://github.com/briancaffey/hermes-otel/issues/590)) ([8bc2495](https://github.com/briancaffey/hermes-otel/commit/8bc24950608d809279754ccace5f17e9c4219d10))
* **metrics:** hermes.commit.count and a commit event when the terminal tool runs git commit ([#478](https://github.com/briancaffey/hermes-otel/issues/478)) ([63ff796](https://github.com/briancaffey/hermes-otel/commit/63ff796ed826406ae61c9a5284ae529a4df4e3b5))
* **otlp:** add gRPC transport and TLS/mTLS configuration ([#469](https://github.com/briancaffey/hermes-otel/issues/469)) ([2417cc1](https://github.com/briancaffey/hermes-otel/commit/2417cc15b1bd3fae5e59a6b34c4d477a7ffed92a))


### Bug Fixes

* **backends:** complete an OpenObserve endpoint given as a bare origin to /api/&lt;org&gt;/v1/traces ([#582](https://github.com/briancaffey/hermes-otel/issues/582)) ([#591](https://github.com/briancaffey/hermes-otel/issues/591)) ([1bd0f6a](https://github.com/briancaffey/hermes-otel/commit/1bd0f6a8f48aaa285aa6c8acc85062dfd97fc19f))
* **config:** host_metrics_gpu: off in yaml switches GPU probing off ([#563](https://github.com/briancaffey/hermes-otel/issues/563)) ([c655882](https://github.com/briancaffey/hermes-otel/commit/c65588240a18d1288d29a5fab1f4e8a80431970b))
* **dashboard:** a kind-filtered Tempo or Gigapipe card is timed as the matched span ([#598](https://github.com/briancaffey/hermes-otel/issues/598)) ([#601](https://github.com/briancaffey/hermes-otel/issues/601)) ([e845266](https://github.com/briancaffey/hermes-otel/commit/e84526686864df4dea6d1121081e2c20e6014a39))
* **dashboard:** a widened search without a kind cards the trace's root on every adapter ([#558](https://github.com/briancaffey/hermes-otel/issues/558)) ([#597](https://github.com/briancaffey/hermes-otel/issues/597)) ([f3787b2](https://github.com/briancaffey/hermes-otel/commit/f3787b2d7a499799203eb5b066a33adac6e2dd8d))
* **dashboard:** alias backend entries get their canonical type's UI link on the Settings card ([#557](https://github.com/briancaffey/hermes-otel/issues/557)) ([#593](https://github.com/briancaffey/hermes-otel/issues/593)) ([ab5653d](https://github.com/briancaffey/hermes-otel/commit/ab5653d76e20eebcdd04673b4443fe924ad09e7e))
* **dashboard:** one level-text list for the OpenObserve min_level filter ([#555](https://github.com/briancaffey/hermes-otel/issues/555)) ([86356bf](https://github.com/briancaffey/hermes-otel/commit/86356bf5c49bf7859a1faf7fab819d31e558144d))
* **semconv:** human_input spans classify as human_input, not other ([#556](https://github.com/briancaffey/hermes-otel/issues/556)) ([7f55634](https://github.com/briancaffey/hermes-otel/commit/7f5563454e5b5d4b08bd5df89756a58ce35f5089))
* **tracer:** config fingerprint on re-init, an unchanged config keeps the pipeline and a changed one rebuilds it ([#484](https://github.com/briancaffey/hermes-otel/issues/484)) ([7dc8bb2](https://github.com/briancaffey/hermes-otel/commit/7dc8bb25b4d4391480ef3f8fd831c6e8d87b94d0))


### Documentation

* **architecture:** module list after the milestone-16 split ([#565](https://github.com/briancaffey/hermes-otel/issues/565)) ([cc05a63](https://github.com/briancaffey/hermes-otel/commit/cc05a63663e7850f1c52b630b42fda4f3668446f))
* **config:** list the env overrides of list fields in the env-vars reference ([#587](https://github.com/briancaffey/hermes-otel/issues/587)) ([#589](https://github.com/briancaffey/hermes-otel/issues/589)) ([d1fb382](https://github.com/briancaffey/hermes-otel/commit/d1fb382fa7353fd9ec9571d510d4fcf12249828f))

## [1.31.0](https://github.com/briancaffey/hermes-otel/compare/hermes-otel-v1.30.0...hermes-otel-v1.31.0) (2026-10-17)


### Features

* **attributes:** gen_ai.provider.name and llm.provider use their convention's well-known spelling; the Hermes id stays in hermes.provider ([#475](https://github.com/briancaffey/hermes-otel/issues/475)) ([#495](https://github.com/briancaffey/hermes-otel/issues/495)) ([4b2e705](https://github.com/briancaffey/hermes-otel/commit/4b2e70534a9b0b4be6ca14fff44c4f7b0d815eab))
* **lgtm:** Agents: Hermes and Claude Code Grafana dashboard, generated, beside the community one ([#485](https://github.com/briancaffey/hermes-otel/issues/485)) ([22168a3](https://github.com/briancaffey/hermes-otel/commit/22168a3bd984483fdbf27c70e988cce51b4865e5))
* **metrics:** Claude Code metric-name compatibility (claude_code.*) and the Claude Code Grafana dashboard in the LGTM stack ([#485](https://github.com/briancaffey/hermes-otel/issues/485)) ([4c95d15](https://github.com/briancaffey/hermes-otel/commit/4c95d15cd48eb6925ef7818b979337ad55d496f7))
* **pipeline:** one TCP reachability probe per backend endpoint at init, logged per backend, and a reachability column in the status CLI ([#481](https://github.com/briancaffey/hermes-otel/issues/481)) ([#496](https://github.com/briancaffey/hermes-otel/issues/496)) ([bfa2b55](https://github.com/briancaffey/hermes-otel/commit/bfa2b55207a4940bb21d79817630ed32c8e7d3a6))
* **propagation:** HERMES_OTEL_TRACEPARENT parents every turn root under an outer span, not only inside a kanban worker ([#474](https://github.com/briancaffey/hermes-otel/issues/474)) ([#494](https://github.com/briancaffey/hermes-otel/issues/494)) ([6f07903](https://github.com/briancaffey/hermes-otel/commit/6f0790362cd00a28ef9fd043034a9b78338acf80))
* **resource:** os.type and host.arch on the Resource, in the OTel spellings ([#476](https://github.com/briancaffey/hermes-otel/issues/476)) ([#497](https://github.com/briancaffey/hermes-otel/issues/497)) ([2ac1891](https://github.com/briancaffey/hermes-otel/commit/2ac1891ce68ac16980a64d5e461aa256784f7790))


### Bug Fixes

* **config:** numeric settings are range-checked at load; out of range warns and keeps the default ([#487](https://github.com/briancaffey/hermes-otel/issues/487)) ([#491](https://github.com/briancaffey/hermes-otel/issues/491)) ([d1dad6a](https://github.com/briancaffey/hermes-otel/commit/d1dad6abf6a1083a91e0e7ae696f1e122c243396))
* **metrics:** hermes.session.count counts a session when this process first roots it, not only on on_session_start ([#473](https://github.com/briancaffey/hermes-otel/issues/473)) ([#490](https://github.com/briancaffey/hermes-otel/issues/490)) ([5a9f3f4](https://github.com/briancaffey/hermes-otel/commit/5a9f3f4c3e8fb9b92dba5feef3802af5f9cde25b))
* **pipeline:** exporters built without headers no longer inherit OTEL_EXPORTER_OTLP_*HEADERS from the shell ([#472](https://github.com/briancaffey/hermes-otel/issues/472)) ([#489](https://github.com/briancaffey/hermes-otel/issues/489)) ([a578cbf](https://github.com/briancaffey/hermes-otel/commit/a578cbfa17af89ddbd517183a018bef313e05be3))
* **settings:** derive the Settings tab's backend field lists from the manifest and BackendConfig ([#501](https://github.com/briancaffey/hermes-otel/issues/501)) ([5ab2da6](https://github.com/briancaffey/hermes-otel/commit/5ab2da691dd2d9bbbd4cee5d5285479bbfe47b6f))
* **spans:** children still open when a turn ends are ended, marked hermes.span.ended_by=sweep with a reason, and counted ([#477](https://github.com/briancaffey/hermes-otel/issues/477)) ([#493](https://github.com/briancaffey/hermes-otel/issues/493)) ([dcfd056](https://github.com/briancaffey/hermes-otel/commit/dcfd056aad6c7cabd001f8d42cb8e7eb489909ea))

## [1.30.0](https://github.com/briancaffey/hermes-otel/compare/hermes-otel-v1.29.0...hermes-otel-v1.30.0) (2026-10-14)


### Features

* **scenarios:** scenario harness: real Hermes runs (cli, resume, gateway, cron, kanban) with telemetry expectations ([#468](https://github.com/briancaffey/hermes-otel/issues/468)) ([7e5cff8](https://github.com/briancaffey/hermes-otel/commit/7e5cff87774ed846229e2bed1d3c1ff2bf23471e))


### Bug Fixes

* **spans:** a turn whose API attempts all fail ends failed, not finalized ([#471](https://github.com/briancaffey/hermes-otel/issues/471)) ([a215dd4](https://github.com/briancaffey/hermes-otel/commit/a215dd4bf377d7c1a7f3604b7bef4bc9af7a114d)), closes [#467](https://github.com/briancaffey/hermes-otel/issues/467)
* **spans:** hermes.cron.job_id on cron roots, parsed from the scheduler's session id ([#465](https://github.com/briancaffey/hermes-otel/issues/465)) ([080616f](https://github.com/briancaffey/hermes-otel/commit/080616f1e0a710c90bd4a3dc933763815a679ea1))
* **spans:** hermes.turn.number continues on a resumed session instead of restarting at 1 ([#466](https://github.com/briancaffey/hermes-otel/issues/466)) ([18e28c4](https://github.com/briancaffey/hermes-otel/commit/18e28c49ecc986680a1648f9639516ed7269b9fc))

## [1.29.0](https://github.com/briancaffey/hermes-otel/compare/hermes-otel-v1.28.0...hermes-otel-v1.29.0) (2026-10-13)


### Features

* **dashboard:** cost and tokens per agent: a by-agent table on the trace detail, sub-agent totals on the cards ([#447](https://github.com/briancaffey/hermes-otel/issues/447)) ([#463](https://github.com/briancaffey/hermes-otel/issues/463)) ([c4518b0](https://github.com/briancaffey/hermes-otel/commit/c4518b0727181d71d2c67abac9bfd8273ca74492))

## [1.28.0](https://github.com/briancaffey/hermes-otel/compare/hermes-otel-v1.27.1...hermes-otel-v1.28.0) (2026-10-13)


### Features

* **resource:** one service per profile with service_name_from_profile; gen_ai.agent.name from the named profile ([#395](https://github.com/briancaffey/hermes-otel/issues/395)) ([#460](https://github.com/briancaffey/hermes-otel/issues/460)) ([7af19fd](https://github.com/briancaffey/hermes-otel/commit/7af19fd79157e487dd7b8f3427333613bd6d09bf))

## [1.27.1](https://github.com/briancaffey/hermes-otel/compare/hermes-otel-v1.27.0...hermes-otel-v1.27.1) (2026-10-12)


### Documentation

* **backends:** Azure Monitor / Application Insights through the Collector folder's azuremonitor target ([#387](https://github.com/briancaffey/hermes-otel/issues/387)) ([e73eaa5](https://github.com/briancaffey/hermes-otel/commit/e73eaa5d4b24ab8a8dc4502ba856997a1eed2065)), closes [#228](https://github.com/briancaffey/hermes-otel/issues/228)

## [1.27.0](https://github.com/briancaffey/hermes-otel/compare/hermes-otel-v1.26.0...hermes-otel-v1.27.0) (2026-10-12)


### Features

* **kanban:** one trace per task run: the dispatcher hands its claim span to the worker through TRACEPARENT ([#388](https://github.com/briancaffey/hermes-otel/issues/388)) ([#446](https://github.com/briancaffey/hermes-otel/issues/446)) ([308b0eb](https://github.com/briancaffey/hermes-otel/commit/308b0eb7cd45a63b5ced5f8fc3663b6fdc935962))
* **metrics:** kanban board health from on_kanban_dispatch_tick and on_kanban_task_updated ([#397](https://github.com/briancaffey/hermes-otel/issues/397)) ([#450](https://github.com/briancaffey/hermes-otel/issues/450)) ([2599068](https://github.com/briancaffey/hermes-otel/commit/2599068abbc3b3947947795f3d1eac0c9f650aa3))
* **metrics:** observers for slash commands, human-input waits, skill lifecycle and transcriptions ([#400](https://github.com/briancaffey/hermes-otel/issues/400)) ([#456](https://github.com/briancaffey/hermes-otel/issues/456)) ([6a069e1](https://github.com/briancaffey/hermes-otel/commit/6a069e1ae26773bc796c5209a788058f2fc68e91))
* **spans:** cost and tokens per agent: subtree rollups on subagent.* spans, nested orchestrators counted once ([#390](https://github.com/briancaffey/hermes-otel/issues/390)) ([#448](https://github.com/briancaffey/hermes-otel/issues/448)) ([778b371](https://github.com/briancaffey/hermes-otel/commit/778b37167c1698e734d9225a7ef0d0379d80da1c))
* **spans:** hermes.turn.trigger on every turn root: user, cron, kanban, subagent, a2a, api, oneshot, curator, batch, system ([#394](https://github.com/briancaffey/hermes-otel/issues/394)) ([#445](https://github.com/briancaffey/hermes-otel/issues/445)) ([750170a](https://github.com/briancaffey/hermes-otel/commit/750170a6dd0568aa5a0b93c142802c6318480a81))
* **spans:** per-agent models on the agent-level spans: the child's model on subagent.*, model_inherited, and hermes.agent.model_override on every root ([#391](https://github.com/briancaffey/hermes-otel/issues/391)) ([#443](https://github.com/briancaffey/hermes-otel/issues/443)) ([e465c2a](https://github.com/briancaffey/hermes-otel/commit/e465c2ae06b265fd727355ea5d40a4affb690653))
* **spans:** time to first chunk on api spans, stopped turns end interrupted, verify nudges counted ([#396](https://github.com/briancaffey/hermes-otel/issues/396)) ([#451](https://github.com/briancaffey/hermes-otel/issues/451)) ([9f95cb1](https://github.com/briancaffey/hermes-otel/commit/9f95cb1ba88c717971ab4b75247d806a03ad896e))


### Bug Fixes

* **live_store:** close connections of exited threads so the gateway stops leaking 2 fds per worker thread ([#457](https://github.com/briancaffey/hermes-otel/issues/457)) ([1efb52e](https://github.com/briancaffey/hermes-otel/commit/1efb52e80afe1ea9983d33309e89cf4869a0d575))
* **spans:** delegation spans outlive the parent's turn and have their own TTL; stalled children are errors ([#392](https://github.com/briancaffey/hermes-otel/issues/392)) ([#435](https://github.com/briancaffey/hermes-otel/issues/435)) ([10f7d60](https://github.com/briancaffey/hermes-otel/commit/10f7d60ad5549a52d6345dc8d19b3a7647433963))


### Documentation

* observing a fleet: the guide, and a three-profile fleet demo read back from Jaeger ([#398](https://github.com/briancaffey/hermes-otel/issues/398)) ([#454](https://github.com/briancaffey/hermes-otel/issues/454)) ([1186be2](https://github.com/briancaffey/hermes-otel/commit/1186be200cc576d1dbd5c0f91301e5a63414ed96))

## [1.26.0](https://github.com/briancaffey/hermes-otel/compare/hermes-otel-v1.25.0...hermes-otel-v1.26.0) (2026-10-12)


### Features

* **backends:** retire the LangSmith run-tree client; type: langsmith is an OTLP preset that fans out like every other backend ([#421](https://github.com/briancaffey/hermes-otel/issues/421)) ([349b679](https://github.com/briancaffey/hermes-otel/commit/349b6793b139c0a01023a8001d92e889910eaf37))
* **spans:** auxiliary LLM calls as api.* spans with query_source (pre/post_auxiliary_call) ([#401](https://github.com/briancaffey/hermes-otel/issues/401)) ([68539b9](https://github.com/briancaffey/hermes-otel/commit/68539b960db76a4f125eca73a5c7cbfda428c61b)), closes [#389](https://github.com/briancaffey/hermes-otel/issues/389)


### Bug Fixes

* **spans:** traceloop.span.kind carries Traceloop's lowercase kinds (agent, tool, task, unknown) ([#385](https://github.com/briancaffey/hermes-otel/issues/385)) ([0d6789f](https://github.com/briancaffey/hermes-otel/commit/0d6789f603efb0f69d6c67c29bbb4bdfc63da47c)), closes [#382](https://github.com/briancaffey/hermes-otel/issues/382)
* the bugs the refactor audit found: Laminar signal_support, aspire status, Phoenix empty pages, secret precedence, Langfuse status probe, dashboard config path, settings report ([#413](https://github.com/briancaffey/hermes-otel/issues/413)) ([#416](https://github.com/briancaffey/hermes-otel/issues/416)) ([d6d76e0](https://github.com/briancaffey/hermes-otel/commit/d6d76e0d3dab7f44d4f0785c7d0b9a3a4ab4b2f3))

## [1.25.0](https://github.com/briancaffey/hermes-otel/compare/hermes-otel-v1.24.0...hermes-otel-v1.25.0) (2026-10-12)


### Features

* **backends:** explicit Agenta backend (type: agenta) with a traces dashboard adapter on the spans query API ([#378](https://github.com/briancaffey/hermes-otel/issues/378)) ([b36b221](https://github.com/briancaffey/hermes-otel/commit/b36b221f3df922d9c8a088c5c06069b277e130d1))
* **backends:** explicit Aspire Dashboard backend (type: aspire) with a traces + logs dashboard adapter on its read API ([#376](https://github.com/briancaffey/hermes-otel/issues/376)) ([580227c](https://github.com/briancaffey/hermes-otel/commit/580227c7efe399db9446bf4b432220f0415a7d16))
* **backends:** explicit ClickStack / HyperDX backend (type: clickstack) with a ClickHouse SQL dashboard adapter for traces, metrics and logs ([#374](https://github.com/briancaffey/hermes-otel/issues/374)) ([f113423](https://github.com/briancaffey/hermes-otel/commit/f1134233c58a1382bfae5a506e1ad6a172b2d07e))
* **backends:** explicit Gigapipe (qryn) backend (type: gigapipe) with the LGTM dashboard adapter on one port ([#377](https://github.com/briancaffey/hermes-otel/issues/377)) ([5c50e6e](https://github.com/briancaffey/hermes-otel/commit/5c50e6ed67b99048d3d39c30ebb52398102e3893))
* **backends:** explicit GreptimeDB backend (type: greptime) with per-signal headers and a traces + metrics + logs dashboard adapter ([#373](https://github.com/briancaffey/hermes-otel/issues/373)) ([adb8eaa](https://github.com/briancaffey/hermes-otel/commit/adb8eaa834874ceb8e35744c49fe7575254e18da))
* **backends:** explicit VictoriaTraces + VictoriaMetrics + VictoriaLogs backend (type: victoria) with per-signal endpoints and a Jaeger + Prometheus + LogsQL dashboard adapter ([#375](https://github.com/briancaffey/hermes-otel/issues/375)) ([4f64e0d](https://github.com/briancaffey/hermes-otel/commit/4f64e0da6cb078dddc78d9b20be3bb6ec34d46d1))
* **backends:** explicit Zipkin backend (type: zipkin) via the zipkin-otel image, with an API v2 dashboard adapter ([#372](https://github.com/briancaffey/hermes-otel/issues/372)) ([c20dcff](https://github.com/briancaffey/hermes-otel/commit/c20dcffce839a5f3bd936667b94c6626a2e0161e))
* **backends:** generic OpenTelemetry Collector folder with debug, otlphttp, Azure Monitor, AWS and Google Cloud targets (generic type: otlp) ([#380](https://github.com/briancaffey/hermes-otel/issues/380)) ([6f942ff](https://github.com/briancaffey/hermes-otel/commit/6f942ff4ba3206248bcd15cde9428ac9198cd4e6))
* **backends:** otel-desktop-viewer compose folder and otel-tui recipe (generic type: otlp) ([#379](https://github.com/briancaffey/hermes-otel/issues/379)) ([698252f](https://github.com/briancaffey/hermes-otel/commit/698252f3e8c2920dcca67d814a0a056383ae0e4d))
* **hooks:** kanban board transitions as spans, a counter and events, plus an end-to-end demo ([#362](https://github.com/briancaffey/hermes-otel/issues/362)) ([de4ae0a](https://github.com/briancaffey/hermes-otel/commit/de4ae0ae38336128718df5326ccdfe8169c183be))
* **hooks:** observe terminal output truncation and final response size through the transform hooks ([#360](https://github.com/briancaffey/hermes-otel/issues/360)) ([025a964](https://github.com/briancaffey/hermes-otel/commit/025a9642f19ed900e130db430c181a99c9c414e4)), closes [#33](https://github.com/briancaffey/hermes-otel/issues/33)
* **skill:** otel.py mcp-config derives the opentelemetry-mcp server config from the configured backends; the skill prefers the MCP tools when present ([#384](https://github.com/briancaffey/hermes-otel/issues/384)) ([4d674e8](https://github.com/briancaffey/hermes-otel/commit/4d674e83cd117ca3a7a16ec506786476510f550a)), closes [#304](https://github.com/briancaffey/hermes-otel/issues/304)


### Bug Fixes

* **catalog:** install as hermes_otel, render the entry under the merged name and disclosure ([#381](https://github.com/briancaffey/hermes-otel/issues/381)) ([aec9d9f](https://github.com/briancaffey/hermes-otel/commit/aec9d9f8105dfa040551583cdfbab8f6d21926a1)), closes [#134](https://github.com/briancaffey/hermes-otel/issues/134)


### Documentation

* **mcp:** verify Traceloop's opentelemetry-mcp against Hermes traces on Jaeger and Tempo, document the setup for Hermes, Claude Code and Cursor ([#383](https://github.com/briancaffey/hermes-otel/issues/383)) ([6abd6b1](https://github.com/briancaffey/hermes-otel/commit/6abd6b1057be61cffe984b75f4f3e607a71f2baa)), closes [#303](https://github.com/briancaffey/hermes-otel/issues/303)

## [1.24.0](https://github.com/briancaffey/hermes-otel/compare/hermes-otel-v1.23.0...hermes-otel-v1.24.0) (2026-10-11)


### Features

* **backends:** opik and langwatch entries drop the agent root's token roll-up (root_usage) so trace totals stop doubling ([#353](https://github.com/briancaffey/hermes-otel/issues/353)) ([768523b](https://github.com/briancaffey/hermes-otel/commit/768523b5a8985e4408ef6e3013ddf52d5453edb0))
* **resource:** kanban worker task id, board and run id on the Resource ([#357](https://github.com/briancaffey/hermes-otel/issues/357)) ([f0894ba](https://github.com/briancaffey/hermes-otel/commit/f0894ba5c2989a4932df1854da2f9208bf1df2c8))


### Bug Fixes

* **dashboard:** Langfuse v3 trace detail reads the exported span attributes, so the header shows the model and token roll-up ([#351](https://github.com/briancaffey/hermes-otel/issues/351)) ([863d516](https://github.com/briancaffey/hermes-otel/commit/863d5162fadd659d43ff5ccbc94a89d83dbee71b)), closes [#346](https://github.com/briancaffey/hermes-otel/issues/346)
* **logs:** export log records from one-shot (hermes -z) runs ([#358](https://github.com/briancaffey/hermes-otel/issues/358)) ([5d48bda](https://github.com/briancaffey/hermes-otel/commit/5d48bdaf5ec47a65264bbb46127a32ebc5a8cb39))


### Documentation

* **backends:** catalog what each backend does differently and the treatment hermes-otel gives it ([#356](https://github.com/briancaffey/hermes-otel/issues/356)) ([89ef1a9](https://github.com/briancaffey/hermes-otel/commit/89ef1a9df464076b854c9ab91a9aca9aaad0e1f3))
* **backends:** quirks catalog records root_usage as shipped, not as an open PR ([#359](https://github.com/briancaffey/hermes-otel/issues/359)) ([9899872](https://github.com/briancaffey/hermes-otel/commit/9899872e974cb15f5dcabbf17ae6897d93c78e25))

## [1.23.0](https://github.com/briancaffey/hermes-otel/compare/hermes-otel-v1.22.1...hermes-otel-v1.23.0) (2026-10-10)


### Features

* **backends:** add Comet Opik backend (type: opik) ([#328](https://github.com/briancaffey/hermes-otel/issues/328)) ([bd87de6](https://github.com/briancaffey/hermes-otel/commit/bd87de60520eaf712dc9c020386eb40a0c4280be)), closes [#220](https://github.com/briancaffey/hermes-otel/issues/220)
* **backends:** add Laminar backend (type: laminar) ([#329](https://github.com/briancaffey/hermes-otel/issues/329)) ([89ea286](https://github.com/briancaffey/hermes-otel/commit/89ea286e061adcd38df481825e4b4fa801a2da87)), closes [#223](https://github.com/briancaffey/hermes-otel/issues/223)
* **backends:** add LangWatch backend (type: langwatch) ([#330](https://github.com/briancaffey/hermes-otel/issues/330)) ([1e4a8d5](https://github.com/briancaffey/hermes-otel/commit/1e4a8d5fd39c363abf7a9f2f8862131097acce7f)), closes [#229](https://github.com/briancaffey/hermes-otel/issues/229)
* **backends:** add Latitude backend (type: latitude) ([#331](https://github.com/briancaffey/hermes-otel/issues/331)) ([fc2d59d](https://github.com/briancaffey/hermes-otel/commit/fc2d59d7454f826c37a9b074d3fd0536b5130936)), closes [#230](https://github.com/briancaffey/hermes-otel/issues/230)
* **backends:** add MLflow backend (type: mlflow) ([#326](https://github.com/briancaffey/hermes-otel/issues/326)) ([b22da78](https://github.com/briancaffey/hermes-otel/commit/b22da78dfc61d1ca6cd40abdadce916595390fc1)), closes [#221](https://github.com/briancaffey/hermes-otel/issues/221)
* **backends:** add OpenLIT backend (type: openlit) ([#324](https://github.com/briancaffey/hermes-otel/issues/324)) ([7d2682a](https://github.com/briancaffey/hermes-otel/commit/7d2682a424697df95ecbc5d544ce576768dd0f67)), closes [#222](https://github.com/briancaffey/hermes-otel/issues/222)
* **dashboard:** Jaeger adapter speaks Jaeger v2's /api/v3 query API ([#338](https://github.com/briancaffey/hermes-otel/issues/338)) ([d74c88e](https://github.com/briancaffey/hermes-otel/commit/d74c88ea1cb3b826acb02d418e2d567b0a318193))
* **dashboard:** Langfuse adapter reads Langfuse v4 (events_only) through the v2 observations and metrics APIs ([#340](https://github.com/briancaffey/hermes-otel/issues/340)) ([8662483](https://github.com/briancaffey/hermes-otel/commit/8662483d01710228fb95f90f436206b0d691ab94))


### Bug Fixes

* **dashboard:** epoch windows, bounded live-store readers, one home resolver, window defaults documented ([#341](https://github.com/briancaffey/hermes-otel/issues/341)) ([a1b1354](https://github.com/briancaffey/hermes-otel/commit/a1b1354db1ac04818da0147c4f5b8a74bf5a89c1))
* **dashboard:** OpenObserve events-only answers empty before the first event on current builds ([#335](https://github.com/briancaffey/hermes-otel/issues/335)) ([4d9e4af](https://github.com/briancaffey/hermes-otel/commit/4d9e4af17366a83bef52d7de209c068f4a293754))
* **dashboard:** Phoenix roots via parent_id on Phoenix 20; widened search is one card per trace ([#339](https://github.com/briancaffey/hermes-otel/issues/339)) ([b6e9429](https://github.com/briancaffey/hermes-otel/commit/b6e9429cf5833cd0b0c582dbf604f34a142dfe79))
* **dashboard:** Settings judges the config file's origin against the profile's home and marks deprecated spellings ([#342](https://github.com/briancaffey/hermes-otel/issues/342)) ([6c10bd3](https://github.com/briancaffey/hermes-otel/commit/6c10bd30fd0638c0b50a4e646271746f07b0e2b2))
* **dashboard:** SigNoz metrics open on the step grid so a short window keeps its first samples ([#336](https://github.com/briancaffey/hermes-otel/issues/336)) ([f134f37](https://github.com/briancaffey/hermes-otel/commit/f134f37780d0bee56dbc6276a8b97effa6afd878))
* **dashboard:** Tempo paging over-fetches the newest rows; a raw TraceQL query keeps min duration and reports replaced fields ([#334](https://github.com/briancaffey/hermes-otel/issues/334)) ([f723771](https://github.com/briancaffey/hermes-otel/commit/f7237715420e0ebd5974fd4d23c2a4205526470a))
* **dashboard:** the light theme applies, every Select has a name, expandable rows are not nested buttons ([#343](https://github.com/briancaffey/hermes-otel/issues/343)) ([692ec52](https://github.com/briancaffey/hermes-otel/commit/692ec529abfd8cdfcf536a34de4080298019bb95))
* **dashboard:** Uptrace logs filter by span via _parent_id; widened pages fetch per-trace rows and keep an exact cursor ([#337](https://github.com/briancaffey/hermes-otel/issues/337)) ([62db1b8](https://github.com/briancaffey/hermes-otel/commit/62db1b881288b00814243890902a59da82d642ec))
* **elastic:** dashboard follow-ups from the [#333](https://github.com/briancaffey/hermes-otel/issues/333) review; CSS-usage test accepts className: sites ([#345](https://github.com/briancaffey/hermes-otel/issues/345)) ([7e77b04](https://github.com/briancaffey/hermes-otel/commit/7e77b04351f53ad5ba1dbc0015e2886ecb23f66d))
* **elastic:** harden dashboard import script; make tool-duration panel render on all backends ([#333](https://github.com/briancaffey/hermes-otel/issues/333)) ([2ae8c2a](https://github.com/briancaffey/hermes-otel/commit/2ae8c2abf90564c4700ea44acf14cf78c5b0d7d3)), closes [#318](https://github.com/briancaffey/hermes-otel/issues/318)


### Documentation

* dashboard.md backend row. ([4d9e4af](https://github.com/briancaffey/hermes-otel/commit/4d9e4af17366a83bef52d7de209c068f4a293754))
* dashboard.md Uptrace row. ([62db1b8](https://github.com/briancaffey/hermes-otel/commit/62db1b881288b00814243890902a59da82d642ec))
* **dashboard:** list the six new backend types without a dashboard adapter ([#332](https://github.com/briancaffey/hermes-otel/issues/332)) ([a615a07](https://github.com/briancaffey/hermes-otel/commit/a615a07dba778300a5c82f9f94b2b12374bf49a7))
* **dashboard:** record the 2026-10-09 verification of every backend and the verify skill's results ([#344](https://github.com/briancaffey/hermes-otel/issues/344)) ([1663029](https://github.com/briancaffey/hermes-otel/commit/1663029a90eb554785445ba981ec9cc7d5ec32ba))

## [1.22.1](https://github.com/briancaffey/hermes-otel/compare/hermes-otel-v1.22.0...hermes-otel-v1.22.1) (2026-10-09)


### Documentation

* **backends:** bring every backend list up to date after Elastic and the compose layout ([#323](https://github.com/briancaffey/hermes-otel/issues/323)) ([e4696b8](https://github.com/briancaffey/hermes-otel/commit/e4696b8f23a3b4d0ad064adf51695a692afe4838))
* **backends:** one folder per local backend, compose stacks for every open-issue candidate ([#279](https://github.com/briancaffey/hermes-otel/issues/279)) ([0e701e3](https://github.com/briancaffey/hermes-otel/commit/0e701e314a775710046656e81bc1d4a057074ad6))

## [1.22.0](https://github.com/briancaffey/hermes-otel/compare/hermes-otel-v1.21.0...hermes-otel-v1.22.0) (2026-10-08)


### Features

* **backends:** add Elastic backend (type: elastic) ([#319](https://github.com/briancaffey/hermes-otel/issues/319)) ([dc117b2](https://github.com/briancaffey/hermes-otel/commit/dc117b2ffc8433dc91dfe31edc403d70b4f203b6))


### Bug Fixes

* **elastic:** review follow-ups for the Elastic backend ([#321](https://github.com/briancaffey/hermes-otel/issues/321)) ([9c4be6d](https://github.com/briancaffey/hermes-otel/commit/9c4be6d8df4ea2041d08c373bbece3b96ef7791b))

## [1.21.0](https://github.com/briancaffey/hermes-otel/compare/hermes-otel-v1.20.1...hermes-otel-v1.21.0) (2026-10-07)


### Features

* **dashboard:** backend verification harness and the adapter fixes it found ([#316](https://github.com/briancaffey/hermes-otel/issues/316)) ([94c4375](https://github.com/briancaffey/hermes-otel/commit/94c437540c803a2c820e6ee7dd45523eb348d210))


### Documentation

* website/docs/dashboard.md backend rows updated. ([94c4375](https://github.com/briancaffey/hermes-otel/commit/94c437540c803a2c820e6ee7dd45523eb348d210))

## [1.20.1](https://github.com/briancaffey/hermes-otel/compare/hermes-otel-v1.20.0...hermes-otel-v1.20.1) (2026-10-06)


### Bug Fixes

* **tracer:** flush every metric reader concurrently so one dead backend cannot starve the rest ([#314](https://github.com/briancaffey/hermes-otel/issues/314)) ([716a16a](https://github.com/briancaffey/hermes-otel/commit/716a16afc4e08650fc432d0df0bd3329ca51d24f)), closes [#300](https://github.com/briancaffey/hermes-otel/issues/300)

## [1.20.0](https://github.com/briancaffey/hermes-otel/compare/hermes-otel-v1.19.0...hermes-otel-v1.20.0) (2026-10-06)


### Features

* **dashboard:** adapter contract — declared filters, cursor paging, one error taxonomy, cached adapters, seven adapter fixes ([#309](https://github.com/briancaffey/hermes-otel/issues/309)) ([f0d913d](https://github.com/briancaffey/hermes-otel/commit/f0d913dcc8047e0c08cd5b46fc300037a8d6e677))
* **dashboard:** one card, cursor paging and URL state on every page; shell with mounted pages, error boundaries and profile forwarding; docs and verification ([#313](https://github.com/briancaffey/hermes-otel/issues/313)) ([f906b93](https://github.com/briancaffey/hermes-otel/commit/f906b934c8bff9085215e30b78143b601434e104))


### Bug Fixes

* **dashboard:** live store correctness and durability, settings masking gaps, live-route validation ([#308](https://github.com/briancaffey/hermes-otel/issues/308)) ([de48f45](https://github.com/briancaffey/hermes-otel/commit/de48f45b5018f0d03514162c81c28fb9cc9d7890))
* **dashboard:** type check, lint and page smoke tests in CI; host utilities the current Hermes no longer ships ([#307](https://github.com/briancaffey/hermes-otel/issues/307)) ([81fee75](https://github.com/briancaffey/hermes-otel/commit/81fee75475e84caaec6efe0da9a72283140a8ea3)), closes [#288](https://github.com/briancaffey/hermes-otel/issues/288)

## [1.19.0](https://github.com/briancaffey/hermes-otel/compare/hermes-otel-v1.18.2...hermes-otel-v1.19.0) (2026-10-04)


### Features

* **dashboard:** logs as a first-class signal in the Logs tab, CLI and every adapter ([#277](https://github.com/briancaffey/hermes-otel/issues/277)) ([be6232f](https://github.com/briancaffey/hermes-otel/commit/be6232f0335dc3175209296f1ce5cbf9771a15f6)), closes [#268](https://github.com/briancaffey/hermes-otel/issues/268)
* **logs:** a logs: config block with per-backend overrides, pipeline controls, one severity spelling ([#272](https://github.com/briancaffey/hermes-otel/issues/272)) ([fabf8eb](https://github.com/briancaffey/hermes-otel/commit/fabf8eb38bd5a9964537c7c160bf0c227341a556))
* **logs:** structured hermes.* and GenAI events from the hooks (off by default) ([#275](https://github.com/briancaffey/hermes-otel/issues/275)) ([e67e999](https://github.com/briancaffey/hermes-otel/commit/e67e999d64eb3d36569f73b1e6be66787d83e31c))


### Bug Fixes

* **ci:** retry and cache scanner downloads ([#274](https://github.com/briancaffey/hermes-otel/issues/274)) ([3585397](https://github.com/briancaffey/hermes-otel/commit/3585397dabbb1d938d1b888723f8f00547cb30fe))
* **logs:** one enrichment processor for every log sink: exact attribution, no host internals, redaction ([#270](https://github.com/briancaffey/hermes-otel/issues/270)) ([8edc21f](https://github.com/briancaffey/hermes-otel/commit/8edc21f573701100c26926b746d163345b755b15))


### Documentation

* **logs:** Logs and events guide, generated log-events reference with a drift test, privacy and batch-export sections ([#276](https://github.com/briancaffey/hermes-otel/issues/276)) ([35fab22](https://github.com/briancaffey/hermes-otel/commit/35fab227ccde7a9b532d0d6774bc73bb828ad99e))

## [1.18.2](https://github.com/briancaffey/hermes-otel/compare/hermes-otel-v1.18.1...hermes-otel-v1.18.2) (2026-10-02)


### Bug Fixes

* create the live store and debug.log owner-only (0600) ([#262](https://github.com/briancaffey/hermes-otel/issues/262)) ([d1be8d5](https://github.com/briancaffey/hermes-otel/commit/d1be8d58494685d6b20d2e92136b6945f02a85cb))
* declare the measured OpenTelemetry floor (&gt;=1.35) and test on it in CI ([#264](https://github.com/briancaffey/hermes-otel/issues/264)) ([79b24ac](https://github.com/briancaffey/hermes-otel/commit/79b24ac0cf18b17f4b8f027badccbd56e285db51))
* require an OTEL_* opt-in for vendor env-var mode; import dashboard backends through the package ([#255](https://github.com/briancaffey/hermes-otel/issues/255)) ([ea014c1](https://github.com/briancaffey/hermes-otel/commit/ea014c12e6a4d14e9b237d663eef8025abd9d35f))
* say why env-var mode ignored vendor credentials instead of going quiet ([#263](https://github.com/briancaffey/hermes-otel/issues/263)) ([9632e49](https://github.com/briancaffey/hermes-otel/commit/9632e4992664490b63cd22dc52fec680face89fe))


### Documentation

* describe the OTEL_* opt-in rule everywhere env-var mode is explained ([#261](https://github.com/briancaffey/hermes-otel/issues/261)) ([36bf1d8](https://github.com/briancaffey/hermes-otel/commit/36bf1d8c6b8017a506fedd1838039c1055d2582c))

## [1.18.1](https://github.com/briancaffey/hermes-otel/compare/hermes-otel-v1.18.0...hermes-otel-v1.18.1) (2026-09-29)


### Bug Fixes

* price API calls with Hermes's own cost estimate; declare PyYAML ([#253](https://github.com/briancaffey/hermes-otel/issues/253)) ([7a1d684](https://github.com/briancaffey/hermes-otel/commit/7a1d6846fb8e46e605f1115a7e304aafdd6addbb)), closes [#251](https://github.com/briancaffey/hermes-otel/issues/251) [#252](https://github.com/briancaffey/hermes-otel/issues/252)

## [1.18.0](https://github.com/briancaffey/hermes-otel/compare/hermes-otel-v1.17.1...hermes-otel-v1.18.0) (2026-09-27)


### Features

* **dashboard:** structured span views: conversations by role, markdown, tool calls, key/value JSON, with a structured/raw switch ([#249](https://github.com/briancaffey/hermes-otel/issues/249)) ([f55e9d2](https://github.com/briancaffey/hermes-otel/commit/f55e9d249092a1065b370e3dbe45159528184fc8))

## [1.17.1](https://github.com/briancaffey/hermes-otel/compare/hermes-otel-v1.17.0...hermes-otel-v1.17.1) (2026-09-26)


### Bug Fixes

* **logs:** stamp exported log records with the active span's trace context; turn-batch tests; adapter fixes ([#247](https://github.com/briancaffey/hermes-otel/issues/247)) ([78e3f3d](https://github.com/briancaffey/hermes-otel/commit/78e3f3d1118fc761b693636d37e2a706cae51a4b))

## [1.17.0](https://github.com/briancaffey/hermes-otel/compare/hermes-otel-v1.16.0...hermes-otel-v1.17.0) (2026-09-26)


### Features

* **dashboard:** metrics and logs adapters for SigNoz, Uptrace and LGTM, keyset-paged logs ([#243](https://github.com/briancaffey/hermes-otel/issues/243)) ([f4a138b](https://github.com/briancaffey/hermes-otel/commit/f4a138b497393375d8b414e29c4ea0dd8e8412f2))

## [1.16.0](https://github.com/briancaffey/hermes-otel/compare/hermes-otel-v1.15.1...hermes-otel-v1.16.0) (2026-09-25)


### Features

* **dashboard:** backend cards link to the backend UI and separate type support from export state ([#241](https://github.com/briancaffey/hermes-otel/issues/241)) ([10dda25](https://github.com/briancaffey/hermes-otel/commit/10dda257683cdcca2d206b0cd6db6fc1c2daaa98))

## [1.15.1](https://github.com/briancaffey/hermes-otel/compare/hermes-otel-v1.15.0...hermes-otel-v1.15.1) (2026-09-24)


### Bug Fixes

* **dashboard:** widen the metrics range select so "last 1h · 4 buckets" is not truncated ([#236](https://github.com/briancaffey/hermes-otel/issues/236)) ([f3e3a75](https://github.com/briancaffey/hermes-otel/commit/f3e3a752ea7346009c28ff0661c5082b82824837))

## [1.15.0](https://github.com/briancaffey/hermes-otel/compare/hermes-otel-v1.14.0...hermes-otel-v1.15.0) (2026-09-24)


### Features

* **metrics:** spec bucket boundaries, per-backend temporality, seconds histograms, label allow-list and cap ([#234](https://github.com/briancaffey/hermes-otel/issues/234)) ([6822eeb](https://github.com/briancaffey/hermes-otel/commit/6822eeb5d74c46ab713d2f376214846dfd5ea399)), closes [#233](https://github.com/briancaffey/hermes-otel/issues/233)

## [1.14.0](https://github.com/briancaffey/hermes-otel/compare/hermes-otel-v1.13.0...hermes-otel-v1.14.0) (2026-09-23)


### Features

* **profiles:** resolve the home per profile, stamp hermes.profile on spans, metrics and the resource ([#218](https://github.com/briancaffey/hermes-otel/issues/218)) ([4f7063c](https://github.com/briancaffey/hermes-otel/commit/4f7063cb7abb44d193967e9151e30d635c7ea246)), closes [#70](https://github.com/briancaffey/hermes-otel/issues/70)

## [1.13.0](https://github.com/briancaffey/hermes-otel/compare/hermes-otel-v1.12.0...hermes-otel-v1.13.0) (2026-09-22)


### Features

* **skill:** terminal query tool behind hermes_otel:observability: trace trees, sessions, stats, metrics, logs, SQL ([#216](https://github.com/briancaffey/hermes-otel/issues/216)) ([e7358ca](https://github.com/briancaffey/hermes-otel/commit/e7358ca105e513fc3d7ff49165e359ab253c603b))

## [1.12.0](https://github.com/briancaffey/hermes-otel/compare/hermes-otel-v1.11.0...hermes-otel-v1.12.0) (2026-09-21)


### Features

* **metrics:** table-driven instruments, units on every counter, OTLP names in the live store ([#210](https://github.com/briancaffey/hermes-otel/issues/210)) ([abeba16](https://github.com/briancaffey/hermes-otel/commit/abeba16da464b1649011d6ae36e9251002b37635)), closes [#95](https://github.com/briancaffey/hermes-otel/issues/95)


### Performance Improvements

* **hooks:** take the turn-end flush, LangSmith HTTP and live-store commits off the hook thread ([#213](https://github.com/briancaffey/hermes-otel/issues/213)) ([f3e5bab](https://github.com/briancaffey/hermes-otel/commit/f3e5babadf556f784e1a7efb46b19c8b25cd03f1))

## [1.11.0](https://github.com/briancaffey/hermes-otel/compare/hermes-otel-v1.10.0...hermes-otel-v1.11.0) (2026-09-20)


### Features

* **config:** content_capture setting, full content by default, one copy per payload, truncation markers ([#205](https://github.com/briancaffey/hermes-otel/issues/205)) ([aa7dac3](https://github.com/briancaffey/hermes-otel/commit/aa7dac33bc88d09ce1c25712163db41d6066f542)), closes [#199](https://github.com/briancaffey/hermes-otel/issues/199) [#74](https://github.com/briancaffey/hermes-otel/issues/74)
* **session:** consume on_session_finalize and on_session_reset — session summary metrics, deterministic cleanup, previous-session links ([#206](https://github.com/briancaffey/hermes-otel/issues/206)) ([e26bebb](https://github.com/briancaffey/hermes-otel/commit/e26bebb301d57beb1aba80785b15a22b8faa09ad)), closes [#29](https://github.com/briancaffey/hermes-otel/issues/29)

## [1.10.0](https://github.com/briancaffey/hermes-otel/compare/hermes-otel-v1.9.1...hermes-otel-v1.10.0) (2026-09-20)


### Features

* **dashboard:** Settings tab with every setting's value, source and description, raw and effective YAML, and the environment ([#203](https://github.com/briancaffey/hermes-otel/issues/203)) ([839ef83](https://github.com/briancaffey/hermes-otel/commit/839ef8335cbe8237af061a43c8b0c2383ca38b93)), closes [#202](https://github.com/briancaffey/hermes-otel/issues/202)


### Documentation

* dashboard page (tab and route), README pointer. ([839ef83](https://github.com/briancaffey/hermes-otel/commit/839ef8335cbe8237af061a43c8b0c2383ca38b93))

## [1.9.1](https://github.com/briancaffey/hermes-otel/compare/hermes-otel-v1.9.0...hermes-otel-v1.9.1) (2026-09-20)


### Bug Fixes

* **llm:** read the raw request_messages for full prompt capture, not Hermes's sanitised body ([#200](https://github.com/briancaffey/hermes-otel/issues/200)) ([7ea8b31](https://github.com/briancaffey/hermes-otel/commit/7ea8b31c878974de6b2e4e1bdea396e6c6f72943))

## [1.9.0](https://github.com/briancaffey/hermes-otel/compare/hermes-otel-v1.8.8...hermes-otel-v1.9.0) (2026-09-20)


### Features

* **dashboard:** indexed live store with server-side queries; dashboard docs page and API tests ([#193](https://github.com/briancaffey/hermes-otel/issues/193)) ([1aa01d2](https://github.com/briancaffey/hermes-otel/commit/1aa01d202bcf66e58475cf946b43ee23159d97ef))
* **dashboard:** one search bar for every source, and a Sessions view ([#197](https://github.com/briancaffey/hermes-otel/issues/197)) ([01ef037](https://github.com/briancaffey/hermes-otel/commit/01ef037c64061e0c9761dfca22789dc6adbe5247))
* **dashboard:** pick any configured backend per request; metrics and logs from backends that serve them ([#196](https://github.com/briancaffey/hermes-otel/issues/196)) ([87d360e](https://github.com/briancaffey/hermes-otel/commit/87d360e8fe53fcb4a59beccaab1704fc14c54e6d))
* **dashboard:** trace detail with summaries and links, metrics explorer, searchable logs ([#198](https://github.com/briancaffey/hermes-otel/issues/198)) ([1fe15c9](https://github.com/briancaffey/hermes-otel/commit/1fe15c9e53c26309c65e82a93510b2152e70bb05))

## [1.8.8](https://github.com/briancaffey/hermes-otel/compare/hermes-otel-v1.8.7...hermes-otel-v1.8.8) (2026-09-20)


### Bug Fixes

* **dashboard:** count each turn once, own the tab's CSS, real span counts, small copy fixes ([#191](https://github.com/briancaffey/hermes-otel/issues/191)) ([63e0e76](https://github.com/briancaffey/hermes-otel/commit/63e0e76e435457fbc954f8de0d41e560ec0e77e7)), closes [#178](https://github.com/briancaffey/hermes-otel/issues/178) [#179](https://github.com/briancaffey/hermes-otel/issues/179) [#180](https://github.com/briancaffey/hermes-otel/issues/180) [#188](https://github.com/briancaffey/hermes-otel/issues/188)

## [1.8.7](https://github.com/briancaffey/hermes-otel/compare/hermes-otel-v1.8.6...hermes-otel-v1.8.7) (2026-09-20)


### Documentation

* **manifest:** add the catalog disclosure sentence to the plugin description ([#175](https://github.com/briancaffey/hermes-otel/issues/175)) ([272748b](https://github.com/briancaffey/hermes-otel/commit/272748be4966086330c7ce3b67c4989a21818ce3)), closes [#174](https://github.com/briancaffey/hermes-otel/issues/174)

## [1.8.6](https://github.com/briancaffey/hermes-otel/compare/hermes-otel-v1.8.5...hermes-otel-v1.8.6) (2026-09-20)


### Bug Fixes

* **debug:** record export results and the SDK's export errors in debug.log; describe the log truthfully ([#171](https://github.com/briancaffey/hermes-otel/issues/171)) ([ab17131](https://github.com/briancaffey/hermes-otel/commit/ab17131016bc71660f865c67c0bc8bd9982d862b))

## [1.8.5](https://github.com/briancaffey/hermes-otel/compare/hermes-otel-v1.8.4...hermes-otel-v1.8.5) (2026-09-20)


### Bug Fixes

* **attributes:** no correlation.id without a host-supplied one; no skill name guessed from the path text ([#163](https://github.com/briancaffey/hermes-otel/issues/163)) ([72e9be5](https://github.com/briancaffey/hermes-otel/commit/72e9be513e74389681b878bcda01e9eae3eea862)), closes [#154](https://github.com/briancaffey/hermes-otel/issues/154) [#157](https://github.com/briancaffey/hermes-otel/issues/157)
* **attributes:** report the provider, response model and turn outcome Hermes actually gave; never the platform or a placeholder ([#162](https://github.com/briancaffey/hermes-otel/issues/162)) ([c421e5c](https://github.com/briancaffey/hermes-otel/commit/c421e5c71edf85f38e47adfd0ca53047508c2767))
* **backends:** complete any Langfuse endpoint to the OTLP traces URL ([#169](https://github.com/briancaffey/hermes-otel/issues/169)) ([2fb5456](https://github.com/briancaffey/hermes-otel/commit/2fb54564c9ef1a187302e2edeaf53951a4306636))
* **backends:** Phoenix is traces-only by default; stop claiming it takes OTLP metrics ([#164](https://github.com/briancaffey/hermes-otel/issues/164)) ([824a5d3](https://github.com/briancaffey/hermes-otel/commit/824a5d30b60b9b8d3b3d2ad906f6dda247d3e9a7)), closes [#160](https://github.com/briancaffey/hermes-otel/issues/160)
* **dashboard:** map OpenObserve columns back to the plugin's real attribute names ([#165](https://github.com/briancaffey/hermes-otel/issues/165)) ([c1d05df](https://github.com/briancaffey/hermes-otel/commit/c1d05df1c582be88a343895c06a1fdb1b61756eb)), closes [#158](https://github.com/briancaffey/hermes-otel/issues/158)
* **dashboard:** never show a substitute Phoenix project; mark the Langfuse synthetic root ([#166](https://github.com/briancaffey/hermes-otel/issues/166)) ([4650b65](https://github.com/briancaffey/hermes-otel/commit/4650b65619e5fced496aca10782fed7e69d7d552)), closes [#159](https://github.com/briancaffey/hermes-otel/issues/159)

## [1.8.4](https://github.com/briancaffey/hermes-otel/compare/hermes-otel-v1.8.3...hermes-otel-v1.8.4) (2026-09-20)


### Bug Fixes

* **skills:** take hermes.skill.path from evidence instead of building it from the name ([#151](https://github.com/briancaffey/hermes-otel/issues/151)) ([92379f1](https://github.com/briancaffey/hermes-otel/commit/92379f12a700460aad27898e0c5b6feac42659e2)), closes [#147](https://github.com/briancaffey/hermes-otel/issues/147)

## [1.8.3](https://github.com/briancaffey/hermes-otel/compare/hermes-otel-v1.8.2...hermes-otel-v1.8.3) (2026-09-20)


### Documentation

* **releasing:** correct which commit types cut a release ([#149](https://github.com/briancaffey/hermes-otel/issues/149)) ([05838f7](https://github.com/briancaffey/hermes-otel/commit/05838f731af54b9cfbfbead330d0ca4df69aa9ce))

## [1.8.2](https://github.com/briancaffey/hermes-otel/compare/hermes-otel-v1.8.1...hermes-otel-v1.8.2) (2026-09-19)


### Bug Fixes

* **tracer:** shutdown() and idempotent init(); stop the PerSession leak; lock shared state; per-backend headers win ([#145](https://github.com/briancaffey/hermes-otel/issues/145)) ([04bccd3](https://github.com/briancaffey/hermes-otel/commit/04bccd39991668a31765dfd0e02bdb7cf5385b92)), closes [#105](https://github.com/briancaffey/hermes-otel/issues/105)

## [1.8.1](https://github.com/briancaffey/hermes-otel/compare/hermes-otel-v1.8.0...hermes-otel-v1.8.1) (2026-09-19)


### Documentation

* add the catalog banner HTML source and a make banner target ([#143](https://github.com/briancaffey/hermes-otel/issues/143)) ([25ef20d](https://github.com/briancaffey/hermes-otel/commit/25ef20ddf4db7ba9e8f77d3a2f6e085a45093d04))

## [1.8.0](https://github.com/briancaffey/hermes-otel/compare/hermes-otel-v1.7.0...hermes-otel-v1.8.0) (2026-09-19)


### Features

* **tools:** attribute positively-classified floor blocks on the tool span ([#141](https://github.com/briancaffey/hermes-otel/issues/141)) ([1b66847](https://github.com/briancaffey/hermes-otel/commit/1b6684722dc77010556edab640d4c07f03275f6f))

## [1.7.0](https://github.com/briancaffey/hermes-otel/compare/hermes-otel-v1.6.2...hermes-otel-v1.7.0) (2026-09-19)


### Features

* plugin-catalog readiness — manifest v2, fail-closed MCP hook, catalog install docs, admission checks in CI ([#139](https://github.com/briancaffey/hermes-otel/issues/139)) ([1a929ae](https://github.com/briancaffey/hermes-otel/commit/1a929ae8b8db514938dd0c7c33c82f836f45dc7d))

## [1.6.2](https://github.com/briancaffey/hermes-otel/compare/hermes-otel-v1.6.1...hermes-otel-v1.6.2) (2026-09-19)


### Documentation

* **config:** one config surface — dataclass-driven loader and generated reference tables ([#126](https://github.com/briancaffey/hermes-otel/issues/126)) ([86383d9](https://github.com/briancaffey/hermes-otel/commit/86383d9db79e6cc30b7184831b5b1462aa7353d6))
* regenerate the span-attribute reference; rename session.* to agent/cron; fix onboarding ([#127](https://github.com/briancaffey/hermes-otel/issues/127)) ([595ea88](https://github.com/briancaffey/hermes-otel/commit/595ea889c5ce58537850bfd2f08740ea1459041c))
* slim the README to essentials; move non-plugin files out of the repo root ([#137](https://github.com/briancaffey/hermes-otel/issues/137)) ([625d77e](https://github.com/briancaffey/hermes-otel/commit/625d77e738efca2b4fb94c76c88144bf442ff6cf))

## [1.6.1](https://github.com/briancaffey/hermes-otel/compare/hermes-otel-v1.6.0...hermes-otel-v1.6.1) (2026-09-19)


### Bug Fixes

* **artifact:** ship only runtime files; keep the live store in HERMES_HOME; verify dist in CI ([#120](https://github.com/briancaffey/hermes-otel/issues/120)) ([c1ca5cd](https://github.com/briancaffey/hermes-otel/commit/c1ca5cdba17a4330e119ee4519195fa509c0dac5))

## [1.6.0](https://github.com/briancaffey/hermes-otel/compare/hermes-otel-v1.5.0...hermes-otel-v1.6.0) (2026-09-19)


### Features

* **metrics:** bounded metric labels and per-process service.instance.id ([#115](https://github.com/briancaffey/hermes-otel/issues/115)) ([0a87a9c](https://github.com/briancaffey/hermes-otel/commit/0a87a9ceb4a3c2caa9b3c10e2720b9b6632aa230))


### Documentation

* **reference:** add a metrics reference page; remove phantom metric names ([#118](https://github.com/briancaffey/hermes-otel/issues/118)) ([20a2534](https://github.com/briancaffey/hermes-otel/commit/20a25344543035f4a710967626b8fa0a3ea77566))

## [1.5.0](https://github.com/briancaffey/hermes-otel/compare/hermes-otel-v1.4.2...hermes-otel-v1.5.0) (2026-09-19)


### Features

* **config:** expand ${VAR} references in config.yaml header and backend values ([#112](https://github.com/briancaffey/hermes-otel/issues/112)) ([5505adb](https://github.com/briancaffey/hermes-otel/commit/5505adb60847a5b789b6bc9ddf85fb3246cfd075))


### Bug Fixes

* **backends:** env-configured backends keep logs, per-signal headers and resource attrs ([#110](https://github.com/briancaffey/hermes-otel/issues/110)) ([9743471](https://github.com/briancaffey/hermes-otel/commit/974347104e042394d1fbfa693446185dd9529f28))
* **hooks:** fail open on unexpected payload shapes; never raise into the agent loop ([#109](https://github.com/briancaffey/hermes-otel/issues/109)) ([4183bac](https://github.com/briancaffey/hermes-otel/commit/4183bacea037b0d389aa96ebbcea28a9c0077b2e))
* **release:** single version source — release-please bumps pyproject and plugin.yaml ([#111](https://github.com/briancaffey/hermes-otel/issues/111)) ([2fabc13](https://github.com/briancaffey/hermes-otel/commit/2fabc137827f8c4cc5a168310242a71a0f8bd510))

## [1.4.2](https://github.com/briancaffey/hermes-otel/compare/hermes-otel-v1.4.1...hermes-otel-v1.4.2) (2026-09-19)


### Bug Fixes

* **approvals:** count smart-guardian approvals as grants; export decided_by ([#107](https://github.com/briancaffey/hermes-otel/issues/107)) ([c59bbd4](https://github.com/briancaffey/hermes-otel/commit/c59bbd46fea16fe8ee7ce25648f2682b80d595ee))
* **hooks:** explicit result status beats a coarse hook error for governance blocks ([#108](https://github.com/briancaffey/hermes-otel/issues/108)) ([a5f896f](https://github.com/briancaffey/hermes-otel/commit/a5f896fb24b885ad6a78bf9552fcffe710e7752f)), closes [#106](https://github.com/briancaffey/hermes-otel/issues/106)
* **hooks:** preserve lifecycle timeout outcomes ([#86](https://github.com/briancaffey/hermes-otel/issues/86)) ([2b0e278](https://github.com/briancaffey/hermes-otel/commit/2b0e2786f43be6aead1d3760f2f6e35d98ad9fc2))

## [1.4.1](https://github.com/briancaffey/hermes-otel/compare/hermes-otel-v1.4.0...hermes-otel-v1.4.1) (2026-09-17)


### Bug Fixes

* make Hermes skill telemetry discoverable and correct ([#76](https://github.com/briancaffey/hermes-otel/issues/76)) ([3319fa0](https://github.com/briancaffey/hermes-otel/commit/3319fa00474b30e8c1756d1c16329225e1dca5b5))
* **skills:** keep outcome taxonomy, fail-open registration, bare skill names ([#85](https://github.com/briancaffey/hermes-otel/issues/85)) ([ba930f4](https://github.com/briancaffey/hermes-otel/commit/ba930f40842c2dc3caf0fd07dc9674849f4ff21e))

## [1.4.0](https://github.com/briancaffey/hermes-otel/compare/hermes-otel-v1.3.0...hermes-otel-v1.4.0) (2026-09-17)


### Features

* **metrics:** export prompt cache hit rate inputs ([#75](https://github.com/briancaffey/hermes-otel/issues/75)) ([304722b](https://github.com/briancaffey/hermes-otel/commit/304722b17c9c4c67085be6a8899dc2d095a50d82))


### Bug Fixes

* **metrics:** correct prompt-cache miss arithmetic and presence rule ([#83](https://github.com/briancaffey/hermes-otel/issues/83)) ([bc18ddf](https://github.com/briancaffey/hermes-otel/commit/bc18ddf0af1275758b3cbc0b2944484f79feb995))

## [1.3.0](https://github.com/briancaffey/hermes-otel/compare/hermes-otel-v1.2.0...hermes-otel-v1.3.0) (2026-09-06)


### Features

* **profiling:** add CPU/GPU/tool execution profiling ([#66](https://github.com/briancaffey/hermes-otel/issues/66)) ([7497441](https://github.com/briancaffey/hermes-otel/commit/7497441ccf156b9ed1f009fefe08935925bd7b42))

## [1.2.0](https://github.com/briancaffey/hermes-otel/compare/hermes-otel-v1.1.1...hermes-otel-v1.2.0) (2026-09-05)


### Features

* **skills:** add pr-review skill for maintainer PR reviews ([3d982cb](https://github.com/briancaffey/hermes-otel/commit/3d982cbe7f66ac8e038f10f48bb6efa40d86802d))

## [1.1.1](https://github.com/briancaffey/hermes-otel/compare/hermes-otel-v1.1.0...hermes-otel-v1.1.1) (2026-09-04)


### Bug Fixes

* **dashboard:** read $HERMES_HOME/hermes_otel.yaml and hide MCP pings behind a checkbox ([4ccda96](https://github.com/briancaffey/hermes-otel/commit/4ccda96ff1364bd6210fa1637aec0a8876c5b8f3))
* **dashboard:** read $HERMES_HOME/hermes_otel.yaml and hide MCP pings behind a checkbox ([1f0a2dc](https://github.com/briancaffey/hermes-otel/commit/1f0a2dce53b97aea25b93ffa633f794b95bb6912))
* **tracer:** drop successful MCP keepalive ping spans ([530df6e](https://github.com/briancaffey/hermes-otel/commit/530df6e3da27e4c1d0c5961e41d728159b8144b6))
* **tracer:** drop successful MCP keepalive ping spans ([73de88e](https://github.com/briancaffey/hermes-otel/commit/73de88e2b7cfd4d734c1f2efdc1c9862374d8f59)), closes [#62](https://github.com/briancaffey/hermes-otel/issues/62)

## [1.1.0](https://github.com/briancaffey/hermes-otel/compare/hermes-otel-v1.0.1...hermes-otel-v1.1.0) (2026-08-31)


### Features

* **backends:** add Parseable backend ([c680169](https://github.com/briancaffey/hermes-otel/commit/c680169457b67895a4f29bf50e6f244e4a9205c3))

## [1.0.1](https://github.com/briancaffey/hermes-otel/compare/hermes-otel-v1.0.0...hermes-otel-v1.0.1) (2026-08-31)


### Bug Fixes

* **hooks:** capture full prompt/response payloads on api.* spans ([0f5858f](https://github.com/briancaffey/hermes-otel/commit/0f5858fb590c5147e7ce421a153cbbd310d153d3))
* **hooks:** capture full prompt/response payloads on api.* spans ([c6b4e01](https://github.com/briancaffey/hermes-otel/commit/c6b4e0144222fd797368a4de0700286ea639af21))

## [1.0.0](https://github.com/briancaffey/hermes-otel/compare/hermes-otel-v0.11.0...hermes-otel-v1.0.0) (2026-08-22)


### ⚠ BREAKING CHANGES

* the install command is now `hermes plugins install briancaffey/hermes-otel/hermes_otel`. Existing installs recorded the old repository-root source, so `hermes plugins update` will not move them; re-install once (`hermes plugins remove hermes_otel` then the command above), saving `config.yaml` first if you have one.

### Bug Fixes

* **config:** keep config.yaml outside the plugin directory, pin dependency bounds ([c2844e4](https://github.com/briancaffey/hermes-otel/commit/c2844e48c6f57155f70e80bc3f191f4360f74f6b))
* **config:** keep config.yaml outside the plugin directory, pin dependency bounds ([821d097](https://github.com/briancaffey/hermes-otel/commit/821d0978dc762bc812b1d0e4f14610f3bd0f8c70))
* **examples,docs,tests:** clear every critical/high plugin-scan finding ([6b2150b](https://github.com/briancaffey/hermes-otel/commit/6b2150b9321bdd36907ba5271680429cae5920ed))
* ship a minimal install artifact instead of the whole repository ([115c569](https://github.com/briancaffey/hermes-otel/commit/115c5699f67c6a7028709234b915a85be41bd5bb))

## [0.11.0](https://github.com/briancaffey/hermes-otel/compare/hermes-otel-v0.10.0...hermes-otel-v0.11.0) (2026-07-10)


### Features

* **backends:** add Weave (W&B) backend ([b4b5183](https://github.com/briancaffey/hermes-otel/commit/b4b51836e96415c6b1435e50db667c30aa87974a))
* **backends:** add Weave (W&B) OTLP backend ([670e98f](https://github.com/briancaffey/hermes-otel/commit/670e98ff503e574994e6e64fa0d1294f4d7eefdf))

## [0.10.0](https://github.com/briancaffey/hermes-otel/compare/hermes-otel-v0.9.0...hermes-otel-v0.10.0) (2026-06-27)


### Features

* **dashboard:** complete rebuild — full Traces + Metrics + Logs, native theme ([7d2bcdf](https://github.com/briancaffey/hermes-otel/commit/7d2bcdfeb58006d3d837950e2ccade55fed10cc6))
* **dashboard:** esbuild build + tabbed shell + live "Live" view ([9824809](https://github.com/briancaffey/hermes-otel/commit/982480986dfa945b20f2e429dc8efe346d3a63fc))
* **dashboard:** esbuild build + tabbed shell + live "Live" view ([c732052](https://github.com/briancaffey/hermes-otel/commit/c732052aff5b8dfd4d9808e7e6cc46d377f50170))
* **dashboard:** in-process live telemetry store + /live API (zero-config foundation) ([fec9101](https://github.com/briancaffey/hermes-otel/commit/fec91018544a587c25012c33ac56c8b5e42f160a))
* **dashboard:** in-process live telemetry store + /live API (zero-config foundation) ([2e3f80a](https://github.com/briancaffey/hermes-otel/commit/2e3f80aab931ed60f2abbd45d69e3fdc210c8e06))
* **dashboard:** traces from live store, turn-grouped Live, quieter Logs ([3ef378e](https://github.com/briancaffey/hermes-otel/commit/3ef378e199cef69f6d29fb4f103939e47d572f29))
* **metrics:** emit OTel-standard GenAI metrics (gen_ai.client.*/gen_ai.agent.*) alongside hermes.* ([791ae35](https://github.com/briancaffey/hermes-otel/commit/791ae3581870ed3ae7d54c2946f2e2be1c5ff5ec))
* **metrics:** emit OTel-standard GenAI metrics alongside hermes.* ([70cc4ba](https://github.com/briancaffey/hermes-otel/commit/70cc4ba1d8db12c0bd2f466e3be282a8b6ff82aa)), closes [#38](https://github.com/briancaffey/hermes-otel/issues/38)
* **skills:** dev skills + self-registering observability skill ([2e5b4ba](https://github.com/briancaffey/hermes-otel/commit/2e5b4ba5f6e3332a1c0289b4086b6d6b2d766ea1))
* **spans:** capture API errors & retries (api_request_error) ([c2a036d](https://github.com/briancaffey/hermes-otel/commit/c2a036d80351d2f4350a3335b86c81f00d13362a))
* **spans:** capture API errors & retries (api_request_error) ([18b1aa1](https://github.com/briancaffey/hermes-otel/commit/18b1aa1beadd54824f608819ab8980fdfb629e2c))
* **spans:** human-in-the-loop approval spans (approval.&lt;pattern_key&gt;) ([d8ec5b1](https://github.com/briancaffey/hermes-otel/commit/d8ec5b1bb7915d21c52cde94d9ca5cf9a7953503))
* **spans:** human-in-the-loop approval spans (approval.&lt;pattern_key&gt;) ([1723784](https://github.com/briancaffey/hermes-otel/commit/172378435be25a7d4eecba2972a0f2f04245d158)), closes [#30](https://github.com/briancaffey/hermes-otel/issues/30)
* **spans:** model skills as execution-window spans (skill.&lt;name&gt;) ([517bd4c](https://github.com/briancaffey/hermes-otel/commit/517bd4c011453cb363cacda5df83fe25f092548e)), closes [#39](https://github.com/briancaffey/hermes-otel/issues/39)
* **spans:** model sub-agent delegation as a linked trace tree ([5dfe885](https://github.com/briancaffey/hermes-otel/commit/5dfe885e6a0bccf018d4b11fee3b742e93858bd4))
* **spans:** skill execution-window spans (skill.&lt;name&gt;) + observability skills ([67c644d](https://github.com/briancaffey/hermes-otel/commit/67c644d80982263ec19e86a6fd2e8fc477861140))
* **spans:** sub-agent delegation tree (subagent_start / subagent_stop) ([0c74460](https://github.com/briancaffey/hermes-otel/commit/0c744606496fd5c7c4928d27c58a41ebc80c994c))
* **usage:** capture reasoning output tokens ([a3ce136](https://github.com/briancaffey/hermes-otel/commit/a3ce136b4eb4d08bb0bc84229fd87ae9b6ceaff7)), closes [#40](https://github.com/briancaffey/hermes-otel/issues/40)
* **usage:** capture reasoning output tokens (gen_ai.usage.reasoning.output_tokens) ([b0148be](https://github.com/briancaffey/hermes-otel/commit/b0148be03ece14905876f9721574b206caabdeda))


### Bug Fixes

* **ci:** black formatting + make orphan-sweep subagent test deterministic ([3ccb952](https://github.com/briancaffey/hermes-otel/commit/3ccb95275c8586286a967fd74704a819912f8685))
* **dashboard:** back the live store with shared SQLite (cross-process) ([8316648](https://github.com/briancaffey/hermes-otel/commit/8316648dc5be4d8488f45e796b9dc4e4310bfb7d))
* **dashboard:** flamegraph as a top-line on each full-width span card ([ac98c7e](https://github.com/briancaffey/hermes-otel/commit/ac98c7e5271f14d2caa4ba7e0485a1ce50167270))
* **dashboard:** grid-aligned span waterfall with a shared time axis ([44e5e26](https://github.com/briancaffey/hermes-otel/commit/44e5e26425c7db1adce3c513b515989bc70ba474))
* **dashboard:** span detail as collapsible cards with a kind-colour top strip ([26c4036](https://github.com/briancaffey/hermes-otel/commit/26c403605f8036a1344578d208631c7b57ac24d4))
* **metrics:** label agent token usage with the real LLM provider ([93496d7](https://github.com/briancaffey/hermes-otel/commit/93496d76a7fc7946a7340f8604fbca7c5118dea4))

## [0.9.0](https://github.com/briancaffey/hermes-otel/compare/hermes-otel-v0.8.0...hermes-otel-v0.9.0) (2026-06-26)


### Features

* **hooks:** W3C traceparent propagation to MCP servers ([2ca6700](https://github.com/briancaffey/hermes-otel/commit/2ca6700e7e0f70bf46f605dbb6122721b2ade2ad))
* **hooks:** W3C traceparent propagation to MCP servers ([b794604](https://github.com/briancaffey/hermes-otel/commit/b794604554e0718fec4fc5c8d0fa7ac0565ad516))

## [0.8.0](https://github.com/briancaffey/hermes-otel/compare/hermes-otel-v0.7.0...hermes-otel-v0.8.0) (2026-06-24)


### Features

* **backends:** add first-class Honeycomb backend type ([3de6828](https://github.com/briancaffey/hermes-otel/commit/3de682873e4b9e3ba701d5686206e2691067b894))
* **backends:** add first-class Honeycomb backend type ([57ea5a5](https://github.com/briancaffey/hermes-otel/commit/57ea5a5dc851805e5694d444dbedd99c22086263)), closes [#20](https://github.com/briancaffey/hermes-otel/issues/20)

## [0.7.0](https://github.com/briancaffey/hermes-otel/compare/hermes-otel-v0.6.0...hermes-otel-v0.7.0) (2026-06-23)


### Features

* **hooks:** add GenAI semantic convention attributes ([c40012c](https://github.com/briancaffey/hermes-otel/commit/c40012c706092925b4f53b6bc2b46184c46e586f))
* **hooks:** add GenAI semantic convention attributes ([719e790](https://github.com/briancaffey/hermes-otel/commit/719e7907719dc03724d63afd828cb3994d71e408))

## [0.6.0](https://github.com/briancaffey/hermes-otel/compare/hermes-otel-v0.5.0...hermes-otel-v0.6.0) (2026-06-21)


### Features

* **config:** apply per-category preview_max_chars truncation limits ([f181591](https://github.com/briancaffey/hermes-otel/commit/f181591a323c55b80ee54d276c5c9132734b7473))
* **config:** apply per-category preview_max_chars truncation limits ([4688201](https://github.com/briancaffey/hermes-otel/commit/46882013b7db69fd454d00cbe87d0b064a157c3b))

## [0.5.0](https://github.com/briancaffey/hermes-otel/compare/hermes-otel-v0.4.0...hermes-otel-v0.5.0) (2026-06-07)


### Features

* allow disabling trace export per backend ([31ff25f](https://github.com/briancaffey/hermes-otel/commit/31ff25f1cfce9f2725ae2c0db347a91b467889e4))
* allow disabling trace export per backend ([4f6898e](https://github.com/briancaffey/hermes-otel/commit/4f6898e01755207cecdd7a1307244b22c1a15e31))

## [0.4.0](https://github.com/briancaffey/hermes-otel/compare/hermes-otel-v0.3.0...hermes-otel-v0.4.0) (2026-04-26)


### Features

* **dashboard:** add dashboard page for otel ([983814d](https://github.com/briancaffey/hermes-otel/commit/983814d48bad6fe4b0e2c145ea81772803395fed))
* **hook:** optional hook settings ([c86a583](https://github.com/briancaffey/hermes-otel/commit/c86a58391ca75910d76ab847e0928e789c7faee3))
* **hooks:** capture gateway sender id ([27a1fad](https://github.com/briancaffey/hermes-otel/commit/27a1fadeaf98ef750676ab55d91a52ea5b9acdea))
* **hooks:** capture gateway sender identity ([5db08d1](https://github.com/briancaffey/hermes-otel/commit/5db08d1a749d450b1c28fe7fd7204f77af28cb80))
* **hooks:** map sender id to user.id ([d6140c0](https://github.com/briancaffey/hermes-otel/commit/d6140c0098debd7024b19bd44d8b8c1ce4f0b59b))


### Bug Fixes

* **lint:** format code ([7721056](https://github.com/briancaffey/hermes-otel/commit/77210563592fbc73613d2cac12f04536b02b5b3d))

## [0.3.0](https://github.com/briancaffey/hermes-otel/compare/hermes-otel-v0.2.0...hermes-otel-v0.3.0) (2026-04-22)


### Features

* **backend:** remove generic backend, add uptrace and openobserve backends ([2b49e3d](https://github.com/briancaffey/hermes-otel/commit/2b49e3db986768b25f0280b855790159690eb8b6))
* **logs,lgtm:** add OTel logs pipeline and LGTM docker stack ([64cbf4d](https://github.com/briancaffey/hermes-otel/commit/64cbf4d70ff26c86a453846e8c88f755a9292c13))

## [0.2.0](https://github.com/briancaffey/hermes-otel/compare/hermes-otel-v0.1.0...hermes-otel-v0.2.0) (2026-04-19)


### Features

* **docs:** add docs site using docusaurus ([8f4caa0](https://github.com/briancaffey/hermes-otel/commit/8f4caa0ca3eae5be12543e099d1215072ac506d8))


### Bug Fixes

* **docs:** unblock build with webpackbar override and MDX escape ([eb00673](https://github.com/briancaffey/hermes-otel/commit/eb00673db3b639830e5925b814e2d05af0a9819f))
* **docs:** unblock Docusaurus build & deploy site ([9ac3fab](https://github.com/briancaffey/hermes-otel/commit/9ac3fabe20ce0980cbeb9aadb2ff02b85bdc89f4))

## 0.1.0 (2026-04-19)


### Features

* **batch:** add batching for multiple otel backends ([df6cce0](https://github.com/briancaffey/hermes-otel/commit/df6cce076dd0405684f62d9eda2d1630f5e297aa))
* **black:** format with black ([c4a7e83](https://github.com/briancaffey/hermes-otel/commit/c4a7e8339fb4b0c2ee1f8b7af6c8d958a4b1a018))
* **config:** add config details ([7a776b7](https://github.com/briancaffey/hermes-otel/commit/7a776b712e93d43137b31d7448951f26c51024de))
* **config:** add yaml/env config, per-turn summaries, orphan sweep, jaeger/tempo support ([efc1f26](https://github.com/briancaffey/hermes-otel/commit/efc1f26be5a63fcb0692934928fda609d11366bc))
* **contextvar:** replace threading.local with contextvar ([0fca6f6](https://github.com/briancaffey/hermes-otel/commit/0fca6f688b747740bf9006984ef95d5b49e5c85b))
* **contextvar:** replace threading.local with contextvar ([ea0fdb0](https://github.com/briancaffey/hermes-otel/commit/ea0fdb0664738fb6a514dace614bf0fff496016a))
* **gha:** add github actions for unit tests and various fixes ([4b8b751](https://github.com/briancaffey/hermes-otel/commit/4b8b7514605d148782f888884a4631320b323858))
* **metrics:** add otlp metrics ([6b2650b](https://github.com/briancaffey/hermes-otel/commit/6b2650bf5d06ee9afd281c4c803b196e8dccf76a))
* **otel:** add otel plugin for hermes agent ([9383853](https://github.com/briancaffey/hermes-otel/commit/9383853abae3db7623bbaacc19fef654a78d6577))
* **refactor:** phase 0 refactor ([008511d](https://github.com/briancaffey/hermes-otel/commit/008511d55e43b30550b88d87069a157521976342))
* **signoz:** add signoz support ([5d842b3](https://github.com/briancaffey/hermes-otel/commit/5d842b369a0cb26e92b4b87ad61dadfdd7ae5413))
* **tests:** add tests and refactor ([d7a97f9](https://github.com/briancaffey/hermes-otel/commit/d7a97f92e8f42e24f6ed028bdc49f786e026cb6a))


### Bug Fixes

* **gha:** defer relative imports in plugin __init__ to register() ([b70ca8b](https://github.com/briancaffey/hermes-otel/commit/b70ca8b93b0a068ba145cbdf458ca1868f268d4e))
* **gha:** fix for gha ([c215516](https://github.com/briancaffey/hermes-otel/commit/c215516b7905ff21469c22614fdefba1fff07905))
* **gha:** fix gha tests ([355bc01](https://github.com/briancaffey/hermes-otel/commit/355bc018b7f3b1721381b7164ec9d3585f912f2e))
* **gha:** use importlib import mode in pytest ([b84924e](https://github.com/briancaffey/hermes-otel/commit/b84924e801428e0333018ed6c0667ddceb7a6752))
* **misc:** various fixes ([2704676](https://github.com/briancaffey/hermes-otel/commit/2704676b2054ca8118a9f1c5bad9f56fe0fe4fba))
* **misc:** various fixes for span names ([cb44380](https://github.com/briancaffey/hermes-otel/commit/cb443809fac3bc0fa867eeaf5707e149f8bf7326))
