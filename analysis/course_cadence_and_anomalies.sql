-- How regularly each course is offered across the stored semesters, with oddities:
--   ghost_section_count    sections listed during a registration window that never
--                          had a single student
--   pre_gate_edit_events   section edits (listing, delisting, type, capacity or
--                          instructor, not enrollment) between a semester's first
--                          snapshot and its first gate
--   pre_drop_48h_net_delta net enrollment change over the 48 hours before the Drop
--                          deadline; empty without one
-- cadence_class only knows the stored semesters, so read it with semesters_offered.
WITH offered AS (
    SELECT DISTINCT semester, course_id, course_code,
           split_part(semester, ' ', 1) AS term,
           CAST(split_part(semester, ' ', 2) AS INTEGER) AS year,
           CASE split_part(semester, ' ', 1)
               WHEN 'Spring' THEN 1 WHEN 'Summer' THEN 2 ELSE 3
           END AS term_order
    FROM course_state
    WHERE listed
),
cadence AS (
    SELECT course_code,
           count(*) AS semesters_offered,
           string_agg(semester, ', ' ORDER BY year, term_order) AS terms_list,
           CASE
               WHEN count(*) = 1 THEN 'once'
               WHEN count(DISTINCT term) = 1 THEN lower(min(term)) || '_only'
               WHEN bool_or(term = 'Fall') AND bool_or(term = 'Spring')
                   THEN 'fall_and_spring'
               ELSE 'mixed'
           END AS cadence_class
    FROM offered
    GROUP BY course_code
),
ghost AS (
    SELECT semester, course_id, count(*) AS sections
    FROM (
        SELECT i.semester, i.course_id, i.section_id
        FROM section_state i
        JOIN window_snapshot w
          ON w.semester = i.semester
         AND w.sequence_no >= i.from_seq
         AND (i.to_seq IS NULL OR w.sequence_no < i.to_seq)
        WHERE i.listed
        GROUP BY i.semester, i.course_id, i.section_id
        HAVING max(i.enrollment_count) = 0
    )
    GROUP BY semester, course_id
),
pre_gate AS (
    SELECT e.semester, sc.course_id, count(*) AS edits
    FROM section_change_event e
    JOIN snapshots s
      ON s.semester = e.semester AND s.snapshot_id = e.snapshot_id
    JOIN section_catalog sc
      ON sc.semester = e.semester AND sc.section_id = e.section_id
    JOIN registration_window r ON r.semester = e.semester
    WHERE s.observed_at < r.opens_at
      AND s.sequence_no > (
          SELECT min(sequence_no) FROM snapshots f WHERE f.semester = e.semester
      )
      AND (e.event_kind <> 'UPDATE'
           OR e.old_capacity_count IS DISTINCT FROM e.new_capacity_count
           OR e.old_instructor IS DISTINCT FROM e.new_instructor
           OR e.old_section_type IS DISTINCT FROM e.new_section_type)
    GROUP BY e.semester, sc.course_id
),
pre_drop AS (
    SELECT semester, course_id,
           max(enrolled) FILTER (WHERE hours = 0)
             - max(enrolled) FILTER (WHERE hours = 48) AS net_delta
    FROM (
        SELECT c.semester, c.course_id, o.hours,
               arg_max(CASE WHEN c.listed THEN c.students ELSE 0 END, c.from_seq)
                   AS enrolled
        FROM registration_deadline d
        CROSS JOIN (VALUES (0), (48)) AS o(hours)
        JOIN course_state c
          ON c.semester = d.semester
         AND c.from_at <= d.deadline_at - to_hours(o.hours)
        WHERE lower(d.label) = 'drop'
        GROUP BY c.semester, c.course_id, o.hours
    )
    GROUP BY semester, course_id
)
SELECT c.course_code,
       c.semesters_offered,
       c.terms_list,
       c.cadence_class,
       coalesce(sum(g.sections), 0) AS ghost_section_count,
       coalesce(sum(p.edits), 0) AS pre_gate_edit_events,
       sum(d.net_delta) AS pre_drop_48h_net_delta
FROM cadence c
JOIN offered o ON o.course_code = c.course_code
LEFT JOIN ghost g ON g.semester = o.semester AND g.course_id = o.course_id
LEFT JOIN pre_gate p ON p.semester = o.semester AND p.course_id = o.course_id
LEFT JOIN pre_drop d ON d.semester = o.semester AND d.course_id = o.course_id
GROUP BY c.course_code, c.semesters_offered, c.terms_list, c.cadence_class
ORDER BY c.course_code;
