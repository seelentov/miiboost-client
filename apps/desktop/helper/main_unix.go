//go:build linux || darwin

// mii-helper: the privileged part of Mii Boost for desktop. Linux: a systemd service installed by the
// .deb/.rpm. macOS: a LaunchDaemon the app installs on the first connect (admin password once).
package main

import (
	"fmt"
	"log"
	"os"
	"os/signal"
	"syscall"
)

func main() {
	log.SetFlags(0)
	cmd := ""
	if len(os.Args) > 1 {
		cmd = os.Args[1]
	}
	var err error
	switch cmd {
	case "serve":
		err = serveUnix(sockPath)
	case "install":
		err = install()
	case "uninstall":
		err = uninstall()
	case "version":
		fmt.Println(version)
	default:
		err = fmt.Errorf("usage: mii-helper serve|install|uninstall|version")
	}
	if err != nil {
		log.Fatal(err)
	}
}

func waitSignal(cleanup func()) {
	ch := make(chan os.Signal, 1)
	signal.Notify(ch, syscall.SIGINT, syscall.SIGTERM)
	<-ch
	cleanup()
	os.Exit(0)
}
