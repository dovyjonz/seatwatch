# Registrar schedule announcements

Source: the owner's university mailbox, 50 most recent threads from
`schedule-registrar@nu.edu.kz` with `[SCHEDULE ANNOUNCEMENT]` in the subject,
11–28 Aug 2026 (about 200 exist). Recipients are omitted on purpose.

## Subject kinds (count of 50)

| Subject prefix after `[SCHEDULE ANNOUNCEMENT] ` | n | Seats change? |
| --- | --- | --- |
| CAPACITY RAISE/DECREASE FOR COURSES | 14 | yes |
| CLASSROOM UPDATES FOR COURSES | 11 | no |
| NEW COURSES/SECTIONS | 7 | yes |
| SCHEDULE CHANGES | 5 | yes (sections move, students drop/add) |
| PRIORITY UPDATES FOR COURSES | 4 | yes (restrictions change) |
| INSTRUCTOR UPDATES FOR COURSES | 3 | yes (students move when the professor changes; owner, 21 Dec) |
| COURSE/SECTION CANCELLATION | 3 | yes |
| CAPACITY RAISE FOR COURSES | 1 | yes |
| CAPACITY DECREASE FOR COURSES | 1 | yes |
| `Re: ` + PRIORITY UPDATES FOR COURSES | 1 | reply/correction |

## Effective time

The subject ends with ` - EFFECTIVE IMMEDIATELY` (27 of 50) or
` - EFFECTIVE FROM HH.MM, MONTH D, YYYY` (23 of 50), for example
`EFFECTIVE FROM 16.30, AUGUST 24, 2026`, `EFFECTIVE FROM 20.30, AUGUST 13, 2026`.
Some older subjects have no suffix at all (`SCHEDULE CHANGES`, `NEW COURSES/SECTIONS`
without a dash): treat as immediate.

Body first line repeats it, with bold markers and inconsistent spacing:
`to be effective from* August\n26 at 16.00 (effective time): *`,
`effective from August 24, at 16.30 (effective time)`,
`effective from August 24 at 15.30 PM (effective time)`,
`effective immediately upon receipt of this announcement`.

Note 2 in every body: "During the admin's implementation of changes, the courses below
will become temporarily unavailable for registration. Registration resumes from the
effective time." So the effective time is when seats open.

## Body table (plain-text form, capacity kind)

```text
NO COURSE
OWNER SCHOOL COURSE
LEVEL COURSE ABBR COURSE TITLE SECTION CAP RAISED/DECREASED
TO
SoM UG NUSM 401 Introduction to Being a Physician 1L 52
SoM UG NUSM 402 Medical Anatomy 1L 52
GSB UG ECON 211 Economic Statistics 1L 145
GSB UG ECON 211 Economic Statistics 1T 60
GSB UG ECON 211 Economic Statistics 3T 60
We highly encourage students to regularly check their emails for
```

Row shape: `<school> <level> <ABBR> <NUM> <title words…> <section> [<new cap>]`.
Other kinds have different trailing columns; capture one plain-text body per kind as a
test fixture (course rows only, no recipients or signatures) before writing the parser.
Gmail thread ids for fixtures: capacity `1a03cdefd9ff8ea1`, classroom `1a047a9830fde1d1`,
schedule changes `1a0438e08f31821f`, new sections `1a043859ebfe7948`, cancellation
`1a043794909c14c2`, instructor `1a03d6be101ab5f6`, priority `1a032c55bde0fb4a`.

## Full inventory (checked 21 Dec 2026)

Every thread from `schedule-registrar@nu.edu.kz` in the owner's mailbox: 342 tagged
`[SCHEDULE ANNOUNCEMENT]` (8 Dec 2023 – 28 Aug 2026) and 40 untagged (Nov 2023 – Nov
2026). The table above was the newest 50 only.

Tagged kinds, all 342:

| Kind | n |
| --- | --- |
| NEW COURSES/SECTIONS | 50 |
| INSTRUCTOR UPDATES FOR COURSES | 49 |
| CLASSROOM UPDATES FOR COURSES | 48 |
| COURSE/SECTION CANCELLATION | 44 |
| SCHEDULE CHANGES | 43 |
| CAPACITY RAISE/DECREASE FOR COURSES | 36 |
| PRIORITY UPDATES FOR COURSES | 28 |
| CAPACITY RAISE FOR COURSES | 26 |
| CAPACITY DECREASE FOR COURSES | 4 |
| `Re:` replies to the above (registrar follow-ups) | 12 |
| REGISTRATION POSTPONED FOR ALL STUDENTS / FOR 1 HOUR | 2 |

Suffixes: `EFFECTIVE IMMEDIATELY` 196, `EFFECTIVE FROM HH.MM, MONTH D, YYYY` 143, none 2
(both POSTPONED), and one with junk after `IMMEDIATELY` ("Click to teach … Mail …"):
match the suffix as a prefix, ignore trailing text.

Postponements carry the new time only in the body:

- `19fd0f8af8cba7a5` (5 Aug 2026, POSTPONED FOR 1 HOUR): "postpone the First Priority
  Registration for 2nd Year Undergraduate Students by 1 hour. The registration will now
  begin at 14:00 instead of the …"
- `18c47da4989d1221` (8 Dec 2023, POSTPONED FOR ALL STUDENTS): "changes to the schedule
  for priority registration" (new times in the body).
- `19fd125723769fa6` (5 Aug 2026, untagged "Undergraduate Course Registration Update"):
  "due to technical issues the undergraduate course registration will proceed as follows:
  Registration for 7th-, 6th-, 5th-, 4th-, and 3rd-year …"

Untagged emails that affect seats, with a time in the body:

- `198c32ffbb70c19a` "[IMP] PHYS 161 Course Registration Resumes": "available starting
  from 22:00 (10:00 PM) on August 19".
- `198c1fadceec78e2` "[IMP] Temporary Unavailability of PHYS 161 Course Registration": no
  time ("until further notice").
- `193ab20bab647af7` "[IMP] Pending Registration Drop on December 13, 2024": "pending
  registration drop scheduled for 14:00 on December 13, 2024" (frees seats).
- `1916e5664e3958e7` "[IMP] PHYS 161 Section Adjustments"; `1989e0aef3a3e7e6` /
  `1989edface727891` waitlist technical issue / resolved: no single time.

Untagged, no seat effect: `[IMPORTANT] … Course Registration Dates`, `… Schedules, Key
Dates …`, `… Course Schedules and Registration Priorities Available …` (new term key dates,
example `1922e03d7cbc9cfd`); final exam schedules; withdrawal deadline reminders; form and
request notices; replies to the owner's own emails.
