"""
Reporting service for coordinating report generation and delivery workflows.

This service encapsulates the business logic for generating and sending reports,
providing a clean interface that reduces coupling in the main module.
"""

import logging
from pathlib import Path

from ..config import get_settings
from ..core.exceptions import ReportGenerationError
from ..data.database_manager import DatabaseManager
from ..data.snapshot_comparator import SnapshotComparator
from ..models import EnrollmentSnapshot
from ..reporting.channel_post import ChannelPost, render_channel_post
from ..reporting.report_formatter import ReportFormatter
from ..reporting.telegram_reporter import TelegramReporter
from ..subscriptions.publication import ReportPublication
from ..subscriptions.store import SubscriptionStore
from ..utils import construct_output_path

# Channel posts to keep in data/changes; older ones are pruned after each report.
KEEP_REPORTS = 200
logger = logging.getLogger(__name__)


class ReportingService:
    """
    Service for coordinating report generation and delivery workflows.

    This service builds channel posts from snapshot comparisons, keeps a copy in
    data/changes, and sends them via Telegram.
    """

    def __init__(
        self,
        semester: str | None = None,
        *,
        subscription_store: SubscriptionStore | None = None,
    ):
        """
        Initialize the reporting service.

        Args:
            semester: Optional semester identifier for database selection
        """
        self.semester = semester

        # Initialize components
        self.db_manager = DatabaseManager(semester=semester)
        self.snapshot_comparator = SnapshotComparator()
        self.report_formatter = ReportFormatter()
        self._telegram_reporter: TelegramReporter | None = None
        self._subscription_store = subscription_store

        logger.info(
            f"Reporting service initialized for semester: {semester or 'default'}"
        )

    @property
    def telegram_reporter(self) -> TelegramReporter:
        """Lazy-load Telegram only when a report is actually sent."""
        if self._telegram_reporter is None:
            self._telegram_reporter = TelegramReporter()
        return self._telegram_reporter

    @property
    def subscription_store(self) -> SubscriptionStore:
        """Lazy-load the bot database only for a live Telegram report."""
        if self._subscription_store is None:
            from ..config import get_settings

            path = get_settings().directories.telegram_bot_state
            self._subscription_store = SubscriptionStore(path)
        return self._subscription_store

    async def generate_and_send_reports(
        self,
        current_snapshot: EnrollmentSnapshot,
        previous_snapshot: EnrollmentSnapshot | None = None,
        send_telegram: bool = True,
        debug_mode: bool = False,
    ) -> tuple[bool, list[str]]:
        """
        Build the channel post, write it to data/changes, and optionally send it.

        Args:
            current_snapshot: Current enrollment snapshot
            previous_snapshot: Previous snapshot for comparison (optional)
            send_telegram: Whether to send the post via Telegram
            debug_mode: If True, writes the post but doesn't send it

        Returns:
            Tuple of (success, list of written report paths)
        """
        logger.info(
            f"Starting report generation - Telegram: {send_telegram}, Debug: {debug_mode}"
        )
        if not previous_snapshot:
            return True, []
        sending = (
            send_telegram
            and not debug_mode
            and not get_settings().notifications.dry_run
        )
        try:
            comparison = self.snapshot_comparator.compare_snapshots(
                current_snapshot, previous_snapshot
            )
            if not self.report_formatter.has_reportable_changes(comparison):
                logger.info(
                    "Skipping report because there are no reportable "
                    "enrollment or capacity changes"
                )
                return True, []
            course_link = (
                await self.telegram_reporter.course_link(current_snapshot)
                if sending
                else None
            )
            post = render_channel_post(comparison, current_snapshot, course_link)
            path = self._write_report(post, current_snapshot)
            if sending:
                await self.telegram_reporter.send_post(post)
        except Exception as e:
            raise ReportGenerationError(f"Report generation failed: {e}") from e
        return True, [path]

    async def run_stateful_report_cycle(
        self, *, send_telegram: bool = True, debug_mode: bool = False
    ) -> bool:
        """
        Run a stateful reporting cycle (only report if changes detected).

        This method replaces the old StatefulReporter.

        Args:
            send_telegram: Whether to send generated reports via Telegram
            debug_mode: If True, does not send to Telegram

        Returns:
            bool: True if reports were generated and sent (or would be sent), False otherwise.
        """
        logger.info("Starting stateful reporter cycle")

        # Get the comparison points
        latest_snapshot_id = self.db_manager.get_latest_snapshot_id()
        last_reported_id = self.db_manager.get_last_reported_snapshot_id()

        # Exit if no snapshots exist in the database at all
        if not latest_snapshot_id:
            logger.info("No snapshots in the database. Nothing to do.")
            return False

        # Handle the first-run scenario. A single retained snapshot is only a
        # baseline; existing history must be compared so its changes are not
        # silently discarded.
        if not last_reported_id:
            first_snapshot_id = self.db_manager.get_first_snapshot_id()
            if first_snapshot_id is None or first_snapshot_id == latest_snapshot_id:
                logger.info(
                    "First run detected with one snapshot. Logging it as the baseline."
                )
                self.db_manager.add_reporting_log(
                    snapshot_id=latest_snapshot_id, changes_were_found=False
                )
                logger.info(
                    "Baseline set. Next run will compare against this snapshot."
                )
                return False
            logger.info(
                "First run detected with retained history. Comparing the latest "
                f"snapshot ({latest_snapshot_id}) against the first snapshot "
                f"({first_snapshot_id})."
            )
            last_reported_id = first_snapshot_id

        # Decide if a report is needed
        if latest_snapshot_id == last_reported_id:
            logger.info(
                f"Latest snapshot ({latest_snapshot_id}) has already been reported. No new data."
            )
            return False

        logger.info(
            f"Comparing latest snapshot ({latest_snapshot_id}) against last reported ({last_reported_id})"
        )

        # Fetch the actual data for comparison
        current_snapshot = self.db_manager.get_snapshot_data(latest_snapshot_id)
        previous_snapshot = self.db_manager.get_snapshot_data(last_reported_id)

        if not current_snapshot or not previous_snapshot:
            logger.error("Failed to fetch snapshot data for comparison")
            return False

        # Compare snapshots
        comparison = self.snapshot_comparator.compare_snapshots(
            current_snapshot, previous_snapshot
        )

        # Instructor-only changes belong to the website event history, not to
        # Telegram enrollment reports.
        changes_found = self.report_formatter.has_reportable_changes(comparison)

        if changes_found:
            logger.info("Changes found! Generating and sending reports...")

            if send_telegram and not debug_mode:

                async def send_channel() -> None:
                    success, files = await self.generate_and_send_reports(
                        current_snapshot=current_snapshot,
                        previous_snapshot=previous_snapshot,
                        send_telegram=True,
                        debug_mode=False,
                    )
                    if not success or not files:
                        raise ReportGenerationError("Channel report was not sent")

                await ReportPublication(
                    self.subscription_store, self.db_manager
                ).publish(
                    semester=current_snapshot.semester,
                    previous_snapshot_id=last_reported_id,
                    current_snapshot_id=latest_snapshot_id,
                    send_channel=send_channel,
                )
                success = True
            else:
                success, _ = await self.generate_and_send_reports(
                    current_snapshot=current_snapshot,
                    previous_snapshot=previous_snapshot,
                    send_telegram=send_telegram,
                    debug_mode=debug_mode,
                )

            if success:
                logger.info("Reports processed successfully")
            else:
                logger.error("Failed to generate or send reports")
                return False
        else:
            logger.info("No significant changes found between snapshots")

        # Log that this snapshot has now been reported
        # We log it even if no changes were found, so we don't check it again
        publication_logged = changes_found and send_telegram and not debug_mode
        if not debug_mode and not publication_logged:
            self.db_manager.add_reporting_log(
                snapshot_id=latest_snapshot_id, changes_were_found=changes_found
            )
            logger.info(
                f"Successfully logged snapshot {latest_snapshot_id} as reported"
            )
        elif debug_mode:
            logger.info(f"DEBUG: Would log snapshot {latest_snapshot_id} as reported")

        return changes_found

    def _write_report(self, post: ChannelPost, snapshot: EnrollmentSnapshot) -> str:
        """Write the post's HTML to data/changes and prune old reports."""
        from ..config import get_settings

        path = construct_output_path(
            get_settings().directories.text_reports,
            snapshot.semester,
            snapshot.timestamp,
            ".html",
        )
        Path(path).parent.mkdir(parents=True, exist_ok=True)
        Path(path).write_text(post.html, encoding="utf-8")
        logger.info(
            "Wrote channel post path=%s chars=%d silent=%s left_out=%d",
            path,
            len(post.html),
            post.silent,
            post.left_out,
        )
        self.cleanup_old_reports(keep_count=KEEP_REPORTS)
        return path

    def cleanup_old_reports(self, keep_count: int = 20) -> int:
        """
        Delete all but the newest channel posts in data/changes.

        Args:
            keep_count: Number of recent reports to keep

        Returns:
            Number of files deleted
        """
        try:
            from ..config import get_settings

            settings = get_settings()
            reports_dir = Path(settings.directories.text_reports)

            deleted = 0
            if reports_dir.exists():
                reports = sorted(
                    reports_dir.glob("*.html"),
                    key=lambda x: x.stat().st_mtime,
                    reverse=True,
                )
                for old_file in reports[keep_count:]:
                    old_file.unlink()
                    deleted += 1

            if deleted:
                logger.info(f"Cleaned up {deleted} old reports")

            return deleted

        except Exception:
            logger.exception("Failed to cleanup old reports")
            return 0
