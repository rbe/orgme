import { useMemo, useSyncExternalStore } from "react";

/**
 * OrgMe has German and English (ADR-0026 decision 10), with one switch in the
 * header. The browser keeps the choice. Without a choice the language is
 * German.
 */
export type Language = "de" | "en";

export const LANGUAGES: readonly Language[] = ["de", "en"];

const STORAGE_KEY = "orgme.language";

/** The texts of one component: each key in each language. */
export type Texts<Key extends string> = Readonly<
  Record<Language, Readonly<Record<Key, string>>>
>;

export type Translate<Key extends string> = (
  key: Key,
  values?: Readonly<Record<string, string | number>>,
) => string;

/** Holds the choice when the browser blocks the storage. */
let chosen: Language = "de";
const listeners = new Set<() => void>();

function readLanguage(): Language {
  try {
    return localStorage.getItem(STORAGE_KEY) === "en" ? "en" : "de";
  } catch {
    // A browser may block the storage.
    return chosen;
  }
}

export function chooseLanguage(language: Language): void {
  chosen = language;
  try {
    localStorage.setItem(STORAGE_KEY, language);
  } catch {
    // Without storage, the choice holds until the page closes.
  }
  for (const listener of listeners) listener();
}

/** A second window that changes the language changes it here too. */
function subscribe(listener: () => void): () => void {
  listeners.add(listener);
  window.addEventListener("storage", listener);
  return () => {
    listeners.delete(listener);
    window.removeEventListener("storage", listener);
  };
}

/** Replaces each `{name}` of a text with the value of that name. */
export function translator<Key extends string>(
  texts: Texts<Key>,
  language: Language,
): Translate<Key> {
  return (key, values = {}) =>
    texts[language][key].replace(/\{(\w+)\}/g, (match, name: string) =>
      name in values ? String(values[name]) : match,
    );
}

export function useLanguage(): Language {
  return useSyncExternalStore(subscribe, readLanguage);
}

export function useTexts<Key extends string>(
  texts: Texts<Key>,
): Translate<Key> {
  const language = useLanguage();
  return useMemo(() => translator(texts, language), [texts, language]);
}
