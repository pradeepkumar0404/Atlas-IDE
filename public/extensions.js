(() => {
  const sourceButton = document.getElementById('extensionsBtn');
  if (!sourceButton) return;
  const button = sourceButton.cloneNode(true);
  button.dataset.view = 'extensions';
  sourceButton.replaceWith(button);
  const state = { tab: 'marketplace', installed: [], contributions: null, activeView: null, marketSession: null, marketItems: [], marketLoading: false, marketError: '', marketEmail: '', marketInstallMap: {}, marketDetail: null };
  let marketDetailContainer = null;
  const MARKET_API = 'https://atlas-ide-marketplace.cyberplatoon24-7.workers.dev/api/v1';
  const SUPABASE_URL = 'https://ifdhirdogvrpvdqycjoh.supabase.co';
  const SUPABASE_KEY = 'sb_publishable_sdY3kvORJm4cxXJQC0vxzw_rytjaqmL';
  const escape = value => String(value ?? '').replace(/[&<>"']/g, char => ({'&':'&amp;','<':'&lt;','>':'&gt;','"':'&quot;',"'":'&#39;'}[char]));
  const permissionLabel = permission => ({ 'workspace.read':'Read workspace files', 'workspace.write':'Write workspace files', network:'Network requests; child processes can use network access', terminal:'Run sandboxed commands', process:'Start sandboxed processes', secrets:'Use the system keyring', ai:'Register and use AI providers' }[permission] || permission);
  const api = async (url, options = {}) => {
    const response = await fetch(url, { ...options, headers: { 'content-type': 'application/json', ...(options.headers || {}) } });
    const data = await response.json().catch(() => ({}));
    if (!response.ok) throw new Error(data.error || `Request failed (${response.status})`);
    return data;
  };
  const toast = message => window.toast?.(message);
  async function supabaseRequest(path, body) {
    const grant = path.split('grant_type=')[1];
    if (window.forgeWindow?.marketplaceAuth) return window.forgeWindow.marketplaceAuth(grant, body);
    const response = await fetch(`${SUPABASE_URL}/auth/v1/${path}`, { method: 'POST', headers: { apikey: SUPABASE_KEY, 'content-type': 'application/json' }, body: JSON.stringify(body) });
    const data = await response.json().catch(() => ({}));
    if (!response.ok) { const error = new Error(data.msg || data.message || data.error_description || data.error || `Sign-in failed (${response.status})`); error.status = response.status; throw error; }
    return data;
  }
  async function verifyMarketSession(session) {
    if (!session?.access_token) return false;
    if (window.forgeWindow?.marketplaceVerify) return window.forgeWindow.marketplaceVerify(session.access_token);
    const response = await fetch(`${SUPABASE_URL}/auth/v1/user`, { headers: { apikey: SUPABASE_KEY, authorization: `Bearer ${session.access_token}` } });
    return response.ok;
  }
  async function saveMarketSession(session) {
    state.marketSession = session;
    try { await window.forgeWindow?.marketplaceSessionSet?.(session); } catch { /* Keep this session in memory if OS encryption is unavailable. */ }
  }
  async function refreshMarketSession() {
    const session = state.marketSession;
    if (!session?.refresh_token) return false;
    if (Number(session.expires_at || 0) > Math.floor(Date.now() / 1000) + 60) {
      try { if (await verifyMarketSession(session)) return true; }
      catch { state.marketError = 'Cannot reach Atlas Marketplace authentication right now. Check your internet connection and retry.'; return false; }
    }
    try {
      const refreshed = await supabaseRequest('token?grant_type=refresh_token', { refresh_token: session.refresh_token });
      await saveMarketSession({ ...refreshed, expires_at: Math.floor(Date.now() / 1000) + Number(refreshed.expires_in || 3600) });
      return true;
    } catch (error) {
      if (error.status === 400 || error.status === 401) { state.marketSession = null; try { await window.forgeWindow?.marketplaceSessionClear?.(); } catch {} state.marketError = 'Your marketplace session expired. Please sign in again.'; }
      else state.marketError = 'Cannot refresh your Atlas Marketplace session right now. Check your internet connection and retry.';
      return false;
    }
  }
  async function loadMarketplace() {
    if (!(await refreshMarketSession())) { state.marketItems = []; render(); return; }
    state.marketLoading = true; state.marketError = ''; render();
    try {
      let data;
      if (window.forgeWindow?.marketplaceCatalog) data = await window.forgeWindow.marketplaceCatalog(state.marketSession.access_token);
      else {
        const response = await fetch(`${MARKET_API}/ide/extensions?page=1&limit=50`, { headers: { authorization: `Bearer ${state.marketSession.access_token}` } });
        data = await response.json().catch(() => ({}));
        if (!response.ok) throw new Error(data.error || `Marketplace request failed (${response.status})`);
      }
      state.marketItems = data.items || []; state.marketError = '';
    } catch (error) { state.marketError = error.message; }
    finally { state.marketLoading = false; render(); }
  }
  async function initMarketplaceSession() {
    try { state.marketSession = await window.forgeWindow?.marketplaceSessionGet?.() || null; } catch { state.marketSession = null; }
    if (state.marketSession && await refreshMarketSession()) await loadMarketplace();
    else render();
  }
  let activeThemeTokens = [];
  function applyTheme(colors, extensionId = null) {
    for (const token of activeThemeTokens) document.documentElement.style.removeProperty(token);
    activeThemeTokens = Object.keys(colors || {});
    for (const [token, value] of Object.entries(colors || {})) document.documentElement.style.setProperty(token, value);
    try { if (Object.keys(colors || {}).length) localStorage.setItem('atlas-extension-theme', JSON.stringify({ extensionId, colors })); else localStorage.removeItem('atlas-extension-theme'); } catch {}
  }
  async function runContribution(item) {
    try {
      const result = await api('/api/extensions/execute', { method: 'POST', body: JSON.stringify({ id: item.extensionId, command: item.command, args: [] }) });
      const message = typeof result.result === 'string' ? result.result : String(result.result ?? '');
      const preview = message.match(/https?:\/\/(?:127\.0\.0\.1|localhost):\d{1,5}[^\s<>"']*/i);
      if (preview && window.openAtlasWebPreview) { const path = window.atlasActiveFilePath?.() || ''; window.openAtlasWebPreview(preview[0], path.split(/[\\/]/).filter(Boolean).at(-1) || 'Live Preview'); return; }
      if (result.result != null) toast(message.slice(0, 500));
    }
    catch (error) { toast(error.message); }
  }
  const isLivePreviewAction = item => item.id === 'live-server.start' || item.command === 'liveServer.start' || /live preview/i.test(item.title || '');
  const supportsLivePreview = () => /\.(?:html?|php)$/i.test(window.atlasActiveFilePath?.() || '');
  function renderChrome() {
    const toolbar = document.getElementById('atlasExtensionToolbarActions'), status = document.getElementById('atlasExtensionStatusItems');
    if (!toolbar || !status) return;
    const toolbarItems = [...(state.contributions?.toolbar || []), ...(state.contributions?.editorActions || [])].filter(item => !isLivePreviewAction(item) || supportsLivePreview());
    toolbar.replaceChildren();
    for (const item of toolbarItems) { const button = document.createElement('button'); button.type = 'button'; button.title = `${item.title} · ${item.extensionId}`; button.textContent = `${item.icon ? `${item.icon} ` : ''}${item.title || item.command}`; button.onclick = () => runContribution(item); toolbar.append(button); }
    status.replaceChildren();
    for (const item of state.contributions?.statusBar || []) { if (isLivePreviewAction(item) && !supportsLivePreview()) continue; const button = document.createElement('button'); button.type = 'button'; button.textContent = item.text; button.title = item.extensionId; if (item.command) button.onclick = () => runContribution(item); status.append(button); }
    document.querySelectorAll('[data-atlas-command="liveServer.start"]').forEach(button => { button.hidden = !supportsLivePreview(); });
  }
  window.refreshExtensionEditorActions = renderChrome;
  const views = () => (state.contributions?.views || []).map(view => ({ ...view, extensionId: view.extensionId }));
  async function load() {
    const [installed, contributions] = await Promise.all([api('/api/extensions/installed'), api('/api/extensions/contributions')]);
    state.installed = installed.extensions || [];
    try { state.marketInstallMap = window.forgeWindow?.marketplaceInstallMapGet ? await window.forgeWindow.marketplaceInstallMapGet() : JSON.parse(localStorage.getItem('atlas-marketplace-installed-map') || '{}'); } catch { state.marketInstallMap = {}; }
    state.contributions = contributions;
    try { const savedTheme = JSON.parse(localStorage.getItem('atlas-extension-theme') || 'null'); if (savedTheme && (!savedTheme.extensionId || state.installed.some(extension => extension.id === savedTheme.extensionId))) applyTheme(savedTheme.colors || {}, savedTheme.extensionId); else if (savedTheme) applyTheme({}); } catch { applyTheme({}); }
    renderChrome();
    const fileIcons = {}, folderIcons = {};
    for (const theme of contributions.fileIcons || []) { for (const [key, value] of Object.entries(theme.extensions || {})) if (/^[a-z0-9.-]+$/i.test(key) && /^[a-z0-9_-]+$/i.test(value)) fileIcons[key.replace(/^\./, '').toLowerCase()] = value; for (const [key, value] of Object.entries(theme.names || {})) if (/^[a-z0-9._-]+$/i.test(key) && /^[a-z0-9_-]+$/i.test(value)) fileIcons[key.toLowerCase()] = value; }
    for (const theme of contributions.folderIcons || []) for (const [key, value] of Object.entries(theme.folders || {})) if (/^[a-z0-9-]+$/i.test(key) && /^[a-z0-9_-]+$/i.test(value)) folderIcons[key.toLowerCase()] = value;
    window.atlasExtensionFileIcons = fileIcons; window.atlasExtensionFolderIcons = folderIcons; window.renderTree?.();
    render();
    renderMarketplaceDetail();
  }
  function card(extension) {
    const granted = new Set(extension.permissions || []), requested = extension.requestedPermissions || [];
    const settings = extension.configuration || [];
    return `<article class="atlas-ext-card"><div class="atlas-ext-card-head"><span class="atlas-ext-mark">⬡</span><div class="atlas-ext-title"><b>${escape(extension.name)}</b><small>${escape(extension.publisher)} · v${escape(extension.version)} · ${escape(extension.id)}</small></div><span class="atlas-ext-state ${extension.enabled ? 'enabled' : ''}">${extension.enabled ? 'Enabled' : 'Disabled'}</span></div><p>${escape(extension.description || 'No description provided.')}</p>${extension.broken ? `<div class="atlas-ext-error">${escape(extension.broken)}</div>` : ''}${extension.activationError ? `<div class="atlas-ext-error">${escape(extension.activationError)}</div>` : ''}
      <details class="atlas-ext-details"><summary>Permissions (${requested.length})</summary><div class="atlas-ext-perms">${requested.length ? requested.map(permission => `<label title="${escape(permission)}"><input type="checkbox" data-permission="${escape(permission)}" ${granted.has(permission) ? 'checked' : ''}> ${escape(permissionLabel(permission))}</label>`).join('') : '<span>No permissions requested</span>'}</div></details>
      ${settings.length ? `<details class="atlas-ext-details"><summary>Settings</summary>${settings.map(setting => `<label class="atlas-ext-setting">${escape(setting.title || setting.key)}<input data-setting-key="${escape(setting.key || setting.id)}" data-setting-type="${escape(setting.type || 'string')}" type="${setting.type === 'boolean' ? 'checkbox' : setting.type === 'number' ? 'number' : 'text'}" ${setting.type === 'boolean' ? ((setting.value === true) ? 'checked' : '') : `value="${escape(setting.value ?? '')}"`}></label>`).join('')}<button data-save-settings="${escape(extension.id)}">Save settings</button></details>` : ''}
      ${extension.contributions?.themes?.length ? `<details class="atlas-ext-details"><summary>Themes</summary><div class="atlas-ext-theme-list">${extension.contributions.themes.map(theme => `<button data-theme-id="${escape(extension.id)}:${escape(theme.id)}">Apply ${escape(theme.label || theme.id)}</button>`).join('')}<button data-theme-reset>Reset Atlas theme</button></div></details>` : ''}
      <details class="atlas-ext-details"><summary>Contributions, logs & diagnostics</summary><pre>${escape(JSON.stringify(extension.contributions || {}, null, 2))}</pre>${extension.logs?.length ? `<pre>${escape(extension.logs.map(log => typeof log === 'string' ? log : JSON.stringify(log)).join('\n'))}</pre>` : '<small>No runtime logs yet.</small>'}</details>
      <div class="atlas-ext-card-actions">${extension.enabled ? `<button data-reload="${escape(extension.id)}">Reload</button><button data-disable="${escape(extension.id)}">Disable</button>` : `<button class="primary" data-enable="${escape(extension.id)}">Enable</button>`}<button class="danger" data-uninstall="${escape(extension.id)}">Uninstall</button></div></article>`;
  }
  function marketplaceCard(item) {
    const icon = typeof item.icon_url === 'string' && /^https:\/\//i.test(item.icon_url) ? `<img src="${escape(item.icon_url)}" alt="" loading="lazy">` : `<span>${escape((item.name || '?').trim().charAt(0).toUpperCase())}</span>`;
    const localId = state.marketInstallMap[item.id], installed = state.installed.find(extension => extension.id === localId);
    const action = installed ? `<span class="atlas-market-installed">${installed.enabled ? 'Installed' : 'Disabled'}</span>` : `<button class="atlas-market-install" data-market-install="${escape(item.id)}" ${item.version?.sha256 ? '' : 'disabled'}>Install</button>`;
    return `<article class="atlas-market-card" data-market-open="${escape(item.id)}" tabindex="0" role="group" aria-label="${escape(item.name)} extension listing"><div class="atlas-market-icon">${icon}</div><div class="atlas-market-info"><b>${escape(item.name)}</b><small>${escape(item.publisher?.name || 'Atlas developer')} · v${escape(item.version?.number || '—')}</small><p>${escape(item.summary || item.description || 'No description provided.')}</p><small>${Number(item.downloads || 0).toLocaleString()} downloads · ${escape((item.categories || []).join(', ') || 'Other')}</small><div class="atlas-market-card-actions">${action}<button data-market-details="${escape(item.id)}">Details</button></div></div></article>`;
  }
  function extensionDetailContent(item) {
    const localId = state.marketInstallMap[item.id], installed = state.installed.find(extension => extension.id === localId), perms = item.permissions || item.version?.permissions || [];
    const icon = typeof item.icon_url === 'string' && /^https:\/\//i.test(item.icon_url) ? `<img src="${escape(item.icon_url)}" alt="${escape(item.name)}">` : `<span>${escape((item.name || '?').trim().charAt(0).toUpperCase())}</span>`;
    const action = installed ? `<div class="atlas-market-detail-actions">${installed.enabled ? `<button data-market-disable="${escape(item.id)}">Disable</button>` : `<button class="primary" data-market-enable="${escape(item.id)}">Enable</button>`}<button class="danger" data-market-uninstall="${escape(item.id)}">Uninstall</button></div><p class="atlas-market-state">${installed.enabled ? 'This extension is installed and enabled.' : 'This extension is installed but disabled.'}</p>` : `<button class="primary atlas-market-detail-install" data-market-install="${escape(item.id)}" ${item.version?.sha256 ? '' : 'disabled'}>Install extension</button>`;
    return `<div class="atlas-market-detail"><header><button class="atlas-market-back" id="atlasMarketBack">‹ Marketplace</button><span>ATLAS EXTENSION</span></header><div class="atlas-market-detail-hero"><div class="atlas-market-detail-icon">${icon}</div><div><h1>${escape(item.name)}</h1><p>${escape(item.summary || '')}</p><small>by ${escape(item.publisher_name || item.publisher?.name || 'Atlas developer')} · Version ${escape(item.latest_version || item.version?.number || '—')}</small></div></div><div class="atlas-market-detail-main"><section>${action}<h2>About</h2><div class="atlas-market-description">${escape(item.description || item.summary || 'No description provided.')}</div>${item.screenshots?.length ? `<h2>Screenshots</h2><div class="atlas-market-screenshots">${item.screenshots.map(image => `<img src="${escape(image.url)}" alt="${escape(image.alt || item.name)}" loading="lazy">`).join('')}</div>` : ''}${item.version?.changelog ? `<h2>What’s new</h2><p>${escape(item.version.changelog)}</p>` : ''}</section><aside><h2>Details</h2><dl><dt>Publisher</dt><dd>${escape(item.publisher_name || item.publisher?.name || '—')}</dd><dt>Category</dt><dd>${escape(item.category || (item.categories || []).join(', ') || 'Other')}</dd><dt>Version</dt><dd>${escape(item.latest_version || item.version?.number || '—')}</dd><dt>Atlas compatibility</dt><dd>${escape(item.atlas_compatibility || item.version?.atlas_compatibility || '*')}</dd><dt>License</dt><dd>${escape(item.license || 'Not specified')}</dd><dt>Downloads</dt><dd>${Number(item.downloads || 0).toLocaleString()}</dd><dt>Rating</dt><dd>${Number(item.average_rating ?? item.rating?.average ?? 0).toFixed(1)} (${Number(item.review_count ?? item.rating?.count ?? 0)})</dd></dl>${perms.length ? `<h2>Permissions</h2><ul>${perms.map(permission => `<li>${escape(permissionLabel(permission))}</li>`).join('')}</ul>` : '<p>No special permissions declared.</p>'}${item.repository_url ? `<a href="${escape(item.repository_url)}" target="_blank" rel="noreferrer">Source repository ↗</a>` : ''}</aside></div></div>`;
  }
  function renderMarketplaceDetail() {
    if (!marketDetailContainer || !state.marketDetail) return;
    marketDetailContainer.innerHTML = extensionDetailContent(state.marketDetail);
    marketDetailContainer.querySelector('#atlasMarketBack')?.addEventListener('click', () => { window.closeAtlasMarketplaceExtensionTab?.(); state.tab = 'marketplace'; render(); });
    marketDetailContainer.querySelectorAll('[data-market-install]').forEach(button => button.onclick = async event => {
      event.stopPropagation();
      if (!state.marketSession || !window.forgeWindow?.marketplaceInstall) { toast('Marketplace installation is available in the Atlas desktop app.'); return; }
      button.disabled = true; button.textContent = 'Installing…';
      try {
        const installed = await window.forgeWindow.marketplaceInstall(state.marketSession.access_token, state.marketDetail.id, state.marketDetail.version?.sha256);
        state.marketInstallMap[state.marketDetail.id] = installed.id;
        try { if (window.forgeWindow?.marketplaceInstallMapSet) await window.forgeWindow.marketplaceInstallMapSet(state.marketInstallMap); else localStorage.setItem('atlas-marketplace-installed-map', JSON.stringify(state.marketInstallMap)); } catch {}
        toast(`Installed ${state.marketDetail.name}. It is disabled until you enable it and grant requested permissions.`);
        await load();
      } catch (error) { toast(error.message); renderMarketplaceDetail(); }
    });
    marketDetailContainer.querySelectorAll('[data-market-disable]').forEach(button => button.onclick = () => action('/api/extensions/disable', { id: state.marketInstallMap[button.dataset.marketDisable] }, 'Extension disabled'));
    marketDetailContainer.querySelectorAll('[data-market-enable]').forEach(button => button.onclick = async () => {
      const id = state.marketInstallMap[button.dataset.marketEnable], extension = state.installed.find(item => item.id === id), permissions = extension?.requestedPermissions || [];
      if (permissions.length && !confirm(`Grant these permissions to ${extension.name}?\n\n${permissions.map(permissionLabel).join('\n')}`)) return;
      try { await api('/api/extensions/enable', { method: 'POST', body: JSON.stringify({ id, permissions }) }); toast('Extension enabled'); await load(); window.refreshAIExtensionProviders?.(); } catch (error) { toast(error.message); }
    });
    marketDetailContainer.querySelectorAll('[data-market-uninstall]').forEach(button => button.onclick = async () => {
      const marketplaceId = button.dataset.marketUninstall, id = state.marketInstallMap[marketplaceId];
      if (!confirm(`Uninstall ${state.marketDetail.name}?`)) return;
      try { await api('/api/extensions/uninstall', { method: 'POST', body: JSON.stringify({ id }) }); delete state.marketInstallMap[marketplaceId]; try { if (window.forgeWindow?.marketplaceInstallMapSet) await window.forgeWindow.marketplaceInstallMapSet(state.marketInstallMap); else localStorage.setItem('atlas-marketplace-installed-map', JSON.stringify(state.marketInstallMap)); } catch {} toast('Extension uninstalled'); await load(); window.refreshAIExtensionProviders?.(); } catch (error) { toast(error.message); }
    });
  }
  async function openMarketplaceDetail(item) {
    let details = {};
    try {
      if (window.forgeWindow?.marketplaceDetails) details = await window.forgeWindow.marketplaceDetails(state.marketSession?.access_token, item.slug);
      else details = await fetch(`${MARKET_API}/extensions/${encodeURIComponent(item.slug)}`).then(async response => { const data = await response.json(); if (!response.ok) throw new Error(data.error?.message || data.message || data.error || 'Could not load extended listing details.'); return data; });
    } catch { /* The IDE catalog response already includes the listing and package details. */ }
    state.marketDetail = { ...item, ...details, publisher: item.publisher, version: item.version, id: item.id, slug: item.slug };
    window.openAtlasMarketplaceExtension?.(state.marketDetail);
  }
  function marketplaceContent() {
    if (!state.marketSession) return `<section class="atlas-market-connect"><div class="atlas-market-connect-icon">⇄</div><h3>Connect to Atlas Marketplace</h3><p>Sign in with your Atlas Marketplace account to sync this IDE and browse published extensions.</p><form id="atlasMarketLogin"><label>Email<input name="email" type="email" autocomplete="username" required value="${escape(state.marketEmail)}" placeholder="you@example.com"></label><label>Password<input name="password" type="password" autocomplete="current-password" required placeholder="Marketplace password"></label><div class="atlas-market-error" id="atlasMarketError" role="alert">${escape(state.marketError)}</div><button class="primary" type="submit">Sign in and sync</button></form><button class="atlas-market-signup" type="button" id="atlasMarketSignup">Create an account on Atlas Marketplace</button><small>Your password is sent directly to Supabase Auth. Atlas keeps your sign-in on this computer until you disconnect.</small></section>`;
    const email = state.marketSession.user?.email || '';
    return `<div class="atlas-market-account"><span>Synced${email ? ` · ${escape(email)}` : ''}</span><button id="atlasMarketDisconnect">Disconnect</button></div>${state.marketLoading ? '<div class="atlas-ext-empty">Loading marketplace extensions…</div>' : state.marketError ? `<div class="atlas-ext-error">${escape(state.marketError)} <button id="atlasMarketRetry">Retry</button></div>` : `<div class="atlas-ext-section-title">ATLAS MARKETPLACE <span>${state.marketItems.length}</span></div><div class="atlas-market-list">${state.marketItems.map(marketplaceCard).join('') || '<div class="atlas-ext-empty">No published extensions are available yet.</div>'}</div>`}`;
  }
  function render() {
    if (!button.classList.contains('active')) return;
    const target = document.getElementById('navContent'); if (!target) return;
    const extensionsById = new Map(state.installed.map(extension => [extension.id, extension]));
    const availableViews = views().filter(view => extensionsById.get(view.extensionId)?.enabled);
    const selected = state.activeView && availableViews.find(view => `${view.extensionId}:${view.id}` === state.activeView);
    target.innerHTML = `<div class="atlas-ext-shell"><div class="atlas-ext-header"><div><b>Atlas Extensions</b><small>Marketplace · Local extensions · API ${escape(state.contributions?.apiVersion || '1.0')}</small></div><button class="atlas-ext-refresh" id="atlasExtRefresh" title="Refresh extensions">↻</button></div>
      <div class="atlas-ext-tabs"><button data-ext-tab="marketplace" class="${state.tab === 'marketplace' ? 'selected' : ''}">Marketplace</button><button data-ext-tab="installed" class="${state.tab === 'installed' ? 'selected' : ''}">Installed <span>${state.installed.length}</span></button><button data-ext-tab="views" class="${state.tab === 'views' ? 'selected' : ''}">Extension views <span>${availableViews.length}</span></button><button data-ext-tab="add" class="${state.tab === 'add' ? 'selected' : ''}">Install</button></div>
      ${state.tab === 'marketplace' ? marketplaceContent() : state.tab === 'add' ? `<section class="atlas-ext-feature"><div class="atlas-ext-feature-icon">✦</div><div><b>Hello Atlas starter</b><p>Install an example extension with a command, interactive sidebar view, and status contribution.</p><button class="atlas-ext-feature-button" id="installHello" ${state.installed.some(item => item.id === 'sample.hello-atlas') ? 'disabled' : ''}>${state.installed.some(item => item.id === 'sample.hello-atlas') ? 'Installed' : 'Install Hello Atlas'}</button></div></section>
      <section class="atlas-ext-local"><b>Install a local extension</b><p>Choose an Atlas extension folder or a validated <code>.atlas-ext</code> package from your computer.</p><div class="atlas-ext-local-row"><input id="atlasExtPath" placeholder="Absolute folder or package path"><button id="pickAtlasFolder" title="Choose folder">Folder…</button><button id="pickAtlasPackage" title="Choose .atlas-ext package">Package…</button></div><div class="atlas-ext-local-row"><button id="installAtlasFolder">Install folder</button><button id="installAtlasPackage">Install package</button></div><small>Manifests use <code>atlas-extension.json</code>.</small></section>`
      : state.tab === 'views' ? `<div class="atlas-ext-section-title">EXTENSION VIEWS</div><div class="atlas-ext-view-list">${availableViews.map(view => `<button data-open-view="${escape(view.extensionId)}:${escape(view.id)}"><b>${escape(view.title)}</b><small>${escape(view.extensionId)} · ${escape(view.location || 'sidebar')}</small></button>`).join('') || '<div class="atlas-ext-empty">Enabled extensions have not registered any views yet.</div>'}</div>${selected ? `<section class="atlas-ext-view-panel"><div class="atlas-ext-section-title">${escape(selected.title)}</div><div id="atlasExtensionViewBody" class="atlas-ext-view-body">Loading extension view…</div></section>` : '<div class="atlas-ext-empty">Select a view to open its extension interface.</div>'}`
      : `<div class="atlas-ext-section-title">INSTALLED EXTENSIONS</div><div class="atlas-ext-list">${state.installed.map(card).join('') || '<div class="atlas-ext-empty">No Atlas extensions installed. Use Install to add a local folder or .atlas-ext package.</div>'}</div>`}</div>`;
    target.querySelectorAll('[data-ext-tab]').forEach(tab => tab.onclick = () => { state.tab = tab.dataset.extTab; render(); if (state.tab === 'views' && selected) loadView(selected); if (state.tab === 'marketplace' && state.marketSession) loadMarketplace(); });
    target.querySelector('#atlasExtRefresh').onclick = () => (state.tab === 'marketplace' ? loadMarketplace() : load()).catch(error => toast(error.message));
    target.querySelector('#atlasMarketLogin')?.addEventListener('submit', async event => {
      event.preventDefault();
      const form = event.currentTarget, email = form.elements.email.value.trim(), password = form.elements.password.value;
      const submit = form.querySelector('button[type="submit"]'); submit.disabled = true; submit.textContent = 'Signing in…'; state.marketEmail = email; state.marketError = '';
      try {
        const result = await supabaseRequest('token?grant_type=password', { email, password });
        const session = { ...result, expires_at: Math.floor(Date.now() / 1000) + Number(result.expires_in || 3600) };
        if (!(await verifyMarketSession(session))) throw new Error('The account session could not be verified. Please try signing in again.');
        session.user = result.user;
        await saveMarketSession(session);
        form.elements.password.value = '';
        await loadMarketplace();
      } catch (error) { state.marketError = error.message; render(); }
      finally { const button = document.querySelector('#atlasMarketLogin button[type="submit"]'); if (button) { button.disabled = false; button.textContent = 'Sign in and sync'; } }
    });
    target.querySelector('#atlasMarketSignup')?.addEventListener('click', () => window.forgeWindow?.marketplaceOpenSite?.('https://atlas-ide-marketplace.pages.dev/auth'));
    target.querySelector('#atlasMarketDisconnect')?.addEventListener('click', async () => { state.marketSession = null; state.marketItems = []; state.marketError = ''; try { await window.forgeWindow?.marketplaceSessionClear?.(); } catch {} render(); });
    target.querySelector('#atlasMarketRetry')?.addEventListener('click', () => loadMarketplace());
    target.querySelector('#installHello')?.addEventListener('click', () => install('/api/extensions/install-template', { id: 'hello' }, 'Hello Atlas starter'));
    target.querySelector('#pickAtlasFolder')?.addEventListener('click', async () => { const path = await window.atlasExtensionWindow?.pickFolder?.(); if (path) target.querySelector('#atlasExtPath').value = path; });
    target.querySelector('#pickAtlasPackage')?.addEventListener('click', async () => { const path = await window.atlasExtensionWindow?.pickPackage?.(); if (path) target.querySelector('#atlasExtPath').value = path; });
    target.querySelector('#installAtlasFolder')?.addEventListener('click', () => { const path = target.querySelector('#atlasExtPath').value.trim(); if (path) install('/api/extensions/install-directory', { path }, path.split(/[\\/]/).filter(Boolean).at(-1)); else toast('Choose or enter an extension folder path.'); });
    target.querySelector('#installAtlasPackage')?.addEventListener('click', () => { const path = target.querySelector('#atlasExtPath').value.trim(); if (path) install('/api/extensions/install-package', { path }, path.split(/[\\/]/).filter(Boolean).at(-1)); else toast('Choose or enter an .atlas-ext package path.'); });
    const itemById = id => state.marketItems.find(item => item.id === id);
    target.querySelectorAll('[data-market-open]').forEach(card => {
      const open = () => { const item = itemById(card.dataset.marketOpen); if (item) openMarketplaceDetail(item); };
      card.onclick = event => { if (event.target.closest('button')) return; open(); };
      card.onkeydown = event => { if (event.key === 'Enter' || event.key === ' ') { event.preventDefault(); open(); } };
    });
    target.querySelectorAll('[data-market-details]').forEach(button => button.onclick = event => { event.stopPropagation(); const item = itemById(button.dataset.marketDetails); if (item) openMarketplaceDetail(item); });
    target.querySelectorAll('[data-market-install]').forEach(button => button.onclick = async event => {
      event.stopPropagation(); const item = itemById(button.dataset.marketInstall); if (!item) return;
      if (!window.forgeWindow?.marketplaceInstall) { toast('Marketplace installation is available in the Atlas desktop app.'); return; }
      button.disabled = true; button.textContent = 'Installing…';
      try { const installed = await window.forgeWindow.marketplaceInstall(state.marketSession.access_token, item.id, item.version?.sha256); state.marketInstallMap[item.id] = installed.id; try { if (window.forgeWindow?.marketplaceInstallMapSet) await window.forgeWindow.marketplaceInstallMapSet(state.marketInstallMap); else localStorage.setItem('atlas-marketplace-installed-map', JSON.stringify(state.marketInstallMap)); } catch {} toast(`Installed ${item.name}. It is disabled until you enable it and grant requested permissions.`); await load(); }
      catch (error) { toast(error.message); button.disabled = false; button.textContent = 'Install'; }
    });
    target.querySelectorAll('[data-enable]').forEach(item => item.onclick = async () => { const permissions = [...item.closest('.atlas-ext-card').querySelectorAll('[data-permission]:checked')].map(input => input.dataset.permission); if (permissions.length && !confirm(`Grant these permissions to ${item.dataset.enable}?\n\n${permissions.join(', ')}`)) return; try { await api('/api/extensions/enable', { method: 'POST', body: JSON.stringify({ id: item.dataset.enable, permissions }) }); toast('Atlas extension enabled'); await load(); window.refreshAIExtensionProviders?.(); } catch (error) { toast(error.message); } });
    target.querySelectorAll('[data-disable]').forEach(item => item.onclick = () => action('/api/extensions/disable', { id: item.dataset.disable }, 'Atlas extension disabled'));
    target.querySelectorAll('[data-reload]').forEach(item => item.onclick = () => action('/api/extensions/reload', { id: item.dataset.reload }, 'Atlas extension reloaded'));
    target.querySelectorAll('[data-uninstall]').forEach(item => item.onclick = () => { if (confirm(`Uninstall ${item.dataset.uninstall}? Extension state is preserved.`)) action('/api/extensions/uninstall', { id: item.dataset.uninstall }, 'Atlas extension uninstalled'); });
    target.querySelectorAll('[data-save-settings]').forEach(item => item.onclick = async () => { const card = item.closest('.atlas-ext-card'); try { for (const field of card.querySelectorAll('[data-setting-key]')) { let value = field.dataset.settingType === 'boolean' ? field.checked : field.value; if (field.dataset.settingType === 'number') value = Number(value); await api(`/api/extensions/config/${encodeURIComponent(item.dataset.saveSettings)}`, { method: 'PUT', body: JSON.stringify({ key: field.dataset.settingKey, value }) }); } toast('Settings saved'); } catch (error) { toast(error.message); } });
    target.querySelectorAll('[data-open-view]').forEach(item => item.onclick = () => { state.activeView = item.dataset.openView; render(); const view = views().find(candidate => `${candidate.extensionId}:${candidate.id}` === state.activeView); if (view) loadView(view); });
    target.querySelectorAll('[data-theme-id]').forEach(item => item.onclick = () => { const [extensionId, themeId] = item.dataset.themeId.split(':'); const theme = (state.contributions?.themes || []).find(value => value.extensionId === extensionId && value.id === themeId); if (theme) { applyTheme(theme.colors, extensionId); toast(`Applied ${theme.label || theme.id}`); } });
    target.querySelectorAll('[data-theme-reset]').forEach(item => item.onclick = () => { applyTheme({}); toast('Reset Atlas theme'); });
  }
  async function loadView(view) {
    const node = document.getElementById('atlasExtensionViewBody'); if (!node) return;
    node.textContent = 'Loading extension view…';
    try { const result = await api(`/api/extensions/view/${encodeURIComponent(view.extensionId)}/${encodeURIComponent(view.id)}`); node.replaceChildren(); renderComponent(node, result.view, view.extensionId, 0); }
    catch (error) { node.textContent = `Extension view failed: ${error.message}`; }
  }
  function renderComponent(parent, component, extensionId, depth) {
    if (depth > 8 || parent.childElementCount > 100) return;
    if (component == null || typeof component === 'string' || typeof component === 'number') { const p = document.createElement('p'); p.textContent = String(component ?? ''); parent.append(p); return; }
    if (Array.isArray(component)) { component.slice(0, 100).forEach(child => renderComponent(parent, child, extensionId, depth + 1)); return; }
    if (typeof component !== 'object') return;
    const type = ['text','markdown','list','group','button','input'].includes(component.type) ? component.type : 'text';
    if (type === 'button' && component.command === 'liveServer.start' && !supportsLivePreview()) return;
    const element = document.createElement(type === 'list' ? 'ul' : type === 'button' ? 'button' : type === 'input' ? 'input' : type === 'group' ? 'section' : 'p');
    if (type === 'input') { element.value = String(component.value || '').slice(0, 1000); element.placeholder = String(component.label || '').slice(0, 120); if (/^[a-z0-9_-]{1,40}$/i.test(component.id || '')) element.id = `atlas-view-input-${component.id}`; if (component.inputType === 'password') element.type = 'password'; }
    else if (type === 'button') { element.type = 'button'; if (component.command) element.dataset.atlasCommand = String(component.command); element.hidden = component.command === 'liveServer.start' && !supportsLivePreview(); element.textContent = String(component.label || component.title || 'Run').slice(0, 200); element.onclick = async () => { try { if (component.command === 'liveServer.start') await runContribution({ extensionId, command: component.command, title: component.label || component.title }); else { const result = await api('/api/extensions/execute', { method: 'POST', body: JSON.stringify({ id: extensionId, command: String(component.command || ''), args: (Array.isArray(component.args) ? component.args : []).map(argument => { const match = typeof argument === 'string' && argument.match(/^\$input\(([a-z0-9_-]{1,40})\)$/i); return match ? (document.getElementById(`atlas-view-input-${match[1]}`)?.value || '') : argument; }) }) }); if (result.result != null) toast(String(result.result).slice(0, 500)); } const current = views().find(view => `${view.extensionId}:${view.id}` === state.activeView); if (current) await loadView(current); } catch (error) { toast(error.message); } }; }
    else if (type === 'list') (Array.isArray(component.items) ? component.items.slice(0, 100) : []).forEach(text => { const li = document.createElement('li'); li.textContent = String(text).slice(0, 1000); element.append(li); });
    else { if (component.title) { const title = document.createElement('b'); title.textContent = String(component.title).slice(0, 200); element.append(title); } if (component.text) { const text = document.createElement('span'); text.textContent = String(component.text).slice(0, 4000); element.append(text); } }
    parent.append(element);
    if (type === 'group' && Array.isArray(component.children)) component.children.slice(0, 100).forEach(child => renderComponent(element, child, extensionId, depth + 1));
  }
  async function install(url, body, label) { try { await api(url, { method: 'POST', body: JSON.stringify(body) }); toast(`Installed ${label}. Review requested permissions and enable it from Installed.`); state.tab = 'installed'; await load(); } catch (error) { toast(error.message); } }
  async function action(url, body, message) { try { await api(url, { method: 'POST', body: JSON.stringify(body) }); toast(message); await load(); window.refreshAIExtensionProviders?.(); } catch (error) { toast(error.message); } }
  button.addEventListener('click', () => setView('extensions'));
  window.renderExtensionManager = () => load().catch(error => { const target = document.getElementById('navContent'); if (target) target.innerHTML = `<div class="atlas-ext-error">${escape(error.message)}</div>`; });
  window.addEventListener('atlas:marketplace-extension-open', event => { state.marketDetail = event.detail.extension; marketDetailContainer = event.detail.container; renderMarketplaceDetail(); });
  window.leaveExtensionManager = () => {};
  window.refreshAIExtensionProviders = async () => { await load().catch(() => {}); document.dispatchEvent(new CustomEvent('atlas:extensions-changed')); };
  load().catch(() => {});
  initMarketplaceSession().catch(() => render());
})();
