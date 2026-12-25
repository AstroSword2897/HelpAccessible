import type { AacBoard } from "./types";
import { alphabetHotspots, gridHotspots } from "./gridHotspots";
import {
  CONVERSATIONAL_PHRASES,
  DAILY_ACTIVITIES_PHRASES,
  FEELINGS_PHRASES,
  ICU_PHRASES,
  MENTAL_HEALTH_SUBJECTS_PHRASES,
  PAIN_SCALE_PHRASES,
  SIMPLE_PHRASES,
} from "./phrases";

/**
 * Boards render as clean symbol + label buttons (icons), not full PDF chrome.
 * Image paths are kept optionally for reference / future use.
 */
const BOARD_IMG = "/boards";

function symbolBoard(
  id: string,
  title: string,
  frequencyTier: AacBoard["frequencyTier"],
  owningModule: AacBoard["owningModule"],
  phrases: Parameters<typeof gridHotspots>[1],
  opts?: { cols?: number; image?: string; alphabetImage?: string },
): AacBoard {
  const pages: AacBoard["pages"] = [
    { path: opts?.image ? `${BOARD_IMG}/${opts.image}` : undefined, label: "Board" },
  ];
  const hotspots = gridHotspots(0, phrases, { cols: opts?.cols ?? 4 });

  if (opts?.alphabetImage) {
    pages.push({
      path: `${BOARD_IMG}/${opts.alphabetImage}`,
      label: "Alphabet",
    });
    hotspots.push(...alphabetHotspots(1));
  }

  return {
    id,
    title,
    frequencyTier,
    owningModule,
    layout: "tiles",
    pages,
    hotspots,
  };
}

export const AAC_BOARD_CATALOG: AacBoard[] = [
  symbolBoard("daily-activities", "Daily Activities", "daily", "communication", DAILY_ACTIVITIES_PHRASES, {
    cols: 4,
    image: "daily-activities-board.png",
    alphabetImage: "daily-activities-alphabet.png",
  }),
  {
    id: "feelings",
    title: "Feelings",
    frequencyTier: "daily",
    owningModule: "adaptive",
    layout: "tiles",
    pages: [{ path: `${BOARD_IMG}/mental-health-board.png`, label: "Feelings" }],
    hotspots: gridHotspots(0, FEELINGS_PHRASES, { cols: 5 }),
  },
  symbolBoard("conversational", "Conversational Phrases", "sometimes", "communication", CONVERSATIONAL_PHRASES, {
    cols: 4,
    image: "conversational-board.png",
    alphabetImage: "conversational-alphabet.png",
  }),
  {
    id: "pain-scale",
    title: "Pain Scale",
    frequencyTier: "sometimes",
    owningModule: "health",
    layout: "pain-composer",
    pages: [{ path: `${BOARD_IMG}/pain-scale-board.png`, label: "Pain scale" }],
    hotspots: gridHotspots(0, PAIN_SCALE_PHRASES, { cols: 5 }),
  },
  symbolBoard("icu", "Physical Health", "rare", "communication", ICU_PHRASES, {
    cols: 4,
    image: "icu-board.png",
    alphabetImage: "icu-alphabet.png",
  }),
  {
    id: "mental-health",
    title: "Mental Health",
    frequencyTier: "rare",
    owningModule: "crisis",
    layout: "tiles",
    pages: [
      { path: `${BOARD_IMG}/mental-health-board.png`, label: "Feelings" },
      { path: `${BOARD_IMG}/mental-health-subjects.png`, label: "Who & subjects" },
    ],
    hotspots: [
      ...gridHotspots(0, FEELINGS_PHRASES, { cols: 5 }),
      ...gridHotspots(1, MENTAL_HEALTH_SUBJECTS_PHRASES, { cols: 4 }),
    ],
  },
  symbolBoard("simple", "Simple Communication", "rare", "communication", SIMPLE_PHRASES, {
    cols: 3,
    image: "simple-board.png",
    alphabetImage: "simple-alphabet.png",
  }),
  {
    id: "alphabet",
    title: "Alphabet / Spell",
    frequencyTier: "rare",
    owningModule: "communication",
    layout: "spell",
    pages: [{ path: `${BOARD_IMG}/simple-alphabet.png`, label: "Alphabet" }],
    hotspots: alphabetHotspots(0),
  },
];

export const AAC_BOARD_IDS = AAC_BOARD_CATALOG.map((b) => b.id);

export const DEFAULT_ENABLED_BOARD_IDS = AAC_BOARD_IDS;
