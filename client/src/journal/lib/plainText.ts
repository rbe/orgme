/** The text of an entry in one line, without its Markdown marks. */
export function stripMarkdown(text: string): string {
  return text
    .replace(/^[-*]?\s*\[[ xX]?\]\s*/m, "")
    .replace(/^#{1,6}\s+/gm, "")
    .replace(/\*{1,3}([^*\n]+)\*{1,3}/g, "$1")
    .replace(/`([^`]+)`/g, "$1")
    .replace(/\n+/g, " ")
    .trim();
}
