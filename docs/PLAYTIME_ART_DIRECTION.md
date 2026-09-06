# Playtime art direction

See also [`PLAYTIME_VISUAL_CEILING.md`](./PLAYTIME_VISUAL_CEILING.md) (must be signed before contractor production).

## Style

- Modern children’s picture-book illustration
- Consistent 3/4 orthographic camera language
- Quiet Palette colors only (tokens in `client/src/components/learn-and-play/learn-and-play.css`)
- Soft directional light **baked into assets**; contact + soft cast shadows in art

## Motion

- Selection: slight lift; press: compression; success: short reveal; failure: subtle shake
- Particles: burst-only, max 24, zero under `prefers-reduced-motion` or Quiet Mode
- No flashing; easings ≥ 400 ms for ambient

## Accessibility

- Interactive targets ≥ 64px; never color-only meaning
- Screen usable if decorative layers are `display: none`
- Reduced-motion: static stills, no parallax

## Design-lead slice sign-off

Train Station vertical slice: _not recorded_  
Dino Dig vertical slice: _not recorded_

Engineering preview packs (Quiet Palette SVG placeholders, not contractor finals) landed 2026-09-04 under `client/public/assets/themes/{train_station,dino_dig}/`. Design sign-off still required for P2/P3 Exit.

### What the design lead is actually approving in Week 1

Not final art. Review these paths on a real tablet and date the lines above (or the interim line in the visual-ceiling doc):

| Theme | Review |
|-------|--------|
| `train_station` | `layers/{far,bg,mid,character,fg}.svg`, `character/{idle,look,point,success}.svg`, `scenes/{communication,social,play_leisure}/mid.svg` |
| `dino_dig` | same paths under `dino_dig/` |

Checks: Quiet Palette only, no flashing, character reads at tablet distance, art never sits on top of a tappable control, and the scene still reads with decorative layers hidden.

**Consequence if unsigned:** illustrated percent stays 0; the caregiver theme path ships regardless.
