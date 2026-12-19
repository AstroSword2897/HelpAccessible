/**
 * V1-REQ-1 (A-17, v1_intel §7.6): caregiver free text is pseudonymised before it can leave the server.
 * Pure: no I/O. It removes the names AuXel knows (the child's profile name and the caregiver's account name),
 * plus email addresses, phone numbers and dates. It cannot find other people's names or a school's name;
 * docs/backlog/V1-REQ-1-ai-analysis-rag-mail-required.md says so plainly.
 */

export interface KnownNames {
  child: string;
  caregiver: string;
}

/** Words shorter than this are left alone: "Al" or "Jo" would hit ordinary words too often. */
const MIN_NAME_WORD_LENGTH = 3;

const EMAIL = /[\p{L}\p{N}._%+-]+@[\p{L}\p{N}.-]+\.[\p{L}]{2,}/gu;

const MONTH = "(?:Jan(?:uary)?|Feb(?:ruary)?|Mar(?:ch)?|Apr(?:il)?|May|June?|July?|Aug(?:ust)?|Sep(?:t(?:ember)?)?|Oct(?:ober)?|Nov(?:ember)?|Dec(?:ember)?)";
const DATES = [
  /\b\d{4}-\d{1,2}-\d{1,2}\b/g,
  /\b\d{1,2}[/.]\d{1,2}[/.]\d{2,4}\b/g,
  new RegExp(`\\b${MONTH}\\.? \\d{1,2}(?:st|nd|rd|th)?(?:,? \\d{4})?\\b`, "gi"),
  new RegExp(`\\b\\d{1,2}(?:st|nd|rd|th)? ${MONTH}\\.?(?:,? \\d{4})?\\b`, "gi"),
];

/** A run that looks like a phone number; only replaced when it holds at least 7 digits. */
const PHONE_CANDIDATE = /(?:\+\d{1,3}[\s.-]?)?(?:\(\d{1,4}\)[\s.-]?)?\d[\d\s.-]{5,}\d/g;
const MIN_PHONE_DIGITS = 7;

function escapeRegExp(text: string): string {
  return text.replace(/[.*+?^${}()|[\]\\]/g, "\\$&");
}

function nameWords(name: string): string[] {
  return name
    .split(/\s+/)
    .map((w) => w.trim())
    .filter((w) => w.length >= MIN_NAME_WORD_LENGTH);
}

function replaceNameWords(text: string, name: string, placeholder: string): string {
  return nameWords(name).reduce((acc, word) => {
    const wholeWord = new RegExp(`(?<![\\p{L}\\p{N}_])${escapeRegExp(word)}(?![\\p{L}\\p{N}_])`, "giu");
    return acc.replace(wholeWord, placeholder);
  }, text);
}

export function pseudonymise(text: string, names: KnownNames): string {
  const noEmails = text.replace(EMAIL, "[email]");
  const noDates = DATES.reduce((acc, pattern) => acc.replace(pattern, "[date]"), noEmails);
  const noPhones = noDates.replace(PHONE_CANDIDATE, (match) =>
    (match.match(/\d/g)?.length ?? 0) >= MIN_PHONE_DIGITS ? "[phone]" : match,
  );
  const noChild = replaceNameWords(noPhones, names.child, "[child]");
  return replaceNameWords(noChild, names.caregiver, "[caregiver]");
}
