// Verifies the GitHub Pages deployment: the public URL must boot the game
// with zero errors and render the menu.
import puppeteer from 'puppeteer-core';

const EDGE = 'C:\\Program Files (x86)\\Microsoft\\Edge\\Application\\msedge.exe';
const URL = 'https://nkyang10.github.io/mario-karta-qwen4/';
const sleep = (ms) => new Promise(r => setTimeout(r, ms));

const browser = await puppeteer.launch({
  executablePath: EDGE, headless: true,
  args: ['--no-sandbox', '--disable-gpu', '--use-gl=swiftshader'],
  defaultViewport: { width: 1280, height: 720 },
});
const page = await browser.newPage();
const errors = [];
page.on('pageerror', e => errors.push(e.message));
page.on('console', m => { if (m.type() === 'error') errors.push(m.text()); });

await page.goto(URL, { waitUntil: 'networkidle0', timeout: 45000 });
await sleep(2000);
const title = await page.title();
const menuVisible = await page.$eval('#menu', el => !el.classList.contains('hidden'));
const canvasOk = await page.$eval('#game canvas', el => el.width > 0);
await page.screenshot({ path: 'shot_public.png' });

// start a race on the public deployment and let it run a few seconds
await page.click('#startBtn');
await sleep(8000);
const st = await page.evaluate(() => window.__mk ? window.__mk.state : 'no-hook');

let failures = 0;
const check = (c, m) => { console.log((c ? 'ok: ' : 'FAIL: ') + m); if (!c) failures++; };
check(!title.startsWith('ERR'), `public page loads (${title})`);
check(menuVisible, 'menu renders on public URL');
check(canvasOk, 'WebGL canvas initialized on public URL');
check(st === 'race' || st === 'countdown', `race boots on public URL (state=${st})`);
const realErrors = errors.filter(e => !e.includes('favicon'));
check(realErrors.length === 0, `no errors on public URL (${realErrors.slice(0, 2).join(' | ')})`);

await browser.close();
process.exit(failures ? 1 : 0);