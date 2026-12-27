package main

import (
	"encoding/binary"
	"net/netip"
	"reflect"
	"strings"
	"testing"
)

func TestCleanApps(t *testing.T) {
	ok := []string{`C:\Program Files\Игра\game.exe`, `d:\a.EXE`}
	bad := []string{`\\host\share\a.exe`, `\\?\C:\a.exe`, `C:\a.dll`, `a.exe`, `C:/a.exe`, `C:\a.exe:x.exe`, ""}
	if got := cleanApps(append(bad, ok...)); !reflect.DeepEqual(got, ok) {
		t.Fatalf("got %q", got)
	}
}

func TestDropKillSwitch(t *testing.T) {
	c := &Config{
		Addresses: []netip.Prefix{netip.MustParsePrefix("10.12.0.5/32")},
		Peer:      Peer{AllowedIPs: []netip.Prefix{netip.MustParsePrefix("0.0.0.0/0"), netip.MustParsePrefix("::/0")}},
	}
	c.dropKillSwitch()
	c.dropKillSwitch() // sites and apps may both ask for it
	if got := join(c.Peer.AllowedIPs); got != "0.0.0.0/1, 128.0.0.0/1, ::/1, 8000::/1" {
		t.Fatal(got)
	}
	if got := join(c.Addresses); got != "10.12.0.5/32, fd6d:6969:626f::2/128" {
		t.Fatal(got)
	}
}

func TestTableOff(t *testing.T) {
	if s := (&Config{TableOff: true}).String(); !strings.Contains(s, "\nTable = off\n") {
		t.Fatal(s)
	}
}

func TestPackNames(t *testing.T) {
	b := packNames([][]uint64{{7, 4}, {8, 7}}, []string{"ab", "я"})
	var w []uint64
	for i := 0; i < 80; i += 8 {
		w = append(w, binary.LittleEndian.Uint64(b[i:]))
	}
	want := []uint64{2, uint64(len(b)), 7, 4, 0, 4, 8, 7, 4, 2}
	if !reflect.DeepEqual(w, want) || len(b) != 86 || b[84] != 0x4f || b[85] != 0x04 {
		t.Fatalf("got %v, %d bytes, want %v", w, len(b), want)
	}
}
