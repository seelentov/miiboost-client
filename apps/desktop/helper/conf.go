package main

import (
	"encoding/base64"
	"encoding/hex"
	"fmt"
	"net"
	"net/netip"
	"strconv"
	"strings"
)

// Config is an AmneziaWG client config with one peer. Parse takes only the keys listed below:
// the helper runs as root / SYSTEM and any local user may talk to it, so PostUp-style
// scripts or unknown options must never get through.
type Config struct {
	PrivateKey string // base64
	Addresses  []netip.Prefix
	DNS        []netip.Addr
	MTU        int
	Awg        [][2]string // obfuscation options, lower-case UAPI names (jc, s1, h1, i1...)
	Peer       Peer
	Bypass     []netip.Prefix // split tunneling: hosts routed around the tunnel (macOS, Linux)

	// Windows, never read from the config text
	AppsMode     string   // split tunneling by program: "except" | "only" | ""
	Apps         []string // C:\...\*.exe
	TableOff     bool     // the tunnel service adds no routes and no kill switch
	NoKillSwitch bool     // see dropKillSwitch
}

type Peer struct {
	PublicKey    string // base64
	PresharedKey string // base64, may be empty
	Endpoint     string // host:port
	AllowedIPs   []netip.Prefix
	Keepalive    int
}

var awgKeys = map[string]bool{
	"jc": true, "jmin": true, "jmax": true, "s1": true, "s2": true, "s3": true, "s4": true,
	"h1": true, "h2": true, "h3": true, "h4": true, "i1": true, "i2": true, "i3": true, "i4": true, "i5": true,
}

func Parse(text string) (*Config, error) {
	c := &Config{MTU: 1280}
	section := ""
	peers := 0
	for n, line := range strings.Split(text, "\n") {
		if i := strings.IndexByte(line, '#'); i >= 0 {
			line = line[:i]
		}
		line = strings.TrimSpace(line)
		if line == "" {
			continue
		}
		if strings.HasPrefix(line, "[") {
			section = strings.ToLower(strings.Trim(line, "[] "))
			if section == "peer" {
				peers++
			}
			continue
		}
		k, v, ok := strings.Cut(line, "=")
		if !ok {
			return nil, fmt.Errorf("line %d: no '='", n+1)
		}
		k, v = strings.ToLower(strings.TrimSpace(k)), strings.TrimSpace(v)
		var err error
		switch {
		case section == "interface" && k == "privatekey":
			c.PrivateKey, err = v, checkKey(v)
		case section == "interface" && k == "address":
			c.Addresses, err = prefixes(v)
		case section == "interface" && k == "dns":
			for _, s := range list(v) {
				a, e := netip.ParseAddr(s)
				if e != nil {
					continue // search domains are not supported; skip them
				}
				c.DNS = append(c.DNS, a)
			}
		case section == "interface" && k == "mtu":
			c.MTU, err = strconv.Atoi(v)
			if err == nil && (c.MTU < 576 || c.MTU > 1500) {
				err = fmt.Errorf("bad MTU")
			}
		case section == "interface" && awgKeys[k]:
			if strings.ContainsAny(v, "\n\r") {
				err = fmt.Errorf("bad value")
			}
			c.Awg = append(c.Awg, [2]string{k, v})
		case section == "interface" && k == "listenport":
			// the client picks a random port
		case section == "peer" && k == "publickey":
			c.Peer.PublicKey, err = v, checkKey(v)
		case section == "peer" && k == "presharedkey":
			c.Peer.PresharedKey, err = v, checkKey(v)
		case section == "peer" && k == "endpoint":
			_, _, err = net.SplitHostPort(v)
			c.Peer.Endpoint = v
		case section == "peer" && k == "allowedips":
			c.Peer.AllowedIPs, err = prefixes(v)
		case section == "peer" && k == "persistentkeepalive":
			c.Peer.Keepalive, err = strconv.Atoi(v)
		default:
			return nil, fmt.Errorf("line %d: option %q is not allowed", n+1, k)
		}
		if err != nil {
			return nil, fmt.Errorf("line %d (%s): %w", n+1, k, err)
		}
	}
	if peers != 1 || c.PrivateKey == "" || c.Peer.PublicKey == "" || c.Peer.Endpoint == "" || len(c.Addresses) == 0 {
		return nil, fmt.Errorf("config needs a private key, an address and exactly one peer with a key and an endpoint")
	}
	return c, nil
}

// String writes the config back in wg-quick format, only with the parsed (allowed) options.
func (c *Config) String() string {
	var b strings.Builder
	b.WriteString("[Interface]\nPrivateKey = " + c.PrivateKey + "\n")
	b.WriteString("Address = " + join(c.Addresses) + "\n")
	if len(c.DNS) > 0 {
		b.WriteString("DNS = " + join(c.DNS) + "\n")
	}
	fmt.Fprintf(&b, "MTU = %d\n", c.MTU)
	if c.TableOff {
		b.WriteString("Table = off\n")
	}
	for _, kv := range c.Awg {
		fmt.Fprintf(&b, "%s = %s\n", awgName(kv[0]), kv[1])
	}
	b.WriteString("\n[Peer]\nPublicKey = " + c.Peer.PublicKey + "\n")
	if c.Peer.PresharedKey != "" {
		b.WriteString("PresharedKey = " + c.Peer.PresharedKey + "\n")
	}
	b.WriteString("Endpoint = " + c.Peer.Endpoint + "\n")
	b.WriteString("AllowedIPs = " + join(c.Peer.AllowedIPs) + "\n")
	if c.Peer.Keepalive > 0 {
		fmt.Fprintf(&b, "PersistentKeepalive = %d\n", c.Peer.Keepalive)
	}
	return b.String()
}

// UAPI is the amneziawg-go device configuration, with the endpoint already resolved.
func (c *Config) UAPI(endpoint netip.AddrPort) string {
	var b strings.Builder
	fmt.Fprintf(&b, "private_key=%s\nreplace_peers=true\n", hexKey(c.PrivateKey))
	for _, kv := range c.Awg {
		fmt.Fprintf(&b, "%s=%s\n", kv[0], kv[1])
	}
	fmt.Fprintf(&b, "public_key=%s\n", hexKey(c.Peer.PublicKey))
	if c.Peer.PresharedKey != "" {
		fmt.Fprintf(&b, "preshared_key=%s\n", hexKey(c.Peer.PresharedKey))
	}
	fmt.Fprintf(&b, "endpoint=%s\npersistent_keepalive_interval=%d\nreplace_allowed_ips=true\n", endpoint, c.Peer.Keepalive)
	for _, p := range c.Peer.AllowedIPs {
		fmt.Fprintf(&b, "allowed_ip=%s\n", p)
	}
	return b.String()
}

// ResolveEndpoint returns the peer address, preferring IPv4 (client addresses are IPv4).
func (c *Config) ResolveEndpoint() (netip.AddrPort, error) {
	host, port, _ := net.SplitHostPort(c.Peer.Endpoint)
	p, err := strconv.ParseUint(port, 10, 16)
	if err != nil {
		return netip.AddrPort{}, fmt.Errorf("bad endpoint port")
	}
	if a, err := netip.ParseAddr(host); err == nil {
		return netip.AddrPortFrom(a, uint16(p)), nil
	}
	ips, err := net.LookupIP(host)
	if err != nil || len(ips) == 0 {
		return netip.AddrPort{}, fmt.Errorf("resolve %s: %v", host, err)
	}
	pick := ips[0]
	for _, ip := range ips {
		if ip.To4() != nil {
			pick = ip
			break
		}
	}
	a, _ := netip.AddrFromSlice(pick)
	return netip.AddrPortFrom(a.Unmap(), uint16(p)), nil
}

// FullTunnel reports whether the peer takes all IPv4 traffic.
func (c *Config) FullTunnel() bool {
	for _, p := range c.Peer.AllowedIPs {
		if p.Addr().Is4() && p.Bits() == 0 {
			return true
		}
	}
	return false
}

func checkKey(v string) error {
	k, err := base64.StdEncoding.DecodeString(v)
	if err != nil || len(k) != 32 {
		return fmt.Errorf("bad key")
	}
	return nil
}

func hexKey(v string) string {
	k, _ := base64.StdEncoding.DecodeString(v)
	return hex.EncodeToString(k)
}

func list(v string) []string {
	var out []string
	for _, s := range strings.Split(v, ",") {
		if s = strings.TrimSpace(s); s != "" {
			out = append(out, s)
		}
	}
	return out
}

func prefixes(v string) ([]netip.Prefix, error) {
	var out []netip.Prefix
	for _, s := range list(v) {
		if !strings.Contains(s, "/") {
			a, err := netip.ParseAddr(s)
			if err != nil {
				return nil, err
			}
			out = append(out, netip.PrefixFrom(a, a.BitLen()))
			continue
		}
		p, err := netip.ParsePrefix(s)
		if err != nil {
			return nil, err
		}
		out = append(out, p)
	}
	return out, nil
}

func join[T fmt.Stringer](xs []T) string {
	s := make([]string, len(xs))
	for i, x := range xs {
		s[i] = x.String()
	}
	return strings.Join(s, ", ")
}

func awgName(k string) string {
	switch k {
	case "jc":
		return "Jc"
	case "jmin":
		return "Jmin"
	case "jmax":
		return "Jmax"
	}
	return strings.ToUpper(k)
}
