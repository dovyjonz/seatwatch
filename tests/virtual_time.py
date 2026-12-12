"""An event loop that skips waiting, for scheduler tests that span hours."""

import asyncio
import selectors


class _SkippingSelector(selectors.SelectSelector):
    seconds = 0.0

    def select(self, timeout=None):
        self.seconds += timeout or 0.0
        return super().select(0)


class VirtualTimeLoop(asyncio.SelectorEventLoop):
    """Jumps to the next timer instead of sleeping."""

    def __init__(self) -> None:
        selector = _SkippingSelector()
        super().__init__(selector)
        self.skipped = selector

    def time(self) -> float:
        return self.skipped.seconds
