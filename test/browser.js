// Real-browser test with puppeteer-core driving headless Edge:
// loads the game, starts a race via autopilot, verifies state progression,
// HUD, and captures screenshots. Collects all console/page errors.
import puppeteer from 'puppeteer-core';
import { existsSync } from 'node:fs';

const EDGE = 'C:\\Program Files (x86)\\Microsoft\\Edge\\Application\\msedge.exe';
const URL_BASE = 'http://localhost:8383/';
const sleep = (ms) => new Promise(r => setTimeout(r, ms));

let failures = 0;
const check = (cond, msg) => {
  if (!cond) { failures++; console.error('FAIL:', msg); }
  else console.log('ok:', msg);
};

const browser = await puppeteer.launch({
  executablePath: EDGE,
  headless: true,
  args: ['--no-sandbox', '--disable-gpu', '--use-gl=swiftshader', '--window-size=1280,720'],
  defaultViewport: { width: 1280, height: 720 },
});
const page = await browser.newPage();
const errors = [];
page.on('console', m => { if (m.type() === 'error') errors.push('console: ' + m.text()); });
page.on('pageerror', e => errors.push('pageerror: ' + e.message));

// ---- menu ----
await page.goto(URL_BASE, { waitUntil: 'networkidle0', timeout: 30000 });
await sleep(1500);
const title = await page.title();
check(!title.startsWith('ERR'), `page title clean (${title})`);
const menuVisible = await page.$eval('#menu', el => !el.classList.contains('hidden'));
check(menuVisible, 'menu is visible');
await page.screenshot({ path: 'shot_browser_menu.png' });

// ---- start race via the real button ----
await page.click('#startBtn');
await sleep(1000);
let st = await page.evaluate(() => window.__mk.state);
check(st === 'countdown' || st === 'race', `race started (state=${st})`);

// wait through countdown + some racing
await sleep(6000);
st = await page.evaluate(() => window.__mk.state);
check(st === 'race' || st === 'finished', `countdown finished, racing (state=${st})`);

// autopilot: re-enable AI control of the player by reloading with ?auto=1
await page.goto(URL_BASE + '?auto=1', { waitUntil: 'networkidle0', timeout: 30000 });
await sleep(20000); // countdown + ~15s of racing
const snap1 = await page.evaluate(() => ({
  state: window.__mk.state, raceNow: window.__mk.raceNow,
  errors: window.__mk.errors, karts: window.__mk.karts(),
}));
check(!snap1.errors.trim(), `no runtime errors in page (${snap1.errors.trim().slice(0, 200)})`);
check(snap1.state === 'race' || snap1.state === 'finished', `autopilot race running (state=${snap1.state}, t=${snap1.raceNow.toFixed(1)}s)`);
const playerProg1 = snap1.karts.find(k => k.isPlayer)?.prog ?? -1;
check(playerProg1 > 50, `player kart moving along track (progress=${playerProg1})`);
await page.screenshot({ path: 'shot_browser_race.png' });

// let it race longer; progress must keep increasing
await sleep(15000);
const snap2 = await page.evaluate(() => ({
  raceNow: window.__mk.raceNow, karts: window.__mk.karts(),
  errors: window.__mk.errors,
}));
const playerProg2 = snap2.karts.find(k => k.isPlayer)?.prog ?? -1;
check(playerProg2 > playerProg1, `player progress advancing (${playerProg1} -> ${playerProg2})`);
const moving = snap2.karts.filter(k => k.spd > 5).length;
check(moving >= 5, `${moving}/8 karts above 5 m/s`);
const hudLap = await page.$eval('#rankBox .lap', el => el.textContent);
const hudRank = await page.$eval('#rankBox .rank', el => el.textContent);
const hudKmh = await page.$eval('#speedBox .kmh', el => el.textContent);
check(/LAP \d\/3/.test(hudLap), `HUD lap display works (${hudLap})`);
check(/\d(st|nd|rd|th)/.test(hudRank), `HUD rank display works (${hudRank})`);
check(Number(hudKmh) > 0, `HUD speed display works (${hudKmh} km/h)`);
await page.screenshot({ path: 'shot_browser_race2.png' });

// ---- keyboard input test: load fresh, hold accelerate ----
await page.goto(URL_BASE, { waitUntil: 'networkidle0', timeout: 30000 });
await sleep(800);
await page.click('#startBtn');
await sleep(5200); // through countdown
await page.keyboard.down('ArrowUp');
await sleep(2500);
const kb = await page.evaluate(() => {
  const k = window.__mk.karts().find(k => k.isPlayer);
  return { spd: k.spd, prog: k.prog };
});
await page.keyboard.up('ArrowUp');
check(kb.spd > 8, `keyboard accelerate works (speed=${kb.spd} m/s)`);

// errors collected by puppeteer
const realErrors = errors.filter(e => !e.includes('favicon'));
check(realErrors.length === 0, `no console/page errors (${realErrors.slice(0, 3).join(' | ')})`);

await browser.close();
console.log(failures === 0 ? '\nALL BROWSER TESTS PASSED' : `\n${failures} FAILURES`);
process.exit(failures === 0 ? 0 : 1);