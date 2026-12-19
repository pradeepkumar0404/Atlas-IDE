import { marked } from './assets/marked.esm.js';
import DOMPurify from './assets/purify.es.mjs';

const sections = [
  { title: 'Start here', docs: ['README', 'quickstart-beginner', 'getting-started', 'creating-an-extension', 'tutorials/first-extension', 'tutorials/package-local-extension'] },
  { title: 'Build and ship', docs: ['extension-cli', 'local-development', 'testing', 'package-format', 'lifecycle', 'compatibility'] },
  { title: 'Architecture and safety', docs: ['architecture', 'extension-manifest', 'contribution-points', 'permissions', 'security-api', 'future-marketplace-integration'] },
  { title: 'API reference', docs: ['api-reference', 'sdk-reference', 'commands-api', 'ui-api', 'sidebar-api', 'editor-api', 'workspace-api', 'filesystem-api', 'terminal-api', 'storage-api', 'settings-api', 'events-api', 'language-api', 'lsp-api', 'dap-api', 'debugger-api', 'git-api', 'ai-api'] },
  { title: 'Examples', docs: ['examples/README'] },
];

const entries = sections.flatMap(section => section.docs.map(id => ({
  id,
  path: id === 'README' ? 'README.md' : `${id}.md`,
  section: section.title,
})));
const entryById = new Map(entries.map(entry => [entry.id, entry]));
const docIndex = document.querySelector('#doc-index');
const docContent = document.querySelector('#doc-content');
const docSearch = document.querySelector('#doc-search');
const docCount = document.querySelector('#doc-count');
const docBreadcrumb = document.querySelector('#doc-breadcrumb');
const docToc = document.querySelector('#doc-toc');
const pagination = document.querySelector('#doc-pagination');
const docsById = new Map();
const docBase = new URL('./docs/extensions/', window.location.href);

function titleFromMarkdown(markdown, id) {
  const heading = markdown.match(/^#\s+(.+)$/m);
  if (heading) return heading[1].replace(/`/g, '');
  return id.split('/').at(-1).replace(/-/g, ' ');
}

function synopsisFromMarkdown(markdown) {
  return markdown
    .replace(/^---[\s\S]*?---\s*/m, '')
    .split(/\n\s*\n/)
    .map(block => block.trim())
    .find(block => block && !block.startsWith('#') && !block.startsWith('|') && !block.startsWith('```'))
    ?.replace(/\[([^\]]+)\]\([^)]+\)/g, '$1')
    .replace(/[`*_>#]/g, '')
    .slice(0, 180) || 'Atlas IDE extension platform documentation.';
}

async function loadDocumentation() {
  await Promise.all(entries.map(async entry => {
    const response = await fetch(new URL(entry.path, docBase));
    if (!response.ok) throw new Error(`Could not load ${entry.path} (${response.status})`);
    const markdown = await response.text();
    docsById.set(entry.id, {
      ...entry,
      markdown,
      title: titleFromMarkdown(markdown, entry.id),
      synopsis: synopsisFromMarkdown(markdown),
      searchText: markdown.replace(/[`*_>#|\[\]()]/g, ' ').toLowerCase(),
    });
  }));

  renderIndex();
  const requested = new URLSearchParams(location.search).get('doc') || 'README';
  renderDocument(entryById.has(requested) ? requested : 'README', false);
}

function renderIndex(filter = '') {
  const query = filter.trim().toLowerCase();
  docIndex.replaceChildren();
  for (const section of sections) {
    const matches = section.docs
      .map(id => docsById.get(id))
      .filter(doc => doc && (!query || doc.title.toLowerCase().includes(query) || doc.searchText.includes(query)));
    if (!matches.length) continue;

    const group = document.createElement('section');
    group.className = 'doc-nav-group';
    const heading = document.createElement('h2');
    heading.textContent = section.title;
    group.append(heading);
    for (const doc of matches) {
      const button = document.createElement('button');
      button.type = 'button';
      button.className = 'doc-nav-item';
      button.dataset.docId = doc.id;
      button.textContent = doc.title;
      button.addEventListener('click', () => renderDocument(doc.id, true));
      group.append(button);
    }
    docIndex.append(group);
  }
  if (!docIndex.children.length) {
    const empty = document.createElement('p');
    empty.className = 'doc-empty';
    empty.textContent = 'No documentation matches that search.';
    docIndex.append(empty);
  }
}

function routeMarkdownLinks(doc) {
  const prefix = '/docs/extensions/';
  docContent.querySelectorAll('a[href]').forEach(link => {
    const rawHref = link.getAttribute('href');
    if (!rawHref || rawHref.startsWith('mailto:')) return;
    if (rawHref.startsWith('#')) return;

    let target;
    try {
      target = new URL(rawHref, new URL(doc.path, docBase));
    } catch {
      link.removeAttribute('href');
      return;
    }

    if (/github\.com/i.test(target.hostname)) {
      const documentationPath = target.pathname.match(/\/docs\/extensions\/(.+\.md)$/i);
      if (documentationPath) {
        const id = decodeURIComponent(documentationPath[1]).replace(/\.md$/i, '');
        if (entryById.has(id)) {
          link.href = `./extensions.html?doc=${encodeURIComponent(id)}${target.hash}`;
          return;
        }
      }
      link.href = 'https://atlas-ide.pages.dev/';
      link.removeAttribute('target');
      return;
    }

    if (target.origin !== location.origin) {
      link.target = '_blank';
      link.rel = 'noopener noreferrer';
      return;
    }

    if (target.pathname.startsWith(prefix) && target.pathname.endsWith('.md')) {
      const id = decodeURIComponent(target.pathname.slice(prefix.length)).replace(/\.md$/i, '');
      if (entryById.has(id)) {
        link.href = `./extensions.html?doc=${encodeURIComponent(id)}${target.hash}`;
        link.addEventListener('click', event => {
          event.preventDefault();
          renderDocument(id, true, target.hash);
        });
        return;
      }
    }

    link.href = `${target.pathname}${target.search}${target.hash}`;
    if (target.pathname.startsWith(prefix)) link.target = '_blank';
  });
}

function renderToc() {
  docToc.replaceChildren();
  const headings = [...docContent.querySelectorAll('h2, h3')];
  for (const heading of headings) {
    if (!heading.id) continue;
    const link = document.createElement('a');
    link.href = `#${heading.id}`;
    link.textContent = heading.textContent;
    if (heading.tagName === 'H3') link.className = 'doc-toc-sub';
    link.addEventListener('click', event => {
      event.preventDefault();
      heading.scrollIntoView({ behavior: matchMedia('(prefers-reduced-motion: reduce)').matches ? 'auto' : 'smooth' });
      history.replaceState(null, '', `?doc=${encodeURIComponent(currentDocId)}#${heading.id}`);
    });
    docToc.append(link);
  }
}

let currentDocId = 'README';
function renderPagination(index) {
  pagination.replaceChildren();
  const previous = entries[index - 1];
  const next = entries[index + 1];
  for (const [entry, label] of [[previous, 'Previous'], [next, 'Next']]) {
    if (!entry) {
      const spacer = document.createElement('span');
      pagination.append(spacer);
      continue;
    }
    const doc = docsById.get(entry.id);
    const button = document.createElement('button');
    button.type = 'button';
    button.className = `doc-page-link doc-${label.toLowerCase()}`;
    const kicker = document.createElement('small');
    kicker.textContent = label;
    const title = document.createElement('b');
    title.textContent = doc.title;
    button.append(kicker, title);
    button.addEventListener('click', () => renderDocument(entry.id, true));
    pagination.append(button);
  }
}

function addCopyButtons() {
  docContent.querySelectorAll('pre').forEach(pre => {
    const wrapper = document.createElement('div');
    wrapper.className = 'doc-code-block';
    pre.parentNode.insertBefore(wrapper, pre);
    wrapper.append(pre);
    const button = document.createElement('button');
    button.type = 'button';
    button.className = 'doc-copy-button';
    button.textContent = 'Copy';
    button.addEventListener('click', async () => {
      try {
        await navigator.clipboard.writeText(pre.innerText);
        button.textContent = 'Copied';
        setTimeout(() => { button.textContent = 'Copy'; }, 1300);
      } catch {
        button.textContent = 'Select code';
      }
    });
    wrapper.append(button);
  });
}

function renderDocument(id, pushHistory = false, targetHash = '') {
  const doc = docsById.get(id);
  if (!doc) return;
  currentDocId = id;
  const index = entries.findIndex(entry => entry.id === id);
  const safeHtml = DOMPurify.sanitize(marked.parse(doc.markdown, { gfm: true, breaks: false }));
  docContent.innerHTML = safeHtml;
  docContent.querySelectorAll('h1, h2, h3, h4').forEach((heading, headingIndex) => {
    if (!heading.id) heading.id = `section-${headingIndex + 1}`;
  });
  routeMarkdownLinks(doc);
  addCopyButtons();
  renderToc();
  renderPagination(index);

  docBreadcrumb.textContent = `Atlas IDE / Extensions / ${doc.section}`;
  docCount.textContent = `${index + 1} of ${entries.length} guides`;
  document.title = `${doc.title} — Atlas IDE Extensions`;
  document.querySelectorAll('.doc-nav-item').forEach(item => {
    item.classList.toggle('active', item.dataset.docId === id);
    if (item.dataset.docId === id) item.setAttribute('aria-current', 'page');
    else item.removeAttribute('aria-current');
  });

  if (pushHistory) history.pushState(null, '', `?doc=${encodeURIComponent(id)}${targetHash}`);
  else if (location.search !== `?doc=${encodeURIComponent(id)}` && !location.search) {
    history.replaceState(null, '', `?doc=${encodeURIComponent(id)}`);
  }
  if (targetHash) {
    requestAnimationFrame(() => docContent.querySelector(decodeURIComponent(targetHash))?.scrollIntoView());
  } else if (pushHistory) {
    document.querySelector('.doc-reader-top').scrollIntoView({ block: 'start' });
  }
}

docSearch.addEventListener('input', () => renderIndex(docSearch.value));
window.addEventListener('popstate', () => {
  const id = new URLSearchParams(location.search).get('doc') || 'README';
  if (entryById.has(id)) renderDocument(id, false, location.hash);
});

loadDocumentation().catch(error => {
  docIndex.innerHTML = '<p class="doc-error">The documentation could not be loaded. Refresh this page and try again.</p>';
  docContent.innerHTML = `<div class="docs-callout"><strong>Documentation unavailable</strong><p>${DOMPurify.sanitize(error.message)}</p></div>`;
  docCount.textContent = 'Load error';
});
