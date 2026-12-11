import asyncio
import logging
import os
import time
import uuid
from datetime import datetime

import httpx

from ..config import get_settings
from ..core.exceptions import FileProcessingError
from ..validation import validate_directory_exists
from ..website.config import semester_sort_key

DOWNLOAD_PREFIX = "school_schedule_by_term_"
# Newest downloads to keep. More than one so a download still queued for
# parsing is not pruned by the next burst-rate download.
KEEP_DOWNLOADS = 5
# Whole request. httpx's own timeout covers each phase, so a slow trickle of bytes
# would never trip it.
DOWNLOAD_DEADLINE_SECONDS = 35.0
logger = logging.getLogger(__name__)


def _failure_kind(error: Exception) -> str:
    match error:
        case TimeoutError() | httpx.TimeoutException():
            return "Download timeout"
        case httpx.NetworkError():
            return "Connection error"
        case httpx.HTTPStatusError():
            return "HTTP error"
        case httpx.RequestError():
            return "Request error"
        case _:
            return "Unexpected download error"


class DataDownloader:
    """Downloads enrollment data from the university registrar."""

    def __init__(self, semester: str | None = None):
        self.settings = get_settings()
        semester_configs = self.settings.semesters
        if semester is None:
            candidates = [
                label
                for label, value in semester_configs.items()
                if value.registrar_url
            ]
            if not candidates:
                raise ValueError("no semester registrar source is configured")
            semester = max(candidates, key=semester_sort_key)
        semester_config = semester_configs.get(semester)
        registrar_url = semester_config.registrar_url if semester_config else None
        if not registrar_url or not registrar_url.strip():
            raise ValueError(f"no registrar source configured for {semester!r}")
        self.semester = semester
        self.url = registrar_url.strip()
        self.raw_xls_directory = self.settings.directories.raw_downloads

    @staticmethod
    def _write_file(filename: str, content: bytes) -> None:
        """Write a download, then drop all but the newest few.

        The newest files stay for debugging a bad parse; the rest would fill the
        disk at the 10-second burst rate (about 280 MB an hour).
        """
        with open(filename, "wb") as f:
            f.write(content)
        directory = os.path.dirname(filename)
        files = sorted(
            (
                entry
                for entry in os.scandir(directory)
                if entry.name.startswith(DOWNLOAD_PREFIX)
                and entry.name.endswith(".xls")
            ),
            key=lambda entry: entry.stat().st_mtime,
            reverse=True,
        )
        for old in files[KEEP_DOWNLOADS:]:
            try:
                os.unlink(old.path)
            except OSError:
                pass

    def _tls_verification(self) -> bool | str:
        """Return httpx's ``verify=`` value; verification is never disabled."""
        ca_bundle = self.settings.data_source.ca_bundle
        if not ca_bundle:
            return True
        if not os.path.isfile(ca_bundle):
            raise FileProcessingError(
                f"data_source.ca_bundle {ca_bundle} does not exist; "
                "run scripts/fetch_registrar_ca.sh on the host"
            )
        return ca_bundle

    async def download(self) -> str:
        """
        Download the enrollment data file and return its path.

        The second row of the sheet is the registrar's generation time
        (``ExcelReader`` reads it as the snapshot timestamp), so the bytes can
        differ per response while the data does not. Unchanged data is detected
        after parsing (see ``MonitoringService``), not here. Failures raise
        ``FileProcessingError``.
        """
        validate_directory_exists(self.raw_xls_directory, create_if_missing=True)

        timestamp = datetime.now().strftime("%Y%m%d_%H%M%S")
        # Add UUID to ensure uniqueness and prevent race conditions
        unique_id = uuid.uuid4().hex[:8]
        filename = os.path.join(
            self.raw_xls_directory,
            f"{DOWNLOAD_PREFIX}{timestamp}_{unique_id}.xls",
        )

        started = time.perf_counter()
        result, status, size, error = "cancelled", None, 0, None
        try:
            verify = self._tls_verification()
            async with (
                asyncio.timeout(DOWNLOAD_DEADLINE_SECONDS),
                httpx.AsyncClient(verify=verify) as client,
            ):
                response = await client.get(self.url, timeout=30.0)
            status, size = response.status_code, len(response.content)
            response.raise_for_status()

            # Offload blocking I/O to a separate thread
            await asyncio.to_thread(self._write_file, filename, response.content)
            result = "ok"
            return filename
        except Exception as e:
            result, error = "failed", type(e).__name__
            raise FileProcessingError(f"{_failure_kind(e)}: {e}") from e
        finally:
            logger.info(
                "Download %s semester=%s status=%s bytes=%d duration_s=%.2f error=%s",
                result,
                self.semester,
                status,
                size,
                time.perf_counter() - started,
                error,
            )
