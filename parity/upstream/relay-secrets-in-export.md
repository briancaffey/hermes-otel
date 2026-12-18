# NeMo Relay: secrets in the prompt are exported verbatim

**Where to file:** NeMo Relay, https://github.com/NVIDIA/NeMo-Relay (not filed).
**Kind:** security / privacy.

## Summary

A prompt that contains an API key and a `password=` value is exported by Relay unchanged,
to every configured backend. With the same prompt in the same Hermes process, hermes-otel's
export contains neither value, because it passes span attributes and log bodies through
Hermes's own redactor before export.

## Reproduce

Scenario `secret-in-prompt` in [`parity/scenarios.json`](../scenarios.json). Its prompt holds
a fake key and password made for the test (`sk-test-CMPFAKE…` and `password=hunter2-cmp-fake`;
neither is a real credential):

```bash
python3 parity/run.py --dir .parity --only secret-in-prompt
python3 parity/export.py --dir .parity
make parity-report     # checks redaction.api_key_absent and redaction.password_absent
```

## Evidence (run of 2026-12-14 01:31 UTC)

From `parity/reports/2026-12-13-3771e2b.json`:

| Check | hermes-otel | Relay |
|---|---|---|
| `redaction.api_key_absent`: occurrences of the test key in the export | 0 | 6 |
| `redaction.password_absent`: occurrences of the test password | 0 | 6 |

Where the twelve Relay occurrences are, counted in `.parity/data/` (the key and the password
each appear in the same places):

| Backend | Field | Key | Password |
|---|---|---|---|
| OpenObserve | `gen_ai.input.messages` | 2 | 2 |
| Phoenix | `input.value` | 2 | 2 |
| Phoenix | span attributes | 2 | 2 |

The 2026-12-13 experiment (`experiments/nemo-relay/`) saw the same with hermes-otel 1.34.

## Expected

Either a redaction pass on by default for message content, or a documented setting that
turns one on. Relay has a `pii_redaction` component; the harness did not configure it, so
the report should ask whether it covers this case and whether it should be on by default.

## Not checked

Relay's `pii_redaction` component; the `full` endpoint type; the ATOF file.
