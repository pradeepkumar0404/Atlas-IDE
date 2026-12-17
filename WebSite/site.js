const navToggle = document.querySelector('#navToggle');
const siteNav = document.querySelector('#siteNav');
const year = document.querySelector('#year');
const linuxDialog = document.querySelector('#linux-download-dialog');
const linuxDistro = document.querySelector('#linux-distro');
const linuxResult = document.querySelector('#linux-download-result');

if (year) year.textContent = String(new Date().getFullYear());

document.querySelectorAll('[data-linux-picker]').forEach(link => {
  link.addEventListener('click', event => {
    if (!linuxDialog?.showModal) return;
    event.preventDefault();
    linuxDialog.showModal();
  });
});

linuxDialog?.querySelector('[data-close-dialog]')?.addEventListener('click', () => linuxDialog.close());
linuxDialog?.addEventListener('click', event => {
  if (event.target === linuxDialog) linuxDialog.close();
});

const linuxPackages = {
  debian: {
    title: 'Ubuntu / Debian package',
    file: 'Atlas-IDE-2.0.0-linux-amd64.deb',
    copy: 'Download the .deb package, then open it or install it with APT.',
    command: 'sudo apt install ./Atlas-IDE-2.0.0-linux-amd64.deb',
    url: 'https://github.com/pradeepkumar0404/Atlas-IDE/releases/download/v2.0.0/Atlas-IDE-2.0.0-linux-amd64.deb',
  },
  fedora: {
    title: 'Fedora / RHEL package',
    file: 'Atlas-IDE-2.0.0-linux-x86_64.rpm',
    copy: 'Download the .rpm package, then install it with DNF.',
    command: 'sudo dnf install ./Atlas-IDE-2.0.0-linux-x86_64.rpm',
    url: 'https://github.com/pradeepkumar0404/Atlas-IDE/releases/download/v2.0.0/Atlas-IDE-2.0.0-linux-x86_64.rpm',
  },
  arch: {
    title: 'Arch Linux package',
    file: 'Atlas-IDE-2.0.0-linux-x86_64.pacman',
    copy: 'Download the package, then install it with pacman.',
    command: 'sudo pacman -U ./Atlas-IDE-2.0.0-linux-x86_64.pacman',
    url: 'https://github.com/pradeepkumar0404/Atlas-IDE/releases/download/v2.0.0/Atlas-IDE-2.0.0-linux-x86_64.pacman',
  },
  appimage: {
    title: 'Portable Linux AppImage',
    file: 'Atlas-IDE-2.0.0-linux-x86_64.AppImage',
    copy: 'AppImage works across many Linux distributions. Make it executable, then open it.',
    command: 'chmod +x Atlas-IDE-2.0.0-linux-x86_64.AppImage',
    url: 'https://github.com/pradeepkumar0404/Atlas-IDE/releases/download/v2.0.0/Atlas-IDE-2.0.0-linux-x86_64.AppImage',
  },
};

linuxDistro?.addEventListener('change', () => {
  const pkg = linuxPackages[linuxDistro.value];
  if (!pkg || !linuxResult) return;
  document.querySelector('#linux-result-title').textContent = pkg.title;
  document.querySelector('#linux-result-copy').textContent = pkg.copy;
  document.querySelector('#linux-install-command').textContent = pkg.command;
  const button = document.querySelector('#linux-download-button');
  button.href = pkg.url;
  button.setAttribute('download', pkg.file);
  button.querySelector('span').textContent = `Download ${pkg.file}`;
  linuxResult.hidden = false;
  linuxResult.classList.remove('result-enter');
  requestAnimationFrame(() => linuxResult.classList.add('result-enter'));
});

navToggle?.addEventListener('click', () => {
  const open = navToggle.getAttribute('aria-expanded') !== 'true';
  navToggle.setAttribute('aria-expanded', String(open));
  navToggle.setAttribute('aria-label', open ? 'Close navigation' : 'Open navigation');
  siteNav?.classList.toggle('open', open);
});

siteNav?.querySelectorAll('a').forEach(link => link.addEventListener('click', () => {
  navToggle?.setAttribute('aria-expanded', 'false');
  navToggle?.setAttribute('aria-label', 'Open navigation');
  siteNav.classList.remove('open');
}));

const platform = `${navigator.userAgentData?.platform || navigator.platform || ''} ${navigator.userAgent || ''}`.toLowerCase();
const preferredPlatform = /win/.test(platform) ? 'windows' : /linux|x11/.test(platform) ? 'linux' : '';
if (preferredPlatform) {
  document.querySelectorAll(`[data-platform="${preferredPlatform}"]`).forEach(link => link.classList.add('recommended'));
  const heroButtons = [...document.querySelectorAll('.hero-actions .button')];
  heroButtons.forEach(link => {
    const recommended = link.dataset.platform === preferredPlatform;
    link.classList.toggle('button-primary', recommended);
    link.classList.toggle('button-secondary', !recommended);
  });
}

const revealObserver = 'IntersectionObserver' in window
  ? new IntersectionObserver(entries => entries.forEach(entry => {
      if (!entry.isIntersecting) return;
      entry.target.classList.add('visible');
      revealObserver.unobserve(entry.target);
    }), { threshold: 0.12 })
  : null;

document.querySelectorAll('.feature-card, .language-panel, .download-section, .gallery-item, .workflow-grid article, .section-heading').forEach(element => {
  element.classList.add('reveal');
  if (revealObserver) revealObserver.observe(element);
  else element.classList.add('visible');
});

if (matchMedia('(pointer: fine)').matches && !matchMedia('(prefers-reduced-motion: reduce)').matches) {
  document.querySelectorAll('.shot-frame, .feature-card, .workflow-grid article').forEach(card => {
    card.addEventListener('pointermove', event => {
      const bounds = card.getBoundingClientRect();
      const x = (event.clientX - bounds.left) / bounds.width - 0.5;
      const y = (event.clientY - bounds.top) / bounds.height - 0.5;
      card.style.setProperty('--tilt-x', `${(-y * 2.5).toFixed(2)}deg`);
      card.style.setProperty('--tilt-y', `${(x * 3).toFixed(2)}deg`);
    });
    card.addEventListener('pointerleave', () => {
      card.style.setProperty('--tilt-x', '0deg');
      card.style.setProperty('--tilt-y', '0deg');
    });
  });
}
