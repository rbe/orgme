import { chooseLanguage, useLanguage } from "../lib/language.ts";

/** Changes OrgMe to the other language. It is named in that language. */
export function LanguageButton() {
  const other = useLanguage() === "de" ? "en" : "de";
  const name = other === "en" ? "English" : "Deutsch";
  return (
    <button
      type="button"
      className="shell-icon-btn"
      lang={other}
      aria-label={name}
      title={name}
      onClick={() => chooseLanguage(other)}
    >
      {other.toUpperCase()}
    </button>
  );
}
