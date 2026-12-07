-- Patch feature Phases 3-5 schema:
--  * patch_apply_events gains the 'verify' action (Phase 3 retest-linked verification)
--  * patch_memory stores verified fixes for reuse by later generations (Phase 4)
--  * cve_cache caches NVD data for finding CVE references (Phase 5)
--
-- Numbered 0027, after 0026: migrations are append-only and applied in version order.
ALTER TABLE patch_apply_events DROP CONSTRAINT IF EXISTS patch_apply_events_action_check;
ALTER TABLE patch_apply_events ADD CONSTRAINT patch_apply_events_action_check
    CHECK (action IN ('apply', 'rollback', 'auto_rollback', 'verify'));

CREATE TABLE IF NOT EXISTS patch_memory (
    id               BIGSERIAL PRIMARY KEY,
    finding_id       BIGINT,
    proposal_id      BIGINT,
    vulnclass        TEXT NOT NULL,
    severity         TEXT NOT NULL DEFAULT '',
    target           TEXT NOT NULL DEFAULT '',
    summary          TEXT NOT NULL DEFAULT '',
    apply_commands   TEXT NOT NULL DEFAULT '',
    rollback_commands TEXT NOT NULL DEFAULT '',
    health_check     TEXT NOT NULL DEFAULT '',
    outcome          TEXT NOT NULL DEFAULT 'verified',
    created_at       TIMESTAMPTZ NOT NULL DEFAULT now()
);
CREATE INDEX IF NOT EXISTS patch_memory_vulnclass_idx ON patch_memory (vulnclass);

CREATE TABLE IF NOT EXISTS cve_cache (
    cve         TEXT PRIMARY KEY,
    cvss        DOUBLE PRECISION,
    severity    TEXT NOT NULL DEFAULT '',
    description TEXT NOT NULL DEFAULT '',
    fetched_at  TIMESTAMPTZ NOT NULL DEFAULT now()
);
