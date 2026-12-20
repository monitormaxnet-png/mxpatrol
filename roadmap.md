# Dashboard period verification
- [x] Correct the remaining stale SOS-label expectation; all 28 related tests pass.
- [x] Verify Today, Yesterday, Last 7 days, This month, custom validation and URL restoration in the signed-in MonitorMax preview.
- [x] Verify Botswana midnight rollover with the browser clock, without reload; pending evidence and unresolved SOS remain accessible.
- [x] Save the completed work without publishing, database changes or APK work.
- [ ] Location-mismatch flagging and period-aware typed patrol menus remain outside this targeted verification request.

# Control Room field events — credit-limited pass
- [x] Restore automatic event refresh and reconnect recovery in the existing Control Room; datalogs use the existing 30s fallback because they are not realtime-published.
- [x] Display private photo thumbnails, full-image viewing and captured metadata in the assistant; opened activity panels now update instead of retaining snapshots.
- [x] Four targeted refresh tests and simulated signed-in photo/reconnect checks passed; no publishing, schema changes or APK rebuild.
- [x] Photos and recordings: view/play, attach to an open incident, create an incident, or mark reviewed; indicators stay flagged until each item is decided; attached evidence shows in incident details and incident PDFs. Tests and a simulated preview walkthrough passed.
- [ ] Update the live WhatsApp report services so WhatsApp incident PDFs include controller-attached evidence: waits for user approval.
- [ ] Confirm attach/create/review with a real RG360 photo and recording: needs the device.
- [ ] Review actions for scans, datalogs and SOS are not built yet: need a separate request.

# RG360 offline NFC recognition
- [x] Persist tenant-scoped verified checkpoints and distinguish offline recognition from pending server verification.
- [x] Remove session-dependent offline replay lookups and prevent concurrent replay from losing newly queued scans.
- [x] Run targeted regressions and simulated browser checks; review and correct catalog authorization, metadata retention and reconnect behavior.
- [ ] Deploy authenticated checkpoint catalog and publish scanner changes only after user approval.
- [ ] Confirm original failed scans on the physical RG360; requires real device and NFC tags.

# WhatsApp Meta migration
- [x] Correct and consolidate seven report renderers and scoped report inputs; preserve independent incident closure.
- [x] Verify report calculations, long/multipage/empty output and mocked permissions/private delivery; document live verification gaps without deploying.
- [ ] Verify all seven report categories end-to-end with representative real data and live WhatsApp delivery; requires approved release/test access and verified supervisor site assignments.
- [x] Restore database connectivity and enable company-scoped recording updates with deduplicated playback and a slower visible-tab fallback.
- [x] Implement signed Meta webhook and interactive replies while preserving Twilio until configuration.
- [x] Generate tenant-scoped PDFs and deliver private media attachments.
- [x] Test verification, menus, permissions, PDF delivery and failure handling: 75 tests passed; both services checked.
- [x] Deploy WhatsApp functions; live checks reject invalid verification and unauthenticated sends without writing records.
- [ ] Collect Meta configuration securely: user declined the secret form; four settings remain missing.
- [ ] Verify real-number PDF retrieval and delivered/read callbacks: blocked by missing Meta settings. No production test records or web publishing.

# Assistant demo checkpoint management
- [x] Integrate MonitorMax owner-only bulk/individual relocation and scoped previous-location history into the existing assistant.
- [x] Run 48 targeted regressions and verify bulk/individual controls and history as Terrence without moving real checkpoints.
- [x] Correct reviewed history access for cross-company owners and refresh retained menu numbers against current company permissions.
- [ ] Publish assistant changes only after explicit approval.

# Phase 1: browser location capture and assistant checkpoint editing
- [x] Capture operator location in any browser with step, accuracy and retry feedback; block confirmation on blank or invalid coordinates.
- [x] Add Edit Checkpoint (name, site, location, NFC tag replacement, datalog, activate/deactivate) to the management assistant with audit entries.
- [x] Run targeted tests and a signed-in walkthrough as Terrence without saving.
- [ ] Confirm a real save and a real GPS fix on the demonstration phone; needs the user at the device.
- [ ] Phase 2 (RG360 voice playback, scan site/location flags) and publishing wait for user approval.

# Dashboard-to-RG360 voice playback
- [x] Native MediaPlayer playback on the media channel with a queue, locked-screen link, owner-set minimum volume, retries and played-only-on-completion acknowledgement.
- [x] Selected devices reachable whatever site is on screen; site broadcast needs an explicit authorized site; supervisors limited to assigned sites.
- [x] 26 targeted tests, signed-in dashboard panel check (voice service mocked) and a compiling debug APK.
- [ ] Update the two live voice services, then test on the RG360 (locked screen, reconnection, relocation); waits for user approval and the physical device.
- [ ] Sign a release APK with the company keystore; the keystore is not in the project.
