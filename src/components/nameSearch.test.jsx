import { render, screen } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { afterEach, describe, expect, it, vi } from "vitest";
import { nameSearchProps } from "./nameSearch.js";

function renderSearch(onSubmit = vi.fn((event) => event.preventDefault())) {
  render(
    <form onSubmit={onSubmit}>
      <input {...nameSearchProps} aria-label="Search" defaultValue="" />
      <button type="submit">Send</button>
    </form>,
  );
  return { onSubmit, search: screen.getByRole("searchbox", { name: "Search" }) };
}

const pointer = (canHover) => vi.stubGlobal("matchMedia", (query) => ({ matches: query === "(hover: none)" ? !canHover : false }));

afterEach(() => vi.unstubAllGlobals());

describe("nameSearchProps", () => {
  it("never submits the form around the search", async () => {
    pointer(true);
    const { onSubmit, search } = renderSearch();
    await userEvent.type(search, "Ana{Enter}");
    expect(search).toHaveValue("Ana");
    expect(onSubmit).not.toHaveBeenCalled();
  });

  it("puts the phone keyboard away, so the results behind it show", async () => {
    pointer(false);
    const { search } = renderSearch();
    await userEvent.type(search, "Ana{Enter}");
    expect(search).not.toHaveFocus();
  });

  it("keeps the cursor in the search on a computer", async () => {
    pointer(true);
    const { search } = renderSearch();
    await userEvent.type(search, "Ana{Enter}");
    expect(search).toHaveFocus();
  });

  it("leaves names as they were typed", () => {
    const { search } = renderSearch();
    expect(search).toHaveAttribute("autocorrect", "off");
    expect(search).toHaveAttribute("autocapitalize", "none");
    expect(search).toHaveAttribute("spellcheck", "false");
    expect(search).toHaveAttribute("enterkeyhint", "search");
  });
});
