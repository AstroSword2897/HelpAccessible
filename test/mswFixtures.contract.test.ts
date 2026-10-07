/**
 * AUX-91 F-1b: the default MSW fixtures in test/setup.ts must match the API contract.
 *
 * Client tests run against these fixtures, not the server. A fixture that drifts from the response
 * schema in shared/routes.ts lets a client test pass against a body the server can't send. Each
 * default handler gets a request that its route's own input and query schemas accept, and its
 * response must parse with the schema the route declares for the status the fixture returns,
 * without fields that schema doesn't know.
 */
import { randomInt, randomUUID } from "node:crypto";
import { describe, expect, it } from "vitest";
import { getTableColumns } from "drizzle-orm";
import { HttpHandler } from "msw";
import type { ZodTypeAny } from "zod";
import { api } from "@shared/routes";
import { childProfiles } from "@shared/schema";
import { ADAPTIVE_EVENT_SCHEMA_VERSION } from "@shared/adaptive/constants";
import { ADAPTIVE_POLICY_RULES, compileAdaptivePolicies, evaluateCompiledPolicies } from "@shared/adaptive/policies";
import { defaultInstructionalSafetyFlags } from "@shared/instructional-safety/evaluate";
import { resolveGatedAdaptiveView } from "@shared/instructional-safety/gate";
import { server } from "./setup";

type RouteDef = {
  method: string;
  path: string;
  input?: ZodTypeAny;
  query?: ZodTypeAny;
  responses: Record<number, ZodTypeAny>;
};
type Sample = {
  params?: Record<string, string | number>;
  query?: Record<string, string | number>;
  body?: unknown;
};

const routeKey = (method: string, path: string) => `${method.toUpperCase()} ${path}`;

/** Every route in `api`, keyed like the MSW handlers: "GET /api/adaptive/state". */
const ROUTES = new Map<string, RouteDef>(
  Object.values(api).flatMap((group) =>
    Object.values(group as Record<string, unknown>)
      .filter((def): def is RouteDef => typeof def === "object" && def !== null && "method" in def && "responses" in def)
      .map((def) => [routeKey(def.method, def.path), def] as const),
  ),
);

const DEFAULT_HANDLERS = server
  .listHandlers()
  .flatMap((handler) => (handler instanceof HttpHandler ? [routeKey(String(handler.info.method), String(handler.info.path))] : []));

const childId = randomInt(2, 1_000_000);
const sessionId = `session-${randomUUID()}`;
const timestamp = new Date().toISOString();

/** A valid request for each default handler whose route declares response schemas. */
const SAMPLES: Record<string, Sample> = {
  "GET /api/adaptive/state": { query: { childId } },
  "GET /api/adaptive/history": { query: { childId } },
  "POST /api/adaptive/event": {
    body: {
      eventId: `evt-${randomUUID()}`,
      childId,
      schemaVersion: ADAPTIVE_EVENT_SCHEMA_VERSION,
      origin: "ui",
      eventType: "SESSION_STARTED",
      payload: {},
    },
  },
  "GET /api/parental-controls": {},
  "GET /api/parental-controls/usage/status": { query: { childId } },
  "POST /api/parental-controls/usage": { body: { childId, deltaMinutes: 1 } },
  "GET /api/playtime/settings": { query: { childId } },
  "GET /api/child-mode/status": {},
  "POST /api/child-mode/enter": { body: { childId } },
  "POST /api/child-mode/exit": { body: {} },
  "GET /api/learn-and-play/world-state": { query: { childId } },
  "POST /api/learn-and-play/world-state/visit": { body: { childId, locationId: "dino_dig" } },
  "GET /api/play-comm/support-plans/:childId": { params: { childId } },
  "POST /api/play-comm/events/repair": {
    body: {
      eventType: "repair_action_used",
      actionId: `repair-${randomUUID()}`,
      childId: String(childId),
      sessionId,
      timestamp,
    },
  },
  "GET /api/play-comm/events/functional-support": { query: { childId } },
  "POST /api/play-comm/events/functional-support": {
    body: {
      eventType: "functional_support_requested",
      childId: String(childId),
      sessionId,
      responseId: `response-${randomUUID()}`,
      modality: "direct_touch",
      initiatedBy: "child",
      timestamp,
    },
  },
  "POST /api/play-comm/events/partner-response": {
    body: {
      eventType: "partner_response_recorded",
      functionalSupportEventId: `fs-${randomUUID()}`,
      actionId: `action-${randomUUID()}`,
      recordedBy: "caregiver",
      timestamp,
    },
  },
  "POST /api/play-comm/messages/draft": {
    body: { childId, sessionId, deviceId: `device-${randomUUID()}`, segments: [] },
  },
  "POST /api/play-comm/messages/:id/send": { params: { id: `draft-${randomUUID()}` }, body: {} },
};

/** Default handlers whose route has no usable response schema, with the reason. */
const UNTYPED: Record<string, string> = {
  "GET /api/auth/me": "authApi.me declares no response schema",
  "GET /api/child-profile": "responses[200] is z.custom<ChildProfile>; checked against the table's columns below",
  "PUT /api/child-profile": "responses[200] is z.custom<ChildProfile>; checked against the table's columns below",
  "POST /api/learn-and-play/functional-support-events": "retired route with no entry in shared/routes.ts",
};

function urlFor(path: string, sample: Sample): string {
  const filled = path.replace(/:(\w+)/g, (_, name: string) => {
    const value = sample.params?.[name];
    if (value === undefined) throw new Error(`sample for ${path} has no :${name}`);
    return encodeURIComponent(String(value));
  });
  const query = new URLSearchParams(Object.entries(sample.query ?? {}).map(([k, v]) => [k, String(v)]));
  return query.size ? `${filled}?${query}` : filled;
}

async function send(method: string, url: string, body?: unknown) {
  const res = await fetch(url, {
    method,
    headers: body === undefined ? undefined : { "content-type": "application/json" },
    body: body === undefined ? undefined : JSON.stringify(body),
  });
  return { status: res.status, json: (await res.json()) as unknown };
}

/** Keys present in `actual` but absent from `parsed`: fields the schema stripped as unknown. */
function undeclaredFields(actual: unknown, parsed: unknown, at = "$"): string[] {
  if (Array.isArray(actual) && Array.isArray(parsed)) {
    return actual.flatMap((item, i) => undeclaredFields(item, parsed[i], `${at}[${i}]`));
  }
  if (actual && parsed && typeof actual === "object" && typeof parsed === "object") {
    return Object.entries(actual).flatMap(([key, value]) =>
      key in parsed
        ? undeclaredFields(value, (parsed as Record<string, unknown>)[key], `${at}.${key}`)
        : [`${at}.${key}`],
    );
  }
  return [];
}

describe("default MSW fixtures conform to shared/routes.ts (AUX-91)", () => {
  it("covers every default handler, and every sample still has a handler and a route", () => {
    const unaccounted = DEFAULT_HANDLERS.filter((key) => !(key in SAMPLES) && !(key in UNTYPED));
    expect(unaccounted, "add a sample (or an UNTYPED reason) for these handlers").toEqual([]);
    expect(Object.keys(SAMPLES).filter((key) => !DEFAULT_HANDLERS.includes(key))).toEqual([]);
    expect(Object.keys(SAMPLES).filter((key) => !ROUTES.has(key))).toEqual([]);
  });

  it.each(Object.keys(SAMPLES))("%s returns a body its route schema accepts", async (key) => {
    const route = ROUTES.get(key)!;
    const sample = SAMPLES[key];
    // The sample itself must be a request the real route accepts.
    if (route.query) route.query.parse(sample.query ?? {});
    if (route.input) route.input.parse(sample.body);

    const { status, json } = await send(route.method, urlFor(route.path, sample), sample.body);

    const schema = route.responses[status];
    expect(schema, `${key} answered ${status}, which the route doesn't declare`).toBeDefined();
    const parsed = schema.safeParse(json);
    expect(parsed.success ? [] : parsed.error.issues).toEqual([]);
    expect(undeclaredFields(json, parsed.success ? parsed.data : json)).toEqual([]);
  });

  it("the default adaptive read model shows the contract the server derives from its own snapshot", async () => {
    const { json } = await send("GET", urlFor("/api/adaptive/state", { query: { childId } }));
    const model = api.adaptive.getState.responses[200].parse(json);
    const { state } = model.snapshot;

    // The same derivation as gatedView in server/adaptiveEngine.ts, with production flags and a
    // child who isn't opted into the pilot (the profile fixture's instructionalPilotOptIn).
    const derived = resolveGatedAdaptiveView({
      childId,
      state,
      evaluation: evaluateCompiledPolicies(compileAdaptivePolicies(ADAPTIVE_POLICY_RULES), state),
      ctx: {
        childId,
        flags: defaultInstructionalSafetyFlags(),
        choiceLimitCap: state.supports.choiceLimitCap,
        learnerOptIn: false,
      },
    });

    expect(model.uiContract).toEqual(derived.uiContract);
  });

  it.each(["GET", "PUT"] as const)("%s /api/child-profile returns every child_profiles column the server sends", async (method) => {
    const body = method === "PUT" ? { name: `Child ${randomUUID()}` } : undefined;
    if (body) api.childProfile.update.input.parse(body);

    const { status, json } = await send(method, "/api/child-profile", body);

    expect(status).toBe(200);
    const columns = Object.keys(getTableColumns(childProfiles)).sort();
    expect(Object.keys(json as object).sort()).toEqual(columns);
  });
});
