// Screenshots of the real app in headless Chrome, for checking screens when no browser window is on screen.
// Waits until the place's canvas has drawn (or a time limit), then saves a PNG.
// Run from rara-avis/ against the test build on 127.0.0.1:8833:
//   node tools/app-shot.mjs <url> <out.png> [--width 1280] [--height 1000] [--mobile] [--touch] [--dark] [--eval "js"] [--print "js"] [--scale 2]
// --eval runs in the page after it loads (for example, to fill every spot or open a screen).
import { spawn } from 'node:child_process';
import { existsSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';

const args = process.argv.slice(2);
const opt = (name, fallback) => {
  const i = args.indexOf(`--${name}`);
  return i >= 0 ? args[i + 1] : fallback;
};
const [url, out] = args.filter((a, i) => !a.startsWith('--') && !(i > 0 && args[i - 1].startsWith('--') && !['--mobile', '--touch', '--dark'].includes(args[i - 1])));
const W = Number(opt('width', 1280));
const H = Number(opt('height', 1000));
const scale = Number(opt('scale', 1));
const mobile = args.includes('--mobile');
const chrome = ['C:/Program Files/Google/Chrome/Application/chrome.exe', 'C:/Program Files (x86)/Microsoft/Edge/Application/msedge.exe'].find(existsSync);
const profile = mkdtempSync(join(tmpdir(), 'app-shot-'));
const proc = spawn(chrome, ['--headless=new', '--remote-debugging-port=0', '--no-first-run', '--no-default-browser-check', '--disable-gpu', '--hide-scrollbars',
  '--disable-extensions', '--disable-sync', `--user-data-dir=${profile}`, 'about:blank'], { stdio: ['ignore', 'ignore', 'pipe'] });
let err = '';
proc.stderr.on('data', (d) => { err = (err + d).slice(-4000); });
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
let wsUrl = null;
for (let i = 0; i < 300 && !wsUrl; i += 1) {
  const m = err.match(/DevTools listening on (ws:\/\/\S+)/);
  if (m) wsUrl = m[1];
  else {
    try {
      const [port, path] = readFileSync(join(profile, 'DevToolsActivePort'), 'utf8').trim().split('\n');
      if (port && path) wsUrl = `ws://127.0.0.1:${port.trim()}${path.trim()}`;
    } catch {}
  }
  if (!wsUrl) await sleep(100);
}
const ws = new WebSocket(wsUrl);
await new Promise((r) => ws.addEventListener('open', r, { once: true }));
let seq = 0;
const pending = new Map();
const listeners = [];
ws.addEventListener('message', (ev) => {
  const msg = JSON.parse(ev.data);
  if (msg.id && pending.has(msg.id)) {
    const { res, rej } = pending.get(msg.id);
    pending.delete(msg.id);
    if (msg.error) rej(new Error(msg.error.message));
    else res(msg.result);
  } else listeners.forEach((l) => l(msg));
});
const send = (method, params = {}, sessionId) => new Promise((res, rej) => {
  const id = (seq += 1);
  pending.set(id, { res, rej });
  ws.send(JSON.stringify({ id, method, params, sessionId }));
});
const { targetId } = await send('Target.createTarget', { url: 'about:blank' });
const { sessionId: S } = await send('Target.attachToTarget', { targetId, flatten: true });
const cmd = (m, p) => send(m, p, S);
await cmd('Page.enable');
await cmd('Runtime.enable');
await cmd('Emulation.setDeviceMetricsOverride', { width: W, height: H, deviceScaleFactor: scale, mobile });
// --touch: a finger instead of a mouse, so the page shows what it shows on a phone. --dark: the dark colors.
if (args.includes('--touch')) await cmd('Emulation.setTouchEmulationEnabled', { enabled: true, maxTouchPoints: 5 });
if (args.includes('--dark')) await cmd('Emulation.setEmulatedMedia', { features: [{ name: 'prefers-color-scheme', value: 'dark' }] });
const logs = [];
listeners.push((m) => {
  if (m.method === 'Runtime.exceptionThrown') logs.push(`exception: ${m.params.exceptionDetails.text} ${m.params.exceptionDetails.exception?.description || ''}`);
  if (m.method === 'Runtime.consoleAPICalled' && m.params.type === 'error') logs.push(`console.error: ${m.params.args.map((a) => a.value || a.description).join(' ')}`);
});
await cmd('Page.navigate', { url });
const evaluate = async (expression) => {
  const r = await cmd('Runtime.evaluate', { expression, returnByValue: true, awaitPromise: true });
  if (r.exceptionDetails) throw new Error(r.exceptionDetails.text);
  return r.result.value;
};
// Wait for the app to draw its screen.
for (let i = 0; i < 60; i += 1) {
  await sleep(250);
  try {
    if (await evaluate('Boolean(document.querySelector("main") && document.querySelector("main").innerText.trim().length > 0)')) break;
  } catch {}
}
if (opt('eval')) {
  await evaluate(`(async () => { ${opt('eval')} })()`);
  await sleep(500);
}
// Wait until a place canvas has painted something, if there is one.
for (let i = 0; i < 40; i += 1) {
  const painted = await evaluate(`(() => {
    const c = document.querySelector('.place-canvas canvas');
    if (!c) return true;
    const x = c.getContext('2d');
    const d = x.getImageData(0, 0, c.width, c.height).data;
    let n = 0;
    for (let k = 3; k < d.length; k += 4 * 97) if (d[k] > 0) n += 1;
    return n > 200;
  })()`).catch(() => false);
  if (painted) break;
  await sleep(250);
}
await sleep(1500); // pictures that arrive late, and the drop animation
// --print "js expression": prints its value (as JSON) after the page has drawn, for checking what it shows.
if (opt('print')) console.log(JSON.stringify(await evaluate(`(async () => (${opt('print')}))()`).catch((e) => `error: ${e.message}`)));
const shot = await cmd('Page.captureScreenshot', { format: 'png' });
writeFileSync(out, Buffer.from(shot.data, 'base64'));
console.log(`saved ${out}${logs.length ? `\n${logs.join('\n')}` : ''}`);
try { await Promise.race([send('Browser.close'), sleep(1500)]); } catch {}
await sleep(1000);
try { proc.kill(); } catch {}
try { rmSync(profile, { recursive: true, force: true }); } catch {}
process.exit(0);
