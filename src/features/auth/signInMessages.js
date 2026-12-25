/** Which sentence greets the person, by the hour on their own clock. */
export function greetingKey(now = new Date()) {
  const hour = now.getHours();
  if (hour >= 5 && hour < 12) return "auth.goodMorning";
  return hour >= 12 && hour < 18 ? "auth.goodAfternoon" : "auth.goodEvening";
}

const isOffline = (code, online) => !online || code === "auth/network-request-failed";

/** One sentence per problem. A wrong password and an unknown e-mail read the same on purpose. */
export function signInErrorKey(error, online = true) {
  const code = error?.code;
  if (isOffline(code, online)) return "auth.managerAccessOffline";
  return {
    "auth/invalid-credential": "auth.wrongCredentials",
    "auth/invalid-login-credentials": "auth.wrongCredentials",
    "auth/wrong-password": "auth.wrongCredentials",
    "auth/user-not-found": "auth.wrongCredentials",
    "auth/invalid-email": "auth.invalidEmail",
    "auth/too-many-requests": "auth.tooManyAttempts",
    "auth/user-disabled": "auth.accountDisabled",
  }[code] || "auth.signInError";
}

/** `null` means "say it was sent": an unknown e-mail must not be told apart from a known one. */
export function resetErrorKey(error, online = true) {
  const code = error?.code;
  if (code === "auth/user-not-found") return null;
  if (isOffline(code, online)) return "auth.managerAccessOffline";
  return {
    "auth/invalid-email": "auth.invalidEmail",
    "auth/missing-email": "auth.invalidEmail",
    "auth/too-many-requests": "auth.tooManyResets",
  }[code] || "auth.resetError";
}
