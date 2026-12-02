package main

import (
	"context"
	"errors"
	"fmt"
	"net/http"
	"net/http/httputil"
	"net/url"
	"os"
	"os/exec"
	"path/filepath"
	"runtime"
	"strings"
	"sync"
	"sync/atomic"
	"time"

	"github.com/wailsapp/wails/v2/pkg/options/assetserver"
)

const defaultBackendURL = "http://127.0.0.1:8787"

type DesktopApp struct {
	mu         sync.Mutex
	ctx        context.Context
	backendURL *url.URL
	engine     *exec.Cmd
	engineDone chan error
}

type DesktopStatus struct {
	BackendURL     string `json:"backend_url"`
	BackendReady   bool   `json:"backend_ready"`
	ManagedBackend bool   `json:"managed_backend"`
	Message        string `json:"message"`
}

func NewDesktopApp() *DesktopApp {
	raw := strings.TrimSpace(os.Getenv("NEXUS_BACKEND_URL"))
	if raw == "" {
		raw = defaultBackendURL
	}
	target, err := url.Parse(raw)
	if err != nil || target.Scheme == "" || target.Host == "" {
		target, _ = url.Parse(defaultBackendURL)
	}
	return &DesktopApp{backendURL: target}
}

func (a *DesktopApp) Startup(ctx context.Context) {
	a.mu.Lock()
	a.ctx = ctx
	a.mu.Unlock()
	_ = a.startBundledBackend()
}

func (a *DesktopApp) Shutdown(context.Context) {
	a.mu.Lock()
	cmd := a.engine
	a.engine = nil
	a.mu.Unlock()
	if cmd == nil || cmd.Process == nil {
		return
	}
	_ = cmd.Process.Signal(os.Interrupt)
	select {
	case <-a.engineDone:
	case <-time.After(5 * time.Second):
		_ = cmd.Process.Kill()
	}
}

// Status is available to the frontend through Wails bindings and is also useful
// from the browser developer console while diagnosing a desktop installation.
func (a *DesktopApp) Status() DesktopStatus {
	a.mu.Lock()
	managed := a.engine != nil
	target := a.backendURL.String()
	a.mu.Unlock()
	client := http.Client{Timeout: 1200 * time.Millisecond}
	resp, err := client.Get(target + "/api/health")
	if err == nil {
		resp.Body.Close()
	}
	ready := err == nil && resp.StatusCode >= 200 && resp.StatusCode < 500
	message := "Backend is ready"
	if !ready {
		message = "Backend is unavailable. Start the service or bundle nexus-engine next to this application."
	}
	return DesktopStatus{BackendURL: target, BackendReady: ready, ManagedBackend: managed, Message: message}
}

func (a *DesktopApp) APIProxy() http.Handler {
	proxy := httputil.NewSingleHostReverseProxy(a.backendURL)
	proxy.ErrorHandler = func(w http.ResponseWriter, _ *http.Request, err error) {
		w.Header().Set("Content-Type", "application/json")
		w.WriteHeader(http.StatusBadGateway)
		_, _ = fmt.Fprintf(w, `{"error":%q,"desktop":true}`, "NEXUS backend unavailable: "+err.Error())
	}
	return http.HandlerFunc(func(w http.ResponseWriter, r *http.Request) {
		if !strings.HasPrefix(r.URL.Path, "/api/") {
			http.NotFound(w, r)
			return
		}
		proxy.ServeHTTP(w, r)
	})
}

// AssetMiddleware serves the startup screen once and maps extensionless Next.js routes such as /login to the
// trailing-slash directories emitted by `next build` with output=export.
// API paths and real asset filenames are left untouched.
func (a *DesktopApp) AssetMiddleware() assetserver.Middleware {
	var startupShown atomic.Bool
	return func(next http.Handler) http.Handler {
		return http.HandlerFunc(func(w http.ResponseWriter, r *http.Request) {
			path := r.URL.Path
			if path == "/" && r.Method == http.MethodGet && startupShown.CompareAndSwap(false, true) {
				copy := r.Clone(r.Context())
				copy.URL.Path = "/startup.html"
				w.Header().Set("Cache-Control", "no-store")
				next.ServeHTTP(w, copy)
				return
			}
			if path != "/" && !strings.HasPrefix(path, "/api/") &&
				!strings.HasSuffix(path, "/") && filepath.Ext(path) == "" {
				copy := r.Clone(r.Context())
				copy.URL.Path = path + "/"
				next.ServeHTTP(w, copy)
				return
			}
			next.ServeHTTP(w, r)
		})
	}
}

func (a *DesktopApp) startBundledBackend() error {
	if a.Status().BackendReady {
		return nil
	}
	path, err := bundledEnginePath()
	if err != nil {
		return err
	}
	dataDir, err := os.UserConfigDir()
	if err != nil {
		return err
	}
	dataDir = filepath.Join(dataDir, "NEXUS ULTIMATE Ai", "data")
	if err := os.MkdirAll(dataDir, 0o700); err != nil {
		return err
	}
	cmd := exec.Command(path, "-addr", a.backendURL.Host, "-data", dataDir)
	cmd.Stdout = os.Stdout
	cmd.Stderr = os.Stderr
	cmd.Env = os.Environ()
	if err := cmd.Start(); err != nil {
		return err
	}
	a.mu.Lock()
	a.engine = cmd
	a.engineDone = make(chan error, 1)
	done := a.engineDone
	a.mu.Unlock()
	go func() { done <- cmd.Wait() }()
	return nil
}

func bundledEnginePath() (string, error) {
	if configured := strings.TrimSpace(os.Getenv("NEXUS_BACKEND_COMMAND")); configured != "" {
		if filepath.IsAbs(configured) {
			return configured, nil
		}
		return exec.LookPath(configured)
	}
	exe, err := os.Executable()
	if err != nil {
		return "", err
	}
	name := "nexus-engine"
	if runtime.GOOS == "windows" {
		name += ".exe"
	}
	path := filepath.Join(filepath.Dir(exe), name)
	if info, err := os.Stat(path); err == nil && !info.IsDir() {
		return path, nil
	}
	return "", errors.New("bundled backend not found")
}
