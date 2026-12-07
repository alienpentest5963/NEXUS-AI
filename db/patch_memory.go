package db

import (
	"database/sql"
	"errors"
	"time"
)

// PatchMemory is one remembered, verified fix (patch feature Phase 4:
// long-term memory). When a proposal is verified, its playbook is stored here
// keyed by vulnerability class, and later patch generations for the same class
// are seeded with what worked before.
type PatchMemory struct {
	ID               int64     `json:"id"`
	FindingID        *int64    `json:"finding_id,omitempty"`
	ProposalID       *int64    `json:"proposal_id,omitempty"`
	VulnClass        string    `json:"vulnclass"`
	Severity         string    `json:"severity"`
	Target           string    `json:"target"`
	Summary          string    `json:"summary"`
	ApplyCommands    string    `json:"apply_commands"`
	RollbackCommands string    `json:"rollback_commands"`
	HealthCheck      string    `json:"health_check"`
	Outcome          string    `json:"outcome"`
	CreatedAt        time.Time `json:"created_at"`
}

// RecordPatchMemory stores a verified fix for future reuse.
func (d *DB) RecordPatchMemory(m *PatchMemory) error {
	_, err := d.Exec(
		`INSERT INTO patch_memory (finding_id, proposal_id, vulnclass, severity, target, summary,
		        apply_commands, rollback_commands, health_check, outcome)
		 VALUES ($1, $2, $3, $4, $5, $6, $7, $8, $9, $10)`,
		m.FindingID, m.ProposalID, m.VulnClass, m.Severity, m.Target, m.Summary,
		m.ApplyCommands, m.RollbackCommands, m.HealthCheck, m.Outcome)
	return err
}

// ListPatchMemoryByClass returns remembered fixes for a vulnerability class,
// newest first.
func (d *DB) ListPatchMemoryByClass(vulnclass string, limit int) ([]*PatchMemory, error) {
	if limit <= 0 || limit > 50 {
		limit = 10
	}
	rows, err := d.Query(
		`SELECT id, finding_id, proposal_id, vulnclass, severity, target, summary,
		        apply_commands, rollback_commands, health_check, outcome, created_at
		   FROM patch_memory WHERE vulnclass = $1 ORDER BY id DESC LIMIT $2`, vulnclass, limit)
	if err != nil {
		return nil, err
	}
	defer rows.Close()
	var out []*PatchMemory
	for rows.Next() {
		var m PatchMemory
		if err := rows.Scan(&m.ID, &m.FindingID, &m.ProposalID, &m.VulnClass, &m.Severity,
			&m.Target, &m.Summary, &m.ApplyCommands, &m.RollbackCommands, &m.HealthCheck,
			&m.Outcome, &m.CreatedAt); err != nil {
			return nil, err
		}
		out = append(out, &m)
	}
	return out, rows.Err()
}

// CountPatchMemoryByClass reports how many verified fixes are remembered for
// a vulnerability class.
func (d *DB) CountPatchMemoryByClass(vulnclass string) (int, error) {
	var n int
	err := d.QueryRow(`SELECT count(*) FROM patch_memory WHERE vulnclass = $1`, vulnclass).Scan(&n)
	return n, err
}

// CVECacheEntry is one cached NVD record (patch feature Phase 5).
type CVECacheEntry struct {
	CVE         string    `json:"cve"`
	CVSS        *float64  `json:"cvss,omitempty"`
	Severity    string    `json:"severity"`
	Description string    `json:"description"`
	FetchedAt   time.Time `json:"fetched_at"`
}

// GetCVECache returns the cached NVD record for a CVE, or (nil, nil).
func (d *DB) GetCVECache(cve string) (*CVECacheEntry, error) {
	var e CVECacheEntry
	err := d.QueryRow(`SELECT cve, cvss, severity, description, fetched_at FROM cve_cache WHERE cve = $1`, cve).
		Scan(&e.CVE, &e.CVSS, &e.Severity, &e.Description, &e.FetchedAt)
	if err != nil {
		if errors.Is(err, sql.ErrNoRows) {
			return nil, nil
		}
		return nil, err
	}
	return &e, nil
}

// PutCVECache stores or refreshes one NVD record.
func (d *DB) PutCVECache(e *CVECacheEntry) error {
	_, err := d.Exec(
		`INSERT INTO cve_cache (cve, cvss, severity, description) VALUES ($1, $2, $3, $4)
		 ON CONFLICT (cve) DO UPDATE SET cvss = EXCLUDED.cvss, severity = EXCLUDED.severity,
		    description = EXCLUDED.description, fetched_at = now()`,
		e.CVE, e.CVSS, e.Severity, e.Description)
	return err
}
