import { render, screen } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { expect, it, vi } from "vitest";
import { TranslationProvider } from "../i18n/translations.js";
import { CleanerDirectory } from "../features/cleaners/CleanerDirectory.jsx";
import { ClientDirectory } from "../features/clients/ClientDirectory.jsx";
import { createJobListFilters } from "../features/jobs/jobListFilters.js";
import { JobsPage } from "../features/jobs/JobsPage.jsx";
import { PropertyDirectory } from "../features/properties/PropertyDirectory.jsx";

const record = { id: "a", name: "Example", propertyName: "Example", active: true, operationalStatus: "ASSIGNED" };

const lists = [
  ["services", "Unable to load jobs.", (items, props) => (
    <JobsPage
      jobs={items} filters={createJobListFilters()} cleaners={[]} properties={[]} hasMore={false} isLoadingMore={false}
      onFiltersChange={vi.fn()} onClearFilters={vi.fn()} onLoadMore={vi.fn()} loadPhotoCounts={vi.fn().mockResolvedValue({})} {...props}
    />
  )],
  ["cleaners", "Unable to load cleaners.", (items, props) => <CleanerDirectory cleaners={items} {...props} />],
  ["clients", "Unable to load clients.", (items, props) => <ClientDirectory clients={items} {...props} />],
  ["properties", "Unable to load properties.", (items, props) => <PropertyDirectory properties={items} {...props} />],
];

function renderList(list, items, onRetry) {
  render(
    <TranslationProvider>
      {list(items, { isLoading: false, hasError: true, onRetry, onSelect: vi.fn(), onCreate: vi.fn() })}
    </TranslationProvider>,
  );
}

it.each(lists)("%s already on screen stay there when the refresh fails", async (_name, error, list) => {
  const onRetry = vi.fn();
  renderList(list, [record], onRetry);

  expect(screen.getByRole("button", { name: /Example/ })).toBeVisible();
  expect(screen.getByRole("alert")).toHaveTextContent("Unable to refresh. This is the last information loaded.");
  expect(screen.queryByText(error)).not.toBeInTheDocument();
  await userEvent.click(screen.getByRole("button", { name: "Retry" }));
  expect(onRetry).toHaveBeenCalledOnce();
});

it.each(lists)("%s that never loaded say so and offer to try again", async (_name, error, list) => {
  const onRetry = vi.fn();
  renderList(list, [], onRetry);

  expect(screen.getByRole("alert")).toHaveTextContent(error);
  expect(screen.getByRole("heading", { level: 2 })).toBeVisible();
  await userEvent.click(screen.getByRole("button", { name: "Retry" }));
  expect(onRetry).toHaveBeenCalledOnce();
});
