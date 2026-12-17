const MARKDOWN_EXTENSIONS = new Set(['md', 'markdown']);
const markdownSlugCounts = new Map();
function isMarkdownFile(tab = activeTab()) {
  return !!tab && MARKDOWN_EXTENSIONS.has(String(tab.path.split('.').pop()).toLowerCase());
}
function markdownModeStorageKey(tab) {
  return `forge-markdown-mode:v1:${encodeURIComponent(state.workspace || 'default')}:${encodeURIComponent(tab.path)}`;
}
function markdownModeFor(tab) {
  if (!tab) return 'edit';
  if (!tab.markdownMode) tab.markdownMode = (window.forgeMarkdownModes?.[tab.path] || localStorage.getItem(markdownModeStorageKey(tab))) === 'render' ? 'render' : 'edit';
  return tab.markdownMode;
}
function slugMarkdownHeading(text) {
  const base = String(text).normalize('NFKD').toLowerCase().replace(/<[^>]*>/g, '').replace(/[^\p{L}\p{N}\s-]/gu, '').trim().replace(/\s+/g, '-').replace(/-+/g, '-') || 'section';
  const count = markdownSlugCounts.get(base) || 0;
  markdownSlugCounts.set(base, count + 1);
  return count ? `${base}-${count}` : base;
}
function configureMarkdownParser() {
  if (window.__forgeMarkdownParserReady || !window.marked) return;
  window.__forgeMarkdownParserReady = true;
  marked.use({
    gfm: true,
    breaks: true,
    extensions: [
      { name: 'mathBlock', level: 'block', tokenizer(source) { const match = /^\$\$\s*\n([\s\S]+?)\n\$\$(?:\n|$)/.exec(source); return match ? { type: 'mathBlock', raw: match[0], text: match[1] } : undefined; }, renderer(token) { return `<div class="markdown-math" data-display="true">${esc(token.text)}</div>`; } },
      { name: 'mathInline', level: 'inline', start(source) { const index = source.indexOf('$'); return index < 0 ? undefined : index; }, tokenizer(source) { const match = /^\$([^$\n]+?)\$/.exec(source); return match ? { type: 'mathInline', raw: match[0], text: match[1] } : undefined; }, renderer(token) { return `<span class="markdown-math" data-display="false">${esc(token.text)}</span>`; } },
      { name: 'definitionList', level: 'block', tokenizer(source) { const match = /^([^\n]+)\n:\s+([^\n]+)(?:\n|$)/.exec(source); return match ? { type: 'definitionList', raw: match[0], term: match[1], definition: match[2] } : undefined; }, renderer(token) { return `<dl class="markdown-definition-list"><dt>${esc(token.term)}</dt><dd>${esc(token.definition)}</dd></dl>\n`; } },
    ],
  });
}
function markdownRenderSource(tab) {
  markdownSlugCounts.clear();
  configureMarkdownParser();
  const renderer = new marked.Renderer();
  renderer.code = ({ text, lang }) => {
    const info=String(lang||'').trim(),language=(info.match(/^[a-zA-Z0-9_+#.-]+/)||['text'])[0],title=(info.match(/\btitle=(?:"([^"]*)"|'([^']*)'|([^\s]+))/)||[]),lines=/\blinenos\b/.test(info),highlight=(info.match(/\bhl=(?:"([^"]*)"|'([^']*)'|([^\s]+))/)||[]),collapse=/\bcollapse\b/.test(info);
    const attrs=` data-md-language="${esc(language)}"${title[1]||title[2]||title[3]?` data-md-title="${esc((title[1]||title[2]||title[3]).replace(/&quot;/g,'\"'))}"`:''}${lines?' data-md-lines="true"':''}${highlight[1]||highlight[2]||highlight[3]?` data-md-highlight="${esc(highlight[1]||highlight[2]||highlight[3])}"`:''}${collapse?' data-md-collapse="true"':''}`;
    return `<pre${attrs}><code class="language-${esc(language)}">${esc(text)}</code></pre>\n`;
  };
  renderer.heading = ({ tokens, depth }) => {
    const html = marked.Parser.parseInline(tokens);
    const label = html.replace(/<[^>]*>/g, '').replace(/&amp;/g, '&').replace(/&lt;/g, '<').replace(/&gt;/g, '>').replace(/&quot;/g, '"').replace(/&#39;/g, "'");
    return `<h${depth} id="${esc(slugMarkdownHeading(label))}">${html}</h${depth}>`;
  };
  const source = tab.content.replace(/\[\[([^\]|#]+)(?:#[^\]|]+)?(?:\|([^\]]+))?\]\]/g, (_, target, label) => `[${label || target.trim()}](#note-link-${encodeURIComponent(target.trim())})`);
  const html = marked.parse(source, { renderer, gfm: true, breaks: true, headerIds: false });
  return DOMPurify.sanitize(html, { USE_PROFILES: { html: true }, FORBID_TAGS: ['style', 'script', 'iframe', 'object', 'embed', 'form'], FORBID_ATTR: ['style', 'srcset'] });
}
function markdownRenderTab(tab) {
  const root = $('#markdownPreview');
  const safeHtml = markdownRenderSource(tab);
  root.innerHTML = `<div class="markdown-content-grid"><article class="markdown-article">${safeHtml}</article><nav class="markdown-toc hidden" aria-label="Table of contents"><b>ON THIS PAGE</b><div class="markdown-toc-links"></div></nav></div>`;
  const article = root.querySelector('.markdown-article');
  article.addEventListener('click', async event => { const link=event.target.closest('a[href^="#note-link-"]'); if(!link)return; event.preventDefault(); const target=decodeURIComponent(link.getAttribute('href').slice('#note-link-'.length)).toLowerCase(),normalize=value=>value.replace(/\.(?:md|markdown|txt)$/i,'').toLowerCase();let notes=state.noteGraph||[];if(!notes.some(item=>normalize(item.path.split('/').pop())===normalize(target.split('/').pop()))){try{if(!state.tree.length)state.tree=(await api('/api/tree')).tree||[];state.noteGraph=await collectMarkdownNotes();notes=state.noteGraph}catch{}}const note=notes.find(item=>normalize(item.path.split('/').pop())===normalize(target.split('/').pop()));if(note)openFile(note.path);else toast(`Note not found: ${target}`); });
  for (const span of article.querySelectorAll('[data-md-color]')) { const color=span.getAttribute('data-md-color')||''; if(/^#[0-9a-f]{6}$/i.test(color))span.style.color=color; span.removeAttribute('data-md-color'); }
  for (const span of article.querySelectorAll('[data-md-bg-color]')) { const color=span.getAttribute('data-md-bg-color')||''; if(/^#[0-9a-f]{6}$/i.test(color))span.style.backgroundColor=color; span.removeAttribute('data-md-bg-color'); }
  for (const block of article.querySelectorAll('[data-md-align]')) { const alignment=block.getAttribute('data-md-align'); if(['left','center','right'].includes(alignment))block.style.textAlign=alignment; block.removeAttribute('data-md-align'); }
  for(const media of article.querySelectorAll('audio[src],video[src]')){const src=(media.getAttribute('src')||'').trim();if(/^(https?:)?\/\//i.test(src))continue;if(/^(?:data|file|javascript|blob):/i.test(src)){media.removeAttribute('src');continue}const path=src.replace(/^\.\//,'').split(/[?#]/,1)[0].replace(/^\//,'');if(path)media.src=`/api/workspace-asset?from=${encodeURIComponent(tab.path)}&path=${encodeURIComponent(path)}`;else media.removeAttribute('src')}
  for (const image of article.querySelectorAll('img')) {
    const src = (image.getAttribute('src') || '').trim();
    image.loading = 'lazy';
    image.referrerPolicy = 'no-referrer';
    if (/^(https?:)?\/\//i.test(src)) continue;
    if (/^(?:data|file|javascript|blob):/i.test(src)) { image.removeAttribute('src'); image.alt = image.alt || 'Blocked image source'; continue; }
    const path = src.replace(/^\.\//, '').split(/[?#]/, 1)[0].replace(/^\//, '');
    if (!path) { image.removeAttribute('src'); continue; }
    image.src = `/api/workspace-asset?from=${encodeURIComponent(tab.path)}&path=${encodeURIComponent(path)}`;
  }
  for (const link of article.querySelectorAll('a[href]')) {
    const href = link.getAttribute('href') || '';
    if (/^https?:\/\//i.test(href)) { link.target = '_blank'; link.rel = 'noopener noreferrer'; }
  }
  for (const list of article.querySelectorAll('ul')) if (list.querySelector('input[type=checkbox]')) list.classList.add('markdown-task-list');
  for(const quote of article.querySelectorAll('blockquote')){const paragraph=quote.querySelector(':scope > p'),match=paragraph?.textContent.match(/^\[!(NOTE|TIP|IMPORTANT|WARNING|CAUTION)\]\s*/i);if(match){const kind=match[1].toLowerCase();quote.classList.add('markdown-callout',`markdown-callout-${kind}`);paragraph.textContent=paragraph.textContent.replace(/^\[![^\]]+\]\s*/,'');const label=document.createElement('span');label.className='markdown-callout-label';label.textContent=match[1];paragraph.prepend(label)}}
  for (const checkbox of article.querySelectorAll('input[type=checkbox]')) { checkbox.disabled = false; checkbox.addEventListener('change', () => { const item=checkbox.closest('li'),label=(item?.textContent||'').replace(/\s+/g,' ').trim(),lines=tab.content.split('\n');let changed=false;for(let index=0;index<lines.length;index++){const match=/^(\s*(?:[-*+]|\d+\.)\s+\[)( |x|X)(\]\s+.*)$/.exec(lines[index]);if(match&&match[3].slice(2).replace(/\s+/g,' ').trim()===label){lines[index]=`${match[1]}${checkbox.checked?'x':' '}${match[3]}`;changed=true;break}}if(changed){tab.content=lines.join('\n');state.dirty.add(tab.path);renderTabs();renderInspector();$('#statusText').textContent='Modified';scheduleAutosave()} }); }
  for (const pre of [...article.querySelectorAll('pre')]) {
    const code = pre.querySelector('code');
    if (!code) continue;
    const wrapper = document.createElement('div');
    wrapper.className = 'markdown-code-wrap';
    pre.before(wrapper);
    const copy = document.createElement('button');
    copy.className = 'markdown-code-copy'; copy.type = 'button'; copy.textContent = 'Copy'; copy.title = 'Copy code';
    const title=pre.dataset.mdTitle||'',filename=pre.dataset.mdFilename||'';
    if((title||filename)&&pre.dataset.mdCollapse!=='true'){const label=document.createElement('div');label.className='markdown-code-title';label.textContent=filename||title;wrapper.append(label)}
    if(pre.dataset.mdCollapse==='true'){const details=document.createElement('details');details.className='markdown-code-collapse';const summary=document.createElement('summary');summary.textContent=title||filename||`${pre.dataset.mdLanguage||'Code'} block`;details.append(summary,pre);wrapper.append(copy,details)}else wrapper.append(copy,pre);
    if(pre.dataset.mdLines==='true')pre.dataset.lineNumbers='true';
    if(pre.dataset.mdHighlight)pre.dataset.highlight=pre.dataset.mdHighlight;
    if (code.classList.contains('language-mermaid')) {
      const diagram = document.createElement('div'); diagram.className = 'markdown-mermaid'; diagram.textContent = code.textContent; wrapper.replaceChild(diagram, pre);
    }
  }
  for (const math of article.querySelectorAll('.markdown-math')) {
    try { katex.render(math.textContent, math, { displayMode: math.dataset.display === 'true', throwOnError: false, strict: 'ignore', trust: false, output: 'htmlAndMathml' }); }
    catch { math.classList.add('markdown-math-error'); }
  }
  if (window.Prism) Prism.highlightAllUnder(article);
  for(const pre of article.querySelectorAll('pre[data-line-numbers],pre[data-highlight]')){const code=pre.querySelector('code');if(!code)continue;const language=(pre.dataset.mdLanguage||'text').toLowerCase(),grammar=window.Prism?.languages?.[language],highlighted=new Set();for(const part of (pre.dataset.highlight||'').split(',')){const match=/^(\d+)(?:-(\d+))?$/.exec(part.trim());if(match)for(let n=Number(match[1]);n<=Number(match[2]||match[1]);n++)highlighted.add(n)}const rows=code.textContent.replace(/\n$/,'').split('\n');code.innerHTML=rows.map((line,index)=>`<span class="markdown-code-line${highlighted.has(index+1)?' is-highlighted':''}" data-line="${index+1}">${window.Prism&&grammar?window.Prism.highlight(line,grammar,language):esc(line)||' '}</span>`).join('\n');}

  const headings = [...article.querySelectorAll('h1,h2,h3,h4,h5,h6')];
  const toc = root.querySelector('.markdown-toc');
  if (headings.length >= 3) {
    toc.classList.remove('hidden');
    root.querySelector('.markdown-toc-links').innerHTML = headings.map(heading => `<a href="#${encodeURIComponent(heading.id)}" data-depth="${heading.tagName.slice(1)}">${esc(heading.textContent)}</a>`).join('');
  }
  if (window.mermaid) {
    mermaid.initialize({ startOnLoad: false, securityLevel: 'strict', theme: document.body.classList.contains('light') ? 'default' : 'dark' });
    const diagrams = [...article.querySelectorAll('.markdown-mermaid')];
    if (diagrams.length) mermaid.run({ nodes: diagrams }).catch(error => diagrams.forEach(node => { node.textContent = `Diagram could not be rendered: ${error.message}`; }));
  }
  root.onclick = async event => {
    const copy = event.target.closest('.markdown-code-copy');
    if (copy) {
      const code = copy.parentElement.querySelector('code')?.textContent || copy.parentElement.querySelector('.markdown-mermaid')?.textContent || '';
      try { if (window.forgeWindow?.writeClipboard) await window.forgeWindow.writeClipboard(code); else await navigator.clipboard.writeText(code); copy.textContent = 'Copied'; setTimeout(() => copy.textContent = 'Copy', 1400); } catch { toast('Could not copy code'); }
      return;
    }
    const anchor = event.target.closest('a[href]');
    if (!anchor) return;
    const href = anchor.getAttribute('href') || '';
    if (/^https?:\/\//i.test(href)) { event.preventDefault(); window.open(href, '_blank', 'noopener,noreferrer'); return; }
    if (href.startsWith('#')) return;
    if (/^(?:mailto:|tel:)/i.test(href)) { event.preventDefault(); return; }
    event.preventDefault();
    const candidate = href.split(/[?#]/, 1)[0];
    if (!candidate) return;
    try {
      const resolved = await api(`/api/file/resolve?from=${encodeURIComponent(tab.path)}&path=${encodeURIComponent(candidate)}`);
      if (/\.(?:md|markdown)$/i.test(resolved.path)) await openFile(resolved.path);
      else toast('This link points to a workspace file. Open it from the Project Navigator.');
    } catch { toast('Linked file was not found inside this workspace'); }
  };
}
function findInMarkdown(root, next, searchText='') {
  const query = String(searchText || $('#markdownSourceSearch')?.value || '').trim().toLocaleLowerCase();
  if (!query) return;
  const article = root.querySelector('.markdown-article');
  const walker = document.createTreeWalker(article, NodeFilter.SHOW_TEXT, { acceptNode: node => node.parentElement.closest('script,style,button,.markdown-toc') ? NodeFilter.FILTER_REJECT : NodeFilter.FILTER_ACCEPT });
  const nodes = []; while (walker.nextNode()) nodes.push(walker.currentNode);
  const selection = window.getSelection(); let startAt = 0;
  if (next && selection?.rangeCount) { const range = selection.getRangeAt(0); const index = nodes.indexOf(range.endContainer); if (index >= 0) startAt = index; }
  for (let pass = 0; pass < 2; pass++) {
    for (let i = pass === 0 ? startAt : 0; i < (pass === 0 ? nodes.length : startAt); i++) {
      const value = nodes[i].textContent.toLocaleLowerCase(); let index = value.indexOf(query);
      if (i === startAt && pass === 0 && next && selection?.rangeCount && selection.getRangeAt(0).endContainer === nodes[i]) index = value.indexOf(query, selection.getRangeAt(0).endOffset);
      if (index >= 0) { const range = document.createRange(); range.setStart(nodes[i], index); range.setEnd(nodes[i], index + query.length); selection.removeAllRanges(); selection.addRange(range); nodes[i].parentElement.scrollIntoView({ block: 'center' }); return; }
    }
  }
  toast('No matching text in this document');
}
function syncMarkdownModeUi(tab = activeTab(), restore = false) {
  const button = $('#markdownModeButton'), indicator = $('#markdownModeIndicator'), pane = $('#editorPane'), preview = $('#markdownPreview');
  if (!button || !pane || !preview) return;
  if (!isMarkdownFile(tab)) {
    button.classList.add('hidden'); indicator.classList.add('hidden'); preview.classList.add('hidden'); preview.replaceChildren(); pane.classList.toggle('hidden', !tab);
    if (tab && restore) $('#editor').value = tab.content;
    return;
  }
  const mode = markdownModeFor(tab), rendering = mode === 'render';
  button.classList.remove('hidden'); indicator.classList.remove('hidden');
  button.querySelector('span').textContent = rendering ? 'Edit' : 'Preview';
  button.title = rendering ? 'Return to Markdown source editing' : 'Render Markdown in this editor tab';
  indicator.textContent = rendering ? 'READING MODE' : 'EDIT MODE';
  pane.classList.toggle('hidden', rendering); preview.classList.toggle('hidden', !rendering);
  if (rendering) markdownRenderTab(tab);
  else if (restore) {
    $('#editor').value = tab.content;
    if (tab.markdownEditorState) {
      const saved = tab.markdownEditorState;
      $('#editor').setSelectionRange(Math.min(saved.start, tab.content.length), Math.min(saved.end, tab.content.length));
      $('#editor').scrollTop = saved.scrollTop;
    }
  }
}
function toggleMarkdownMode() {
  const tab = activeTab();
  if (!isMarkdownFile(tab)) return;
  if (tab.markdownMode !== 'render') {
    tab.content = $('#editor').value;
    tab.markdownEditorState = { start: $('#editor').selectionStart, end: $('#editor').selectionEnd, scrollTop: $('#editor').scrollTop };
    tab.markdownMode = 'render';
  } else tab.markdownMode = 'edit';
  persistMarkdownMode(tab);
  syncMarkdownModeUi(tab, true);
  if (tab.markdownMode === 'edit') { $('#editor').focus(); $('#editor').setSelectionRange(tab.markdownEditorState?.start || 0, tab.markdownEditorState?.end || 0); }
}
$('#markdownModeButton')?.addEventListener('click', toggleMarkdownMode);

function focusMarkdownSearch() { const input = $('#markdownSourceSearch'); if (!input) return; input.focus(); input.select(); }

function pruneMarkdownModes() { if (!state.workspace) return; const prefix = `forge-markdown-mode:v1:${encodeURIComponent(state.workspace)}:`; const paths = new Set(); const visit = items => items.forEach(item => { if (item.type === 'file') paths.add(item.path); if (item.children) visit(item.children); }); visit(state.tree); let changed = false; window.forgeMarkdownModes ||= {}; for (const path of Object.keys(window.forgeMarkdownModes)) if (!paths.has(path)) { delete window.forgeMarkdownModes[path]; changed = true; } for (let i = localStorage.length - 1; i >= 0; i--) { const key = localStorage.key(i); if (!key?.startsWith(prefix)) continue; let path = ''; try { path = decodeURIComponent(key.slice(prefix.length)); } catch {} if (!paths.has(path)) localStorage.removeItem(key); } if (changed) api('/api/markdown/modes', { method: 'PUT', body: JSON.stringify({ modes: window.forgeMarkdownModes }) }).catch(() => {}); }

function persistMarkdownMode(tab) { window.forgeMarkdownModes ||= {}; window.forgeMarkdownModes[tab.path] = tab.markdownMode; localStorage.setItem(markdownModeStorageKey(tab), tab.markdownMode); api('/api/markdown/modes', { method: 'PUT', body: JSON.stringify({ modes: window.forgeMarkdownModes }) }).catch(error => toast(`Could not save Markdown view preference: ${error.message}`)); }
