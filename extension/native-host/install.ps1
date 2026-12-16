param(
    [Parameter(Mandatory = $true)]
    [ValidatePattern('^[a-p]{32}$')]
    [string]$ExtensionId
)

$ErrorActionPreference = 'Stop'

$HostName = 'com.web_utils.ytdlp'
$InstallDir = Join-Path $env:LOCALAPPDATA 'WebUtilsYtDlp'
$HostSource = Join-Path $PSScriptRoot 'host.py'
$ExePath = Join-Path $InstallDir 'web_utils_ytdlp.exe'
$ManifestPath = Join-Path $InstallDir "$HostName.json"
$RegistryPath = "HKCU:\Software\Google\Chrome\NativeMessagingHosts\$HostName"

# Check that host.py exists.
if (-not (Test-Path $HostSource)) {
    throw "host.py not found : $HostSource"
}

# Check Python.
$Py = Get-Command py -ErrorAction SilentlyContinue

if (-not $Py) {
    throw "Install Python 3.10 or later with the Python Launcher (py.exe), then run this script again."
}

& py -3 -c "import sys; raise SystemExit(0 if sys.version_info >= (3, 10) else 1)"

if ($LASTEXITCODE -ne 0) {
    throw 'Python 3.10 or later is required.'
}

# Create the installation directory.
New-Item -ItemType Directory -Force -Path $InstallDir | Out-Null

# Install dependencies.
Write-Host 'Installing yt-dlp and PyInstaller…'

& py -3 -m pip install --user --upgrade yt-dlp pyinstaller

if ($LASTEXITCODE -ne 0) {
    throw 'Failed to install the Python dependencies.'
}

# Build the Native Messaging host.
Write-Host 'Building the Native Messaging host…'

& py -3 -m PyInstaller --noconfirm --clean --onefile --console `
    --name web_utils_ytdlp `
    --collect-all yt_dlp `
    --distpath $InstallDir `
    --workpath (Join-Path $InstallDir 'build') `
    --specpath $InstallDir `
    $HostSource

if ($LASTEXITCODE -ne 0 -or -not (Test-Path $ExePath)) {
    throw 'Failed to build web_utils_ytdlp.exe.'
}

# Generate the Native Messaging manifest.
$NativeManifest = @{
    name = $HostName
    description = 'Authorized Web-utils downloads via yt-dlp'
    path = $ExePath
    type = 'stdio'
    allowed_origins = @(
        "chrome-extension://$ExtensionId/"
    )
}

$ManifestJson = $NativeManifest | ConvertTo-Json -Depth 4

[System.IO.File]::WriteAllText(
    $ManifestPath,
    $ManifestJson,
    [System.Text.UTF8Encoding]::new($false)
)

# Register the Native Messaging host on Windows.
New-Item `
    -Path 'HKCU:\Software\Google\Chrome\NativeMessagingHosts' `
    -Force | Out-Null

New-Item `
    -Path $RegistryPath `
    -Force | Out-Null

Set-Item `
    -Path $RegistryPath `
    -Value $ManifestPath

Write-Host ''
Write-Host 'Installation complete.' -ForegroundColor Green
Write-Host "Host: $ExePath"
Write-Host "Authorized extension: $ExtensionId"
Write-Host 'Reload Web-utils in chrome://extensions and reopen the side panel.'