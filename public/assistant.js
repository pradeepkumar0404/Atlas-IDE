(() => {
  const original = document.getElementById('aiAssistantBtn');
  if (!original) return;
  // The app's original handler opened a modal. Replace it with a sidebar view.
  const button = original.cloneNode(true);
  original.replaceWith(button);

  const providers = {
    gemini: { name: 'Google Gemini', short: 'Gemini', symbol: '✦', method: 'Google AI Studio API key', setup: 'Create an API key in Google AI Studio. Forge stores it in Electron secure storage or your Linux Secret Service keyring.' },
    copilot: { name: 'GitHub Copilot', short: 'Copilot', symbol: '⌘', method: 'GitHub sign-in', setup: 'Run “copilot login” (or “gh auth login”) in a terminal. You need an active Copilot subscription. Forge uses the official SDK with code editing tools disabled.' },
    antigravity: { name: 'Antigravity', short: 'Antigravity', symbol: '↗', method: 'Antigravity CLI sign-in', setup: 'Run “agy” in a terminal and sign in once. Forge calls the supported CLI and does not copy Antigravity OAuth credentials into this app.' },
  };
  const extensionProviders = new Map();
  const savedProvider = localStorage.getItem('forge-ai-provider');
  const session = { provider: providers[savedProvider] ? savedProvider : 'gemini', statuses: {}, messages: [], busy: false, includeFile: true };
  const providerInfo = id => providers[id] || extensionProviders.get(id) || { name: id, short: id };
  const isExtensionProvider = id => extensionProviders.has(id);
  const bridgeAvailable = () => isExtensionProvider(session.provider) || Boolean(window.forgeWindow?.aiStatus && window.forgeWindow?.aiChat);
  async function refreshExtensionProviders() {
    try { const data = await api('/api/extensions/contributions'); extensionProviders.clear(); for (const item of data.aiProviders || []) { const id = `${item.extensionId}::${item.id}`; extensionProviders.set(id, { ...item, id, name: item.name || item.id, short: item.name || item.id, extensionId: item.extensionId, providerId: item.id }); } if (session.provider.includes('::') && !extensionProviders.has(session.provider)) session.provider = 'gemini'; } catch {}
  }
  const escText = value => typeof esc === 'function' ? esc(value) : String(value).replace(/[&<>"']/g, c => ({'&':'&amp;','<':'&lt;','>':'&gt;','"':'&quot;',"'":'&#39;'}[c]));

  function providerState(id) {
    if (isExtensionProvider(id)) return 'Extension provider · configure this extension in Extensions';
    const detail = session.statuses[id] || {};
    if (id === 'gemini') return detail.connected ? 'API key saved' : 'Add a Gemini API key in Settings';
    return detail.connected ? 'CLI found · sign-in checked when you send' : 'CLI not found · setup required';
  }

  function extractCode(response) {
    const blocks = [...response.matchAll(/```[^\n]*\n([\s\S]*?)```/g)].map(match => match[1].replace(/\n$/, ''));
    return blocks.length ? blocks.join('\n\n') : response;
  }

  function renderMessages() {
    if (!session.messages.length) return '<div class="forge-ai-empty"><span>✦</span><b>What should we build?</b><p>Ask for code, an explanation, or a change. Generated code can be inserted into the open file.</p></div>';
    return session.messages.map((message, index) => `<article class="forge-ai-message ${message.role}"><div class="forge-ai-message-label">${message.role === 'user' ? 'YOU' : providerInfo(session.provider).short.toUpperCase()}</div><div class="forge-ai-message-text">${escText(message.content).replace(/\n/g, '<br>')}</div>${message.role === 'assistant' ? `<div class="forge-ai-insert"><button data-ai-insert="${index}">Insert at cursor</button><button data-ai-replace="${index}">Replace file contents</button></div>` : ''}</article>`).join('');
  }

  function renderAssistantPanel() {
    const target = document.getElementById('navContent');
    if (!target) return;
    const p = providerInfo(session.provider);
    target.innerHTML = `<div class="forge-ai-panel"><div class="forge-ai-provider"><select id="forgeAiProvider" aria-label="AI provider">${[...Object.entries(providers), ...extensionProviders].map(([id, item]) => `<option value="${escText(id)}" ${session.provider === id ? 'selected' : ''}>${escText(item.name)}</option>`).join('')}</select><button id="forgeAiSettings" title="Configure providers in Settings">⚙</button></div><div class="forge-ai-status" id="forgeAiStatus">${providerState(session.provider)}</div><div class="forge-ai-thread" id="forgeAiThread">${renderMessages()}</div><div class="forge-ai-compose"><label><input type="checkbox" id="forgeAiIncludeFile" ${session.includeFile ? 'checked' : ''}> Include current file</label><textarea id="forgeAiPrompt" rows="3" placeholder="Ask ${p.short} to write code…" ${session.busy ? 'disabled' : ''}></textarea><button id="forgeAiSend" ${session.busy || !bridgeAvailable() ? 'disabled' : ''}>${session.busy ? 'Working…' : 'Send'}</button></div></div>`;
    target.querySelector('#forgeAiProvider').onchange = event => {
      session.provider = event.target.value;
      localStorage.setItem('forge-ai-provider', session.provider);
      renderAssistantPanel();
    };
    target.querySelector('#forgeAiSettings').onclick = () => { if (typeof settings === 'function') settings('ai'); };
    target.querySelector('#forgeAiIncludeFile').onchange = event => { session.includeFile = event.target.checked; };
    target.querySelector('#forgeAiSend').onclick = send;
    target.querySelector('#forgeAiPrompt').onkeydown = event => { if (event.key === 'Enter' && !event.shiftKey) { event.preventDefault(); send(); } };
    target.querySelectorAll('[data-ai-insert]').forEach(button => button.onclick = () => insertAnswer(Number(button.dataset.aiInsert), false));
    target.querySelectorAll('[data-ai-replace]').forEach(button => button.onclick = () => insertAnswer(Number(button.dataset.aiReplace), true));
    const thread = target.querySelector('#forgeAiThread');
    thread.scrollTop = thread.scrollHeight;
  }

  async function refreshProviderStatus() {
    if (!bridgeAvailable()) return;
    try { session.statuses = await window.forgeWindow.aiStatus(); } catch (error) { toast(error.message); }
  }

  async function send() {
    const input = document.getElementById('forgeAiPrompt');
    const prompt = input?.value.trim();
    if (!prompt || session.busy) return;
    const history = session.messages.map(({ role, content }) => ({ role, content }));
    session.messages.push({ role: 'user', content: prompt });
    session.busy = true;
    renderAssistantPanel();
    try {
      const tab = session.includeFile && typeof activeTab === 'function' ? activeTab() : null;
      const context = tab ? { file: tab.path, language: language(tab.path), code: document.getElementById('editor').value } : {};
      const payload = { prompt, history, context };
      const answer = isExtensionProvider(session.provider) ? (await api('/api/extensions/ai', { method: 'POST', body: JSON.stringify({ extensionId: providerInfo(session.provider).extensionId, providerId: providerInfo(session.provider).providerId, payload }) })).response : await window.forgeWindow.aiChat(session.provider, payload);
      session.messages.push({ role: 'assistant', content: answer });
    } catch (error) {
      session.messages.push({ role: 'assistant', content: `Provider error: ${error.message}` });
    } finally {
      session.busy = false;
      renderAssistantPanel();
      document.getElementById('forgeAiPrompt')?.focus();
    }
  }

  function insertAnswer(index, replace) {
    const tab = typeof activeTab === 'function' ? activeTab() : null;
    if (!tab) { toast('Open a file first, then insert the generated code.'); return; }
    const answer = session.messages[index]?.content;
    if (!answer) return;
    const code = extractCode(answer);
    const editor = document.getElementById('editor');
    if (replace && !confirm(`Replace all contents of ${tab.path} with the generated code?`)) return;
    if (replace) editor.setRangeText(code, 0, editor.value.length, 'end');
    else editor.setRangeText(code, editor.selectionStart, editor.selectionEnd, 'end');
    editor.focus();
    editor.dispatchEvent(new Event('input', { bubbles: true }));
    toast(replace ? `Generated code replaced ${tab.path}` : `Generated code inserted into ${tab.path}`);
  }

  function renderAISettings() {
    const target = document.getElementById('aiSettingsContent');
    if (!target) return;
    const p = providerInfo(session.provider);
    const selected = session.statuses[session.provider] || {};
    target.innerHTML = `<div class="ai-settings-panel"><div class="ai-settings-heading"><b>AI assistant providers</b><small>Choose the provider used by the AI sidebar, then configure its supported sign-in method.</small></div><div class="field"><label>ACTIVE PROVIDER</label><select id="settingsAIProvider">${Object.entries(providers).map(([id, item]) => `<option value="${id}" ${id === session.provider ? 'selected' : ''}>${item.name}</option>`).join('')}</select></div><div class="ai-settings-provider"><div><b>${p.symbol}　${p.name}</b><span>${p.method}</span></div><p>${p.setup}</p>${session.provider === 'gemini' ? `<div class="field"><label>GEMINI API KEY</label><input type="password" id="settingsGeminiKey" placeholder="Paste your AI Studio key" autocomplete="new-password"></div><div class="ai-settings-actions"><button id="settingsSaveGemini" class="primary">Save key securely</button>${selected.connected ? '<button id="settingsRemoveGemini">Remove saved key</button>' : ''}</div>` : `<div class="ai-settings-status">${providerState(session.provider)}</div><div class="ai-settings-command">${session.provider === 'copilot' ? 'copilot login' : 'agy'}</div>`}<div class="ai-settings-status">Credential storage: ${escText(session.statuses.secureStorageBackend || 'checking…')}</div></div></div>`;
    target.querySelector('#settingsAIProvider').onchange = event => {
      session.provider = event.target.value;
      localStorage.setItem('forge-ai-provider', session.provider);
      renderAISettings();
      if (state?.view === 'ai') renderAssistantPanel();
    };
    target.querySelector('#settingsSaveGemini')?.addEventListener('click', async () => {
      const key = target.querySelector('#settingsGeminiKey').value;
      try { session.statuses = await window.forgeWindow.aiSaveKey('gemini', key); toast('Gemini API key saved to secure credential storage.'); renderAISettings(); }
      catch (error) { toast(error.message); target.querySelector('#settingsGeminiKey').focus(); }
    });
    target.querySelector('#settingsRemoveGemini')?.addEventListener('click', async () => {
      try { session.statuses = await window.forgeWindow.aiRemoveKey('gemini'); toast('Gemini API key removed.'); renderAISettings(); }
      catch (error) { toast(error.message); }
    });
  }

  window.renderAssistantPanel = () => {
    renderAssistantPanel();
    refreshProviderStatus().then(() => { const status = document.getElementById('forgeAiStatus'); if (status) status.textContent = providerState(session.provider); });
  };
  window.renderAISettings = () => { const target = document.getElementById('aiSettingsContent'); if (target) target.textContent = 'Checking provider status…'; refreshProviderStatus().then(renderAISettings); };
  button.addEventListener('click', () => { if (typeof setView === 'function') setView('ai'); });
})();
