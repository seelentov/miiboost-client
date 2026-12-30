// Split tunneling by program on Windows: the signed Mullvad split tunnel driver moves the sockets of the
// picked programs (and what they start) from one address of the computer to another. Protocol:
// https://github.com/mullvad/win-split-tunnel (src/defs), driver 1.3.
package main

import (
	"errors"
	"fmt"
	"log"
	"net"
	"net/netip"
	"os"
	"path/filepath"
	"strings"
	"time"
	"unsafe"

	"github.com/amnezia-vpn/amneziawg-windows/tunnel/winipcfg"
	"golang.org/x/sys/windows"
	"golang.org/x/sys/windows/registry"
	"golang.org/x/sys/windows/svc"
	"golang.org/x/sys/windows/svc/mgr"
)

const (
	splitService = "MiiBoostSplitTunnel"
	splitFile    = "mullvad-split-tunnel.sys"
	splitDevice  = `\\.\MULLVADSPLITTUNNEL`
	stateStarted = 1

	ioctlInit         = 0x8000<<16 | 1<<2
	ioctlProcesses    = 0x8000<<16 | 3<<2
	ioctlAddresses    = 0x8000<<16 | 4<<2
	ioctlSetApps      = 0x8000<<16 | 6<<2
	ioctlState        = 0x8000<<16 | 9<<2
	ioctlReset        = 0x8000<<16 | 11<<2 | 3
	sublayerExists    = 0x80320009 // FWP_E_ALREADY_EXISTS
	onlyDefaultMetric = 9999       // above any real default route, so only bound sockets take it
)

// WFP sublayers the driver puts its filters into; they live until a reboot
var sublayers = [2]windows.GUID{
	{Data1: 0x6d696962, Data2: 0x6f6f, Data3: 0x4001, Data4: [8]byte{0x9b, 0x1e, 0x5d, 0x2a, 0x71, 0x0c, 0x33, 0x01}},
	{Data1: 0x6d696962, Data2: 0x6f6f, Data3: 0x4001, Data4: [8]byte{0x9b, 0x1e, 0x5d, 0x2a, 0x71, 0x0c, 0x33, 0x02}},
}

// Other programs with the same driver, by its service name. Only one copy can be loaded, and theirs stays
// loaded until a reboot. Not unloaded here: old versions of the driver can crash Windows on unload.
var driverOwners = map[string]string{
	"AmneziaVPNSplitTunnel": "AmneziaVPN", // loaded at boot by its background service
	"MozillaVPNSplitTunnel": "Mozilla VPN",
	"mullvad-split-tunnel":  "Mullvad VPN",
}

type splitter struct {
	dev        windows.Handle
	only       bool
	tun4, tun6 netip.Addr
	dns        []netip.Addr
	last       [40]byte
	stop, done chan struct{}
}

// startSplit loads the driver and hands it the programs. apps are NT paths (see ntPaths).
func startSplit(c *Config, apps []string) (s *splitter, err error) {
	defer func() {
		if err != nil {
			stopSplit(s)
			s, err = nil, fmt.Errorf("split: %w", err) // the prefix picks the message in the app
		}
	}()
	s = &splitter{only: c.AppsMode == "only", tun4: c.address(true), tun6: c.address(false), dns: c.DNS}
	if err = loadDriver(); err != nil {
		return
	}
	if s.dev, err = openDriver(); err != nil {
		return
	}
	if err = addSublayers(); err != nil {
		return
	}
	guids := (*[32]byte)(unsafe.Pointer(&sublayers))[:]
	if err = s.ioctl("init", ioctlInit, guids); err != nil {
		return
	}
	procs, err := processes()
	if err != nil {
		return
	}
	if err = s.ioctl("processes", ioctlProcesses, procs); err != nil {
		return
	}
	if err = s.ioctl("apps", ioctlSetApps, packNames(nil, apps)); err != nil {
		return
	}
	if err = s.sync(); err != nil {
		return
	}
	s.stop, s.done = make(chan struct{}), make(chan struct{})
	go func() {
		defer close(s.done)
		// shortcut: polling, a new Wi-Fi network is picked up within a second; route callbacks if it shows in CPU use
		t := time.NewTicker(time.Second)
		defer t.Stop()
		for {
			select {
			case <-s.stop:
				return
			case <-t.C:
				if err := s.sync(); err != nil {
					log.Printf("split: %v", err)
				}
			}
		}
	}()
	return s, nil
}

// stopSplit turns the driver off and unloads it. s is nil when the helper was restarted meanwhile.
func stopSplit(s *splitter) {
	if s != nil && s.stop != nil {
		close(s.stop)
		<-s.done
	}
	m, err := mgr.Connect()
	if err != nil {
		return
	}
	defer m.Disconnect()
	if s != nil && s.dev != 0 {
		windows.CloseHandle(s.dev)
	}
	if d, err := m.OpenService(splitService); err == nil {
		if st, err := d.Query(); err == nil && st.State == svc.Running {
			// the driver must be reset before it is unloaded, or it leaves its callbacks behind
			dev, err := openDriver()
			if err != nil {
				log.Printf("split: not unloaded: %v", err)
				d.Close()
				return
			}
			windows.CloseHandle(dev)
		}
		d.Close()
		removeService(m, splitService)
	}
}

func loadDriver() error {
	self, err := os.Executable()
	if err != nil {
		return err
	}
	m, err := mgr.Connect()
	if err != nil {
		return err
	}
	defer m.Disconnect()
	for service, program := range driverOwners {
		if isRunning(m, service) {
			return fmt.Errorf("busy: %s", program) // the app names the program (index.web.ts)
		}
	}
	name, _ := windows.UTF16PtrFromString(splitService)
	title, _ := windows.UTF16PtrFromString("Mii Boost: выбор приложений")
	path, err := windows.UTF16PtrFromString(filepath.Join(filepath.Dir(self), splitFile))
	if err != nil {
		return err
	}
	// not mgr.CreateService: it puts quotes around a path with spaces, a driver can't be loaded from that
	h, err := windows.CreateService(m.Handle, name, title, windows.SERVICE_ALL_ACCESS, windows.SERVICE_KERNEL_DRIVER,
		windows.SERVICE_DEMAND_START, windows.SERVICE_ERROR_NORMAL, path, nil, nil, nil, nil, nil)
	if err != nil {
		return fmt.Errorf("install driver: %w", err)
	}
	s := &mgr.Service{Name: splitService, Handle: h}
	defer s.Close()
	if err := s.Start(); err != nil {
		return fmt.Errorf("start driver: %w", err)
	}
	for i := 0; i < 100; i++ {
		if st, err := s.Query(); err == nil && st.State == svc.Running {
			return nil
		}
		time.Sleep(100 * time.Millisecond)
	}
	return errors.New("the driver did not start")
}

func isRunning(m *mgr.Mgr, service string) bool {
	s, err := m.OpenService(service)
	if err != nil {
		return false
	}
	defer s.Close()
	st, err := s.Query()
	return err == nil && st.State == svc.Running
}

// openDriver returns the driver's device in the clean "started" state.
func openDriver() (windows.Handle, error) {
	name, _ := windows.UTF16PtrFromString(splitDevice)
	dev, err := windows.CreateFile(name, windows.GENERIC_READ|windows.GENERIC_WRITE, 0, nil, windows.OPEN_EXISTING, 0, 0)
	if err != nil {
		return 0, fmt.Errorf("open driver: %w", err)
	}
	var state uint64
	var n uint32
	err = windows.DeviceIoControl(dev, ioctlState, nil, 0, (*byte)(unsafe.Pointer(&state)), 8, &n, nil)
	if err == nil && state != stateStarted {
		err = windows.DeviceIoControl(dev, ioctlReset, nil, 0, nil, 0, &n, nil)
	}
	if err != nil {
		windows.CloseHandle(dev)
		return 0, fmt.Errorf("reset driver: %w", err)
	}
	return dev, nil
}

func (s *splitter) ioctl(what string, code uint32, in []byte) error {
	var n uint32
	if err := windows.DeviceIoControl(s.dev, code, &in[0], uint32(len(in)), nil, 0, &n, nil); err != nil {
		return fmt.Errorf("driver %s: %w", what, err)
	}
	return nil
}

// sync tells the driver the current addresses. It moves the picked programs from "tunnel" to "internet";
// for "only" the two are swapped: the programs leave the network card's address for the tunnel's, and what
// can't be moved is blocked instead of leaking.
func (s *splitter) sync() error {
	if s.only {
		s.onlyRoutes()
	}
	lan4, lan6 := s.lanAddr(windows.AF_INET), s.lanAddr(windows.AF_INET6)
	if !lan4.IsValid() && !lan6.IsValid() {
		return nil // offline: keep the last addresses
	}
	from4, to4, from6, to6 := s.tun4, lan4, s.tun6, lan6
	if s.only {
		from4, to4, from6, to6 = lan4, s.tun4, lan6, s.tun6
	}
	var b [40]byte
	copy(b[0:4], from4.AsSlice())
	copy(b[4:8], to4.AsSlice())
	copy(b[8:24], from6.AsSlice())
	copy(b[24:40], to6.AsSlice())
	if b == s.last {
		return nil
	}
	if err := s.ioctl("addresses", ioctlAddresses, b[:]); err != nil {
		return err
	}
	s.last = b
	return nil
}

// onlyRoutes: the tunnel service adds no routes in "only" mode. A default route nobody prefers serves the
// sockets bound to the tunnel address; DNS goes through the tunnel for everyone (Windows resolves names in
// one system service, not in the program).
func (s *splitter) onlyRoutes() {
	rows, err := winipcfg.GetUnicastIPAddressTable(windows.AF_INET)
	if err != nil {
		return
	}
	for i := range rows {
		if a, _ := netip.AddrFromSlice(rows[i].Address.IP()); a.Unmap() != s.tun4 {
			continue
		}
		luid := rows[i].InterfaceLUID
		add := func(p netip.Prefix, metric uint32) {
			dst := net.IPNet{IP: p.Addr().AsSlice(), Mask: net.CIDRMask(p.Bits(), 32)}
			if err := luid.AddRoute(dst, net.IPv4zero, metric); err != nil && err != windows.ERROR_OBJECT_ALREADY_EXISTS {
				log.Printf("split: route %s: %v", p, err)
			}
		}
		add(netip.MustParsePrefix("0.0.0.0/0"), onlyDefaultMetric)
		for _, d := range s.dns {
			if d.Is4() {
				add(netip.PrefixFrom(d, 32), 0)
			}
		}
		return
	}
}

// lanAddr is the address of the network card behind the best default route, the tunnel aside.
func (s *splitter) lanAddr(family winipcfg.AddressFamily) netip.Addr {
	routes, err := winipcfg.GetIPForwardTable2(family)
	if err != nil {
		return netip.Addr{}
	}
	rows, err := winipcfg.GetUnicastIPAddressTable(family)
	if err != nil {
		return netip.Addr{}
	}
	addrs := map[winipcfg.LUID]netip.Addr{}
	for i := range rows {
		a, _ := netip.AddrFromSlice(rows[i].Address.IP())
		a = a.Unmap()
		if a == s.tun4 || a == s.tun6 || a.IsLinkLocalUnicast() || rows[i].DadState != winipcfg.DadStatePreferred {
			continue
		}
		if _, ok := addrs[rows[i].InterfaceLUID]; !ok {
			addrs[rows[i].InterfaceLUID] = a
		}
	}
	best, lowest := netip.Addr{}, ^uint32(0)
	for i := range routes {
		r := &routes[i]
		a, ok := addrs[r.InterfaceLUID]
		if !ok || r.DestinationPrefix.PrefixLength != 0 {
			continue
		}
		row, err := r.InterfaceLUID.Interface()
		if err != nil || row.OperStatus != winipcfg.IfOperStatusUp {
			continue
		}
		ipif, err := r.InterfaceLUID.IPInterface(family)
		if err == nil && r.Metric+ipif.Metric < lowest {
			best, lowest = a, r.Metric+ipif.Metric
		}
	}
	return best
}

// ntPaths turns C:\... into \Device\HarddiskVolumeN\..., links resolved; files that are gone are skipped.
func ntPaths(apps []string) []string {
	var out []string
	for _, a := range apps {
		p, err := ntPath(a)
		if err != nil {
			log.Printf("split: skip %s: %v", a, err)
			continue
		}
		out = append(out, p)
	}
	return out
}

func ntPath(path string) (string, error) {
	p, err := windows.UTF16PtrFromString(path)
	if err != nil {
		return "", err
	}
	const share = windows.FILE_SHARE_READ | windows.FILE_SHARE_WRITE | windows.FILE_SHARE_DELETE
	h, err := windows.CreateFile(p, 0, share, nil, windows.OPEN_EXISTING, 0, 0)
	if err != nil {
		return "", err
	}
	defer windows.CloseHandle(h)
	buf := make([]uint16, 32<<10)
	const volumeNameNT = 2
	n, err := windows.GetFinalPathNameByHandle(h, &buf[0], uint32(len(buf)), volumeNameNT)
	if err != nil {
		return "", err
	}
	return windows.UTF16ToString(buf[:n]), nil
}

// processes is the running process tree, for what the driver did not see starting.
func processes() ([]byte, error) {
	snap, err := windows.CreateToolhelp32Snapshot(windows.TH32CS_SNAPPROCESS, 0)
	if err != nil {
		return nil, err
	}
	defer windows.CloseHandle(snap)
	type proc struct {
		parent  uint32
		created int64
		path    string
	}
	all := map[uint32]proc{}
	e := windows.ProcessEntry32{Size: uint32(unsafe.Sizeof(windows.ProcessEntry32{}))}
	for err = windows.Process32First(snap, &e); err == nil; err = windows.Process32Next(snap, &e) {
		h, err := windows.OpenProcess(windows.PROCESS_QUERY_LIMITED_INFORMATION, false, e.ProcessID)
		if err != nil {
			continue // Idle, System
		}
		p := proc{parent: e.ParentProcessID}
		var created, x windows.Filetime
		if windows.GetProcessTimes(h, &created, &x, &x, &x) == nil {
			p.created = created.Nanoseconds()
		}
		buf := make([]uint16, 32<<10)
		n := uint32(len(buf))
		const nativePath = 1
		if windows.QueryFullProcessImageName(h, nativePath, &buf[0], &n) == nil {
			p.path = windows.UTF16ToString(buf[:n])
		}
		windows.CloseHandle(h)
		all[e.ProcessID] = p
	}
	var ids [][]uint64
	var names []string
	for pid, p := range all {
		// a "parent" younger than its child is another process with a reused id
		if q, ok := all[p.parent]; ok && q.created > p.created {
			p.parent = 0
		}
		ids = append(ids, []uint64{uint64(pid), uint64(p.parent)})
		names = append(names, p.path)
	}
	return packNames(ids, names), nil
}

func addSublayers() error {
	dll := windows.NewLazySystemDLL("fwpuclnt.dll")
	var engine windows.Handle
	const authnWinNT = 10
	if r, _, _ := dll.NewProc("FwpmEngineOpen0").Call(0, authnWinNT, 0, 0, uintptr(unsafe.Pointer(&engine))); r != 0 {
		return fmt.Errorf("open WFP: %w", windows.Errno(r))
	}
	defer dll.NewProc("FwpmEngineClose0").Call(uintptr(engine))
	name, _ := windows.UTF16PtrFromString("Mii Boost")
	for _, g := range sublayers {
		sub := struct { // FWPM_SUBLAYER0
			key               windows.GUID
			name, description *uint16
			flags             uint32
			provider          *windows.GUID
			dataSize          uint32
			data              *byte
			weight            uint16
		}{key: g, name: name, weight: 0x8000}
		r, _, _ := dll.NewProc("FwpmSubLayerAdd0").Call(uintptr(engine), uintptr(unsafe.Pointer(&sub)), 0)
		if r != 0 && uint32(r) != sublayerExists {
			return fmt.Errorf("add WFP sublayer: 0x%x", uint32(r))
		}
	}
	return nil
}

const nrptKey = `SYSTEM\CurrentControlSet\Services\Dnscache\Parameters\DnsPolicyConfig\{6D696962-6F6F-4001-9B1E-5D2A710C3303}`

// setSystemDNS makes Windows ask only these servers. Without the kill switch it asks the provider's DNS too
// and takes the first answer, which gives away the names and brings forged answers for blocked sites.
// An empty list removes the rule.
func setSystemDNS(servers []netip.Addr) error {
	err := registry.DeleteKey(registry.LOCAL_MACHINE, nrptKey)
	if err == registry.ErrNotExist && len(servers) == 0 {
		return nil
	}
	if len(servers) > 0 {
		k, _, err := registry.CreateKey(registry.LOCAL_MACHINE, nrptKey, registry.SET_VALUE)
		if err != nil {
			return err
		}
		defer k.Close()
		err = errors.Join(
			k.SetStringsValue("Name", []string{"."}),
			k.SetStringValue("GenericDNSServers", strings.ReplaceAll(join(servers), ", ", ";")),
			k.SetDWordValue("ConfigOptions", 8),
			k.SetDWordValue("Version", 2),
		)
		if err != nil {
			return err
		}
	}
	// the DNS service re-reads its settings on "paramchange"
	scm, err := windows.OpenSCManager(nil, nil, windows.SC_MANAGER_CONNECT)
	if err != nil {
		return err
	}
	defer windows.CloseServiceHandle(scm)
	name, _ := windows.UTF16PtrFromString("Dnscache")
	h, err := windows.OpenService(scm, name, windows.SERVICE_PAUSE_CONTINUE)
	if err != nil {
		return err
	}
	defer windows.CloseServiceHandle(h)
	var st windows.SERVICE_STATUS
	err = windows.ControlService(h, windows.SERVICE_CONTROL_PARAMCHANGE, &st)
	windows.NewLazySystemDLL("dnsapi.dll").NewProc("DnsFlushResolverCache").Call()
	return err
}
