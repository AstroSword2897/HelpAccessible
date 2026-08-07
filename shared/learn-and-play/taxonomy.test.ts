import { describe, expect, it } from "vitest";
import { DOMAIN_IDS, SUBDOMAIN_IDS, SUBDOMAINS, domainForSubdomain, subdomainsForDomain } from "./taxonomy";

describe("taxonomy", () => {
  it("has 8 domains and 31 subdomains", () => {
    expect(DOMAIN_IDS).toHaveLength(8);
    expect(SUBDOMAIN_IDS).toHaveLength(31);
    expect(Object.keys(SUBDOMAINS)).toHaveLength(31);
  });

  it("maps every subdomain to a domain and lists reverse", () => {
    for (const id of SUBDOMAIN_IDS) {
      const domainId = domainForSubdomain(id);
      expect(DOMAIN_IDS).toContain(domainId);
      expect(subdomainsForDomain(domainId)).toContain(id);
    }
    const total = DOMAIN_IDS.reduce((n, d) => n + subdomainsForDomain(d).length, 0);
    expect(total).toBe(31);
  });
});
