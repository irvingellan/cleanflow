import { render, screen } from "@testing-library/react";
import { expect, it } from "vitest";
import { LoadingList } from "./LoadingList.jsx";

it("shows the shape of the rows to come and says once that it is loading", () => {
  render(<LoadingList message="Loading services…" rows={3} />);
  const status = screen.getByRole("status");
  expect(status).toHaveTextContent(/^Loading services…$/);
  expect([...status.querySelectorAll(".cf-skeleton-row")].map((row) => row.getAttribute("aria-hidden"))).toEqual(["true", "true", "true"]);
});
