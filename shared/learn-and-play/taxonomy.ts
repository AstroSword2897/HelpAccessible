export const TAXONOMY_SCHEMA_VERSION = "1.0.0" as const;

export const DOMAIN_IDS = [
  "communication",
  "social",
  "daily_living",
  "self_regulation",
  "play_leisure",
  "motor",
  "learning",
  "interests_affinities",
] as const;

export type DomainId = (typeof DOMAIN_IDS)[number];

export const DOMAINS: Record<DomainId, { label: string }> = {
  communication: { label: "Communication" },
  social: { label: "Social" },
  daily_living: { label: "Daily Living" },
  self_regulation: { label: "Self-Regulation" },
  play_leisure: { label: "Play & Leisure" },
  motor: { label: "Motor" },
  learning: { label: "Learning" },
  interests_affinities: { label: "Interests & Affinities" },
};

export const SUBDOMAIN_IDS = [
  "comm_request",
  "comm_reject",
  "comm_comment",
  "comm_conversation",
  "soc_joint_attention",
  "soc_peer",
  "soc_adult",
  "soc_perspective",
  "dl_hygiene",
  "dl_dressing",
  "dl_meals",
  "dl_toileting",
  "dl_chores",
  "sr_emotion",
  "sr_sensory",
  "sr_transition",
  "sr_coping",
  "pl_solitary",
  "pl_parallel",
  "pl_cooperative",
  "pl_leisure_choice",
  "mot_fine",
  "mot_gross",
  "mot_praxis",
  "lrn_attend",
  "lrn_follow_instr",
  "lrn_problem_solve",
  "IA-1",
  "IA-2",
  "IA-3",
  "IA-4",
] as const;

export type SubdomainId = (typeof SUBDOMAIN_IDS)[number];

export const SUBDOMAINS: Record<SubdomainId, { label: string; domainId: DomainId }> = {
  comm_request: { label: "Requesting", domainId: "communication" },
  comm_reject: { label: "Rejecting / refusing", domainId: "communication" },
  comm_comment: { label: "Commenting", domainId: "communication" },
  comm_conversation: { label: "Conversation", domainId: "communication" },
  soc_joint_attention: { label: "Joint attention", domainId: "social" },
  soc_peer: { label: "Peer interaction", domainId: "social" },
  soc_adult: { label: "Adult interaction", domainId: "social" },
  soc_perspective: { label: "Perspective taking", domainId: "social" },
  dl_hygiene: { label: "Hygiene", domainId: "daily_living" },
  dl_dressing: { label: "Dressing", domainId: "daily_living" },
  dl_meals: { label: "Meals", domainId: "daily_living" },
  dl_toileting: { label: "Toileting", domainId: "daily_living" },
  dl_chores: { label: "Chores", domainId: "daily_living" },
  sr_emotion: { label: "Emotion regulation", domainId: "self_regulation" },
  sr_sensory: { label: "Sensory regulation", domainId: "self_regulation" },
  sr_transition: { label: "Transitions", domainId: "self_regulation" },
  sr_coping: { label: "Coping strategies", domainId: "self_regulation" },
  pl_solitary: { label: "Solitary play", domainId: "play_leisure" },
  pl_parallel: { label: "Parallel play", domainId: "play_leisure" },
  pl_cooperative: { label: "Cooperative play", domainId: "play_leisure" },
  pl_leisure_choice: { label: "Leisure choice", domainId: "play_leisure" },
  mot_fine: { label: "Fine motor", domainId: "motor" },
  mot_gross: { label: "Gross motor", domainId: "motor" },
  mot_praxis: { label: "Praxis / motor planning", domainId: "motor" },
  lrn_attend: { label: "Attending", domainId: "learning" },
  lrn_follow_instr: { label: "Following instructions", domainId: "learning" },
  lrn_problem_solve: { label: "Problem solving", domainId: "learning" },
  "IA-1": { label: "Preferred topics", domainId: "interests_affinities" },
  "IA-2": { label: "Preferred materials", domainId: "interests_affinities" },
  "IA-3": { label: "Preferred activities", domainId: "interests_affinities" },
  "IA-4": { label: "Interest flexibility", domainId: "interests_affinities" },
};

export function subdomainsForDomain(domainId: DomainId): SubdomainId[] {
  return SUBDOMAIN_IDS.filter((id) => SUBDOMAINS[id].domainId === domainId);
}

export function domainForSubdomain(id: SubdomainId): DomainId {
  return SUBDOMAINS[id].domainId;
}

export function isDomainId(value: string): value is DomainId {
  return (DOMAIN_IDS as readonly string[]).includes(value);
}

export function isSubdomainId(value: string): value is SubdomainId {
  return (SUBDOMAIN_IDS as readonly string[]).includes(value);
}
