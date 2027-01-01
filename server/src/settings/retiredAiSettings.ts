/**
 * The entries of `settings.json` that OrgMe used before the AI service had the
 * AI settings (ADR-0007 decision 6). OrgMe reads none of them. It does not
 * delete them, because a key there can be the only copy of the owner. So the
 * server names them once at its start, and never their values.
 */
const RETIRED_AI_SETTINGS = [
  "aiProvider",
  "aiModel",
  "aiBaseUrl",
  "aiApiKey",
  "aiCompatApiKey",
];

export function warnAboutRetiredAiSettings(
  readSetting: (key: string) => string | null | undefined,
): void {
  const left = RETIRED_AI_SETTINGS.filter((key) => readSetting(key));
  if (left.length === 0) return;
  console.warn(
    `[ai] settings.json still has ${left.join(", ")}. OrgMe no longer uses them: the AI service has the AI settings. Delete them from the file.`,
  );
}
