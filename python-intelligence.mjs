import { spawn } from 'node:child_process';

const catalogSource = String.raw`import builtins, inspect, json, keyword, pkgutil, sys
items = {}
for name in keyword.kwlist:
    items[name] = {"label": name, "insertText": name, "kind": 14, "detail": "Python keyword"}
for name in dir(builtins):
    if name.startswith('__'): continue
    value = getattr(builtins, name)
    try: signature = name + str(inspect.signature(value)) if callable(value) else name
    except Exception: signature = name
    doc = (inspect.getdoc(value) or "").splitlines()
    items[name] = {"label": name, "insertText": name, "kind": 3 if callable(value) else 6, "detail": (signature + (" — " + doc[0] if doc else ""))[:240], "documentation": "\n".join(doc[:8])}
modules = sorted(set(getattr(sys, "stdlib_module_names", set())).union(item.name for item in pkgutil.iter_modules()))
print(json.dumps({"items": list(items.values()), "modules": modules, "keywords": keyword.kwlist}))`;

const moduleMembersSource = String.raw`import importlib, inspect, json, sys
data = json.load(sys.stdin)
name = data["module"]
stdlib = getattr(sys, "stdlib_module_names", set())
if name.split(".")[0] not in stdlib:
    print("[]")
else:
    try:
        module = importlib.import_module(name)
        values = []
        for item in dir(module):
            if item.startswith("_"): continue
            value = getattr(module, item, None)
            try: signature = item + str(inspect.signature(value)) if callable(value) else item
            except Exception: signature = item
            values.append({"label": item, "insertText": item, "kind": 3 if callable(value) else 6, "detail": signature[:240], "documentation": (inspect.getdoc(value) or "")[:1200]})
        print(json.dumps(values))
    except Exception:
        print("[]")`;

const pythonHoverSource = String.raw`import builtins, inspect, json, keyword, sys
name = json.load(sys.stdin)["word"]
result = ""
if name in keyword.kwlist:
    result = "Python keyword: " + name
elif name.isidentifier() and hasattr(builtins, name):
    value = getattr(builtins, name)
    try: signature = name + str(inspect.signature(value))
    except Exception: signature = name
    doc = (inspect.getdoc(value) or "").splitlines()[:8]
    result = signature + ("\n" + "\n".join(doc) if doc else "")
print(json.dumps({"text": result}))`;

function runPython(source, input = '', timeout = 5000) {
  return new Promise(resolve => {
    let child;
    try { child = spawn(process.env.PYTHON || (process.platform==='win32'?'python':'python3'), ['-c', source], { shell: false, stdio: ['pipe','pipe','pipe'] }); }
    catch (error) { resolve({ code: -1, stdout: '', stderr: error.message }); return; }
    let stdout = '', stderr = '', done = false;
    const finish = value => { if(done)return;done=true;clearTimeout(timer);resolve(value); };
    const timer = setTimeout(() => { child.kill('SIGKILL'); finish({code:-1,stdout,stderr:'Python language provider timed out'}); }, timeout);
    child.stdout.on('data', chunk => { stdout += chunk; if(stdout.length>4_000_000){child.kill('SIGKILL');finish({code:-1,stdout:'',stderr:'Python language response exceeded its limit'})} });
    child.stderr.on('data', chunk => { stderr = (stderr+chunk).slice(-4000); });
    child.on('error', error => finish({code:-1,stdout,stderr:error.message}));
    child.on('close', code => finish({code:code??-1,stdout,stderr}));
    child.stdin.end(input);
  });
}

let catalogCache = { expires:0, value:null };
let catalogPromise = null;
const moduleCache = new Map();
const symbolCache = new Map();
async function getCatalog() {
  if(catalogCache.value&&catalogCache.expires>Date.now())return catalogCache.value;
  if(!catalogPromise)catalogPromise=(async()=>{const result=await runPython(catalogSource);if(result.code!==0)throw new Error(result.stderr||'Python interpreter is unavailable');catalogCache={expires:Date.now()+300000,value:JSON.parse(result.stdout)};return catalogCache.value})().finally(()=>{catalogPromise=null});
  return catalogPromise;
}
const matches = (items, prefix) => items.filter(item => item.label.toLowerCase().startsWith(prefix.toLowerCase()));

export async function pythonCompletions({prefix='',line='',text='',position=0}={}) {
  const typed=String(prefix).slice(0,100), before=String(line).slice(0,4000), source=String(text).slice(-100000);
  const catalog=await getCatalog();
  const fromModule=/\bfrom\s+([A-Za-z_]\w*(?:\.[A-Za-z_]\w*)*)\s+import\s+[A-Za-z_\w]*$/.exec(before);
  if(fromModule){const module=fromModule[1];let members=moduleCache.get(module);if(!members){const result=await runPython(moduleMembersSource,JSON.stringify({module}),4000);try{members=JSON.parse(result.stdout)}catch{members=[]}moduleCache.set(module,members)}return {items:matches(members,typed).slice(0,60),provider:'python-stdlib'};}
  if(/\b(?:from|import)\s+[A-Za-z_\w.]*$/.test(before))return {items:matches(catalog.modules.map(label=>({label,insertText:label,kind:9,detail:'Installed Python module'})),typed).slice(0,60),provider:'python-runtime'};

  const names=new Map(catalog.items.map(item=>[item.label,item]));
  // Read names from valid Python syntax trees so local definitions/imports are actual source symbols.
  const symbolsSource=String.raw`import ast, json, sys
source=json.load(sys.stdin)
try: tree=ast.parse(source)
except Exception: tree=None
values={}
if tree:
 for node in ast.walk(tree):
  if isinstance(node,(ast.FunctionDef,ast.AsyncFunctionDef)): values[node.name]={"label":node.name,"kind":3,"detail":node.name+"("+ast.unparse(node.args)+")","documentation":ast.get_docstring(node) or ""}
  elif isinstance(node,ast.ClassDef): values[node.name]={"label":node.name,"kind":7,"detail":"class "+node.name,"documentation":ast.get_docstring(node) or ""}
  elif isinstance(node,ast.Name): values.setdefault(node.id,{"label":node.id,"kind":6,"detail":"Name in current Python file"})
  elif isinstance(node,ast.arg): values.setdefault(node.arg,{"label":node.arg,"kind":6,"detail":"Parameter in current Python file"})
  elif isinstance(node,ast.alias):
   name=node.asname or node.name.split('.')[0];values.setdefault(name,{"label":name,"kind":9,"detail":"Imported module"})
print(json.dumps(list(values.values())))`;
  const caret=Math.max(0,Math.min(source.length,Number(position)||0));
  const stableSource=caret>0?source.slice(0,caret).replace(/[A-Za-z_]\w*$/,'')+source.slice(caret).replace(/^[A-Za-z_]\w*/, ''):source;
  let localNames=symbolCache.get(stableSource);
  if(!localNames){const symbols=await runPython(symbolsSource,JSON.stringify(stableSource),2500);try{localNames=JSON.parse(symbols.stdout);symbolCache.set(stableSource,localNames);if(symbolCache.size>40)symbolCache.delete(symbolCache.keys().next().value)}catch{localNames=[]}}
  for(const value of localNames){const item=typeof value==='string'?{label:value,kind:6,detail:'Name in current Python file'}:value;if(!names.has(item.label))names.set(item.label,{insertText:item.label,...item})}
  const items=matches([...names.values()],typed);
  return {items:items.slice(0,60),provider:'python-runtime'};
}

export function warmPython(){return getCatalog().then(()=>true)}

export async function pythonHover(word='') {
  const value=String(word).slice(0,100);
  if(!/^[A-Za-z_]\w*$/.test(value))return '';
  const result=await runPython(pythonHoverSource,JSON.stringify({word:value}),2500);
  try{return JSON.parse(result.stdout).text||''}catch{return ''}
}

export async function pythonSignature({name='',text='',activeParameter=0}={}) {
  const source=String.raw`import ast,builtins,inspect,json,sys
data=json.load(sys.stdin);name=data['name'];source=data['text'];active=max(0,int(data.get('activeParameter',0)));found=None
try:
 tree=ast.parse(source)
 for node in ast.walk(tree):
  if isinstance(node,(ast.FunctionDef,ast.AsyncFunctionDef)) and node.name==name:
   args=ast.unparse(node.args);parameters=[]
   for arg in node.args.posonlyargs+node.args.args: parameters.append({'label':arg.arg+(': '+ast.unparse(arg.annotation) if arg.annotation else '')})
   if node.args.vararg: parameters.append({'label':'*'+node.args.vararg.arg})
   for arg in node.args.kwonlyargs: parameters.append({'label':arg.arg+(': '+ast.unparse(arg.annotation) if arg.annotation else '')})
   if node.args.kwarg: parameters.append({'label':'**'+node.args.kwarg.arg})
   found={'label':name+'('+args+')','documentation':ast.get_docstring(node) or '', 'parameters':parameters};break
except Exception: pass
if not found:
 import re
 match=re.search(r'(?m)^\s*(?:async\s+)?def\s+'+re.escape(name)+r'\s*\(([^)]*)\)(?:\s*->\s*([^:]+))?\s*:',source)
 if match:
  args=match.group(1);parameters=[{'label':item.strip()} for item in args.split(',') if item.strip()]
  found={'label':name+'('+args+')'+(' -> '+match.group(2).strip() if match.group(2) else ''),'documentation':'','parameters':parameters}
if not found and hasattr(builtins,name):
 value=getattr(builtins,name)
 try:
  signature=inspect.signature(value);found={'label':name+str(signature),'documentation':inspect.getdoc(value) or '', 'parameters':[{'label':str(parameter)} for parameter in signature.parameters.values()]}
 except Exception: pass
if found: print(json.dumps({'signatures':[found],'activeSignature':0,'activeParameter':min(active,max(0,len(found['parameters'])-1))}))
else: print('{}')`;
  const result=await runPython(source,JSON.stringify({name:String(name).split('.').at(-1),text:String(text).slice(-100000),activeParameter}),3000);
  try{return JSON.parse(result.stdout)}catch{return null}
}
