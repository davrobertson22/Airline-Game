// site-chrome.mjs
// The ONE copy of the header nav and footer shared by every static page in public/.
//
//   - Generators (generate-aircraft-pages.mjs, generate-devlog-pages.mjs) import NAV / FOOTER.
//   - Hand-written pages carry a pasted copy; `node tools/sync-site-chrome.mjs` rewrites it
//     in every public/*.html, and tools/site-pages-test.mjs fails when one has drifted.
//
// To add a page to the site: write it, add it to GUIDES / ARTICLES below (that puts it in
// the footer), run the sync, then `node tools/stamp-page-dates.mjs` to date it and rebuild
// the sitemap. The homepage's Guides section is hand-written in index.html; the test checks
// that every guide and article here is linked from it.

export const SITE = 'https://www.tailwindsairlinegame.com';

// Game guides: how Tailwinds works and how to play it well.
export const GUIDES = [
  ['how-to-play.html', 'How to Play'],
  ['strategy.html', 'Strategy'],
  ['beginner-mistakes.html', 'Beginner Mistakes'],
  ['route-economics.html', 'Route Economics'],
  ['route-case-study.html', 'Route Case Study'],
  ['hub-strategy.html', 'Hub Strategy'],
  ['fleet-planning.html', 'Fleet Planning'],
  ['demand-and-quality.html', 'Demand &amp; Quality'],
  ['competition-and-alliances.html', 'Competition &amp; Alliances'],
  ['fuel-hedging.html', 'Fuel Hedging'],
  ['on-time-performance.html', 'On-Time Performance'],
  ['aircraft.html', 'Aircraft'],
  ['glossary.html', 'Glossary'],
  ['faq.html', 'FAQ'],
];

// Articles: aviation explained, with the game's data. Readable without playing.
export const ARTICLES = [
  ['regional-jets-explained.html', 'Regional Jets Explained'],
  ['narrow-body-vs-wide-body.html', 'Narrow-Body vs Wide-Body'],
  ['a380-vs-747.html', 'A380 vs 747'],
  ['best-airline-management-games.html', 'Best Airline Games'],
];

const SITE_PAGES = [
  ['devlog.html', 'Devlog'],
  ['about.html', 'About'],
  ['contact.html', 'Contact'],
];

// Community: the Discord shared with Headwinds, and the shared subreddit.
export const DISCORD_URL = 'https://discord.com/invite/B7zP8X3YGm';
export const REDDIT_URL = 'https://www.reddit.com/r/HeadwindsTailwinds/';

// The <style> in NAV: on phones the less-used links step out of the bar
// instead of the menu wrapping onto two or three lines (Dec 2026). It rides
// in the header because that is the one block every page shares.
const a = ([file, label]) => `      <a href="/${file}">${label}</a>`;

export const NAV = `
  <header class="site">
    <style>
      nav.site a.link { white-space: nowrap; }
      @media (max-width: 640px) { nav.site a.link[href="/aircraft.html"], nav.site a.link[href="/devlog.html"], nav.site a.link[href="/faq.html"] { display: none; } }
      @media (max-width: 440px) { nav.site a.link[href="/#guides"] { display: none; } nav.site { gap: 10px; padding-left: 16px; padding-right: 16px; } nav.site a.link { font-size: 0.9rem; } nav.site .brand img { height: 28px !important; } }
    </style>
    <nav class="site">
      <a class="brand" href="/"><img src="/tailwinds-wordmark.svg" alt="Tailwinds" width="90" height="35" style="display:block;height:35px;width:auto;" /></a>
      <a class="link" href="/how-to-play.html">How to Play</a>
      <a class="link" href="/#guides">Guides</a>
      <a class="link" href="/aircraft.html">Aircraft</a>
      <a class="link" href="/devlog.html">Devlog</a>
      <a class="link" href="/faq.html">FAQ</a>
      <a class="link" href="/support.html" style="color:var(--gold-light);border:1px solid var(--gold);border-radius:999px;padding:2px 12px;font-weight:600;">&#9829; Support</a>
      <a class="link" href="/">Play</a>
    </nav>
  </header>`;

export const FOOTER = `
  <footer class="site">
    <div class="footwrap">
      <a href="/?home">Home</a>
${[...GUIDES, ...ARTICLES, ...SITE_PAGES].map(a).join('\n')}
      <a href="${DISCORD_URL}" target="_blank" rel="noopener noreferrer">Discord</a>
      <a href="${REDDIT_URL}" target="_blank" rel="noopener noreferrer">Reddit</a>
      <a href="/support.html" style="font-weight:600;">&#9829; Support Tailwinds</a>
      <a href="/privacy.html">Privacy</a>
      <a href="/terms.html">Terms</a>
      <span style="margin-left:auto;">© Tailwinds — free to play in your browser. Multiplayer: <a href="https://www.headwindsairlinegame.com" target="_blank" rel="noopener noreferrer">Headwinds</a>.</span>
    </div>
    <p class="footcredit" style="max-width:880px;margin:0 auto;padding:0 24px 24px;color:var(--muted);font-size:0.8rem;">Logo Designs and UI Design support by Frederik B.</p>
  </footer>`;

// The same blocks as they sit inside a page (leading newline dropped).
export const NAV_BLOCK = NAV.replace(/^\n/, '');
export const FOOTER_BLOCK = FOOTER.replace(/^\n/, '');

const HEADER_RE = /[ \t]*<header class="site">[\s\S]*?<\/header>/;
const FOOTER_RE = /[ \t]*<footer class="site">[\s\S]*?<\/footer>/;

// Returns the page with the shared nav and footer swapped in. Pages without the
// blocks (the Search Console verification file) come back untouched.
export function applyChrome(html) {
  let out = html;
  if (HEADER_RE.test(out)) out = out.replace(HEADER_RE, () => NAV_BLOCK);
  if (FOOTER_RE.test(out)) out = out.replace(FOOTER_RE, () => FOOTER_BLOCK);
  return out;
}
