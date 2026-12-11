-- Derived views shared by every saved query. Loaded by seatwatch.analysis
-- after the per-semester union views (course_catalog, section_catalog,
-- state_snapshot, *_change_event, ...) exist. Files starting with "_" are not
-- runnable with `seatwatch analyze`.
--
-- Snapshot and section ids are only unique within one semester database, so
-- every join below also matches on `semester`.

-- last_seen_at is the last time the stored state was confirmed. The scheduler
-- skips the write when a file is unchanged, so last_seen_at can be hours behind
-- the last real poll: a gap to the next snapshot is an upper bound.
CREATE OR REPLACE VIEW snapshots AS
SELECT semester,
       snapshot_id,
       sequence_no,
       CAST(observed_at AS TIMESTAMP) AS observed_at,
       CAST(last_seen_at AS TIMESTAMP) AS last_seen_at,
       overall_fill
FROM state_snapshot;

-- Latest known department and title per course (courses removed from the
-- registrar's feed keep the values they had before removal).
CREATE OR REPLACE VIEW course_attr AS
SELECT e.semester,
       e.course_id,
       c.course_code,
       arg_max(e.new_department, s.sequence_no)
           FILTER (WHERE e.event_kind <> 'REMOVE') AS department,
       arg_max(e.new_title, s.sequence_no)
           FILTER (WHERE e.event_kind <> 'REMOVE') AS course_title
FROM course_change_event e
JOIN state_snapshot s
  ON s.semester = e.semester AND s.snapshot_id = e.snapshot_id
JOIN course_catalog c
  ON c.semester = e.semester AND c.course_id = e.course_id
GROUP BY e.semester, e.course_id, c.course_code;

-- Each section change event holds from its snapshot until the next event for
-- the same section.
CREATE OR REPLACE VIEW section_interval AS
SELECT e.semester,
       e.section_id,
       e.event_kind,
       s.sequence_no AS from_seq,
       lead(s.sequence_no) OVER (
           PARTITION BY e.semester, e.section_id ORDER BY s.sequence_no
       ) AS to_seq,
       e.new_section_type AS section_type,
       e.new_enrollment_count AS enrollment_count,
       e.new_capacity_count AS capacity_count,
       e.new_instructor AS instructor
FROM section_change_event e
JOIN state_snapshot s
  ON s.semester = e.semester AND s.snapshot_id = e.snapshot_id;

-- One row per section present in each snapshot.
CREATE OR REPLACE VIEW section_history AS
SELECT i.semester,
       sn.snapshot_id,
       sn.sequence_no,
       sn.observed_at,
       ca.course_code,
       ca.department,
       ca.course_title,
       sc.section_code,
       i.section_type,
       i.instructor,
       i.enrollment_count,
       i.capacity_count,
       i.enrollment_count * 1.0 / i.capacity_count AS fill
FROM section_interval i
JOIN snapshots sn
  ON sn.semester = i.semester
 AND sn.sequence_no >= i.from_seq
 AND (i.to_seq IS NULL OR sn.sequence_no < i.to_seq)
JOIN section_catalog sc
  ON sc.semester = i.semester AND sc.section_id = i.section_id
LEFT JOIN course_attr ca
  ON ca.semester = i.semester AND ca.course_id = sc.course_id
WHERE i.event_kind <> 'REMOVE';

-- section_interval with times, the course, and the neighbouring states.
-- "Full" is enrollment at or above a positive capacity. reopened marks a full
-- section seen with a free seat in its next state while it stayed listed.
-- gap_seconds is how long before from_at the previous state was last confirmed.
CREATE OR REPLACE VIEW section_state AS
WITH state AS (
    SELECT i.semester,
           sc.course_id,
           i.section_id,
           sc.section_code,
           i.event_kind,
           i.from_seq,
           i.to_seq,
           s.observed_at AS from_at,
           t.observed_at AS to_at,
           date_diff('second', p.last_seen_at, s.observed_at) AS gap_seconds,
           -- Registrar spellings of the type differ only in case, except Lb = B.
           CASE WHEN upper(i.section_type) = 'LB' THEN 'B'
                ELSE upper(i.section_type) END AS section_type,
           i.enrollment_count,
           i.capacity_count,
           CASE WHEN upper(trim(i.instructor)) NOT IN ('', 'TBA')
                THEN trim(i.instructor) END AS instructor,
           i.event_kind <> 'REMOVE' AS listed,
           i.event_kind <> 'REMOVE' AND i.capacity_count > 0
               AND i.enrollment_count >= i.capacity_count AS is_full
    FROM section_interval i
    JOIN section_catalog sc
      ON sc.semester = i.semester AND sc.section_id = i.section_id
    JOIN snapshots s
      ON s.semester = i.semester AND s.sequence_no = i.from_seq
    LEFT JOIN snapshots t
      ON t.semester = i.semester AND t.sequence_no = i.to_seq
    LEFT JOIN snapshots p
      ON p.semester = i.semester AND p.sequence_no = i.from_seq - 1
)
SELECT *,
       lag(listed) OVER w AS was_listed,
       lag(instructor) OVER w AS old_instructor,
       lag(enrollment_count) OVER w AS old_enrollment_count,
       lag(capacity_count) OVER w AS old_capacity_count,
       coalesce(lag(is_full) OVER w, false) AND listed AND NOT is_full
           AND capacity_count > 0 AS reopened
FROM state
WINDOW w AS (PARTITION BY semester, section_id ORDER BY from_seq);

-- One row per course for each snapshot where one of its sections changed, valid
-- until to_seq. A course is full when every listed section of at least one type
-- is full. A student needs one section of each type, so enrolled and capacity are
-- those of the type with the fewest free seats (then the smallest). students is the
-- largest per-type enrollment: comparable over time, whichever type is scarce. A course with no listed sections has listed = false.
CREATE OR REPLACE VIEW course_state AS
WITH point AS (
    SELECT DISTINCT semester, course_id, from_seq FROM section_state
),
by_type AS (
    SELECT p.semester, p.course_id, p.from_seq, i.section_type,
           sum(i.enrollment_count) AS enrolled,
           sum(i.capacity_count) AS capacity,
           sum(greatest(i.capacity_count - i.enrollment_count, 0)) AS available,
           bool_and(i.is_full) AS type_full
    FROM point p
    LEFT JOIN section_state i
      ON i.semester = p.semester
     AND i.course_id = p.course_id
     AND i.from_seq <= p.from_seq
     AND (i.to_seq IS NULL OR p.from_seq < i.to_seq)
     AND i.listed
    GROUP BY p.semester, p.course_id, p.from_seq, i.section_type
),
by_course AS (
    SELECT semester, course_id, from_seq,
           arg_min(enrolled, (available, capacity)) AS enrolled,
           arg_min(capacity, (available, capacity)) AS capacity,
           max(enrolled) AS students,
           coalesce(bool_or(type_full), false) AS is_full,
           count(section_type) > 0 AS listed
    FROM by_type
    GROUP BY semester, course_id, from_seq
)
SELECT c.*,
       s.observed_at AS from_at,
       lead(c.from_seq) OVER (
           PARTITION BY c.semester, c.course_id ORDER BY c.from_seq
       ) AS to_seq,
       ca.course_code,
       ca.department
FROM by_course c
JOIN snapshots s
  ON s.semester = c.semester AND s.sequence_no = c.from_seq
JOIN course_attr ca
  ON ca.semester = c.semester AND ca.course_id = c.course_id;

-- Snapshots inside each registration window, with the gate in force. The window
-- has no end when no "Close" deadline is configured.
CREATE OR REPLACE VIEW window_snapshot AS
SELECT s.semester,
       s.sequence_no,
       s.observed_at,
       w.opens_at,
       'P' || g.priority || ' ' || g.label AS gate_label,
       g.gate_at
FROM snapshots s
JOIN registration_window w ON w.semester = s.semester
ASOF JOIN registration_gate g
  ON g.semester = s.semester AND s.observed_at >= g.gate_at
WHERE s.observed_at >= w.opens_at
  AND (w.closes_at IS NULL OR s.observed_at <= w.closes_at);
