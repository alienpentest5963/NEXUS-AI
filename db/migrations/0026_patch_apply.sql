-- Patch feature Phase 2: executable apply data + an audit log of apply events.
-- apply_commands / rollback_commands are JSON arrays of {"cmd": "...", "sudo": bool}
-- executed in order over SSH against the finding's own asset. health_check is a
-- JSON object {"ports_closed": [..], "ports_open": [..]} verified after applying;
-- a failed check triggers an automatic rollback.
--
-- Numbered 0026, after 0025: migrations are append-only and applied in version order.
ALTER TABLE patch_proposals ADD COLUMN IF NOT EXISTS apply_commands TEXT NOT NULL DEFAULT '';
ALTER TABLE patch_proposals ADD COLUMN IF NOT EXISTS rollback_commands TEXT NOT NULL DEFAULT '';
ALTER TABLE patch_proposals ADD COLUMN IF NOT EXISTS health_check TEXT NOT NULL DEFAULT '';

CREATE TABLE IF NOT EXISTS patch_apply_events (
    id          BIGSERIAL PRIMARY KEY,
    proposal_id BIGINT NOT NULL REFERENCES patch_proposals(id) ON DELETE CASCADE,
    action      TEXT NOT NULL CHECK (action IN ('apply', 'rollback', 'auto_rollback')),
    ok          BOOLEAN NOT NULL,
    log         TEXT NOT NULL DEFAULT '',
    created_at  TIMESTAMPTZ NOT NULL DEFAULT now()
);
