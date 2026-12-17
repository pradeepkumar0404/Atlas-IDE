#!/usr/bin/env node
import fs from 'node:fs/promises';
import path from 'node:path';
import os from 'node:os';
import { spawnSync } from 'node:child_process';
import { fileURLToPath } from 'node:url';
import { ExtensionManager } from '../../manager.mjs';
import { packExtension } from '../../package.mjs';

const CLI_ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '../../..');
const [command, ...args] = process.argv.slice(2);
const templates = ['basic','sidebar','custom-editor','toolbar','theme','language-support','lsp','debugger','ai-provider','security-tool'];
const usage = `Atlas Extension CLI\n\nCommands:\n  atlas-ext create <name> [--template ${templates.join('|')}]\n  atlas-ext dev [directory]\n  atlas-ext validate [directory]\n  atlas-ext build [directory]\n  atlas-ext package [directory] [output.atlas-ext]\n  atlas-ext test [directory]`;
function slug(s){return String(s||'my-extension').toLowerCase().replace(/[^a-z0-9-]+/g,'-').replace(/^-|-$/g,'')||'my-extension';}
function run(bin, argv, cwd){const result=spawnSync(bin,argv,{cwd,stdio:'inherit',shell:false});if(result.error)throw result.error;if(result.status!==0)process.exit(result.status||1);}
async function validate(dir){const root=await fs.realpath(dir);const manager=new ExtensionManager({dataDir:path.join(os.tmpdir(),'atlas-ext-validation'),getWorkspace:async()=>root});return manager.readManifest(root, undefined, { checkDependencies: false });}

try {
  if(!command||command==='--help'||command==='help'){console.log(usage);process.exit(0);}
  if(command==='create'){
    const name=args.find(x=>!x.startsWith('--'));if(!name)throw new Error('Provide an extension folder name.');
    const ti=args.indexOf('--template'),template=ti>=0?args[ti+1]:'basic';if(!templates.includes(template))throw new Error(`Unknown template ${template}. Choose: ${templates.join(', ')}`);
    const dir=path.resolve(name),id=`local.${slug(path.basename(dir))}`;await fs.mkdir(dir,{recursive:false});
    const contribution=template==='sidebar'?'views':template==='custom-editor'?'editorViews':template==='toolbar'?'toolbar':template==='theme'?'themes':template==='language-support'?'languages':template==='lsp'?'lsp':template==='debugger'?'debuggers':template==='ai-provider'?'aiProviders':template==='security-tool'?'securityTools':'commands';
    const value=contribution==='commands'?[{command:`${slug(name)}.hello`,title:'Hello'}]:contribution==='toolbar'?[{id:`${slug(name)}.toolbar`,title:'Run sample',command:`${slug(name)}.hello`}]:contribution==='themes'?[{id:`${slug(name)}.theme`,label:'Sample theme',colors:{'--bg':'#101318','--panel':'#191e26','--editor':'#0d1015','--text':'#e5eaf2','--accent':'#7798d7'}}]:[{id:`${slug(name)}.${contribution}`,title:'Sample contribution',location:'sidebar'}];
    const manifest={manifestVersion:1,apiVersion:'1.0.0',minimumAtlasVersion:'0.1.0',id,name:path.basename(dir),publisher:'Local',version:'0.1.0',description:`Atlas ${template} extension`,entryPoint:'index.cjs',activationEvents:['onStartupFinished'],permissions:[],contributes:{[contribution]:value}};
    await fs.writeFile(path.join(dir,'atlas-extension.json'),JSON.stringify(manifest,null,2)+'\n');
    await fs.writeFile(path.join(dir,'index.cjs'),`exports.activate = ({ atlas }) => {\n  atlas.commands.register('${slug(name)}.hello', 'Hello from ${path.basename(dir)}', () => 'Hello from Atlas');\n};\n`);
    await fs.writeFile(path.join(dir,'README.md'),`# ${path.basename(dir)}\n\nCreated with Atlas Extension CLI (${template}).\n\nRun \`atlas-ext validate\`, then install this folder from Atlas IDE → Extensions.\n`);
    console.log(`Created ${dir} using the ${template} template.`);process.exit(0);
  }
  const dir=path.resolve(args.find(x=>!x.endsWith('.atlas-ext'))||'.');
  if(command==='validate'){
    const m=await validate(dir);console.log(`Valid Atlas extension: ${m.id} v${m.version}\nAPI ${m.apiVersion}; ${Object.values(m.contributes).reduce((n,x)=>n+x.length,0)} declared contributions.`);process.exit(0);
  }
  if(command==='build'){
    await validate(dir);const tsconfig=path.join(dir,'tsconfig.json');if(await fs.stat(tsconfig).then(s=>s.isFile(),()=>false)){run(process.execPath,[path.join(CLI_ROOT,'node_modules/typescript/bin/tsc'),'-p',tsconfig],dir);}else console.log('No tsconfig.json found; JavaScript extension validated (nothing to compile).');process.exit(0);
  }
  if(command==='package'){
    const manifest=await validate(dir);const output=path.resolve(args.find(x=>x.endsWith('.atlas-ext'))||`${manifest.id}-${manifest.version}.atlas-ext`);const result=await packExtension(dir,output);console.log(`Created ${result.file} (${result.bytes} bytes)\nSHA-256 ${result.sha256}`);process.exit(0);
  }
  if(command==='dev'){
    await validate(dir);const endpoint=process.env.ATLAS_IDE_URL||'http://127.0.0.1:4173';const install=async()=>{const res=await fetch(`${endpoint}/api/extensions/install-directory`,{method:'POST',headers:{'content-type':'application/json'},body:JSON.stringify({path:dir})});const data=await res.json();if(!res.ok)throw new Error(data.error||`Atlas IDE returned ${res.status}`);console.log(`Installed development extension ${data.extension.id}; enable it in Atlas IDE → Extensions.`);};await install();
    console.log('Watching extension files. Save a change to reinstall the local copy. Press Ctrl+C to stop.');let previous='';
    const fingerprint=async()=>{const files=[];const walk=async d=>{for(const e of await fs.readdir(d,{withFileTypes:true})){if(['.git','node_modules'].includes(e.name))continue;const f=path.join(d,e.name);if(e.isDirectory())await walk(f);else if(e.isFile()){const s=await fs.stat(f);files.push(`${f}:${s.size}:${s.mtimeMs}`)}}};await walk(dir);return files.sort().join('|')};
    previous=await fingerprint();setInterval(async()=>{try{const next=await fingerprint();if(next!==previous){previous=next;await new Promise(r=>setTimeout(r,300));await install();}}catch(e){console.error(e.message)}},700);process.stdin.resume();process.exitCode=0;
  }
  if(command==='test'){const testDir=path.join(dir,'tests');if(!await fs.stat(testDir).then(s=>s.isDirectory(),()=>false))throw new Error('No tests/ directory found. Add Node.js tests before running atlas-ext test.');run(process.execPath,['--test',testDir],dir);process.exit(0);}
  throw new Error(`Unknown command: ${command}\n\n${usage}`);
} catch(error){console.error(`atlas-ext: ${error.message}`);process.exit(1);}
