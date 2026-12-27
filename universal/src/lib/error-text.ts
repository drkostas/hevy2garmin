/** What an answer that is not a success says, as one whole sentence. */
export function errorText(status: number, said: unknown): string {
  if (status === 401 || status === 403) return "The server did not accept the token of this app.";
  const words = (said as { error?: unknown } | null)?.error;
  if (typeof words === "string" && words.trim()) return /[.!?]$/.test(words.trim()) ? words.trim() : `${words.trim()}.`;
  if (status === 404) return "The server does not know this screen, so it is older than the app. Update it and open this again.";
  return `The server answered with error ${status}.`;
}
