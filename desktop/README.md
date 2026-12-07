# NEXUS ULTIMATE Ai Desktop

This directory is an additive Wails v2 desktop shell. It embeds the existing
Next.js static export and proxies `/api/*` to the local Go backend.

## Development

Start PostgreSQL and the backend first, then run the desktop shell:

```bash
cd desktop
wails dev
```

The backend defaults to `http://127.0.0.1:8787`. Override it with
`NEXUS_BACKEND_URL`. If a sibling `nexus-engine` executable exists, the shell
starts and stops it automatically.

## Package both executables

```bash
cd /path/to/project
go build -o desktop/build/bin/nexus-engine ./cmd/artex
cd desktop
wails build
```

The desktop executable is written to `build/bin/NEXUSAI`.

PostgreSQL remains an external service. Existing Docker deployments can keep
the backend in Docker and use only the desktop shell on the host.
