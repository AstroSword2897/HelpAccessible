# Skill check v2: questions, answer scale, scoring and flow

Owner request 2026-12-08: "Look at proper clinical practices and those questions and get better skill assessment in
general also make the process more engaging". Owner decision: Claude proposes, the owner approves. **The pull request is
the approval step:** nothing here reaches caregivers until the owner merges it. A BCBA or SLP should review the
question wording and the age anchors before the household beta (see "Review before production").

This is a caregiver report of everyday skills. It is not a screening tool, a diagnosis, or a standardized
instrument, and the results say so (MedicalNotice stays on the results page).

## What was wrong with v1

| Problem | Example in v1 | Why it matters |
|---|---|---|
| Two questions in one ("double-barrelled") | "Uses **or** understands nonverbal communication"; "Tolerates **or** seeks movement" | A caregiver can't answer two things with one rating. Survey design guidance treats this as a basic error. |
| Eye contact scored as a skill | social.02 "Makes or maintains eye contact" | ASHA's autism guidance and neurodiversity-affirming practice don't treat eye contact as a target. Many autistic children listen better without it. |
| Deficit wording | "without prolonged meltdown", "without excessive distress" | It rates the child's distress, not a skill, and caregivers find it upsetting to answer. |
| Using a device scored as an advanced skill | advanced.12 "Uses a communication device or AAC" | Any way of communicating should count everywhere, and v1 did not say so. |
| Vague words | "appropriately", "with coordination", "some reciprocity" | Different caregivers read them differently. |
| Unclear scale | "Limited / rarely", "Sometimes / emerging", "Often / consistently" | This mixes how often with how well. "Sometimes" also covers a child who does it with help. |
| No "not sure" | A caregiver must guess about things they haven't seen | Guesses look the same as real answers in the score. |
| Unanswered areas counted as the lowest score | `domainScoresFromAnswers` leaves 0; `computeSupportLevel` counts 0; the adaptive model turns 0 into "most support" | One skipped area pushes the support level and tablet up, which is wrong. |
| Age ignored | A 2-year-old is asked to plan an activity or follow multi-step routines | "Not yet" for skills that aren't expected at that age still lowers the result. |
| One long page per area (12 questions plus notes) | | It's tiring, there's no sense of progress, and it's easy to miss a question. |
| Notes unbounded | `freeResponseData` accepts any size | It's a privacy and storage risk, and there's no guidance about what not to write. |

## Practice this follows

- **Rate what the child usually does, without help, and say what "help" means.** Caregiver-report adaptive
  measures (for example Vineland and ABAS) work this way. Applied behaviour analysis also separates
  independent from prompted responses. We use the structure only, no items: no Vineland, ABAS or VB-MAPP item is
  copied or paraphrased.
- **Ask one observable behaviour per question, with an everyday example**, and avoid double-barrelled questions.
  (Qualtrics: [double-barreled questions](https://www.qualtrics.com/experience-management/research/double-barreled-question/);
  Iowa DAS: [survey design best practices](https://dxtraining.iowa.gov/qualtrics/understanding-qualtrics-cx/guide-creating-great-surveys/survey-design-best-practices).)
  Listing ways of doing the same thing ("a word, a sign, a picture or a device") is not double-barrelled. Listing two
  different behaviours is.
- **Every form of communication counts, and there's no eye-contact or "looks normal" target.**
  (ASHA Practice Portal, [Autism](https://www.asha.org/practice-portal/clinical-topics/autism/) and
  [Communication about autism](https://asha.org/practice-portal/clinical-topics/autism/communication-about-autism).)
- **Age anchors come from the CDC "Learn the Signs. Act Early." milestones** (2022 revision; Zubler et al., *Pediatrics*
  2022, [PubMed 35132439](https://pubmed.ncbi.nlm.nih.gov/35132439/); [CDC milestones](https://www.cdc.gov/act-early/milestones/index.html)).
  A CDC milestone is something about 75% of children do by that age. So a question is **not asked** below its anchor
  age, rather than counting "not yet". The CDC says its milestones are for surveillance and conversation, not for
  screening or diagnosis ([key points](https://www.cdc.gov/act-early/milestones/key-points.html)), and we use them only to decide
  which questions to skip. Anchors marked "team" are our own estimates and need clinician review.
- **One question at a time with a visible progress bar** lowers effort and missed items on long forms
  ([SurveyMonkey: one question at a time](https://help.surveymonkey.com/en/surveymonkey/create/one-question-at-a-time/)).
  Short area introductions and finished-area check marks show progress. Results begin with strengths.
- **A recall period:** "in the past month", so answers describe now, not a good or bad day.

## Answer scale

| Button | Saved as | Meaning shown to the caregiver |
|---|---|---|
| Not yet | 1 | Doesn't do this yet |
| With help | 2 | Does it with a reminder, a model to copy, or a hand |
| On their own | 3 | Usually does it without help when it's needed |
| Not sure | not saved | Haven't seen it, or it doesn't come up. Not counted. |

Items 1–3 keep the existing 1–3 response range, so `assessment_responses` (CHECK 1–3), Invariant B (item code and
response only) and the shadow scorers are unchanged. "Not sure" is never sent to the server.

## Scoring (shared code, recomputed by the server)

1. **Asked items** are the ones whose anchor age is at or below the child's age in months. The server works the age
   out from the child profile's `dateOfBirth`. If there's no date of birth, every question is asked. An answer the
   client sends for a skipped item still counts, and that item then counts as asked.
2. **An area is scored** only when its scored answers (1–3) number at least `max(3, ceil(asked / 2))`. With 12
   asked, that's 6. Otherwise the area is **not scored** and is saved as `null`, never as a number. (`0` would
   be read as "lowest" by the tablet prompt order, the play galaxy, the Visit Packet's "most support-needed areas", the
   ObservedPart summary and the adaptive baseline schema, which accepts only 1–3 and would throw.)
3. **Area score** is the mean of its scored answers, rounded and kept within 1–3. This is unchanged from v1.
4. **Support level** is computed from scored areas only. `null` and values outside 1–3 are ignored. The
   cut points are unchanged: mean ≤ 1.5 gives 3, ≤ 2.5 gives 2, otherwise 1. Complexity is still `4 − support`.
5. If a submission includes item answers but **no area can be scored**, the server refuses it with 400. It doesn't
   save a made-up support level. The client says so first ("Not sure" answers aren't counted) and keeps the answers.
6. If a submission includes item answers, the server **scores from those answers only** and ignores the client's
   `domainScores`. A submission without item answers (the Configuration page's manual form) keeps today's behaviour:
   the scores are taken as given and the support level is recomputed.
7. **Consumers:** the adaptive baseline gets only scored areas (1–3), and a missing area is neutral (2), not "most
   support". The play galaxy falls back to the profile complexity for an unscored area. `AssessmentDomainScores`
   allows `null` per area, so TypeScript flags any consumer that assumes a number. The `assessment.completed.v1`
   event schema (`shared/events/schemas.ts`, `contracts/events/auxelEvent.schema.json`) allows `null` per area. Its
   only consumer is the in-process acknowledgement stub.

### Data saved

- `skill_assessments.age_months` (new, nullable SMALLINT, 0–300): the child's age when the check was saved, worked
  out by the server, so later reviews know which questions applied. The client never sends it.
- Notes: at most one per area, using keys `<area>-performance`, each at most **500 characters**. Anything else is
  refused with 400. The notes box says: "Please don't include names, addresses, or medical record numbers."
- Item bank: migration **089** adds the 72 v2 rows (same `item_code`s, `version = 2`, status `provisional`,
  uninformative prior) and retires the v1 rows (`status = 'retired'`, `retired_at` set). Rows already referenced
  by responses keep their text: the 064 trigger forbids changing it, and this migration doesn't try. Capture
  stores `item_version = 2` from then on, so v1 and v2 answers are never mixed up. The down migration deletes
  unreferenced v2 rows, keeps referenced ones retired, and un-retires v1.

## Flow (engaging, accessible)

1. **Intro:** child picker, "about 10 minutes", the scale explained once, and "we skip questions most children
   this age aren't expected to do yet".
2. For each of the 6 areas: an **area intro** (what the area covers, and finished areas shown with check marks),
   then **one question per screen** with its example. The progress bar shows "Question n of N" and the area
   ("Area 2 of 6"). Choosing an answer moves on. **Back** returns to the previous screen, with the earlier answer
   still selected.
3. **Area notes** (optional, 500 characters, privacy hint), then "Continue" or "See results".
4. **Results:** "What {name} does on their own" (strengths first), "Skills {name} is building with help", each area
   in words ("Mostly on their own", "Often with help", "Mostly not yet", "Not scored: not enough answers"), the
   support level with MedicalNotice, and "Apply to profile". The results show what the server saved, not a
   client-side guess.
5. Focus moves to each new screen's heading, so screen readers announce it. Answers are buttons with
   `aria-pressed`, not radios, so arrow keys can't change an answer by accident. Every button is at least 44 px.

Labels kept so existing links and synthetics still match: heading "Skill assessment", button "Start assessment",
results heading "Assessment complete".

## Areas and questions (v2)

Area keys don't change, because the adaptive engine, outbox events and stored scores use them. Only the titles shown
to caregivers change.

| Key | Title shown | Covers |
|---|---|---|
| communication | Communication | Asking, refusing, understanding, telling. Any way of communicating counts. |
| social | Being with others | Sharing attention, turns, greeting, noticing others, playing together. |
| adaptive | Daily living & coping | Eating, dressing, toilet, waiting, changes, calming down, safety. |
| play | Play | Exploring, using toys, pretending, building, games. |
| physical | Movement & body | Hands, moving, balance, and handling loud or busy places. |
| advanced | Thinking & planning | Attention, choices, problem solving, early learning, planning. |

Every question reads "In the past month, does your child…" on screen; the table shows the rest. "Age" is the
anchor in months: below it, the question is skipped.

### Communication

| Code | Does your child… | Example | Age | Source |
|---|---|---|---|---|
| communication.01 | ask for something they want? | reaching, pointing, a word, a sign, a picture, or a device | 15 | CDC 15 mo |
| communication.02 | respond when you call their name? | turning, stopping, answering, or coming over | 9 | CDC 9 mo |
| communication.03 | follow a one-step direction? | "Give me the cup." | 18 | CDC 18 mo |
| communication.04 | follow a two-step direction? | "Put the toy down and close the door." | 30 | CDC 30 mo |
| communication.05 | let you know "no" or "stop"? | pushing it away, shaking their head, saying or signing "no" | 12 | team |
| communication.06 | put two words or symbols together? | "more milk", or two pictures on a device | 24 | CDC 24 mo |
| communication.07 | ask for help when they are stuck? | handing you a jar, saying or signing "help" | 15 | CDC 15 mo |
| communication.08 | tell you how they feel or that something hurts? | "hurt", "tired", a feelings picture | 36 | team |
| communication.09 | comment on things without being asked? | "big truck!", or showing you a picture of a plane they saw | 24 | team |
| communication.10 | point to a picture you name in a book? | "Where's the dog?" | 24 | CDC 24 mo |
| communication.11 | ask who, what, where, or why questions? | "What's that?", "Where's Daddy?" | 36 | CDC 36 mo |
| communication.12 | tell you about something that happened during their day? | in words, signs, pictures, or on a device | 48 | CDC 48 mo |

### Being with others

| Code | Does your child… | Example | Age | Source |
|---|---|---|---|---|
| social.01 | show you something just to share it? | holding up a toy or pointing at a dog so you see it too | 18 | CDC 18 mo |
| social.02 | take turns with you in a simple game? | rolling a ball back and forth, peekaboo | 12 | CDC 12 mo |
| social.03 | wave or say "bye" when someone leaves? | waving, saying or signing "bye" | 12 | CDC 12 mo |
| social.04 | notice when someone is hurt or upset? | stopping, looking sad, or coming over | 24 | CDC 24 mo |
| social.05 | start playing or doing something with you? | bringing you a book, pulling your hand to the toys | 12 | team |
| social.06 | play near other children? | building next to another child at the park | 30 | CDC 30 mo |
| social.07 | copy what other people do? | clapping when others clap, copying another child's game | 15 | CDC 15 mo |
| social.08 | join other children who are playing? | joining a chase game or a sandbox | 36 | CDC 36 mo |
| social.09 | go back and forth with you in a conversation for at least two turns? | in words, signs, or on a device | 36 | CDC 36 mo |
| social.10 | comfort someone who is hurt or sad? | bringing a toy, a hug, or patting them | 48 | CDC 48 mo |
| social.11 | let another child have a turn with a toy? | when the other child asks | 36 | team |
| social.12 | show they know the difference between familiar people and new people? | going to you, staying close, or quieter with someone new | 9 | CDC 9 mo |

### Daily living & coping

| Code | Does your child… | Example | Age | Source |
|---|---|---|---|---|
| adaptive.01 | do a step of a daily routine they know? | washing hands before eating, putting a cup on the counter | 24 | team |
| adaptive.02 | eat with a spoon? | scooping cereal or yogurt | 24 | CDC 24 mo |
| adaptive.03 | drink from a cup without a lid? | some spills are fine | 18 | CDC 18 mo |
| adaptive.04 | take off some of their clothes? | loose pants, socks, an open jacket | 30 | CDC 30 mo |
| adaptive.05 | put on some of their clothes? | loose pants or a jacket | 36 | CDC 36 mo |
| adaptive.06 | use the toilet during the day? | reminders count as "With help" | 42 | team |
| adaptive.07 | wash their hands? | at the sink, with soap | 36 | team |
| adaptive.08 | move to the next activity when it's time? | from play to dinner after a warning | 24 | team |
| adaptive.09 | wait a short time for something they want? | while you get the snack | 24 | team |
| adaptive.10 | settle again after being told "not now"? | within a few minutes, with or without comfort | 24 | team |
| adaptive.11 | use something that helps them calm down when upset? | a hug, a favourite item, deep breaths, a quiet space | 36 | team |
| adaptive.12 | stay away from something dangerous when you warn them? | not touching a hot stove | 36 | CDC 36 mo |

### Play

| Code | Does your child… | Example | Age | Source |
|---|---|---|---|---|
| play.01 | explore new toys or objects? | touching, shaking, or trying out how it works | 9 | team |
| play.02 | use toys the way they work? | pushing a toy car, pressing buttons | 18 | CDC 18 mo |
| play.03 | use things to pretend? | feeding a block to a doll as food | 30 | CDC 30 mo |
| play.04 | stay with one activity for a few minutes? | 2–3 minutes with a puzzle or blocks | 24 | team |
| play.05 | copy a play action you show them? | you stack a block, then they stack one | 15 | team |
| play.06 | play with two toys together? | putting a doll in a car | 24 | CDC 24 mo |
| play.07 | try a new activity when you offer one? | a new game or toy | 24 | team |
| play.08 | work switches, knobs, or buttons on toys to make something happen? | pressing a button to play music | 24 | CDC 24 mo |
| play.09 | stack or build things? | a tower of two or more blocks | 15 | CDC 15 mo |
| play.10 | pretend to be someone or something else? | a teacher, a superhero, a dog | 48 | CDC 48 mo |
| play.11 | follow the rules or take turns in a game with other children? | waiting for their turn in a board game | 60 | CDC 60 mo |
| play.12 | come up with their own play ideas? | making a block road for their cars | 36 | team |

### Movement & body

| Code | Does your child… | Example | Age | Source |
|---|---|---|---|---|
| physical.01 | pick up small things between thumb and finger? | a piece of cereal | 12 | CDC 12 mo |
| physical.02 | scribble with a crayon? | on paper | 18 | CDC 18 mo |
| physical.03 | walk up a few stairs? | holding a rail or your hand counts as "With help" | 24 | CDC 24 mo |
| physical.04 | run? | at the park | 24 | CDC 24 mo |
| physical.05 | kick a ball? | | 24 | CDC 24 mo |
| physical.06 | jump with both feet off the ground? | | 30 | CDC 30 mo |
| physical.07 | copy a movement you show them? | clapping, stomping, arms up | 18 | team |
| physical.08 | twist things open? | a door knob or a jar lid | 30 | CDC 30 mo |
| physical.09 | catch a large ball? | most of the time | 48 | CDC 48 mo |
| physical.10 | hold a crayon between fingers and thumb? | not in a fist | 48 | CDC 48 mo |
| physical.11 | let you know when a sound is too loud for them? | covering ears, saying "too loud", moving away | 24 | team |
| physical.12 | use something that helps in loud or busy places? | headphones, a quiet corner, a favourite item | 36 | team |

### Thinking & planning

| Code | Does your child… | Example | Age | Source |
|---|---|---|---|---|
| advanced.01 | stay with something you do together for a few minutes? | a short book | 24 | team |
| advanced.02 | use a "first–then" or picture schedule? | "first shoes, then park" | 30 | team |
| advanced.03 | look for a toy they saw you hide? | under a blanket | 12 | CDC 12 mo |
| advanced.04 | sort things by colour or shape? | all the red blocks in one pile | 36 | team |
| advanced.05 | count out loud to 10? | | 60 | CDC 60 mo |
| advanced.06 | name some letters when you point to them? | | 60 | CDC 60 mo |
| advanced.07 | finish a short task from start to end? | putting all the toys in the box | 36 | team |
| advanced.08 | choose between two things you offer? | "apple or banana?", by pointing, saying, or on a device | 18 | team |
| advanced.09 | try another way when something doesn't work? | turning a puzzle piece, standing on a stool to reach | 30 | CDC 30 mo |
| advanced.10 | cope with a small change to the plan? | a different way to school | 36 | team |
| advanced.11 | tell what comes next in a story they know well? | | 48 | CDC 48 mo |
| advanced.12 | get the things they need for an activity? | paper and crayons to draw | 48 | team |

Checks enforced by tests: 72 items (6 × 12), unique codes and texts, no " and/or ", no item text containing "eye
contact", "appropriately" or "meltdown", every item has an example field (empty allowed) and an anchor age
0–72, and the 089 seed matches this catalog exactly.

This closes **DR-20** (docs/backlog/AUX-128.md): the two v1 items that said "without prolonged meltdown" are gone,
and their exceptions are removed from `scripts/ci-banned-copy.mjs`.

## Merging with main's complete-questionnaire rule (#317, owner decision 2026-12-21)
PR #317, now on `main`, made every submission contain all 72 items exactly once. It also made the saved results
read-only in Configuration, and renamed the flow a caregiver-reported "setup questionnaire". Skill check v2 sends only
the items that were asked and answered: items above the child's age and "Not sure" answers are left out. The two rules
can't both hold. Owner decision: **keep v2's age-based skipping, "Not sure" and per-area notes, while still refusing
unknown or repeated items as main does.**

**Submission rule** (`answeredAssessmentItemResponsesSchema` in `shared/assessment/itemResponses.ts`, used by the app
server and the assessment service):
- `itemResponses` is required and holds 1 to 72 answers;
- every `itemCode` is one of the fixed form's 72 codes, and each appears at most once;
- missing items are allowed. Whether an area has enough answers to be scored is still decided by the server
  (`scoreSkillCheck`, `NotEnoughAnswersError` → 400);
- a submission with no item answers is refused. The scores always come from item answers, never from client-sent
  summary scores (main's #317 intent).

**Kept from main:**
- **Configuration** shows the saved results read-only, with "Correct or retake answers". v2's "Not scored" option on
  the old editable score boxes is dropped, because those boxes no longer exist. The read-only summary shows no
  per-area numbers, so an unscored area needs nothing extra there.
- **Wording:**
  - the start button is "Start questionnaire";
  - the saved heading is "Setup questionnaire saved";
  - the results page also offers "Correct or retake answers".

  v2's other text is unchanged: answer labels, area titles, the results in words, and the not-a-diagnosis line.

**Tests:**
- the rule accepts the full form and a partial one (age-skipped or "Not sure");
- it refuses an empty submission, an unknown code and a repeated code;
- the assessment service refuses the same cases;
- the page tests use the new wording.

## Review before production

- BCBA or SLP review of the wording and of every "team" anchor age (27 of 72).
- Item calibration stays provisional. The psychometric gates in `docs/assessment/STATUS.md` are unchanged
  (NOT_VERIFIED). v2 resets any v1 calibration evidence, and there wasn't any (no households captured).
- Saving progress partway through isn't included. If a caregiver leaves the page, they start again. Add it if the beta
  shows people dropping out.
