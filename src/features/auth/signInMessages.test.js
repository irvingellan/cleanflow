import { describe, expect, it } from "vitest";
import { greetingKey, resetErrorKey, signInErrorKey } from "./signInMessages.js";

describe("greeting", () => {
  it.each([
    [5, "auth.goodMorning"], [11, "auth.goodMorning"],
    [12, "auth.goodAfternoon"], [17, "auth.goodAfternoon"],
    [18, "auth.goodEvening"], [23, "auth.goodEvening"], [0, "auth.goodEvening"], [4, "auth.goodEvening"],
  ])("at %i h says %s", (hour, key) => {
    expect(greetingKey(new Date(2026, 11, 24, hour, 30))).toBe(key);
  });
});

describe("sign-in errors", () => {
  it.each([
    "auth/invalid-credential", "auth/invalid-login-credentials", "auth/wrong-password", "auth/user-not-found",
  ])("%s never tells which of the two was wrong", (code) => {
    expect(signInErrorKey({ code })).toBe("auth.wrongCredentials");
  });

  it.each([
    ["auth/invalid-email", "auth.invalidEmail"],
    ["auth/too-many-requests", "auth.tooManyAttempts"],
    ["auth/user-disabled", "auth.accountDisabled"],
    ["auth/network-request-failed", "auth.managerAccessOffline"],
    ["auth/internal-error", "auth.signInError"],
  ])("%s has its own sentence", (code, key) => {
    expect(signInErrorKey({ code })).toBe(key);
  });

  it("blames the connection when the browser is offline, whatever the code", () => {
    expect(signInErrorKey({ code: "auth/internal-error" }, false)).toBe("auth.managerAccessOffline");
  });

  it("survives an error with no code", () => {
    expect(signInErrorKey(undefined)).toBe("auth.signInError");
  });
});

describe("new password errors", () => {
  it("does not reveal that an account does not exist", () => {
    expect(resetErrorKey({ code: "auth/user-not-found" })).toBeNull();
  });

  it.each([
    ["auth/invalid-email", "auth.invalidEmail"],
    ["auth/missing-email", "auth.invalidEmail"],
    ["auth/too-many-requests", "auth.tooManyResets"],
    ["auth/network-request-failed", "auth.managerAccessOffline"],
    ["auth/internal-error", "auth.resetError"],
  ])("%s has its own sentence", (code, key) => {
    expect(resetErrorKey({ code })).toBe(key);
  });
});
