(() => {
  const sourceButton = document.getElementById('extensionsBtn');
  if (!sourceButton) return;
  const button = sourceButton.cloneNode(true);
  button.dataset.view = 'extensions';
  sourceButton.replaceWith(button);

  function renderUpcoming() {
    const target = document.getElementById('navContent');
    if (!target) return;
    target.innerHTML = '<section class="extensions-upcoming"><div class="extensions-upcoming-icon" aria-hidden="true">＋</div><h2>Extensions</h2><p>Extension support is upcoming.</p></section>';
  }

  button.addEventListener('click', () => setView('extensions'));
  window.renderExtensionManager = renderUpcoming;
  window.leaveExtensionManager = () => {};
  window.refreshAIExtensionProviders = async () => {};
})();
