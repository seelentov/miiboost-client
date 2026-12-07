package main

import (
	"fmt"
	"net"
	"net/netip"
	"strings"
)

const tunName = "utun"
const sockPath = "/var/run/miiboost.sock"

func listenUnix(path string) (net.Listener, error) { return net.Listen("unix", path) }

// netUp follows wg-quick's darwin script: address on the utun, a host route to the server via the
// current gateway, 0/1 + 128/1 through the tunnel, DNS on every network service.
func netUp(ifname string, c *Config, ep netip.Addr, undo func(func())) error {
	for _, a := range c.Addresses {
		if a.Addr().Is6() {
			run("ifconfig", ifname, "inet6", a.String(), "alias")
			continue
		}
		if err := run("ifconfig", ifname, "inet", a.String(), a.Addr().String(), "alias"); err != nil {
			return err
		}
	}
	if err := run("ifconfig", ifname, "up"); err != nil {
		return err
	}
	if !c.FullTunnel() {
		for _, p := range c.Peer.AllowedIPs {
			if p.Addr().Is4() {
				run("route", "-q", "-n", "add", "-inet", p.String(), "-interface", ifname)
			}
		}
		return setDNS(c, undo)
	}
	// shortcut: the gateway is read once; switching Wi-Fi networks needs a reconnect
	gw := ""
	for _, line := range strings.Split(output("route", "-n", "get", "default"), "\n") {
		if k, v, ok := strings.Cut(strings.TrimSpace(line), ":"); ok && k == "gateway" {
			gw = strings.TrimSpace(v)
		}
	}
	if gw == "" {
		return fmt.Errorf("no default gateway")
	}
	if err := run("route", "-q", "-n", "add", "-inet", ep.String()+"/32", "-gateway", gw); err != nil {
		return err
	}
	undo(func() { run("route", "-q", "-n", "delete", "-inet", ep.String()+"/32") })
	for _, h := range c.Bypass {
		if run("route", "-q", "-n", "add", "-inet", h.String(), "-gateway", gw) == nil {
			undo(func() { run("route", "-q", "-n", "delete", "-inet", h.String()) })
		}
	}
	for _, p := range []string{"0.0.0.0/1", "128.0.0.0/1"} {
		if err := run("route", "-q", "-n", "add", "-inet", p, "-interface", ifname); err != nil {
			return err
		}
	}
	// IPv6 into the tunnel too (the server drops it): otherwise sites would see the real address
	run("route", "-q", "-n", "add", "-inet6", "::/1", "-interface", ifname)
	run("route", "-q", "-n", "add", "-inet6", "8000::/1", "-interface", ifname)
	return setDNS(c, undo)
}

func setDNS(c *Config, undo func(func())) error {
	if len(c.DNS) == 0 {
		return nil
	}
	dns := make([]string, len(c.DNS))
	for i, d := range c.DNS {
		dns[i] = d.String()
	}
	lines := strings.Split(output("networksetup", "-listallnetworkservices"), "\n")
	for _, svc := range lines[1:] { // the first line is a notice
		svc = strings.TrimSpace(svc)
		if svc == "" || strings.HasPrefix(svc, "*") { // "*" = disabled service
			continue
		}
		prev := strings.Fields(output("networksetup", "-getdnsservers", svc))
		if len(prev) > 0 && net.ParseIP(prev[0]) == nil { // "There aren't any DNS Servers set on ..."
			prev = []string{"Empty"}
		}
		if run("networksetup", append([]string{"-setdnsservers", svc}, dns...)...) == nil {
			s, p := svc, prev
			undo(func() { run("networksetup", append([]string{"-setdnsservers", s}, p...)...) })
		}
	}
	return nil
}
