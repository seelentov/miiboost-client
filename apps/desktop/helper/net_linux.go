package main

import (
	"fmt"
	"net"
	"net/netip"
	"os"
	"os/exec"
	"strings"
)

const tunName = "miiboost"
const sockPath = "/run/miiboost.sock"

func listenUnix(path string) (net.Listener, error) { return net.Listen("unix", path) }

// netUp: address, a host route to the server via the current gateway, 0/1 + 128/1 through the tunnel
// (more specific than the default route, which stays untouched), DNS through systemd-resolved.
func netUp(ifname string, c *Config, ep netip.Addr, undo func(func())) error {
	for _, a := range c.Addresses {
		fam := "-4"
		if a.Addr().Is6() {
			fam = "-6"
		}
		if err := run("ip", fam, "address", "add", a.String(), "dev", ifname); err != nil {
			return err
		}
	}
	if err := run("ip", "link", "set", "dev", ifname, "up"); err != nil {
		return err
	}
	if !c.FullTunnel() {
		for _, p := range c.Peer.AllowedIPs {
			run("ip", "route", "add", p.String(), "dev", ifname)
		}
		return setDNS(ifname, c, undo)
	}
	// "1.2.3.4 via 192.168.1.1 dev wlp2s0 src ..." or "1.2.3.4 dev eth0 src ..." (on-link)
	// shortcut: the gateway is read once; switching Wi-Fi networks needs a reconnect
	f := strings.Fields(output("ip", "-4", "route", "get", ep.String()))
	args := []string{"-4", "route", "replace", ep.String() + "/32"}
	for i := 0; i+1 < len(f); i++ {
		if f[i] == "via" || f[i] == "dev" {
			args = append(args, f[i], f[i+1])
		}
	}
	if len(args) == 4 {
		return fmt.Errorf("no route to the server %s", ep)
	}
	if err := run("ip", args...); err != nil {
		return err
	}
	undo(func() { run("ip", "-4", "route", "del", ep.String()+"/32") })
	for _, h := range c.Bypass {
		hargs := append([]string{"-4", "route", "replace", h.String()}, args[4:]...)
		if run("ip", hargs...) == nil {
			undo(func() { run("ip", "-4", "route", "del", h.String()) })
		}
	}
	for _, p := range []string{"0.0.0.0/1", "128.0.0.0/1"} {
		if err := run("ip", "-4", "route", "add", p, "dev", ifname); err != nil {
			return err
		}
	}
	// IPv6 goes into the tunnel too (the server drops it): otherwise sites would see the real address
	run("ip", "-6", "route", "add", "::/1", "dev", ifname)
	run("ip", "-6", "route", "add", "8000::/1", "dev", ifname)
	return setDNS(ifname, c, undo)
}

func setDNS(ifname string, c *Config, undo func(func())) error {
	if len(c.DNS) == 0 {
		return nil
	}
	if _, err := exec.LookPath("resolvectl"); err == nil && run("resolvectl", "status") == nil {
		args := []string{"dns", ifname}
		for _, d := range c.DNS {
			args = append(args, d.String())
		}
		if err := run("resolvectl", args...); err != nil {
			return err
		}
		run("resolvectl", "domain", ifname, "~.")
		run("resolvectl", "default-route", ifname, "true")
		undo(func() { run("resolvectl", "revert", ifname) })
		return nil
	}
	// no systemd-resolved: write resolv.conf and put the old one back on disconnect
	const p = "/etc/resolv.conf"
	old, err := os.ReadFile(p)
	if err != nil {
		return nil // no resolver config to replace; DNS keeps working, just outside the tunnel
	}
	var b strings.Builder
	b.WriteString("# written by Mii Boost while connected\n")
	for _, d := range c.DNS {
		b.WriteString("nameserver " + d.String() + "\n")
	}
	if err := os.WriteFile(p, []byte(b.String()), 0o644); err != nil {
		return nil
	}
	undo(func() { os.WriteFile(p, old, 0o644) })
	return nil
}
