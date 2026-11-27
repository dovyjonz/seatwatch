"""
Core utilities for the SeatWatch application.

This module provides centralized logging configuration and error handling utilities.
"""

from .exceptions import (
    ConfigurationError,
    DataValidationError,
    FileProcessingError,
    NotificationError,
    ReportGenerationError,
    SeatWatchError,
)
from .logging_config import setup_logging

__all__ = [
    "setup_logging",
    "SeatWatchError",
    "ConfigurationError",
    "DataValidationError",
    "FileProcessingError",
    "NotificationError",
    "ReportGenerationError",
]
