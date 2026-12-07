package server

import (
	"net/http"
	"strings"

	"github.com/Autumn-27/artex/db"
)

// Patch verification (NEXUS patch feature, Phase 3). Verification re-runs the
// proposal's health check against the finding's asset — the same reachability
// evidence the original scan produced — and only then marks the proposal
// "verified", records the fix into long-term patch memory (Phase 4) and moves
// the finding itself to "fixed". No SSH credentials are needed: verification
// is read-only network probing, exactly like a re-scan of the affected ports.
//
// The platform's LLM-driven retest remains available separately; it needs API
// credit and a worker run, while this check is deterministic and free.

func (s *Server) verifyPatchProposal(w http.ResponseWriter, r *http.Request) {
	id := int64(atoiDefault(r.PathValue("id"), 0))
	if id <= 0 {
		writeErr(w, 400, "bad finding id")
		return
	}
	f, err := s.m.pg.GetFinding(id)
	if err != nil || f == nil {
		writeErr(w, 404, "finding not found")
		return
	}
	p, err := s.m.pg.GetPatchProposal(id)
	if err != nil {
		writeErr(w, 500, err.Error())
		return
	}
	if p == nil {
		writeErr(w, 404, "no patch proposal for this finding")
		return
	}
	if p.Status == "verified" {
		writeJSON(w, 200, map[string]any{"proposal": p, "verified": true, "already": true})
		return
	}
	if p.Status != "applied" {
		writeErr(w, 409, "proposal must be applied before it can be verified")
		return
	}
	ips, err := s.m.pg.FindingAssetIPs(f.AssetIDs)
	if err != nil || len(ips) == 0 {
		writeErr(w, 400, "finding has no IP asset to verify against")
		return
	}
	host := ips[0]
	hc := parseHealthCheck(p.HealthCheck)
	if len(hc.PortsClosed) == 0 && len(hc.PortsOpen) == 0 {
		writeErr(w, 400, "proposal has no health check to verify with")
		return
	}
	log, ok := runPatchHealthCheck(host, hc)
	log = "verify target: " + host + "\n" + log
	if !ok {
		ev, _ := s.m.pg.InsertPatchApplyEvent(p.ID, "verify", false, log)
		writeJSON(w, 200, map[string]any{"proposal": p, "event": ev, "verified": false})
		return
	}
	if err := s.m.pg.SetPatchProposalStatus(p.ID, "verified"); err != nil {
		writeErr(w, 500, err.Error())
		return
	}
	p.Status = "verified"
	ev, _ := s.m.pg.InsertPatchApplyEvent(p.ID, "verify", true, log)
	// Phase 4: remember this verified fix for its vulnerability class.
	_ = s.m.pg.RecordPatchMemory(&db.PatchMemory{
		FindingID:        &f.ID,
		ProposalID:       &p.ID,
		VulnClass:        f.VulnClass,
		Severity:         f.Severity,
		Target:           p.Target,
		Summary:          p.Summary,
		ApplyCommands:    p.ApplyCommands,
		RollbackCommands: p.RollbackCommands,
		HealthCheck:      p.HealthCheck,
		Outcome:          "verified",
	})
	// Move the finding itself to "fixed" through the normal status path.
	if _, uerr := s.m.pg.SetFindingStatus(f.ID, db.FindingFixed); uerr == nil {
		f.Status = db.FindingFixed
	}
	writeJSON(w, 200, map[string]any{"proposal": p, "event": ev, "verified": true})
}

// listPatchMemory serves the Phase 4 memory browser: GET /api/patch-memory?vulnclass=<class>
func (s *Server) listPatchMemory(w http.ResponseWriter, r *http.Request) {
	class := strings.TrimSpace(r.URL.Query().Get("vulnclass"))
	if class == "" {
		writeErr(w, 400, "vulnclass query parameter is required")
		return
	}
	items, err := s.m.pg.ListPatchMemoryByClass(class, 20)
	if err != nil {
		writeErr(w, 500, err.Error())
		return
	}
	writeJSON(w, 200, map[string]any{"items": items})
}
