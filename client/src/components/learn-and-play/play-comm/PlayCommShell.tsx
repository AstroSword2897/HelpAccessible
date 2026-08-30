import { type CSSProperties, type ReactNode } from "react";
import { type QuietModeDelta, quietModeCssVars } from "@shared/learn-and-play/play-comm";
import { FastSupportTray } from "./FastSupportTray";

export interface PlayCommShellProps {
  children: ReactNode;
  /** When set, applies Quiet Mode CSS vars (client overlay only — no adaptive emit). */
  quietModeDelta?: QuietModeDelta | null;
  /** Quiet Mode header control (caller supplies toggle UI). */
  quietModeControl?: ReactNode;
  /** Optional compose / Core 40 overlays — siblings of main play content. */
  composeSlot?: ReactNode;
  aacShadowSlot?: ReactNode;
  helpMeSayMoreSlot?: ReactNode;
  /** When true, show full-screen support grid takeover (never forced by Stop). */
  supportTakeover?: ReactNode;
  onRepairAction?: (actionId: string) => void;
  onFastSupportAction?: (responseId: string) => void;
  /** Explicit More words — must open full vocabulary, never infer it. */
  onMoreWords?: () => void;
  /** Spoken/visible acknowledgement of the last play-comm action. */
  liveMessage?: string;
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
  aacShadowSlot,
  helpMeSayMoreSlot,
  supportTakeover,
  onRepairAction,
  onFastSupportAction,
  onMoreWords,
  liveMessage,
  hideTrays = false,
}: PlayCommShellProps) {
  const quietStyle: CSSProperties | undefined = quietModeDelta
    ? (quietModeCssVars(quietModeDelta) as CSSProperties)
    : undefined;

  return (
    <div className="play-comm-shell" style={quietStyle} data-quiet={quietModeDelta ? "1" : "0"}>
      {quietModeControl ? (
        <div className="play-comm-shell__header">{quietModeControl}</div>
      ) : null}

      <div className="play-comm-shell__main">{children}</div>

      <div className="play-comm-shell__chrome-dock" data-testid="play-comm-chrome-dock">
        {composeSlot ? <div className="play-comm-shell__compose">{composeSlot}</div> : null}
        {aacShadowSlot ? <div className="play-comm-shell__aac-shadow">{aacShadowSlot}</div> : null}
        {helpMeSayMoreSlot ? (
          <div className="play-comm-shell__help-me-say-more">{helpMeSayMoreSlot}</div>
        ) : null}
        {!hideTrays ? <FastSupportTray onSelect={(item) => onFastSupportAction?.(item.id)} /> : null}
      </div>

      {liveMessage ? (
        <p className="play-comm-shell__live" aria-live="polite" data-testid="play-comm-ack">
          {liveMessage}
        </p>
      ) : null}

      {supportTakeover ? (
        <div className="play-comm-shell__support-takeover" role="dialog" aria-modal="true">
          {supportTakeover}
        </div>
      ) : null}
    </div>
  );
}
