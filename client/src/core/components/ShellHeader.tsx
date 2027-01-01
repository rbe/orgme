import type { Ref } from "react";
import { Menu, Moon, Search, Sparkles, Sun } from "lucide-react";
import { useAssistantPanel } from "../../ai/lib/useAssistantPanel.ts";
import { useTexts } from "../lib/language.ts";
import { SHELL_TEXTS } from "../lib/shellTexts.ts";
import { useEntrySearch, type TypeFilter } from "../lib/useEntrySearch.ts";
import type { NavDrawer } from "../lib/useNavDrawer.ts";
import { useTheme } from "../lib/useShellChoices.ts";
import { LanguageButton } from "./LanguageButton.tsx";

function DrawerButton({
  drawer,
  buttonRef,
}: {
  drawer: NavDrawer;
  buttonRef: Ref<HTMLButtonElement>;
}) {
  const t = useTexts(SHELL_TEXTS);
  return (
    <button
      type="button"
      ref={buttonRef}
      className="shell-icon-btn"
      onClick={drawer.toggle}
      aria-expanded={drawer.open}
      aria-controls="shell-nav"
      aria-label={t(drawer.open ? "closeNavigation" : "openNavigation")}
    >
      <Menu size={18} aria-hidden="true" />
    </button>
  );
}

function SearchField({
  search: { text, setText, openResults },
  inputRef,
}: {
  search: ReturnType<typeof useEntrySearch>;
  inputRef: Ref<HTMLInputElement>;
}) {
  const t = useTexts(SHELL_TEXTS);
  return (
    <div className="shell-search">
      <Search size={14} aria-hidden="true" />
      <input
        ref={inputRef}
        value={text}
        onChange={(e) => setText(e.target.value)}
        onKeyDown={(e) => {
          if (e.key === "Escape") setText("");
          if (e.key === "Enter" && text.trim().length > 1) {
            e.preventDefault();
            openResults();
          }
        }}
        placeholder={t("searchExample")}
        aria-label={t("search")}
      />
    </div>
  );
}

const TYPES: readonly TypeFilter[] = ["", "note", "task", "event"];

function TypeChips({
  search: { type, setType },
}: {
  search: ReturnType<typeof useEntrySearch>;
}) {
  const t = useTexts(SHELL_TEXTS);
  return (
    <div className="ui-chips shell-types" role="group" aria-label={t("filter")}>
      {TYPES.map((value) => (
        <button
          key={value}
          type="button"
          className="ui-chip"
          aria-pressed={type === value}
          onClick={() => setType(value)}
        >
          {t(value || "all")}
        </button>
      ))}
    </div>
  );
}

function AssistantButton() {
  const t = useTexts(SHELL_TEXTS);
  const assistant = useAssistantPanel();
  return (
    <button
      type="button"
      className="shell-icon-btn"
      onClick={assistant.openPanel}
      aria-expanded={assistant.open}
      aria-label={t("assistant")}
      title={t("assistant")}
    >
      <Sparkles size={15} aria-hidden="true" />
    </button>
  );
}

function ThemeButton() {
  const t = useTexts(SHELL_TEXTS);
  const { isDark, toggle } = useTheme();
  const Icon = isDark ? Sun : Moon;
  const name = t(isDark ? "toLight" : "toDark");
  return (
    <button
      type="button"
      className="shell-icon-btn"
      onClick={toggle}
      aria-label={name}
      title={name}
    >
      <Icon size={15} aria-hidden="true" />
    </button>
  );
}

/** The bar above each page: the search of the journal, the assistant, the language, and the theme. */
export function ShellHeader({
  drawer,
  drawerButtonRef,
  searchRef,
}: {
  drawer: NavDrawer;
  drawerButtonRef: Ref<HTMLButtonElement>;
  searchRef: Ref<HTMLInputElement>;
}) {
  const search = useEntrySearch();
  return (
    <header className="design-view shell-header">
      {drawer.isPhone && (
        <DrawerButton drawer={drawer} buttonRef={drawerButtonRef} />
      )}
      <SearchField search={search} inputRef={searchRef} />
      <TypeChips search={search} />
      <AssistantButton />
      {/* On a phone it stands in the drawer: the header has no room for it. */}
      {!drawer.isPhone && <LanguageButton />}
      <ThemeButton />
    </header>
  );
}
