/**
 * Property-based tests (fast-check) for the child-mode route matcher. The allowlist is the main
 * security boundary between a child's tablet and caregiver routes, so its matching rules must hold
 * for any path, not just the handful of examples in childModeGate.test.ts.
 */
import * as fc from "fast-check";
import { describe, expect, it } from "vitest";
import { matchesAllowedRoute, type ChildModeAllowedRoute } from "../../server/security/childModeGate";

const segmentArb = fc.stringMatching(/^[a-z0-9-]{1,8}$/);
const methodArb = fc.constantFrom("GET", "POST", "PUT", "PATCH", "DELETE");
const literalRouteArb = fc
  .tuple(methodArb, fc.array(segmentArb, { minLength: 1, maxLength: 5 }))
  .map(([method, segs]) => ({ method, segs }));

const toPath = (segs: string[]) => `/${segs.join("/")}`;
const one = (method: string, segs: string[]): ChildModeAllowedRoute[] => [
  { method: method as ChildModeAllowedRoute["method"], path: toPath(segs) },
];

describe("matchesAllowedRoute properties", () => {
  it("a literal rule matches its own method and path", () => {
    fc.assert(fc.property(literalRouteArb, ({ method, segs }) => {
      expect(matchesAllowedRoute(method, toPath(segs), one(method, segs))).toBe(true);
    }));
  });

  it("a different method never matches a non-wildcard rule", () => {
    fc.assert(fc.property(literalRouteArb, methodArb, ({ method, segs }, other) => {
      fc.pre(other !== method);
      expect(matchesAllowedRoute(other, toPath(segs), one(method, segs))).toBe(false);
    }));
  });

  it("extra trailing segments never match a rule without a * tail", () => {
    fc.assert(fc.property(literalRouteArb, fc.array(segmentArb, { minLength: 1, maxLength: 3 }), ({ method, segs }, extra) => {
      expect(matchesAllowedRoute(method, toPath([...segs, ...extra]), one(method, segs))).toBe(false);
    }));
  });

  it("a strict prefix of an allowed path never matches", () => {
    fc.assert(fc.property(literalRouteArb, ({ method, segs }) => {
      fc.pre(segs.length > 1);
      expect(matchesAllowedRoute(method, toPath(segs.slice(0, -1)), one(method, segs))).toBe(false);
    }));
  });

  it("a :param segment matches exactly one segment, never zero or two", () => {
    fc.assert(fc.property(methodArb, segmentArb, segmentArb, segmentArb, (method, head, value, extra) => {
      const rules: ChildModeAllowedRoute[] = [{ method: method as ChildModeAllowedRoute["method"], path: `/${head}/:id` }];
      expect(matchesAllowedRoute(method, `/${head}/${value}`, rules)).toBe(true);
      expect(matchesAllowedRoute(method, `/${head}`, rules)).toBe(false);
      expect(matchesAllowedRoute(method, `/${head}/${value}/${extra}`, rules)).toBe(false);
    }));
  });

  it("changing any single literal segment breaks the match", () => {
    fc.assert(fc.property(literalRouteArb, fc.nat(), segmentArb, ({ method, segs }, i, replacement) => {
      const idx = i % segs.length;
      fc.pre(replacement !== segs[idx]);
      const changed = segs.map((s, j) => (j === idx ? replacement : s));
      expect(matchesAllowedRoute(method, toPath(changed), one(method, segs))).toBe(false);
    }));
  });
});
