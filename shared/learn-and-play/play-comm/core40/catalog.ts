export interface Core40Symbol {
  id: string;
  label: string;
  /** Lower number = higher static core-vocabulary priority (1 = highest). */
  corePriority: number;
  tags: string[];
}

/**
 * Core 40 — highest-utility AAC symbols for the play-comm composer.
 * Expandable later; ids are stable contract keys.
 */
export const CORE40_CATALOG: readonly Core40Symbol[] = [
  { id: "i", label: "I", corePriority: 1, tags: ["pronoun"] },
  { id: "want", label: "Want", corePriority: 2, tags: ["verb"] },
  { id: "help", label: "Help", corePriority: 3, tags: ["support"] },
  { id: "more", label: "More", corePriority: 4, tags: ["quantity"] },
  { id: "stop", label: "Stop", corePriority: 5, tags: ["support"] },
  { id: "go", label: "Go", corePriority: 6, tags: ["verb"] },
  { id: "stop_wait", label: "Wait", corePriority: 7, tags: ["support"] },
  { id: "yes", label: "Yes", corePriority: 8, tags: ["response"] },
  { id: "no", label: "No", corePriority: 9, tags: ["response"] },
  { id: "not_that", label: "Not that", corePriority: 10, tags: ["repair"] },
  { id: "like", label: "Like", corePriority: 11, tags: ["verb"] },
  { id: "dont_like", label: "Don't like", corePriority: 12, tags: ["verb"] },
  { id: "break", label: "Break", corePriority: 13, tags: ["support"] },
  { id: "more_time", label: "More time", corePriority: 14, tags: ["support"] },
  { id: "different_way", label: "Different way", corePriority: 15, tags: ["support"] },
  { id: "quiet", label: "Quiet", corePriority: 16, tags: ["support", "sensory"] },
  { id: "space", label: "Space", corePriority: 17, tags: ["support"] },
  { id: "hurt", label: "Hurts", corePriority: 18, tags: ["body"] },
  { id: "show", label: "Show", corePriority: 19, tags: ["verb"] },
  { id: "look", label: "Look", corePriority: 20, tags: ["verb"] },
  { id: "play", label: "Play", corePriority: 21, tags: ["verb", "play"] },
  { id: "eat", label: "Eat", corePriority: 22, tags: ["verb", "meal"] },
  { id: "drink", label: "Drink", corePriority: 23, tags: ["verb", "meal"] },
  { id: "bathroom", label: "Bathroom", corePriority: 24, tags: ["hygiene"] },
  { id: "home", label: "Home", corePriority: 25, tags: ["place"] },
  { id: "finished", label: "Finished", corePriority: 26, tags: ["verb"] },
  { id: "again", label: "Again", corePriority: 27, tags: ["verb"] },
  { id: "open", label: "Open", corePriority: 28, tags: ["verb"] },
  { id: "close", label: "Close", corePriority: 29, tags: ["verb"] },
  { id: "give", label: "Give", corePriority: 30, tags: ["verb"] },
  { id: "take", label: "Take", corePriority: 31, tags: ["verb"] },
  { id: "you", label: "You", corePriority: 32, tags: ["pronoun"] },
  { id: "my", label: "My", corePriority: 33, tags: ["pronoun"] },
  { id: "what", label: "What", corePriority: 34, tags: ["question"] },
  { id: "where", label: "Where", corePriority: 35, tags: ["question"] },
  { id: "who", label: "Who", corePriority: 36, tags: ["question"] },
  { id: "feelings", label: "Feelings", corePriority: 37, tags: ["feelings"] },
  { id: "all_done", label: "All done", corePriority: 38, tags: ["verb"] },
  { id: "later", label: "Later", corePriority: 39, tags: ["time"] },
  { id: "someone", label: "Someone", corePriority: 40, tags: ["people"] },
] as const;

export const CORE40_BY_ID: ReadonlyMap<string, Core40Symbol> = new Map(
  CORE40_CATALOG.map((s) => [s.id, s]),
);

export function getCore40Symbol(id: string): Core40Symbol | undefined {
  return CORE40_BY_ID.get(id);
}

export function core40PriorityTable(): Readonly<Record<string, number>> {
  const table: Record<string, number> = {};
  for (const s of CORE40_CATALOG) {
    table[s.id] = s.corePriority;
  }
  return table;
}

export const CORE40_COUNT = CORE40_CATALOG.length;
