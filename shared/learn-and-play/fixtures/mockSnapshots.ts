import { domainForSubdomain, SUBDOMAIN_IDS } from "../taxonomy";
import type { CCFSnapshot, ComplexityLevel } from "../types";

/** One mock snapshot per subdomain for local GalaxyMap / tree UI. */
export function mockSnapshotsForChild(_childId = 1): CCFSnapshot[] {
  return SUBDOMAIN_IDS.map((subdomainId, index) => {
    const level = (((index % 5) + 1) as ComplexityLevel);
    return {
      domainId: domainForSubdomain(subdomainId),
      subdomainId,
      independentLevel: level,
      supportedLevel: Math.min(5, level + 1) as ComplexityLevel,
      currentPromptLevel: "INDEPENDENT" as const,
    };
  });
}
