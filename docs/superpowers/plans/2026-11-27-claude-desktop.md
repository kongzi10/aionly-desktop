# Claude Desktop direct routing implementation plan

**Goal:** Add an independent Claude Desktop entry with direct AiOnly gateway configuration, official mode, and backup restoration.

**Approved approach:** Follow CC Switch's four-file configLibrary mechanism, using an AiOnly-owned profile ID. No registry changes, local proxy, model mapping, login-file writes, new Redux state, or database schema changes.

**Architecture:** A dedicated main-process service owns the four fixed paths, validates all JSON before writes, guards the combined revision, backs up original bytes and missing-file state, and journals multi-file writes for recovery. Typed IPC exposes only redacted status and mutation results. A panel reuses the existing credential and TokenPlan model sources, and allows only native Claude role model IDs.

**References:** CC Switch `src-tauri/src/claude_desktop_config.rs`; Anthropic Claude Desktop configuration implementation documentation. Local profiles use plain gateway keys as in CC Switch; do not print keys in status/errors. Treat files/backups as secrets (0600 where supported).

## Steps
- [x] Write failing tests for four-file apply, independent profile ownership, official restore, exact backup restore, malformed files, stale revisions, and failed write/crash recovery.
- [x] Implement service and shared IPC types, preserving unrelated settings and other tools' profiles. Keep ten backups and one recovery journal. Fix gateway URL to the app's configured API host in main.
- [x] Add typed preload methods and handlers. Add Claude Desktop navigation and panel with credential/model selection, apply, official mode, latest-backup restore, refresh, and restart instructions.
- [x] Add UI tests for validation and actions. Update all shipped locale sets and run focused tests, type checks, lint, and format. Review the final diff without touching unrelated changes.

**Verification limits:** No Claude Desktop installation is present on this machine; verify behavior with real temporary files and UI mocks, and disclose that end-to-end client behavior remains unverified.

## Validation record
- Main service tests cover apply, independent profile preservation, exact restore, missing files, malformed settings, stale revisions, partial failure, crash recovery, external edits, Windows variants, and backup retention.
- UI tests cover native-model filtering, credential validation, invalid-config backup recovery, revision-guarded actions, rejected writes, and navigation.
- Node and web type checks passed. Full lint reaches the existing missing `group_image_to_video` i18n key; full tests report existing Codex reasoning-effort/DeepSeek Harness failures and exit abnormally on this Windows host.
- Review fixes: redact parser errors; preserve external edits without permanent recovery lockout; allow backup restoration from malformed configuration; bind backup payloads to resolved file paths.
