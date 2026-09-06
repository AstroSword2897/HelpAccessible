# Playtime contractor brief

**Do not** pitch this work as a native 3D or WebGL game. Deliver **layered SVG or PNG @1x/@2x** for the existing React tablet, matching [`shared/learn-and-play/assetRegistry.ts`](../shared/learn-and-play/assetRegistry.ts) paths.

## Path convention

```text
/assets/themes/{themeId}/layers/{far,bg,mid,character,fg}.{svg|png}
/assets/themes/{themeId}/character/{idle,look,point,success}.{svg|png}
/assets/themes/{themeId}/props/{...}
/assets/themes/{themeId}/steps/{n}.svg
```

## Change orders

1. Style frames (Train platform + Dino dig keyframes + character turnaround)
2. Train slice pack
3. Dino slice pack
4. Domain midgrounds (communication, social, play_leisure)

Each SOW includes **+1 week revision buffer**. Work-for-hire assignment to AuXel. Quiet Palette only. First-activity asset budget ≤ 1.2 MB transferred.

Until style frames are signed, engineering uses existing placeholder backgrounds under `client/public/assets/themes/`.
