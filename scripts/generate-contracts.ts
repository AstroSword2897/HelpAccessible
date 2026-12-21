#!/usr/bin/env npx tsx
/**
 * Generate JSON Schema snapshots from Zod wire schemas.
 * Source of truth remains Zod; JSON Schema is a CI floor (see docs/SERVICE_CONTRACTS.md).
 *
 * Usage: npx tsx scripts/generate-contracts.ts
 */
import fs from "node:fs";
import path from "node:path";
import { fileURLToPath } from "node:url";
import { z, type ZodType } from "zod";
import { AUXEL_EVENT_TYPES, auxelEventSchema } from "../shared/events/schemas";
import { behaviorRecommendationsSchema } from "../shared/behavior/recommendations";
import { outcomeResponseSchema } from "../shared/behavior/phase3Schemas";
import { crisisEventListResponseSchema } from "../shared/behavior/phase4Schemas";
import { authErrorSchema, sessionClaimsSchema } from "../shared/auth-service/schemas";
import {
  aacBoardsResponseSchema,
  aacErrorSchema,
  aacTabletEventIngestResponseSchema,
} from "../shared/aac-service/schemas";
import {
  predictSymbolsResponseSchema,
  predictTilesRequestSchema,
  predictTilesResponseSchema,
} from "../shared/inference-service/schemas";
import {
  playCommAacExpansionsQuerySchema,
  playCommAacShadowQuerySchema,
  playCommAacShadowResponseSchema,
  playCommDraftInputSchema,
  playCommDraftResponseSchema,
  playCommEventAcceptedSchema,
  playCommHelpMeSayMoreResponseSchema,
  playCommListFunctionalSupportEventsQuerySchema,
  playCommListFunctionalSupportEventsResponseSchema,
  playCommSendInputSchema,
  playCommSupportPlanListResponseSchema,
  playCommSupportPlanWriteInputSchema,
  playCommSupportPlanWriteResponseSchema,
} from "../shared/learn-and-play/play-comm/apiContracts";

const __dirname = path.dirname(fileURLToPath(import.meta.url));
const root = path.join(__dirname, "..");

export type ContractArtifact = {
  relPath: string;
  contents: unknown;
};

const JSON_SCHEMA_DRAFT_07 = "http://json-schema.org/draft-07/schema#";

/**
 * Requests and queries are what a client may send, so a field with a .default() is optional there ("input").
 * Responses and events are what the producer emits after parsing, where that field is always present ("output").
 */
export function contractDirection(name: string): "input" | "output" {
  return /(?:Input|Query|Request)$/.test(name) ? "input" : "output";
}

/**
 * zod 4's built-in converter (zod-to-json-schema does not read zod 4 schemas). Nested shapes are inlined at
 * every use site (reused: "inline"); the envelope keeps the zod-to-json-schema layout ($ref into definitions)
 * so the snapshots only change where the schema itself differs.
 */
function httpSchema(relPath: string, name: string, schema: ZodType): ContractArtifact {
  const io = contractDirection(name);
  const { $schema: _ignored, ...body } = z.toJSONSchema(schema, { target: "draft-07", reused: "inline", io });
  return {
    relPath,
    contents: {
      $schema: JSON_SCHEMA_DRAFT_07,
      $ref: `#/definitions/${name}`,
      definitions: { [name]: body },
    },
  };
}

/** Build contract objects in memory (no disk writes). */
export function buildContractArtifacts(): ContractArtifact[] {
  const slice = process.env.CONTRACTS_SLICE ?? "all";
  const includeAac = slice === "all" || slice === "aac";
  const includeInference = slice === "all" || slice === "inference";

  const artifacts: ContractArtifact[] = [
    httpSchema("contracts/events/auxelEvent.schema.json", "AuxelEvent", auxelEventSchema),
    {
      relPath: "contracts/events/auxelEventTypes.json",
      contents: {
        $comment:
          "Mirror of AUXEL_EVENT_TYPES — regenerate via npm run contracts:generate",
        types: [...AUXEL_EVENT_TYPES],
      },
    },
    httpSchema(
      "contracts/http/behaviorRecommendations.schema.json",
      "BehaviorRecommendations",
      behaviorRecommendationsSchema,
    ),
    httpSchema("contracts/http/outcomeResponse.schema.json", "OutcomeResponse", outcomeResponseSchema),
    httpSchema("contracts/http/auth/sessionClaims.schema.json", "SessionClaims", sessionClaimsSchema),
    httpSchema("contracts/http/auth/error.schema.json", "AuthError", authErrorSchema),
  ];

  if (includeAac) {
    artifacts.push(
      httpSchema("contracts/http/aac/boardsResponse.schema.json", "AacBoardsResponse", aacBoardsResponseSchema),
      httpSchema("contracts/http/aac/error.schema.json", "AacError", aacErrorSchema),
      httpSchema(
        "contracts/http/aac/tabletEventIngestResponse.schema.json",
        "AacTabletEventIngestResponse",
        aacTabletEventIngestResponseSchema,
      ),
    );
  }

  if (includeInference) {
    artifacts.push(
      httpSchema(
        "contracts/http/inference/predictTilesRequest.schema.json",
        "PredictTilesRequest",
        predictTilesRequestSchema,
      ),
      httpSchema(
        "contracts/http/inference/predictTilesResponse.schema.json",
        "PredictTilesResponse",
        predictTilesResponseSchema,
      ),
      httpSchema(
        "contracts/http/inference/predictSymbolsResponse.schema.json",
        "PredictSymbolsResponse",
        predictSymbolsResponseSchema,
      ),
    );
  }

  artifacts.push(
    httpSchema(
      "contracts/http/crisisEventListResponse.schema.json",
      "CrisisEventListResponse",
      crisisEventListResponseSchema,
    ),
    httpSchema(
      "contracts/http/play-comm/draftInput.schema.json",
      "PlayCommDraftInput",
      playCommDraftInputSchema,
    ),
    httpSchema(
      "contracts/http/play-comm/draftResponse.schema.json",
      "PlayCommDraftResponse",
      playCommDraftResponseSchema,
    ),
    httpSchema("contracts/http/play-comm/sendInput.schema.json", "PlayCommSendInput", playCommSendInputSchema),
    httpSchema(
      "contracts/http/play-comm/aacShadowQuery.schema.json",
      "PlayCommAacShadowQuery",
      playCommAacShadowQuerySchema,
    ),
    httpSchema(
      "contracts/http/play-comm/aacShadowResponse.schema.json",
      "PlayCommAacShadowResponse",
      playCommAacShadowResponseSchema,
    ),
    httpSchema(
      "contracts/http/play-comm/aacExpansionsQuery.schema.json",
      "PlayCommAacExpansionsQuery",
      playCommAacExpansionsQuerySchema,
    ),
    httpSchema(
      "contracts/http/play-comm/helpMeSayMoreResponse.schema.json",
      "PlayCommHelpMeSayMoreResponse",
      playCommHelpMeSayMoreResponseSchema,
    ),
    httpSchema(
      "contracts/http/play-comm/eventAccepted.schema.json",
      "PlayCommEventAccepted",
      playCommEventAcceptedSchema,
    ),
    httpSchema(
      "contracts/http/play-comm/listFunctionalSupportEventsQuery.schema.json",
      "PlayCommListFunctionalSupportEventsQuery",
      playCommListFunctionalSupportEventsQuerySchema,
    ),
    httpSchema(
      "contracts/http/play-comm/listFunctionalSupportEventsResponse.schema.json",
      "PlayCommListFunctionalSupportEventsResponse",
      playCommListFunctionalSupportEventsResponseSchema,
    ),
    httpSchema(
      "contracts/http/play-comm/supportPlanWriteInput.schema.json",
      "PlayCommSupportPlanWriteInput",
      playCommSupportPlanWriteInputSchema,
    ),
    httpSchema(
      "contracts/http/play-comm/supportPlanListResponse.schema.json",
      "PlayCommSupportPlanListResponse",
      playCommSupportPlanListResponseSchema,
    ),
    httpSchema(
      "contracts/http/play-comm/supportPlanWriteResponse.schema.json",
      "PlayCommSupportPlanWriteResponse",
      playCommSupportPlanWriteResponseSchema,
    ),
  );

  return artifacts;
}

/** Stable stringify for on-disk and drift comparison. */
export function serializeContract(value: unknown): string {
  return `${JSON.stringify(value, null, 2)}\n`;
}

/** Write all contract artifacts under contracts/. */
export function generateContractArtifacts(): ContractArtifact[] {
  const files = buildContractArtifacts();
  for (const file of files) {
    const abs = path.join(root, file.relPath);
    fs.mkdirSync(path.dirname(abs), { recursive: true });
    fs.writeFileSync(abs, serializeContract(file.contents));
  }
  return files;
}

const isMain =
  process.argv[1] != null &&
  path.resolve(process.argv[1]) === fileURLToPath(import.meta.url);

if (isMain) {
  const files = generateContractArtifacts();
  console.log(`Wrote ${files.length} contract files:`);
  for (const f of files) console.log(`  ${f.relPath}`);
}
