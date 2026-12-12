import http from 'node:http';
import fs from 'node:fs/promises';
import path from 'node:path';
import os from 'node:os';
import { spawn, spawnSync } from 'node:child_process';
import { fileURLToPath } from 'node:url';
import { URL } from 'node:url';
import { randomUUID } from 'node:crypto';
import { ExtensionManager } from './extensions/manager.mjs';
import { LanguageIntelligenceManager } from './language-intelligence.mjs';
import { pythonCompletions, pythonHover, pythonSignature, warmPython } from './python-intelligence.mjs';

const ROOT = path.dirname(fileURLToPath(import.meta.url));
const PORT = Number(process.env.PORT || 4173);
const HOST = process.env.HOST || '127.0.0.1';
let workspace = path.resolve(process.env.FORGE_WORKSPACE || path.join(ROOT, 'workspaces'));
const runningCommands = new Map();
await fs.mkdir(workspace, { recursive: true });
warmPython().catch(()=>{});
const mime = {'.html':'text/html; charset=utf-8','.css':'text/css; charset=utf-8','.js':'text/javascript; charset=utf-8','.json':'application/json; charset=utf-8','.svg':'image/svg+xml','.md':'text/markdown; charset=utf-8','.png':'image/png','.jpg':'image/jpeg'};
const send = (res, code, data, type='application/json; charset=utf-8') => { res.writeHead(code, {'content-type':type,'cache-control':'no-store'}); res.end(type.startsWith('application/json') ? JSON.stringify(data) : data); };
const safePath = (base, rel='') => { const p = path.resolve(base, rel || '.'); if (p !== base && !p.startsWith(base + path.sep)) throw new Error('Path escapes the authorized workspace'); return p; };
const body = async req => { let s=''; for await (const c of req) { s += c; if (s.length > 2_000_000) throw new Error('Request body too large'); } return s ? JSON.parse(s) : {}; };
const rawBody = async (req, limit) => { const parts=[];let size=0;for await(const part of req){size+=part.length;if(size>limit)throw new Error('Upload exceeds the extension size limit');parts.push(part)}return Buffer.concat(parts,size); };
const walk = async (dir, rel='') => { const entries = await fs.readdir(dir,{withFileTypes:true}); return Promise.all(entries.filter(e=>!['node_modules','.git','.forge'].includes(e.name)).sort((a,b)=>Number(b.isDirectory())-Number(a.isDirectory()) || a.name.localeCompare(b.name)).map(async e=>{ const r=path.posix.join(rel,e.name); return e.isDirectory()?{name:e.name,path:r,type:'directory',children:await walk(path.join(dir,e.name),r)}:{name:e.name,path:r,type:'file',size:(await fs.stat(path.join(dir,e.name))).size}; })); };
const run = (cmd,args,cwd,timeout=120000) => new Promise(resolve=>{ const p=spawn(cmd,args,{cwd,env:{...process.env,FORCE_COLOR:'0'},shell:false}); let out='',err='',timed=false; const timer=setTimeout(()=>{timed=true;p.kill('SIGTERM')},timeout); p.stdout.on('data',d=>out+=d);p.stderr.on('data',d=>err+=d);p.on('close',code=>{clearTimeout(timer);resolve({code:code??-1,stdout:out,stderr:err,timedOut:timed});}); p.on('error',e=>{clearTimeout(timer);resolve({code:-1,stdout:out,stderr:e.message,timedOut:false});}); });
let systemFontCache={time:0,names:[]};
function discoverSystemFonts(force=false){if(!force&&Date.now()-systemFontCache.time<300000)return systemFontCache.names;let names=[];if(process.platform==='win32'){const script="$paths=@('HKLM:\\SOFTWARE\\Microsoft\\Windows NT\\CurrentVersion\\Fonts','HKCU:\\SOFTWARE\\Microsoft\\Windows NT\\CurrentVersion\\Fonts');foreach($p in $paths){if(Test-Path $p){$item=Get-ItemProperty -Path $p;foreach($prop in $item.PSObject.Properties){if($prop.Name -notmatch '^PS'){($prop.Name -replace '\\s*\\((TrueType|OpenType)\\)$','').Trim()}}}}";const result=spawnSync('powershell.exe',['-NoProfile','-NonInteractive','-Command',script],{encoding:'utf8',timeout:10000,windowsHide:true});names=(result.stdout||'').split(/\r?\n/)}else if(process.platform==='darwin'){const result=spawnSync('fc-list',['--format=%{family}\\n'],{encoding:'utf8',timeout:7000});if(result.status===0)names=result.stdout.split(/\r?\n/);else{const fonts=spawnSync('system_profiler',['SPFontsDataType','-json'],{encoding:'utf8',timeout:15000,maxBuffer:20_000_000});try{const visit=value=>{if(Array.isArray(value))return value.forEach(visit);if(value&&typeof value==='object'){for(const [key,item] of Object.entries(value)){if(/family(_name)?$/i.test(key)&&typeof item==='string')names.push(item);else visit(item)}}};visit(JSON.parse(fonts.stdout||'{}'))}catch{}}}else{const result=spawnSync('fc-list',['--format=%{family}\\n'],{encoding:'utf8',timeout:7000});if(result.status===0)names=result.stdout.split(/\r?\n/)}const unique=[...new Set(names.flatMap(value=>String(value).split(',')).map(value=>value.trim()).filter(value=>value&&value.length<100))].sort((a,b)=>a.localeCompare(b,undefined,{sensitivity:'base'}));systemFontCache={time:Date.now(),names:unique};return unique}
const extensions = await new ExtensionManager({ getWorkspace: () => workspace }).init();
const languageIntelligence = new LanguageIntelligenceManager({ getWorkspace: () => workspace });
const server = http.createServer(async (req,res)=>{
  const u = new URL(req.url,'http://localhost');
  try {
    if (u.pathname.startsWith('/api/')) {
      if (req.method==='GET' && u.pathname==='/api/status') return send(res,200,{workspace,platform:process.platform,node:process.version,home:os.homedir()});
      if (req.method==='GET' && u.pathname==='/api/fonts') return send(res,200,{fonts:discoverSystemFonts(u.searchParams.get('refresh')==='true'),platform:process.platform});
      if (req.method==='GET' && u.pathname==='/api/languages') return send(res,200,{...languageIntelligence.toolchains(u.searchParams.get('refresh')==='true'),platform:process.platform});
      if (req.method==='POST' && u.pathname==='/api/language/warm') { const data=await body(req);await languageIntelligence.sync(String(data.file||''),String(data.text||''));return send(res,200,{ready:true}); }
      if (req.method==='GET' && u.pathname==='/api/file/resolve') { const source=String(u.searchParams.get('from')||'');const candidate=String(u.searchParams.get('path')||'').trim().replace(/^['"`]|['"`]$/g,'');if(!candidate||candidate.includes('\0'))return send(res,400,{error:'Invalid file path'});const absolute=path.isAbsolute(candidate)?path.resolve(candidate):path.resolve(path.dirname(safePath(workspace,source)),candidate);if(absolute!==workspace&&!absolute.startsWith(workspace+path.sep))return send(res,403,{error:'Path is outside the selected workspace'});try{if(!(await fs.stat(absolute)).isFile())return send(res,404,{error:'Not a file'});return send(res,200,{path:path.relative(workspace,absolute).split(path.sep).join('/')})}catch{return send(res,404,{error:'File not found'})} }
      if (req.method==='POST' && u.pathname==='/api/languages/config') { const data=await body(req);return send(res,200,await languageIntelligence.configureTool(String(data.name||''),String(data.path||''))); }
      if (req.method==='POST' && u.pathname==='/api/languages/permission') { const data=await body(req);return send(res,200,await languageIntelligence.approveServer(String(data.name||''),data.allow===true)); }
      if (req.method==='POST' && u.pathname==='/api/language/request') {
        const data=await body(req);const methods={completion:'textDocument/completion',completionResolve:'completionItem/resolve',hover:'textDocument/hover',definition:'textDocument/definition',references:'textDocument/references',rename:'textDocument/rename',formatting:'textDocument/formatting',codeAction:'textDocument/codeAction',signatureHelp:'textDocument/signatureHelp',semanticTokens:'textDocument/semanticTokens/full',inlayHints:'textDocument/inlayHint',codeLens:'textDocument/codeLens',documentSymbols:'textDocument/documentSymbol',documentHighlight:'textDocument/documentHighlight',executeCommand:'workspace/executeCommand'};
        const method=methods[String(data.feature||'')];if(!method)return send(res,400,{error:'Unsupported language feature'});
        const position={line:Number(data.line)||0,character:Number(data.character)||0};
        const params={text:String(data.text||''),position};if(data.feature==='completionResolve')params.item=data.item;if(data.feature==='executeCommand'){params.command=String(data.command||'');params.arguments=Array.isArray(data.arguments)?data.arguments:[]}if(data.feature==='inlayHints'||data.feature==='codeLens')params.range=data.range;if(data.feature==='codeAction'&&data.range)params.range=data.range;if(data.feature==='completion')params.context={triggerKind:Number(data.triggerKind)===2?2:1,...(Number(data.triggerKind)===2&&typeof data.triggerCharacter==='string'&&data.triggerCharacter.length===1?{triggerCharacter:data.triggerCharacter}:{})};if(data.feature==='references')params.context={includeDeclaration:true};if(data.feature==='rename')params.newName=String(data.newName||'');if(data.feature==='codeAction')params.context={diagnostics:Array.isArray(data.diagnostics)?data.diagnostics:[],...(Array.isArray(data.only)?{only:data.only}:{})};
        const file=String(data.file||''),isPython=path.extname(file).toLowerCase()==='.py'||path.extname(file).toLowerCase()==='.pyw';
        if(data.feature==='executeCommand') { const {session}=await languageIntelligence.sessionFor(file);return send(res,200,{result:await session.request(method,{command:params.command,arguments:params.arguments},7000)}); }
        if(isPython&&data.feature==='completion'){
          const text=String(data.text||''),line=text.split('\n')[position.line]||'',prefix=/[A-Za-z_]\w*$/.exec(line.slice(0,position.character))?.[0]||'';
          const lspPromise=languageIntelligence.request(file,method,{...params,timeout:1500}).catch(()=>null);
          const native=await pythonCompletions({prefix,line,text,position:text.length});
          const ready=await Promise.race([lspPromise,new Promise(resolve=>setTimeout(()=>resolve(null),65))]);
          const items=ready?(Array.isArray(ready)?ready:ready.items||[]):[];const seen=new Set(items.map(item=>typeof item.label==='string'?item.label:item.label?.label));
          for(const item of native.items)if(!seen.has(item.label))items.push(item);
          return send(res,200,{result:{items,isIncomplete:false}});
        }
        if(data.feature==='semanticTokens'){
          const result=await languageIntelligence.request(file,method,{...params,timeout:2000});const {session}=await languageIntelligence.sessionFor(file);return send(res,200,{result,legend:session.capabilities.semanticTokensProvider?.legend||null});
        }
        if(data.feature==='inlayHints'){
          const lines=String(data.text||'').split('\n').length;params.range=data.range||{start:{line:0,character:0},end:{line:Math.max(0,lines-1),character:(String(data.text||'').split('\n').at(-1)||'').length}};
        }
        if(isPython&&data.feature==='signatureHelp'){
          const source=String(data.text||''),before=source.split('\n').slice(0,position.line).join('\n')+(position.line?'\n':'')+(source.split('\n')[position.line]||'').slice(0,position.character),call=/([A-Za-z_]\w*(?:\.[A-Za-z_]\w*)*)\s*\(([^()]*)$/.exec(before);
          if(!call)return send(res,200,{result:null});
          const activeParameter=(call[2].match(/,/g)||[]).length,lspPromise=languageIntelligence.request(file,method,{...params,timeout:900}).catch(()=>null);
          const lspResult=await Promise.race([lspPromise,new Promise(resolve=>setTimeout(()=>resolve(null),350))]);
          if(lspResult?.signatures?.length)return send(res,200,{result:lspResult});
          const native=await pythonSignature({name:call[1],text:source,activeParameter});return send(res,200,{result:native?.signatures?.length?native:null});
        }
        let lspResult=null,lspError=null;try{lspResult=await languageIntelligence.request(file,method,{...params,timeout:isPython?1500:7000})}catch(error){lspError=error}
        if(isPython&&data.feature==='completion'){
          if(!languageIntelligence.isApproved('python-runtime')){if(lspError)return send(res,403,{error:'Allow the Python runtime provider in Settings → Toolchains before Forge starts Python for completions.'});return send(res,200,{result:lspResult})}
          const text=String(data.text||''),lines=text.slice(0,position.character+text.split('\n').slice(0,position.line).reduce((n,line)=>n+line.length+1,0)).split('\n'),currentLine=lines.at(-1)||'',prefix=/[A-Za-z_]\w*$/.exec(currentLine)?.[0]||'';
          try{const native=await pythonCompletions({prefix,line:currentLine,text,position:text.length});const items=Array.isArray(lspResult)?lspResult:lspResult?.items||[];const seen=new Set(items.map(item=>typeof item.label==='string'?item.label:item.label?.label));for(const item of native.items)if(!seen.has(item.label))items.push(item);return send(res,200,{result:{items,isIncomplete:false}})}catch(error){if(!items.length)throw error;return send(res,200,{result:{items,isIncomplete:false}})}
        }
        if(isPython&&data.feature==='hover'){
          if(!languageIntelligence.isApproved('python-runtime')){if(lspError)return send(res,403,{error:'Allow the Python runtime provider in Settings → Toolchains before Forge starts Python for hover documentation.'});return send(res,200,{result:lspResult})}
          const text=String(data.text||''),currentLine=text.split('\n')[position.line]||'';let start=Math.max(0,Math.min(currentLine.length,position.character)),end=start;while(start>0&&/[A-Za-z0-9_]/.test(currentLine[start-1]))start--;while(end<currentLine.length&&/[A-Za-z0-9_]/.test(currentLine[end]))end++;const word=String(data.word||currentLine.slice(start,end));
          let native='';try{native=await pythonHover(word)}catch{}
          const contents=lspResult?.contents;const existing=Array.isArray(contents)?contents.map(item=>typeof item==='string'?item:item?.value||'').join('\n'):typeof contents==='string'?contents:contents?.value||'';
          const result=[existing,native].filter((value,index,array)=>value&&array.indexOf(value)===index).join('\n\n');return send(res,200,{result:result?{contents:result}:null});
        }
        if(lspError)throw lspError;
        return send(res,200,{result:lspResult});
      }
      if (req.method==='POST' && u.pathname==='/api/language/diagnostics') { const data=await body(req);const file=String(data.file||'');await languageIntelligence.sync(file,String(data.text||''));await new Promise(resolve=>setTimeout(resolve,250));return send(res,200,{diagnostics:await languageIntelligence.diagnostics(file)}); }
      if (req.method==='GET' && u.pathname==='/api/language/diagnostics') return send(res,200,{diagnostics:await languageIntelligence.diagnostics(String(u.searchParams.get('file')||''))});
      if (req.method==='POST' && u.pathname==='/api/extensions/completions') {
        const data=await body(req);const language=String(data.language||'').slice(0,80);if(!/^[a-zA-Z0-9_+#.-]+$/.test(language))return send(res,400,{error:'Invalid language id'});
        const text=String(data.text||'').slice(-100_000);const position=Math.max(0,Math.min(text.length,Number(data.position)||0));const before=text.slice(0,position);const line=before.split('\n').at(-1)||'';
        return send(res,200,{items:await extensions.provideCompletions(language,{prefix:String(data.prefix||'').slice(0,100),position,line:before.split('\n').length-1,column:line.length,file:String(data.file||'').slice(0,2000),...(data.includeText?{text}:{})})});
      }
      if (req.method==='POST' && u.pathname==='/api/extensions/hover') {
        const data=await body(req);const language=String(data.language||'').slice(0,80);if(!/^[a-zA-Z0-9_+#.-]+$/.test(language))return send(res,400,{error:'Invalid language id'});
        const text=String(data.text||'').slice(-100_000);const position=Math.max(0,Math.min(text.length,Number(data.position)||0));const before=text.slice(0,position);const line=before.split('\n').at(-1)||'';
        return send(res,200,{items:await extensions.provideHover(language,{word:String(data.word||'').slice(0,100),prefix:String(data.prefix||'').slice(0,100),position,line:before.split('\n').length-1,column:line.length,file:String(data.file||'').slice(0,2000),...(data.includeText?{text}:{})})});
      }
      if (req.method==='GET' && u.pathname==='/api/extensions/installed') return send(res,200,{extensions:await extensions.list()});
      if (req.method==='GET' && u.pathname==='/api/extensions/contributions') return send(res,200,await extensions.contributions());
      if (req.method==='GET' && u.pathname==='/api/extensions/search') return send(res,200,await extensions.search(u.searchParams.get('q')||'',{offset:u.searchParams.get('offset'),size:u.searchParams.get('size')}));
      if (req.method==='GET' && u.pathname==='/api/extensions/updates') return send(res,200,{updates:await extensions.checkUpdates()});
      if (req.method==='GET' && u.pathname.startsWith('/api/extensions/view/')) { const parts=u.pathname.split('/');const id=parts[4];const viewId=parts.slice(5).join('/');return send(res,200,{view:await extensions.renderView(decodeURIComponent(id),decodeURIComponent(viewId))}) }
      if (req.method==='GET' && u.pathname.startsWith('/api/extensions/config/')) { const id=decodeURIComponent(u.pathname.slice('/api/extensions/config/'.length));const ext=(await extensions.list()).find(item=>item.id===id);if(!ext)return send(res,404,{error:'Extension not installed'});return send(res,200,{configuration:await extensions.getConfiguration(extensions.records.get(id),u.searchParams.get('key')||'')}) }
      if (req.method==='POST' && u.pathname==='/api/extensions/install') return send(res,201,{extension:await extensions.installFromRegistry(await body(req))});
      if (req.method==='POST' && u.pathname==='/api/extensions/install-directory') return send(res,201,{extension:await extensions.installDirectory(String((await body(req)).path||''))});
      if (req.method==='POST' && u.pathname==='/api/extensions/install-vsix') { if(!String(req.headers['content-type']||'').includes('application/vnd.forge.vsix'))return send(res,415,{error:'Upload must use application/vnd.forge.vsix'});return send(res,201,{extension:await extensions.installBuffer(await rawBody(req,120*1024*1024),{source:{kind:'local-vsix'}})}) }
      if (req.method==='POST' && u.pathname==='/api/extensions/enable') { const b=await body(req);return send(res,200,{extension:await extensions.setEnabled(String(b.id||''),true,Array.isArray(b.permissions)?b.permissions:[])}) }
      if (req.method==='POST' && u.pathname==='/api/extensions/disable') { const b=await body(req);return send(res,200,{extension:await extensions.setEnabled(String(b.id||''),false)}) }
      if (req.method==='POST' && u.pathname==='/api/extensions/uninstall') return send(res,200,await extensions.remove(String((await body(req)).id||'')));
      if (req.method==='POST' && u.pathname==='/api/extensions/update') { const b=await body(req);return send(res,200,{extension:await extensions.update(String(b.id||''),String(b.version||'latest'))}) }
      if (req.method==='POST' && u.pathname==='/api/extensions/execute') { const b=await body(req);return send(res,200,{result:await extensions.execute(String(b.id||''),String(b.command||''),Array.isArray(b.args)?b.args:[])}) }
      if (req.method==='POST' && u.pathname==='/api/extensions/ai') { const b=await body(req);return send(res,200,{response:await extensions.runAiProvider(String(b.extensionId||''),String(b.providerId||''),b.payload||{})}) }
      if (req.method==='PUT' && u.pathname.startsWith('/api/extensions/config/')) { const id=decodeURIComponent(u.pathname.slice('/api/extensions/config/'.length));const b=await body(req);return send(res,200,{value:await extensions.setConfiguration(extensions.records.get(id),String(b.key||''),b.value)}) }
      if (req.method==='POST' && u.pathname==='/api/workspace') { const b=await body(req); const target=path.resolve(String(b.path||'')); if (!target || target===path.parse(target).root) return send(res,400,{error:'Choose a project directory, not a filesystem root'}); await fs.mkdir(target,{recursive:true}); await languageIntelligence.switchWorkspace(target);workspace=target; return send(res,200,{workspace}); }
      if (req.method==='GET' && u.pathname==='/api/tree') return send(res,200,{tree:await walk(workspace)});
      if (req.method==='GET' && u.pathname==='/api/file') { const p=safePath(workspace,u.searchParams.get('path')||''); const st=await fs.stat(p); if(!st.isFile())return send(res,400,{error:'Not a file'}); if(st.size>2_000_000)return send(res,413,{error:'File exceeds 2 MB editor limit'}); return send(res,200,{path:path.relative(workspace,p),content:await fs.readFile(p,'utf8'),size:st.size}); }
      if (req.method==='PUT' && u.pathname==='/api/file') { const b=await body(req); const p=safePath(workspace,String(b.path||'')); await fs.mkdir(path.dirname(p),{recursive:true}); await fs.writeFile(p,String(b.content??''),'utf8'); return send(res,200,{saved:true,path:b.path}); }
      if (req.method==='POST' && u.pathname==='/api/create') { const b=await body(req); const rel=String(b.path||''); if(!rel)return send(res,400,{error:'Path required'}); const p=safePath(workspace,rel); await fs.mkdir(path.dirname(p),{recursive:true}); if(b.type==='directory')await fs.mkdir(p,{recursive:false}); else await fs.writeFile(p,String(b.content??''),{flag:'wx'}); return send(res,201,{created:true,path:rel}); }
      if (req.method==='DELETE' && u.pathname==='/api/file') { const p=safePath(workspace,String(u.searchParams.get('path')||'')); if(p===workspace)return send(res,400,{error:'Cannot delete workspace root'}); await fs.rm(p,{recursive:true,force:false}); return send(res,200,{deleted:true}); }
      if (req.method==='GET' && u.pathname==='/api/search') { const q=(u.searchParams.get('q')||'').toLowerCase(); if(!q)return send(res,200,{matches:[]}); const matches=[]; const scan=async(d,r='')=>{for(const e of await fs.readdir(d,{withFileTypes:true})){if(['node_modules','.git','.forge'].includes(e.name))continue;const rel=path.posix.join(r,e.name),p=path.join(d,e.name);if(e.isDirectory())await scan(p,rel);else if(matches.length<500){try{const s=await fs.readFile(p,'utf8');if(s.length<500000)s.split('\n').forEach((line,i)=>{if(line.toLowerCase().includes(q)&&matches.length<500)matches.push({path:rel,line:i+1,text:line.trim().slice(0,240)});});}catch{}}}};await scan(workspace);return send(res,200,{matches}); }
      if (req.method==='POST' && u.pathname==='/api/command') {
        const b=await body(req),command=String(b.command||'').trim(),id=String(b.id||randomUUID());
        if(!command)return send(res,400,{error:'Command required'});
        if(!/^[a-zA-Z0-9-]{8,80}$/.test(id))return send(res,400,{error:'Invalid command id'});
        if(runningCommands.has(id))return send(res,409,{error:'Command id is already running'});
        // Stream process output as it arrives so Run can be stopped and Output remains live.
        res.writeHead(200,{'content-type':'application/x-ndjson; charset=utf-8','cache-control':'no-store','connection':'keep-alive'});
        const write=event=>{if(!res.destroyed)res.write(JSON.stringify(event)+'\n')};
        const child=spawn(command,{cwd:workspace,env:{...process.env,TERM:'xterm-256color',PYTHONUNBUFFERED:'1'},shell:true,detached:process.platform!=='win32',windowsHide:true});
        const entry={child,finished:false,timedOut:false};runningCommands.set(id,entry);write({type:'start',id});
        const stop=()=>{if(entry.finished)return;if(process.platform==='win32'){const killer=spawn('taskkill.exe',['/PID',String(child.pid),'/T','/F'],{stdio:'ignore',windowsHide:true});killer.on('error',()=>child.kill())}else{try{process.kill(-child.pid,'SIGTERM')}catch{child.kill('SIGTERM')}}};
        const timer=setTimeout(()=>{entry.timedOut=true;stop()},120000);
        const finish=code=>{if(entry.finished)return;entry.finished=true;clearTimeout(timer);runningCommands.delete(id);write({type:'exit',code:code??-1,timedOut:entry.timedOut});res.end()};
        child.stdout.on('data',data=>write({type:'stdout',data:data.toString()}));child.stderr.on('data',data=>write({type:'stderr',data:data.toString()}));
        child.on('error',error=>{write({type:'stderr',data:error.message+'\n'});finish(-1)});child.on('close',finish);
        res.on('close',()=>{if(!entry.finished){stop();clearTimeout(timer);runningCommands.delete(id)}});
        return;
      }
      if(req.method==='POST'&&u.pathname==='/api/command/stop'){
        const b=await body(req),entry=runningCommands.get(String(b.id||''));if(!entry)return send(res,200,{stopped:false});
        if(process.platform==='win32'){const killer=spawn('taskkill.exe',['/PID',String(entry.child.pid),'/T','/F'],{stdio:'ignore',windowsHide:true});killer.on('error',()=>entry.child.kill())}else{try{process.kill(-entry.child.pid,'SIGTERM')}catch{entry.child.kill('SIGTERM')}}
        return send(res,200,{stopped:true});
      }
      if (req.method==='GET' && u.pathname==='/api/git') { const r=await run('git',['status','--short','--branch'],workspace,15000); return send(res,200,{...r,available:r.code!==-1}); }
      if (req.method==='POST' && u.pathname==='/api/git') { const b=await body(req); const action=String(b.action||''); const args={status:['status','--short','--branch'],diff:['diff','--'],branches:['branch','--all'],log:['log','-8','--oneline'],stage:['add','--',String(b.path||'.')],unstage:['restore','--staged','--',String(b.path||'.')],commit:['commit','-m',String(b.message||'Forge IDE commit')],pull:['pull'],push:['push']}; if(!args[action])return send(res,400,{error:'Unsupported Git action'}); const r=await run('git',args[action],workspace,60000); return send(res,200,r); }
      if (req.method==='GET' && u.pathname==='/api/tools') return send(res,200,{tools:languageIntelligence.toolchains().tools});
      return send(res,404,{error:'API route not found'});
    }
    if(u.pathname.startsWith('/assets/fonts/')){const rel=decodeURIComponent(u.pathname.slice('/assets/fonts/'.length));const p=safePath(path.join(ROOT,'assets','fonts'),rel);const data=await fs.readFile(p);return send(res,200,data,{'.ttf':'font/ttf','.otf':'font/otf','.woff2':'font/woff2'}[path.extname(p)]||'application/octet-stream')}
    const rel=u.pathname==='/'?'index.html':decodeURIComponent(u.pathname.slice(1)); const p=safePath(path.join(ROOT,'public'),rel); const data=await fs.readFile(p); return send(res,200,data,mime[path.extname(p)]||'application/octet-stream');
  } catch(e) { return send(res, e.code==='ENOENT'?404:400,{error:e.message}); }
});
server.listen(PORT,HOST,()=>console.log(`Forge IDE listening at http://${HOST}:${PORT}\nWorkspace: ${workspace}`));
server.on('close',()=>languageIntelligence.shutdown());
