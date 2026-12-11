-- Seats coming back: how often a full section was seen with a free seat inside the
-- registration window, and for how long. A seat taken again between two snapshots
-- is never seen; median_poll_gap_minutes is the (upper bound) blind spot before the
-- reopenings. median_open_minutes skips seats not taken again before the window closed.
-- window_phase is 'no_deadline' unless both Drop and Close are configured.
WITH deadline AS (
    SELECT semester,
           max(deadline_at) FILTER (WHERE lower(label) = 'drop') AS drop_at,
           max(deadline_at) FILTER (WHERE lower(label) = 'close') AS close_at
    FROM registration_deadline
    GROUP BY semester
),
reopening AS (
    SELECT i.semester, i.course_id, i.section_id, i.section_code, i.from_at,
           i.gap_seconds,
           (SELECT min(n.from_at)
            FROM section_state n
            JOIN window_snapshot e
              ON e.semester = n.semester AND e.sequence_no = n.from_seq
            WHERE n.semester = i.semester
              AND n.section_id = i.section_id
              AND n.from_seq > i.from_seq
              AND (n.is_full OR NOT n.listed)) AS ended_at
    FROM section_state i
    JOIN window_snapshot w
      ON w.semester = i.semester AND w.sequence_no = i.from_seq
    WHERE i.reopened
),
timed AS (
    SELECT r.*,
           CASE
               WHEN d.drop_at IS NULL OR d.close_at IS NULL THEN 'no_deadline'
               WHEN r.from_at < d.drop_at THEN 'pre_drop'
               ELSE 'drop_to_close'
           END AS window_phase,
           -- Delisting also ends the opening, but nobody took the seat.
           CASE WHEN n.is_full
                THEN date_diff('second', r.from_at, r.ended_at) / 60.0
           END AS open_minutes
    FROM reopening r
    LEFT JOIN deadline d ON d.semester = r.semester
    LEFT JOIN section_state n
      ON n.semester = r.semester AND n.section_id = r.section_id
     AND n.from_at = r.ended_at
)
SELECT t.semester,
       c.course_code,
       t.section_code,
       t.window_phase,
       count(*) AS visible_reopen_count,
       round(median(t.open_minutes), 1) AS median_open_minutes,
       round(median(t.gap_seconds / 60.0), 1) AS median_poll_gap_minutes
FROM timed t
JOIN course_catalog c
  ON c.semester = t.semester AND c.course_id = t.course_id
GROUP BY t.semester, c.course_code, t.section_code, t.window_phase
ORDER BY t.semester, c.course_code, t.section_code, t.window_phase DESC;
