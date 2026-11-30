import { fireEvent, render, screen, waitFor } from "@testing-library/react";
import { beforeEach, expect, it, vi } from "vitest";
import { TranslationProvider } from "../../i18n/translations.js";
import { SameHouseNotice } from "./SameHouseNotice.jsx";

const mocks = vi.hoisted(() => ({ getJobs: vi.fn() }));
vi.mock("./jobService.js", () => ({ getJobs: mocks.getJobs }));

const date = "2027-03-10";
const other = {
  id: "other", schemaVersion: 2, propertyId: "house-a", scheduledDate: date, scheduledStart: "11:00",
  operationalStatus: "ASSIGNED", assignedCleanerIds: ["cleaner-a"],
};
const element = (props) => (
  <TranslationProvider>
    <SameHouseNotice jobId="current" propertyId="house-a" scheduledDate={date} {...props} />
  </TranslationProvider>
);

beforeEach(() => { mocks.getJobs.mockReset(); });

it("lists only other open services of the house and opens one", async () => {
  mocks.getJobs.mockResolvedValue({
    jobs: [other, { ...other, id: "current" }, { ...other, id: "elsewhere", propertyId: "house-b" }], hasMore: false,
  });
  const onOpenJob = vi.fn();
  render(element({ onOpenJob, cleanerNamesById: { "cleaner-a": "Example cleaner" } }));
  expect(await screen.findByText(/^1 other open service at this house on/)).toBeVisible();
  expect(screen.getByText("11:00 AM · Assigned · Example cleaner")).toBeVisible();
  expect(mocks.getJobs).toHaveBeenCalledExactlyOnceWith({ status: "open", date });
  fireEvent.click(screen.getByRole("button", { name: /^View service/ }));
  expect(onOpenJob).toHaveBeenCalledExactlyOnceWith(other);
});

it("has no links in a form and stays silent without another service", async () => {
  mocks.getJobs.mockResolvedValue({ jobs: [other], hasMore: false });
  const { rerender } = render(element({ jobId: null }));
  expect(await screen.findByText(/^1 other open service/)).toBeVisible();
  expect(screen.queryByRole("button")).not.toBeInTheDocument();

  rerender(element({ propertyId: "house-c" }));
  await waitFor(() => expect(mocks.getJobs).toHaveBeenCalledTimes(2));
  await waitFor(() => expect(screen.queryByRole("status")).not.toBeInTheDocument());
});

it("does not read without a house and a day, and says when it cannot check", async () => {
  const { rerender } = render(element({ scheduledDate: "" }));
  expect(mocks.getJobs).not.toHaveBeenCalled();
  mocks.getJobs.mockRejectedValue(new Error("offline"));
  rerender(element());
  expect(await screen.findByText(/could not be fully checked/)).toBeVisible();
});

it("ignores an answer for a day that is no longer selected", async () => {
  let resolveFirst;
  mocks.getJobs.mockReturnValueOnce(new Promise((resolve) => { resolveFirst = resolve; }))
    .mockResolvedValueOnce({ jobs: [], hasMore: false });
  const { rerender } = render(element());
  rerender(element({ scheduledDate: "2027-03-11" }));
  resolveFirst({ jobs: [other], hasMore: false });
  await waitFor(() => expect(mocks.getJobs).toHaveBeenCalledTimes(2));
  expect(screen.queryByText(/other open service/)).not.toBeInTheDocument();
});
