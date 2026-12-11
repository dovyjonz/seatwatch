-- When each section first had no free seat inside the registration window, and
-- which gate was in force. A section already full at the first gate gets the first
-- snapshot after it. prev_gap_seconds bounds how much earlier it may have filled
-- (an upper bound, see snapshots in _base.sql).
WITH first_full AS (
    SELECT i.semester, i.course_id, i.section_id, i.section_code,
           min(w.sequence_no) AS sequence_no
    FROM section_state i
    JOIN window_snapshot w
      ON w.semester = i.semester
     AND w.sequence_no >= i.from_seq
     AND (i.to_seq IS NULL OR w.sequence_no < i.to_seq)
    WHERE i.is_full
    GROUP BY i.semester, i.course_id, i.section_id, i.section_code
),
reopening AS (
    SELECT i.semester, i.section_id, max(i.from_seq) AS last_seq
    FROM section_state i
    JOIN window_snapshot w
      ON w.semester = i.semester AND w.sequence_no = i.from_seq
    WHERE i.reopened
    GROUP BY i.semester, i.section_id
)
SELECT f.semester,
       c.course_code,
       f.section_code,
       w.observed_at AS first_full_at,
       w.gate_label,
       date_diff('second', w.gate_at, w.observed_at) / 60.0 AS minutes_after_gate,
       date_diff('second', p.last_seen_at, w.observed_at) AS prev_gap_seconds,
       coalesce(r.last_seq > f.sequence_no, false) AS ever_reopened
FROM first_full f
JOIN window_snapshot w
  ON w.semester = f.semester AND w.sequence_no = f.sequence_no
JOIN course_catalog c
  ON c.semester = f.semester AND c.course_id = f.course_id
LEFT JOIN snapshots p
  ON p.semester = f.semester AND p.sequence_no = f.sequence_no - 1
LEFT JOIN reopening r
  ON r.semester = f.semester AND r.section_id = f.section_id
ORDER BY f.semester, first_full_at, c.course_code, f.section_code;
