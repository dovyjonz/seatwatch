# Writing user-facing text

This applies to every word a student can read: the site, the Mini App, the bot, digests,
channel reports, link previews, page titles, accessible labels, and error and empty states.

Follow these guides, in this order when they disagree:

1. The SeatWatch rules below.
2. [GOV.UK error messages](https://design-system.service.gov.uk/components/error-message/),
   for errors.
3. [Google developer documentation style guide](https://developers.google.com/style/highlights).
4. [Microsoft's top 10 tips for style and voice](https://learn.microsoft.com/en-us/style-guide/top-10-tips-style-voice).

## SeatWatch rules

- Lead with what the reader needs. Use present tense, active voice and short sentences.
- Say only what the data shows. Give the time SeatWatch found a change, not a guess at when
  it happened. Mark an inference as one.
- Leave out how the system works.
- An error says what happened and what to do next.
- An empty state is a sentence, not a dash or a blank.
- Use one name for one thing: watch, course, section, slot, professor, seats left.
- Use sentence case. Join details with a comma or a new line.
- Countdowns are compact, two units at most: "in 9d 4h".
- Don't invent abbreviations. Registrar codes such as P1 Y3 and 1L are fine.
- Don't add taglines, marketing words or instructions for a control that is already clear.

`tests/test_copy_rules.py` rejects middle dots, and words such as "snapshot" and "please" in Python
messages. In the frontend, check those words yourself.

Before finishing a change, read each new or changed string in the rendered page or message.
Change every place that uses the same wording, and update tests that quote it.
