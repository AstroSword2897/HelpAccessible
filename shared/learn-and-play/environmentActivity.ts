import type { DomainId, SubdomainId } from "./taxonomy";
import type { LapThemeId } from "./themeRegistry";

export type EnvironmentInteractionKind = "choice" | "sequence" | "place" | "discover" | "explore";

export type EnvironmentChoiceOption = {
  id: string;
  label: string;
  correct: boolean;
};

export type EnvironmentSequenceStep = {
  id: string;
  label: string;
};

export type EnvironmentPlaceItem = {
  id: string;
  label: string;
  targetSlotId: string;
};

export type EnvironmentPlaceSlot = {
  id: string;
  label: string;
};

/**
 * One turn's worth of content for a hotspot. A hotspot holds several of these so a child
 * returning to the same place does not get the identical prompt every single time.
 */
export type EnvironmentActivityVariant =
  | { kind: "choice"; prompt: string; options: EnvironmentChoiceOption[] }
  | { kind: "sequence"; prompt: string; steps: EnvironmentSequenceStep[] }
  | { kind: "place"; prompt: string; items: EnvironmentPlaceItem[]; slots: EnvironmentPlaceSlot[] }
  | { kind: "discover"; prompt: string; revealLabel: string }
  | { kind: "explore"; detail: string };

export type EnvironmentHotspot = {
  id: string;
  locationId: LapThemeId;
  label: string;
  domainId: DomainId;
  subdomainId: SubdomainId;
  /** Every variant of one hotspot keeps the same interaction kind — the place stays predictable. */
  kind: EnvironmentInteractionKind;
  variants: EnvironmentActivityVariant[];
};

/**
 * Small, fixed, hand-authored catalog — same non-clinical doctrine as
 * activityDefinition.ts's THEME_PACKS. No theme-resolution, no behavioral input.
 */
export const ENVIRONMENT_HOTSPOTS: Record<LapThemeId, EnvironmentHotspot[]> = {
  train_station: [
    {
      id: "ticket_booth",
      locationId: "train_station",
      label: "Ticket Booth",
      domainId: "play_leisure",
      subdomainId: "pl_leisure_choice",
      kind: "choice",
      variants: [
        {
          kind: "choice",
          prompt: "Which ticket goes to the train?",
          options: [
            { id: "train_ticket", label: "Train Ticket", correct: true },
            { id: "movie_ticket", label: "Movie Ticket", correct: false },
            { id: "raffle_ticket", label: "Raffle Ticket", correct: false },
          ],
        },
        {
          kind: "choice",
          prompt: "Who do you show your ticket to?",
          options: [
            { id: "conductor", label: "The Conductor", correct: true },
            { id: "baker", label: "The Baker", correct: false },
            { id: "mail_carrier", label: "The Mail Carrier", correct: false },
          ],
        },
        {
          kind: "choice",
          prompt: "Where do you buy a ticket?",
          options: [
            { id: "ticket_window", label: "Ticket Window", correct: true },
            { id: "flower_shop", label: "Flower Shop", correct: false },
            { id: "bus_stop", label: "Bus Stop", correct: false },
          ],
        },
      ],
    },
    {
      id: "board_the_train",
      locationId: "train_station",
      label: "Board the Train",
      // A solo ordering task: it exercises problem solving, not cooperative play.
      domainId: "learning",
      subdomainId: "lrn_problem_solve",
      kind: "sequence",
      variants: [
        {
          kind: "sequence",
          prompt: "Put the steps in order to board the train.",
          steps: [
            { id: "buy_ticket", label: "Buy a ticket" },
            { id: "wait_on_platform", label: "Wait on the platform" },
            { id: "board_train", label: "Board the train" },
          ],
        },
        {
          kind: "sequence",
          prompt: "Put the steps in order to get ready to go.",
          steps: [
            { id: "pack_bag", label: "Pack your bag" },
            { id: "check_time", label: "Check the clock" },
            { id: "walk_to_platform", label: "Walk to the platform" },
          ],
        },
        {
          kind: "sequence",
          prompt: "Put the steps in order for the ride home.",
          steps: [
            { id: "find_seat", label: "Find your seat" },
            { id: "watch_window", label: "Watch out the window" },
            { id: "step_off", label: "Step off at your stop" },
          ],
        },
      ],
    },
    {
      id: "departure_board",
      locationId: "train_station",
      label: "Departure Board",
      // A solo matching task: problem solving, not parallel play.
      domainId: "learning",
      subdomainId: "lrn_problem_solve",
      kind: "place",
      variants: [
        {
          kind: "place",
          prompt: "Match each train to where it goes.",
          items: [
            { id: "mountain_train", label: "Mountain Train", targetSlotId: "mountains" },
            { id: "beach_train", label: "Beach Train", targetSlotId: "beach" },
          ],
          slots: [
            { id: "mountains", label: "Mountains" },
            { id: "beach", label: "Beach" },
          ],
        },
        {
          kind: "place",
          prompt: "Match each train to its platform.",
          items: [
            { id: "red_train", label: "Red Train", targetSlotId: "platform_one" },
            { id: "blue_train", label: "Blue Train", targetSlotId: "platform_two" },
          ],
          slots: [
            { id: "platform_one", label: "Platform 1" },
            { id: "platform_two", label: "Platform 2" },
          ],
        },
        {
          kind: "place",
          prompt: "Match each train to when it leaves.",
          items: [
            { id: "morning_train", label: "Morning Train", targetSlotId: "sunrise" },
            { id: "evening_train", label: "Evening Train", targetSlotId: "sunset" },
          ],
          slots: [
            { id: "sunrise", label: "Sunrise" },
            { id: "sunset", label: "Sunset" },
          ],
        },
      ],
    },
    {
      id: "bench",
      locationId: "train_station",
      label: "Bench",
      domainId: "play_leisure",
      subdomainId: "pl_solitary",
      kind: "explore",
      variants: [
        { kind: "explore", detail: "A cosy bench for waiting on the next train." },
        { kind: "explore", detail: "Someone left a travel book open on the bench." },
        { kind: "explore", detail: "The bench is warm from the afternoon sun." },
      ],
    },
  ],
  dino_dig: [
    {
      id: "dig_site_a",
      locationId: "dino_dig",
      label: "Dig Site A",
      domainId: "play_leisure",
      subdomainId: "pl_solitary",
      kind: "discover",
      variants: [
        { kind: "discover", prompt: "Dig here to see what you find.", revealLabel: "A fossil!" },
        { kind: "discover", prompt: "Brush away the sand.", revealLabel: "A dinosaur tooth!" },
        { kind: "discover", prompt: "Dig a little deeper.", revealLabel: "A claw print in the rock!" },
      ],
    },
    {
      id: "dig_site_b",
      locationId: "dino_dig",
      label: "Dig Site B",
      domainId: "play_leisure",
      subdomainId: "pl_solitary",
      kind: "discover",
      variants: [
        { kind: "discover", prompt: "Dig here to see what you find.", revealLabel: "A shiny rock!" },
        { kind: "discover", prompt: "Tap the rock gently.", revealLabel: "A tiny crystal!" },
        { kind: "discover", prompt: "Sweep the dust away.", revealLabel: "An old sea shell!" },
      ],
    },
    {
      id: "sifting_tray",
      locationId: "dino_dig",
      label: "Sifting Tray",
      // A solo sorting task: problem solving, not parallel play.
      domainId: "learning",
      subdomainId: "lrn_problem_solve",
      kind: "place",
      variants: [
        {
          kind: "place",
          prompt: "Sort what you found into the right tray.",
          items: [
            { id: "fossil_piece", label: "Fossil Piece", targetSlotId: "keep_tray" },
            { id: "plain_rock", label: "Plain Rock", targetSlotId: "toss_tray" },
          ],
          slots: [
            { id: "keep_tray", label: "Keep Tray" },
            { id: "toss_tray", label: "Toss Tray" },
          ],
        },
        {
          kind: "place",
          prompt: "Sort the bones by size.",
          items: [
            { id: "big_bone", label: "Big Bone", targetSlotId: "big_tray" },
            { id: "small_bone", label: "Small Bone", targetSlotId: "small_tray" },
          ],
          slots: [
            { id: "big_tray", label: "Big Tray" },
            { id: "small_tray", label: "Small Tray" },
          ],
        },
        {
          kind: "place",
          prompt: "Which ones still need a wash?",
          items: [
            { id: "clean_find", label: "Clean Find", targetSlotId: "ready_tray" },
            { id: "muddy_find", label: "Muddy Find", targetSlotId: "wash_tray" },
          ],
          slots: [
            { id: "ready_tray", label: "Ready Tray" },
            { id: "wash_tray", label: "Wash Tray" },
          ],
        },
      ],
    },
    {
      id: "flag",
      locationId: "dino_dig",
      label: "Flag",
      domainId: "play_leisure",
      subdomainId: "pl_cooperative",
      kind: "explore",
      variants: [
        { kind: "explore", detail: "Marks the spot the dig team is exploring today." },
        { kind: "explore", detail: "The flag flaps when the desert wind picks up." },
        { kind: "explore", detail: "A note tied to the pole says: great work today!" },
      ],
    },
  ],
};

export function hotspotsForLocation(locationId: LapThemeId): EnvironmentHotspot[] {
  return ENVIRONMENT_HOTSPOTS[locationId];
}

/**
 * Deterministic rotation rather than random: a child who opens the ticket booth three times
 * gets variant 1, 2, then 3 in that order, every time. Predictable beats surprising here.
 */
export function pickVariant(hotspot: EnvironmentHotspot, openCount: number): EnvironmentActivityVariant {
  const index = ((openCount % hotspot.variants.length) + hotspot.variants.length) % hotspot.variants.length;
  return hotspot.variants[index];
}

/**
 * Only interactions the child can get right or wrong are submitted as trials (stars, high-water,
 * world progress). "discover" is a one-tap reveal that is always "correct" and "explore" has no
 * answer, so recording either would credit a skill the child never showed.
 */
export function isAssessedInteraction(kind: EnvironmentInteractionKind): boolean {
  return kind === "choice" || kind === "sequence" || kind === "place";
}
