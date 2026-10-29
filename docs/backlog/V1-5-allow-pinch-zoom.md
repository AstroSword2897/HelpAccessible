# V1-5: people can pinch-zoom the app

**Status:** fixed and tested. Not yet checked on real devices.

## The problem
`client/index.html` set `maximum-scale=1` in the viewport. On mobile browsers that honour it, nobody could zoom in.
Caregivers or children with low vision could not enlarge the Talk board, the PIN pad or the dashboard. That fails WCAG
2.2 SC 1.4.4 (Resize Text). Nothing else in the client sets the viewport.

## What changed
The viewport is now `width=device-width, initial-scale=1`. It has no `maximum-scale`, no `minimum-scale` and no
`user-scalable=no`. The layout at normal size is unchanged.

## How we know it works
- `client/indexHtml.viewport.test.ts` checks that the viewport exists, has `width=device-width`, and sets no zoom
  limit.
- It failed against the old `maximum-scale=1` and passes now (2 of 2).
- Putting `maximum-scale=1` back makes it fail again.

## Still open
- Zoom on real phones and tablets has not been tried.
- **Side effect:** iOS Safari zooms in when someone taps a text field whose font is smaller than 16 px. That's an
  annoyance, not a blocker. If device testing shows it matters, the fix is 16 px inputs on small screens.
