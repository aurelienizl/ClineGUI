param([ValidateSet('installer', 'portable')][string] $Variant = 'installer')

$ErrorActionPreference = 'Stop'
$version = (Get-Content package.json -Raw | ConvertFrom-Json).version
$suffix = if ($Variant -eq 'portable') { '-portable' } else { '' }
$package = Get-Item -LiteralPath "release/ClineGUI-$version-win-x64$suffix.exe"
$manifest = [Text.Encoding]::ASCII.GetString([IO.File]::ReadAllBytes($package.FullName))
if ($manifest -notmatch 'requestedExecutionLevel level="asInvoker"') { throw 'Package requests elevation' }

if ($Variant -eq 'portable') {
    $env:GUI_BINARY = $package.FullName
    node --test test-desktop/portable.mjs
} else {
    $install = Start-Process -FilePath $package.FullName -ArgumentList '/S' -Wait -PassThru
    if ($install.ExitCode -ne 0) { throw "Installation failed with code $($install.ExitCode)" }
    $binary = Get-ChildItem -Path "$env:LOCALAPPDATA\Programs" -Filter 'ClineGUI.exe' -Recurse -File
    if ($binary.Count -ne 1) { throw 'Expected a per-user installation in LocalAppData' }
    $env:GUI_BINARY = $binary.FullName
    node --test test-desktop/windows.mjs
}
if ($LASTEXITCODE -ne 0) { throw "Windows $Variant test failed" }
$hash = Get-FileHash -Algorithm SHA256 $package.FullName
"$($hash.Hash.ToLower())  $($package.Name)" | Set-Content -Path 'release/SHA256SUMS' -Encoding ascii
