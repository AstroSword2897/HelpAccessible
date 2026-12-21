/**
 * Contract direction: a request contract describes what a client may send, a response contract what the
 * server emits. A field with a .default() is optional in the first and always present in the second.
 */
import { describe, expect, it } from "vitest";
import { buildContractArtifacts, contractDirection } from "../scripts/generate-contracts";

type ObjectSchema = { required?: string[]; properties?: Record<string, unknown>; additionalProperties?: unknown };

function definition(relPath: string): ObjectSchema {
  const artifact = buildContractArtifacts().find((a) => a.relPath === relPath);
  if (!artifact) throw new Error(`no contract ${relPath}`);
  const contents = artifact.contents as { $ref: string; definitions: Record<string, ObjectSchema> };
  const name = contents.$ref.replace("#/definitions/", "");
  return contents.definitions[name];
}

describe("contract direction", () => {
  it("treats Input, Query and Request contracts as input and the rest as output", () => {
    expect(contractDirection("PlayCommDraftInput")).toBe("input");
    expect(contractDirection("PlayCommAacShadowQuery")).toBe("input");
    expect(contractDirection("PredictTilesRequest")).toBe("input");
    expect(contractDirection("PlayCommDraftResponse")).toBe("output");
    expect(contractDirection("AuxelEvent")).toBe("output");
  });

  it("leaves a defaulted field optional in a request contract", () => {
    const draft = definition("contracts/http/play-comm/draftInput.schema.json");
    expect(draft.properties).toHaveProperty("outputMode");
    expect(draft.required).not.toContain("outputMode");
    // .strict() still rejects unknown keys in the input view.
    expect(draft.additionalProperties).toBe(false);
  });

  it("marks the same kind of defaulted field required in a response contract", () => {
    const list = definition("contracts/http/play-comm/supportPlanListResponse.schema.json");
    const plan = (list.properties?.plans as { items: ObjectSchema }).items;
    expect(plan.required).toEqual(expect.arrayContaining(["reviewedBy", "preventionSupports"]));
  });

  it("does not claim a stripping request object rejects unknown keys", () => {
    const query = definition("contracts/http/play-comm/aacShadowQuery.schema.json");
    expect(query.additionalProperties).toBeUndefined();
  });
});
