# Consolidated report corrections — 9 December 2026

## Confirmed defects and corrections
- WhatsApp patrol retrieval ordered a view by `id`; the catalog exposes `session_id`. The shared paginated loader now uses `session_id`. The historical 06:12 UTC production failure cannot be proven from logs: the logs tool returned no entries.
- Dashboard exports previously used bounded activity lists. PDF generation now reads paginated report-specific data with selected period, company and authorized site constraints. Retrieval failures stop generation rather than appearing as empty results. The 10,000-row safety limit is explicit.
- One canonical `_shared/whatsapp/pdf.ts` engine replaces the duplicate browser renderer. Shared report period rules use Botswana UTC+2, exclusive end bounds, seven/thirty calendar days and Yesterday.
- Checkpoint matrices separate dates, show all hourly columns, preserve seconds/multiple scan timestamps, count recorded scans, include configured checkpoints on inactive dates and distinguish schedule-confirmed misses from absent scans. Same-name checkpoints remain distinct in dated matrices.
- Registered device names take precedence. Checkpoint/site camelCase and snake_case are readable. Datalog output includes Recorded Data, configured field labels, available verified submitter names and submission totals.
- SOS reports distinguish Triggered/Acknowledged/Resolved, use actual trigger/acknowledgement/resolution timestamps, calculate elapsed response/resolution durations and show resolver/notes. `updated_at` is never treated as an acknowledgement timestamp.
- Incident reports retain independent case status and show an explicitly correlated SOS status. Evidence linkage uses SOS event/device/site or explicit stored paths, never proximity guesses. Photo and audio references are retained; supported PNG/JPEG photos are embedded in downloadable PDFs. Unavailable/unsupported photographs are explicitly marked. Evidence ZIP creation fails on inaccessible files rather than silently omitting them.
- Tables wrap headers and continue long rows across pages without the previous eight-line truncation. Table headings and identifying columns repeat on continuation pages. Wide ordinary reports fit on one landscape sheet; extremely wide matrices can split into column groups.
- WhatsApp errors distinguish retrieval, rendering, upload and acceptance-for-delivery, without exposing provider bodies or customer content. Private media IDs, failed-send cleanup and retention on accepted sends are unchanged.

## Security and workflow constraints
- Browser reports use the existing authenticated client and RLS, not elevated functions.
- Browser authorization verifies current company, role and platform owner from protected tables. Investigations require management authorization.
- Supervisor exports fail closed where no authoritative site-assignment source exists. WhatsApp supervisor reports require explicit allowed sites. This is a restriction, not a complete repair of existing site RLS.
- Database RLS, SOS control endpoints, pairing, native code and Meta settings are unchanged. No migrations or deployments were performed.
- SOS and incident updates are separate in current source; this does not establish the business intent. Reports never close incidents. The earlier claim of atomic creation was unsupported: current SOS creation uses separate writes with idempotent recovery.

## Verification
- Full regression suite: 32 test files, 283 tests passed before the final additional long-row regression; the report-specific suite was rerun after that addition.
- Automated tests cover all seven empty categories across Today, Yesterday, Last 7 Days and Last 30 Days; exact UTC+2 boundaries; lifecycle/elapsed calculations; pending versus missed checkpoints; pagination past 500 records; company/site denial; management-only investigations; supervisor denial; evidence correlation/embedding; private Meta upload/send/failure cleanup.
- Independent PDF parsing checked all seven empty outputs and a long datalog containing 1,500 entries; the final entry was present and every continuation page contained its heading.
- Both WhatsApp functions and transitive shared dependencies passed `deno check`.
- The preview harness supplied successful build/typecheck output. No manual production build was run.
- A real signed-in platform owner selected their accessible company/site in the actual assistant, generated a Today patrol PDF, viewed the preview and downloaded a valid one-page empty report. No runtime errors. Another company selection was denied by RLS-backed site access; this is intentionally not bypassed.
- `/reports` is redirected to the assistant by the existing AI-first layout; its generation handler is updated but that separate page could not be exercised through the normal route.

## File inventory
- `supabase/functions/_shared/whatsapp/pdf.ts`, `report-values.ts`, `report-data.ts`, `report-errors.ts`, `report-evidence.ts`, `meta.ts`
- `supabase/functions/whatsapp-webhook/index.ts`, `lib/pdf-reports.ts`
- `src/lib/mxPdfReports.ts`, `reportData.ts`, `incidentEvidencePackage.ts`
- `src/pages/Reports.tsx`, `src/pages/CommandCenter.tsx`
- `src/types/edge-pdf.d.ts`
- `src/lib/reportAudit.test.ts`, `reportAccess.test.ts`, `reportEvidence.test.ts`, `mxPdfReports.test.ts`, `remainingPartialItems.test.ts`
- `package.json`, `bun.lock`, `AGENTS.md`, `roadmap.md`, this report

## Release readiness: HOLD for live verification
No staging access was established or production test records created. Live WhatsApp upload/delivery, populated real-user flows for all seven categories, supervisor site authorization and actual protected evidence checks remain unverified. Automated transport tests are mocks, not proof of delivered WhatsApp messages. Existing policies were not weakened.

After authorization and live verification, deploy only the WhatsApp webhook and its `_shared` report dependencies, then publish the matching website revision. Do not release unrelated Stage 2 changes; review the complete source diff against the currently deployed webhook before deployment. No database changes or APK rebuild are required.