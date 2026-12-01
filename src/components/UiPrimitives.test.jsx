import { render, screen, within } from "@testing-library/react";
import { describe, expect, it } from "vitest";
import { FormGroup } from "./UiPrimitives.jsx";

describe("FormGroup", () => {
  it("names each group of fields by its own title", () => {
    render(<>
      <FormGroup title="Date and time" isPair><label>Date<input /></label></FormGroup>
      <FormGroup title="Amounts"><label>Price<input /></label></FormGroup>
    </>);

    const dates = screen.getByRole("group", { name: "Date and time" });
    const amounts = screen.getByRole("group", { name: "Amounts" });
    expect(within(dates).getByLabelText("Date")).toBeVisible();
    expect(within(dates).queryByLabelText("Price")).not.toBeInTheDocument();
    expect(within(amounts).getByRole("heading", { name: "Amounts" })).toBeVisible();
    // Safari draws a fieldset legend on the card border.
    expect(document.querySelector("fieldset, legend")).toBeNull();
  });
});
