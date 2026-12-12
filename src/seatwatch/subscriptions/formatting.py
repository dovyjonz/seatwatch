"""Personal Telegram digest formatting."""

from datetime import datetime
from html import escape

from ..forecast.read import fills_by_text
from ..models import EnrollmentComparison, EnrollmentSnapshot
from ..reporting.report_formatter import ReportFormatter
from ..reporting.telegram_formatting import render_report_chunks
from .forecasts import WatchForecast
from .matching import filter_comparison
from .models import SubscriptionTarget


def render_personal_digest(
    comparison: EnrollmentComparison,
    current: EnrollmentSnapshot,
    previous: EnrollmentSnapshot,
    targets: list[SubscriptionTarget],
) -> list[str]:
    """Render one user's matching enrollment changes as Telegram chunks."""
    formatter = ReportFormatter()
    filtered = filter_comparison(comparison, targets)
    if not formatter.has_reportable_changes(filtered):
        return []
    report = formatter.format_changes_report(filtered, current, previous)
    return render_report_chunks(f"Your watches - {current.semester}\n{report}")


def render_watch_forecast(
    forecast: WatchForecast | None, *, has_profile: bool, has_program: bool
) -> str:
    """Render a watch's verdict, or the live state that supersedes it."""
    if forecast is None:
        return ""
    if forecast.live_state:
        return f"\n{forecast.live_state}"
    lines = []
    if not has_profile:
        lines.append("Set /profile to see your slot")
    elif not has_program:
        lines.append("Set your program for your slot in /profile")
    elif forecast.verdict:
        slot = forecast.slot
        if slot and forecast.opens_at:
            when = forecast.opens_at
            slot += f" · {when:%a} {when.day} {when:%b %H:%M}"
        lines.append(
            f"Your slot: {slot} — {forecast.verdict}" if slot else forecast.verdict
        )
    if forecast.show_fills_by:
        lines.append(fills_by_text(forecast.fills_by, None))
    lines.extend(f"· {reason}" for reason in forecast.reasons[:2])
    return "".join(f"\n{escape(line)}" for line in lines)


def forecast_date_note(forecasts: dict[SubscriptionTarget, WatchForecast]) -> str:
    dates = sorted(
        {forecast.built_at[:10] for forecast in forecasts.values() if forecast.verdict}
    )
    if not dates:
        return ""
    days = [datetime.fromisoformat(date) for date in dates]
    return "\n\nForecast from " + ", ".join(f"{day.day} {day:%b}" for day in days)
