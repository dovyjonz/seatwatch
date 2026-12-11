-- How fast an instructor's sections reach 80% full, next to the course median, and
-- what enrollment did in the hour after the instructor was announced or changed.
-- Minutes run from the first gate. Changes count only inside the registration
-- window and belong to the new instructor. Descriptive only: gates open during the
-- same hour, so active_gate_label lists the gates in force at the changes.
WITH held AS (
    SELECT DISTINCT i.semester, i.course_id, i.section_id, i.instructor
    FROM section_state i
    JOIN window_snapshot w
      ON w.semester = i.semester
     AND w.sequence_no >= i.from_seq
     AND (i.to_seq IS NULL OR w.sequence_no < i.to_seq)
    WHERE i.listed
),
reached AS (
    -- The instructor listed when the section was first seen at 80%.
    SELECT i.semester, i.course_id, i.section_id,
           arg_min(coalesce(i.instructor, ''), w.sequence_no) AS instructor,
           min(date_diff('second', w.opens_at, w.observed_at)) / 60.0 AS minutes
    FROM section_state i
    JOIN window_snapshot w
      ON w.semester = i.semester
     AND w.sequence_no >= i.from_seq
     AND (i.to_seq IS NULL OR w.sequence_no < i.to_seq)
    WHERE i.listed
      AND i.capacity_count > 0
      AND i.enrollment_count >= 0.8 * i.capacity_count
    GROUP BY i.semester, i.course_id, i.section_id
),
course_speed AS (
    SELECT semester, course_id, median(minutes) AS minutes
    FROM reached
    GROUP BY semester, course_id
),
change AS (
    SELECT i.semester, i.course_id, i.section_id, i.instructor,
           i.old_instructor IS NULL AS was_tba,
           i.old_enrollment_count,
           i.from_at,
           w.gate_label
    FROM section_state i
    JOIN window_snapshot w
      ON w.semester = i.semester AND w.sequence_no = i.from_seq
    WHERE i.listed AND i.was_listed
      AND i.instructor IS NOT NULL
      AND i.instructor IS DISTINCT FROM i.old_instructor
),
change_effect AS (
    SELECT c.*,
           CASE WHEN h.listed
                THEN h.enrollment_count - c.old_enrollment_count END AS delta
    FROM change c
    ASOF JOIN section_state h
      ON h.semester = c.semester
     AND h.section_id = c.section_id
     AND c.from_at + INTERVAL 60 MINUTE >= h.from_at
),
change_total AS (
    SELECT semester, course_id, instructor,
           count(*) FILTER (WHERE was_tba) AS tba_to_named_count,
           count(*) FILTER (WHERE NOT was_tba) AS swap_count,
           sum(delta) AS delta_enrolled_60m_after_change,
           string_agg(DISTINCT gate_label, ', ' ORDER BY gate_label)
               AS active_gate_label
    FROM change_effect
    GROUP BY semester, course_id, instructor
)
SELECT h.semester,
       c.course_code,
       h.instructor,
       count(*) AS sections_count,
       round(median(r.minutes), 1) AS median_minutes_to_80pct,
       round(any_value(s.minutes), 1) AS course_median_minutes_to_80pct,
       coalesce(any_value(t.tba_to_named_count), 0) AS tba_to_named_count,
       coalesce(any_value(t.swap_count), 0) AS swap_count,
       any_value(t.delta_enrolled_60m_after_change) AS delta_enrolled_60m_after_change,
       any_value(t.active_gate_label) AS active_gate_label
FROM held h
JOIN course_catalog c
  ON c.semester = h.semester AND c.course_id = h.course_id
LEFT JOIN reached r
  ON r.semester = h.semester AND r.section_id = h.section_id
 AND r.instructor = h.instructor
LEFT JOIN course_speed s
  ON s.semester = h.semester AND s.course_id = h.course_id
LEFT JOIN change_total t
  ON t.semester = h.semester AND t.course_id = h.course_id
 AND t.instructor = h.instructor
WHERE h.instructor IS NOT NULL
GROUP BY h.semester, c.course_code, h.instructor
ORDER BY h.semester, c.course_code, h.instructor;
