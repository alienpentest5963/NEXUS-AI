package server

import (
	"bytes"
	"encoding/json"
	"fmt"
	"net"
	"net/http"
	"strings"
	"time"

	"github.com/Autumn-27/artex/db"
	"golang.org/x/crypto/ssh"
)

// Patch apply engine (NEXUS patch feature, Phase 2: config / live-host type,
// lab use). Applies a saved proposal's commands to the finding's own asset
// over SSH with operator-supplied credentials (never stored), then verifies a
// port-based health check. Any failure — a command error or a failed health
// check — runs the rollback commands automatically and records the whole run
// in the patch_apply_events audit log.
//
// Safety rails enforced here, not just in the UI:
//   - the target host must be one of the finding's own asset IPs (scope guard)
//   - the proposal must carry executable commands (a display-only proposal
//     from Phase 1 cannot be applied)
//   - confidence < 70 requires an explicit operator confirmation flag
//
// Phase 3 adds the low-risk auto-apply policy: a proposal is auto-appliable
// when it is a config fix with confidence >= 85, carries both apply and
// rollback commands and a health check. The batch endpoint applies every
// auto-appliable proposal of a task with one set of operator credentials;
// unattended auto-apply without credentials on file is deliberately not
// offered.

type patchCommand struct {
	Cmd  string `json:"cmd"`
	Sudo bool   `json:"sudo"`
}

type patchHealthCheck struct {
	PortsClosed []int `json:"ports_closed"`
	PortsOpen   []int `json:"ports_open"`
}

type patchApplyRequest struct {
	Host                 string `json:"host"`
	User                 string `json:"user"`
	Password             string `json:"password"`
	ConfirmLowConfidence bool   `json:"confirm_low_confidence"`
}

// autoAppliable is the Phase 3 low-risk policy, evaluated server-side so the
// UI badge and the batch endpoint can never disagree.
func autoAppliable(p *db.PatchProposal) bool {
	if p == nil || p.Status != "unfixed" || p.Kind != "config" || p.Confidence < 85 {
		return false
	}
	apply, err := parsePatchCommands(p.ApplyCommands)
	if err != nil || len(apply) == 0 {
		return false
	}
	rollback, err := parsePatchCommands(p.RollbackCommands)
	if err != nil || len(rollback) == 0 {
		return false
	}
	return strings.TrimSpace(p.HealthCheck) != ""
}

func parsePatchCommands(raw string) ([]patchCommand, error) {
	raw = strings.TrimSpace(raw)
	if raw == "" {
		return nil, nil
	}
	var cmds []patchCommand
	if err := json.Unmarshal([]byte(raw), &cmds); err != nil {
		return nil, fmt.Errorf("stored commands are not valid JSON: %w", err)
	}
	return cmds, nil
}

func parseHealthCheck(raw string) patchHealthCheck {
	var hc patchHealthCheck
	if strings.TrimSpace(raw) != "" {
		_ = json.Unmarshal([]byte(raw), &hc)
	}
	return hc
}

func sshRun(host, user, password string, cmds []patchCommand) (string, error) {
	cfg := &ssh.ClientConfig{
		User:            user,
		Auth:            []ssh.AuthMethod{ssh.Password(password)},
		HostKeyCallback: ssh.InsecureIgnoreHostKey(), // lab targets; keys are not pinned in Phase 2
		Timeout:         12 * time.Second,
	}
	client, err := ssh.Dial("tcp", net.JoinHostPort(host, "22"), cfg)
	if err != nil {
		return "", fmt.Errorf("ssh dial: %w", err)
	}
	defer client.Close()
	var log strings.Builder
	for i, c := range cmds {
		sess, err := client.NewSession()
		if err != nil {
			return log.String(), fmt.Errorf("ssh session: %w", err)
		}
		cmdStr := c.Cmd
		var stdin bytes.Buffer
		if c.Sudo {
			cmdStr = "sudo -S -p '' " + c.Cmd
			stdin.WriteString(password + "\n")
		}
		sess.Stdin = &stdin
		out, runErr := sess.CombinedOutput(cmdStr)
		sess.Close()
		fmt.Fprintf(&log, "$ %s\n%s", c.Cmd, string(out))
		if runErr != nil {
			return log.String(), fmt.Errorf("command %d failed: %w", i+1, runErr)
		}
	}
	return log.String(), nil
}

func runPatchHealthCheck(host string, hc patchHealthCheck) (string, bool) {
	var log strings.Builder
	ok := true
	dial := func(port int) bool {
		conn, err := net.DialTimeout("tcp", net.JoinHostPort(host, fmt.Sprint(port)), 3*time.Second)
		if err != nil {
			return false
		}
		conn.Close()
		return true
	}
	for _, p := range hc.PortsClosed {
		if dial(p) {
			fmt.Fprintf(&log, "health check FAIL: port %d is still open\n", p)
			ok = false
		} else {
			fmt.Fprintf(&log, "health check ok: port %d closed\n", p)
		}
	}
	for _, p := range hc.PortsOpen {
		if dial(p) {
			fmt.Fprintf(&log, "health check ok: port %d open\n", p)
		} else {
			fmt.Fprintf(&log, "health check FAIL: port %d is not responding\n", p)
			ok = false
		}
	}
	return log.String(), ok
}

// executeApply runs one proposal's apply playbook against host, including the
// health check and the automatic rollback on any failure. It records the
// audit event and updates the proposal status. Shared by the single-apply
// handler and the Phase 3 batch auto-apply.
func (s *Server) executeApply(p *db.PatchProposal, host, user, password string) (*db.PatchApplyEvent, bool) {
	applyCmds, _ := parsePatchCommands(p.ApplyCommands)
	rollbackCmds, _ := parsePatchCommands(p.RollbackCommands)
	hc := parseHealthCheck(p.HealthCheck)

	log, runErr := sshRun(host, user, password, applyCmds)
	if runErr != nil {
		log += "apply failed: " + runErr.Error() + "\n"
		if len(rollbackCmds) > 0 {
			rbLog, rbErr := sshRun(host, user, password, rollbackCmds)
			log += "--- auto-rollback ---\n" + rbLog
			if rbErr != nil {
				log += "auto-rollback failed: " + rbErr.Error() + "\n"
			}
		}
		ev, _ := s.m.pg.InsertPatchApplyEvent(p.ID, "apply", false, log)
		return ev, false
	}
	hcLog, hcOK := runPatchHealthCheck(host, hc)
	log += "--- health check ---\n" + hcLog
	if !hcOK {
		if len(rollbackCmds) > 0 {
			rbLog, rbErr := sshRun(host, user, password, rollbackCmds)
			log += "--- auto-rollback ---\n" + rbLog
			if rbErr != nil {
				log += "auto-rollback failed: " + rbErr.Error() + "\n"
			}
		}
		ev, _ := s.m.pg.InsertPatchApplyEvent(p.ID, "auto_rollback", false, log)
		return ev, false
	}
	if err := s.m.pg.SetPatchProposalStatus(p.ID, "applied"); err == nil {
		p.Status = "applied"
	}
	ev, _ := s.m.pg.InsertPatchApplyEvent(p.ID, "apply", true, log)
	return ev, true
}

// loadProposalForApply resolves the finding + proposal and enforces the scope
// guard shared by apply and rollback.
func (s *Server) loadProposalForApply(w http.ResponseWriter, r *http.Request) (*db.DBFinding, *db.PatchProposal, patchApplyRequest, bool) {
	var req patchApplyRequest
	id := int64(atoiDefault(r.PathValue("id"), 0))
	if id <= 0 {
		writeErr(w, 400, "bad finding id")
		return nil, nil, req, false
	}
	r.Body = http.MaxBytesReader(w, r.Body, 32<<10)
	if err := json.NewDecoder(r.Body).Decode(&req); err != nil {
		writeErr(w, 400, "bad json: "+err.Error())
		return nil, nil, req, false
	}
	req.Host = strings.TrimSpace(req.Host)
	if req.Host == "" || req.User == "" || req.Password == "" {
		writeErr(w, 400, "host, user and password are required (credentials are used once and never stored)")
		return nil, nil, req, false
	}
	f, err := s.m.pg.GetFinding(id)
	if err != nil || f == nil {
		writeErr(w, 404, "finding not found")
		return nil, nil, req, false
	}
	ips, err := s.m.pg.FindingAssetIPs(f.AssetIDs)
	if err != nil {
		writeErr(w, 500, err.Error())
		return nil, nil, req, false
	}
	inScope := false
	for _, ip := range ips {
		if ip == req.Host {
			inScope = true
		}
	}
	if !inScope {
		writeErr(w, 403, "target host is not one of this finding's assets; refusing to apply outside the finding scope")
		return nil, nil, req, false
	}
	p, err := s.m.pg.GetPatchProposal(id)
	if err != nil {
		writeErr(w, 500, err.Error())
		return nil, nil, req, false
	}
	if p == nil {
		writeErr(w, 404, "no patch proposal for this finding")
		return nil, nil, req, false
	}
	return f, p, req, true
}

func (s *Server) applyPatchProposal(w http.ResponseWriter, r *http.Request) {
	_, p, req, ok := s.loadProposalForApply(w, r)
	if !ok {
		return
	}
	if p.Status != "unfixed" {
		writeErr(w, 409, "proposal is not in unfixed state")
		return
	}
	if p.Confidence < 70 && !req.ConfirmLowConfidence {
		writeErr(w, 403, "confidence is below 70; operator confirmation is required to apply")
		return
	}
	applyCmds, err := parsePatchCommands(p.ApplyCommands)
	if err != nil || len(applyCmds) == 0 {
		writeErr(w, 400, "this proposal has no executable apply commands (display-only proposal)")
		return
	}
	ev, applied := s.executeApply(p, req.Host, req.User, req.Password)
	writeJSON(w, 200, map[string]any{"proposal": p, "event": ev, "applied": applied})
}

func (s *Server) rollbackPatchProposal(w http.ResponseWriter, r *http.Request) {
	_, p, req, ok := s.loadProposalForApply(w, r)
	if !ok {
		return
	}
	if p.Status != "applied" && p.Status != "verified" {
		writeErr(w, 409, "proposal is not in applied state")
		return
	}
	rollbackCmds, err := parsePatchCommands(p.RollbackCommands)
	if err != nil || len(rollbackCmds) == 0 {
		writeErr(w, 400, "this proposal has no executable rollback commands")
		return
	}
	log, runErr := sshRun(req.Host, req.User, req.Password, rollbackCmds)
	if runErr != nil {
		log += "rollback failed: " + runErr.Error() + "\n"
		ev, _ := s.m.pg.InsertPatchApplyEvent(p.ID, "rollback", false, log)
		writeJSON(w, 200, map[string]any{"proposal": p, "event": ev, "applied": true})
		return
	}
	if err := s.m.pg.SetPatchProposalStatus(p.ID, "unfixed"); err != nil {
		writeErr(w, 500, err.Error())
		return
	}
	p.Status = "unfixed"
	ev, _ := s.m.pg.InsertPatchApplyEvent(p.ID, "rollback", true, log)
	writeJSON(w, 200, map[string]any{"proposal": p, "event": ev, "applied": false})
}

// autoApplyTaskProposals (Phase 3) applies every auto-appliable proposal
// belonging to one task, using one set of operator credentials. Each finding's
// host is taken from its own asset IPs (exactly one IP asset is required).
func (s *Server) autoApplyTaskProposals(w http.ResponseWriter, r *http.Request) {
	taskID := int64(atoiDefault(r.PathValue("id"), 0))
	if taskID <= 0 {
		writeErr(w, 400, "bad task id")
		return
	}
	var req struct {
		User     string `json:"user"`
		Password string `json:"password"`
	}
	r.Body = http.MaxBytesReader(w, r.Body, 32<<10)
	if err := json.NewDecoder(r.Body).Decode(&req); err != nil {
		writeErr(w, 400, "bad json: "+err.Error())
		return
	}
	if req.User == "" || req.Password == "" {
		writeErr(w, 400, "user and password are required (credentials are used once and never stored)")
		return
	}
	findings, err := s.m.pg.ListFindingsFiltered(db.FindingFilter{TaskID: fmt.Sprint(taskID)}, 500)
	if err != nil {
		writeErr(w, 500, err.Error())
		return
	}
	type result struct {
		FindingID int64  `json:"finding_id"`
		Host      string `json:"host,omitempty"`
		Applied   bool   `json:"applied"`
		Skipped   string `json:"skipped,omitempty"`
	}
	var results []result
	for _, f := range findings {
		p, err := s.m.pg.GetPatchProposal(f.ID)
		if err != nil || p == nil {
			continue
		}
		if !autoAppliable(p) {
			results = append(results, result{FindingID: f.ID, Skipped: "not auto-appliable (policy)"})
			continue
		}
		ips, err := s.m.pg.FindingAssetIPs(f.AssetIDs)
		if err != nil || len(ips) != 1 {
			results = append(results, result{FindingID: f.ID, Skipped: "finding does not have exactly one IP asset"})
			continue
		}
		_, applied := s.executeApply(p, ips[0], req.User, req.Password)
		results = append(results, result{FindingID: f.ID, Host: ips[0], Applied: applied})
	}
	writeJSON(w, 200, map[string]any{"results": results})
}
