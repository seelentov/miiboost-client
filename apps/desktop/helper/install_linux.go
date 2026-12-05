package main

import "fmt"

// Linux packages install the service themselves (apps/desktop/src-tauri/linux/), nothing to do here.
func install() error   { return fmt.Errorf("installed by the .deb/.rpm package") }
func uninstall() error { return fmt.Errorf("removed by the .deb/.rpm package") }
