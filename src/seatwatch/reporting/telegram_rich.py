"""Send rich HTML through Telegram's Bot API, and measure it against its limits."""

import re
from dataclasses import dataclass, field
from html.parser import HTMLParser

from telegram import Bot, InlineKeyboardMarkup, Message

# Elements Telegram counts towards its 500-block limit, as we use them.
BLOCK_TAGS = frozenset(
    {"h1", "h2", "h3", "h4", "h5", "h6", "p", "pre", "footer", "hr", "ul", "ol"}
    | {"li", "blockquote", "table", "tr", "details", "aside", "figure"}
)
# Tags listed under Telegram's "Rich HTML style" that SeatWatch uses.
SUPPORTED_TAGS = frozenset(
    {"b", "i", "u", "s", "code", "a", "br", "h4", "h5", "p", "ul", "li", "footer"}
    | {"table", "tr", "th", "td", "details", "summary", "tg-time", "tg-button"}
)
VOID_TAGS = frozenset({"br", "hr"})
_COMMAND = re.compile(r"(?:^|[\s>(])/[a-z]")


def _rich_message(html: str) -> dict[str, object]:
    # Telegram links a command such as /watches only by detecting it. Otherwise
    # detection stays off, so seat counts are not taken for phone numbers.
    return {"html": html, "skip_entity_detection": not _COMMAND.search(html)}


async def send_rich(
    bot: Bot,
    chat_id: int | str,
    html: str,
    reply_markup: InlineKeyboardMarkup | None = None,
    *,
    disable_notification: bool | None = None,
) -> Message:
    return await bot.do_api_request(
        "sendRichMessage",
        {
            "chat_id": chat_id,
            "rich_message": _rich_message(html),
            "reply_markup": reply_markup,
            "disable_notification": disable_notification,
        },
        return_type=Message,
    )


async def edit_rich(
    bot: Bot,
    chat_id: int,
    message_id: int,
    html: str,
    reply_markup: InlineKeyboardMarkup | None = None,
) -> Message:
    return await bot.do_api_request(
        "editMessageText",
        {
            "chat_id": chat_id,
            "message_id": message_id,
            "rich_message": _rich_message(html),
            "reply_markup": reply_markup,
        },
        return_type=Message,
    )


@dataclass
class RichSize:
    blocks: int = 0
    chars: int = 0
    depth: int = 0
    tags: set[str] = field(default_factory=set)


class _Measure(HTMLParser):
    def __init__(self) -> None:
        super().__init__(convert_charrefs=True)
        self.size = RichSize()
        self.open = 0

    def handle_starttag(self, tag, attrs) -> None:
        del attrs
        self.size.tags.add(tag)
        self.size.blocks += tag in BLOCK_TAGS
        if tag not in VOID_TAGS:
            self.open += 1
            self.size.depth = max(self.size.depth, self.open)

    def handle_endtag(self, tag) -> None:
        if tag not in VOID_TAGS:
            self.open -= 1


def rich_size(html: str) -> RichSize:
    """Count blocks, nesting and tags; chars counts the whole HTML, to stay safe."""
    parser = _Measure()
    parser.feed(html)
    parser.close()
    parser.size.chars = len(html)
    return parser.size
