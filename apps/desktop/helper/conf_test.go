package main

import (
	"net/netip"
	"strings"
	"testing"
)

const sample = `[Interface]
PrivateKey = kD0X3YHpvTq7cJ2s7r1o0Y5n0lQx1o9k2bT7tU3VXGc=
Address = 10.8.0.9/32
DNS = 1.1.1.1
MTU = 1280
Jc = 5
Jmin = 40
Jmax = 75
S1 = 28
S2 = 67
H1 = 1683873075
H2 = 601371293
H3 = 1062143158
H4 = 2977900877

[Peer]
PublicKey = kD0X3YHpvTq7cJ2s7r1o0Y5n0lQx1o9k2bT7tU3VXGc=
Endpoint = 203.0.113.5:443
AllowedIPs = 0.0.0.0/0, ::/0
PersistentKeepalive = 25
`

func TestParse(t *testing.T) {
	c, err := Parse(sample)
	if err != nil {
		t.Fatal(err)
	}
	if !c.FullTunnel() || c.MTU != 1280 || len(c.Awg) != 9 || c.DNS[0].String() != "1.1.1.1" {
		t.Fatalf("%+v", c)
	}
	ep, err := c.ResolveEndpoint()
	if err != nil || ep.String() != "203.0.113.5:443" {
		t.Fatal(ep, err)
	}
	u := c.UAPI(ep)
	for _, want := range []string{"private_key=903d17dd81e9bd3abb709daceebd68d18e67d25431d68f64d9b4fbb54dd55c67", "jc=5\n", "h4=2977900877\n", "endpoint=203.0.113.5:443\n", "allowed_ip=::/0\n", "persistent_keepalive_interval=25\n"} {
		if !strings.Contains(u, want) {
			t.Fatalf("UAPI lacks %q:\n%s", want, u)
		}
	}
	// the re-written config parses to the same thing
	c2, err := Parse(c.String())
	if err != nil || c2.String() != c.String() {
		t.Fatalf("round trip: %v\n%s", err, c.String())
	}
	_ = netip.Addr{}
}

func TestParseRejectsScripts(t *testing.T) {
	for _, bad := range []string{
		strings.Replace(sample, "MTU = 1280", "PostUp = calc.exe", 1),
		strings.Replace(sample, "[Peer]", "[Peer]\nPublicKey = x\n[Peer]", 1),
		strings.Replace(sample, "Endpoint = 203.0.113.5:443", "", 1),
		strings.Replace(sample, "Jc = 5", "Jc = 5\r\nfoo=1", 1),
	} {
		if _, err := Parse(bad); err == nil {
			t.Fatalf("accepted:\n%s", bad)
		}
	}
}
