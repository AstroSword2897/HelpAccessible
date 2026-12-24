const HEADER_ORIGINAL =
  "h-20 bg-white/85 backdrop-blur-md border-b border-sky-100/80 shadow-sm flex items-center justify-between px-6 z-20";

// UI refresh (docs/UI_REFRESH.md "Scaling to the window size"): on narrow windows the header wraps onto a second row
// instead of pushing the avatar and Break/Stop off screen. shrink-0: min-h-20 replaces the flex default min-height,
// so without it the wrapped header is squeezed back to 80px and its second row covers the page.
const HEADER_REFRESH =
  "shrink-0 min-h-20 bg-white/85 backdrop-blur-md border-b border-sky-100/80 shadow-sm flex flex-wrap items-center justify-between gap-x-3 gap-y-2 px-3 py-2 sm:px-6 z-20";

export function tabletHeaderClassName(uiRefresh: boolean): string {
  return uiRefresh ? HEADER_REFRESH : HEADER_ORIGINAL;
}
