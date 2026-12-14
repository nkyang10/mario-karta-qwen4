// Verifies the full race-to-finish flow: autopilot until the player finishes,
// then checks the results overlay appears and is populated.
import puppeteer from 'puppeteer-core';

const EDGE = 'C:\\Program Files (x86)\\Microsoft\\Edge\\Application\\msedge.exe';
const sleep = (ms) => new Promise(r => setTimeout(r, ms));

const browser = await puppeteer.launch({
  executablePath: EDGE, headless: true,
  args: ['--no-sandbox', '--disable-gpu', '--use-gl=swiftshader'],
  defaultViewport: { width: 1280, height: 720 },
});
const page = await browser.newPage();
const errors = [];
page.on('pageerror', e => errors.push(e.message));

await page.goto('http://localhost:8383/?auto=1', { waitUntil: 'networkidle0', timeout: 30000 });

// wait until the player finishes (or 4 min cap)
let finished = false;
for (let i = 0; i < 96; i++) {
  await sleep(2500);
  const s = await page.evaluate(() => ({
    state: window.__mk.state,
    playerFinished: window.__mk.karts().find(k => k.isPlayer)?.finished ?? false,
  }));
  if (s.playerFinished || s.state === 'finished') { finished = true; break; }
}
console.log(finished ? 'ok: player finished the race' : 'FAIL: race did not finish in 240s');

await sleep(3000); // results timer
const resultsVisible = await page.$eval('#results', el => !el.classList.contains('hidden'));
const rows = await page.$$eval('#resultsTable tr', els => els.length);
console.log(resultsVisible ? `ok: results overlay shown (${rows} rows)` : 'FAIL: results not shown');
await page.screenshot({ path: 'shot_browser_results.png' });

// race again button returns to a new race
if (resultsVisible) {
  await page.click('#againBtn');
  await sleep(1500);
  const st = await page.evaluate(() => window.__mk.state);
  console.log(st === 'countdown' || st === 'race' ? 'ok: race again works' : `FAIL: race again (state=${st})`);
}

const realErrors = errors.filter(e => !e.includes('favicon'));
console.log(realErrors.length === 0 ? 'ok: no page errors' : `FAIL: ${realErrors.slice(0, 3).join(' | ')}`);

await browser.close();
process.exit(finished && resultsVisible && realErrors.length === 0 ? 0 : 1);