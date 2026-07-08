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

const BOARD_IMG = "/boards";

function imageBoard(
  id: string,
  title: string,
  frequencyTier: AacBoard["frequencyTier"],
  owningModule: AacBoard["owningModule"],
  boardImage: string,
  boardPhrases: Parameters<typeof gridHotspots>[1],
  opts?: { cols?: number; alphabetImage?: string; extraPages?: AacBoard["pages"] },
): AacBoard {
  const pages: AacBoard["pages"] = [{ path: `${BOARD_IMG}/${boardImage}`, label: "Board" }];
  const hotspots = gridHotspots(0, boardPhrases, {
    cols: opts?.cols ?? 4,
    bandTop: 0.14,
    bandBottom: 0.86,
  });

  if (opts?.alphabetImage) {
    pages.push({ path: `${BOARD_IMG}/${opts.alphabetImage}`, label: "Alphabet" });
    hotspots.push(...alphabetHotspots(1));
  }

  if (opts?.extraPages) {
    for (const p of opts.extraPages) pages.push(p);
  }

  return {
    id,
    title,
    frequencyTier,
    owningModule,
    layout: "image-hotspots",
    pages,
    hotspots,
  };
}

/** Core 4-intent board — rendered with native buttons, not image overlay. */
export const CORE_BOARD: AacBoard = {
  id: "core",
  title: "Core Talk",
  frequencyTier: "daily",
  owningModule: "communication",
  layout: "core-intents",
  pages: [],
  hotspots: [],
};

export const FEELINGS_BOARD: AacBoard = {
  id: "feelings",
  title: "Feelings",
  frequencyTier: "daily",
  owningModule: "adaptive",
  layout: "image-hotspots",
  pages: [{ path: `${BOARD_IMG}/mental-health-board.png`, label: "Feelings" }],
  hotspots: gridHotspots(0, FEELINGS_PHRASES, { cols: 5, bandTop: 0.14, bandBottom: 0.86 }),
};

export const AAC_BOARD_CATALOG: AacBoard[] = [
  CORE_BOARD,
  imageBoard("daily-activities", "Daily Activities", "daily", "communication", "daily-activities-board.png", DAILY_ACTIVITIES_PHRASES, {
    cols: 4,
    alphabetImage: "daily-activities-alphabet.png",
  }),
  FEELINGS_BOARD,
  imageBoard("conversational", "Conversational Phrases", "sometimes", "communication", "conversational-board.png", CONVERSATIONAL_PHRASES, {
    cols: 4,
    alphabetImage: "conversational-alphabet.png",
  }),
  {
    id: "pain-scale",
    title: "Pain Scale",
    frequencyTier: "sometimes",
    owningModule: "health",
    layout: "pain-composer",
    pages: [{ path: `${BOARD_IMG}/pain-scale-board.png`, label: "Pain scale" }],
    hotspots: gridHotspots(0, PAIN_SCALE_PHRASES, { cols: 5, bandTop: 0.14, bandBottom: 0.86 }),
  },
  imageBoard("icu", "ICU", "rare", "communication", "icu-board.png", ICU_PHRASES, {
    cols: 4,
    alphabetImage: "icu-alphabet.png",
  }),
  {
    id: "mental-health",
    title: "Mental Health",
    frequencyTier: "rare",
    owningModule: "crisis",
    layout: "image-hotspots",
    pages: [
      { path: `${BOARD_IMG}/mental-health-board.png`, label: "Feelings" },
      { path: `${BOARD_IMG}/mental-health-subjects.png`, label: "Who & subjects" },
    ],
    hotspots: [
      ...gridHotspots(0, FEELINGS_PHRASES, { cols: 5, bandTop: 0.14, bandBottom: 0.86 }),
      ...gridHotspots(1, MENTAL_HEALTH_SUBJECTS_PHRASES, { cols: 4, bandTop: 0.14, bandBottom: 0.86 }),
    ],
  },
  imageBoard("simple", "Simple Communication", "rare", "communication", "simple-board.png", SIMPLE_PHRASES, {
    cols: 3,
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
