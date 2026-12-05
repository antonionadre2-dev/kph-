import {spawn} from 'node:child_process';
import {existsSync} from 'node:fs';
import {mkdtemp, rm} from 'node:fs/promises';
import os from 'node:os';
import path from 'node:path';

/** Isolated local Chrome; no installed automation library or personal browser profile. */
export async function startChrome({lowMemory = false} = {}) {
  const binary = [process.env.CHROME_BIN,
    '/Applications/Google Chrome.app/Contents/MacOS/Google Chrome',
    '/usr/bin/google-chrome', '/usr/bin/chromium', '/usr/bin/chromium-browser',
  ].find(candidate => candidate && existsSync(candidate));
  if (!binary || typeof WebSocket !== 'function') throw Error('This browser regression test requires Node 22+ and Chrome (or CHROME_BIN).');
  const profile = await mkdtemp(path.join(os.tmpdir(), 'kraken-calculator-cdp-'));
  const child = spawn(binary, ['--headless=new', '--disable-gpu', '--no-sandbox', '--no-first-run',
    '--no-default-browser-check', '--disable-background-networking', '--disable-component-update',
    '--disable-sync', '--disable-extensions', '--metrics-recording-only', '--remote-debugging-port=0',
    ...(lowMemory ? ['--disk-cache-size=1048576', '--media-cache-size=1048576',
      '--disable-breakpad', '--disable-crash-reporter', '--renderer-process-limit=1',
      '--js-flags=--max-old-space-size=192'] : []),
    `--user-data-dir=${profile}`, 'about:blank'], {stdio:['ignore', 'ignore', 'pipe']});
  let ws;
  const pending = new Map();
  const listeners = new Map();
  let serial = 0, session;
  const closed = new Promise(resolve => child.once('exit', resolve));
  async function cleanup() {
    try { if (ws?.readyState === WebSocket.OPEN) await send('Browser.close', {}, false); } catch {}
    child.kill('SIGTERM');
    await Promise.race([closed, new Promise(resolve => setTimeout(resolve, 1500))]);
    if (child.exitCode === null) child.kill('SIGKILL');
    ws?.close();
    for (const entry of pending.values()) {clearTimeout(entry.timer); entry.reject(Error('Browser closed'));}
    pending.clear();
    await rm(profile, {recursive:true, force:true, maxRetries:3}).catch(() => {});
  }
  function send(method, params = {}, inPage = true) {
    const id = ++serial;
    return new Promise((resolve, reject) => {
      const timer = setTimeout(() => {pending.delete(id); reject(Error(`Chrome timeout: ${method}`));}, 15000);
      pending.set(id, {resolve, reject, timer});
      ws.send(JSON.stringify({id, method, params, ...(inPage && session ? {sessionId:session} : {})}));
    });
  }
  try {
    const endpoint = await new Promise((resolve, reject) => {
      let output = '';
      const timer = setTimeout(() => reject(Error('Chrome did not open its isolated debugging endpoint')), 15000);
      child.once('error', error => {clearTimeout(timer); reject(error);});
      child.once('exit', code => {clearTimeout(timer); reject(Error(`Chrome exited before startup: ${code}`));});
      child.stderr.on('data', bytes => {
        output += bytes.toString();
        const match = output.match(/DevTools listening on (ws:\/\/127\.0\.0\.1:[^\s]+)/);
        if (match) {clearTimeout(timer); resolve(match[1]);}
      });
    });
    ws = new WebSocket(endpoint);
    ws.addEventListener('close', () => {
      for (const entry of pending.values()) {clearTimeout(entry.timer); entry.reject(Error('Chrome connection closed'));}
      pending.clear();
    });
    ws.addEventListener('message', event => {
      const message = JSON.parse(String(event.data));
      if (message.id) {
        const entry = pending.get(message.id);
        if (!entry) return;
        clearTimeout(entry.timer); pending.delete(message.id);
        if (message.error) entry.reject(Error(`${message.error.message}`)); else entry.resolve(message.result || {});
      } else for (const listener of listeners.get(message.method) || []) listener(message.params, message.sessionId);
    });
    await new Promise((resolve, reject) => {ws.addEventListener('open', resolve, {once:true}); ws.addEventListener('error', reject, {once:true});});
    const {targetId} = await send('Target.createTarget', {url:'about:blank'}, false);
    session = (await send('Target.attachToTarget', {targetId, flatten:true}, false)).sessionId;
    await send('Page.enable'); await send('Runtime.enable');
    async function evaluate(expression) {
      const result = await send('Runtime.evaluate', {expression, awaitPromise:true, returnByValue:true, userGesture:true});
      if (result.exceptionDetails) throw Error(result.exceptionDetails.exception?.description || result.exceptionDetails.text);
      return result.result?.value;
    }
    async function waitFor(expression, timeout = 10000) {
      const deadline = Date.now() + timeout;
      do {
        if (await evaluate(expression)) return;
        await new Promise(resolve => setTimeout(resolve, 30));
      } while (Date.now() < deadline);
      throw Error(`Browser condition did not become true: ${expression}`);
    }
    return {send, evaluate, waitFor, close:cleanup, profileDirectory:profile,
      on(method, callback) {const list = listeners.get(method) || []; list.push(callback); listeners.set(method,list);},
      async viewport(width,height) {await send('Emulation.setDeviceMetricsOverride',{width,height,deviceScaleFactor:1,mobile:width<768});},
      async screenshot() {return Buffer.from((await send('Page.captureScreenshot',{format:'png',fromSurface:true,captureBeyondViewport:false})).data,'base64');},
    };
  } catch (error) {await cleanup(); throw error;}
}
