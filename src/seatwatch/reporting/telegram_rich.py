"""Send rich HTML through Telegram's Bot API."""

from telegram import Bot, InlineKeyboardMarkup, Message


async def send_rich(
    bot: Bot,
    chat_id: int | str,
    html: str,
    reply_markup: InlineKeyboardMarkup | None = None,
) -> Message:
    return await bot.do_api_request(
        "sendRichMessage",
        {
            "chat_id": chat_id,
            "rich_message": {"html": html, "skip_entity_detection": True},
            "reply_markup": reply_markup,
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
            "rich_message": {"html": html, "skip_entity_detection": True},
            "reply_markup": reply_markup,
        },
        return_type=Message,
    )
