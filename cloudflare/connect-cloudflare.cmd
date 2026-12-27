@echo off
setlocal
cd /d "%~dp0"
echo Cloudflare deployment connection
echo Paste your restricted Cloudflare API token at the hidden prompt.
echo The token is encrypted for this Windows user. Do not send it in chat.
powershell.exe -NoLogo -NoProfile -Command "$ErrorActionPreference='Stop'; try { Import-Module (Join-Path $PSHOME 'Modules\Microsoft.PowerShell.Utility\Microsoft.PowerShell.Utility.psd1'); $secure=Read-Host 'Cloudflare API token (input hidden)' -AsSecureString; if($secure.Length -lt 20){throw 'Token too short'}; $credential=[System.Management.Automation.PSCredential]::new('Cloudflare',$secure); Export-Clixml -InputObject $credential -LiteralPath '.cloudflare-auth.xml'; Write-Host 'Saved encrypted credential. Return to Codex and say connected.' } catch { Write-Host 'Connection was not saved. Please retry.'; exit 1 }"
pause
