package db

import (
	"database/sql"
	"errors"
	"time"
)

// PatchProposal is one saved remediation proposal for a finding, produced by
// the patch advisor. Phase 1 generated and displayed proposals; Phase 2 adds
// the executable apply data (SSH commands + health check) used by the apply
// engine in server/patch_apply.go.
type PatchProposal struct {
	ID               int64     `json:"id"`
	FindingID        int64     `json:"finding_id"`
	TaskID           *int64    `json:"task_id,omitempty"`
	Kind             string    `json:"kind"` // config (live host) or code
	Target           string    `json:"target"`
	Summary          string    `json:"summary"`
	BeforeText       string    `json:"before"`
	AfterText        string    `json:"after"`
	ApplySteps       string    `json:"apply_steps"`
	RollbackSteps    string    `json:"rollback_steps"`
	ApplyCommands    string    `json:"apply_commands"`    // JSON: [{"cmd":"...","sudo":bool}]
	RollbackCommands string    `json:"rollback_commands"` // JSON: [{"cmd":"...","sudo":bool}]
	HealthCheck      string    `json:"health_check"`      // JSON: {"ports_closed":[..],"ports_open":[..]}
	Confidence       int       `json:"confidence"`        // 0-100; below 70 the apply action stays locked
	Status           string    `json:"status"`            // unfixed / applied / verified
	Model            string    `json:"model"`
	CreatedAt        time.Time `json:"created_at"`
	UpdatedAt        time.Time `json:"updated_at"`
}

// PatchApplyEvent is one entry in the apply audit log.
type PatchApplyEvent struct {
	ID         int64     `json:"id"`
	ProposalID int64     `json:"proposal_id"`
	Action     string    `json:"action"` // apply / rollback / auto_rollback
	OK         bool      `json:"ok"`
	Log        string    `json:"log"`
	CreatedAt  time.Time `json:"created_at"`
}

const patchProposalCols = `id, finding_id, task_id, kind, target, summary, before_text, after_text,
	apply_steps, rollback_steps, apply_commands, rollback_commands, health_check,
	confidence, status, model, created_at, updated_at`

func scanPatchProposal(row interface{ Scan(...any) error }) (*PatchProposal, error) {
	var p PatchProposal
	err := row.Scan(&p.ID, &p.FindingID, &p.TaskID, &p.Kind, &p.Target, &p.Summary,
		&p.BeforeText, &p.AfterText, &p.ApplySteps, &p.RollbackSteps, &p.ApplyCommands,
		&p.RollbackCommands, &p.HealthCheck, &p.Confidence, &p.Status, &p.Model,
		&p.CreatedAt, &p.UpdatedAt)
	if errors.Is(err, sql.ErrNoRows) {
		return nil, nil
	}
	if err != nil {
		return nil, err
	}
	return &p, nil
}

// GetPatchProposal returns the saved proposal for a finding, or (nil, nil)
// when none has been generated yet.
func (d *DB) GetPatchProposal(findingID int64) (*PatchProposal, error) {
	return scanPatchProposal(d.QueryRow(
		`SELECT `+patchProposalCols+` FROM patch_proposals WHERE finding_id = $1`, findingID))
}

// UpsertPatchProposal stores a freshly generated proposal for a finding,
// replacing any previous one and resetting the fix status to unfixed.
func (d *DB) UpsertPatchProposal(p *PatchProposal) (*PatchProposal, error) {
	row := d.QueryRow(
		`INSERT INTO patch_proposals (finding_id, task_id, kind, target, summary, before_text, after_text,
		        apply_steps, rollback_steps, apply_commands, rollback_commands, health_check,
		        confidence, status, model)
		 VALUES ($1, $2, $3, $4, $5, $6, $7, $8, $9, $10, $11, $12, $13, 'unfixed', $14)
		 ON CONFLICT (finding_id) DO UPDATE SET
		    task_id = EXCLUDED.task_id, kind = EXCLUDED.kind, target = EXCLUDED.target,
		    summary = EXCLUDED.summary, before_text = EXCLUDED.before_text, after_text = EXCLUDED.after_text,
		    apply_steps = EXCLUDED.apply_steps, rollback_steps = EXCLUDED.rollback_steps,
		    apply_commands = EXCLUDED.apply_commands, rollback_commands = EXCLUDED.rollback_commands,
		    health_check = EXCLUDED.health_check,
		    confidence = EXCLUDED.confidence, status = 'unfixed', model = EXCLUDED.model,
		    updated_at = now()
		 RETURNING `+patchProposalCols,
		p.FindingID, p.TaskID, p.Kind, p.Target, p.Summary, p.BeforeText, p.AfterText,
		p.ApplySteps, p.RollbackSteps, p.ApplyCommands, p.RollbackCommands, p.HealthCheck,
		p.Confidence, p.Model)
	return scanPatchProposal(row)
}

// SetPatchProposalStatus moves a proposal through the fix lifecycle
// (unfixed -> applied -> verified, or back to unfixed on rollback).
func (d *DB) SetPatchProposalStatus(proposalID int64, status string) error {
	_, err := d.Exec(`UPDATE patch_proposals SET status = $2, updated_at = now() WHERE id = $1`, proposalID, status)
	return err
}

// InsertPatchApplyEvent appends one entry to the apply audit log.
func (d *DB) InsertPatchApplyEvent(proposalID int64, action string, ok bool, log string) (*PatchApplyEvent, error) {
	var ev PatchApplyEvent
	err := d.QueryRow(
		`INSERT INTO patch_apply_events (proposal_id, action, ok, log) VALUES ($1, $2, $3, $4)
		 RETURNING id, proposal_id, action, ok, log, created_at`,
		proposalID, action, ok, log).Scan(&ev.ID, &ev.ProposalID, &ev.Action, &ev.OK, &ev.Log, &ev.CreatedAt)
	if err != nil {
		return nil, err
	}
	return &ev, nil
}

// ListPatchApplyEvents returns the audit log for a proposal, oldest first.
func (d *DB) ListPatchApplyEvents(proposalID int64) ([]*PatchApplyEvent, error) {
	rows, err := d.Query(
		`SELECT id, proposal_id, action, ok, log, created_at FROM patch_apply_events
		  WHERE proposal_id = $1 ORDER BY id ASC`, proposalID)
	if err != nil {
		return nil, err
	}
	defer rows.Close()
	var out []*PatchApplyEvent
	for rows.Next() {
		var ev PatchApplyEvent
		if err := rows.Scan(&ev.ID, &ev.ProposalID, &ev.Action, &ev.OK, &ev.Log, &ev.CreatedAt); err != nil {
			return nil, err
		}
		out = append(out, &ev)
	}
	return out, rows.Err()
}

// FindingAssetIPs returns the IP values of a finding's linked assets. The
// patch apply engine uses it as the scope guard: a fix may only be applied to
// a host that is one of the finding's own assets.
func (d *DB) FindingAssetIPs(assetIDs []int64) ([]string, error) {
	if len(assetIDs) == 0 {
		return nil, nil
	}
	rows, err := d.Query(`SELECT ip FROM assets WHERE id = ANY($1) AND type = 'ip' AND ip IS NOT NULL AND ip <> ''`,
		assetIDs)
	if err != nil {
		return nil, err
	}
	defer rows.Close()
	var out []string
	for rows.Next() {
		var ip string
		if err := rows.Scan(&ip); err != nil {
			return nil, err
		}
		out = append(out, ip)
	}
	return out, rows.Err()
}
