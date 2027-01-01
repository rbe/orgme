// id: ADR-0026
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import {
  act,
  cleanup,
  fireEvent,
  render,
  screen,
} from "@testing-library/react";
import { MemoryRouter, useLocation, useNavigate } from "react-router-dom";
import { useEntrySearch } from "./useEntrySearch.ts";

// The search of the header and the address `/timeline?q=…` say the same.

function SearchField() {
  const { text, setText, openResults } = useEntrySearch();
  const { pathname, search } = useLocation();
  const navigate = useNavigate();
  return (
    <>
      <input
        value={text}
        onChange={(e) => setText(e.target.value)}
        onKeyDown={(e) => e.key === "Enter" && openResults()}
      />
      <output>{pathname + search}</output>
      <button onClick={() => navigate("/timeline?q=%40Anna")}>mention</button>
      <button onClick={() => navigate("/todos")}>todos</button>
    </>
  );
}

function openOn(page: string) {
  render(
    <MemoryRouter initialEntries={[page]}>
      <SearchField />
    </MemoryRouter>,
  );
}
const field = () => screen.getByRole<HTMLInputElement>("textbox");
const address = () => screen.getByRole("status").textContent;
const type = (value: string) =>
  fireEvent.change(field(), { target: { value } });
const pause = () => act(() => vi.advanceTimersByTime(400));

beforeEach(() => {
  vi.useFakeTimers();
});
afterEach(() => {
  cleanup();
  vi.useRealTimers();
});

describe("the search of the header", () => {
  it.each(["", "Bericht"])(
    "shows the results of a clicked mention after „%s“ in the field",
    (typed) => {
      openOn("/timeline");
      if (typed) type(typed);
      fireEvent.click(screen.getByText("mention"));
      pause();
      expect(address()).toBe("/timeline?q=%40Anna");
      expect(field().value).toBe("@Anna");
    },
  );

  it("opens the results while the owner types on a page with entries", () => {
    openOn("/today");
    type("Be");
    expect(address()).toBe("/today");
    pause();
    expect(address()).toBe("/timeline?q=Be");
    type("Ber");
    pause();
    expect(address()).toBe("/timeline?q=Ber");
    type("");
    expect(address()).toBe("/timeline");
  });

  it("opens the results on another page only with Enter", () => {
    openOn("/invoices");
    type("Miete");
    pause();
    expect(address()).toBe("/invoices");
    fireEvent.keyDown(field(), { key: "Enter" });
    expect(address()).toBe("/timeline?q=Miete");
  });

  it("ends with the way to another page", () => {
    openOn("/timeline?q=Miete");
    expect(field().value).toBe("Miete");
    fireEvent.click(screen.getByText("todos"));
    pause();
    expect(address()).toBe("/todos");
    expect(field().value).toBe("");
  });
});
