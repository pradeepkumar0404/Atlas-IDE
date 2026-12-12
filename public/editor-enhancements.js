(() => {
  const editor = document.getElementById('editor');
  const highlight = document.querySelector('#editorHighlight code');
  const surface = document.querySelector('.code-surface');
  const menu = document.getElementById('completionMenu');
  const signatureHint = document.createElement('div'); signatureHint.className = 'signature-hint hidden'; signatureHint.setAttribute('role','status'); surface.append(signatureHint);
  const hover = document.getElementById('hoverTooltip');
  if (!editor || !highlight || !surface || !menu) return;

  const languageByExtension = {
    js: 'javascript', jsx: 'jsx', mjs: 'javascript', cjs: 'javascript', ts: 'typescript', tsx: 'tsx',
    py: 'python', pyw: 'python', html: 'markup', htm: 'markup', xml: 'markup', svg: 'markup',
    css: 'css', scss: 'scss', less: 'less', json: 'json', jsonc: 'json', md: 'markdown', mdx: 'markdown',
    sh: 'bash', bash: 'bash', zsh: 'bash', yml: 'yaml', yaml: 'yaml', sql: 'sql', rs: 'rust',
    c: 'c', h: 'c', cc: 'cpp', cpp: 'cpp', hpp: 'cpp', java: 'java', go: 'go', php: 'php',
    cs: 'csharp', swift: 'swift', lua: 'lua', toml: 'toml', rb: 'ruby', kt: 'kotlin', kts: 'kotlin',
    dart: 'dart', scala: 'scala', ex: 'elixir', exs: 'elixir', erl: 'erlang', hs: 'haskell',
    r: 'r', pl: 'perl', ps1: 'powershell', proto: 'protobuf', graphql: 'graphql', gql: 'graphql',
    fs: 'fsharp', fsx: 'fsharp', vb: 'vbnet', m: 'objectivec', mm: 'objectivec',
    vue: 'markup', svelte: 'markup', dockerfile: 'docker', makefile: 'makefile', mk: 'makefile'
  };
  const grammarByLanguage = { jsx: 'javascript', tsx: 'typescript', scss: 'css', less: 'css', jsonc: 'json', mdx: 'markdown' };
  let suggestions = [];
  let selected = 0;
  let token = null;
  let highlightFrame = 0;
  let completionSequence = 0;
  let signatureSequence = 0;
  let signatureTimer = 0;
  let semanticSequence = 0, diagnosticSequence = 0, inlaySequence = 0, documentHighlightSequence = 0;
  let semanticTokens = [], semanticLegend = null, inlineDiagnostics = [], currentInlayHints = [], codeActionItems = [], documentHighlights = [], codeLenses = [], multiCarets = [];
  let featureTimer = 0, menuMode = 'completion';
  const decorationLayer = document.getElementById('editorDecorations');
  const diagnosticLayer = document.getElementById('diagnosticLayer');
  const inlayLayer = document.getElementById('inlayLayer');
  const bracketLayer = document.getElementById('bracketLayer');
  const symbolLayer = document.getElementById('symbolLayer');
  const codeLensLayer = document.getElementById('codeLensLayer');
  const multiCursorLayer = document.getElementById('multiCursorLayer');
  const minimap = document.getElementById('editorMinimap');
  let completionTimer = 0;
  let hoverTimer = 0;
  let hoverSequence = 0;
  const reportedLanguageIssues = new Set();
  const loadingGrammars = new Set();
  const completionCache = new Map();

  function activeLanguage() {
    const file = document.getElementById('fileStatus')?.textContent || '';
    const extension = file.split('/').pop().split('.').pop().toLowerCase();
    return languageByExtension[extension] || '';
  }

  function renderHighlight() {
    cancelAnimationFrame(highlightFrame);
    highlightFrame = requestAnimationFrame(() => {
      const language = activeLanguage();
      const grammarName = grammarByLanguage[language] || language;
      const grammar = Prism.languages[grammarName];
      if (language && !grammar && Prism.plugins?.autoloader && !loadingGrammars.has(grammarName)) {
        loadingGrammars.add(grammarName);
        Prism.plugins.autoloader.loadLanguages(grammarName, () => { loadingGrammars.delete(grammarName); renderHighlight(); });
      }
      const source = editor.value || ' ';
      highlight.className = language ? `language-${grammarByLanguage[language] || language}` : '';
      document.getElementById('editorHighlight').classList.toggle('word-wrap', editor.classList.contains('word-wrap'));
      highlight.innerHTML = paintSemanticTokens(source,grammar,grammarByLanguage[language]||language);
      const pre = document.getElementById('editorHighlight');
      pre.scrollTop = editor.scrollTop;
      pre.scrollLeft = editor.scrollLeft;
    });
  }

  function escapeHtml(value) { return value.replace(/[&<>]/g, char => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;' })[char]); }
  function reportLanguageIssue(language, message) { const key=`${language}:${message}`;if(reportedLanguageIssues.has(key))return;reportedLanguageIssues.add(key);window.toast?.(message); }
  function intelligenceEnabled(){return localStorage.getItem('forge-intelligence-enabled')!=='false'}
  function featureEnabled(key){return localStorage.getItem(key)!=='false'}
  function documentPosition(offset){const rows=editor.value.slice(0,offset).split('\n');return {line:rows.length-1,character:rows.at(-1).length}}
  function charWidth(){const style=getComputedStyle(editor),canvas=charWidth.canvas||(charWidth.canvas=document.createElement('canvas')),ctx=canvas.getContext('2d');ctx.font=style.font;return ctx.measureText('M').width||7.2}
  function editorLineHeight(){return parseFloat(getComputedStyle(editor).lineHeight)||21}
  function paintSemanticTokens(source,grammar,name){if(!intelligenceEnabled()||!featureEnabled('forge-semantic-highlighting')||!semanticLegend||!semanticTokens?.length)return grammar?Prism.highlight(source,grammar,name):escapeHtml(source);const types=semanticLegend.tokenTypes||[],mods=semanticLegend.tokenModifiers||[],rows=source.split('\n'),lineOffsets=[];let offset=0;for(const row of rows){lineOffsets.push(offset);offset+=row.length+1}let line=0,start=0;const spans=[];for(let i=0;i+4<semanticTokens.length;i+=5){const dl=semanticTokens[i],ds=semanticTokens[i+1],length=semanticTokens[i+2],type=types[semanticTokens[i+3]];line+=dl;start=dl===0?start+ds:ds;if(!type||!length||line>=rows.length)continue;const from=lineOffsets[line]+start,to=Math.min(source.length,from+length),modifiers=[];for(let bit=0;bit<mods.length&&bit<31;bit++)if((semanticTokens[i+4]&(1<<bit))!==0)modifiers.push(mods[bit]);spans.push({from,to,type,modifiers})}spans.sort((a,b)=>a.from-b.from);let html='',cursor=0;for(const span of spans){if(span.from<cursor||span.from>=span.to)continue;const before=source.slice(cursor,span.from),chunk=source.slice(span.from,span.to),safe=String(span.type).replace(/[^\w-]/g,'-');html+=(grammar?Prism.highlight(before,grammar,name):escapeHtml(before))+`<span class="semantic-token semantic-${safe} ${span.modifiers.map(value=>'semantic-mod-'+String(value).replace(/[^\w-]/g,'-')).join(' ')}">${grammar?Prism.highlight(chunk,grammar,name):escapeHtml(chunk)}</span>`;cursor=span.to}const tail=source.slice(cursor);return html+(grammar?Prism.highlight(tail,grammar,name):escapeHtml(tail))}
  function scheduleIntelligence(){clearTimeout(featureTimer);featureTimer=setTimeout(()=>{requestSemanticTokens();requestInlineDiagnostics();requestInlayHints()},220)}
  async function requestSemanticTokens(){const seq=++semanticSequence,language=activeLanguage(),file=document.getElementById('fileStatus')?.textContent||'';if(!intelligenceEnabled()||!featureEnabled('forge-semantic-highlighting')||!language||file==='No file selected'){semanticTokens=[];semanticLegend=null;renderHighlight();return}try{const response=await fetch('/api/language/request',{method:'POST',headers:{'content-type':'application/json'},body:JSON.stringify({feature:'semanticTokens',file,text:editor.value})});const data=await response.json().catch(()=>({}));if(seq!==semanticSequence)return;if(!response.ok){semanticTokens=[];semanticLegend=null;renderHighlight();return}semanticTokens=data.result?.data||[];semanticLegend=data.legend;renderHighlight()}catch{if(seq===semanticSequence){semanticTokens=[];semanticLegend=null;renderHighlight()}}}
  async function requestInlineDiagnostics(){const seq=++diagnosticSequence,file=document.getElementById('fileStatus')?.textContent||'';if(!intelligenceEnabled()||!featureEnabled('forge-inline-diagnostics')||!file||file==='No file selected'){inlineDiagnostics=[];renderInlineDiagnostics();return}try{const response=await fetch('/api/language/diagnostics',{method:'POST',headers:{'content-type':'application/json'},body:JSON.stringify({file,text:editor.value})});const data=await response.json().catch(()=>({}));if(seq!==diagnosticSequence)return;inlineDiagnostics=data.diagnostics||[];renderInlineDiagnostics()}catch{if(seq===diagnosticSequence){inlineDiagnostics=[];renderInlineDiagnostics()}}}
  function renderInlineDiagnostics(){if(!diagnosticLayer)return;diagnosticLayer.replaceChildren();if(!intelligenceEnabled()||!featureEnabled('forge-inline-diagnostics'))return;const width=charWidth();for(const item of inlineDiagnostics){const row=item.range?.start?.line||0,start=item.range?.start?.character||0,end=item.range?.end?.character||start+1,mark=document.createElement('button');mark.type='button';mark.className=`diagnostic-underline severity-${item.severity||3}`;mark.style.left=`${8+start*width-editor.scrollLeft}px`;mark.style.top=`${14+(row*editorLineHeight())-editor.scrollTop+18}px`;mark.style.width=`${Math.max(width,Math.min(500,(end-start)*width))}px`;mark.title=item.message||'Language diagnostic';mark.setAttribute('aria-label',mark.title);mark.onclick=event=>{event.preventDefault();event.stopPropagation();openCodeActions(item.range,item)};diagnosticLayer.append(mark)}}
  async function requestInlayHints(){const seq=++inlaySequence,file=document.getElementById('fileStatus')?.textContent||'';if(!intelligenceEnabled()||!featureEnabled('forge-inlay-hints')||!file||file==='No file selected'){if(inlayLayer)inlayLayer.replaceChildren();return}const lines=editor.value.split('\n');try{const response=await fetch('/api/language/request',{method:'POST',headers:{'content-type':'application/json'},body:JSON.stringify({feature:'inlayHints',file,text:editor.value,range:{start:{line:0,character:0},end:{line:Math.max(0,lines.length-1),character:lines.at(-1).length}}})});const data=await response.json().catch(()=>({}));if(seq!==inlaySequence)return;renderInlayHints(data.result||[])}catch{if(seq===inlaySequence&&inlayLayer)inlayLayer.replaceChildren()}}
  function renderInlayHints(hints){if(!inlayLayer)return;currentInlayHints=hints||[];inlayLayer.replaceChildren();if(!intelligenceEnabled()||!featureEnabled('forge-inlay-hints'))return;const width=charWidth();for(const hint of currentInlayHints){const node=document.createElement('span'),label=Array.isArray(hint.label)?hint.label.map(part=>part.value).join(''):hint.label||'';if(!label)continue;node.className='inlay-hint';node.textContent=label;node.style.left=`${8+(hint.position?.character||0)*width-editor.scrollLeft}px`;node.style.top=`${14+(hint.position?.line||0)*editorLineHeight()-editor.scrollTop}px`;node.title=hint.tooltip?.value||hint.tooltip||'Language server inlay hint';inlayLayer.append(node)}}
  function drawMinimap(){if(!minimap)return;const enabled=localStorage.getItem('forge-minimap')==='true';minimap.classList.toggle('hidden',!enabled);surface.classList.toggle('has-minimap',enabled);if(!enabled)return;const rect=minimap.getBoundingClientRect(),ratio=devicePixelRatio||1;minimap.width=Math.max(1,rect.width*ratio);minimap.height=Math.max(1,rect.height*ratio);const ctx=minimap.getContext('2d');ctx.scale(ratio,ratio);ctx.clearRect(0,0,rect.width,rect.height);const lines=editor.value.split('\n'),height=rect.height/Math.max(lines.length,1);ctx.fillStyle=getComputedStyle(document.body).getPropertyValue('--muted');lines.forEach((line,index)=>{if(!line.trim())return;ctx.globalAlpha=.28;ctx.fillRect(2+Math.min(15,line.match(/^\s*/)[0].length*1.2),index*height,Math.max(3,Math.min(rect.width-20,line.trim().length*.6)),Math.max(1,height*.42))});ctx.globalAlpha=.7;ctx.fillStyle=getComputedStyle(document.body).getPropertyValue('--accent');const top=editor.scrollTop/Math.max(1,editor.scrollHeight)*rect.height,view=editor.clientHeight/Math.max(1,editor.scrollHeight)*rect.height;ctx.fillRect(0,top,rect.width,Math.max(10,view))}
  function matchBracket(){if(!bracketLayer)return;bracketLayer.replaceChildren();const text=editor.value,caret=editor.selectionStart,language=activeLanguage(),width=charWidth();if(['markup','jsx','tsx'].includes(language)){const before=text.slice(0,caret),open=/<([A-Za-z][\w:.-]*)\b[^>]*>$/.exec(before),close=/<\/([A-Za-z][\w:.-]*)\s*>$/.exec(before);let pair=null;if(open&&!/\/$/.test(open[0])){const at=text.indexOf(`</${open[1]}`,caret);if(at>=0){const end=text.indexOf('>',at);if(end>=0)pair=[caret-open[0].length,at,end+1]}}else if(close){const at=text.lastIndexOf(`<${close[1]}`,caret-close[0].length);if(at>=0)pair=[at,caret-close[0].length,caret]}if(pair)for(const at of [pair[0],pair[1]]){const pos=documentPosition(at),box=document.createElement('span');box.className='bracket-match';box.style.left=`${8+pos.character*width-editor.scrollLeft}px`;box.style.top=`${14+pos.line*editorLineHeight()-editor.scrollTop}px`;bracketLayer.append(box)}return}const choices={')':'(',']':'[','}':'{','(':')','[':']','{':'}'};let index=caret<text.length&&choices[text[caret]]?caret:caret>0&&choices[text[caret-1]]?caret-1:-1;if(index<0)return;const char=text[index],open='([{'.includes(char),pair=open?choices[char]:char,step=open?1:-1;let depth=0,found=-1;for(let i=index;i>=0&&i<text.length;i+=step){if(text[i]===char)depth++;else if(text[i]===pair&&--depth===0){found=i;break}}if(found<0)return;for(const at of [index,found]){const pos=documentPosition(at),box=document.createElement('span');box.className='bracket-match';box.style.left=`${8+pos.character*width-editor.scrollLeft}px`;box.style.top=`${14+pos.line*editorLineHeight()-editor.scrollTop}px`;bracketLayer.append(box)}}
  function scheduleEditorFeatures(){scheduleIntelligence();scheduleDocumentHighlights();scheduleCodeLenses();drawMinimap();matchBracket();renderMultiCarets()}
  let highlightTimer=0,lensTimer=0;
  function scheduleDocumentHighlights(){clearTimeout(highlightTimer);highlightTimer=setTimeout(requestDocumentHighlights,120)}
  async function requestDocumentHighlights(){const sequence=++documentHighlightSequence,file=document.getElementById('fileStatus')?.textContent||'',caret=editor.selectionStart;if(!intelligenceEnabled()||!file||file==='No file selected'){documentHighlights=[];renderSymbolHighlights();return}const position=documentPosition(caret);try{const response=await fetch('/api/language/request',{method:'POST',headers:{'content-type':'application/json'},body:JSON.stringify({feature:'documentHighlight',file,text:editor.value,line:position.line,character:position.character})});const data=await response.json().catch(()=>({}));if(sequence!==documentHighlightSequence||editor.selectionStart!==caret)return;documentHighlights=data.result||[];renderSymbolHighlights()}catch{documentHighlights=[];renderSymbolHighlights()}}
  function renderSymbolHighlights(){if(!symbolLayer)return;symbolLayer.replaceChildren();if(!intelligenceEnabled())return;const width=charWidth();for(const item of documentHighlights){const range=item.range;if(!range)continue;const node=document.createElement('span');node.className='symbol-highlight';node.style.left=`${8+range.start.character*width-editor.scrollLeft}px`;node.style.top=`${14+range.start.line*editorLineHeight()-editor.scrollTop}px`;node.style.width=`${Math.max(width,(range.end.character-range.start.character)*width)}px`;symbolLayer.append(node)}}
  function scheduleCodeLenses(){clearTimeout(lensTimer);lensTimer=setTimeout(requestCodeLenses,450)}
  async function requestCodeLenses(){const file=document.getElementById('fileStatus')?.textContent||'';if(!intelligenceEnabled()||!file||file==='No file selected'){codeLenses=[];renderCodeLenses();return}const lines=editor.value.split('\n');try{const response=await fetch('/api/language/request',{method:'POST',headers:{'content-type':'application/json'},body:JSON.stringify({feature:'codeLens',file,text:editor.value,range:{start:{line:0,character:0},end:{line:lines.length-1,character:lines.at(-1).length}}})});const data=await response.json().catch(()=>({}));codeLenses=data.result||[];renderCodeLenses()}catch{codeLenses=[];renderCodeLenses()}}
  function renderCodeLenses(){if(!codeLensLayer)return;codeLensLayer.replaceChildren();if(!intelligenceEnabled())return;const width=charWidth();for(const lens of codeLenses){if(!lens.command?.title)continue;const button=document.createElement('button');button.className='code-lens';button.textContent=lens.command.title;button.style.left=`${8+Math.max(0,lens.range?.start?.character||0)*width-editor.scrollLeft}px`;button.style.top=`${Math.max(0,(lens.range?.start?.line||0)*editorLineHeight()+1-editor.scrollTop)}px`;button.onclick=async()=>{const command=lens.command,file=document.getElementById('fileStatus')?.textContent||'',position=documentPosition(editor.selectionStart);try{const response=await fetch('/api/language/request',{method:'POST',headers:{'content-type':'application/json'},body:JSON.stringify({feature:'executeCommand',file,text:editor.value,line:position.line,character:position.character,command:command.command,arguments:command.arguments||[]})});if(!response.ok)throw Error((await response.json()).error||'Code lens command failed')}catch(error){window.toast?.(error.message)}};codeLensLayer.append(button)}}
  function renderMultiCarets(){if(!multiCursorLayer)return;multiCursorLayer.replaceChildren();const width=charWidth();for(const offset of multiCarets){const position=documentPosition(offset),caret=document.createElement('span');caret.className='multi-caret';caret.style.left=`${8+position.character*width-editor.scrollLeft}px`;caret.style.top=`${14+position.line*editorLineHeight()-editor.scrollTop}px`;multiCursorLayer.append(caret)}}
  function addCaretsForSelectedLines(){const selection=editor.value.slice(editor.selectionStart,editor.selectionEnd);if(!selection.includes('\n'))return;const first=documentPosition(editor.selectionStart),last=documentPosition(editor.selectionEnd),rows=editor.value.split('\n'),column=first.character,offsets=[];for(let row=first.line;row<=last.line;row++)offsets.push(rows.slice(0,row).reduce((sum,line)=>sum+line.length+1,0)+Math.min(column,rows[row].length));editor.setSelectionRange(offsets[0],offsets[0]);multiCarets=offsets.slice(1);renderMultiCarets();window.toast?.(`${multiCarets.length+1} line carets active · Escape to exit`)}
  function applyMultiKey(event){if(!multiCarets.length)return false;if(event.key==='Escape'){multiCarets=[];renderMultiCarets();return false}if(event.key==='ArrowLeft'||event.key==='ArrowRight'){const delta=event.key==='ArrowLeft'?-1:1;event.preventDefault();const primary=Math.max(0,editor.selectionStart+delta);editor.setSelectionRange(primary,primary);multiCarets=multiCarets.map(value=>Math.max(0,value+delta));renderMultiCarets();return true}const key=event.key;if(key.length!==1&&key!=='Backspace'&&key!=='Delete'&&key!=='Enter')return false;event.preventDefault();const primary=editor.selectionStart,entries=[...multiCarets.map(pos=>({pos,primary:false})),{pos:primary,primary:true}].sort((a,b)=>b.pos-a.pos),pairs=new Map([['(',')'],['[',']'],['{','}'],['\"','\"'],[String.fromCharCode(39),String.fromCharCode(39)],['`','`']]);let updated=editor.value,positions=[];for(const entry of entries){let from=entry.pos,to=entry.pos,insert=key;if(key==='Backspace'){from=Math.max(0,entry.pos-1);insert=''}else if(key==='Delete'){to=Math.min(updated.length,entry.pos+1);insert=''}else if(key==='Enter')insert='\n';else if(pairs.has(key))insert=key+pairs.get(key);updated=updated.slice(0,from)+insert+updated.slice(to);positions.push({position:from+insert.length-(insert.length>1?1:0),primary:entry.primary})}editor.value=updated;const nextPrimary=positions.find(value=>value.primary)?.position??primary;multiCarets=positions.filter(value=>!value.primary).map(value=>value.position).sort((a,b)=>a-b);editor.setSelectionRange(nextPrimary,nextPrimary);editor.dispatchEvent(new Event('input',{bubbles:true}));renderMultiCarets();return true}
  function currentCodeRange(){const text=editor.value,start=editor.selectionStart,end=editor.selectionEnd;if(start!==end)return {start:documentPosition(start),end:documentPosition(end)};const before=text.slice(0,start),after=text.slice(start),left=/[\w$]+$/.exec(before),right=/^[\w$]+/.exec(after),from=start-(left?.[0].length||0),to=start+(right?.[0].length||0);return {start:documentPosition(from),end:documentPosition(to)}}
  async function openCodeActions(range=currentCodeRange(),diagnostic=null,only=[]){if(!intelligenceEnabled())return;const file=document.getElementById('fileStatus')?.textContent||'';if(!file||file==='No file selected')return;const seq=++completionSequence,caret=editor.selectionStart,position=documentPosition(caret);menuMode='actions';selected=0;menu.innerHTML='<div class="completion-details">Loading language server actions…</div>';menu.style.left='12px';menu.style.top='40px';menu.classList.remove('hidden');try{const response=await fetch('/api/language/request',{method:'POST',headers:{'content-type':'application/json'},body:JSON.stringify({feature:'codeAction',file,text:editor.value,line:position.line,character:position.character,range,diagnostics:diagnostic?[diagnostic]:inlineDiagnostics,only})});const data=await response.json().catch(()=>({}));if(seq!==completionSequence||editor.selectionStart!==caret)return;codeActionItems=Array.isArray(data.result)?data.result:[];if(!codeActionItems.length){hideCompletions();window.toast?.(data.error||'No code actions are available for this selection.');return}menu.innerHTML=codeActionItems.map((action,index)=>`<button type="button" class="completion-item code-action-item" data-action="${index}"><span class="completion-kind">✦</span><span class="completion-label">${escapeHtml(action.title||'Code action')}</span><small class="completion-type">${escapeHtml(action.kind||'Action')}</small></button>`).join('');const line=position.line,column=position.character;menu.style.left=`${Math.max(4,Math.min(surface.clientWidth-380,8+column*charWidth()-editor.scrollLeft))}px`;menu.style.top=`${Math.max(4,Math.min(surface.clientHeight-220,14+line*editorLineHeight()-editor.scrollTop+22))}px`;menu.querySelectorAll('[data-action]').forEach(button=>button.addEventListener('mousedown',event=>{event.preventDefault();applyCodeAction(codeActionItems[Number(button.dataset.action)])}))}catch(error){hideCompletions();window.toast?.(error.message)}}
  async function applyCodeAction(action){if(!action)return;hideCompletions();try{if(action.edit){if(!window.applyLanguageWorkspaceEdit)throw Error('Editor cannot apply this language server edit');await window.applyLanguageWorkspaceEdit(action.edit)}const command=action.command;if(command){const file=document.getElementById('fileStatus')?.textContent||'';await fetch('/api/language/request',{method:'POST',headers:{'content-type':'application/json'},body:JSON.stringify({feature:'executeCommand',file,text:editor.value,line:documentPosition(editor.selectionStart).line,character:documentPosition(editor.selectionStart).character,command:typeof command==='string'?command:command.command,arguments:typeof command==='object'?command.arguments:[]})}).then(async response=>{const value=await response.json().catch(()=>({}));if(!response.ok)throw Error(value.error||'Language server command failed')})}editor.dispatchEvent(new Event('input',{bubbles:true}));window.toast?.(action.title||'Code action applied')}catch(error){window.toast?.(error.message)}}
  function toggleComment(){const language=activeLanguage(),prefix=({python:'#',bash:'#',yaml:'#',ruby:'#',shell:'#',powershell:'#',javascript:'//',typescript:'//',jsx:'//',tsx:'//',csharp:'//',java:'//',kotlin:'//',swift:'//',c:'//',cpp:'//',rust:'//',go:'//',php:'//',css:'/*',scss:'/*',less:'/*',sql:'--'})[language];const start=editor.selectionStart,end=editor.selectionEnd;if(language==='markup'){const from=start===end?editor.value.lastIndexOf('\n',start-1)+1:start,to=start===end?(editor.value.indexOf('\n',start)<0?editor.value.length:editor.value.indexOf('\n',start)):end,value=editor.value.slice(from,to),wrapped=value.trimStart().startsWith('<!--')&&value.trimEnd().endsWith('-->')?value.replace(/^([\s]*)<!--[\s]?/,'$1').replace(/[\s]?-->$/,''):'<!-- '+value+' -->';editor.setRangeText(wrapped,from,to,'select');editor.dispatchEvent(new Event('input',{bubbles:true}));return}if(prefix==='/*'){const from=start===end?editor.value.lastIndexOf('\n',start-1)+1:start,to=start===end?(editor.value.indexOf('\n',start)<0?editor.value.length:editor.value.indexOf('\n',start)):end,value=editor.value.slice(from,to),trimmed=value.trim();const wrapped=trimmed.startsWith('/*')&&trimmed.endsWith('*/')?value.replace(/^([\s]*)\/\*[\s]?/,'$1').replace(/[\s]?\*\/$/,''):'/* '+value+' */';editor.setRangeText(wrapped,from,to,'select');editor.dispatchEvent(new Event('input',{bubbles:true}));return}if(!prefix)return;const lines=editor.value.split('\n'),first=editor.value.slice(0,start).split('\n').length-1,last=editor.value.slice(0,end).split('\n').length-1,selected=lines.slice(first,last+1);const trimmed=selected.map(line=>line.trimStart()),all=trimmed.every(line=>line.startsWith(prefix));for(let row=last;row>=first;row--){if(prefix==='/*'){if(all){const at=lines[row].indexOf('/*');if(at>=0)lines[row]=lines[row].slice(0,at)+lines[row].slice(at+2).replace(/\s*\*\/$/,'')}else lines[row]=`${lines[row]}*/`}else if(all)lines[row]=lines[row].replace(prefix,'').replace(/^\s?/, '');else{const indent=/^\s*/.exec(lines[row])[0];lines[row]=indent+prefix+' '+lines[row].slice(indent.length)}}const updated=lines.join('\n');editor.value=updated;editor.setSelectionRange(Math.max(0,start+(all?-prefix.length:prefix.length+1)),Math.max(0,end+(all?-prefix.length:prefix.length+1)*(last-first+1)));editor.dispatchEvent(new Event('input',{bubbles:true}))}
  function moveLine(direction){const start=editor.selectionStart,end=editor.selectionEnd,text=editor.value,lines=text.split('\n'),first=text.slice(0,start).split('\n').length-1,last=text.slice(0,end).split('\n').length-1,target=direction<0?first-1:last+1;if(target<0||target>=lines.length)return;const block=lines.splice(first,last-first+1);if(direction<0){const neighbor=lines.splice(first-1,1);lines.splice(first-1,0,...block,...neighbor)}else{const neighbor=lines.splice(first,1);lines.splice(first,0,...neighbor,...block)}const updated=lines.join('\n'),lineStart=text.split('\n').slice(0,first).join('\n').length+(first?1:0),lineEnd=text.split('\n').slice(0,last+1).join('\n').length+(last+1<text.split('\n').length?1:0),newStart=Math.max(0,lineStart+(direction<0?-1:1)),newEnd=Math.min(updated.length,lineEnd+(direction<0?-1:1));editor.value=updated;editor.setSelectionRange(newStart,newEnd);editor.dispatchEvent(new Event('input',{bubbles:true}))}
  function expandSelection(){const start=editor.selectionStart,end=editor.selectionEnd,text=editor.value;if(start!==end){const pairs=[['(',')'],['[',']'],['{','}'],['"','"'],["'","'"]];for(const [open,close] of pairs)if(text[start-1]===open&&text[end]===close){editor.setSelectionRange(start-1,end+1);return}return}let left=start,right=start;while(left>0&&/[\w$]/.test(text[left-1]))left--;while(right<text.length&&/[\w$]/.test(text[right]))right++;if(left===right){const before=text.lastIndexOf('\n',start-1)+1,after=text.indexOf('\n',start);left=before;right=after<0?text.length:after}editor.setSelectionRange(left,right)}
  function insertSnippet(snippet,start,end){let cursor=-1,selection=null,index=0;const rendered=String(snippet).replace(/\$\{(\d+):([^}]*)\}|\$\{(\d+)\|([^}]*)\|\}|\$(\d+)/g,(_match,a,defaultValue,b,choices,c)=>{const stop=Number(a||b||c),value=defaultValue||choices?.split(',')[0]||'';if(stop===0&&cursor<0)cursor=index;if(stop===1&&!selection)selection={start:index,end:index+value.length};index+=value.length;return value});if(cursor<0)cursor=rendered.length;editor.setRangeText(rendered,start,end,'end');if(selection)editor.setSelectionRange(start+selection.start,start+selection.end);else editor.setSelectionRange(start+cursor,start+cursor);editor.dispatchEvent(new Event('input',{bubbles:true}))}
  function expandSnippetAtCaret(){const before=editor.value.slice(0,editor.selectionStart),match=/[A-Za-z_$][\w$]*$/.exec(before);if(!match)return false;const language=activeLanguage();const defaults={javascript:{clg:'console.log($0);',fn:'function ${1:name}(${2:args}) {\n  $0\n}'},typescript:{clg:'console.log($0);',fn:'function ${1:name}(${2:args}): ${3:void} {\n  $0\n}'},python:{pr:'print($0)',def:'def ${1:name}(${2:args}):\n    $0'},html:{div:'<div>$0</div>',a:'<a href="${1:#}">$0</a>'},markup:{div:'<div>$0</div>',a:'<a href="${1:#}">$0</a>'},bash:{if:'if ${1:condition}; then\n  $0\nfi'},rust:{fn:'fn ${1:name}(${2:args}) {\n    $0\n}'}};let user={};try{user=JSON.parse(localStorage.getItem('forge-user-snippets')||'{}')}catch{}const snippet=(user[language]||{})[match[0]]||(user[match[0]])||(defaults[language]||{})[match[0]];if(!snippet)return false;insertSnippet(snippet,editor.selectionStart-match[0].length,editor.selectionStart);return true}

  function completionEnabled() { return localStorage.getItem('forge-completion-enabled') !== 'false'; }
  function hideCompletions() { menu.classList.add('hidden'); suggestions = []; token = null; menuMode='completion';codeActionItems=[]; }
  function hideSignatureHint() { signatureHint.classList.add('hidden'); }
  function completionKind(kind) { return ({1:'text',2:'method',3:'function',4:'constructor',5:'field',6:'variable',7:'class',8:'interface',9:'module',10:'property',11:'unit',12:'value',13:'enum',14:'keyword',15:'snippet',16:'color',17:'file',18:'reference',19:'folder',20:'enum member',21:'constant',22:'struct',23:'event',24:'operator',25:'type parameter'})[kind] || (typeof kind === 'string' ? kind : 'symbol'); }
  function documentationText(value) { if(typeof value==='string')return value;if(value&&typeof value==='object')return value.value||value.label||'';return ''; }
  function updateCompletionDetails() { const details=menu.querySelector('.completion-details');if(!details)return;const item=suggestions[selected];details.innerHTML=`<b>${escapeHtml(item?.detail||item?.kind||'')}</b><div>${escapeHtml(documentationText(item?.documentation)||(item?.raw?'Loading completion documentation…':'No documentation provided by this language provider.'))}</div>`;if(item?.raw&&!item.resolved&&!item.resolving){item.resolving=true;const before=editor.value.slice(0,editor.selectionStart),lines=before.split('\n'),file=document.getElementById('fileStatus')?.textContent||'';fetch('/api/language/request',{method:'POST',headers:{'content-type':'application/json'},body:JSON.stringify({feature:'completionResolve',file,text:editor.value,line:lines.length-1,character:lines.at(-1).length,item:item.raw})}).then(response=>response.ok?response.json():null).then(payload=>{item.resolving=false;item.resolved=true;if(!payload?.result)return;const resolved=payload.result;item.raw=resolved;item.detail=resolved.detail||resolved.labelDetails?.detail||item.detail;item.documentation=documentationText(resolved.documentation)||item.documentation;item.textEdit=resolved.textEdit||item.textEdit;item.additionalTextEdits=resolved.additionalTextEdits||item.additionalTextEdits;item.insert=resolved.textEdit?.newText||resolved.insertText||item.insert;if(suggestions[selected]===item)updateCompletionDetails()}).catch(()=>{item.resolving=false;item.resolved=true})} }

  function renderSuggestions(items, before) {
    menuMode='completion';if (!token) return;
    let recent={};try{recent=JSON.parse(localStorage.getItem(`forge-completion-recent:${activeLanguage()}`)||'{}')}catch{}
    suggestions=items.filter(item=>!token.prefix||item.name.toLowerCase().startsWith(token.prefix)).sort((a,b)=>(recent[b.name]||0)-(recent[a.name]||0)||String(a.sortText||a.name).localeCompare(String(b.sortText||b.name))).filter((item,index,list)=>list.findIndex(other=>other.name===item.name)===index).slice(0,40);
    selected=Math.max(0,suggestions.findIndex(item=>item.preselect));if(!suggestions.length){menu.classList.add('hidden');return}
    menu.innerHTML=`<div class="completion-list">${suggestions.map((item,index)=>`<button type="button" role="option" aria-selected="${index===selected}" class="completion-item ${index===selected?'selected':''}" data-index="${index}"><span class="completion-kind">${escapeHtml(completionKind(item.kind).slice(0,1).toUpperCase())}</span><span class="completion-label">${escapeHtml(item.name)}${item.labelDetails?.detail?` <small>${escapeHtml(item.labelDetails.detail)}</small>`:''}</span><small class="completion-type">${escapeHtml(item.detail||completionKind(item.kind))}</small></button>`).join('')}</div><div class="completion-details"></div>`;
    const line=before.split('\n').length-1,column=before.length-before.lastIndexOf('\n')-1;menu.style.left=`${Math.max(4,Math.min(surface.clientWidth-340,8+column*charWidth()-editor.scrollLeft))}px`;menu.style.top=`${Math.max(4,Math.min(surface.clientHeight-260,14+line*editorLineHeight()-editor.scrollTop+22))}px`;menu.classList.remove('hidden');updateCompletionDetails();
    menu.querySelectorAll('.completion-item').forEach(button=>{button.addEventListener('mouseenter',()=>{selected=Number(button.dataset.index);menu.querySelectorAll('.completion-item').forEach((node,index)=>{node.classList.toggle('selected',index===selected);node.setAttribute('aria-selected',String(index===selected))});updateCompletionDetails()});button.addEventListener('mousedown',event=>{event.preventDefault();acceptCompletion(Number(button.dataset.index))})});
  }

  function updateCompletion(force=false) {
    const seq=++completionSequence,language=activeLanguage(),file=document.getElementById('fileStatus')?.textContent||'';updateSignatureHelp();
    if(!completionEnabled()){hideCompletions();hideSignatureHint();return}if(!language||file==='No file selected'){hideCompletions();return}
    const caret=editor.selectionStart,before=editor.value.slice(0,caret),match=/[A-Za-z_$][\w$]*$/.exec(before),importContext=/\b(?:from\s+[\w.]+\s+import|import)\s+[\w.]*$/.test(before),memberContext=/\.\s*[\w$]*$/.test(before);
    if(!match&&!importContext&&!memberContext&&!force){hideCompletions();return}const typedPrefix=match?.[0]||'';if(!force&&!importContext&&!memberContext&&!typedPrefix){hideCompletions();return}
    token={start:caret-typedPrefix.length,end:caret,prefix:typedPrefix.toLowerCase()};const cacheKey=`${file}:${language}`,cached=completionCache.get(cacheKey);if(cached?.length)renderSuggestions(cached,before);clearTimeout(completionTimer);
    const triggerCharacter=before.slice(-1),triggerKind=!force&&triggerCharacter==='.'?2:1;
    completionTimer=setTimeout(async()=>{try{
      const row=before.split('\n').length-1,character=before.length-before.lastIndexOf('\n')-1;
      const response=await fetch('/api/language/request',{method:'POST',headers:{'content-type':'application/json'},body:JSON.stringify({feature:'completion',file,text:editor.value,line:row,character,triggerKind,triggerCharacter})});
      const payload=await response.json().catch(()=>({})),data=response.ok?payload:{result:null,error:payload.error};if(seq!==completionSequence||editor.selectionStart!==caret||activeLanguage()!==language)return;
      const list=Array.isArray(data.result)?data.result:data.result?.items||[];
      const items=list.map(item=>{const label=typeof item.label==='string'?item.label:item.label?.label||'';return{name:item.filterText||label.trim(),insert:item.textEdit?.newText||item.insertText||label.trim(),kind:completionKind(item.kind),detail:item.detail||item.labelDetails?.detail||'',documentation:documentationText(item.documentation),labelDetails:item.labelDetails,sortText:item.sortText,preselect:item.preselect===true,insertTextFormat:item.insertTextFormat||1,textEdit:item.textEdit,additionalTextEdits:item.additionalTextEdits||[],raw:item}}).filter(item=>item.name&&item.insert);
      if(items.length)completionCache.set(cacheKey,items);if(!response.ok&&!items.length)reportLanguageIssue(language,data.error||`${language} language support is unavailable. Check Settings → Toolchains.`);if(!token)return;renderSuggestions(items,before);
      fetch('/api/extensions/completions',{method:'POST',headers:{'content-type':'application/json'},body:JSON.stringify({language:grammarByLanguage[language]||language,prefix:typedPrefix,text:editor.value,file,position:caret,includeText:true})}).then(r=>r.ok?r.json():null).then(ext=>{if(!ext||seq!==completionSequence||editor.selectionStart!==caret||!token)return;for(const item of ext.items||[])items.push({name:item.label,insert:item.insertText||item.label,kind:'extension',detail:item.detail||'Forge extension',documentation:item.documentation||''});renderSuggestions(items,before)}).catch(()=>{});
    }catch{if(seq===completionSequence)hideCompletions()}},15);
  }

  function updateSignatureHelp(){clearTimeout(signatureTimer);signatureTimer=setTimeout(requestSignatureHelp,45)}
  async function requestSignatureHelp(){
    const sequence=++signatureSequence,language=activeLanguage(),file=document.getElementById('fileStatus')?.textContent||'',caret=editor.selectionStart,before=editor.value.slice(0,caret),match=/([A-Za-z_$][\w$]*(?:\.[A-Za-z_$][\w$]*)*)\s*\(([^()]*)$/.exec(before);
    if(!completionEnabled()||!language||file==='No file selected'||!match){hideSignatureHint();return}
    const lines=before.split('\n'),line=lines.length-1,character=lines.at(-1).length;
    try{const response=await fetch('/api/language/request',{method:'POST',headers:{'content-type':'application/json'},body:JSON.stringify({feature:'signatureHelp',file,text:editor.value,line,character})});const payload=await response.json().catch(()=>({}));if(!response.ok||sequence!==signatureSequence||editor.selectionStart!==caret)return;const result=payload.result,signature=result?.signatures?.[result.activeSignature||0];if(!signature){hideSignatureHint();return}const parameter=signature.parameters?.[result.activeParameter??0],label=typeof parameter?.label==='string'?parameter.label:parameter?.label?signature.label.slice(parameter.label[0],parameter.label[1]):'',docs=documentationText(parameter?.documentation||signature.documentation);signatureHint.textContent=`${signature.label}${label?`  •  ${label}`:''}${docs?`\n${docs}`:''}`;signatureHint.style.left=`${Math.max(8,Math.min(surface.clientWidth-360,8+character*charWidth()-editor.scrollLeft))}px`;signatureHint.style.top=`${Math.max(4,Math.min(surface.clientHeight-110,14+line*editorLineHeight()-editor.scrollTop-70))}px`;signatureHint.classList.remove('hidden')}catch{if(sequence===signatureSequence)hideSignatureHint()}
  }

  function offsetAt(text,position){return text.split('\n').slice(0,position.line).reduce((n,row)=>n+row.length+1,0)+position.character}
  function acceptCompletion(index=selected){
    const item=suggestions[index];if(!item||!token)return;const original=editor.value;
    const fallbackStart=token.start,fallbackEnd=token.end;
    const pointAt=offset=>{const lines=original.slice(0,offset).split('\n');return {line:lines.length-1,character:lines.at(-1).length}};
    const range=item.textEdit?.replace||item.textEdit?.range||{start:pointAt(fallbackStart),end:pointAt(fallbackEnd)};
    let insertion=item.insert.replace(/\$\{\d+:([^}]*)\}|\$\{\d+\|([^}]*)\|\}|\$\d+/g,(_m,a,b)=>a||b?.split(',')[0]||'');
    const primaryStart=offsetAt(original,range.start),primaryEnd=offsetAt(original,range.end),edits=[{start:primaryStart,end:primaryEnd,text:insertion,primary:true},...(item.additionalTextEdits||[]).map(edit=>({start:offsetAt(original,edit.range.start),end:offsetAt(original,edit.range.end),text:edit.newText||''}))].sort((a,b)=>b.start-a.start);
    let caret=primaryStart+insertion.length;for(const edit of edits){editor.setRangeText(edit.text,edit.start,edit.end,'preserve');if(!edit.primary&&edit.start<=primaryStart)caret+=edit.text.length-(edit.end-edit.start)}
    if(item.kind==='function'&&insertion.endsWith('()'))editor.setSelectionRange(Math.max(primaryStart,caret-1),Math.max(primaryStart,caret-1));else editor.setSelectionRange(caret,caret);
    const recentKey=`forge-completion-recent:${activeLanguage()}`;let recent={};try{recent=JSON.parse(localStorage.getItem(recentKey)||'{}')}catch{}recent[item.name]=(recent[item.name]||0)+1;localStorage.setItem(recentKey,JSON.stringify(recent));hideCompletions();editor.dispatchEvent(new Event('input',{bubbles:true}));editor.focus();
  }

  function hideHover() { if (hover) hover.classList.add('hidden'); }
  function showHover(message, x, y) {
    if (!hover || !message) { hideHover(); return; }
    hover.textContent = message;
    hover.classList.remove('hidden');
    const left = Math.max(8, Math.min(surface.clientWidth - hover.offsetWidth - 8, x + 14));
    const top = y + hover.offsetHeight + 16 < surface.clientHeight ? y + 16 : Math.max(4, y - hover.offsetHeight - 8);
    hover.style.left = `${left}px`;
    hover.style.top = `${top}px`;
  }
  function wordAtPointer(event) {
    const rect = editor.getBoundingClientRect();
    const style = getComputedStyle(editor);
    const canvas = wordAtPointer.canvas || (wordAtPointer.canvas = document.createElement('canvas'));
    const ctx = canvas.getContext('2d'); ctx.font = style.font;
    const charWidth = ctx.measureText('M').width || 7.2;
    const lineHeight = parseFloat(style.lineHeight) || 21;
    const row = Math.floor((event.clientY - rect.top - parseFloat(style.paddingTop) + editor.scrollTop) / lineHeight);
    const column = Math.floor((event.clientX - rect.left - parseFloat(style.paddingLeft) + editor.scrollLeft) / charWidth);
    const lines = editor.value.split('\n');
    if (row < 0 || row >= lines.length || column < 0) return null;
    const line = lines[row];
    const index = Math.min(column, line.length - 1);
    if (index < 0 || !/[\w$]/.test(line[index] || '')) return null;
    let start = index, end = index + 1;
    while (start && /[\w$]/.test(line[start - 1])) start--;
    while (end < line.length && /[\w$]/.test(line[end])) end++;
    return { word: line.slice(start, end), position: lines.slice(0, row).reduce((n, item) => n + item.length + 1, 0) + start, row, column: start, x: event.clientX - surface.getBoundingClientRect().left, y: event.clientY - surface.getBoundingClientRect().top };
  }
  async function requestHover(info, language, seq) {
    if(!intelligenceEnabled()){hideHover();return}
    try {
      const file = document.getElementById('fileStatus')?.textContent || '';
      const response = await fetch('/api/language/request', { method: 'POST', headers: { 'content-type': 'application/json' }, body: JSON.stringify({ feature: 'hover', file, text: editor.value, line: info.row, character: info.column }) });
      const payload=await response.json().catch(()=>({}));
      const result = response.ok?payload.result:null;
      let message = result?.contents;
      if (Array.isArray(message)) message = message.map(item => typeof item === 'string' ? item : item?.value || '').join('\n');
      else if (message && typeof message === 'object') message = message.value || '';
      const extensionResponse=await fetch('/api/extensions/hover',{method:'POST',headers:{'content-type':'application/json'},body:JSON.stringify({language:grammarByLanguage[language]||language,word:info.word,prefix:info.word,text:editor.value,file,position:info.position,includeText:true})});
      if(extensionResponse.ok){const ext=await extensionResponse.json();const extra=(ext.items||[]).map(item=>typeof item==='string'?item:item.text|| (Array.isArray(item.contents)?item.contents.join('\n'):item.contents)||'').filter(Boolean).join('\n\n');if(extra)message=[message,extra].filter(Boolean).join('\n\n')}
      if(!response.ok&&!message)reportLanguageIssue(language,payload.error||`${language} language support is unavailable. Check Settings → Toolchains.`);
      if (intelligenceEnabled() && seq === hoverSequence && editor.matches(':hover')) showHover(String(message || ''), info.x, info.y);
    } catch { if (seq === hoverSequence) hideHover(); }
  }
  if (hover) editor.addEventListener('mousemove', event => {
    clearTimeout(hoverTimer);
      if(!intelligenceEnabled()){hideHover();return}
    const info = wordAtPointer(event), language = activeLanguage();
    const seq = ++hoverSequence;
    if (!info || !language) { hideHover(); return; }
    hoverTimer = setTimeout(() => requestHover(info, language, seq), 400);
  });
  if (hover) editor.addEventListener('mouseleave', () => { ++hoverSequence; clearTimeout(hoverTimer); hideHover(); });
  if (hover) editor.addEventListener('scroll', hideHover);

  function insertIndentedLine(){const start=editor.selectionStart,end=editor.selectionEnd,text=editor.value,before=text.slice(0,start),after=text.slice(end),row=before.split('\n').at(-1),indent=/^\s*/.exec(row)[0],width=Math.max(1,Math.min(8,Number(localStorage.getItem('forge-tab-width'))||4)),unit=' '.repeat(width),trimmed=row.trimEnd(),language=activeLanguage(),increase=/[({\[]$/.test(trimmed)||((language==='python'||language==='yaml')&&/:$/.test(trimmed));if(increase&&/^\s*[)\]}]/.test(after)){const value='\n'+indent+unit+'\n'+indent;editor.setRangeText(value,start,end,'end');editor.setSelectionRange(start+1+indent.length+unit.length,start+1+indent.length+unit.length)}else{const value='\n'+indent+(increase?unit:'');editor.setRangeText(value,start,end,'end')}editor.dispatchEvent(new Event('input',{bubbles:true}))}
  function indentSelection(direction){const start=editor.selectionStart,end=editor.selectionEnd,text=editor.value,first=text.slice(0,start).split('\n').length-1,last=text.slice(0,end).split('\n').length-1,lines=text.split('\n'),unit=' '.repeat(Math.max(1,Math.min(8,Number(localStorage.getItem('forge-tab-width'))||4))),startOffset=lines.slice(0,first).join('\n').length+(first?1:0);for(let row=last;row>=first;row--){if(direction>0)lines[row]=unit+lines[row];else if(lines[row].startsWith('\t'))lines[row]=lines[row].slice(1);else lines[row]=lines[row].replace(new RegExp(`^ {1,${unit.length}}`),'')}const updated=lines.join('\n');editor.value=updated;const delta=direction>0?unit.length:-unit.length;editor.setSelectionRange(Math.max(0,start+(direction>0?unit.length:Math.min(unit.length,text.slice(startOffset).match(/^ */)?.[0].length||0))),Math.max(0,end+delta*(last-first+1)));editor.dispatchEvent(new Event('input',{bubbles:true}))}
  editor.addEventListener('input', () => { renderHighlight(); updateCompletion(); scheduleEditorFeatures(); });
  editor.addEventListener('keyup', event => { if (['ArrowLeft','ArrowRight','Home','End','PageUp','PageDown'].includes(event.key)) updateCompletion();matchBracket();scheduleDocumentHighlights();renderSymbolHighlights();renderMultiCarets(); });
  editor.addEventListener('click', () => { updateCompletion();matchBracket();scheduleDocumentHighlights(); });
  editor.addEventListener('focus', renderHighlight);
  editor.addEventListener('scroll', () => { const pre = document.getElementById('editorHighlight'); pre.scrollTop = editor.scrollTop; pre.scrollLeft = editor.scrollLeft; if (!menu.classList.contains('hidden')) updateCompletion();renderInlineDiagnostics();renderInlayHints(currentInlayHints);renderSymbolHighlights();renderCodeLenses();renderMultiCarets();matchBracket();drawMinimap(); });
  editor.addEventListener('keydown', event => {
    if ((event.ctrlKey || event.metaKey) && event.code === 'Space') { event.preventDefault(); updateCompletion(true); return; }
    if((event.ctrlKey||event.metaKey)&&event.key==='.'&&intelligenceEnabled()){event.preventDefault();openCodeActions();return}
    if((event.ctrlKey||event.metaKey)&&event.key==='/'){event.preventDefault();toggleComment();return}
    if(event.altKey&&event.shiftKey&&event.key.toLowerCase()==='i'){event.preventDefault();addCaretsForSelectedLines();return}
    if(multiCarets.length&&applyMultiKey(event))return;
    const pairs = { '(': ')', '[': ']', '{': '}', '"': '"', "'": "'", '`': '`' };
    const language = activeLanguage();
    if (event.key === '<' && ['markup', 'jsx', 'tsx'].includes(language)) pairs['<'] = '>';
    if (Object.values(pairs).includes(event.key) && editor.value[editor.selectionStart] === event.key && editor.selectionStart === editor.selectionEnd) {
      event.preventDefault(); editor.setSelectionRange(editor.selectionStart + 1, editor.selectionStart + 1); return;
    }
    if (pairs[event.key] && !event.ctrlKey && !event.metaKey && !event.altKey) {
      const start = editor.selectionStart, end = editor.selectionEnd, selectedText = editor.value.slice(start, end);
      if (start !== end) {
        event.preventDefault(); editor.setRangeText(event.key + selectedText + pairs[event.key], start, end, 'select');
        editor.setSelectionRange(start + 1, end + 1); editor.dispatchEvent(new Event('input', { bubbles: true })); return;
      }
      if (event.key.length === 1) {
        event.preventDefault(); editor.setRangeText(event.key + pairs[event.key], start, end, 'end');
        editor.setSelectionRange(start + 1, start + 1); editor.dispatchEvent(new Event('input', { bubbles: true })); return;
      }
    }
    if(event.altKey&&!event.shiftKey&&(event.key==='ArrowUp'||event.key==='ArrowDown')){event.preventDefault();moveLine(event.key==='ArrowUp'?-1:1);return}
    if(event.altKey&&event.shiftKey&&event.key==='ArrowRight'){event.preventDefault();expandSelection();return}
    if(!menu.classList.contains('hidden')){
      if(menuMode==='actions'){
        const buttons=[...menu.querySelectorAll('[data-action]')];
        if(event.key==='ArrowDown'||event.key==='ArrowUp'){event.preventDefault();selected=(selected+(event.key==='ArrowDown'?1:buttons.length-1))%buttons.length;buttons.forEach((button,index)=>button.classList.toggle('selected',index===selected));buttons[selected]?.scrollIntoView({block:'nearest'})}
        else if(event.key==='Enter'||event.key==='Tab'){event.preventDefault();applyCodeAction(codeActionItems[selected])}else if(event.key==='Escape'){event.preventDefault();hideCompletions()}
        return;
      }
      if (event.key === 'ArrowDown' || event.key === 'ArrowUp') { event.preventDefault();selected=(selected+(event.key==='ArrowDown'?1:suggestions.length-1))%suggestions.length;menu.querySelectorAll('.completion-item').forEach((button,index)=>{button.classList.toggle('selected',index===selected);button.setAttribute('aria-selected',String(index===selected))});updateCompletionDetails();return; }
      if(event.key==='Enter'||event.key==='Tab'){event.preventDefault();acceptCompletion();return}if(event.key==='Escape'){hideCompletions();return}
    }
    if(event.key==='Enter'&&!event.ctrlKey&&!event.metaKey){event.preventDefault();insertIndentedLine();return}
    if(event.key==='Tab'&&!event.ctrlKey&&!event.metaKey){event.preventDefault();if(!event.shiftKey&&expandSnippetAtCaret())return;indentSelection(event.shiftKey?-1:1);return}
  });
  editor.addEventListener('click', async () => {
    const caret = editor.selectionStart, lineStart = editor.value.lastIndexOf('\n', caret - 1) + 1;
    const lineEnd = editor.value.indexOf('\n', caret);
    const line = editor.value.slice(lineStart, lineEnd < 0 ? editor.value.length : lineEnd);
    const pathPattern = /(?:\.\.?\/|\/)?[\w@.-]+(?:\/[\w@.-]+)*\.[A-Za-z0-9_-]+/g;
    let match;
    while ((match = pathPattern.exec(line))) {
      const tokenStart = lineStart + match.index, tokenEnd = tokenStart + match[0].length;
      if (caret < tokenStart || caret > tokenEnd) continue;
      const current = document.getElementById('fileStatus')?.textContent;
      if (!current || current === 'No file selected') return;
      try {
        const query = new URLSearchParams({ from: current, path: match[0] });
        const response = await fetch(`/api/file/resolve?${query}`);
        if (!response.ok) return;
        const target = await response.json();
        if (target.path !== current && typeof window.openFile === 'function') await window.openFile(target.path);
      } catch {}
      return;
    }
  });
  document.addEventListener('click', event => { if (!menu.contains(event.target) && event.target !== editor && !event.target.closest?.('.diagnostic-underline')) hideCompletions(); });
  const fileStatus = document.getElementById('fileStatus');
  new MutationObserver(() => { renderHighlight(); hideCompletions(); semanticTokens=[];semanticLegend=null;inlineDiagnostics=[];currentInlayHints=[];scheduleEditorFeatures(); }).observe(fileStatus, { childList: true, characterData: true, subtree: true });
  document.getElementById('tabs')?.addEventListener('click', () => setTimeout(renderHighlight, 0));
  window.updateEditorEnhancements = renderHighlight;
  window.updateCodeCompletionPreference = () => { hideCompletions(); hideSignatureHint(); if(completionEnabled())updateCompletion(); };
  window.updateCodeIntelligencePreference = () => { drawMinimap(); if(!intelligenceEnabled()){hideHover();hideSignatureHint();semanticTokens=[];semanticLegend=null;inlineDiagnostics=[];currentInlayHints=[];documentHighlights=[];codeLenses=[];diagnosticLayer?.replaceChildren();inlayLayer?.replaceChildren();symbolLayer?.replaceChildren();codeLensLayer?.replaceChildren();renderHighlight();}else scheduleEditorFeatures(); };
  window.requestCodeCompletion = () => updateCompletion(true);
  renderHighlight();scheduleEditorFeatures();minimap?.addEventListener('click',event=>{const rect=minimap.getBoundingClientRect();editor.scrollTop=Math.max(0,(event.clientY-rect.top)/rect.height*editor.scrollHeight-editor.clientHeight/2)});
})();
