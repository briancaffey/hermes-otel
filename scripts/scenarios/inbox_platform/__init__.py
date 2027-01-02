"""A chat platform for the scenario harness: a message is a file, so is the answer.

A message from a chat platform takes a path through Hermes that no CLI run and
no API request takes: a picture attached to it is described by the vision model
before the turn starts. This adapter reaches that path without an account.

``run.py`` starts a gateway with ``SCENARIO_INBOX`` naming a folder:

* ``in/<message>.json``: ``{"chat", "text", "images": [path, …]}``, taken and removed;
* ``out/<chat>.jsonl``: ``{"text"}`` for every answer, and ``{"done": <message>,
  "outcome"}`` when that message's turn is over.
"""

import asyncio
import json
import mimetypes
import os
from pathlib import Path

from gateway.config import Platform
from gateway.platforms.base import BasePlatformAdapter, SendResult
from gateway.platforms.event import MessageEvent, MessageType

NAME = "scenario_inbox"
POLL_S = 0.3


class InboxAdapter(BasePlatformAdapter):
    def __init__(self, config):
        super().__init__(config, Platform(NAME))
        self.box = Path(os.environ["SCENARIO_INBOX"])
        self._reader = None

    async def connect(self, *, is_reconnect: bool = False) -> bool:
        for name in ("in", "out"):
            (self.box / name).mkdir(parents=True, exist_ok=True)
        self._reader = asyncio.create_task(self._read())
        self._mark_connected()
        return True

    async def disconnect(self) -> None:
        if self._reader:
            self._reader.cancel()
        self._mark_disconnected()

    async def _read(self) -> None:
        while True:
            for path in sorted((self.box / "in").glob("*.json")):
                message = json.loads(path.read_text(encoding="utf-8"))
                path.unlink()
                await self._deliver(path.stem, message)
            await asyncio.sleep(POLL_S)

    async def _deliver(self, message_id: str, message: dict) -> None:
        images = [str(p) for p in message.get("images") or []]
        chat = str(message["chat"])
        await self.handle_message(
            MessageEvent(
                text=str(message.get("text") or ""),
                message_type=MessageType.PHOTO if images else MessageType.TEXT,
                source=self.build_source(
                    chat_id=chat, chat_name=chat, chat_type="dm", user_id=chat, user_name=chat
                ),
                message_id=message_id,
                media_urls=images,
                media_types=[mimetypes.guess_type(p)[0] or "image/png" for p in images],
            )
        )

    def _write(self, chat_id: str, row: dict) -> None:
        with open(self.box / "out" / f"{chat_id}.jsonl", "a", encoding="utf-8") as out:
            out.write(json.dumps(row) + "\n")

    async def send(self, chat_id, content, reply_to=None, metadata=None) -> SendResult:
        self._write(chat_id, {"text": content})
        return SendResult(success=True, message_id=reply_to or "sent")

    async def on_processing_complete(self, event, outcome) -> None:
        result = str(getattr(outcome, "value", outcome))
        self._write(event.source.chat_id, {"done": event.message_id, "outcome": result})

    async def get_chat_info(self, chat_id: str) -> dict:
        return {"name": chat_id, "type": "dm"}


def register(ctx) -> None:
    if not os.environ.get("SCENARIO_INBOX"):
        return  # any other run of the profile has no such platform
    ctx.register_platform(
        name=NAME,
        label="Scenario inbox",
        adapter_factory=InboxAdapter,
        check_fn=lambda: True,
        allow_all_env="SCENARIO_INBOX_ALLOW_ALL",
    )
