import {existsSync} from 'node:fs';
import {spawnSync} from 'node:child_process';
import {fileURLToPath} from 'node:url';
const cwd=fileURLToPath(new URL('.',import.meta.url));
if(process.platform!=='win32'){console.error('This encrypted credential helper requires Windows. Use the official CLOUDFLARE_API_TOKEN environment variable on other systems.');process.exit(2);}
if(process.env.ALV_CLOUDFLARE_CREDENTIAL_READY==='1'){
 const cliArgs=JSON.parse(process.env.ALV_WRANGLER_ARGS||'[]');
 if(!Array.isArray(cliArgs)||cliArgs.some(arg=>typeof arg!=='string')||(cliArgs[0]==='auth'&&cliArgs[1]==='token'))process.exit(2);
 const result=spawnSync(process.execPath,[fileURLToPath(new URL('./node_modules/wrangler/bin/wrangler.js',import.meta.url)),...cliArgs],{cwd,stdio:'inherit',windowsHide:true});
 process.exit(result.status??1);
}
if(!existsSync(new URL('./.cloudflare-auth.xml',import.meta.url))){console.error('Cloudflare connection is not saved. Run connect-cloudflare.cmd first.');process.exit(2);}
const args=process.argv.slice(2);
if(args[0]==='auth'&&args[1]==='token'){console.error('This helper does not print authentication tokens.');process.exit(2);}
// Arguments are data in an environment variable, never interpolated into PowerShell code.
const script=String.raw`
$ErrorActionPreference='Stop'
try {
 Import-Module (Join-Path $PSHOME 'Modules\Microsoft.PowerShell.Utility\Microsoft.PowerShell.Utility.psd1')
 $credential=Import-Clixml -LiteralPath '.cloudflare-auth.xml'
 $env:CLOUDFLARE_API_TOKEN=$credential.GetNetworkCredential().Password
 $env:WRANGLER_LOG_PATH=Join-Path (Get-Location) '.wrangler\token-cli.log'
 $env:WRANGLER_SEND_METRICS='false'
 $env:WRANGLER_LOG='error'
 $env:WRANGLER_HIDE_BANNER='true'
 $env:ALV_CLOUDFLARE_CREDENTIAL_READY='1'
 & node '.\with-cloudflare-token.mjs'
 $result=$LASTEXITCODE
 $env:CLOUDFLARE_API_TOKEN=$null
 exit $result
} catch {
 Write-Error 'Cannot load the encrypted Cloudflare connection for this Windows user.'
 exit 1
}`;
const child=spawnSync('powershell.exe',['-NoLogo','-NoProfile','-Command',script],{cwd,env:{...process.env,ALV_WRANGLER_ARGS:JSON.stringify(args)},stdio:'inherit',windowsHide:true});
if(child.error){console.error('Cannot start the Cloudflare credential helper.');process.exit(1);}process.exit(child.status??1);
