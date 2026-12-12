import { spawnSync } from 'node:child_process';
import fs from 'node:fs';
import { createHash } from 'node:crypto';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const bin = path.join(root, 'node_modules', '.bin');
const gopls = path.join(bin, `gopls${process.platform === 'win32' ? '.exe' : ''}`);
const jdtlsRoot = path.join(root, 'node_modules', '.cache', 'forge-language-servers', 'jdtls');
const javaServerWrapper = path.join(bin, 'jdtls');
const jdtlsVersion='1.50.0-202509041425';

function javaMajor() {
  const result=spawnSync('java',['-version'],{encoding:'utf8',timeout:3000});
  const version=`${result.stdout||''}${result.stderr||''}`.match(/version\s+"?(\d+)/i);
  return result.status===0?Number(version?.[1]||0):0;
}

async function setupJdtls() {
  if ((fs.existsSync(javaServerWrapper)&&fs.existsSync(path.join(jdtlsRoot,'forge-version'))&&fs.readFileSync(path.join(jdtlsRoot,'forge-version'),'utf8')===jdtlsVersion) || process.platform==='win32' || javaMajor()<21) {
    if(javaMajor()>0&&javaMajor()<21)console.log('[Forge] Eclipse JDT LS needs Java 21 or newer; Java support remains available through Toolchains.');
    return;
  }
  const version=jdtlsVersion;
  const base=`https://download.eclipse.org/jdtls/milestones/1.50.0/jdt-language-server-${version}.tar.gz`;
  console.log('[Forge] Setting up Eclipse Java language server in Forge dependencies…');
  let archive,expected;
  if(process.env.FORGE_JDTLS_ARCHIVE){archive=fs.readFileSync(process.env.FORGE_JDTLS_ARCHIVE);expected=fs.readFileSync(`${process.env.FORGE_JDTLS_ARCHIVE}.sha256`,'utf8').trim().split(/\s+/)[0].toLowerCase()}
  else{const [archiveResponse,hashResponse]=await Promise.all([fetch(base),fetch(`${base}.sha256`)]);if(!archiveResponse.ok||!hashResponse.ok)throw new Error(`Eclipse JDT LS download failed (${archiveResponse.status}/${hashResponse.status})`);archive=Buffer.from(await archiveResponse.arrayBuffer());expected=(await hashResponse.text()).trim().split(/\s+/)[0].toLowerCase()}
  if(createHash('sha256').update(archive).digest('hex')!==expected)throw new Error('Eclipse JDT LS checksum validation failed');
  const staging=`${jdtlsRoot}.tmp`;
  fs.rmSync(staging,{recursive:true,force:true});fs.mkdirSync(staging,{recursive:true});
  const extracted=spawnSync('tar',['-xzf','-'],{cwd:staging,input:archive,stdio:['pipe','ignore','pipe'],encoding:'utf8'});
  if(extracted.status!==0)throw new Error(`Could not unpack Eclipse JDT LS: ${extracted.stderr||''}`);
  fs.rmSync(jdtlsRoot,{recursive:true,force:true});fs.mkdirSync(path.dirname(jdtlsRoot),{recursive:true});fs.renameSync(staging,jdtlsRoot);
  fs.writeFileSync(path.join(jdtlsRoot,'forge-version'),version);
  const wrapper=`#!/usr/bin/env node
import { spawn } from 'node:child_process';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { createHash } from 'node:crypto';
const root=${JSON.stringify(jdtlsRoot)};
const java=process.env.JAVA_HOME?path.join(process.env.JAVA_HOME,'bin',process.platform==='win32'?'java.exe':'java'):'java';
const launcher=fs.readdirSync(path.join(root,'plugins')).find(file=>/^org\\.eclipse\\.equinox\\.launcher_.*\\.jar$/.test(file));
if(!launcher){console.error('Forge Java language server is missing its Eclipse launcher');process.exit(1)}
const config=process.platform==='darwin'?'config_mac':process.platform==='win32'?'config_win':'config_linux';
const workspace=process.cwd();
const cache=process.env.XDG_CACHE_HOME||path.join(os.homedir(),'.cache');
const data=path.join(cache,'forge-ide','jdtls',createHash('sha1').update(workspace).digest('hex'));
const args=['-Declipse.application=org.eclipse.jdt.ls.core.id1','-Dosgi.bundles.defaultStartLevel=4','-Declipse.product=org.eclipse.jdt.ls.core.product','--add-modules=ALL-SYSTEM','--add-opens','java.base/java.util=ALL-UNNAMED','--add-opens','java.base/java.lang=ALL-UNNAMED','-jar',path.join(root,'plugins',launcher),'-configuration',path.join(root,config),'-data',data,...process.argv.slice(2)];
const child=spawn(java,args,{stdio:'inherit',cwd:workspace,env:process.env});child.on('error',error=>{console.error(error.message);process.exit(1)});child.on('exit',(code,signal)=>process.exit(code??(signal?1:0)));
for(const signal of ['SIGINT','SIGTERM'])process.on(signal,()=>child.kill(signal));
`;
  fs.writeFileSync(javaServerWrapper,wrapper,{mode:0o755});
}

// Native SDK based tools are provisioned only when their SDK is present.
// Toolchains remain usable for a custom path or different installation.
if (!fs.existsSync(gopls)) {
  const go = spawnSync('go', ['version'], { encoding: 'utf8', timeout: 3000 });
  if (go.error?.code === 'ENOENT') console.log('[Forge] Go SDK not found; skipping automatic gopls setup.');
  else if (go.status !== 0) console.warn(`[Forge] Could not check Go SDK; skipping gopls setup: ${go.stderr || go.error || ''}`);
  else {
    console.log('[Forge] Setting up the Go language server in Forge dependencies…');
    const result = spawnSync('go', ['install', 'golang.org/x/tools/gopls@latest'], {
      encoding: 'utf8', timeout: 300000, env: { ...process.env, GOBIN: bin }, stdio: 'inherit',
    });
    if (result.status !== 0) console.warn('[Forge] Automatic gopls setup failed. Go remains usable through Toolchains when installed manually.');
  }
}
try { await setupJdtls(); } catch(error) { console.warn(`[Forge] Automatic Java language server setup failed: ${error.message}`); }
