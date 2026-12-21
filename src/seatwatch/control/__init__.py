"""Operator control state shared by the scheduler and the bot.

``data/control.db`` holds runtime milestones, queued scheduler requests, the
scheduler's status, recent warnings and registrar announcements. It owns no
enrollment data and is separate from the bot's subscription database.
"""
