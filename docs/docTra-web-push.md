# DocTra web push for incoming Prime-Transfer bookings

- Add DocTra to the iOS/iPadOS Home Screen as a web app, sign in, open Settings and choose Enable notifications. Grant the OS prompt. Test notification exercises the registered device only.
- Browser support is detected; on iPhone web push requires a Home Screen app (iOS 16.4+). Permission is per installation; repeat on each desired device.
- Server configuration: `WEB_PUSH_PUBLIC_KEY`, `WEB_PUSH_PRIVATE_KEY`, `WEB_PUSH_SUBJECT` (contact email or HTTPS URL). Stable VAPID keypair; do not rotate on redeploy. Store private key only on Render. No third-party paid notification platform is required.
- Existing import transaction inserts one delivery per active owner session/device per Prime-Transfer booking, including round trips; replay does not enqueue a second notification. Browser notification tag identifies the booking. Payload intentionally excludes client details. Session revocation deletes its subscriptions and delivery jobs.
- Jobs retry transient errors with backoff; expired endpoints are removed. A push-service 2xx means accepted, not a guarantee of display on a physical device. No order has to be created to test the device.
- Render free web service can sleep: a new Prime import wakes it, and jobs not completed before sleep resume at the next wake. No artificial keep-alive or paid plan change.
- Tests: package unit tests cover Web Push encryption, host validation and source booking idempotency; isolated PostgreSQL integration test verifies owner-only enqueue, round trip one notification, replay, retry lease and logout cascade. Run the latter only against a fresh local synthetic database using the test's explicit guarded URL.

## Notification preferences

Open Settings → Notifications. Use the three checkboxes for device permission/registration, incoming Prime-Transfer bookings and quiet mode.
The latter two preferences are stored against the authenticated device session. Turning off incoming bookings cancels its pending delivery jobs and prevents future enqueue; test notifications remain available. Quiet mode requests a visible notification with `silent: true` and normal urgency; sound behavior ultimately depends on the device/OS. Existing subscriptions retain enabled bookings and normal sound by default. No invisible background push is used.
