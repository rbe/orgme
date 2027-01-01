import type { Texts } from "./language.ts";

/** What the shared texts of `@rbe/orgme-ui` do not say about a failed write. */
export const SAVE_TEXTS: Texts<"noAnswer"> = {
  de: {
    noAnswer: "Nicht gespeichert: OrgMe hat nicht geantwortet.",
  },
  en: {
    noAnswer: "Not saved: OrgMe did not answer.",
  },
};
