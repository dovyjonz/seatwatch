-- What was already gone when each cohort's gate opened, per department, from the
-- last snapshot at or before the gate. The denominator is every listed
-- undergraduate course, not only those the cohort may register for. Gates before
-- the first snapshot are left out.
WITH at_gate AS (
    SELECT g.semester, g.priority, g.label, g.gate_at, c.course_id,
           arg_max(c.department, c.from_seq) AS department,
           arg_max(c.listed, c.from_seq) AS listed,
           arg_max(c.is_full, c.from_seq) AS is_full,
           arg_max(c.enrolled, c.from_seq) AS enrolled,
           arg_max(c.capacity, c.from_seq) AS capacity
    FROM registration_gate g
    JOIN course_state c
      ON c.semester = g.semester AND c.from_at <= g.gate_at
    GROUP BY g.semester, g.priority, g.label, g.gate_at, c.course_id
)
SELECT semester,
       priority,
       label,
       gate_at,
       department,
       count(*) AS total_courses,
       count(*) FILTER (WHERE is_full) AS full_courses,
       round(100.0 * count(*) FILTER (WHERE is_full) / count(*), 1)
           AS pct_courses_full,
       sum(capacity) AS total_seats,
       sum(enrolled) AS filled_seats,
       round(100.0 * sum(enrolled) / sum(capacity), 1) AS pct_seats_full
FROM at_gate
WHERE listed
GROUP BY semester, priority, label, gate_at, department
ORDER BY semester, gate_at, department;
