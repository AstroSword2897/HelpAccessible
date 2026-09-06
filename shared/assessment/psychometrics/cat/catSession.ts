/**
 * Pure CAT session state machine (Rasch PCM grid posterior).
 */
import type { PcmScoredItem } from "../pcm";
import { createPriorPosterior, updatePosterior, type PosteriorState } from "./posterior";
import {
  selectItem,
  type CatBankItem,
  type SelectItemOptions,
} from "./selectItem";
import {
  evaluateStoppingRule,
  isTerminalStatus,
  type StoppingStatus,
} from "./stoppingRule";
import { estimateRaschTheta, type EstimateRaschThetaResult } from "../estimateRaschTheta";

export type CatSessionState = {
  posterior: PosteriorState;
  administered: CatBankItem[];
  responses: PcmScoredItem[];
  domainCounts: Map<string, number>;
  status: StoppingStatus;
  bank: readonly CatBankItem[];
  selectOptions: SelectItemOptions;
};

export function createCatSession(
  bank: readonly CatBankItem[],
  selectOptions: SelectItemOptions = {},
): CatSessionState {
  return {
    posterior: createPriorPosterior(),
    administered: [],
    responses: [],
    domainCounts: new Map(),
    status: "continue",
    bank,
    selectOptions,
  };
}

export function nextItem(session: CatSessionState): CatBankItem | null {
  if (isTerminalStatus(session.status)) return null;
  const administeredCodes = new Set(session.administered.map((i) => i.itemCode));
  return selectItem(
    session.posterior,
    session.bank,
    administeredCodes,
    session.domainCounts,
    session.selectOptions,
  );
}

/** Record a response for the given bank item and advance posterior + stopping. */
export function applyResponse(
  session: CatSessionState,
  item: CatBankItem,
  response: 1 | 2 | 3,
): CatSessionState {
  if (isTerminalStatus(session.status)) return session;

  const scored: PcmScoredItem = {
    difficultyB: item.difficultyB,
    stepThresholds: item.stepThresholds,
    response,
  };
  const posterior = updatePosterior(session.posterior, scored);
  const administered = [...session.administered, item];
  const responses = [...session.responses, scored];
  const domainCounts = new Map(session.domainCounts);
  domainCounts.set(item.domain, (domainCounts.get(item.domain) ?? 0) + 1);

  const administeredCodes = new Set(administered.map((i) => i.itemCode));
  const remainingItems = session.bank.filter((b) => !administeredCodes.has(b.itemCode)).length;

  const status = evaluateStoppingRule({
    itemsAdministered: administered.length,
    standardError: posterior.standardError,
    remainingItems,
  });

  return {
    ...session,
    posterior,
    administered,
    responses,
    domainCounts,
    status,
  };
}

export function sessionEstimate(session: CatSessionState): EstimateRaschThetaResult {
  return estimateRaschTheta(
    session.responses.map((r, i) => ({
      ...r,
      provisional: session.administered[i]?.provisional,
    })),
  );
}
