# Meta WhatsApp and Termii SMS frontend handoff

The browser uses only REALTIQ APIs. Meta Cloud API, Termii, templates, webhook receipts, and provider credentials remain on the server. This handoff records frontend integration and local checks; it does not establish live provider delivery.

## Account contact verification

Authenticated account routes omit `X-Profile-ID`. `GET /api/auth/whatsapp-consent` returns `{ enabled, updatedAt }`; `PATCH /api/auth/whatsapp-consent` submits `{ enabled }` after an explicit choice for the saved phone. Consent reloads when the saved phone changes. It is separate from profile notification preferences.

`POST /api/auth/phone-verification` submits exactly `{ channel: "sms" | "whatsapp" }` with one stable `Idempotency-Key` per attempt. The current attempt key and returned challenge ID are held in session storage for recovery; OTPs are never stored there. Ambiguous starts are retried only with the same key and channel. `GET /api/auth/phone-verification/:id` refreshes and polls the same challenge while the screen is open. `POST /api/auth/phone-verification/:id/verify` sends `{ code }`; `DELETE /api/auth/phone-verification/:id` is explicit cancellation. The existing `GET /api/auth/phone-verification/history?limit=25` view remains available.

`POST /api/auth/phone-verification/:id/sms-fallback` sends `{}` and switches an eligible WhatsApp challenge to SMS, retaining its code and expiry. The UI offers it only for a reported failure, activation hold, or confirmed delivery, with cooldown eligibility decided by the server. A lost fallback response causes a GET of the existing challenge. Unknown first-send outcomes never trigger another channel automatically. Provider acceptance (`sent`) and a delivery receipt (`delivered`) have distinct labels. The account's verified-phone response remains the source of truth after code verification.

## Profile notifications

`GET /api/notifications/preferences` and `GET /api/notifications/:id/deliveries` use no-store reads and the selected profile header. The preference editor renders the optional categories returned by the server and submits only changed booleans through `PATCH /api/notifications/preferences`. Mandatory categories remain read-only. The notification view remounts on profile switch, clearing the previous profile's preferences and delivery detail. A delivery is labelled "Delivered" only when `receiptStatus` is `delivered`; `outcome_unknown` remains pending. There is no browser send-WhatsApp endpoint.

## Validation boundary

Focused local tests cover account scope, consent, channel requests, stable retries, code verification, expiry, same-challenge SMS fallback recovery, profile switching, preference patches, and delivery labels. Live Meta/Termii credentials, approved templates, webhook receipts, and deployed delivery were not exercised.
