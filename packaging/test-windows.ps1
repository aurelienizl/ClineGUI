$ErrorActionPreference = 'Stop'
$installer = Get-Item -Path 'release/ClineGUI-*-win-x64.exe'
if ($installer.Count -ne 1) { throw 'Expected one Windows installer' }
$manifest = [Text.Encoding]::ASCII.GetString([IO.File]::ReadAllBytes($installer.FullName))
if ($manifest -notmatch 'requestedExecutionLevel level="asInvoker"') { throw 'Installer requests elevation' }
$install = Start-Process -FilePath $installer.FullName -ArgumentList '/S' -Wait -PassThru
if ($install.ExitCode -ne 0) { throw "Installation failed with code $($install.ExitCode)" }
$binary = Get-ChildItem -Path "$env:LOCALAPPDATA\Programs" -Filter 'ClineGUI.exe' -Recurse -File
if ($binary.Count -ne 1) { throw 'Expected a per-user installation in LocalAppData' }
$env:GUI_BINARY = $binary.FullName
node --test test-desktop/windows.mjs
if ($LASTEXITCODE -ne 0) { throw 'Installed Windows test failed' }
$hash = Get-FileHash -Algorithm SHA256 $installer.FullName
"$($hash.Hash.ToLower())  $($installer.Name)" | Set-Content -Path 'release/SHA256SUMS' -Encoding ascii
