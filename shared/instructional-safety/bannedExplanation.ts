const BANNED =
  /cognitive delay|anxiety|noncompliance|low motivation|stimming|cognitiveProcessingSpeed|cognitive load/i;

export function explanationContainsBannedLanguage(text: string): boolean {
  return BANNED.test(text);
}

export function assertExplanationAllowed(text: string): void {
  if (explanationContainsBannedLanguage(text)) {
    throw new Error(`Banned explanation language: ${text}`);
  }
}
