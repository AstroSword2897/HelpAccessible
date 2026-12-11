# Readable text everywhere (owner request, 2026-12-08)

"Have the text easier to read on the eyes within all areas." This page says what that means in numbers, so a test can
hold it and a later change can't quietly undo it.

## 1. What was measured (2026-12-08, `main` 8a379ad)

Contrast is the WCAG 2.2 ratio between a text colour and the surface it sits on. Normal-size text needs **4.5:1**
(AA). These theme pairs were below it:

| Theme | Pair | Was | Where it shows |
|---|---|---|---|
| Default | white on blue (`primary`) | 3.18 | Every main button; blue link text was lower still |
| Default | white on green (`secondary`) | 2.30 | Secondary buttons and badges |
| Default | white on red (`destructive`) | 3.78 | Delete and warning buttons |
| Dark | near-white on red | 4.37 | Delete and warning buttons |
| Calm | grey helper text (`muted-foreground`) on page, muted and card | 4.07 / 3.71 / 4.45 | Dates, hints, captions |
| Calm | white on blue (`primary`) | 4.20 | Main buttons |

Also:
- **Small print:** 143 places use 12 px text, and three use 9–11 px.
- **Faded text:** 19 places draw already-grey text at 50–80 % opacity, which drops it below 4.5:1.
- **Yellow text:** one lesson-feedback line is yellow on a light background.

## 2. Intended behaviour

- **Contrast:** every text colour in every theme (default, dark, calm) reaches at least **4.6:1** on each surface it
  sits on (page, muted panel, card, its own button colour). Blue, red and calm accent are also checked as text on the
  page, because they are used for links and warnings. Hues stay the same; colours get deeper where needed. The bright
  green keeps its colour and gets dark text instead of white.
- **Size:** the smallest Tailwind size `text-xs` is **13 px** (was 12) and `text-sm` is **15 px** (was 14), each with
  comfortable line spacing. No text is set below 12 px.
- **No faded text:** grey text is never faded further with opacity (`text-muted-foreground/NN`, `text-foreground/NN`).
  Disabled controls and decorative icons may still use opacity.
- **Headings:** normal letter spacing (no `tracking-tight`), so the rounded heading font doesn't crowd.

## 3. Governance

- **No content or behaviour changes:** only colours, sizes and spacing change. No wording, layout logic or feature flag
  changes.
- **Child tablet:** it uses the same theme tokens, so it gets the same contrast. Its tiles and grids are checked in a
  real browser after the change for clipped or wrapped labels.
- **Guard tests:** a new colour or a faded-text class that breaks these rules fails a unit test, not a review.

## 4. Responsibilities

| Unit | Owns |
|---|---|
| `client/src/index.css` | Theme colour tokens for default, dark, calm and the playful mirror; base heading style |
| `tailwind.config.ts` | The type scale (`text-xs`, `text-sm` sizes and line heights) |
| `client/src/theme.readability.test.ts` | Contrast of every text pair in every theme, the type scale, and the ban on faded or sub-12 px text |

## 5. Room to breathe (owner request, 2026-12-10)

"It is aesthetically pleasing but the text is clumped up a bit." Sections 1–4 made text readable letter by letter.
This section spaces it out so a page reads easily as a whole. Unlike section 3, it changes wording: long passages get
shorter and friendlier (see `docs/CAREGIVER_WORDING.md` §5).

### Measured on this branch (2026-12-10)

- 240 of 347 paragraphs are small text: 66 at 13 px (`text-xs`) and 174 at 15 px (`text-sm`). Only 26 elements in
  the whole client use 16 px (`text-base`).
- No paragraph has a width limit, so on a wide screen a line can run past 100 characters.
- Spacing between lines of text is mostly 4–8 px (199 small gaps against 170 larger ones).
- Only 3 places let a long explanation fold away, so every detail always shows.
- Card titles use `leading-none`, so a two-line title touches itself.

### Intended behaviour

1. **Six text styles.** Pages pick a role, not a size:

   | Style | Use | Size / line height |
   |---|---|---|
   | `type-page-title` | One per page | 24 px / 1.25 |
   | `type-section-title` | Card and section headings | 18 px / 1.4 |
   | `type-body` | Sentences people read | 16 px / 1.6 |
   | `type-support` | Hints and secondary sentences | 15 px / 1.5, muted colour |
   | `type-detail` | Timestamps, counts, tags only, never sentences | 13 px / 1.5, muted colour |
   | `type-label` | Form labels | 15 px / 1.4, medium weight |

   They use a `type-` prefix because the app merges class names with tailwind-merge, which would treat a `text-…`
   name as a colour and drop it next to `text-muted-foreground`.
2. **Line width.** Paragraphs of body or support text carry `max-w-prose` (65 characters), even in wide cards.
3. **Three spacing steps.** `Stack` lays out vertical groups: `tight` 8 px between related lines, `block` 16 px
   between blocks, `section` 32 px between sections.
4. **Less text at once.** One main message per card. Longer explanations sit behind `ShowMore` ("Show more" /
   "Show less", a real button with `aria-expanded`). Lists replace paragraphs that are really lists.
5. **Card titles** get `leading-snug` instead of `leading-none`, and normal letter spacing (as headings in §2).
6. **Not included:** a compact/comfortable density switch (owner decision, 2026-12-10).

### Governance

- **Batches.** Shared pieces first, then the busiest pages: Configuration; Visit Packet and ABC Log; Voice Analytics
  and Playtime settings; Forgot Password and the crisis banner. Each batch is its own commit on this PR.
- **Wording that stays exactly as it is:** crisis text and phone numbers, medical and legal notices
  (`MedicalNotice`, consent, terms), support-level copy from `supportLevelCopy.ts`, and anything
  `scripts/ci-banned-copy.mjs` checks. The crisis banner gets spacing and size changes only.
- **Child tablet:** unchanged. Its tile labels are already large and sized for touch.
- **Ratchet.** A unit test counts paragraphs set in small text. The count may only go down. Each batch lowers the
  limit, so a new cramped paragraph fails a test, not a review. Pages finished in a batch also have no small-text
  paragraphs at all.

### Responsibilities

| Unit | Owns |
|---|---|
| `client/src/index.css` (`@layer components`) | The six text styles |
| `client/src/components/ui/stack.tsx` | The three spacing steps |
| `client/src/components/ui/show-more.tsx` | Folding a long explanation behind a button |
| `client/src/components/ui/card.tsx` | Card title line height |
| `client/src/theme.readability.test.ts` | Style sizes and line heights, the paragraph ratchet, finished pages |

### Remaining pages (owner request, 2026-12-10, second pass)

"Do the remaining pages in batches on the same PR." The same six styles, three spacing steps, `ShowMore` and
writing rules (`docs/CAREGIVER_WORDING.md` §5) apply. Four more batches, each its own commit:

| Batch | Pages | Small-text paragraphs |
|---|---|---|
| 6. Overview | `PlanParts`, `ObservedPart`, `NextPart`, `RecommendationCard`, `ReviewCard`, `ReviewQueueCard`, `Overview` | 30 |
| 7. Account and sign-in | `Account`, `DeleteAccountSection`, `Signup`, `Login`, `ResetPassword`, `AuthShell`, `Onboarding`, `Home`, `not-found` | 33 |
| 8. Therapist and reports | `TherapistAccept`, `TherapistDashboard`, `TherapistReviewPanel`, `Logs`, `Diagnose`, `AdaptiveExplainability`, `Progress`, `RoutineEditorPage`, `MetricSource` | 26 |
| 9. Settings panels and caregiver Learn & Play | `VoiceEnrollmentWizard`, `PronunciationOverridesPanel`, `LearnerProfilePanel`, `CaregiverLearnPlay`, `LearnPlayTherapistPanel`, `WhyThisDrawer`, `MissionCard`, `ThemePreferenceToggle`, `SaidWhatTheyMeantPanel`, `PartnerMirror`, `ClinicalTelemetryPanel`, `PreValidationDisclaimer`, `MedicalNotice`, `ui/form` | 36 |

Each finished page joins the "no small-text paragraphs" list and the ratchet drops by the batch's count (182 → 57).

**Left out, and why:**

- **Child-facing screens** (47 paragraphs): `pages/child/tablet/*`, `components/child/*`, the `/play` pages and the
  quest, map, collection and level-up pieces they use, `ChildModeLockedScreen`, and `ErrorBoundary` (used only on the
  child tablet; its fallback speaks to the child). The child tablet stays unchanged
  (Governance above).
- **`TestInbox`** (6): PR #314 removes the page.
- **`SkillAssessment`** (4): PRs #318 and #317 rewrite it; it follows once they merge.

**Wording kept exactly:** `MedicalNotice` and `PreValidationDisclaimer` get class changes only. Hunks that PR #313
(Done confirm) and PR #308 (Zod 4) change in `RecommendationCard`, `PlanParts` and `ResetPassword` are left alone so
those PRs merge cleanly.
