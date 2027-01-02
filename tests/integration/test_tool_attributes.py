"""Integration tests for hermes.tool.* and hermes.skill.* attributes on tool spans."""

import json

import pytest
from _helpers import span_by_name as _span_by_name

from hermes_otel.hooks import (
    on_post_tool_call,
    on_pre_tool_call,
)
from hermes_otel.log_events import apply_content_mode
from hermes_otel.plugin_config import HermesOtelConfig
from hermes_otel.redaction import redact_attributes


class TestToolTargetAttributes:
    def test_target_attribute_from_path(self, inmemory_otel_setup):
        exporter, _ = inmemory_otel_setup
        on_pre_tool_call(tool_name="read", args={"path": "/tmp/foo.txt"}, task_id="t1")
        on_post_tool_call(
            tool_name="read", args={"path": "/tmp/foo.txt"}, result="contents", task_id="t1"
        )
        span = _span_by_name(exporter.get_finished_spans(), "execute_tool read")
        assert span.attributes["hermes.tool.target"] == "/tmp/foo.txt"

    def test_target_attribute_from_file_path(self, inmemory_otel_setup):
        exporter, _ = inmemory_otel_setup
        on_pre_tool_call(tool_name="edit", args={"file_path": "/etc/hosts"}, task_id="t1")
        on_post_tool_call(
            tool_name="edit", args={"file_path": "/etc/hosts"}, result="ok", task_id="t1"
        )
        span = _span_by_name(exporter.get_finished_spans(), "execute_tool edit")
        assert span.attributes["hermes.tool.target"] == "/etc/hosts"

    def test_command_attribute_from_command(self, inmemory_otel_setup):
        exporter, _ = inmemory_otel_setup
        on_pre_tool_call(tool_name="bash", args={"command": "ls -la"}, task_id="t1")
        on_post_tool_call(tool_name="bash", args={"command": "ls -la"}, result="ok", task_id="t1")
        span = _span_by_name(exporter.get_finished_spans(), "execute_tool bash")
        assert span.attributes["hermes.tool.command"] == "ls -la"

    def test_no_target_or_command_when_absent(self, inmemory_otel_setup):
        exporter, _ = inmemory_otel_setup
        on_pre_tool_call(tool_name="noop", args={"foo": "bar"}, task_id="t1")
        on_post_tool_call(tool_name="noop", args={"foo": "bar"}, result="ok", task_id="t1")
        span = _span_by_name(exporter.get_finished_spans(), "execute_tool noop")
        assert "hermes.tool.target" not in span.attributes
        assert "hermes.tool.command" not in span.attributes


class TestToolOutcomeAttribute:
    def test_completed_on_plain_result(self, inmemory_otel_setup):
        exporter, _ = inmemory_otel_setup
        on_pre_tool_call(tool_name="bash", args={}, task_id="t1")
        on_post_tool_call(tool_name="bash", args={}, result="ok", task_id="t1")
        span = _span_by_name(exporter.get_finished_spans(), "execute_tool bash")
        assert span.attributes["hermes.tool.outcome"] == "completed"

    def test_error_on_error_result(self, inmemory_otel_setup):
        exporter, _ = inmemory_otel_setup
        on_pre_tool_call(tool_name="bash", args={}, task_id="t1")
        on_post_tool_call(tool_name="bash", args={}, result='{"error": "boom"}', task_id="t1")
        span = _span_by_name(exporter.get_finished_spans(), "execute_tool bash")
        assert span.attributes["hermes.tool.outcome"] == "error"

    def test_explicit_status_overrides(self, inmemory_otel_setup):
        exporter, _ = inmemory_otel_setup
        on_pre_tool_call(tool_name="bash", args={}, task_id="t1")
        on_post_tool_call(tool_name="bash", args={}, result='{"status": "timeout"}', task_id="t1")
        span = _span_by_name(exporter.get_finished_spans(), "execute_tool bash")
        assert span.attributes["hermes.tool.outcome"] == "timeout"

    def test_lifecycle_timeout_overrides_plain_result(self, inmemory_otel_setup):
        exporter, _ = inmemory_otel_setup
        on_pre_tool_call(tool_name="terminal", args={}, task_id="t1")
        on_post_tool_call(
            tool_name="terminal",
            args={},
            result="Error executing tool 'terminal': timed out after 420.0s",
            task_id="t1",
            status="timeout",
            error_type="tool_timeout",
        )
        span = _span_by_name(exporter.get_finished_spans(), "execute_tool terminal")
        assert span.attributes["hermes.tool.outcome"] == "timeout"

    def test_floor_block_keeps_span_status_ok(self, inmemory_otel_setup):
        """A deny-rule / hardline block is a governance decision, not a failure (#106)."""
        from opentelemetry.trace import StatusCode

        exporter, _ = inmemory_otel_setup
        on_pre_tool_call(tool_name="terminal", args={"command": "echo x"}, task_id="t1")
        on_post_tool_call(
            tool_name="terminal",
            args={"command": "echo x"},
            result=(
                '{"output": "", "exit_code": -1, "error": "BLOCKED: this command matches '
                'the user-defined deny rule \'*x*\'.", "status": "blocked"}'
            ),
            task_id="t1",
            status="error",
            error_type="tool_error",
        )
        span = _span_by_name(exporter.get_finished_spans(), "execute_tool terminal")
        assert span.attributes["hermes.tool.outcome"] == "blocked"
        assert span.status.status_code == StatusCode.OK

    def test_timeout_does_not_flip_span_status_to_error(self, inmemory_otel_setup):
        """Per PRD: only `error` outcome maps to span status ERROR; timeouts stay OK."""
        from opentelemetry.trace import StatusCode

        exporter, _ = inmemory_otel_setup
        on_pre_tool_call(tool_name="bash", args={}, task_id="t1")
        on_post_tool_call(tool_name="bash", args={}, result='{"status": "timeout"}', task_id="t1")
        span = _span_by_name(exporter.get_finished_spans(), "execute_tool bash")
        assert span.status.status_code == StatusCode.OK

    def test_error_flips_span_status(self, inmemory_otel_setup):
        from opentelemetry.trace import StatusCode

        exporter, _ = inmemory_otel_setup
        on_pre_tool_call(tool_name="bash", args={}, task_id="t1")
        on_post_tool_call(tool_name="bash", args={}, result='{"error": "boom"}', task_id="t1")
        span = _span_by_name(exporter.get_finished_spans(), "execute_tool bash")
        assert span.status.status_code == StatusCode.ERROR


class TestSkillNameInference:
    def test_skill_name_attached_on_skills_path(self, inmemory_otel_setup):
        exporter, _ = inmemory_otel_setup
        args = {"path": "/repo/skills/monitor/SKILL.md"}
        on_pre_tool_call(tool_name="read", args=args, task_id="t1")
        on_post_tool_call(tool_name="read", args=args, result="ok", task_id="t1")
        span = _span_by_name(exporter.get_finished_spans(), "execute_tool read")
        assert span.attributes["hermes.skill.name"] == "monitor"

    def test_no_skill_on_regular_path(self, inmemory_otel_setup):
        exporter, _ = inmemory_otel_setup
        args = {"path": "/tmp/scratch.txt"}
        on_pre_tool_call(tool_name="read", args=args, task_id="t1")
        on_post_tool_call(tool_name="read", args=args, result="ok", task_id="t1")
        span = _span_by_name(exporter.get_finished_spans(), "execute_tool read")
        assert "hermes.skill.name" not in span.attributes

    def test_no_skill_on_optional_skills_references(self, inmemory_otel_setup):
        """Per PRD acceptance criteria — must NOT match /optional-skills/<n>/references/"""
        exporter, _ = inmemory_otel_setup
        args = {"path": "/repo/optional-skills/monitor/references/api.md"}
        on_pre_tool_call(tool_name="read", args=args, task_id="t1")
        on_post_tool_call(tool_name="read", args=args, result="ok", task_id="t1")
        span = _span_by_name(exporter.get_finished_spans(), "execute_tool read")
        assert "hermes.skill.name" not in span.attributes


class TestSkillInferredCounter:
    def test_counter_incremented_on_inference(self, inmemory_otel_with_metrics):
        span_exporter, metric_reader, _ = inmemory_otel_with_metrics
        args = {"path": "/repo/skills/builder/SKILL.md"}
        on_pre_tool_call(tool_name="read", args=args, task_id="t1")
        on_post_tool_call(tool_name="read", args=args, result="ok", task_id="t1")

        metric_reader.collect()
        data = metric_reader.get_metrics_data()
        metric_names = [
            m.name for rm in data.resource_metrics for sm in rm.scope_metrics for m in sm.metrics
        ]
        assert "hermes.skill.inferred" in metric_names


class TestGitCommitAttribute:
    """``hermes.tool.git_commit`` marks the terminal call that committed (#478)."""

    @staticmethod
    def _call(tool_name, command, result, task="t1", **kw):
        args = {"command": command}
        on_pre_tool_call(tool_name=tool_name, args=args, task_id=task, **kw)
        on_post_tool_call(tool_name=tool_name, args=args, result=result, task_id=task, **kw)

    def test_true_on_a_successful_commit(self, inmemory_otel_setup):
        exporter, _ = inmemory_otel_setup
        self._call(
            "terminal",
            "git add . && git commit -m 'add note'",
            '{"output": "[main 1234abc] add note", "exit_code": 0}',
        )
        span = _span_by_name(exporter.get_finished_spans(), "execute_tool terminal")
        assert span.attributes["hermes.tool.git_commit"] is True
        assert span.attributes["hermes.tool.outcome"] == "completed"

    def test_absent_when_the_commit_failed(self, inmemory_otel_setup):
        exporter, _ = inmemory_otel_setup
        self._call(
            "terminal",
            "git commit -m 'x'",
            '{"output": "nothing to commit, working tree clean", "exit_code": 1}',
        )
        span = _span_by_name(exporter.get_finished_spans(), "execute_tool terminal")
        assert "hermes.tool.git_commit" not in span.attributes

    def test_absent_for_other_commands_and_other_tools(self, inmemory_otel_setup):
        exporter, _ = inmemory_otel_setup
        self._call("terminal", "git commit-tree HEAD^{tree}", '{"output": "", "exit_code": 0}', "a")
        self._call("read_file", "git commit -m x", '{"output": "", "exit_code": 0}', "b")
        for name in ("execute_tool terminal", "execute_tool read_file"):
            span = _span_by_name(exporter.get_finished_spans(), name)
            assert "hermes.tool.git_commit" not in span.attributes


class TestRefusedBeforeThePreHook:
    """Hermes reports some refused calls with post_tool_call only (#754)."""

    def test_post_alone_still_records_the_call(self, inmemory_otel_setup):
        exporter, _ = inmemory_otel_setup
        result = (
            '{"error": "tool_call to \'todo_list\' failed argument validation at '
            'arguments.todos[2] (required). The tool was NOT invoked."}'
        )
        on_post_tool_call(
            tool_name="tool_call",
            args={"calls": [{"name": "todo_list"}]},
            result=result,
            task_id="t1",
            tool_call_id="call-refused",
            status="blocked",
        )
        spans = [s for s in exporter.get_finished_spans() if s.name == "execute_tool tool_call"]
        assert len(spans) == 1
        assert spans[0].attributes["gen_ai.tool.call.id"] == "call-refused"
        assert spans[0].attributes["hermes.tool.outcome"] == "blocked"

    def test_a_normal_call_gets_one_span(self, inmemory_otel_setup):
        exporter, _ = inmemory_otel_setup
        on_pre_tool_call(tool_name="read", args={}, task_id="t1", tool_call_id="c1")
        on_post_tool_call(tool_name="read", args={}, result="ok", task_id="t1", tool_call_id="c1")
        assert [s.name for s in exporter.get_finished_spans()].count("execute_tool read") == 1


class TestClippedContentKeepsSecretsMasked:
    """Arguments, results and log events are cut to a preview; the cut comes after masking."""

    SECRET = "ghp_" + "Z" * 36
    LONG = "x\n" + SECRET + "\n" + "ordinary line\n" * 1000

    def test_arguments_and_results(self, inmemory_otel_setup):
        exporter, _ = inmemory_otel_setup
        on_pre_tool_call(
            tool_name="write_file", args={"content": self.LONG}, task_id="t", tool_call_id="c"
        )
        on_post_tool_call(
            tool_name="write_file",
            args={},
            result=json.dumps({"output": self.LONG}),
            task_id="t",
            tool_call_id="c",
        )
        attrs = _span_by_name(exporter.get_finished_spans(), "execute_tool write_file").attributes
        for side, names in {
            "input": ("input.value", "gen_ai.tool.call.arguments"),
            "output": ("output.value", "gen_ai.tool.call.result"),
        }.items():
            for name in names:
                assert self.SECRET not in attrs[name] and "ordinary line" in attrs[name]
            assert attrs[f"hermes.preview.{side}.truncated"] is True
            assert attrs[f"hermes.preview.{side}.original_chars"] > 14_000

    def test_log_event_previews(self):
        value = json.dumps({"content": self.LONG})
        out = apply_content_mode({"gen_ai.tool.call.arguments": value}, "preview", 1200)
        assert self.SECRET not in out["gen_ai.tool.call.arguments"]


class TestToolResultIsStructured:
    """gen_ai.tool.call.result is single-level JSON: one json.loads succeeds."""

    def _tool_span(self, exporter, name):
        return _span_by_name(exporter.get_finished_spans(), name)

    def test_dict_result_is_json_not_repr(self, inmemory_otel_setup):
        exporter, _ = inmemory_otel_setup
        on_pre_tool_call(
            tool_name="terminal", args={"command": "ls"}, task_id="t1", session_id="s1"
        )
        on_post_tool_call(
            tool_name="terminal",
            args={"command": "ls"},
            result={"output": "file.txt", "returncode": 0},
            task_id="t1",
            session_id="s1",
        )
        span = self._tool_span(exporter, "execute_tool terminal")
        result = span.attributes["gen_ai.tool.call.result"]
        assert json.loads(result) == {"output": "file.txt", "returncode": 0}
        # output.value stays a display preview of the raw result (its repr,
        # not the JSON form) — consumers of the parsed result use
        # gen_ai.tool.call.result.
        assert span.attributes["output.value"] == str({"output": "file.txt", "returncode": 0})
        # hermes.tool.result.chars counts the JSON form, not the repr.
        assert span.attributes["hermes.tool.result.chars"] == len(
            json.dumps({"output": "file.txt", "returncode": 0})
        )

    def test_plain_text_result_is_a_json_string(self, inmemory_otel_setup):
        exporter, _ = inmemory_otel_setup
        on_pre_tool_call(tool_name="read_file", args={"path": "a.txt"}, task_id="t1")
        on_post_tool_call(
            tool_name="read_file", args={"path": "a.txt"}, result="contents", task_id="t1"
        )
        span = self._tool_span(exporter, "execute_tool read_file")
        assert json.loads(span.attributes["gen_ai.tool.call.result"]) == "contents"

    def test_json_string_result_is_not_double_encoded(self, inmemory_otel_setup):
        exporter, _ = inmemory_otel_setup
        on_pre_tool_call(tool_name="skill_view", args={"name": "x"}, task_id="t1")
        raw = '{"success": true}'
        on_post_tool_call(tool_name="skill_view", args={"name": "x"}, result=raw, task_id="t1")
        span = self._tool_span(exporter, "execute_tool skill_view")
        assert span.attributes["gen_ai.tool.call.result"] == raw
        assert json.loads(span.attributes["gen_ai.tool.call.result"])["success"] is True

    def test_clipped_result_json_carries_the_result_marker(self, inmemory_otel_setup):
        """At the preview cap the JSON is cut deterministically and the cut
        is declared: hermes.preview.result.{truncated,original_chars}."""
        exporter, plugin = inmemory_otel_setup
        plugin.config = HermesOtelConfig(tool_output_preview_max_chars=50)
        big = {"output": "y" * 2000}
        on_pre_tool_call(tool_name="terminal", args={"command": "gen"}, task_id="t1")
        on_post_tool_call(tool_name="terminal", args={"command": "gen"}, result=big, task_id="t1")
        span = self._tool_span(exporter, "execute_tool terminal")
        result = span.attributes["gen_ai.tool.call.result"]
        assert len(result) == 50 and result.endswith("...")
        assert span.attributes["hermes.preview.result.truncated"] is True
        assert span.attributes["hermes.preview.result.original_chars"] == len(
            json.dumps(big, ensure_ascii=False)
        )
        # output.value is clipped the same way, under its own marker.
        assert span.attributes["hermes.preview.output.truncated"] is True

    def _result_attrs(self, exporter, tool, result):
        on_pre_tool_call(tool_name=tool, args={}, task_id="t1", tool_call_id="c1")
        on_post_tool_call(tool_name=tool, args={}, result=result, task_id="t1", tool_call_id="c1")
        return self._tool_span(exporter, f"execute_tool {tool}").attributes

    def test_clipped_plain_text_still_parses(self, inmemory_otel_setup):
        exporter, plugin = inmemory_otel_setup
        plugin.config = HermesOtelConfig(tool_output_preview_max_chars=50)
        text = 'say "hi"\n' * 100
        attrs = self._result_attrs(exporter, "note", text)
        value = attrs["gen_ai.tool.call.result"]
        assert len(value) <= 50  # quotes and escapes count towards the limit
        assert json.loads(value).startswith('say "hi"\nsay') and json.loads(value).endswith("...")
        assert attrs["hermes.preview.result.truncated"] is True
        assert attrs["hermes.preview.result.original_chars"] == len(text)

    @pytest.mark.parametrize("limit", [1, 3, 5, 50])
    def test_text_that_only_its_escapes_push_over_the_limit(self, inmemory_otel_setup, limit):
        exporter, plugin = inmemory_otel_setup
        plugin.config = HermesOtelConfig(tool_output_preview_max_chars=limit)
        attrs = self._result_attrs(exporter, "note", '"' * limit)
        value = attrs.get("gen_ai.tool.call.result")
        if limit < 3:
            assert value is None  # no room for even a quoted character
        else:
            assert len(value) <= limit and isinstance(json.loads(value), str)
            assert attrs["hermes.preview.result.truncated"] is True
            assert attrs["hermes.preview.result.original_chars"] == limit

    def test_that_second_cut_masks_first_too(self, inmemory_otel_setup):
        """The text fits the limit; its escapes do not, and the cut lands in the secret."""
        exporter, plugin = inmemory_otel_setup
        secret = "ghp_" + "Z" * 36
        for lead in range(20, 60):
            exporter.clear()
            text = '"' * lead + " " + secret + " end"
            plugin.config = HermesOtelConfig(tool_output_preview_max_chars=len(text))
            attrs = self._result_attrs(exporter, "note", text)
            assert "ZZZZZZ" not in attrs["gen_ai.tool.call.result"], lead

    def test_ansi_escapes_are_stripped_from_plain_text(self, inmemory_otel_setup):
        exporter, _ = inmemory_otel_setup
        attrs = self._result_attrs(exporter, "note", "\x1b[31mred\x1b[0m\nok")
        assert json.loads(attrs["gen_ai.tool.call.result"]) == "red\nok"
        assert attrs["output.value"] == "red ok"  # the preview is one line

    def test_indentation_survives_in_arguments_and_result(self, inmemory_otel_setup):
        """A patch or a file read through the span is still code (theater mode)."""
        exporter, _ = inmemory_otel_setup
        code = "def f(x):\n    if x:\n        return 1"
        attrs = self._result_attrs(exporter, "read_file", json.dumps({"content": code}))
        assert json.loads(attrs["gen_ai.tool.call.result"])["content"] == code
        assert "    if x" not in attrs["output.value"]

    def test_a_full_mcp_result_is_not_marked_truncated(self, inmemory_otel_setup):
        exporter, plugin = inmemory_otel_setup
        plugin.config = HermesOtelConfig(tool_output_preview_max_chars=50, content_capture="full")
        big = {"output": "y" * 2000}
        attrs = self._result_attrs(exporter, "mcp_x", big)
        assert json.loads(attrs["gen_ai.tool.call.result"]) == big
        assert "hermes.preview.result.truncated" not in attrs
        assert attrs["hermes.preview.output.truncated"] is True

    @pytest.mark.parametrize("tail", ["\nend", "\n" + "ordinary output\n" * 200])
    @pytest.mark.parametrize("tool", ["note", "mcp_note"])
    def test_a_secret_on_its_own_line_is_redacted(self, inmemory_otel_setup, tool, tail):
        exporter, plugin = inmemory_otel_setup
        plugin.config = HermesOtelConfig(content_capture="full")
        secret = "sk-" + "ant-" + "abcdefghij" * 4
        attrs = dict(self._result_attrs(exporter, tool, "config:\n" + secret + tail))
        redact_attributes(attrs)
        assert secret not in attrs["gen_ai.tool.call.result"]
        assert json.loads(attrs["gen_ai.tool.call.result"]).startswith("config:")
