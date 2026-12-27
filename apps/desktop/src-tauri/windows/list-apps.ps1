# Programs for split tunneling: Start menu and desktop shortcuts, then programs with an open window (Store
# apps have no shortcut file). One JSON array. Passed to PowerShell as an argument: ASCII, no double quotes.
$ErrorActionPreference = 'SilentlyContinue'
[Console]::OutputEncoding = New-Object System.Text.UTF8Encoding $false
Add-Type -AssemblyName System.Drawing
$found = [ordered]@{}
function Add-App($label, $path) {
  if ($path -notmatch '^[A-Za-z]:\\.+\.exe$' -or $path -like ($env:SystemRoot + '\*')) { return }
  if ($path -match '\\(unins[^\\]*|uninstall[^\\]*|mii-?boost)\.exe$' -or $found.Contains($path.ToLower())) { return }
  if (-not (Test-Path -LiteralPath $path)) { return }
  $icon = ''
  try {
    $bmp = [System.Drawing.Icon]::ExtractAssociatedIcon($path).ToBitmap()
    $ms = New-Object System.IO.MemoryStream
    $bmp.Save($ms, [System.Drawing.Imaging.ImageFormat]::Png)
    $icon = 'data:image/png;base64,' + [Convert]::ToBase64String($ms.ToArray())
  } catch {}
  $found[$path.ToLower()] = @{ pkg = $path; label = $label; icon = $icon }
}
$shell = New-Object -ComObject WScript.Shell
$dirs = 'CommonPrograms', 'Programs', 'CommonDesktopDirectory', 'Desktop' | ForEach-Object { [Environment]::GetFolderPath($_) } | Where-Object { $_ }
Get-ChildItem -LiteralPath $dirs -Recurse -Filter *.lnk | ForEach-Object { Add-App $_.BaseName $shell.CreateShortcut($_.FullName).TargetPath }
Get-Process | Where-Object { $_.MainWindowTitle -and $_.Path } | ForEach-Object {
  $name = $_.MainModule.FileVersionInfo.FileDescription
  if (-not $name) { $name = $_.ProcessName }
  Add-App $name $_.Path
}
ConvertTo-Json -Compress -InputObject @($found.Values | Sort-Object { $_.label })
