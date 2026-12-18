"""Parity harness: a repeatable, scored comparison of hermes-otel against NeMo Relay (#727).

Development material only; never installed (``hermes_otel/`` is the artifact).

- :mod:`parity.model`: one normalised shape for an export, with loaders for a
  committed fixture, a live export directory and in-memory OTel SDK spans.
- :mod:`parity.checks`: one function per check id, registered by id.
- :mod:`parity.report`: runs every check and writes the JSON and Markdown report.

``setup_home.py``, ``run.py`` and ``export.py`` are standard-library scripts that
produce a live export; see ``parity/README.md``.
"""
