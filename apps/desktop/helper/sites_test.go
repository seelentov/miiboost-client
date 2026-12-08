package main

import (
	"net/netip"
	"testing"
)

func TestExclude(t *testing.T) {
	all := []netip.Prefix{netip.MustParsePrefix("0.0.0.0/0"), netip.MustParsePrefix("::/0")}
	holes := []netip.Prefix{netip.MustParsePrefix("95.163.1.2/32"), netip.MustParsePrefix("1.1.1.1/32")}
	got := exclude(all, holes)
	for _, h := range holes {
		for _, p := range got {
			if p.Contains(h.Addr()) {
				t.Fatalf("%s still routed via %s", h, p)
			}
		}
	}
	for _, a := range []string{"8.8.8.8", "95.163.1.1", "95.163.1.3", "1.1.1.0", "255.255.255.255", "0.0.0.0"} {
		ok := false
		for _, p := range got {
			ok = ok || p.Contains(netip.MustParseAddr(a))
		}
		if !ok {
			t.Fatalf("%s lost from the tunnel", a)
		}
	}
	if got[len(got)-1] != netip.MustParsePrefix("::/0") {
		t.Fatal("IPv6 prefix must stay")
	}
	if len(exclude(all, nil)) != 2 {
		t.Fatal("no holes must keep the list")
	}
}

func TestApplySitesOnlyKeepsFullWhenNothingResolves(t *testing.T) {
	c := &Config{Peer: Peer{AllowedIPs: []netip.Prefix{netip.MustParsePrefix("0.0.0.0/0")}}}
	applySites(c, "only", []string{"no-such-host.invalid"})
	if !c.FullTunnel() {
		t.Fatal("an unresolved list must not cut the tunnel")
	}
}

func TestResolveSitesTakesIPs(t *testing.T) {
	got := resolveSites([]string{"203.0.113.77/24", "198.51.100.5"})
	want := []netip.Prefix{netip.MustParsePrefix("198.51.100.5/32"), netip.MustParsePrefix("203.0.113.0/24")}
	if len(got) != 2 || got[0] != want[0] || got[1] != want[1] {
		t.Fatalf("got %v, want %v", got, want)
	}
	// a /24 hole: the prefixes left around it never cover it
	for _, p := range exclude([]netip.Prefix{netip.MustParsePrefix("0.0.0.0/0")}, got[1:]) {
		if p.Overlaps(got[1]) {
			t.Fatalf("%v overlaps the hole", p)
		}
	}
}
