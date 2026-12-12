import test from 'node:test';
import assert from 'node:assert/strict';
import { spawn } from 'node:child_process';
import { mkdtemp, rm } from 'node:fs/promises';
import os from 'node:os';
import path from 'node:path';
import net from 'node:net';

const freePort = () => new Promise((resolve,reject)=>{const s=net.createServer();s.listen(0,'127.0.0.1',()=>{const p=s.address().port;s.close(()=>resolve(p));});s.on('error',reject)});
test('HTTP workspace API: create, read, search, execute and reject traversal', async t => {
  const dir=await mkdtemp(path.join(os.tmpdir(),'forge-api-'));const port=await freePort();
  const child=spawn(process.execPath,['server.mjs'],{cwd:process.cwd(),env:{...process.env,PORT:String(port),FORGE_WORKSPACE:dir,XDG_CONFIG_HOME:path.join(dir,'.config')},stdio:'ignore'});
  const base=`http://127.0.0.1:${port}`;
  t.after(async()=>{child.kill('SIGTERM');await rm(dir,{recursive:true,force:true});});
  let ready=false;for(let i=0;i<50;i++){try{const r=await fetch(base+'/api/status');if(r.ok){ready=true;break}}catch{}await new Promise(r=>setTimeout(r,100));}
  assert.equal(ready,true,'server should start');
  let r=await fetch(base+'/api/fonts?refresh=true');const fontList=await r.json();assert.equal(r.status,200);assert.ok(Array.isArray(fontList.fonts));assert.equal(fontList.platform,process.platform);
  r=await fetch(base+'/assets/fonts/jetbrains-mono/JetBrainsMono_wght.ttf');assert.equal(r.status,200);assert.match(r.headers.get('content-type'),/font\/ttf/);assert.ok((await r.arrayBuffer()).byteLength>100_000);
  r=await fetch(base+'/assets/fonts/iosevka/iosevka-latin-400-normal.woff2');assert.equal(r.status,200);assert.match(r.headers.get('content-type'),/font\/woff2/);assert.ok((await r.arrayBuffer()).byteLength>100_000);
  r=await fetch(base+'/api/create',{method:'POST',headers:{'content-type':'application/json'},body:JSON.stringify({path:'src/hello.py',content:'print("hello forge")\n'})});assert.equal(r.status,201);
  r=await fetch(base+'/api/file?path=src%2Fhello.py');let file=await r.json();assert.equal(file.content,'print("hello forge")\n');
  r=await fetch(base+'/api/language/request',{method:'POST',headers:{'content-type':'application/json'},body:JSON.stringify({feature:'completion',file:'src/hello.py',text:'pri',line:0,character:3})});let completion=await r.json();assert.ok(completion.result.items.some(item=>item.label==='print'));
  r=await fetch(base+'/api/language/request',{method:'POST',headers:{'content-type':'application/json'},body:JSON.stringify({feature:'hover',file:'src/hello.py',text:'print("hello")',line:0,character:1})});let hover=await r.json();assert.match(hover.result.contents,/Prints/);
  r=await fetch(base+'/api/search?q=hello');let search=await r.json();assert.equal(search.matches.length,1);
  r=await fetch(base+'/api/command',{method:'POST',headers:{'content-type':'application/json'},body:JSON.stringify({command:'python3 src/hello.py'})});let cmd=await r.json();assert.equal(cmd.code,0);assert.match(cmd.stdout,/hello forge/);
  r=await fetch(base+'/api/file?path=..%2F..%2Fetc%2Fpasswd');assert.equal(r.status,400);
});
