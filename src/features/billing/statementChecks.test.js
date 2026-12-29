import { expect, it } from "vitest";
import { linesToCheck } from "./statementChecks.js";

it("asks about a fixed price that is exactly the usual hourly rate, and about nothing else", () => {
  const lines = [
    { jobId: "typed-as-fixed", mode: "FIXED", baseCents: 4500 },
    { jobId: "one-hour", mode: "HOURLY", baseCents: 4500 },
    { jobId: "usual", mode: "FIXED", baseCents: 18000 },
    { jobId: "with-a-fee", mode: "FIXED", baseCents: 4500, feeCents: 2000 },
  ];
  expect(linesToCheck(lines).map(({ jobId }) => jobId)).toEqual(["typed-as-fixed", "with-a-fee"]);
});
