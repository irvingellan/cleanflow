import {
  addDoc,
  collection,
  deleteField,
  doc,
  serverTimestamp,
  updateDoc,
} from "firebase/firestore";
import {
  collection as serverCollection, doc as serverDoc, getDoc as getServerDoc, getDocs as getServerDocs,
  query as serverQuery, where as serverWhere,
} from "firebase/firestore/lite";
import { db } from "../../services/firebase/client.js";
import {
  getServerCollection, getServerRecordsById, serverFirestore, withReadDeadline,
} from "../../services/firebase/serverReads.js";
import {
  buildDataProvenanceUpdate,
  withNormalizedDataProvenance,
} from "../../lib/dataProvenance.js";
import { buildArchiveUpdate, buildRestoreUpdate, filterArchivedRecords } from "../../lib/archiveState.js";

const organizationId = "cleanflow-demo";

function clientsCollection() {
  return collection(db, "organizations", organizationId, "clients");
}

function clientDocument(clientId) {
  return doc(db, "organizations", organizationId, "clients", clientId);
}

// One-shot server read with a deadline: a full-SDK read on a stalled realtime
// channel (seen on iPhone Safari) could hold the screen for 30 s or more.
export async function getClients({ includeArchived = false } = {}) {
  const documents = await withReadDeadline(getServerCollection(organizationId, "clients"));

  return filterArchivedRecords(documents.map((clientDocument) => withNormalizedDataProvenance({
    ...clientDocument.data(),
    id: clientDocument.id,
  })), includeArchived);
}

/** One document-ID batch for read-only service reconciliation. */
export async function getClientSummariesById(ids) {
  const records = await getServerRecordsById(organizationId, "clients", ids);
  return records.map((row) => {
    const { name } = row.data();
    return { id: row.id, name };
  });
}

/** Name, contact and payment day of one client, for what the manager sends from their own apps. */
export async function getClientContact(clientId) {
  if (typeof clientId !== "string" || !clientId) return null;
  const snapshot = await withReadDeadline(getServerDoc(
    serverDoc(serverFirestore(), "organizations", organizationId, "clients", clientId),
  ));
  if (!snapshot.exists()) return null;
  const data = snapshot.data();
  const text = (value) => (typeof value === "string" ? value.trim() : "");
  const { paymentWeekday } = data; // 0 is Sunday
  return {
    name: text(data.name), email: text(data.email), phone: text(data.phone), whatsapp: text(data.whatsapp),
    paymentWeekday: Number.isInteger(paymentWeekday) && paymentWeekday >= 0 && paymentWeekday <= 6 ? paymentWeekday : null,
  };
}

export async function getActiveClients() {
  const snapshot = await withReadDeadline(getServerDocs(serverQuery(
    serverCollection(serverFirestore(), "organizations", organizationId, "clients"),
    serverWhere("active", "==", true),
  )));

  return filterArchivedRecords(snapshot.docs.map((clientDocument) => withNormalizedDataProvenance({
    ...clientDocument.data(),
    id: clientDocument.id,
  })));
}

export async function createClient({
  name,
  email,
  phone,
  whatsapp,
  preferredCommunicationChannel,
  notes,
  active,
}) {
  const client = {
    organizationId,
    name,
    active,
    createdAt: serverTimestamp(),
    updatedAt: serverTimestamp(),
    dataProvenance: "REAL",
  };

  addOptionalClientFields(client, {
    email,
    phone,
    whatsapp,
    preferredCommunicationChannel,
    notes,
  });

  const reference = await addDoc(clientsCollection(), client);

  return { id: reference.id, ...client };
}

export async function updateClient(clientId, {
  name,
  email,
  phone,
  whatsapp,
  preferredCommunicationChannel,
  notes,
}) {
  const update = {
    name,
    updatedAt: serverTimestamp(),
  };

  for (const [field, value] of Object.entries({
    email,
    phone,
    whatsapp,
    preferredCommunicationChannel,
    notes,
  })) {
    update[field] = value === undefined ? deleteField() : value;
  }

  await updateDoc(clientDocument(clientId), update);

  return {
    id: clientId,
    name,
    email,
    phone,
    whatsapp,
    preferredCommunicationChannel,
    notes,
  };
}

export async function updateClientDataProvenance(clientId, dataProvenance, actorUid) {
  await updateDoc(
    clientDocument(clientId),
    buildDataProvenanceUpdate(dataProvenance, actorUid, serverTimestamp()),
  );

  return { id: clientId, dataProvenance };
}

export async function archiveClient(clientId, actorUid) {
  await updateDoc(clientDocument(clientId), buildArchiveUpdate(actorUid, serverTimestamp()));
  return { id: clientId, archivedAt: true };
}

export async function restoreClient(clientId, actorUid) {
  await updateDoc(clientDocument(clientId), buildRestoreUpdate(actorUid, serverTimestamp()));
  return { id: clientId, archivedAt: null };
}

function addOptionalClientFields(client, fields) {
  for (const [field, value] of Object.entries(fields)) {
    if (value !== undefined) {
      client[field] = value;
    }
  }
}
