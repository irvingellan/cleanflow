import { fireEvent, render, screen } from "@testing-library/react";
import { readFileSync } from "node:fs";
import { expect, it, vi } from "vitest";
import { MoneyInput } from "./MoneyInput.jsx";

it("is a decimal field that keeps the name of its label and passes everything else on", () => {
  const onChange = vi.fn();
  render(<label>New amount<MoneyInput name="price" value="45.5" min="0.01" disabled={false} onChange={onChange} /></label>);
  const field = screen.getByLabelText("New amount");
  expect(field).toHaveValue(45.5);
  expect(field).toHaveAttribute("inputmode", "decimal");
  expect(field).toHaveAttribute("step", "0.01");
  expect(field).toHaveAttribute("min", "0.01");
  expect(field).toHaveAttribute("name", "price");
  fireEvent.change(field, { target: { value: "60" } });
  expect(onChange).toHaveBeenCalledOnce();
});

it("can be a text field, for the forms that also accept a comma", () => {
  render(<label>Amount<MoneyInput type="text" value="45,5" onChange={() => {}} /></label>);
  expect(screen.getByLabelText("Amount")).toHaveValue("45,5");
});

it("draws the sign in front of the number, and leaves it out of what is read aloud", () => {
  const css = readFileSync("src/components/moneyInput.css", "utf8");
  expect(css).toMatch(/\.money-input::before\s*\{[^}]*content: "\$" \/ ""/);
});

it("lets go of the field when the page scrolls, so the wheel never changes the amount", () => {
  render(<label>Price<MoneyInput defaultValue="25" /></label>);
  const field = screen.getByLabelText("Price");
  field.focus();
  fireEvent.wheel(field, { deltaY: 100 });
  expect(field).not.toHaveFocus();
  expect(field).toHaveValue(25);
});

// Chrome steps a focused number field with the wheel: $25.00 becomes $24.98 while the page seems to scroll.
it("no number field on any screen can change with the wheel", () => {
  const sources = import.meta.glob("../**/*.jsx", { query: "?raw", import: "default", eager: true });
  const fields = Object.entries(sources).filter(([path]) => !path.includes(".test."))
    .flatMap(([path, code]) => (code.match(/<input type="number"[^]*?\/>/g) || []).map((tag) => ({ path, tag })));
  expect(fields).toHaveLength(4);
  expect(fields.filter(({ tag }) => !tag.includes("onWheel={leaveOnScroll}")).map(({ path }) => path)).toEqual([]);
});
