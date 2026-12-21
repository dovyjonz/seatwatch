"""Keep recent warnings from the scheduler and bot in ``control.db``."""

import contextlib
import datetime as dt
import logging
import re
import threading

from ..observability import redact
from .store import ControlStore, Process

# chat_id=-100…, "user_id": 42, user_ids=[1, 2]: keep the key, hide the value.
_IDS = re.compile(
    r"""(?i)(\b(?:chat|user)_?ids?["']?\s*[=: ]\s*)"""
    r"""(?:[\[({][-\d,\s'"]*[\])}]|["']?-?\d+["']?)"""
)
_CHANNEL_ID = re.compile(r"-100\d{6,}")


def clean(message: str) -> str:
    """Remove secrets, chat IDs and user IDs from a log message."""
    message = redact(message)
    message = _IDS.sub(r"\1[id]", message)
    return _CHANNEL_ID.sub("[id]", message)


class ControlLogHandler(logging.Handler):
    """Store WARNING and above, plus ``Heavy job …`` lines, for the operator menu."""

    def __init__(self, store: ControlStore, process: Process) -> None:
        super().__init__(logging.INFO)
        self.store = store
        self.process: Process = process
        self._local = threading.local()

    def emit(self, record: logging.LogRecord) -> None:
        if getattr(self._local, "busy", False):
            return  # a store failure must not log its way back in here
        try:
            message = record.getMessage()
        except Exception:
            return
        if record.levelno < logging.WARNING and not message.startswith("Heavy job"):
            return
        self._local.busy = True
        try:
            with contextlib.suppress(Exception):  # never break the caller
                self.store.add_log(
                    self.process,
                    record.levelname,
                    clean(message),
                    dt.datetime.fromtimestamp(record.created, dt.UTC),
                )
        finally:
            self._local.busy = False
