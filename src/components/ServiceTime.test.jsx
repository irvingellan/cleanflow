import { render } from "@testing-library/react";
import { describe, expect, it } from "vitest";
import { ServiceTime } from "./ServiceTime.jsx";

describe("a service time in a narrow column", () => {
  it.each([
    ["en", "13:30", "1:30 PM", "PM"],
    ["es", "09:00", "9:00 a.m.", "a.m."],
    ["pt", "13:30", "13:30", null],
  ])("reads whole in %s and sets AM or PM apart from the numbers", (language, value, text, period) => {
    const { container } = render(<ServiceTime value={value} language={language} />);
    expect(container.textContent).toBe(text);
    expect(container.querySelector("small")?.textContent ?? null).toBe(period);
  });

  it("keeps an old record's time as it was typed", () => {
    expect(render(<ServiceTime value="noon" language="en" />).container.textContent).toBe("noon");
  });

  it("writes nothing for a service without a time", () => {
    const { container } = render(<><ServiceTime value="" language="en" /><ServiceTime value={undefined} language="pt" /></>);
    expect(container).toBeEmptyDOMElement();
  });
});
