# Architecture rules
- Support Meta and legacy Twilio through the same WhatsApp assistant endpoint, with provider-specific transport helpers, so migration does not duplicate menu/business logic.
- Keep edge-deployable PDF/report branding code in `_shared`; parity tests compare it with the existing browser renderer to prevent report drift.
- Send WhatsApp PDFs by private Meta media IDs; delete failed uploads but retain accepted media for asynchronous delivery under Meta retention, never exposing public report URLs.
- Reuse the existing tenant/message-ID unique index for inbound claims and persist processing state in message metadata, so duplicate deliveries cannot run concurrent operations.- SOS lifecycle rules (status, who may acknowledge/resolve) live in `supabase/functions/_shared/sos-lifecycle.ts`, mirrored in `src/lib/sosStatus.ts` with a parity test, so dashboard and server never disagree.
- Device retries are idempotent by client ids (`sos_event_id`, `client_media_id`) backed by partial unique indexes; the RG360 deletes native audio only after the web layer acknowledges durable storage.
- SOS lifecycle/audit columns on alerts, profiles.company_id and cross-company role grants are guarded in the database (trg_guard_sos_lifecycle_columns, trg_guard_profile_company_id, same-company user_roles policy); only service-role server actions may change them, so no client or WhatsApp path can bypass the audited Command Center action.
- New sign-ups get only the guard role; admin is granted by a same-company admin or platform owner, and admins cannot edit their own roles.
