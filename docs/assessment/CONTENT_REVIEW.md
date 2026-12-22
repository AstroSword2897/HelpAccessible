# Assessment content review

**Engineering review status:** complete<br>
**Professional content review status:** not yet performed

## What the questionnaire measures

The current fixed form records a caregiver's report of how consistently they have noticed 72 everyday behaviors
across communication, social interaction, daily routines, play, movement/sensory experiences, and more complex
activities. Each answer is a three-point caregiver report captured at one point in time.

It does **not** directly observe a child, diagnose a condition, estimate developmental age, establish severity, or
measure a validated psychological construct. Its supported product use is limited to suggesting how much assistance
the AuXel interface initially displays. A caregiver may change that setting independently.

## Engineering findings

- The browser presents the same 72 versioned items as the shared fixed-form catalog.
- All items must be answered before the browser can submit.
- The API now enforces the same rule when item-level answers are supplied: every canonical item code must appear
  exactly once. Partial, duplicate, and invented item codes are rejected.
- The server recalculates domain averages and the assistance setting from item-level answers. Client-supplied level
  values cannot override that calculation.
- Result copy now distinguishes caregiver report from direct observation and from professional assessment.
- A caregiver can correct or retake the questionnaire from the result screen.
- Configuration shows the saved result as a read-only questionnaire summary. It no longer calls the result
  "spectrum placement" or lets someone edit derived domain averages as though they were observed facts.

## Items requiring professional review

Engineering review cannot decide whether an item is developmentally appropriate or clinically well worded. A
qualified reviewer should examine, at minimum, items involving eye contact, responses to other people's emotions,
personal space, toileting, safety awareness, distress/meltdown wording, sensory tolerance, and AAC use. Review should
consider age range, disability-affirming language, cultural context, communication access, whether examples bias the
answer, and whether "typical" or compliance-oriented wording should be replaced.

No item should be described as professionally approved until that review is recorded with the item-bank version.
