import { describe, expect, it } from "vitest";
import { isAdminPushNotificationJob } from "@/data/admin-push-notification-queue.server";

describe("Android push Queue job validation", () => {
  it("accepts fanout jobs with a bounded notification id", () => {
    expect(isAdminPushNotificationJob({
      type: "admin_notification_push_fanout",
      notificationId: "notification-123",
    })).toBe(true);
  });

  it("accepts per-device delivery jobs only with a SHA-256 token fingerprint", () => {
    expect(isAdminPushNotificationJob({
      type: "admin_notification_push_delivery",
      notificationId: "notification-123",
      tokenHash: "a".repeat(64),
    })).toBe(true);
    expect(isAdminPushNotificationJob({
      type: "admin_notification_push_delivery",
      notificationId: "notification-123",
      tokenHash: "raw-fcm-token",
    })).toBe(false);
  });

  it("rejects malformed or unknown jobs", () => {
    expect(isAdminPushNotificationJob({ type: "admin_notification_push_fanout", notificationId: "../bad" })).toBe(false);
    expect(isAdminPushNotificationJob({ type: "admin_notification_push_delivery", notificationId: "ok", tokenHash: "g".repeat(64) })).toBe(false);
    expect(isAdminPushNotificationJob({ type: "untrusted", notificationId: "ok" })).toBe(false);
  });
});
