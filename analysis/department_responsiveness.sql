-- How departments react after a course fills during the registration window. An
-- intervention is a capacity increase on a listed section or a section listed for
-- the first time, at or after the moment the course filled (a section that only
-- disappeared from the file and came back does not count). total_seats_added sums
-- section seats, so a new lecture with its recitations counts both.
WITH course_full AS (
    SELECT c.semester, c.course_id, min(w.sequence_no) AS full_seq
    FROM course_state c
    JOIN window_snapshot w
      ON w.semester = c.semester
     AND w.sequence_no >= c.from_seq
     AND (c.to_seq IS NULL OR w.sequence_no < c.to_seq)
    WHERE c.is_full
    GROUP BY c.semester, c.course_id
),
intervention AS (
    SELECT f.semester, f.course_id,
           date_diff('second', full_at.observed_at, min(w.observed_at)) / 3600.0
               AS hours,
           sum(i.capacity_count - coalesce(i.old_capacity_count, 0)) AS seats
    FROM course_full f
    JOIN snapshots full_at
      ON full_at.semester = f.semester AND full_at.sequence_no = f.full_seq
    JOIN section_state i
      ON i.semester = f.semester AND i.course_id = f.course_id
     AND i.from_seq > f.full_seq
    JOIN window_snapshot w
      ON w.semester = i.semester AND w.sequence_no = i.from_seq
    WHERE i.listed
      AND (i.was_listed IS NULL
           OR (i.was_listed AND i.capacity_count > i.old_capacity_count))
    GROUP BY f.semester, f.course_id, full_at.observed_at
),
overcap AS (
    SELECT i.semester, i.course_id,
           max(i.enrollment_count - i.capacity_count) AS seats
    FROM section_state i
    JOIN registration_window r ON r.semester = i.semester
    WHERE i.listed
      AND (i.to_at IS NULL OR i.to_at > r.opens_at)
      AND (r.closes_at IS NULL OR i.from_at <= r.closes_at)
    GROUP BY i.semester, i.course_id
),
pre_gate AS (
    SELECT c.semester, c.course_id,
           arg_max(CASE WHEN c.listed THEN c.enrolled ELSE 0 END, c.from_seq)
               AS enrolled
    FROM course_state c
    JOIN registration_window r ON r.semester = c.semester
    WHERE c.from_at < r.opens_at
    GROUP BY c.semester, c.course_id
)
SELECT ca.semester,
       ca.department,
       count(f.course_id) AS courses_hitting_full,
       count(i.course_id) AS courses_with_cap_bump_or_add,
       round(median(i.hours), 2) AS median_hours_to_intervention,
       coalesce(sum(i.seats), 0) AS total_seats_added,
       greatest(coalesce(max(o.seats), 0), 0) AS max_overcap_seats,
       sum(p.enrolled) AS pre_gate_enrolled_seats
FROM course_attr ca
JOIN registration_window r ON r.semester = ca.semester
LEFT JOIN course_full f
  ON f.semester = ca.semester AND f.course_id = ca.course_id
LEFT JOIN intervention i
  ON i.semester = ca.semester AND i.course_id = ca.course_id
LEFT JOIN overcap o
  ON o.semester = ca.semester AND o.course_id = ca.course_id
LEFT JOIN pre_gate p
  ON p.semester = ca.semester AND p.course_id = ca.course_id
GROUP BY ca.semester, ca.department
ORDER BY ca.semester, ca.department;
