import { getAuth, signInWithCustomToken } from "firebase/auth";
import { firebaseApp } from "../../services/firebase/app.js";

/**
 * The public demo: a throwaway manager account for this visit only, created by
 * the server. The manager app's own Auth instance (getAuth returns the same one,
 * already connected to the emulator in local builds) holds the session.
 */
export async function signInAsDemoVisitor() {
  const [{ httpsCallable }, { functions }] = await Promise.all([
    import("firebase/functions"), import("../../services/firebase/functionsClient.js")]);
  const { data } = await httpsCallable(functions, "startDemoVisit")({});
  return signInWithCustomToken(getAuth(firebaseApp), data.token);
}
