"""Decide which enrollment changes are reportable."""

from ..models import CourseChangeDetail, EnrollmentComparison


class ReportFormatter:
    """The rules for which changes the channel and digests report."""

    @staticmethod
    def has_reportable_section_change(section_change) -> bool:
        """Return whether a modified section has an enrollment-side change."""
        return (
            section_change.current_enrollment != section_change.previous_enrollment
            or section_change.current_capacity != section_change.previous_capacity
        )

    @classmethod
    def has_reportable_course_change(cls, course_change: CourseChangeDetail) -> bool:
        """Ignore instructor-only changes in reports."""
        return bool(
            course_change.added_sections
            or course_change.removed_sections
            or any(
                cls.has_reportable_section_change(section_change)
                for section_change in course_change.modified_sections
            )
        )

    def has_reportable_changes(self, comparison: EnrollmentComparison) -> bool:
        """Return whether a comparison warrants an enrollment report."""
        return bool(
            comparison.new_courses
            or comparison.removed_courses
            or any(
                self.has_reportable_course_change(course_change)
                for course_change in comparison.changed_courses
            )
        )
