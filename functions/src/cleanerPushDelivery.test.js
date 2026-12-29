import { expect, it } from "vitest";
import { cleanerFcmMessage } from "./cleanerPushDelivery.js";

it("marks a pay question without amounts", () => {
  const message = cleanerFcmMessage({ data: () => ({ language: "en" }) }, "event", null, "PAY_QUESTION");
  expect(message.data.noticeType).toBe("PAY_QUESTION");
  expect(message.data).not.toHaveProperty("amountCents");
});
