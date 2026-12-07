package server

import (
	"encoding/json"
	"fmt"
	"net/http"
	"regexp"
	"strings"
	"time"

	"github.com/Autumn-27/artex/db"
)

// Finding references (NEXUS patch feature, Phase 5: exploit-DB / web linkage).
// CVE identifiers are extracted from the finding's own text; each CVE is
// enriched from the NVD API (cached in cve_cache) and linked to its NVD page
// and Exploit-DB search. No API key is used; when NVD is unreachable the links
// are still returned without scores.

var cvePattern = regexp.MustCompile(`(?i)CVE-\d{4}-\d{4,7}`)

func extractCVEs(f *db.DBFinding) []string {
	text := strings.Join([]string{f.VulnClass, f.Name, f.Summary, f.Evidence, f.Report}, "\n")
	seen := map[string]bool{}
	var out []string
	for _, m := range cvePattern.FindAllString(text, -1) {
		cve := strings.ToUpper(m)
		if !seen[cve] {
			seen[cve] = true
			out = append(out, cve)
		}
	}
	return out
}

type findingReference struct {
	CVE         string   `json:"cve"`
	CVSS        *float64 `json:"cvss,omitempty"`
	Severity    string   `json:"severity,omitempty"`
	Description string   `json:"description,omitempty"`
	NVDURL      string   `json:"nvd_url"`
	ExploitDBURL string  `json:"exploitdb_url"`
}

type nvdResponse struct {
	Vulnerabilities []struct {
		CVE struct {
			Descriptions []struct {
				Lang  string `json:"lang"`
				Value string `json:"value"`
			} `json:"descriptions"`
			Metrics struct {
				CVSS31 []struct {
					CVSSData struct {
						BaseScore    float64 `json:"baseScore"`
						BaseSeverity string  `json:"baseSeverity"`
					} `json:"cvssData"`
				} `json:"cvssMetricV31"`
				CVSS30 []struct {
					CVSSData struct {
						BaseScore    float64 `json:"baseScore"`
						BaseSeverity string  `json:"baseSeverity"`
					} `json:"cvssData"`
				} `json:"cvssMetricV30"`
				CVSS2 []struct {
					CVSSData struct {
						BaseScore    float64 `json:"baseScore"`
						BaseSeverity string  `json:"baseSeverity"`
					} `json:"cvssData"`
				} `json:"cvssMetricV2"`
			} `json:"metrics"`
		} `json:"cve"`
	} `json:"vulnerabilities"`
}

func fetchNVD(cve string) (*db.CVECacheEntry, error) {
	client := &http.Client{Timeout: 10 * time.Second}
	req, err := http.NewRequest("GET", "https://services.nvd.nist.gov/rest/json/cves/2.0?cveId="+cve, nil)
	if err != nil {
		return nil, err
	}
	req.Header.Set("User-Agent", "NEXUS-AI patch advisor")
	resp, err := client.Do(req)
	if err != nil {
		return nil, err
	}
	defer resp.Body.Close()
	if resp.StatusCode != 200 {
		return nil, fmt.Errorf("nvd status %d", resp.StatusCode)
	}
	var body nvdResponse
	if err := json.NewDecoder(resp.Body).Decode(&body); err != nil {
		return nil, err
	}
	if len(body.Vulnerabilities) == 0 {
		return nil, fmt.Errorf("cve not found in NVD")
	}
	c := body.Vulnerabilities[0].CVE
	e := &db.CVECacheEntry{CVE: cve}
	for _, d := range c.Descriptions {
		if d.Lang == "en" {
			e.Description = d.Value
			break
		}
	}
	pick := func(score float64, sev string) {
		if e.CVSS == nil && score > 0 {
			s := score
			e.CVSS = &s
			e.Severity = sev
		}
	}
	if len(c.Metrics.CVSS31) > 0 {
		pick(c.Metrics.CVSS31[0].CVSSData.BaseScore, c.Metrics.CVSS31[0].CVSSData.BaseSeverity)
	}
	if len(c.Metrics.CVSS30) > 0 {
		pick(c.Metrics.CVSS30[0].CVSSData.BaseScore, c.Metrics.CVSS30[0].CVSSData.BaseSeverity)
	}
	if len(c.Metrics.CVSS2) > 0 {
		pick(c.Metrics.CVSS2[0].CVSSData.BaseScore, c.Metrics.CVSS2[0].CVSSData.BaseSeverity)
	}
	return e, nil
}

func (s *Server) findingReferences(w http.ResponseWriter, r *http.Request) {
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
	refs := []findingReference{}
	for _, cve := range extractCVEs(f) {
		ref := findingReference{
			CVE:          cve,
			NVDURL:       "https://nvd.nist.gov/vuln/detail/" + cve,
			ExploitDBURL: "https://www.exploit-db.com/search?cve=" + cve,
		}
		entry, err := s.m.pg.GetCVECache(cve)
		if err != nil {
			writeErr(w, 500, err.Error())
			return
		}
		if entry == nil {
			if fetched, ferr := fetchNVD(cve); ferr == nil {
				_ = s.m.pg.PutCVECache(fetched)
				entry = fetched
			}
		}
		if entry != nil {
			ref.CVSS = entry.CVSS
			ref.Severity = entry.Severity
			ref.Description = entry.Description
		}
		refs = append(refs, ref)
	}
	writeJSON(w, 200, map[string]any{"references": refs})
}
