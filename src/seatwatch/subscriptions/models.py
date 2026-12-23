"""Value objects used by the Telegram subscription service."""

from dataclasses import dataclass


@dataclass(frozen=True)
class BotProfile:
    year: int
    school: str | None = None
    major: str | None = None
    entry_year: int | None = None

    @property
    def undeclared(self) -> bool:
        return self.major == "Undeclared"


@dataclass(frozen=True, order=True)
class SubscriptionTarget:
    """One semester-scoped course or section watch."""

    semester: str
    course_code: str
    section_code: str = ""

    @property
    def is_course(self) -> bool:
        return not self.section_code


@dataclass(frozen=True)
class AlertSection:
    """A section an alert offered, kept so the alert can be rewritten once it fills."""

    course_code: str
    section_code: str
    seen_at: str  # when SeatWatch saw the seat, as the snapshot stores it
    reopened: bool


@dataclass(frozen=True)
class SentAlert:
    message_id: int
    sections: tuple[AlertSection, ...]


@dataclass(frozen=True)
class LiveList:
    """A user's pinned My watches message; ``message_id`` is None until it is sent."""

    telegram_user_id: int
    private_chat_id: int
    message_id: int | None
    shown: str | None  # the list as last sent, without its time
    lease: str


@dataclass(frozen=True)
class BotUser:
    telegram_user_id: int
    private_chat_id: int
    active: bool


@dataclass(frozen=True)
class BotDiagnostics:
    uptime: str
    users: int
    active_users: int
    pending_deliveries: int


@dataclass(frozen=True)
class NotificationBatch:
    batch_id: int
    semester: str
    previous_snapshot_id: int
    current_snapshot_id: int
    status: str
    channel_succeeded: bool


@dataclass(frozen=True)
class PersonalCopy:
    """A channel update cut down to one user's watches, before it is queued."""

    telegram_user_id: int
    watches: tuple[SubscriptionTarget, ...]
    html: str
    silent: bool


@dataclass(frozen=True)
class PersonalUpdate:
    """One rendered channel update waiting to be sent to one watcher."""

    update_id: int
    telegram_user_id: int
    private_chat_id: int
    html: str
    silent: bool
    attempt_count: int


@dataclass(frozen=True)
class Delivery:
    delivery_id: int
    batch_id: int
    telegram_user_id: int
    private_chat_id: int
    status: str
    attempt_count: int
    next_chunk_index: int
    error_category: str | None
