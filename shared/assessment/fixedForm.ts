/**
 * Fixed-form 72-item skill assessment catalog (6 domains × 12).
 * Source of truth for UI copy and item_bank seed codes (communication.01 … advanced.12).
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

export type FixedFormItem = {
  itemCode: string;
  domain: AssessmentFixedDomainKey;
  indexInDomain: number; // 1..12
  text: string;
};

const DOMAIN_QUESTIONS: Record<AssessmentFixedDomainKey, readonly string[]> = {
  communication: [
    "Initiates requests for preferred items or activities (e.g., points, reaches, uses a word or device)?",
    "Responds consistently when name is called (e.g., looks, orients, or vocalizes)?",
    "Follows simple one-step directions (e.g., 'Come here', 'Give me the cup')?",
    "Follows two-step or multi-step directions when given in order?",
    "Uses single words, signs, or pictures to communicate wants and needs?",
    "Uses two-word combinations or short phrases (e.g., 'more juice', 'want toy')?",
    "Asks questions to get information (e.g., 'What's that?', 'Where going?')?",
    "Uses or understands nonverbal communication (e.g., pointing, nodding, shaking head)?",
    "Expresses emotions or discomfort using words, sounds, or gestures?",
    "Requests help when stuck or when something is wrong?",
    "Makes comments or shares information without being prompted (e.g., 'Big truck', 'Hot')?",
    "Understands simple questions (e.g., 'Where is…?', 'What do you want?') and responds appropriately?",
  ],
  social: [
    "Shows joint attention (e.g., looks at what you point to, or shows you something)?",
    "Makes or maintains eye contact during interactions when comfortable?",
    "Takes turns in simple games, conversations, or back-and-forth exchanges?",
    "Responds to others’ emotions (e.g., checks on someone who is upset, or matches affect)?",
    "Initiates social interaction (e.g., waves, says hi, approaches a familiar person)?",
    "Plays or works alongside peers with some awareness of them (parallel or simple cooperative play)?",
    "Imitates actions or words from others in social contexts?",
    "Understands or respects personal space in typical situations?",
    "Responds to greetings or farewells (e.g., hi, bye) appropriately?",
    "Shares or offers items to others when prompted or in structured situations?",
    "Engages in a short back-and-forth exchange (e.g., 2–3 turns) with a partner?",
    "Recognizes familiar people and shows different behavior with strangers vs. familiar adults?",
  ],
  adaptive: [
    "Follows familiar daily routines (e.g., wash hands, get dressed, brush teeth) with minimal prompting?",
    "Tolerates transitions between activities (e.g., from play to table work) with preparation?",
    "Waits for a short period when asked (e.g., 'Wait', 'One minute') without major distress?",
    "Accepts 'no' or denied access to a preferred item without prolonged meltdown?",
    "Uses the toilet or communicates need to use the toilet with consistency?",
    "Feeds self with utensils or fingers with minimal mess or support?",
    "Dresses or undresses with minimal help (e.g., pulls on shirt, takes off shoes)?",
    "Seeks or accepts comfort from a caregiver when upset or hurt?",
    "Uses simple self-regulation strategies when prompted (e.g., deep breath, break, squeeze ball)?",
    "Shows awareness of common dangers (e.g., hot, street) and avoids when reminded?",
    "Completes a short non-preferred task when asked (e.g., put one toy away)?",
    "Handles small changes in routine (e.g., different seat, different order) with support?",
  ],
  play: [
    "Explores new toys or materials (e.g., touches, mouths, or tries to use them)?",
    "Uses toys in a functional way (e.g., rolls a car, stacks blocks, pushes a button)?",
    "Engages in pretend or symbolic play (e.g., feeds a doll, talks on a toy phone)?",
    "Sustains play with one activity for several minutes with or without support?",
    "Plays alongside another person (parallel play) without leaving immediately?",
    "Participates in simple turn-taking play (e.g., rolling a ball back and forth)?",
    "Imitates a play action shown by an adult or peer?",
    "Shows variety in play (e.g., more than one type of toy or activity in a session)?",
    "Accepts or chooses new activities when offered (e.g., new game, new toy)?",
    "Uses play to express ideas or reenact experiences (e.g., replaying a trip)?",
    "Engages in cause-and-effect play (e.g., pop-up, switch toys) with interest?",
    "Shows preference for certain toys or activities and returns to them across sessions?",
  ],
  physical: [
    "Uses hands for fine motor tasks (e.g., stacking, drawing, pointing) with coordination?",
    "Tolerates or seeks movement (e.g., swinging, running, climbing) without excessive distress or seeking?",
    "Responds to touch (e.g., hugs, textures) in a way that is manageable with support?",
    "Tolerates typical sounds (e.g., vacuum, crowd) without prolonged meltdown or shutdown?",
    "Shows awareness of body position and balance in everyday activities?",
    "Can imitate gross motor actions (e.g., clap, stomp, jump) when modeled?",
    "Uses utensils or tools (e.g., spoon, crayon) with emerging or consistent grasp?",
    "Tolerates transitions that involve physical movement (e.g., leaving the house) with preparation?",
    "Shows regulated response to bright lights or visual stimuli in typical environments?",
    "Engages in physical play (e.g., ball, chase) with some reciprocity?",
    "Seeks or avoids sensory input in ways that caregivers can predict and support?",
    "Completes multi-step physical routines (e.g., wash hands, get coat) with minimal prompting?",
  ],
  advanced: [
    "Sustains attention to a preferred or non-preferred task for a few minutes with support?",
    "Switches between activities when given a clear cue or transition warning?",
    "Remembers and follows a short sequence (e.g., first X, then Y) when rehearsed?",
    "Tolerates small changes in a familiar activity (e.g., different order, new step)?",
    "Shows interest in letters, numbers, or early academic concepts when presented?",
    "Uses or benefits from visual supports (e.g., schedule, first-then) when introduced?",
    "Initiates or completes a simple plan (e.g., get a snack, put shoes on) with prompts?",
    "Waits or delays gratification for a short time when prepared (e.g., timer, countdown)?",
    "Organizes or puts items in a designated place when asked?",
    "Shows awareness of cause and effect in daily situations (e.g., if I do X, Y happens)?",
    "Engages in a non-preferred task for a set duration when reinforced?",
    "Uses a communication device or AAC for at least one function (request, comment, refuse)?",
  ],
};

function pad2(n: number): string {
  return n < 10 ? `0${n}` : String(n);
}

export const FIXED_FORM_ITEMS: readonly FixedFormItem[] = ASSESSMENT_DOMAIN_KEYS.flatMap((domain) =>
  DOMAIN_QUESTIONS[domain].map((text, i) => ({
    itemCode: `${domain}.${pad2(i + 1)}`,
    domain,
    indexInDomain: i + 1,
    text,
  })),
);

export const FIXED_FORM_ITEM_COUNT = 72 as const;

if (FIXED_FORM_ITEMS.length !== FIXED_FORM_ITEM_COUNT) {
  throw new Error(`fixedForm expected ${FIXED_FORM_ITEM_COUNT} items, got ${FIXED_FORM_ITEMS.length}`);
}

export function questionsForDomain(domain: AssessmentFixedDomainKey): readonly string[] {
  return DOMAIN_QUESTIONS[domain];
}

export function itemCodeForAnswerKey(domain: AssessmentFixedDomainKey, zeroBasedIndex: number): string {
  return `${domain}.${pad2(zeroBasedIndex + 1)}`;
}
