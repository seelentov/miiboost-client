// Package xraybridge runs Xray-core inside the app for the VLESS fallback (gomobile bind → AAR).
// Android hands over the VpnService TUN fd; Xray's own tun inbound reads it (XRAY_TUN_FD).
// The app is excluded from its own VPN, so Xray's outgoing sockets bypass the tunnel without protect().
package xraybridge

import (
	"context"
	"errors"
	"net"
	"net/http"
	"os"
	"strconv"
	"strings"
	"sync"
	"time"

	"github.com/xtls/xray-core/core"
	xnet "github.com/xtls/xray-core/common/net"
	"github.com/xtls/xray-core/infra/conf/serial"
	_ "github.com/xtls/xray-core/main/distro/all"
)

var (
	mu   sync.Mutex
	inst *core.Instance
)

// Start runs the given full Xray JSON config; tunFd is the VpnService descriptor (the caller keeps it open).
func Start(configJSON string, tunFd int) error {
	mu.Lock()
	defer mu.Unlock()
	stopLocked()
	fd := strconv.Itoa(tunFd)
	os.Setenv("xray.tun.fd", fd)
	os.Setenv("XRAY_TUN_FD", fd)
	cfg, err := serial.LoadJSONConfig(strings.NewReader(configJSON))
	if err != nil {
		return err
	}
	i, err := core.New(cfg)
	if err != nil {
		return err
	}
	if err := i.Start(); err != nil {
		i.Close()
		return err
	}
	inst = i
	return nil
}

func Stop() {
	mu.Lock()
	defer mu.Unlock()
	stopLocked()
}

func stopLocked() {
	if inst != nil {
		inst.Close()
		inst = nil
	}
}

// Check fetches url through the running tunnel's routing (the same outbounds the phone's traffic takes)
// and returns the time in ms: the app is outside its own VPN, so this is how it learns the tunnel works.
func Check(url string, timeoutMs int) (int64, error) {
	mu.Lock()
	i := inst
	mu.Unlock()
	if i == nil {
		return 0, errors.New("not running")
	}
	client := &http.Client{
		Timeout: time.Duration(timeoutMs) * time.Millisecond,
		Transport: &http.Transport{
			DialContext: func(ctx context.Context, network, addr string) (net.Conn, error) {
				dest, err := xnet.ParseDestination(network + ":" + addr)
				if err != nil {
					return nil, err
				}
				return core.Dial(ctx, i, dest)
			},
			DisableKeepAlives: true,
		},
	}
	start := time.Now()
	resp, err := client.Head(url)
	if err != nil {
		return 0, err
	}
	resp.Body.Close()
	return time.Since(start).Milliseconds(), nil
}
