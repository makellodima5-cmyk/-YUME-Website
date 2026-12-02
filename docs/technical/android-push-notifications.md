# Android push notifications

Android admin notifications are an additional delivery channel. The existing admin form, in-app notification records, and Telegram delivery flow remain unchanged.

## Cloudflare Queue

Create the dedicated push queue and its dead-letter queue once:

```sh
bunx wrangler@4 queues create yume-android-push-tasks
bunx wrangler@4 queues create yume-android-push-tasks-dlq
```

The push queue is separate from `yume-web-tasks`, so Android fanout cannot fill the queue used by the existing Telegram and episode-notification deliveries.

## Cloudflare secrets

Create one random encryption secret of at least 32 characters and set the exact same value on both Workers:

- `yume-website` (`wrangler.jsonc`) encrypts FCM device tokens at registration.
- `yume-web-queue-consumer` (`wrangler.queue.jsonc`) decrypts tokens immediately before sending.

Set it with:

```sh
wrangler secret put YUME_PUSH_TOKEN_ENCRYPTION_KEY --config wrangler.jsonc
wrangler secret put YUME_PUSH_TOKEN_ENCRYPTION_KEY --config wrangler.queue.jsonc
```

Enable the Firebase Cloud Messaging API in the matching Google Cloud project. Create a service-account JSON key with permission to send FCM messages, then set it only on the Queue Worker:

```sh
wrangler secret put FCM_SERVICE_ACCOUNT_JSON --config wrangler.queue.jsonc
```

Paste the raw JSON key when prompted. Do not commit the key to the repository. The Firebase project in the service-account JSON must match the Firebase Android app configuration.

## Database

Apply `migrations-clean/0016_yubera_android_push_notifications.sql` to the production `yumedb` database before registering devices. It creates the encrypted device registry, push outbox, and per-device delivery records.

The admin notification handler treats this migration as optional until applied: if the new tables are missing, the current in-app and Telegram notification flow still succeeds. The Android registration endpoint remains unavailable until the migration is applied.

## Delivery flow

1. An authenticated Android app registers its FCM token through `POST /api/notifications/push-device`.
2. The token is fingerprinted for deduplication and encrypted before it is stored in D1.
3. Admin publication writes an additional push outbox row and enqueues a fanout job.
4. The Queue Worker sends data-only high-priority FCM messages and retries transient failures.
5. FCM `UNREGISTERED` responses revoke stale device tokens. Android logout removes the current device registration.

The push delivery worker does not change Telegram recipients or the existing in-app notification presentation.
