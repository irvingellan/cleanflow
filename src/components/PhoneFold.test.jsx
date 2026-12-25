import { fireEvent, render, screen } from "@testing-library/react";
import { expect, it } from "vitest";
import { PhoneFold } from "./PhoneFold.jsx";

it("keeps its fields behind one button and says whether they are open", () => {
  render(<PhoneFold label="Choose dates"><label>From<input /></label></PhoneFold>);
  const toggle = screen.getByRole("button", { name: "Choose dates" });
  const body = screen.getByLabelText("From").closest(".phone-fold__body");

  expect(toggle).toHaveAttribute("aria-expanded", "false");
  expect(toggle).toHaveAttribute("aria-controls", body.id);
  expect(body).not.toHaveAttribute("data-open");

  fireEvent.click(toggle);
  expect(toggle).toHaveAttribute("aria-expanded", "true");
  expect(body).toHaveAttribute("data-open");
});

it("can keep the button on every screen, for fields few people need", () => {
  const { rerender } = render(<PhoneFold label="Choose dates"><label>From<input /></label></PhoneFold>);
  expect(screen.getByRole("button", { name: "Choose dates" })).not.toHaveClass("phone-fold__toggle--always");

  rerender(<PhoneFold label="Choose dates" always><label>From<input /></label></PhoneFold>);
  expect(screen.getByRole("button", { name: "Choose dates" })).toHaveClass("phone-fold__toggle--always");
  expect(screen.getByLabelText("From").closest(".phone-fold__body")).toHaveClass("phone-fold__body--always");
});
