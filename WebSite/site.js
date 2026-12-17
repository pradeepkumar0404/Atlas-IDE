const navToggle = document.querySelector('#navToggle');
const siteNav = document.querySelector('#siteNav');
const year = document.querySelector('#year');

if (year) year.textContent = String(new Date().getFullYear());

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

document.querySelectorAll('.feature-card, .language-panel, .download-section').forEach(element => {
  element.classList.add('reveal');
  if (revealObserver) revealObserver.observe(element);
  else element.classList.add('visible');
});
