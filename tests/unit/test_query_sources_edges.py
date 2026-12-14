"""Small paths of :mod:`hermes_otel.query_sources`: a span that names its
own service, rows with no key, error rows and a session filter."""

from __future__ import annotations

import argparse

from hermes_otel import query_sources as qs


def test_a_span_keeps_its_own_service_name():
    payload = {
        "batches": [
            {
                "resource": {
                    "attributes": [{"key": "service.name", "value": {"stringValue": "res"}}]
                },
                "scopeSpans": [
                    {
                        "spans": [
                            {
                                "traceId": "t",
                                "spanId": "s",
                                "name": "n",
                                "attributes": [
                                    {"key": "service.name", "value": {"stringValue": "own"}}
                                ],
                            }
                        ]
                    }
                ],
            }
        ]
    }
    (span,) = qs.spans_from_otlp(payload)
    assert span["attributes"]["service.name"] == "own"


def test_sessions_skip_keyless_rows_and_count_errors():
    rows = [
        {"traceId": "", "session": None},
        {"traceId": "t1", "session": "s", "startNs": 1, "error": True},
        {"traceId": "t2", "session": "s", "startNs": 2},
    ]
    (row,) = qs.sessions_from_rows(rows)
    assert row["errors"] == 1 and row["turns"] == 2


class _Adapter:
    def __init__(self):
        self.filters = []

    def search(self, sf, start_s, end_s, limit):
        self.filters.append(sf)
        return {"traces": []}


def test_the_session_filter_reaches_the_adapter():
    adapter = _Adapter()
    f = argparse.Namespace(
        model=None,
        session="abc",
        tool=None,
        name=None,
        min_duration=None,
        status=None,
        text=None,
        limit=5,
    )
    assert qs.BackendSource(adapter, "x").traces(f, None, None) == []
    assert adapter.filters[0].attr_equals == {"hermes.session_id": "abc"}
