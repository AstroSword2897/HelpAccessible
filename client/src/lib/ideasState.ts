/**
 * V1-13 (docs/backlog/V1-13-dashboard-ideas-states-and-sos.md): which state the ideas section is in, and the
 * plain-language lines for ideas that are resting. Pure; no ids or server detail text ever reach the caregiver.
 */
import { format } from "date-fns";
import { INTERVENTION_CATALOG, type InterventionId } from "@shared/behavior/interventionCatalog";
import type { SuppressionEntry } from "@shared/behavior/interventionRules";

export type IdeasViewState =
  | { kind: "loading" }
  | { kind: "failed" }
  | { kind: "available" }
  | { kind: "empty"; message: string; resting: readonly string[] };

export function ideasViewState(input: {
  query: { hasData: boolean; isError: boolean };
  listedCount: number;
  emptyMessage: string;
  resting: readonly string[];
}): IdeasViewState {
  // Data already on screen stays when a later refetch fails.
  if (!input.query.hasData) return input.query.isError ? { kind: "failed" } : { kind: "loading" };
  if (input.listedCount > 0) return { kind: "available" };
  return { kind: "empty", message: input.emptyMessage, resting: input.resting };
}

function titleFor(id: string): string | null {
  return Object.prototype.hasOwnProperty.call(INTERVENTION_CATALOG, id) ? INTERVENTION_CATALOG[id as InterventionId].title : null;
}

function comesBackClause(until: string | undefined): string {
  const at = until ? Date.parse(until) : Number.NaN;
  return Number.isNaN(at) ? "It is resting for now." : `It can be suggested again from ${format(new Date(at), "EEE, MMM d, h:mm a")}.`;
}

function countedLine(count: number, afterNamed: boolean): string | null {
  if (count === 0) return null;
  if (afterNamed) return count === 1 ? "One more idea is resting for now." : `${count} more ideas are resting for now.`;
  return count === 1
    ? "One idea is resting for now: it was tried recently, or it isn't a good fit at the moment."
    : `${count} ideas are resting for now: they were tried recently, or aren't a good fit at the moment.`;
}

/**
 * The gate decides only on ideas being offered, never on resting ones, so a resting idea is named only when its every
 * entry is a cooldown and the caregiver has a recorded Done for it (it was already in front of them). Others are counted.
 */
export function restingLines(
  suppressed: readonly SuppressionEntry[],
  lastCompletedById: Readonly<Record<string, string | undefined>>,
): string[] {
  const byId = new Map<string, SuppressionEntry[]>();
  for (const entry of suppressed) byId.set(entry.interventionId, [...(byId.get(entry.interventionId) ?? []), entry]);

  const named: string[] = [];
  let counted = 0;
  for (const [id, entries] of byId) {
    const title = titleFor(id);
    const onlyCooldown = entries.every((e) => e.reason === "cooldown");
    if (title && onlyCooldown && lastCompletedById[id]) {
      named.push(`${title}: you marked this done. ${comesBackClause(entries[0]?.until)}`);
    } else {
      counted += 1;
    }
  }
  const rest = countedLine(counted, named.length > 0);
  return rest ? [...named, rest] : named;
}
