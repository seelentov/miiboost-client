//go:build linux || darwin

package main

import (
	"fmt"
	"log"
	"os"
	"os/exec"
	"strings"
	"sync"

	"github.com/amnezia-vpn/amneziawg-go/conn"
	"github.com/amnezia-vpn/amneziawg-go/device"
	"github.com/amnezia-vpn/amneziawg-go/tun"
)

// unixTunnel runs amneziawg-go in this (root) process and sets up addresses, routes and DNS
// with the system tools, like wg-quick does.
type unixTunnel struct {
	mu   sync.Mutex
	dev  *device.Device
	undo []func()
}

func (t *unixTunnel) Up(c *Config) error {
	t.Down()
	ep, err := c.ResolveEndpoint()
	if err != nil {
		return err
	}
	td, err := tun.CreateTUN(tunName, c.MTU)
	if err != nil {
		return fmt.Errorf("create interface: %w", err)
	}
	name, _ := td.Name()
	dev := device.NewDevice(td, conn.NewDefaultBind(), device.NewLogger(device.LogLevelError, "awg: "))
	if err := dev.IpcSet(c.UAPI(ep)); err != nil {
		dev.Close()
		return fmt.Errorf("configure: %w", err)
	}
	if err := dev.Up(); err != nil {
		dev.Close()
		return err
	}
	t.mu.Lock()
	t.dev = dev
	t.mu.Unlock()
	if err := netUp(name, c, ep.Addr(), t.addUndo); err != nil {
		t.Down()
		return fmt.Errorf("network setup: %w", err)
	}
	log.Printf("up on %s, endpoint %s", name, ep)
	return nil
}

func (t *unixTunnel) addUndo(f func()) {
	t.mu.Lock()
	t.undo = append(t.undo, f)
	t.mu.Unlock()
}

func (t *unixTunnel) Down() error {
	t.mu.Lock()
	undo, dev := t.undo, t.dev
	t.undo, t.dev = nil, nil
	t.mu.Unlock()
	for i := len(undo) - 1; i >= 0; i-- {
		undo[i]()
	}
	if dev != nil {
		dev.Close() // removes the interface and its routes
		log.Printf("down")
	}
	return nil
}

func (t *unixTunnel) Status() Status {
	t.mu.Lock()
	dev := t.dev
	t.mu.Unlock()
	if dev == nil {
		return Status{}
	}
	s, err := dev.IpcGet()
	if err != nil {
		return Status{Connected: true}
	}
	return parseUAPIStatus(s)
}

// run executes a system command; the output goes into the error.
func run(name string, args ...string) error {
	out, err := exec.Command(name, args...).CombinedOutput()
	if err != nil {
		return fmt.Errorf("%s %s: %v: %s", name, strings.Join(args, " "), err, strings.TrimSpace(string(out)))
	}
	return nil
}

func output(name string, args ...string) string {
	out, _ := exec.Command(name, args...).Output()
	return string(out)
}

// serveUnix listens on a socket every local user may use: the app runs as the desktop user.
func serveUnix(path string) error {
	os.Remove(path)
	l, err := listenUnix(path)
	if err != nil {
		return err
	}
	if err := os.Chmod(path, 0o666); err != nil {
		return err
	}
	t := &unixTunnel{}
	go waitSignal(func() { t.Down(); os.Remove(path) })
	serve(l, t)
	return nil
}
