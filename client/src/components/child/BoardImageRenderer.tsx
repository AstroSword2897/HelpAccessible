import { useCallback, useLayoutEffect, useRef, useState } from "react";
import type { AacBoard, AacHotspot } from "@shared/communicationBoards";
import { BoardTileGrid } from "./BoardTileGrid";

type BoardImageRendererProps = {
  board: AacBoard;
  pageIndex: number;
  disabled?: boolean;
  onHotspotTap: (hotspot: AacHotspot) => void;
};

type ContentBox = {
  left: number;
  top: number;
  width: number;
  height: number;
};

function hotspotStyle(hotspot: AacHotspot, box: ContentBox | null): React.CSSProperties {
  if (!box) {
    return {
      left: `${hotspot.x * 100}%`,
      top: `${hotspot.y * 100}%`,
      width: `${hotspot.w * 100}%`,
      height: `${hotspot.h * 100}%`,
    };
  }
  return {
    left: box.left + hotspot.x * box.width,
    top: box.top + hotspot.y * box.height,
    width: hotspot.w * box.width,
    height: hotspot.h * box.height,
  };
}

/**
 * Maps normalized hotspot rectangles onto the *painted* image area
 * (object-contain), not the letterboxed wrapper — so taps land on the
 * phrase cells drawn on the PDF/PNG.
 */
export function BoardImageRenderer({ board, pageIndex, disabled, onHotspotTap }: BoardImageRendererProps) {
  const page = board.pages[pageIndex];
  const wrapperRef = useRef<HTMLDivElement>(null);
  const imgRef = useRef<HTMLImageElement>(null);
  const [box, setBox] = useState<ContentBox | null>(null);

  const measure = useCallback(() => {
    const wrapper = wrapperRef.current;
    const img = imgRef.current;
    if (!wrapper || !img || !img.naturalWidth || !img.naturalHeight) {
      setBox(null);
      return;
    }

    const cw = wrapper.clientWidth;
    const ch = wrapper.clientHeight;
    if (cw <= 0 || ch <= 0) {
      setBox(null);
      return;
    }

    const imgAspect = img.naturalWidth / img.naturalHeight;
    const boxAspect = cw / ch;
    let width: number;
    let height: number;
    let left: number;
    let top: number;

    if (imgAspect > boxAspect) {
      width = cw;
      height = cw / imgAspect;
      left = 0;
      top = (ch - height) / 2;
    } else {
      height = ch;
      width = ch * imgAspect;
      left = (cw - width) / 2;
      top = 0;
    }

    setBox({ left, top, width, height });
  }, []);

  useLayoutEffect(() => {
    measure();
    const wrapper = wrapperRef.current;
    if (!wrapper || typeof ResizeObserver === "undefined") return;
    const ro = new ResizeObserver(() => measure());
    ro.observe(wrapper);
    return () => ro.disconnect();
  }, [measure, page?.path, pageIndex]);

  if (!page) return null;

  // No image path → fall back to native tiles (same phrase data).
  if (!page.path) {
    return (
      <BoardTileGrid
        board={board}
        pageIndex={pageIndex}
        disabled={disabled}
        onTileTap={onHotspotTap}
      />
    );
  }

  const hotspots = board.hotspots.filter((h) => h.page === pageIndex);

  return (
    <div className="relative w-full h-full min-h-0 flex items-center justify-center">
      <div
        ref={wrapperRef}
        className="relative w-full max-w-5xl aspect-[1584/1224] mx-auto rounded-xl border border-slate-200 bg-white shadow-sm overflow-hidden"
      >
        <img
          ref={imgRef}
          src={page.path}
          alt={page.label ?? board.title}
          className="absolute inset-0 w-full h-full object-contain select-none pointer-events-none"
          draggable={false}
          onLoad={measure}
        />
        {hotspots.map((hotspot) => (
          <button
            key={`${hotspot.page}-${hotspot.tileId}`}
            type="button"
            disabled={disabled}
            aria-label={hotspot.label}
            title={hotspot.label}
            onClick={() => onHotspotTap(hotspot)}
            className={`absolute rounded-md transition-colors focus:outline-none focus-visible:ring-2 focus-visible:ring-primary focus-visible:ring-offset-2 ${
              hotspot.kind === "safety"
                ? "bg-red-500/10 hover:bg-red-500/25 active:bg-red-500/35"
                : "bg-sky-500/0 hover:bg-sky-500/15 active:bg-sky-500/25"
            } ${disabled ? "opacity-60 cursor-not-allowed" : "cursor-pointer"}`}
            style={hotspotStyle(hotspot, box)}
          />
        ))}
      </div>
    </div>
  );
}
