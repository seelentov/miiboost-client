package main

import (
	"bufio"
	"encoding/json"
	"log"
	"net"
	"strconv"
	"strings"
	"sync"
	"time"
)

// The app talks to the helper with one JSON line per connection:
//   {"cmd":"up","config":"[Interface]...","sites_mode":"except","sites":["wikipedia.org","203.0.113.0/24"],"apps_mode":"only","apps":["C:\\Games\\game.exe"]} | {"cmd":"down"} | {"cmd":"status"} | {"cmd":"version"}
// and gets one JSON line back: {"error":"..."} or the Status / {"version":"..."}.

// version is set at build time (-ldflags "-X main.version=..."); the app reinstalls an older helper on macOS.
var version = "dev"

type request struct {
	Cmd    string `json:"cmd"`
	Config string `json:"config"`
	// split tunneling by site: "except" | "only" | "" with host names or IPv4 addresses/networks
	SitesMode string   `json:"sites_mode"`
	Sites     []string `json:"sites"`
	// split tunneling by program (Windows): "except" | "only" | "" with paths of .exe files
	AppsMode string   `json:"apps_mode"`
	Apps     []string `json:"apps"`
}

type Status struct {
	Connected       bool  `json:"connected"`
	RxBytes         int64 `json:"rxBytes"`
	TxBytes         int64 `json:"txBytes"`
	LastHandshakeMs int64 `json:"lastHandshakeMs"`
}

type response struct {
	Status
	Error   string `json:"error,omitempty"`
	Version string `json:"version,omitempty"`
}

// Tunnel is the OS part: one AmneziaWG interface named "miiboost".
type Tunnel interface {
	Up(c *Config) error
	Down() error
	Status() Status
}

func serve(l net.Listener, t Tunnel) {
	var mu sync.Mutex // one command at a time
	for {
		c, err := l.Accept()
		if err != nil {
			log.Printf("accept: %v", err)
			time.Sleep(time.Second)
			continue
		}
		go func() {
			defer c.Close()
			c.SetDeadline(time.Now().Add(60 * time.Second))
			line, err := bufio.NewReaderSize(c, 64<<10).ReadBytes('\n')
			if err != nil && len(line) == 0 {
				return
			}
			var req request
			var res response
			if err := json.Unmarshal(line, &req); err != nil {
				res.Error = "bad request"
			} else {
				mu.Lock()
				res = handle(t, req)
				mu.Unlock()
			}
			b, _ := json.Marshal(res)
			c.Write(append(b, '\n'))
		}()
	}
}

func handle(t Tunnel, req request) (res response) {
	switch req.Cmd {
	case "up":
		c, err := Parse(req.Config)
		if err == nil {
			applyApps(c, req.AppsMode, req.Apps)
			// "only" picks by program, not by route: the site list has nothing to act on
			if c.AppsMode != "only" {
				applySites(c, req.SitesMode, req.Sites)
			}
			err = t.Up(c)
		}
		if err != nil {
			log.Printf("up: %v", err)
			res.Error = err.Error()
		}
	case "down":
		if err := t.Down(); err != nil {
			res.Error = err.Error()
		}
	case "status":
		res.Status = t.Status()
	case "version":
		res.Version = version
	default:
		res.Error = "unknown command"
	}
	return res
}

// parseUAPIStatus reads rx/tx/handshake from an amneziawg "get=1" answer.
func parseUAPIStatus(s string) Status {
	st := Status{Connected: true}
	var hsSec, hsNsec int64
	for _, line := range strings.Split(s, "\n") {
		k, v, _ := strings.Cut(line, "=")
		n, _ := strconv.ParseInt(v, 10, 64)
		switch k {
		case "rx_bytes":
			st.RxBytes += n
		case "tx_bytes":
			st.TxBytes += n
		case "last_handshake_time_sec":
			hsSec = n
		case "last_handshake_time_nsec":
			hsNsec = n
		}
	}
	if hsSec > 0 {
		st.LastHandshakeMs = hsSec*1000 + hsNsec/1e6
	}
	return st
}
