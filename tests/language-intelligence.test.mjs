import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs/promises';
import os from 'node:os';
import path from 'node:path';
import { spawnSync } from 'node:child_process';
import { LanguageIntelligenceManager } from '../language-intelligence.mjs';

test('language profiles report real tool detection and advertise no missing server capabilities', () => {
  const manager=new LanguageIntelligenceManager({getWorkspace:()=>process.cwd()});
  const result=manager.toolchains(true);
  assert.ok(result.profiles.some(profile=>profile.id==='python'));
  for(const profile of result.profiles)if(!profile.available&&!profile.builtinProvider)assert.deepEqual(profile.capabilities,[]);
});

test('LSP features come from the installed clangd server', async t => {
  const clangd=spawnSync('sh',['-lc','command -v clangd'],{encoding:'utf8'}).stdout.trim();
  if(!clangd){t.skip('clangd is not installed; no mock language results are used');return}
  const root=await fs.mkdtemp(path.join(os.tmpdir(),'forge-language-c-'));
  const file='main.c';
  const source='int calculate_value(int input) { return input + 1; }\nint main(void) { return calculate_value(2); }\n';
  await fs.writeFile(path.join(root,file),source);
  const manager=new LanguageIntelligenceManager({getWorkspace:()=>root,configPath:path.join(root,'settings.json')});
  await manager.approveServer('clangd');
  t.after(async()=>{await manager.shutdown();await fs.rm(root,{recursive:true,force:true})});

  const completion=await manager.request(file,'textDocument/completion',{text:source,position:{line:1,character:35}});
  assert.ok(Array.isArray(completion.items),'clangd returns an LSP completion list');
  const hover=await manager.request(file,'textDocument/hover',{text:source,position:{line:1,character:34}});
  assert.ok(hover?.contents,'clangd returns symbol documentation');
  const definition=await manager.request(file,'textDocument/definition',{text:source,position:{line:1,character:35}});
  assert.ok(definition?.uri||definition?.[0]?.uri,'clangd resolves the function definition');
  const references=await manager.request(file,'textDocument/references',{text:source,position:{line:0,character:5},context:{includeDeclaration:true}});
  assert.ok(Array.isArray(references)&&references.length>=2,'clangd finds function references');
  const renamed=await manager.request(file,'textDocument/rename',{text:source,position:{line:0,character:5},newName:'compute_value'});
  assert.ok(renamed?.changes||renamed?.documentChanges,'clangd returns a workspace rename edit');
  const formatting=await manager.request(file,'textDocument/formatting',{text:source});
  assert.ok(Array.isArray(formatting),'clangd implements document formatting');

  const invalid='int main(void) { return not_declared; }\n';
  await manager.sync(file,invalid);
  await new Promise(resolve=>setTimeout(resolve,300));
  const diagnostics=await manager.diagnostics(file);
  assert.ok(diagnostics.some(item=>item.message?.includes('not_declared')),'clangd publishes diagnostics for the actual test file');
});

test('React and TypeScript files use Forge TypeScript runtime for real IntelliSense', async t => {
  const root=await fs.mkdtemp(path.join(os.tmpdir(),'forge-language-tsx-'));
  const file='App.tsx';const source='const calculateValue = () => 1;\ncal\n';
  await fs.writeFile(path.join(root,file),source);
  const manager=new LanguageIntelligenceManager({getWorkspace:()=>root,configPath:path.join(root,'settings.json')});
  t.after(async()=>{await manager.shutdown();await fs.rm(root,{recursive:true,force:true})});
  try {
    const result=await manager.request(file,'textDocument/completion',{text:source,position:{line:1,character:3},timeout:15000});
    const items=Array.isArray(result)?result:result?.items||[];
    assert.ok(items.some(item=>(typeof item.label==='string'?item.label:item.label?.label)==='calculateValue'),'TypeScript server resolves the current file symbol');
  } catch(error) {
    if(/needs typescript-language-server/.test(error.message))t.skip('bundled TypeScript language server is unavailable');else throw error;
  }
});

test('Forge-bundled language servers are discovered and enabled by default', () => {
  const manager=new LanguageIntelligenceManager({getWorkspace:()=>process.cwd()});
  const profiles=manager.toolchains(true).profiles;
  for(const id of ['javascript','python','bash','html','css','json','yaml']) {
    const profile=profiles.find(item=>item.id===id);
    assert.ok(profile?.available,`${id} has its Forge-bundled language server`);
    assert.equal(profile.approved,true,`${id} starts without a Toolchains approval step`);
    assert.equal(profile.server.managed,true,`${id} uses the bundled server path`);
  }
});
