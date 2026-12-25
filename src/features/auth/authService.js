import {
  connectAuthEmulator,
  getAuth,
  onAuthStateChanged,
  sendPasswordResetEmail,
  signInWithEmailAndPassword,
  signOut,
} from "firebase/auth";
import { emulatorPorts, firebaseApp, useFirebaseEmulators } from "../../services/firebase/client.js";

const auth = getAuth(firebaseApp);

if (useFirebaseEmulators) {
  connectAuthEmulator(auth, `http://127.0.0.1:${emulatorPorts.auth}`, { disableWarnings: true });
}

export function subscribeToAuthState(onChange) {
  return onAuthStateChanged(auth, onChange);
}

export function signInWithEmail({ email, password }) {
  return signInWithEmailAndPassword(auth, email, password);
}

/** Firebase sends its own e-mail, in the language that was on screen. */
export function requestPasswordReset({ email, language }) {
  auth.languageCode = language;
  return sendPasswordResetEmail(auth, email);
}

export function signOutManager() {
  return signOut(auth);
}
