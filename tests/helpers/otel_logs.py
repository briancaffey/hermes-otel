"""OTel log SDK names that moved between the 1.35 floor and 1.46.

1.39 renamed ``InMemoryLogExporter`` and ``LogExportResult`` (adding ``Record``)
and 1.46 removed the old names, along with the SDK's ``LoggingHandler``. Tests
import them from here so they run on every SDK the plugin accepts.
"""

from opentelemetry.sdk._logs import export as _log_export

from hermes_otel import log_handler as _lh

InMemoryLogExporter = (
    getattr(_log_export, "InMemoryLogRecordExporter", None) or _log_export.InMemoryLogExporter
)
LogExportResult = getattr(_log_export, "LogRecordExportResult", None) or _log_export.LogExportResult


def logging_handler(**kwargs):
    """The handler class the plugin resolved (the SDK's, or from 1.46 the one in
    opentelemetry-instrumentation-logging), built the way ``install_handler`` builds it."""
    return _lh.LoggingHandler(**kwargs, **_lh._HANDLER_KWARGS)
