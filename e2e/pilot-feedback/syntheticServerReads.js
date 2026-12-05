// Harness-only replacement for src/services/firebase/serverReads.js.
// Server reads are unavailable here: callers get the same rejection a failed
// read gives in the app, so screens show their "unavailable" state.
const unavailable = () => Promise.reject(Object.assign(new Error("Server reads are unavailable in the synthetic harness."), { code: "unavailable" }));

export function serverFirestore() {
  throw Object.assign(new Error("Server reads are unavailable in the synthetic harness."), { code: "unavailable" });
}
export const getServerRecordsById = unavailable;
export const getServerCollection = unavailable;

export function withReadDeadline(promise, milliseconds = 15_000) {
  let timer;
  const deadline = new Promise((_, reject) => {
    timer = setTimeout(() => reject(Object.assign(new Error("read-deadline"), { code: "deadline-exceeded" })), milliseconds);
  });
  return Promise.race([promise, deadline]).finally(() => clearTimeout(timer));
}
