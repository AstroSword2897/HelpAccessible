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
