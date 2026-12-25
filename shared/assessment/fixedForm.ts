/**
 * Skill check v2: the fixed 72-item catalog (6 areas × 12), codes communication.01 … advanced.12.
 * Content and rules: docs/assessment/SKILL_CHECK_V2.md (fixedForm.test.ts checks this file against its table and
 * against the migration 089 seed). Original items: no standardized-instrument item is copied or paraphrased.
 * Shown as "In the past month, does your child <text>" with the example under it.
 */
export const ASSESSMENT_DOMAIN_KEYS = [
  "communication",
  "social",
  "adaptive",
  "play",
  "physical",
  "advanced",
] as const;

export type AssessmentFixedDomainKey = (typeof ASSESSMENT_DOMAIN_KEYS)[number];

/** item_bank.version of these texts (v1 rows are retired by migration 089). */
export const FIXED_FORM_VERSION = 2 as const;

export type FixedFormItem = {
  itemCode: string;
  domain: AssessmentFixedDomainKey;
  indexInDomain: number; // 1..12
  /** Continues "does your child…", e.g. "ask for something they want?". */
  text: string;
  /** Everyday example; may be empty. */
  example: string;
  /** Below this age in months the question is not asked (CDC 2022 milestone age, or a team estimate). */
  minAgeMonths: number;
  ageSource: "cdc" | "team";
};

type ItemContent = Pick<FixedFormItem, "text" | "example" | "minAgeMonths" | "ageSource">;

function q(text: string, example: string, minAgeMonths: number, ageSource: "cdc" | "team"): ItemContent {
  return { text, example, minAgeMonths, ageSource };
}

const DOMAIN_ITEMS: Record<AssessmentFixedDomainKey, readonly ItemContent[]> = {
  communication: [
    q("ask for something they want?", "reaching, pointing, a word, a sign, a picture, or a device", 15, "cdc"),
    q("respond when you call their name?", "turning, stopping, answering, or coming over", 9, "cdc"),
    q("follow a one-step direction?", "\"Give me the cup.\"", 18, "cdc"),
    q("follow a two-step direction?", "\"Put the toy down and close the door.\"", 30, "cdc"),
    q("let you know \"no\" or \"stop\"?", "pushing it away, shaking their head, saying or signing \"no\"", 12, "team"),
    q("put two words or symbols together?", "\"more milk\", or two pictures on a device", 24, "cdc"),
    q("ask for help when they are stuck?", "handing you a jar, saying or signing \"help\"", 15, "cdc"),
    q("tell you how they feel or that something hurts?", "\"hurt\", \"tired\", a feelings picture", 36, "team"),
    q("comment on things without being asked?", "\"big truck!\", or showing you a picture of a plane they saw", 24, "team"),
    q("point to a picture you name in a book?", "\"Where's the dog?\"", 24, "cdc"),
    q("ask who, what, where, or why questions?", "\"What's that?\", \"Where's Daddy?\"", 36, "cdc"),
    q("tell you about something that happened during their day?", "in words, signs, pictures, or on a device", 48, "cdc"),
  ],
  social: [
    q("show you something just to share it?", "holding up a toy or pointing at a dog so you see it too", 18, "cdc"),
    q("take turns with you in a simple game?", "rolling a ball back and forth, peekaboo", 12, "cdc"),
    q("wave or say \"bye\" when someone leaves?", "waving, saying or signing \"bye\"", 12, "cdc"),
    q("notice when someone is hurt or upset?", "stopping, looking sad, or coming over", 24, "cdc"),
    q("start playing or doing something with you?", "bringing you a book, pulling your hand to the toys", 12, "team"),
    q("play near other children?", "building next to another child at the park", 30, "cdc"),
    q("copy what other people do?", "clapping when others clap, copying another child's game", 15, "cdc"),
    q("join other children who are playing?", "joining a chase game or a sandbox", 36, "cdc"),
    q("go back and forth with you in a conversation for at least two turns?", "in words, signs, or on a device", 36, "cdc"),
    q("comfort someone who is hurt or sad?", "bringing a toy, a hug, or patting them", 48, "cdc"),
    q("let another child have a turn with a toy?", "when the other child asks", 36, "team"),
    q("show they know the difference between familiar people and new people?", "going to you, staying close, or quieter with someone new", 9, "cdc"),
  ],
  adaptive: [
    q("do a step of a daily routine they know?", "washing hands before eating, putting a cup on the counter", 24, "team"),
    q("eat with a spoon?", "scooping cereal or yogurt", 24, "cdc"),
    q("drink from a cup without a lid?", "some spills are fine", 18, "cdc"),
    q("take off some of their clothes?", "loose pants, socks, an open jacket", 30, "cdc"),
    q("put on some of their clothes?", "loose pants or a jacket", 36, "cdc"),
    q("use the toilet during the day?", "reminders count as \"With help\"", 42, "team"),
    q("wash their hands?", "at the sink, with soap", 36, "team"),
    q("move to the next activity when it's time?", "from play to dinner after a warning", 24, "team"),
    q("wait a short time for something they want?", "while you get the snack", 24, "team"),
    q("settle again after being told \"not now\"?", "within a few minutes, with or without comfort", 24, "team"),
    q("use something that helps them calm down when upset?", "a hug, a favourite item, deep breaths, a quiet space", 36, "team"),
    q("stay away from something dangerous when you warn them?", "not touching a hot stove", 36, "cdc"),
  ],
  play: [
    q("explore new toys or objects?", "touching, shaking, or trying out how it works", 9, "team"),
    q("use toys the way they work?", "pushing a toy car, pressing buttons", 18, "cdc"),
    q("use things to pretend?", "feeding a block to a doll as food", 30, "cdc"),
    q("stay with one activity for a few minutes?", "2–3 minutes with a puzzle or blocks", 24, "team"),
    q("copy a play action you show them?", "you stack a block, then they stack one", 15, "team"),
    q("play with two toys together?", "putting a doll in a car", 24, "cdc"),
    q("try a new activity when you offer one?", "a new game or toy", 24, "team"),
    q("work switches, knobs, or buttons on toys to make something happen?", "pressing a button to play music", 24, "cdc"),
    q("stack or build things?", "a tower of two or more blocks", 15, "cdc"),
    q("pretend to be someone or something else?", "a teacher, a superhero, a dog", 48, "cdc"),
    q("follow the rules or take turns in a game with other children?", "waiting for their turn in a board game", 60, "cdc"),
    q("come up with their own play ideas?", "making a block road for their cars", 36, "team"),
  ],
  physical: [
    q("pick up small things between thumb and finger?", "a piece of cereal", 12, "cdc"),
    q("scribble with a crayon?", "on paper", 18, "cdc"),
    q("walk up a few stairs?", "holding a rail or your hand counts as \"With help\"", 24, "cdc"),
    q("run?", "at the park", 24, "cdc"),
    q("kick a ball?", "", 24, "cdc"),
    q("jump with both feet off the ground?", "", 30, "cdc"),
    q("copy a movement you show them?", "clapping, stomping, arms up", 18, "team"),
    q("twist things open?", "a door knob or a jar lid", 30, "cdc"),
    q("catch a large ball?", "most of the time", 48, "cdc"),
    q("hold a crayon between fingers and thumb?", "not in a fist", 48, "cdc"),
    q("let you know when a sound is too loud for them?", "covering ears, saying \"too loud\", moving away", 24, "team"),
    q("use something that helps in loud or busy places?", "headphones, a quiet corner, a favourite item", 36, "team"),
  ],
  advanced: [
    q("stay with something you do together for a few minutes?", "a short book", 24, "team"),
    q("use a \"first–then\" or picture schedule?", "\"first shoes, then park\"", 30, "team"),
    q("look for a toy they saw you hide?", "under a blanket", 12, "cdc"),
    q("sort things by colour or shape?", "all the red blocks in one pile", 36, "team"),
    q("count out loud to 10?", "", 60, "cdc"),
    q("name some letters when you point to them?", "", 60, "cdc"),
    q("finish a short task from start to end?", "putting all the toys in the box", 36, "team"),
    q("choose between two things you offer?", "\"apple or banana?\", by pointing, saying, or on a device", 18, "team"),
    q("try another way when something doesn't work?", "turning a puzzle piece, standing on a stool to reach", 30, "cdc"),
    q("cope with a small change to the plan?", "a different way to school", 36, "team"),
    q("tell what comes next in a story they know well?", "", 48, "cdc"),
    q("get the things they need for an activity?", "paper and crayons to draw", 48, "team"),
  ],
};

function pad2(n: number): string {
  return n < 10 ? `0${n}` : String(n);
}

export const FIXED_FORM_ITEMS: readonly FixedFormItem[] = ASSESSMENT_DOMAIN_KEYS.flatMap((domain) =>
  DOMAIN_ITEMS[domain].map((content, i) => ({
    itemCode: `${domain}.${pad2(i + 1)}`,
    domain,
    indexInDomain: i + 1,
    ...content,
  })),
);

export const FIXED_FORM_ITEM_COUNT = 72 as const;

if (FIXED_FORM_ITEMS.length !== FIXED_FORM_ITEM_COUNT) {
  throw new Error(`fixedForm expected ${FIXED_FORM_ITEM_COUNT} items, got ${FIXED_FORM_ITEMS.length}`);
}

export function itemsForDomain(domain: AssessmentFixedDomainKey): readonly FixedFormItem[] {
  return FIXED_FORM_ITEMS.filter((item) => item.domain === domain);
}

export function questionsForDomain(domain: AssessmentFixedDomainKey): readonly string[] {
  return DOMAIN_ITEMS[domain].map((item) => item.text);
}

export function itemCodeForAnswerKey(domain: AssessmentFixedDomainKey, zeroBasedIndex: number): string {
  return `${domain}.${pad2(zeroBasedIndex + 1)}`;
}
