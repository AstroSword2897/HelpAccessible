import { describe, expect, it } from "vitest";
import { collectAuthSchemaDriftErrors } from "../scripts/check-auth-schema-drift";

describe("auth schema drift", () => {
  it("public and auth identity tables share column names/types/nullability", () => {
    expect(collectAuthSchemaDriftErrors()).toEqual([]);
  });
});
