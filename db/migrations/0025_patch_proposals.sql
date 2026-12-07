-- Patch proposals for the finding-detail "patch advisor" (NEXUS patch feature,
-- Phase 1: display + generation only; nothing is applied from this table yet).
-- One proposal per finding; regenerating replaces the previous proposal.
-- The fix status lifecycle mirrors the design memo: unfixed -> applied -> verified.
--
-- Numbered 0025, after 0024 on main: migrations are append-only and applied in
-- version order, so this file must land after every lower-numbered one.
CREATE TABLE IF NOT EXISTS patch_proposals (
    id             BIGSERIAL PRIMARY KEY,
    finding_id     BIGINT NOT NULL UNIQUE,
    task_id        BIGINT,
    kind           TEXT NOT NULL DEFAULT 'config',
    target         TEXT NOT NULL DEFAULT '',
    summary        TEXT NOT NULL DEFAULT '',
    before_text    TEXT NOT NULL DEFAULT '',
    after_text     TEXT NOT NULL DEFAULT '',
    apply_steps    TEXT NOT NULL DEFAULT '',
    rollback_steps TEXT NOT NULL DEFAULT '',
    confidence     INTEGER NOT NULL DEFAULT 0,
    status         TEXT NOT NULL DEFAULT 'unfixed' CHECK (status IN ('unfixed', 'applied', 'verified')),
    model          TEXT NOT NULL DEFAULT '',
    created_at     TIMESTAMPTZ NOT NULL DEFAULT now(),
    updated_at     TIMESTAMPTZ NOT NULL DEFAULT now()
);
