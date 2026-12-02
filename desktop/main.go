package main

import (
	"embed"
	"log"

	"github.com/wailsapp/wails/v2"
	"github.com/wailsapp/wails/v2/pkg/options"
	"github.com/wailsapp/wails/v2/pkg/options/assetserver"
	"github.com/wailsapp/wails/v2/pkg/options/linux"
)

//go:embed all:frontend/dist
var assets embed.FS

//go:embed build/appicon.png
var appIcon []byte

func main() {
	app := NewDesktopApp()
	err := wails.Run(&options.App{
		Title:             "NEXUS ULTIMATE Ai",
		Width:             1440,
		Height:            920,
		MinWidth:          1080,
		MinHeight:         700,
		DisableResize:     false,
		Fullscreen:        false,
		Frameless:         false,
		StartHidden:       false,
		HideWindowOnClose: false,
		BackgroundColour:  &options.RGBA{R: 2, G: 2, B: 4, A: 255},
		AssetServer: &assetserver.Options{
			Assets:     assets,
			Handler:    app.APIProxy(),
			Middleware: app.AssetMiddleware(),
		},
		Linux:      &linux.Options{Icon: appIcon},
		OnStartup:  app.Startup,
		OnShutdown: app.Shutdown,
		Bind:       []any{app},
	})
	if err != nil {
		log.Fatal(err)
	}
}
