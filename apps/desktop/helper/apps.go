package main

import (
	"encoding/binary"
	"net/netip"
	"regexp"
	"runtime"
	"unicode/utf16"
)

const maxApps = 100

// a local drive only: the helper opens the path as SYSTEM, a \\server\share would send its credentials there
var exePath = regexp.MustCompile(`(?i)^[a-z]:\\[^/:*?"<>|]+\.exe$`)

// applyApps is split tunneling by program: "except" lets the picked .exe files bypass the tunnel, "only"
// sends just them through it. Windows only: macOS and Linux have no per-program routing we can ship.
func applyApps(c *Config, mode string, apps []string) {
	if runtime.GOOS != "windows" || mode != "except" && mode != "only" {
		return
	}
	if apps = cleanApps(apps); len(apps) > 0 {
		c.AppsMode, c.Apps = mode, apps
	}
}

func cleanApps(apps []string) []string {
	var out []string
	for _, a := range apps {
		if exePath.MatchString(a) && len(out) < maxApps {
			out = append(out, a)
		}
	}
	return out
}

// the tunnel's own IPv6 address when the kill switch is off; nothing answers on it
var ulaAddr = netip.MustParsePrefix("fd6d:6969:626f::2/128")

// dropKillSwitch lets some traffic go around the tunnel on Windows. The tunnel service blocks everything
// outside it as soon as AllowedIPs has a /0; two halves route the same but don't trigger that. IPv6 then
// needs an address on the tunnel to be routed into it (the server drops it) instead of leaking past it.
func (c *Config) dropKillSwitch() {
	c.NoKillSwitch = true
	var out []netip.Prefix
	for _, p := range c.Peer.AllowedIPs {
		if p.Bits() > 0 {
			out = append(out, p)
		} else if p.Addr().Is4() {
			out = append(out, netip.MustParsePrefix("0.0.0.0/1"), netip.MustParsePrefix("128.0.0.0/1"))
		} else {
			out = append(out, netip.MustParsePrefix("::/1"), netip.MustParsePrefix("8000::/1"))
		}
	}
	c.Peer.AllowedIPs = out
	if !c.address(false).IsValid() {
		c.Addresses = append(c.Addresses, ulaAddr)
	}
}

// address is the tunnel's first IPv4 or IPv6 address, or the zero Addr.
func (c *Config) address(v4 bool) netip.Addr {
	for _, a := range c.Addresses {
		if a.Addr().Is4() == v4 {
			return a.Addr()
		}
	}
	return netip.Addr{}
}

// packNames builds the driver's buffers: {count, total bytes}, one entry per name (the words of prefix,
// then the name's offset and byte length), then the UTF-16 names. Every field is 8 bytes with padding.
func packNames(prefix [][]uint64, names []string) []byte {
	le := binary.LittleEndian
	var entries, text []byte
	for i, n := range names {
		if prefix != nil {
			for _, w := range prefix[i] {
				entries = le.AppendUint64(entries, w)
			}
		}
		u := utf16.Encode([]rune(n))
		entries = le.AppendUint64(entries, uint64(len(text)))
		entries = le.AppendUint64(entries, uint64(2*len(u)))
		for _, c := range u {
			text = le.AppendUint16(text, c)
		}
	}
	b := le.AppendUint64(nil, uint64(len(names)))
	b = le.AppendUint64(b, uint64(16+len(entries)+len(text)))
	return append(append(b, entries...), text...)
}
