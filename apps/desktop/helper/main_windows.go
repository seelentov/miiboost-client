// mii-helper on Windows: the "MiiBoostHelper" service (LocalSystem), installed by the NSIS installer.
// The app sends commands over the \\.\pipe\MiiBoostHelper pipe; "up" writes the config and starts the
// AmneziaWG tunnel service (this same exe with /tunnelservice), as AmneziaWG/WireGuard for Windows do.
package main

import (
	"bufio"
	"errors"
	"fmt"
	"log"
	"os"
	"path/filepath"
	"time"

	"github.com/amnezia-vpn/amneziawg-go/ipc/namedpipe"
	"github.com/amnezia-vpn/amneziawg-windows/tunnel"
	"golang.org/x/sys/windows"
	"golang.org/x/sys/windows/svc"
	"golang.org/x/sys/windows/svc/mgr"
)

const (
	helperService = "MiiBoostHelper"
	tunnelName    = "miiboost"
	tunnelService = "AmneziaWGTunnel$" + tunnelName
	pipePath      = `\\.\pipe\MiiBoostHelper`
	uapiPipe      = `\\.\pipe\ProtectedPrefix\Administrators\AmneziaWG\` + tunnelName
	// SYSTEM and admins: full; any signed-in user: read/write (the app runs as the desktop user)
	pipeSDDL = "O:SYD:P(A;;GA;;;SY)(A;;GA;;;BA)(A;;GRGW;;;AU)"
	// the config holds the private key: SYSTEM and admins only
	confDirSDDL = "O:BAD:PAI(A;OICI;FA;;;SY)(A;OICI;FA;;;BA)"
)

func main() {
	log.SetFlags(0)
	var err error
	switch arg(1) {
	case "install":
		err = install()
	case "uninstall":
		err = uninstall()
	case "service":
		err = svc.Run(helperService, &helperSvc{})
	case "/tunnelservice":
		err = tunnel.Run(arg(2))
	case "version":
		fmt.Println(version)
	default:
		err = fmt.Errorf("usage: mii-helper install|uninstall|version")
	}
	if err != nil {
		log.Fatal(err)
	}
}

func arg(i int) string {
	if len(os.Args) > i {
		return os.Args[i]
	}
	return ""
}

func confPath() string {
	return filepath.Join(os.Getenv("ProgramData"), "MiiBoost", tunnelName+".conf")
}

// install runs elevated from the installer: (re)creates and starts the helper service.
func install() error {
	uninstall()
	self, err := os.Executable()
	if err != nil {
		return err
	}
	m, err := mgr.Connect()
	if err != nil {
		return err
	}
	defer m.Disconnect()
	s, err := m.CreateService(helperService, self, mgr.Config{
		DisplayName:  "Mii Boost",
		Description:  "Включает и выключает защищённый канал Mii Boost",
		StartType:    mgr.StartAutomatic,
		ErrorControl: mgr.ErrorNormal,
	}, "service")
	if err != nil {
		return err
	}
	defer s.Close()
	return s.Start()
}

// uninstall stops the tunnel and removes both services (before an update or on uninstall).
func uninstall() error {
	m, err := mgr.Connect()
	if err != nil {
		return err
	}
	defer m.Disconnect()
	removeService(m, tunnelService)
	removeService(m, helperService)
	stopSplit(nil) // a loaded driver keeps its file locked for the update
	setSystemDNS(nil)
	os.Remove(confPath())
	return nil
}

func removeService(m *mgr.Mgr, name string) {
	s, err := m.OpenService(name)
	if err != nil {
		return
	}
	defer s.Close()
	s.Control(svc.Stop)
	for i := 0; i < 50; i++ {
		if st, err := s.Query(); err != nil || st.State == svc.Stopped {
			break
		}
		time.Sleep(100 * time.Millisecond)
	}
	s.Delete()
}

type helperSvc struct{}

func (h *helperSvc) Execute(_ []string, r <-chan svc.ChangeRequest, changes chan<- svc.Status) (bool, uint32) {
	changes <- svc.Status{State: svc.StartPending}
	sd, err := windows.SecurityDescriptorFromString(pipeSDDL)
	if err != nil {
		return false, 1
	}
	l, err := (&namedpipe.ListenConfig{SecurityDescriptor: sd}).Listen(pipePath)
	if err != nil {
		log.Printf("listen: %v", err)
		return false, 1
	}
	t := &winTunnel{}
	if !t.Status().Connected { // after a power cut
		stopSplit(nil)
		setSystemDNS(nil)
	}
	go serve(l, t)
	changes <- svc.Status{State: svc.Running, Accepts: svc.AcceptStop | svc.AcceptShutdown}
	for c := range r {
		switch c.Cmd {
		case svc.Interrogate:
			changes <- c.CurrentStatus
		case svc.Stop, svc.Shutdown:
			changes <- svc.Status{State: svc.StopPending}
			l.Close()
			// the tunnel stays up on shutdown/update; "Отключить" or uninstall stops it
			return false, 0
		}
	}
	return false, 0
}

type winTunnel struct{ split *splitter }

func (t *winTunnel) Up(c *Config) (err error) {
	m, err := mgr.Connect()
	if err != nil {
		return err
	}
	defer m.Disconnect()
	t.Down()
	if c.AppsMode != "" {
		apps := ntPaths(c.Apps)
		if len(apps) > 0 { // else every picked program is gone: all through the tunnel
			if c.AppsMode == "only" {
				c.TableOff = true
			} else {
				c.dropKillSwitch()
			}
			// before the tunnel, so the picked programs never see the wrong route
			if t.split, err = startSplit(c, apps); err != nil {
				return err
			}
		}
	}
	defer func() {
		if err != nil {
			t.Down()
		}
	}()
	if (c.TableOff || c.NoKillSwitch) && len(c.DNS) > 0 {
		if err := setSystemDNS(c.DNS); err != nil {
			return err
		}
	}
	p := confPath()
	if err := os.MkdirAll(filepath.Dir(p), 0o700); err != nil {
		return err
	}
	if err := protect(filepath.Dir(p)); err != nil {
		return err
	}
	// the re-written config: only the options Parse allowed (no scripts)
	if err := os.WriteFile(p, []byte(c.String()), 0o600); err != nil {
		return err
	}
	self, err := os.Executable()
	if err != nil {
		return err
	}
	s, err := m.CreateService(tunnelService, self, mgr.Config{
		ServiceType:  windows.SERVICE_WIN32_OWN_PROCESS,
		StartType:    mgr.StartManual,
		ErrorControl: mgr.ErrorNormal,
		Dependencies: []string{"Nsi", "TcpIp"},
		DisplayName:  "Mii Boost: защищённый канал",
		SidType:      windows.SERVICE_SID_TYPE_UNRESTRICTED,
	}, "/tunnelservice", p)
	if err != nil {
		return err
	}
	defer s.Close()
	return s.Start()
}

func (t *winTunnel) Down() error {
	m, err := mgr.Connect()
	if err != nil {
		return err
	}
	defer m.Disconnect()
	removeService(m, tunnelService)
	stopSplit(t.split)
	t.split = nil
	os.Remove(confPath())
	setSystemDNS(nil)
	return nil
}

func (*winTunnel) Status() Status {
	m, err := mgr.Connect()
	if err != nil {
		return Status{}
	}
	defer m.Disconnect()
	s, err := m.OpenService(tunnelService)
	if err != nil {
		return Status{}
	}
	defer s.Close()
	if st, err := s.Query(); err != nil || (st.State != svc.Running && st.State != svc.StartPending) {
		return Status{}
	}
	c, err := namedpipe.DialTimeout(uapiPipe, time.Second)
	if err != nil {
		return Status{Connected: true}
	}
	defer c.Close()
	c.SetDeadline(time.Now().Add(2 * time.Second))
	if _, err := c.Write([]byte("get=1\n\n")); err != nil {
		return Status{Connected: true}
	}
	var out []byte
	sc := bufio.NewScanner(c)
	for sc.Scan() && sc.Text() != "" {
		out = append(append(out, sc.Bytes()...), '\n')
	}
	return parseUAPIStatus(string(out))
}

func protect(dir string) error {
	sd, err := windows.SecurityDescriptorFromString(confDirSDDL)
	if err != nil {
		return err
	}
	dacl, _, err := sd.DACL()
	if err != nil {
		return err
	}
	err = windows.SetNamedSecurityInfo(dir, windows.SE_FILE_OBJECT,
		windows.DACL_SECURITY_INFORMATION|windows.PROTECTED_DACL_SECURITY_INFORMATION, nil, nil, dacl, nil)
	if err != nil {
		return errors.New("protect config folder: " + err.Error())
	}
	return nil
}
