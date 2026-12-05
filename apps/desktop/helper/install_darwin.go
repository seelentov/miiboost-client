package main

import (
	"io"
	"os"
	"path/filepath"
)

const (
	label     = "ru.miiboost.helper"
	binPath   = "/Library/PrivilegedHelperTools/" + label
	plistPath = "/Library/LaunchDaemons/" + label + ".plist"
)

const plist = `<?xml version="1.0" encoding="UTF-8"?>
<!DOCTYPE plist PUBLIC "-//Apple//DTD PLIST 1.0//EN" "http://www.apple.com/DTDs/PropertyList-1.0.dtd">
<plist version="1.0">
<dict>
	<key>Label</key><string>` + label + `</string>
	<key>ProgramArguments</key><array><string>` + binPath + `</string><string>serve</string></array>
	<key>RunAtLoad</key><true/>
	<key>KeepAlive</key><true/>
	<key>StandardErrorPath</key><string>/var/log/miiboost-helper.log</string>
</dict>
</plist>
`

// install runs as root (the app asks for the admin password via osascript): copies this binary out of
// the app bundle and starts it as a LaunchDaemon, replacing an older one.
func install() error {
	uninstall()
	self, err := os.Executable()
	if err != nil {
		return err
	}
	if err := os.MkdirAll(filepath.Dir(binPath), 0o755); err != nil {
		return err
	}
	src, err := os.Open(self)
	if err != nil {
		return err
	}
	defer src.Close()
	dst, err := os.OpenFile(binPath, os.O_CREATE|os.O_TRUNC|os.O_WRONLY, 0o755)
	if err != nil {
		return err
	}
	if _, err := io.Copy(dst, src); err != nil {
		dst.Close()
		return err
	}
	dst.Close()
	if err := os.WriteFile(plistPath, []byte(plist), 0o644); err != nil {
		return err
	}
	return run("launchctl", "bootstrap", "system", plistPath)
}

func uninstall() error {
	run("launchctl", "bootout", "system/"+label)
	os.Remove(plistPath)
	return os.Remove(binPath)
}
