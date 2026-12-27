import { optionalPrice, optionalText } from "../properties/propertyForm.js";
import { wordsOf } from "../schedule-paste/houseMatcher.js";
import { foldText } from "../schedule-paste/scheduleTextScan.js";

/** One name, however it is written: "HARBOR  rentals." is "Harbor Rentals". */
export const nameKey = (name) => foldText(name).match(/[\p{L}\d]+/gu)?.join(" ") ?? "";

/** What is compared of a property, read once: a long list is compared with every registered one at every change. */
const signatureOf = ({ name, address, clientName }) => ({
  name: nameKey(name), address: address ? wordsOf(foldText(address)).map(({ word }) => word) : [], client: clientName ? nameKey(clientName) : "",
});

/** The same street, also when only one of them says the city. */
function isSameAddress(first, second) {
  const [short, long] = first.length <= second.length ? [first, second] : [second, first];
  return short.length >= 2 && short.every((word, index) => word === long[index]);
}

function isSameProperty(first, second) {
  if (first.name !== second.name) return false;
  if (first.address.length && second.address.length) return isSameAddress(first.address, second.address);
  return !first.client || !second.client || first.client === second.client;
}

function findExisting(row, registered) {
  const find = (test) => registered.find(({ signature }) => test(signature))?.property;
  const same = find((other) => isSameProperty(row, other));
  if (same) return { status: "registered", existing: same };
  const near = find((other) => isSameAddress(row.address, other.address));
  if (near) return { note: "sameAddress", existing: near };
  const named = find((other) => other.name === row.name);
  return named ? { note: "sameName", existing: named } : { existing: null };
}

/**
 * What will happen to each row of the list: created, already registered, waiting for an answer or worth a look.
 * `ownerName` answers "whose are these?" for the rows that do not say it. `edits` holds what the manager corrected, by row.
 */
export function reviewProperties({ rows, properties, clients, edits, ownerName }) {
  const registered = properties.filter((property) => !property.archivedAt).map((property) => ({ property, signature: signatureOf(property) }));
  const known = new Map([...clients].reverse().map((client) => [nameKey(client.name), client]));
  const earlier = [];

  return rows.map((read) => {
    const { isSelected: mark, client: editedClient, ...edited } = edits[read.key] ?? {};
    const row = { ...read, ...edited };
    const written = (editedClient ?? (read.client || ownerName)).trim();
    const client = known.get(nameKey(written)) ?? null;
    row.clientName = client?.name ?? written;

    const signature = signatureOf(row);
    const { status: found, note, existing } = findExisting(signature, registered);
    const isRepeated = !found && earlier.some((other) => isSameProperty(signature, other));
    earlier.push(signature);
    const question = found ? null
      : !row.name.trim() ? "name" : !nameKey(row.clientName) ? "client" : [row.clientPrice, row.cleanerPrice].some((price) => optionalPrice(price) === null) ? "price" : null;
    const hints = [
      note, isRepeated && "repeated",
      // Once an amount is written by hand there is nothing missing.
      read.hasUnreadPrice && edited.clientPrice === undefined && edited.cleanerPrice === undefined && "unreadPrice",
    ].filter(Boolean);
    const status = found ?? (question ? "question" : note || isRepeated ? "check" : "ready");
    const canCreate = status === "ready" || status === "check";
    return {
      ...row, clientId: client?.id ?? null, isNewClient: !client && Boolean(nameKey(row.clientName)), existing, question, hints, status, canCreate,
      isSelected: canCreate && (mark ?? status === "ready"),
      // One answer for the whole list covers these.
      isOwnerAsked: !found && !read.client && !editedClient,
    };
  });
}

/** The clients to register before these properties, each one once. */
export function newClientsOf(rows) {
  const found = new Map();
  for (const { isNewClient, clientName, phone, email } of rows) {
    if (!isNewClient) continue;
    const key = nameKey(clientName);
    const client = found.get(key) ?? { key, name: clientName, phone: "", email: "" };
    found.set(key, { ...client, phone: client.phone || phone, email: client.email || email });
  }
  return [...found.values()];
}

export function toPropertyInput(row, client) {
  return {
    name: row.name.trim(), clientId: client.id, clientName: client.name, address: optionalText(row.address),
    defaultClientPrice: optionalPrice(row.clientPrice), defaultCleanerPrice: optionalPrice(row.cleanerPrice),
    keyCodeInfo: optionalText(row.code), additionalNotes: optionalText(row.notes), active: true,
  };
}
