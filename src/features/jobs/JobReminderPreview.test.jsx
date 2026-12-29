import { render, screen } from "@testing-library/react";
import { expect, it, vi } from "vitest";
import { JobReminderPreview } from "./JobReminderPreview.jsx";
import messages from "../../i18n/messages/01-core.js";

it("shows confirmation and automatic reminder times together", () => {
  const job = {
    cleanerReminders: { a: { scheduleRevision: 0, automatic: true, sentAt: 100000 } },
    visitConfirmations: { a: { scheduleRevision: 0, confirmedAt: 200000 } },
  };
  const translate = (key, params) => messages.en[key]?.replace("{time}", params?.time);
  render(<JobReminderPreview job={job} cleanerLanguageLabelFor={() => "English"} translate={translate} language="en" sensitivePropertyDetails={[]}
    reminderPreview={{ cleanerId: "a" }} reminderCleanerStillAssigned onMarkReminderSent={vi.fn()} />);
  expect(screen.getByTestId("reminder-log")).toHaveTextContent(/Confirmed .+Reminded by the app/);
});
