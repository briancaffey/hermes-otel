#!/usr/bin/env python3
"""Run the parity scenarios through the scratch home built by ``parity/setup_home.py``.

    python3 parity/run.py [--dir X] [--quick | --only a,b | --subset NAME] [--fresh] [--force] [--token T]

X defaults to ``$PARITY_DIR`` or ``.parity/`` (home in X/home, turns run in
X/work). ``--quick`` runs the eight scenarios listed under ``quick`` in
``parity/scenarios.json``; the default is all 30. Every prompt gets
`` [CMP-<id>-<token>]`` appended (``-t<n>`` for multi-turn scenarios, ``-s<n>``
for concurrent gateway sessions) so both instrumentations' records of a turn
can be paired. One record per turn is appended to X/manifest.json; scenarios
already recorded under the current token are skipped unless ``--force``.
``--fresh`` starts a new measurement: the old manifest is kept as
``manifest.<token>.json`` and a new token is drawn. Scenarios marked
``known_broken`` still run (the report leaves them out).

Modes, adapted from scripts/scenarios/run.py to a HERMES_HOME instead of a
profile: cli (``chat -Q --yolo -q``), oneshot (``-z``), resume (``chat -r``),
gateway (a foreground ``gateway run`` with the API server on a private
loopback port and a throwaway key; ``POST /v1/runs``), cron (``cron create``
/ ``cron run`` / ``cron rm``), kanban (one card on a scenario-private board).
A scenario's ``config_overlay`` is appended to
config.yaml and the file is restored byte for byte afterwards; the home's
gateway is stopped around any config change so the next turn starts fresh.

Standard library only.
"""

from __future__ import annotations

import argparse
import concurrent.futures as cf
import datetime as dt
import json
import os
import random
import re
import secrets
import signal
import socket
import sqlite3
import subprocess
import sys
import time
import urllib.error
import urllib.request
from pathlib import Path
from typing import Any, Dict, List, Optional

HERE = Path(__file__).resolve().parent
REPO = HERE.parent
# `make parity-run` starts this file as a script, so the repo root is not on
# sys.path yet and `import parity` would fail.
if str(REPO) not in sys.path:
    sys.path.insert(0, str(REPO))

from parity.probes import API_KEY_PROBE  # noqa: E402

SESSION_RE = re.compile(r"^session_id:\s*(\S+)\s*$", re.M)
CRON_ID_RE = re.compile(r"(?:Created job|job[_ ]id)[:\s]+([0-9a-zA-Z_-]{4,})", re.I)
RATE_RE = re.compile(
    r"(?:HTTP|status|Error code|code)[^\n]{0,20}\b(429|50[0-4])\b|Too Many Requests|rate.?limit",
    re.I,
)
TURN_TIMEOUT = 300.0

SKILL = """\
---
name: cmp-inventory-report
description: Report the line count and the header line of a data file (for the comparison run).
---

# cmp-inventory-report

When asked to follow this skill for a file:

1. Run `wc -l <file>` with the terminal tool.
2. Run `head -1 <file>` with the terminal tool.
3. Reply with both results: the number of lines, then the header line.
"""


def iso(t: float) -> str:
    return dt.datetime.fromtimestamp(t, dt.timezone.utc).isoformat()


def log(msg: str) -> None:
    print(msg, flush=True)


def big_text() -> str:
    """About 6,000 characters of filler with the word 'gear' exactly 7 times."""
    rng = random.Random(20261213)
    words = (
        "bolt nut washer shelf crate pallet order ledger stock supplier invoice "
        "carton bracket hinge spring valve gasket rivet clamp lever widget sprocket "
        "spindle bearing pulley chain belt flange coupling bushing"
    ).split()
    pieces: List[str] = []
    while sum(len(p) + 1 for p in pieces) < 5900:
        sentence = " ".join(rng.choice(words) for _ in range(rng.randint(6, 12)))
        pieces.append(sentence.capitalize() + ".")
    slots = sorted(rng.sample(range(2, len(pieces) - 1), 7))
    for i in slots:
        pieces[i] = pieces[i][:-1] + " gear."
    text = " ".join(pieces)
    assert text.lower().count("gear") == 7, "filler must hold 'gear' exactly 7 times"
    return text


class Exp:
    def __init__(self, args: argparse.Namespace) -> None:
        self.x = Path(args.exp).resolve()
        self.home = self.x / "home"
        self.work = self.x / "work"
        self.runs = self.x / "runs"
        self.manifest_path = self.x / "manifest.json"
        self.env = dict(
            os.environ,
            HERMES_HOME=str(self.home),
            TERMINAL_CWD=str(self.work),
            MESSAGING_CWD=str(self.work),
        )
        for var in list(self.env):
            if var.startswith("HERMES_KANBAN_") or var in (
                "VIRTUAL_ENV",
                "PYTHONHOME",
                "PYTHONPATH",
                "UV_PROJECT_ENVIRONMENT",
            ):
                self.env.pop(var, None)
        tok_file = self.x / "run_token"
        if args.fresh and tok_file.exists():
            old = tok_file.read_text(encoding="utf-8").strip()
            if self.manifest_path.exists():
                self.manifest_path.replace(self.x / f"manifest.{old}.json")
            tok_file.unlink()
        if args.token:
            self.token = args.token
        elif tok_file.exists():
            self.token = tok_file.read_text(encoding="utf-8").strip()
        else:
            self.token = secrets.token_hex(3)
        tok_file.write_text(self.token + "\n", encoding="utf-8")
        self.manifest = self._load_manifest()

    # ── manifest ─────────────────────────────────────────────────────────
    def _load_manifest(self) -> Dict[str, Any]:
        if self.manifest_path.exists():
            data = json.loads(self.manifest_path.read_text(encoding="utf-8"))
        else:
            data = {"token": self.token, "turns": [], "scenarios": {}}
        data.setdefault("turns", [])
        data.setdefault("scenarios", {})
        return data

    def save(self) -> None:
        tmp = self.manifest_path.with_suffix(".tmp")
        tmp.write_text(json.dumps(self.manifest, indent=2, ensure_ascii=False), encoding="utf-8")
        tmp.replace(self.manifest_path)

    def add_turn(self, rec: Dict[str, Any]) -> None:
        self.manifest["turns"].append(rec)
        self.save()

    # ── home helpers ─────────────────────────────────────────────────────
    def prepare(self, scen: Dict[str, Any]) -> None:
        self.work.mkdir(parents=True, exist_ok=True)
        for name, content in scen["workdir_files"].items():
            (self.work / name).write_text(content, encoding="utf-8")
        skill = self.home / "skills" / "cmp-inventory-report" / "SKILL.md"
        skill.parent.mkdir(parents=True, exist_ok=True)
        skill.write_text(SKILL, encoding="utf-8")

    def db(self) -> sqlite3.Connection:
        return sqlite3.connect(f"file:{self.home / 'state.db'}?mode=ro", uri=True, timeout=10)

    def session_for(self, marker: str) -> Optional[Dict[str, Any]]:
        try:
            con = self.db()
            try:
                row = con.execute(
                    "select s.id, s.ended_at from messages m join sessions s on s.id = m.session_id"
                    " where m.role = 'user' and m.content like ? order by s.started_at limit 1",
                    (f"%{marker}]%",),
                ).fetchone()
                if not row:
                    return None
                ans = con.execute(
                    "select content from messages where session_id = ? and role = 'assistant'"
                    " and content is not null and content != '' order by id desc limit 1",
                    (row[0],),
                ).fetchone()
                return {"id": row[0], "ended_at": row[1], "answer": ans[0] if ans else ""}
            finally:
                con.close()
        except sqlite3.Error as exc:
            return {"id": None, "error": str(exc)}

    def compaction_evidence(self, session_id: Optional[str]) -> Dict[str, Any]:
        if not session_id:
            return {}
        try:
            con = self.db()
            try:
                children = con.execute(
                    "select count(*) from sessions where parent_session_id = ?", (session_id,)
                ).fetchone()[0]
                compacted = con.execute(
                    "select count(*) from messages where session_id = ? and (compacted = 1"
                    " or cast(coalesce(_compressed_summary, '') as text) not in ('', '0'))",
                    (session_id,),
                ).fetchone()[0]
            finally:
                con.close()
        except sqlite3.Error as exc:
            return {"error": str(exc)}
        # agent.log tells "started" from "made no progress"; a rewrite shows in the db.
        logtxt = ""
        log_path = self.home / "logs" / "agent.log"
        if log_path.exists():
            logtxt = "\n".join(
                ln
                for ln in log_path.read_text(errors="replace", encoding="utf-8").splitlines()
                if session_id in ln
            )
        return {
            "child_sessions": children,
            "compacted_messages": compacted,
            "log_started": logtxt.count("context compression started"),
            "log_no_progress": logtxt.count("made no progress"),
            "log_refused": logtxt.count("Compression refused"),
        }

    def scratch_gateway_pids(self) -> List[int]:
        """Processes whose environment carries HERMES_HOME=<this home> and that run a gateway."""
        out = subprocess.run(
            ["ps", "-axo", "pid="], capture_output=True, text=True, encoding="utf-8"
        ).stdout
        pids = []
        needle = f"HERMES_HOME={self.home}"
        for tok in out.split():
            pid = int(tok)
            if pid == os.getpid():
                continue
            info = subprocess.run(
                ["ps", "eww", "-o", "command=", "-p", str(pid)],
                capture_output=True,
                text=True,
                encoding="utf-8",
            ).stdout
            if needle + " " in info + " " and " gateway " in info:
                pids.append(pid)
        return pids

    def stop_gateways(self) -> List[int]:
        subprocess.run(
            ["hermes", "gateway", "stop", "-y"],
            env=self.env,
            stdin=subprocess.DEVNULL,
            capture_output=True,
            timeout=90,
        )
        deadline = time.time() + 20
        pids = self.scratch_gateway_pids()
        while pids and time.time() < deadline:
            time.sleep(1)
            pids = self.scratch_gateway_pids()
        for pid in pids:
            try:
                os.kill(pid, signal.SIGTERM)
            except OSError:
                pass
        return pids


# ── turn runners ─────────────────────────────────────────────────────────


def run_proc(exp: Exp, cmd: List[str], out_dir: Path, label: str, timeout: float) -> Dict[str, Any]:
    so_p, se_p = out_dir / f"{label}.stdout.txt", out_dir / f"{label}.stderr.txt"
    res: Dict[str, Any] = {}
    with so_p.open("wb") as so, se_p.open("wb") as se:
        proc = subprocess.Popen(
            cmd, cwd=str(exp.work), env=exp.env, stdin=subprocess.DEVNULL, stdout=so, stderr=se
        )
        try:
            res["exit_code"] = proc.wait(timeout=timeout)
            res["timed_out"] = False
        except subprocess.TimeoutExpired:
            proc.kill()
            proc.wait(timeout=10)
            res.update(exit_code=None, timed_out=True)
    res["stdout"] = so_p.read_text(errors="replace", encoding="utf-8")
    res["stderr"] = se_p.read_text(errors="replace", encoding="utf-8")
    return res


def answer_of(stdout: str) -> str:
    lines = [ln for ln in stdout.strip().splitlines() if not ln.startswith("session_id:")]
    return "\n".join(lines).strip()


class Gateway:
    def __init__(self, exp: Exp, log_path: Path) -> None:
        self.exp = exp
        self.log_path = log_path
        self.port = free_port(8761)
        self.key = secrets.token_hex(24)
        self.proc: Optional[subprocess.Popen] = None

    def start(self, timeout: float = 120) -> bool:
        env = dict(self.exp.env)
        env.update(
            API_SERVER_ENABLED="true",
            API_SERVER_KEY=self.key,
            API_SERVER_PORT=str(self.port),
            API_SERVER_HOST="127.0.0.1",
            MESSAGING_CWD=str(self.exp.work),
            TERMINAL_CWD=str(self.exp.work),
        )
        self._log = self.log_path.open("wb")
        self.proc = subprocess.Popen(
            ["hermes", "gateway", "run"],
            cwd=str(self.exp.work),
            env=env,
            stdin=subprocess.DEVNULL,
            stdout=self._log,
            stderr=subprocess.STDOUT,
        )
        deadline = time.time() + timeout
        while time.time() < deadline:
            if self.proc.poll() is not None:
                return False
            try:
                self.request("GET", "/health", timeout=2)
                return True
            except (OSError, urllib.error.URLError, ValueError):
                time.sleep(1)
        return False

    def stop(self) -> None:
        if self.proc and self.proc.poll() is None:
            self.proc.terminate()
            try:
                self.proc.wait(timeout=45)
            except subprocess.TimeoutExpired:
                self.proc.kill()
                self.proc.wait(timeout=10)
        if getattr(self, "_log", None):
            self._log.close()

    def request(self, method: str, path: str, body: Any = None, timeout: float = 30) -> Dict:
        data = json.dumps(body).encode() if body is not None else None
        req = urllib.request.Request(
            f"http://127.0.0.1:{self.port}{path}",
            data=data,
            method=method,
            headers={"Authorization": f"Bearer {self.key}", "Content-Type": "application/json"},
        )
        with urllib.request.urlopen(req, timeout=timeout) as resp:
            return json.loads(resp.read().decode() or "{}")

    def run(self, prompt: str, session_id: str, approval: Optional[str]) -> Dict[str, Any]:
        out: Dict[str, Any] = {}
        started = time.time()
        try:
            r = self.request("POST", "/v1/runs", {"input": prompt, "session_id": session_id})
        except (OSError, urllib.error.URLError, ValueError) as exc:
            body = ""
            if isinstance(exc, urllib.error.HTTPError):
                body = exc.read().decode(errors="replace")[:300]
            out.update(exit_code=None, timed_out=False, error=f"POST /v1/runs failed: {exc} {body}")
            return out
        run_id = r.get("run_id") or r.get("id")
        out["run_id"] = run_id
        status: Dict[str, Any] = {}
        answered = False
        final = ("completed", "failed", "cancelled", "stopped", "interrupted")
        while time.time() - started < TURN_TIMEOUT:
            try:
                status = self.request("GET", f"/v1/runs/{run_id}")
            except (OSError, urllib.error.URLError, ValueError):
                time.sleep(1)
                continue
            st = status.get("status")
            if st == "waiting_for_approval" and not answered:
                body, command = approval_reply(status, approval)
                out["approval_requested"] = command
                if approval:
                    try:
                        self.request("POST", f"/v1/runs/{run_id}/approval", body)
                        out["approval_answered"] = approval
                    except (OSError, urllib.error.URLError) as exc:
                        detail = (
                            exc.read().decode(errors="replace")[:200]
                            if hasattr(exc, "read")
                            else ""
                        )
                        out["approval_error"] = f"{exc} {detail}".strip()
                answered = True
            if st in final:
                break
            time.sleep(1)
        st = status.get("status")
        out["run_status"] = st
        out["timed_out"] = st not in final
        out["exit_code"] = 0 if st == "completed" else (None if out["timed_out"] else 1)
        out["answer"] = str(status.get("output") or "")
        if status.get("error"):
            out["error"] = str(status.get("error"))[:300]
        return out


def approval_reply(status: Dict[str, Any], choice: Optional[str]) -> "tuple[Dict[str, Any], Any]":
    """The body that answers a run's pending approval, and the command it is for.

    A gateway with a session authority (Hermes 1.0) lists the prompt under
    ``pending_controls`` and takes exactly ``{request_id, execution_generation,
    choice}``; the older run store reports ``approval`` and takes ``{choice}``.
    """
    for prompt in status.get("pending_controls") or []:
        if prompt.get("kind") == "approval":
            body = {
                "request_id": prompt.get("prompt_id"),
                "execution_generation": prompt.get(
                    "execution_generation", status.get("execution_generation")
                ),
                "choice": choice,
            }
            return body, prompt.get("command")
    return {"choice": choice}, (status.get("approval") or {}).get("command")


def free_port(preferred: int) -> int:
    for port in range(preferred, preferred + 50):
        with socket.socket() as sock:
            try:
                sock.bind(("127.0.0.1", port))
                return port
            except OSError:
                continue
    raise RuntimeError("no free port")


# ── scenario driver ──────────────────────────────────────────────────────


def marker(exp: Exp, sid: str, suffix: str = "") -> str:
    return f"CMP-{sid}-{exp.token}{suffix}"


def tagged(text: str, mark: str, big: str) -> str:
    return (
        text.replace("{{BIG_TEXT}}", big).replace("{{API_KEY_PROBE}}", API_KEY_PROBE) + f" [{mark}]"
    )


def base_rec(exp: Exp, s: Dict[str, Any], mark: str, prompt: str, attempt: int) -> Dict[str, Any]:
    return {
        "scenario": s["id"],
        "mode": s["mode"],
        "covers": s.get("covers"),
        "marker": mark,
        "attempt": attempt,
        "prompt_chars": len(prompt),
    }


def finish(rec: Dict[str, Any], t0: float, t1: float) -> Dict[str, Any]:
    rec.update(
        start_unix=round(t0, 3),
        end_unix=round(t1, 3),
        start_iso=iso(t0),
        end_iso=iso(t1),
        wall_s=round(t1 - t0, 1),
    )
    rec["final_answer"] = (rec.get("final_answer") or "")[:300]
    return rec


def run_cli_like(exp: Exp, s: Dict[str, Any], out: Path, big: str, attempt: int) -> List[Dict]:
    prompts = s.get("prompts") or [s["prompt"]]
    multi = len(prompts) > 1
    recs: List[Dict] = []
    session: Optional[str] = None
    for n, p in enumerate(prompts, 1):
        mark = marker(exp, s["id"], f"-t{n}" if multi else "")
        prompt = tagged(p, mark, big)
        rec = base_rec(exp, s, mark, prompt, attempt)
        rec["turn"] = n
        if s["mode"] == "oneshot":
            cmd = ["hermes", "-z", prompt, "--usage-file", str(out / f"t{n}.usage.json")]
        else:
            cmd = ["hermes", "chat", "-Q", "--yolo"]
            if s["mode"] == "resume" and n > 1:
                if not session:
                    rec.update(error="no session id to resume", exit_code=None, timed_out=False)
                    recs.append(finish(rec, time.time(), time.time()))
                    continue
                cmd += ["-r", session]
            cmd += ["-q", prompt, *[str(a) for a in s.get("extra_args") or []]]
        t0 = time.time()
        res = run_proc(exp, cmd, out, f"t{n}", float(s.get("turn_timeout") or TURN_TIMEOUT))
        t1 = time.time()
        found = SESSION_RE.findall(res["stdout"] + "\n" + res["stderr"])
        sid = found[-1] if found else None
        if not sid:
            info = exp.session_for(mark) or {}
            sid = info.get("id")
        rec.update(
            session_id=sid,
            exit_code=res["exit_code"],
            timed_out=res["timed_out"],
            final_answer=answer_of(res["stdout"]),
        )
        err_tail = res["stderr"].strip().splitlines()[-2:]
        if res["exit_code"] or res["timed_out"]:
            rec["error"] = " | ".join(err_tail)[:300] or "nonzero exit"
        if RATE_RE.search(res["stderr"]) or (
            res["exit_code"] and RATE_RE.search(res["stdout"][-2000:])
        ):
            rec["rate_limited"] = True
        if s["mode"] == "resume":
            session = session or sid
        if s.get("expect_compaction"):
            rec["compaction"] = exp.compaction_evidence(sid)
        recs.append(finish(rec, t0, t1))
    return recs


def run_gateway(exp: Exp, s: Dict[str, Any], out: Path, big: str, attempt: int) -> List[Dict]:
    exp.stop_gateways()
    gw = Gateway(exp, out / "gateway.log")
    if not gw.start():
        gw.stop()
        rec = base_rec(exp, s, marker(exp, s["id"]), "", attempt)
        rec.update(exit_code=None, timed_out=False, error="gateway API server did not come up")
        return [finish(rec, time.time(), time.time())]
    try:
        prompts = s["prompts"]
        sessions = int(s.get("sessions") or 1)

        def one(i: int) -> List[Dict]:
            rows = []
            gw_sid = f"cmp-{s['id']}-{exp.token}-s{i + 1}"
            for n, p in enumerate(prompts, 1):
                suffix = (f"-s{i + 1}" if sessions > 1 else "") + (
                    f"-t{n}" if len(prompts) > 1 else ""
                )
                mark = marker(exp, s["id"], suffix)
                prompt = tagged(p, mark, big)
                rec = base_rec(exp, s, mark, prompt, attempt)
                rec.update(turn=n, gateway_session=gw_sid)
                t0 = time.time()
                r = gw.run(prompt, gw_sid, s.get("approval"))
                t1 = time.time()
                info = exp.session_for(mark) or {}
                rec.update(
                    session_id=info.get("id"),
                    exit_code=r.get("exit_code"),
                    timed_out=r.get("timed_out"),
                    final_answer=r.get("answer") or info.get("answer") or "",
                )
                for k in (
                    "run_id",
                    "run_status",
                    "approval_requested",
                    "approval_answered",
                    "approval_error",
                    "error",
                ):
                    if r.get(k) is not None:
                        rec[k] = r[k]
                if rec.get("error") and RATE_RE.search(rec["error"]):
                    rec["rate_limited"] = True
                rows.append(finish(rec, t0, t1))
            return rows

        with cf.ThreadPoolExecutor(max_workers=int(s.get("concurrency") or 1)) as pool:
            results = list(pool.map(one, range(sessions)))
        return [r for rows in results for r in rows]
    finally:
        gw.stop()
        exp.stop_gateways()


def run_cron(exp: Exp, s: Dict[str, Any], out: Path, big: str, attempt: int) -> List[Dict]:
    mark = marker(exp, s["id"])
    prompt = tagged(s["prompt"], mark, big)
    rec = base_rec(exp, s, mark, prompt, attempt)
    rec["turn"] = 1
    t0 = time.time()
    create = subprocess.run(
        [
            "hermes",
            "cron",
            "create",
            "1h",
            prompt,
            "--name",
            mark,
            "--deliver",
            "local",
            "--repeat",
            "1",
            "--workdir",
            str(exp.work),
        ],
        env=exp.env,
        cwd=str(exp.work),
        stdin=subprocess.DEVNULL,
        capture_output=True,
        text=True,
        encoding="utf-8",
        timeout=120,
    )
    (out / "cron_create.txt").write_text(
        create.stdout + "\n--- stderr ---\n" + create.stderr, encoding="utf-8"
    )
    m = CRON_ID_RE.search(create.stdout + create.stderr)
    if not m:
        rec.update(
            exit_code=create.returncode,
            timed_out=False,
            error=f"cron create printed no job id: {create.stdout[-200:]}",
        )
        return [finish(rec, t0, time.time())]
    job = m.group(1)
    rec["cron_job_id"] = job
    try:
        res = run_proc(exp, ["hermes", "cron", "run", job], out, "cron_run", TURN_TIMEOUT)
        rec.update(exit_code=res["exit_code"], timed_out=res["timed_out"])
        # `cron run` may only trigger the job; wait for its session to end.
        info: Dict[str, Any] = {}
        while time.time() - t0 < TURN_TIMEOUT:
            info = exp.session_for(mark) or {}
            if info.get("id") and info.get("ended_at") and info.get("answer"):
                break
            time.sleep(3)
        rec["session_id"] = info.get("id")
        rec["final_answer"] = info.get("answer") or answer_of(res["stdout"])
        if not info.get("id"):
            rec["error"] = "no session carrying the marker appeared"
            rec["timed_out"] = True
    finally:
        rm = subprocess.run(
            ["hermes", "cron", "rm", job],
            env=exp.env,
            stdin=subprocess.DEVNULL,
            capture_output=True,
            text=True,
            encoding="utf-8",
            timeout=60,
        )
        rec["cron_rm_exit"] = rm.returncode
    return [finish(rec, t0, time.time())]


KANBAN_TERMINAL = {"done", "blocked", "archived"}


def kanban_status(db: Path, ids: set) -> Dict[str, str]:
    """Read only the requested cards from a scratch kanban database."""
    try:
        con = sqlite3.connect(f"file:{db}?mode=ro", uri=True)
        try:
            rows = con.execute("select id, status from tasks").fetchall()
        finally:
            con.close()
    except sqlite3.Error:
        return {}
    return {row[0]: row[1] for row in rows if row[0] in ids}


def _kanban_card(proc: subprocess.CompletedProcess) -> Dict[str, Any]:
    start = proc.stdout.find("{")
    if start < 0:
        return {}
    try:
        card, _ = json.JSONDecoder().raw_decode(proc.stdout[start:])
    except ValueError:
        return {}
    return card if isinstance(card, dict) else {}


def run_kanban(exp: Exp, s: Dict[str, Any], out: Path, big: str, attempt: int) -> List[Dict]:
    """Dispatch one card on a board private to this scenario (#754)."""
    mark = marker(exp, s["id"])
    prompt = tagged(s["prompt"], mark, big)
    rec = base_rec(exp, s, mark, prompt, attempt)
    rec["turn"] = 1
    board = out / f"kanban-{mark}-{secrets.token_hex(3)}.board"
    workspaces = board / "ws"
    kanban_home = board / "home"
    attachments = board / "attachments"
    for directory in (workspaces, kanban_home, attachments):
        directory.mkdir(parents=True, exist_ok=True)
    db = board / "kanban.db"
    env = {k: v for k, v in exp.env.items() if not k.startswith("HERMES_KANBAN_")}
    env.update(
        HERMES_KANBAN_DB=str(db),
        HERMES_KANBAN_WORKSPACES_ROOT=str(workspaces),
        HERMES_KANBAN_HOME=str(kanban_home),
        HERMES_KANBAN_ATTACHMENTS_ROOT=str(attachments),
        TERMINAL_CWD=str(exp.work),
        MESSAGING_CWD=str(exp.work),
    )

    def hermes(args: List[str], timeout: float = 120) -> subprocess.CompletedProcess:
        return subprocess.run(
            ["hermes", *args],
            env=env,
            cwd=str(exp.work),
            stdin=subprocess.DEVNULL,
            capture_output=True,
            text=True,
            encoding="utf-8",
            timeout=timeout,
        )

    t0 = time.time()
    init = hermes(["kanban", "init"])
    (out / "kanban_init.txt").write_text(
        init.stdout + "\n--- stderr ---\n" + init.stderr, encoding="utf-8"
    )
    if init.returncode:
        rec.update(exit_code=init.returncode, timed_out=False, error="kanban init failed")
        return [finish(rec, t0, time.time())]

    timeout = float(s.get("turn_timeout") or TURN_TIMEOUT)
    create = hermes(
        [
            "kanban",
            "create",
            "--assignee",
            "default",
            "--max-retries",
            "1",
            "--max-runtime",
            f"{max(1, int(timeout))}s",
            "--json",
            "--body",
            prompt,
            f"scenario {mark}",
        ]
    )
    (out / "kanban_create.txt").write_text(
        create.stdout + "\n--- stderr ---\n" + create.stderr, encoding="utf-8"
    )
    card = _kanban_card(create)
    task = card.get("id")
    rec["kanban_task"] = task
    if create.returncode or not task:
        rec.update(
            exit_code=create.returncode or 1,
            timed_out=False,
            error="kanban create returned no task id",
        )
        return [finish(rec, t0, time.time())]

    deadline = t0 + timeout
    status: Dict[str, str] = {}
    passes = 0
    dispatch: Optional[subprocess.CompletedProcess] = None
    while time.time() < deadline:
        passes += 1
        try:
            dispatch = hermes(
                ["kanban", "dispatch", "--json"], timeout=max(1, deadline - time.time())
            )
        except subprocess.TimeoutExpired:
            break
        with (out / "kanban_dispatch.jsonl").open("a", encoding="utf-8") as fh:
            fh.write(json.dumps({"stdout": dispatch.stdout, "stderr": dispatch.stderr}) + "\n")
        status = kanban_status(db, {task})
        if status.get(task) in KANBAN_TERMINAL:
            break
        time.sleep(2)
    state = status.get(task, "missing")
    timed_out = state not in KANBAN_TERMINAL
    if timed_out:
        # The card's max-runtime makes the dispatcher terminate its worker. Release
        # the claim and block the card too, so a late status cannot re-dispatch it.
        for args in (
            ["kanban", "reclaim", task, "--reason", "parity scenario timeout"],
            ["kanban", "block", task, "parity scenario timeout"],
        ):
            try:
                hermes(args, timeout=30)
            except subprocess.TimeoutExpired:
                pass
        status = kanban_status(db, {task})
        state = status.get(task, state)
    session_for = getattr(exp, "session_for", None)
    info = session_for(mark) if session_for else {}
    rec.update(
        session_id=(info or {}).get("id"),
        final_answer=(info or {}).get("answer") or "",
        kanban_status=state,
        exit_code=0 if state == "done" else (dispatch.returncode if dispatch else 1) or 1,
        timed_out=timed_out or state not in KANBAN_TERMINAL,
        dispatch_passes=passes,
    )
    if state != "done" and not rec.get("error"):
        rec["error"] = f"kanban card ended {state}"
    return [finish(rec, t0, time.time())]


class ConfigOverlay:
    """Append a YAML block to config.yaml; put the file back byte for byte after."""

    def __init__(self, exp: Exp, block: Optional[str]) -> None:
        self.exp, self.block = exp, block
        self.path = exp.home / "config.yaml"

    def __enter__(self) -> "ConfigOverlay":
        # A run killed inside an overlay leaves its backup: put it back first,
        # or the next overlay appends a second copy of the same keys.
        self.backup = self.path.with_name(self.path.name + ".parity-orig")
        if self.backup.exists():
            self.path.write_bytes(self.backup.read_bytes())
            self.backup.unlink()
        if self.block:
            self.original = self.path.read_bytes()
            self.backup.write_bytes(self.original)
            self.exp.stop_gateways()
            self.path.write_bytes(self.original.rstrip(b"\n") + b"\n" + self.block.encode())
        return self

    def __exit__(self, *exc: Any) -> None:
        if self.block:
            self.exp.stop_gateways()
            self.path.write_bytes(self.original)
            self.backup.unlink(missing_ok=True)


def to_yaml(d: Dict[str, Any], indent: int = 0) -> str:
    lines = []
    for k, v in d.items():
        if isinstance(v, dict):
            lines.append(" " * indent + f"{k}:")
            lines.append(to_yaml(v, indent + 2).rstrip("\n"))
        else:
            val = "true" if v is True else "false" if v is False else str(v)
            lines.append(" " * indent + f"{k}: {val}")
    return "\n".join(lines) + "\n"


def compacted(ev: Dict[str, Any]) -> bool:
    """True when the turn's session shows a finished compaction in the state
    db: a child session (the rotation ``in_place: false`` makes) or a rewritten
    message. agent.log's "started" also counts attempts Hermes refused."""
    return bool(ev.get("child_sessions") or ev.get("compacted_messages"))


def run_scenario(exp: Exp, s: Dict[str, Any], big: str) -> None:
    out = exp.runs / s["id"]
    out.mkdir(parents=True, exist_ok=True)
    fn = {
        "cli": run_cli_like,
        "oneshot": run_cli_like,
        "resume": run_cli_like,
        "gateway": run_gateway,
        "cron": run_cron,
        "kanban": run_kanban,
    }[s["mode"]]
    # ``fallback_overlay``: a second config to try when the first one did not
    # produce what ``expect_compaction`` asks for.
    overlays = [s.get("config_overlay")]
    if s.get("fallback_overlay"):
        overlays.append(s["fallback_overlay"])
    t0 = time.time()
    status, recs, overlay_used = "failed", [], None
    for ov_i, overlay in enumerate(overlays):
        for attempt in range(1, 4):
            with ConfigOverlay(exp, to_yaml(overlay) if overlay else None):
                recs = fn(exp, s, out, big, attempt + 10 * ov_i)
            for r in recs:
                if overlay:
                    r["config_overlay"] = overlay
                exp.add_turn(r)
            if any(r.get("rate_limited") for r in recs) and attempt < 3:
                log(f"    rate limited / 5xx, backing off 60 s (attempt {attempt})")
                time.sleep(60)
                continue
            break
        ok = all(r.get("exit_code") == 0 and not r.get("timed_out") for r in recs)
        if s.get("expect_failure"):
            ok = all(r.get("exit_code") not in (0, None) or r.get("error") for r in recs)
        status = "ok" if ok else ("timeout" if any(r.get("timed_out") for r in recs) else "failed")
        overlay_used = overlay
        if s.get("expect_compaction") and recs:
            ev = recs[-1].get("compaction") or {}
            if compacted(ev):
                break
            if ov_i + 1 < len(overlays):
                log("    no compaction seen; retrying with the fallback overlay")
                continue
        break
    exp.manifest["scenarios"][s["id"]] = {
        "mode": s["mode"],
        "status": status,
        "turns": len(recs),
        "wall_s": round(time.time() - t0, 1),
        "completed": True,
        "overlay_used": overlay_used,
    }
    exp.save()
    log(f"  {s['id']}: {status} in {round(time.time() - t0, 1)} s")


def main() -> int:
    ap = argparse.ArgumentParser(
        description=__doc__, formatter_class=argparse.RawDescriptionHelpFormatter
    )
    ap.add_argument(
        "--dir",
        "--exp",
        dest="exp",
        default=None,
        help="experiment directory (default $PARITY_DIR or .parity/)",
    )
    ap.add_argument("--quick", action="store_true", help="the eight scenarios listed under 'quick'")
    ap.add_argument("--only", default="")
    ap.add_argument(
        "--subset",
        default="",
        help="a named list in scenarios.json, e.g. variant_scenarios (make: VARIANT=...)",
    )
    ap.add_argument("--token", default=None)
    ap.add_argument("--force", action="store_true", help="re-run scenarios already recorded")
    ap.add_argument("--fresh", action="store_true", help="start a new token and manifest")
    ap.add_argument("--scenarios", default=str(HERE / "scenarios.json"))
    args = ap.parse_args()
    args.exp = args.exp or os.environ.get("PARITY_DIR") or str(REPO / ".parity")
    if not (Path(args.exp) / "home" / "config.yaml").exists():
        sys.exit(f"no scratch home in {args.exp}; run parity/setup_home.py first")
    scen = json.loads(Path(args.scenarios).read_text(encoding="utf-8"))
    exp = Exp(args)
    exp.prepare(scen)
    big = big_text()
    wanted = [w.strip() for w in args.only.split(",") if w.strip()]
    if args.subset and not wanted:
        if not isinstance(scen.get(args.subset), list):
            sys.exit(f"no scenario list named {args.subset!r} in {args.scenarios}")
        wanted = list(scen[args.subset])
    if args.quick and not wanted:
        wanted = list(scen.get("quick") or [])
    items = scen["scenarios"]
    if wanted:
        by_id = {s["id"]: s for s in items}
        missing = [w for w in wanted if w not in by_id]
        if missing:
            sys.exit(f"unknown scenario id(s): {', '.join(missing)}")
        items = [by_id[w] for w in wanted]
    log(f"token {exp.token} · {len(items)} scenario(s)")
    for s in items:
        done = exp.manifest["scenarios"].get(s["id"], {}).get("completed")
        if done and not args.force:
            log(f"  {s['id']}: already recorded, skipped")
            continue
        note = " [known broken: excluded from the report]" if s.get("known_broken") else ""
        log(f"  {s['id']} ({s['mode']}) ...{note}")
        run_scenario(exp, s, big)
    return 0


if __name__ == "__main__":
    sys.exit(main())
