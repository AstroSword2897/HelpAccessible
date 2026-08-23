import { type CSSProperties, type ReactNode } from "react";
import {
  DEFAULT_FAST_SUPPORT_TRAY,
  REPAIR_ACTIONS,
  type QuietModeDelta,
  quietModeCssVars,
} from "@shared/learn-and-play/play-comm";

export interface PlayCommShellProps {
  children: ReactNode;
  /** When set, applies Quiet Mode CSS vars (client overlay only — no adaptive emit). */
  quietModeDelta?: QuietModeDelta | null;
  /** Quiet Mode header control (caller supplies toggle UI). */
  quietModeControl?: ReactNode;
  /** Optional compose / Core 40 overlays — siblings of main play content. */
  composeSlot?: ReactNode;
  core40Slot?: ReactNode;
  helpMeSayMoreSlot?: ReactNode;
  /** When true, show full-screen support grid takeover (never forced by Stop). */
  supportTakeover?: ReactNode;
  onRepairAction?: (actionId: string) => void;
  onFastSupportAction?: (responseId: string) => void;
  /** Hide tray chrome (e.g. tests). Defaults false. */
  hideTrays?: boolean;
}

/**
 * Play communication chrome around Learn & Play content.
 * Children (galaxy / activity / routine) stay the primary surface; trays are siblings.
 */
export function PlayCommShell({
  children,
  quietModeDelta = null,
  quietModeControl,
  composeSlot,
  core40Slot,
  helpMeSayMoreSlot,
  supportTakeover,
  onRepairAction,
  onFastSupportAction,
  hideTrays = false,
}: PlayCommShellProps) {
  const quietStyle: CSSProperties | undefined = quietModeDelta
    ? (quietModeCssVars(quietModeDelta) as CSSProperties)
    : undefined;

  return (
    <div className="play-comm-shell" style={quietStyle} data-quiet={quietModeDelta ? "1" : "0"}>
      <div className="play-comm-shell__header">
        {quietModeControl ?? (
          <span className="play-comm-shell__quiet-label" aria-live="polite">
            {quietModeDelta ? "Quiet Mode on" : "Quiet Mode"}
          </span>
        )}
        {quietModeDelta?.moreWordsPathVisible ? (
          <span className="play-comm-shell__more-words" data-testid="more-words-path">
            More words
          </span>
        ) : null}
      </div>

      <div className="play-comm-shell__body">
        <div className="play-comm-shell__main">{children}</div>
        {composeSlot ? <div className="play-comm-shell__compose">{composeSlot}</div> : null}
        {core40Slot ? <aside className="play-comm-shell__core40">{core40Slot}</aside> : null}
      </div>

      {helpMeSayMoreSlot ? (
        <div className="play-comm-shell__help-me-say-more" data-testid="help_me_say_more">
          {helpMeSayMoreSlot}
        </div>
      ) : null}

      {!hideTrays ? (
        <>
          <nav
            className="play-comm-shell__repair"
            aria-label="Repair"
            data-testid="repair-ribbon"
          >
            {REPAIR_ACTIONS.map((action) => (
              <button
                key={action.id}
                type="button"
                className="play-comm-shell__repair-btn"
                onClick={() => onRepairAction?.(action.id)}
              >
                {action.copy}
              </button>
            ))}
          </nav>

          <footer
            className="play-comm-shell__fast-support"
            aria-label="Fast support"
            data-testid="fast-support-tray"
          >
            {DEFAULT_FAST_SUPPORT_TRAY.map((item) => (
              <button
                key={item.id}
                type="button"
                className="play-comm-shell__support-btn"
                onClick={() => onFastSupportAction?.(item.id)}
              >
                {item.label}
              </button>
            ))}
          </footer>
        </>
      ) : null}

      {supportTakeover ? (
        <div className="play-comm-shell__support-takeover" role="dialog" aria-modal="true">
          {supportTakeover}
        </div>
      ) : null}
    </div>
  );
}
