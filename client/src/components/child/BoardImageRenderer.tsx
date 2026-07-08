import type { AacBoard, AacHotspot } from "@shared/communicationBoards";

type BoardImageRendererProps = {
  board: AacBoard;
  pageIndex: number;
  disabled?: boolean;
  onHotspotTap: (hotspot: AacHotspot) => void;
};

export function BoardImageRenderer({ board, pageIndex, disabled, onHotspotTap }: BoardImageRendererProps) {
  const page = board.pages[pageIndex];
  if (!page) return null;

  const hotspots = board.hotspots.filter((h) => h.page === pageIndex);

  return (
    <div className="relative w-full h-full min-h-0 flex items-center justify-center">
      <div className="relative w-full max-w-5xl aspect-[4/3] mx-auto">
        <img
          src={page.path}
          alt={page.label ?? board.title}
          className="w-full h-full object-contain rounded-xl border border-slate-200 bg-white shadow-sm select-none"
          draggable={false}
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
            style={{
              left: `${hotspot.x * 100}%`,
              top: `${hotspot.y * 100}%`,
              width: `${hotspot.w * 100}%`,
              height: `${hotspot.h * 100}%`,
            }}
          />
        ))}
      </div>
    </div>
  );
}
