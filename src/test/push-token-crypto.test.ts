import { describe, expect, it } from "vitest";
import { decryptPushToken, encryptPushToken, hashPushToken } from "@/data/push-token-crypto.server";

describe("Android push token protection", () => {
  it("encrypts tokens and decrypts them only with the same server secret", async () => {
    const token = "fcm-registration-token-" + "A".repeat(80);
    const secret = "YUME_AUTH_SESSION_SECRET_TEST_VALUE_LONG_ENOUGH_123456";
    const encrypted = await encryptPushToken(token, secret);
    expect(encrypted).not.toContain(token);
    expect(await decryptPushToken(encrypted, secret)).toBe(token);
    await expect(decryptPushToken(encrypted, secret + "-rotated")).rejects.toBeTruthy();
  });

  it("creates a stable SHA-256 token fingerprint without storing the raw token", async () => {
    const token = "fcm-registration-token-" + "B".repeat(80);
    const first = await hashPushToken(token);
    expect(first).toMatch(/^[a-f0-9]{64}$/);
    expect(await hashPushToken(token)).toBe(first);
    expect(await hashPushToken(token + "x")).not.toBe(first);
  });
});
