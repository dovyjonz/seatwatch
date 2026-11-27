"""
Custom exceptions for the SeatWatch application.
"""


class SeatWatchError(Exception):
    """Base class for exceptions in this application."""


class FileProcessingError(SeatWatchError):
    """Raised for errors related to file processing."""


class DataValidationError(SeatWatchError):
    """Raised for errors during data validation."""


class ConfigurationError(SeatWatchError):
    """Raised for configuration-related errors."""


class NotificationError(SeatWatchError):
    """Raised for errors related to sending notifications."""


class ReportGenerationError(SeatWatchError):
    """Raised for errors during report generation."""
