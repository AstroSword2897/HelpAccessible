/**
 * V1-6 §3.4 (docs/backlog/V1-6-talk-tap-gap-stop-choices-spelling.md): how spelled letters and Space build the
 * message. Letters go in lower case so a spelled word is spoken as a word ("cat"), not read as an all-caps acronym
 * ("C A T"). Space adds one space after a word: never a leading space, never two in a row.
 */
export function appendSpelledLetter(message: string, letter: string): string {
  return `${message}${letter.toLowerCase()}`;
}

export function appendSpelledSpace(message: string): string {
  if (message.length === 0 || message.endsWith(" ")) return message;
  return `${message} `;
}
