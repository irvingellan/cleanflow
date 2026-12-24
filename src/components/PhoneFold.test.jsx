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
