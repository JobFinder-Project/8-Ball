import fs from 'node:fs';
import { connectCdp, until } from '../multiplayer/cdp.mjs';
const dir = `docs/retomada-p0-03/browser-${Date.now()}`;
fs.mkdirSync(dir, { recursive: true });
const version = await (await fetch('http://127.0.0.1:9243/json/version')).json();
const browser = await connectCdp(version.webSocketDebuggerUrl);
const context = await browser.send('Target.createBrowserContext');
const target = await browser.send('Target.createTarget', {
  url: 'about:blank',
  browserContextId: context.browserContextId,
});
const pages = await (await fetch('http://127.0.0.1:9243/json')).json();
const page = await connectCdp(pages.find((p) => p.id === target.targetId).webSocketDebuggerUrl);
await page.send('Runtime.enable');
await page.send('Page.enable');
await page.send('Emulation.setDeviceMetricsOverride', {
  width: 1600,
  height: 900,
  deviceScaleFactor: 1,
  mobile: false,
});
const click = (prefix) =>
  page.evaluate(
    `(()=>{const b=[...document.querySelectorAll('button')].find(b=>b.textContent.trim().startsWith(${JSON.stringify(prefix)})||b.querySelector('strong')?.textContent===${JSON.stringify(prefix)});if(!b)throw Error('Missing button');b.click()})()`,
  );
const navigate = async (query = '') => {
  await page.send('Page.navigate', { url: `http://127.0.0.1:5173/${query}` });
  await until(() => page.evaluate(`!!document.querySelector('.play-options')`), 'menu');
};
const screenshot = async (name) => {
  const r = await page.send('Page.captureScreenshot', { format: 'png' });
  fs.writeFileSync(`${dir}/${name}.png`, Buffer.from(r.data, 'base64'));
};
try {
  await navigate('?sbp=LAB-LN-SUPPORT');
  await screenshot('menu-lab');
  await click('Jogar offline');
  await until(() => page.evaluate('!!window.__breakGame'), 'actual offline game');
  const assemblies = await page.evaluate(
    `(()=>{const g=window.__breakGame;g.setPaused(true);const rows=[];for(let i=0;i<32;i++){if(i)g.newGame();rows.push({physics:g.physics,initial:g.snapshot().balls});}return rows})()`,
  );
  fs.writeFileSync(`${dir}/offline-32.json`, JSON.stringify(assemblies));
  await screenshot('rack-desktop');
  await page.evaluate(`window.__breakGame.setPower(1);window.__breakGame.shoot()`);
  await until(
    () => page.evaluate(`window.__breakGame.physicsExecution?.solver==='LN'`),
    'executed LN receipt',
    30000,
  );
  await screenshot('break-desktop');
  await until(
    () => page.evaluate(`window.__breakGame.phase!=='rolling'&&!window.__breakGame.recovering`),
    'rest',
    30000,
  );
  const result = await page.evaluate(
    `({physics:window.__breakGame.physics,execution:window.__breakGame.physicsExecution,phase:window.__breakGame.phase,world:window.__breakGame.snapshot()})`,
  );
  fs.writeFileSync(`${dir}/executed.json`, JSON.stringify(result));
  await screenshot('final-desktop');
  const seed = '123456789abcdef0'.repeat(4);
  const replays = [];
  for (let i = 0; i < 2; i++) {
    await navigate(`?sbp=LAB-LN-SUPPORT&seed=${seed}`);
    await click('Jogar offline');
    await until(
      () => page.evaluate(`window.__breakGame?.physics?.seed===${JSON.stringify(seed)}`),
      'URL replay through menu',
    );
    replays.push(await page.evaluate('window.__breakGame.physics'));
  }
  if (JSON.stringify(replays[0]) !== JSON.stringify(replays[1]))
    throw Error('Replay assembly changed');
  await page.send('Emulation.setDeviceMetricsOverride', {
    width: 600,
    height: 900,
    deviceScaleFactor: 1,
    mobile: true,
  });
  await screenshot('rack-portrait');
  await navigate('?sbp=LAB-LN-SUPPORT');
  await click('Mesa de 9 pés');
  await click('Jogar offline');
  await until(
    () => page.evaluate(`window.__breakGame?.table.spec.length===2540`),
    '9ft selected via menu',
  );
  const table9 = await page.evaluate(
    `({spec:window.__breakGame.table.spec,physics:window.__breakGame.physics})`,
  );
  await screenshot('rack-9ft');
  const summary = {
    dir,
    browser: version.Browser,
    uniqueSeeds: new Set(assemblies.map((r) => r.physics.seed)).size,
    configured: assemblies.every((r) => r.physics.profile === 'LAB-LN-SUPPORT'),
    actualSolver: result.execution,
    repeatedSeed: seed,
    identicalReplay: true,
    table9,
    overflow: await page.evaluate('document.documentElement.scrollWidth>innerWidth'),
    errors: page.errors,
  };
  fs.writeFileSync(`${dir}/summary.json`, JSON.stringify(summary, null, 2));
  console.log(JSON.stringify(summary));
  if (summary.uniqueSeeds !== 32 || !summary.configured || page.errors.length)
    throw Error('Browser gate failed');
} finally {
  page.close();
  await browser.send('Target.disposeBrowserContext', context);
  browser.close();
}
