package main

import (
	"context"
	"log"
	"net"
	"net/netip"
	"runtime"
	"sort"
	"sync"
	"time"

	"golang.org/x/net/idna"
)

const maxSites = 50

// applySites is split tunneling by site. AmneziaWG routes by IP, so the sites are resolved now, at connect:
// "except" sends their addresses around the tunnel, "only" sends just them through it.
// shortcut: sites behind big CDNs change addresses; a reconnect picks up new ones.
func applySites(c *Config, mode string, sites []string) {
	if mode != "except" && mode != "only" || len(sites) == 0 {
		return
	}
	hosts := resolveSites(sites)
	if len(hosts) == 0 {
		log.Printf("sites: nothing resolved, full tunnel")
		return
	}
	if mode == "only" {
		c.Peer.AllowedIPs = hosts
		return
	}
	if runtime.GOOS == "windows" {
		// the tunnel service routes AllowedIPs itself: give it everything but the sites
		c.Peer.AllowedIPs = exclude(c.Peer.AllowedIPs, hosts)
		c.dropKillSwitch() // or the sites are blocked instead of going directly
		return
	}
	c.Bypass = hosts // netUp routes them via the gateway, like the endpoint
}

// resolveSites returns the IPv4 addresses of the sites and their www. names as /32s, and IPv4 entries as they are.
func resolveSites(sites []string) []netip.Prefix {
	if len(sites) > maxSites {
		sites = sites[:maxSites]
	}
	ctx, cancel := context.WithTimeout(context.Background(), 5*time.Second)
	defer cancel()
	var mu sync.Mutex
	var wg sync.WaitGroup
	seen := map[netip.Prefix]bool{}
	for _, s := range sites {
		if p, err := netip.ParsePrefix(s); err == nil && p.Addr().Is4() {
			seen[p.Masked()] = true
			continue
		}
		if a, err := netip.ParseAddr(s); err == nil && a.Is4() {
			seen[netip.PrefixFrom(a, 32)] = true
			continue
		}
		host, err := idna.Lookup.ToASCII(s)
		if err != nil {
			log.Printf("sites: bad name %q", s)
			continue
		}
		for _, h := range []string{host, "www." + host} {
			wg.Add(1)
			go func() {
				defer wg.Done()
				ips, _ := net.DefaultResolver.LookupNetIP(ctx, "ip4", h)
				mu.Lock()
				for _, ip := range ips {
					seen[netip.PrefixFrom(ip.Unmap(), 32)] = true
				}
				mu.Unlock()
			}()
		}
	}
	wg.Wait()
	out := make([]netip.Prefix, 0, len(seen))
	for p := range seen {
		out = append(out, p)
	}
	sort.Slice(out, func(i, j int) bool { return out[i].Addr().Less(out[j].Addr()) })
	return out
}

// exclude removes the IPv4 holes from the IPv4 prefixes of allowed (IPv6 ones are kept as they are).
func exclude(allowed, holes []netip.Prefix) []netip.Prefix {
	var out []netip.Prefix
	for _, p := range allowed {
		if !p.Addr().Is4() {
			out = append(out, p)
			continue
		}
		out = append(out, subtract(p.Masked(), holes)...)
	}
	return out
}

// subtract splits p into the largest prefixes that contain none of the holes.
func subtract(p netip.Prefix, holes []netip.Prefix) []netip.Prefix {
	for _, h := range holes {
		if h.Bits() <= p.Bits() && h.Contains(p.Addr()) {
			return nil // p lies inside a hole
		}
	}
	hit := false
	for _, h := range holes {
		if p.Contains(h.Addr()) {
			hit = true
			break
		}
	}
	if !hit {
		return []netip.Prefix{p}
	}
	lo := netip.PrefixFrom(p.Addr(), p.Bits()+1)
	hiAddr := p.Addr().As4()
	bit := p.Bits()
	hiAddr[bit/8] |= 0x80 >> (bit % 8)
	hi := netip.PrefixFrom(netip.AddrFrom4(hiAddr), p.Bits()+1)
	return append(subtract(lo, holes), subtract(hi, holes)...)
}
