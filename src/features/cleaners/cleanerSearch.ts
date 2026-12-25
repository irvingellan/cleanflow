export function normalizeCleanerSearchText(value: unknown): string {
  return typeof value === "string"
    ? value.normalize("NFD").replace(/\p{M}/gu, "").toLowerCase().trim()
    : "";
}

export function filterCleanersByName<Cleaner extends { name?: unknown } | null | undefined>(
  cleaners: Cleaner[],
  query: unknown,
): Cleaner[] {
  const normalizedQuery = normalizeCleanerSearchText(query);
  if (!normalizedQuery) return cleaners;
  return cleaners.filter((cleaner) =>
    normalizeCleanerSearchText(cleaner?.name).includes(normalizedQuery),
  );
}
