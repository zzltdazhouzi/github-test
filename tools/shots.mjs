// 从正常游戏入口进入，按剧情推进逐段截图，输出到 docs/shots/。
// 用法：node tools/serve.js 8000 && node tools/shots.mjs
import { spawn } from 'node:child_process';
import { existsSync, mkdirSync, mkdtempSync, readFileSync, realpathSync, rmSync, writeFileSync } from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const root = fileURLToPath(new URL('../', import.meta.url));
const origin = process.env.NS_VERIFY_ORIGIN || 'http://127.0.0.1:8000';
const outDir = path.join(root, 'docs', 'shots');
const delay = ms => new Promise(resolve => setTimeout(resolve, ms));

async function eventually(action, description, timeout = 30000, interval = 100) {
  const until = Date.now() + timeout;
  while (Date.now() < until) {
    const result = await action();
    if (result) return result;
    await delay(interval);
  }
  throw new Error('Timed out: ' + description);
}

const browser = [process.env.NS_VERIFY_BROWSER,
  'C:/Program Files/Google/Chrome/Application/chrome.exe',
  'C:/Program Files (x86)/Microsoft/Edge/Application/msedge.exe'].find(candidate => candidate && existsSync(candidate));
if (!browser) throw new Error('Set NS_VERIFY_BROWSER to a Chromium executable');

mkdirSync(outDir, { recursive: true });
const tempRoot = realpathSync(os.tmpdir());
const profile = realpathSync(mkdtempSync(path.join(tempRoot, 'nightshift-shots-')));
const child = spawn(browser, ['--headless=new', '--enable-unsafe-swiftshader', '--disable-extensions',
  '--disable-background-networking', '--disable-renderer-backgrounding', '--disable-background-timer-throttling',
  '--disable-backgrounding-occluded-windows', '--no-first-run', '--remote-debugging-port=0',
  '--window-size=1280,720', `--user-data-dir=${profile}`, 'about:blank'], { stdio: 'ignore' });
const onExit = new Promise(resolve => child.once('exit', resolve));

try {
  const portFile = path.join(profile, 'DevToolsActivePort');
  const port = await eventually(() => existsSync(portFile) && readFileSync(portFile, 'utf8').split('\n')[0].trim(), 'Chromium DevTools');
  const devtools = `http://127.0.0.1:${port}`;
  const tabs = await fetch(devtools + '/json/list').then(response => response.json());
  const tab = tabs.find(entry => entry.type === 'page' && entry.url === 'about:blank');

  const socket = new WebSocket(tab.webSocketDebuggerUrl);
  await new Promise((resolve, reject) => {
    socket.addEventListener('open', resolve, { once: true });
    socket.addEventListener('error', reject, { once: true });
  });
  let serial = 0;
  const pending = new Map();
  socket.addEventListener('message', event => {
    const message = JSON.parse(event.data);
    if (!pending.has(message.id)) return;
    const { resolve, reject, timer } = pending.get(message.id);
    pending.delete(message.id);
    clearTimeout(timer);
    if (message.error) reject(new Error(message.error.message));
    else resolve(message.result);
  });
  const command = (method, params = {}) => new Promise((resolve, reject) => {
    const id = ++serial;
    const timer = setTimeout(() => { pending.delete(id); reject(new Error('Timed out: ' + method)); }, 30000);
    pending.set(id, { resolve, reject, timer });
    socket.send(JSON.stringify({ id, method, params }));
  });
  const evaluate = async expression => {
    const response = await command('Runtime.evaluate', { expression, returnByValue: true, awaitPromise: true });
    if (response.exceptionDetails) throw new Error(JSON.stringify(response.exceptionDetails));
    return response.result.value;
  };
  const key = (code, down) => command('Input.dispatchKeyEvent', { type: down ? 'rawKeyDown' : 'keyUp', code });
  const press = async code => { await key(code, true); await key(code, false); };
  const click = async selector => {
    const { x, y } = await evaluate(`(() => {
      const rect = document.querySelector(${JSON.stringify(selector)}).getBoundingClientRect();
      return { x: rect.x + rect.width / 2, y: rect.y + rect.height / 2 };
    })()`);
    await command('Input.dispatchMouseEvent', { type: 'mousePressed', button: 'left', clickCount: 1, x, y });
    await command('Input.dispatchMouseEvent', { type: 'mouseReleased', button: 'left', clickCount: 1, x, y });
  };
  /* 无头浏览器会随时丢指针锁定，游戏按设计随之暂停；截图前先把它救回来，免得把暂停面板拍进去。 */
  const unpause = async () => {
    for (let i = 0; i < 8 && await evaluate('NS.debug.G.paused'); i++) {
      await click('#resumebtn');
      await delay(250);
    }
  };
  /* 截图流程全程挨打：补满血再拍，免得拍到一半被打死（死亡后 update 不再推进，后面的段落全废）。 */
  const heal = () => evaluate('NS.debug.healPlayer(100); void 0');
  /* 脚本是用 advance() 快进的，事件会在同一瞬间堆出真人看不到的提示堆；拍之前把上一段剩下的清掉。 */
  const clearToasts = () => evaluate(`(() => { const box = document.querySelector('#toasts');
    if (box) while (box.firstChild) box.removeChild(box.firstChild); return true; })()`);
  const shoot = async name => {
    await heal();
    await clearToasts();
    await unpause();
    await delay(700);                                   // 等两帧渲染稳定
    const { data } = await command('Page.captureScreenshot', { format: 'jpeg', quality: 82 });
    writeFileSync(path.join(outDir, name + '.jpg'), Buffer.from(data, 'base64'));
    console.log('shot', name);
  };

  await command('Runtime.enable');
  await command('Page.navigate', { url: new URL('/', origin).href });
  await eventually(() => evaluate('Boolean(window.NS?.debug)'), 'game scripts', 45000);
  await shoot('r2_1_lobby');

  await click('[data-mode=story]');
  await click('#gobtn');
  await press('KeyE');
  await eventually(() => evaluate('NS.modes.isActive()'), 'story starts');
  /* 巡场拍照：不触发猎杀也不被抓，画面里只留下这一段本来该有的东西。 */
  await evaluate('NS.debug.noHunt(true); NS.debug.noCatch(true); void 0');
  await unpause();
  await evaluate('NS.debug.advance(38); void 0');        // 让开场导演排完前几段
  await shoot('r2_2_opening_director');

  await heal();
  await unpause();
  await evaluate('NS.debug.startChase(); NS.debug.advance(3); void 0');
  await eventually(() => evaluate('NS.modes.state().act === 2'), 'Act 2');
  await evaluate('Object.assign(NS.debug.P, { x: -1, z: 3, yaw: Math.PI / 2, pitch: -0.06 }); NS.debug.advance(0.2); void 0');
  await shoot('r2_3_act2_dim_lights');

  await heal();
  await unpause();
  await evaluate('NS.debug.giveShotgun(); Object.assign(NS.debug.P, { x: -1, z: 3, yaw: Math.PI / 2, pitch: -0.13 }); NS.debug.advance(2); void 0');
  await shoot('r2_4_armed');

  await heal();
  await unpause();
  await evaluate('NS.debug.startBoss(); NS.debug.advance(2); void 0');
  await eventually(() => evaluate('NS.modes.state().boss.on'), 'Boss');
  /* 在老板周围找一个不撞东西、且到老板之间没有遮挡的站位，正对着他拍 */
  await evaluate(`(() => {
    const c = NS.npc.get('clown'), D = NS.debug, P = D.P;
    if (!c) return;
    let best = null;
    for (let r = 5.5; r <= 8 && !best; r += 0.5) {
      for (let i = 0; i < 24 && !best; i++) {
        const a = i / 24 * Math.PI * 2, x = c.x + Math.cos(a) * r, z = c.z + Math.sin(a) * r;
        if (D.collides(x, z) || !D.clearWalk(x, z, c.x, c.z, 0.29, true)) continue;
        best = { x, z };
      }
    }
    if (!best) return;
    P.x = best.x; P.z = best.z;
    P.yaw = Math.atan2(-(c.x - best.x), -(c.z - best.z)); P.pitch = -0.05;
    D.advance(0.2);
  })()`);
  await shoot('r2_5_boss');

  await heal();
  await unpause();
  await evaluate('NS.debug.damageBoss(9999); NS.debug.advance(2); void 0');
  await eventually(() => evaluate('NS.modes.state().act === 5'), 'Act 5');
  await heal();
  await evaluate('NS.modes.mountScooter(); void 0');
  /* 挂上电驴会重新申请指针锁定，无头浏览器随时会把它丢掉并暂停；
     所以这里一边救回暂停一边快进，直到真的骑到终点。 */
  await eventually(async () => {
    await heal();
    await unpause();
    await evaluate('NS.debug.advance(2); void 0');
    return evaluate('NS.modes.state().finished');
  }, 'escape finished', 30000);
  await shoot('r2_6_awards');
  socket.close();
} finally {
  child.kill();
  await Promise.race([onExit, delay(2000)]);
  rmSync(profile, { recursive: true, force: true, maxRetries: 5, retryDelay: 150 });
}
