/**
 * Replay CAT selection over a recorded fixed-form response map.
 * Selects among remaining items using current posterior; looks up recorded response.
 */
import { estimateRaschTheta, type EstimateRaschThetaResult } from "../estimateRaschTheta";
import {
  applyResponse,
  createCatSession,
  nextItem,
  type CatSessionState,
} from "./catSession";
import type { CatBankItem } from "./selectItem";
import { isTerminalStatus } from "./stoppingRule";

export type ReplayCatResult = {
  administeredCodes: string[];
  finalEstimate: EstimateRaschThetaResult;
  status: CatSessionState["status"];
  itemsAdministered: number;
};

/**
 * @param bank — full CAT bank
 * @param recorded — map itemCode → response (1..3) from fixed-form administration
 */
export function replayCatOnFixedForm(
  bank: readonly CatBankItem[],
  recorded: ReadonlyMap<string, number> | Record<string, number>,
  selectOptions?: Parameters<typeof createCatSession>[1],
): ReplayCatResult {
  const map =
    recorded instanceof Map
      ? recorded
      : new Map(Object.entries(recorded).map(([k, v]) => [k, v]));

  let session = createCatSession(bank, {
    topK: 1, // deterministic replay
    rng: () => 0,
    ...selectOptions,
  });

  // Cap safety: never exceed bank size
  for (let guard = 0; guard < bank.length + 2; guard++) {
    if (isTerminalStatus(session.status)) break;
    const item = nextItem(session);
    if (!item) {
      session = {
        ...session,
        status:
          session.administered.length >= 8
            ? "stopped_min_met_bank_exhausted"
            : "bank_exhausted_below_min",
      };
      break;
    }
    const raw = map.get(item.itemCode);
    if (raw !== 1 && raw !== 2 && raw !== 3) {
      // Missing recorded response — treat as bank skip by marking administered without update
      // Prefer stop: cannot continue fairly
      session = {
        ...session,
        status:
          session.administered.length >= 8
            ? "stopped_min_met_bank_exhausted"
            : "bank_exhausted_below_min",
      };
      break;
    }
    session = applyResponse(session, item, raw);
  }

  const finalEstimate = estimateRaschTheta(
    session.responses.map((r, i) => ({
      ...r,
      provisional: session.administered[i]?.provisional,
    })),
  );

  return {
    administeredCodes: session.administered.map((i) => i.itemCode),
    finalEstimate,
    status: session.status,
    itemsAdministered: session.administered.length,
  };
}
