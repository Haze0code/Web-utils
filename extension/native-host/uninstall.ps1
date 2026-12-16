$ErrorActionPreference = 'Stop'
$HostName = 'com.web_utils.ytdlp'
$RegistryPath = "HKCU:\Software\Google\Chrome\NativeMessagingHosts\$HostName"
$InstallDir = Join-Path $env:LOCALAPPDATA 'WebUtilsYtDlp'
if (Test-Path $RegistryPath) { Remove-Item -Path $RegistryPath -Force }
if (Test-Path $InstallDir) { Remove-Item -Path $InstallDir -Recurse -Force }
Write-Host 'The Native Messaging host was uninstalled. The yt-dlp Python package is still installed.'
