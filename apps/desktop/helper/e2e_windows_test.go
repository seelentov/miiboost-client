//go:build e2e

package main

import (
	"bufio"
	"crypto/ecdh"
	"crypto/rand"
	"encoding/base64"
	"encoding/json"
	"fmt"
	"io"
	"net"
	"net/netip"
	"os"
	"os/exec"
	"path/filepath"
	"strings"
	"sync"
	"testing"
	"time"

	"github.com/amnezia-vpn/amneziawg-go/conn"
	"github.com/amnezia-vpn/amneziawg-go/device"
	"github.com/amnezia-vpn/amneziawg-go/tun/tuntest"
	"github.com/amnezia-vpn/amneziawg-windows/tunnel/winipcfg"
	"golang.org/x/sys/windows"
	"golang.org/x/sys/windows/registry"
)

// Real split tunneling on a real Windows: the helper is installed (MII_HELPER = its path, with wintun.dll and
// the driver beside it) and connects to a peer on this machine that never answers, only records what came
// through the tunnel. So a request that succeeds went directly, and one that shows up at the peer did not.
// Run as administrator: go test -tags e2e -run TestE2E .

const direct, other = "1.1.1.1", "1.0.0.1"

type peer struct {
	mu   sync.Mutex
	seen map[string]bool // "tcp 1.1.1.1", "dns"
}

func (p *peer) reset() {
	p.mu.Lock()
	p.seen = map[string]bool{}
	p.mu.Unlock()
}

func (p *peer) saw(what string) bool {
	p.mu.Lock()
	defer p.mu.Unlock()
	return p.seen[what]
}

func startPeer(t *testing.T) (*peer, string) {
	key := func() *ecdh.PrivateKey {
		k, err := ecdh.X25519().GenerateKey(rand.Reader)
		if err != nil {
			t.Fatal(err)
		}
		return k
	}
	server, client := key(), key()
	c, err := net.Dial("udp", direct+":53") // no packets: just the address of the network card
	if err != nil {
		t.Fatal(err)
	}
	lan := c.LocalAddr().(*net.UDPAddr).IP.String()
	c.Close()
	p := &peer{seen: map[string]bool{}}
	ch := tuntest.NewChannelTUN()
	dev := device.NewDevice(ch.TUN(), conn.NewDefaultBind(), device.NewLogger(device.LogLevelError, "peer: "))
	if err := dev.IpcSet(fmt.Sprintf("private_key=%x\nlisten_port=51899\npublic_key=%x\nallowed_ip=10.99.0.2/32\n", server.Bytes(), client.PublicKey().Bytes())); err != nil {
		t.Fatal(err)
	}
	if err := dev.Up(); err != nil {
		t.Fatal(err)
	}
	go func() {
		for b := range ch.Inbound {
			if len(b) < 24 || b[0]>>4 != 4 {
				continue
			}
			dst := netip.AddrFrom4([4]byte(b[16:20])).String()
			h := int(b[0]&15) * 4
			p.mu.Lock()
			switch {
			case b[9] == 6:
				p.seen["tcp "+dst] = true
			case b[9] == 17 && len(b) >= h+4 && b[h+2] == 0 && b[h+3] == 53:
				p.seen["dns"] = true
			case b[9] == 17:
				p.seen["udp "+dst] = true
			}
			p.mu.Unlock()
		}
	}()
	b64 := base64.StdEncoding.EncodeToString
	return p, fmt.Sprintf("[Interface]\nPrivateKey = %s\nAddress = 10.99.0.2/32\nDNS = 1.1.1.1\nMTU = 1280\n[Peer]\nPublicKey = %s\nEndpoint = %s:51899\nAllowedIPs = 0.0.0.0/0, ::/0\nPersistentKeepalive = 1\n",
		b64(client.Bytes()), b64(server.PublicKey().Bytes()), lan)
}

func ask(t *testing.T, req request) response {
	t.Helper()
	f, err := os.OpenFile(pipePath, os.O_RDWR, 0)
	if err != nil {
		t.Fatal(err)
	}
	defer f.Close()
	b, _ := json.Marshal(req)
	f.Write(append(b, '\n'))
	line, err := bufio.NewReader(f).ReadBytes('\n')
	if err != nil && err != io.EOF {
		t.Fatal(err)
	}
	var res response
	if err := json.Unmarshal(line, &res); err != nil {
		t.Fatalf("%q: %v", line, err)
	}
	return res
}

func TestE2E(t *testing.T) {
	helper := os.Getenv("MII_HELPER")
	if out, err := exec.Command(helper, "install").CombinedOutput(); err != nil {
		t.Fatalf("%v: %s", err, out)
	}
	time.Sleep(2 * time.Second)
	t.Cleanup(func() { exec.Command(helper, "uninstall").Run() })
	p, conf := startPeer(t)

	// two copies of curl; the picked one has spaces and Cyrillic in its path
	curl := func(dir string) string {
		d := filepath.Join(filepath.Dir(helper), dir) // not TempDir: it is C:\Users\RUNNER~1\..., programs are started by long paths
		os.MkdirAll(d, 0o755)
		b, err := os.ReadFile(`C:\Windows\System32\curl.exe`)
		if err != nil {
			t.Fatal(err)
		}
		f := filepath.Join(d, "curl.exe")
		if err := os.WriteFile(f, b, 0o755); err != nil {
			t.Fatal(err)
		}
		return f
	}
	picked, plain := curl("Моя программа"), curl("plain")

	up := func(r request) {
		t.Helper()
		r.Cmd, r.Config = "up", conf
		if res := ask(t, r); res.Error != "" {
			t.Fatal(res.Error)
		}
		for i := 0; ; i++ {
			if s := ask(t, request{Cmd: "status"}); s.LastHandshakeMs > 0 {
				break
			} else if i > 40 {
				t.Fatalf("no handshake: %+v", s)
			}
			time.Sleep(500 * time.Millisecond)
		}
		// Windows checks a new address for a few seconds before using it
		for i := 0; i < 20; i++ {
			rows, _ := winipcfg.GetUnicastIPAddressTable(windows.AF_INET)
			for j := range rows {
				if rows[j].Address.IP().String() == "10.99.0.2" && rows[j].DadState == winipcfg.DadStatePreferred {
					time.Sleep(1500 * time.Millisecond) // a tick of splitter.sync
					return
				}
			}
			time.Sleep(500 * time.Millisecond)
		}
		t.Fatal("the tunnel address is not ready")
	}
	// goes checks one program and address over TCP: directly, or into the tunnel
	goes := func(exe, ip string, tunnel bool) {
		t.Helper()
		p.reset()
		out, err := exec.Command(exe, "-s", "-o", "NUL", "--connect-timeout", "4", "-w", "%{local_ip} %{http_code}", "http://"+ip+"/").CombinedOutput()
		name := filepath.Base(filepath.Dir(exe))
		if saw := p.saw("tcp " + ip); (err == nil) == tunnel || saw != tunnel {
			t.Errorf("%s → %s: want tunnel=%v, got %q %v, seen in tunnel: %v", name, ip, tunnel, out, err, saw)
		}
	}
	// UDP sockets take another path in the driver: curl's TFTP is a plain UDP client. Not to 1.1.1.1: that is
	// the tunnel's DNS server, which "only" routes into the tunnel for everyone
	udp := func(exe string, tunnel bool) {
		t.Helper()
		p.reset()
		exec.Command(exe, "-s", "-m", "3", "tftp://"+other+"/x").Run()
		if saw := p.saw("udp " + other); saw != tunnel {
			t.Errorf("UDP %s: want tunnel=%v, got %v", filepath.Base(filepath.Dir(exe)), tunnel, saw)
		}
	}
	dnsInTunnel := func() {
		t.Helper()
		p.reset()
		name := fmt.Sprintf("mii%d.example.com", time.Now().UnixNano())
		out, _ := exec.Command("powershell", "-NoProfile", "-Command", "try { Resolve-DnsName -DnsOnly "+name+" -ErrorAction Stop } catch { $_.Exception.NativeErrorCode }").CombinedOutput()
		// the peer never answers, so any answer came from outside the tunnel (9003 = no such name)
		if !p.saw("dns") || strings.Contains(string(out), "9003") {
			t.Errorf("DNS: seen in tunnel: %v, answer: %s", p.saw("dns"), out)
		}
	}
	clean := func() {
		t.Helper()
		if res := ask(t, request{Cmd: "down"}); res.Error != "" {
			t.Fatal(res.Error)
		}
		if out, err := exec.Command("sc", "query", splitService).CombinedOutput(); err == nil {
			t.Errorf("driver still installed: %s", out)
		}
		if k, err := registry.OpenKey(registry.LOCAL_MACHINE, nrptKey, registry.READ); err == nil {
			k.Close()
			t.Error("DNS rule left behind")
		}
		goes(plain, direct, false)
		goes(picked, direct, false)
	}

	state := func() {
		if !t.Failed() {
			return
		}
		out, _ := exec.Command("powershell", "-NoProfile", "-Command", "Get-NetIPAddress | ft InterfaceAlias,IPAddress,AddressState,PrefixLength; Get-NetIPInterface | ft InterfaceAlias,AddressFamily,ConnectionState,InterfaceMetric,NlMtu; route print; Get-ChildItem 'C:/Program Files/*/Data/log.bin' | ForEach-Object { $_.FullName; [Text.Encoding]::UTF8.GetString([IO.File]::ReadAllBytes($_.FullName)) -replace '[^\\x20-\\x7e]+', [char]10 }").CombinedOutput()
		t.Logf("%s", out)
	}
	t.Run("apps except", func(t *testing.T) {
		up(request{AppsMode: "except", Apps: []string{picked, `C:\gone.exe`}})
		goes(picked, direct, false)
		goes(plain, direct, true)
		udp(picked, false)
		udp(plain, true)
		dnsInTunnel()
		state()
	})
	t.Run("apps only", func(t *testing.T) { // straight from the other mode, as "Сохранить" does
		up(request{AppsMode: "only", Apps: []string{picked}})
		goes(picked, other, true)
		goes(plain, other, false)
		udp(picked, true)
		udp(plain, false)
		dnsInTunnel()
	})
	t.Run("off", func(t *testing.T) { clean() })
	t.Run("sites except", func(t *testing.T) {
		up(request{SitesMode: "except", Sites: []string{other}})
		goes(plain, other, false)
		goes(plain, direct, true)
		dnsInTunnel()
		clean()
	})
	t.Run("apps and sites except", func(t *testing.T) {
		up(request{SitesMode: "except", Sites: []string{other}, AppsMode: "except", Apps: []string{picked}})
		goes(plain, other, false)
		goes(plain, direct, true)
		goes(picked, direct, false)
		clean()
	})
	t.Run("full tunnel", func(t *testing.T) {
		up(request{})
		goes(plain, direct, true)
		state()
		clean()
	})
	t.Run("driver held by AmneziaVPN", func(t *testing.T) {
		const theirs = "AmneziaVPNSplitTunnel"
		sys := filepath.Join(filepath.Dir(helper), splitFile)
		if out, err := exec.Command("sc", "create", theirs, "type=", "kernel", "start=", "demand", "binPath=", sys).CombinedOutput(); err != nil {
			t.Fatalf("%v: %s", err, out)
		}
		defer exec.Command("sc", "delete", theirs).Run()
		if out, err := exec.Command("sc", "start", theirs).CombinedOutput(); err != nil {
			t.Fatalf("%v: %s", err, out)
		}
		res := ask(t, request{Cmd: "up", Config: conf, AppsMode: "except", Apps: []string{picked}})
		if res.Error != "split: busy: AmneziaVPN" {
			t.Errorf("got %q", res.Error)
		}
		if out, err := exec.Command("sc", "stop", theirs).CombinedOutput(); err != nil {
			t.Fatalf("%v: %s", err, out)
		}
		time.Sleep(2 * time.Second)
		up(request{AppsMode: "except", Apps: []string{picked}}) // works again once it is gone
		clean()
	})
	t.Run("uninstall while on", func(t *testing.T) { // what an update does
		up(request{AppsMode: "only", Apps: []string{picked}})
		if out, err := exec.Command(helper, "uninstall").CombinedOutput(); err != nil {
			t.Fatalf("%v: %s", err, out)
		}
		sys := filepath.Join(filepath.Dir(helper), splitFile)
		if err := os.Rename(sys, sys+".old"); err != nil {
			t.Errorf("driver file is locked: %v", err)
		}
		os.Rename(sys+".old", sys)
		goes(plain, direct, false)
		goes(picked, direct, false)
	})
}
