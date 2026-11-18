// Scratch: screenshot a page through the DevTools protocol, giving WebGL real
// time to draw. The --screenshot flag captures too early for these pages.
//
//   node shot.mjs <url> <out.png> [js to run before the capture]
import { spawn } from 'node:child_process';
import { writeFileSync } from 'node:fs';

const url = process.argv[2];
const outFile = process.argv[3] || 'out/page.png';
const pre = process.argv[4];
const port = 9333;
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));

const chrome = spawn('C:/Program Files/Google/Chrome/Application/chrome.exe', [
  '--headless=new', '--disable-gpu', '--enable-unsafe-swiftshader', '--use-angle=swiftshader',
  `--remote-debugging-port=${port}`, `--user-data-dir=${process.env.TEMP}/cupholder-cdp`,
  '--hide-scrollbars', '--window-size=1440,980', 'about:blank',
], { stdio: 'ignore' });

let target = null;
for (let i = 0; i < 80 && !target; i++) {
  await sleep(250);
  try {
    const list = await (await fetch(`http://127.0.0.1:${port}/json/list`)).json();
    target = list.find((t) => t.type === 'page' && t.webSocketDebuggerUrl);
  } catch { /* not up yet */ }
}
if (!target) {
  chrome.kill();
  throw new Error('no devtools target');
}

const ws = new WebSocket(target.webSocketDebuggerUrl);
const pending = new Map();
let nextId = 0;
const send = (method, params = {}) => new Promise((resolve, reject) => {
  const id = ++nextId;
  pending.set(id, { resolve, reject });
  ws.send(JSON.stringify({ id, method, params }));
});
ws.addEventListener('message', (ev) => {
  const msg = JSON.parse(ev.data);
  const slot = pending.get(msg.id);
  if (!slot) return;
  pending.delete(msg.id);
  if (msg.error) slot.reject(new Error(msg.error.message));
  else slot.resolve(msg.result);
});
await new Promise((r) => ws.addEventListener('open', r));

await send('Page.enable');
await send('Page.navigate', { url });
await sleep(4500);
if (pre) {
  await send('Runtime.evaluate', { expression: pre, awaitPromise: true });
  await sleep(1200);
}
const shot = await send('Page.captureScreenshot', { format: 'png' });
writeFileSync(outFile, Buffer.from(shot.data, 'base64'));
console.log(`wrote ${outFile} (${Math.round(shot.data.length / 1365)} kB)`);
ws.close();
chrome.kill();
