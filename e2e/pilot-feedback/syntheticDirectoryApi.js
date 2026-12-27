// Harness-only clients and properties for "Paste list": in memory, fictitious. Nothing is sent or saved.
const records = (globalThis.__syntheticDirectory = { clients: [{ id: "harbor", name: "Harbor Rentals" }], properties: [] });
const answer = () => new Promise((resolve) => setTimeout(resolve, 40));

async function add(list, input) {
  await answer();
  const record = { id: `synthetic-${list}-${records[list].length + 1}`, ...input };
  records[list].push(record);
  return record;
}
async function archive(list, { id }) {
  await answer();
  records[list] = records[list].filter((record) => record.id !== id);
}

export const getClients = async () => { await answer(); return [...records.clients]; };
export const addClient = (input) => add("clients", input);
export const addProperty = (input) => add("properties", input);
export const archiveClient = (client) => archive("clients", client);
export const archiveProperty = (property) => archive("properties", property);
