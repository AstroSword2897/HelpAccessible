import { readdirSync, readFileSync } from "node:fs";
import { dirname, join } from "node:path";
import { fileURLToPath } from "node:url";
import { parse as parseYaml } from "yaml";
import {
  assertScenarioActionsAllowed,
  syntheticScenarioSchema,
  type SyntheticScenario,
  type SyntheticSchedule,
} from "../../../shared/synthetics/scenario";

const catalogDir = join(dirname(fileURLToPath(import.meta.url)), "../catalog");

export function loadCatalog(schedule?: SyntheticSchedule): SyntheticScenario[] {
  const files = readdirSync(catalogDir).filter((name) => name.endsWith(".yaml") || name.endsWith(".yml"));
  const scenarios = files.map((name) => {
    const raw = readFileSync(join(catalogDir, name), "utf8");
    const parsed = syntheticScenarioSchema.parse(parseYaml(raw));
    assertScenarioActionsAllowed(parsed);
    return parsed;
  });
  scenarios.sort((a, b) => a.id.localeCompare(b.id));
  if (!schedule) return scenarios;
  return scenarios.filter((scenario) => scenario.schedule === schedule);
}
