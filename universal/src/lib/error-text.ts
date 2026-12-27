/** What the server says went wrong, as a whole sentence, or null when it says nothing. */
export function wordsOf(said: unknown): string | null {
  const words = (said as { error?: unknown } | null)?.error;
  if (typeof words !== "string" || !words.trim()) return null;
  return /[.!?]$/.test(words.trim()) ? words.trim() : `${words.trim()}.`;
}

/** What an answer that is not a success says, as one whole sentence. */
export function errorText(status: number, said: unknown): string {
  if (status === 401) return "Your sign-in does not count any more.";
  const words = wordsOf(said);
  if (words) return words;
  if (status === 404) return "The server does not know this screen, so it is older than the app. Update it and open this again.";
  return `The server answered with error ${status}.`;
}
