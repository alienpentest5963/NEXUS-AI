# NEXUS AI

An unofficial community fork of **ARTEX**, the LLM-driven autonomous penetration
testing system originally released by **Autumn-27** under the AGPL-3.0 license
(July 2026). The original repository was removed by its author in October 2026;
this fork is based on the last AGPL-3.0 open-source release and is maintained
independently. It is not affiliated with or endorsed by the original author.

**License: AGPL-3.0** — see the `LICENSE` file. In short: you may use, modify
and redistribute this software, but derivative works must also be open-sourced
under AGPL-3.0, and if you offer a modified version to users over a network,
you must make the corresponding source code available to them.

Use only on systems you own or are explicitly authorized to test.

## What this fork changes

Compared to the original ARTEX release, this fork adds/changes:

- **Desktop distribution** — packaged and branded as the "NEXUS AI" desktop
  application (Wails), with a Japanese interface.
- **Operations console (`/console`)** — a single-screen console in place of
  multi-screen navigation: phase rail always visible, findings/status
  counters pinned in the header, all activity streaming into one terminal
  view with filter chips, and pending approvals handled inline.
- **QuickStart task creation** — guided task setup with preflight checks
  (scope/goal validation, LLM profile check, backend health) before a run
  starts. Task deadlines are deferred while an approval is pending instead
  of expiring.
- **Patch advisor** — for each finding, an AI-generated remediation proposal
  (summary, before/after, apply/rollback steps, confidence score), with:
  - Apply on the live host over SSH — credentials are per-request and never
    stored; a snapshot/backup is taken first, a health check runs after
    applying, and failure triggers automatic rollback.
  - Verify-fix re-checks, long-term memory of verified fixes per
    vulnerability class, and CVE enrichment (NVD CVSS + Exploit-DB links).
  - Batch auto-apply, restricted server-side to low-risk, reversible
    configuration fixes (confidence ≥ 85).
  - `.patch` download of the proposed change and a Markdown patch report
    bundling the evidence, references, diff and the full apply/verify log.

Everything else — the assessment engine, agents and data model — is the
original ARTEX work by Autumn-27 and contributors.

## Credits

- Original software: ARTEX by Autumn-27 (AGPL-3.0).
- Fork additions (console UI, QuickStart, patch advisor): Zer0.
