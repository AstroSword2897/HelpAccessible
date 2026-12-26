# V1-7: automatic respelling never changes what is spoken

## Problem (found 2026-12-21)
Some Talk tiles are spoken wrongly, while words spelled on the alphabet sound right. Both use the same voice and
the same code: `speakPhrase` → `speakCommunicationPhrase` (`client/src/lib/voiceTts.ts`). The difference is the
words themselves.

Before speech, the server prepares the text (`prepareSpeakableForChild` → `prepareSpeakableTextAsync`). That step
rewrites every word of 7 or more letters with `g2pWord` (`server/pronunciation/g2p.ts`):
- espeak-ng IPA, when it is installed;
- otherwise, a rough spelling heuristic.

The heuristic splits consonant clusters and rewrites word endings. It was written for the older XTTS engine. The
current voices read whatever text they are given, so the rewritten text is spoken as is.

Rewritten tile phrases (all 189 tiles checked against the real server prep):

| Tile phrase | Sent to the voice as |
|---|---|
| I feel anxious / I am anxious | "an ksi us" |
| I feel excited | "e kscited" |
| My stomach | "stoma k" |
| I need suction | "suc shun" |
| Medication | "medica shun" |
| Advance directive | "dire ct iv" |

**The device voice is affected too.** When the cloned voice is offline, `fallbackToBrowserSpeech` calls
`speakBrowserText` without `prepared`, so the device voice also receives the server's rewritten text.

**Why spelled words escape.** Words typed on the alphabet are usually under 7 letters, so they skip the respelling.
A long typed word, such as "anxious", is rewritten the same way.

## Rule
1. **Only deliberate rules change the spoken text:**
   - saved pronunciation fixes (caregiver fixes and the seed list), where the child's fix wins over the global one;
   - the acronym rule (2–6 capital letters, or a word in `KNOWN_ACRONYMS`), spoken letter by letter.
2. **Automatic respelling (`g2p`) never changes the spoken text.** A word that respelling would change is still
   listed in `g2pTokens`, so the caregiver's "Fix pronunciation" prompt keeps working, but the word itself is sent
   unchanged.
3. **The display text is never changed** (as before).

## Out of scope
- Saved fixes in a family's data are theirs. (In the owner's local copy, a caregiver fix "understand" → "test" was
  removed with the owner's approval; it is not part of this change.)
- Which voice is used, and the fallback order, are unchanged.

## Tests (written before the code)
- **The six words above come back unchanged** from `prepareSpeakableTextAsync`, using the real `g2pWord`.
- **They are still listed** in `g2pTokens` (review prompt kept).
- **A saved fix still applies**, and the child's fix still wins over a seed fix.
- **"TV" and "ICU" are still spoken letter by letter.**
- **Every tile on every board** (`AAC_BOARD_CATALOG`) comes back unchanged, except for known acronyms.
- **The client fallback:** the device voice speaks the text exactly as the server prepared it, so a fixed server
  answer reaches the device voice.

## Classes and responsibilities
- `shared/pronunciation/prepareSpeakableText.ts`, `sayToken`: applies saved fixes and acronyms; asks `g2p` only to
  decide whether to flag a word for review.
- `server/pronunciation/g2p.ts`, `g2pWord`: unchanged. It now serves only as the "this word may need a fix" signal.
- `server/pronunciation/prepareForChild.ts`: unchanged. It loads the fixes and calls the shared function.
