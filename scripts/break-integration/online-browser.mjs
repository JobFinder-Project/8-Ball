import fs from 'node:fs';
import { connectCdp, until } from '../multiplayer/cdp.mjs';
const dir = `docs/retomada-p0-03/online-browser-${Date.now()}`;
fs.mkdirSync(dir, { recursive: true });
const browser = await connectCdp(
  (await (await fetch('http://127.0.0.1:9243/json/version')).json()).webSocketDebuggerUrl,
);
const contexts = [],
  pages = [];
const click = (page, text) =>
  page.evaluate(
    `(()=>{const b=[...document.querySelectorAll('button')].find(b=>b.textContent.trim().startsWith(${JSON.stringify(text)}));if(!b)throw Error('Missing button');b.click()})()`,
  );
const capture = async (p, name) => {
  const r = await p.send('Page.captureScreenshot', { format: 'png' });
  fs.writeFileSync(`${dir}/${name}.png`, Buffer.from(r.data, 'base64'));
};
try {
  for (let i = 0; i < 2; i++) {
    const context = await browser.send('Target.createBrowserContext');
    contexts.push(context);
    const target = await browser.send('Target.createTarget', {
      url: 'about:blank',
      browserContextId: context.browserContextId,
    });
    const list = await (await fetch('http://127.0.0.1:9243/json')).json();
    const page = await connectCdp(list.find((p) => p.id === target.targetId).webSocketDebuggerUrl);
    pages.push(page);
    await page.send('Runtime.enable');
    await page.send('Page.enable');
    await page.send('Emulation.setDeviceMetricsOverride', {
      width: 1600,
      height: 900,
      deviceScaleFactor: 1,
      mobile: false,
    });
    await page.send('Page.navigate', {
      url: `http://127.0.0.1:5173/${i ? '' : '?sbp=CAB-PGS-B2'}`,
    });
    await until(() => page.evaluate('!!document.querySelector(".play-options")'), 'menu');
    await click(page, 'Jogar multiplayer');
  }
  for (const page of pages)
    await until(
      () =>
        page.evaluate(
          'window.__breakGame?.networkMode&&window.__breakGame?.official?.status==="active"',
        ),
      'automatic online game',
    );
  await until(
    async () =>
      (await Promise.all(pages.map((p) => p.evaluate('window.__breakGame?.canAct')))).some(Boolean),
    'active shooting seat',
    15000,
  );
  const initial = await Promise.all(
    pages.map((p) =>
      p.evaluate(
        '({physics:window.__breakGame.physics,roomId:window.__breakGame.official.roomId,canAct:window.__breakGame.canAct})',
      ),
    ),
  );
  if (
    initial.some((s) => s.physics.profile !== 'LAB-LN-SUPPORT') ||
    initial[0].physics.seed !== initial[1].physics.seed
  )
    throw Error('Client flag changed server authority');
  const shooter = pages[initial.findIndex((s) => s.canAct)];
  const submitted = await shooter.evaluate(
    `(()=>{const g=window.__breakGame;const before={canAct:g.canAct,turn:g.official.turnId,seat:g.seat};g.setPower(1);const power=g.power;return {before,power,accepted:g.shoot()}})()`,
  );
  fs.writeFileSync(`${dir}/submitted.json`, JSON.stringify(submitted, null, 2));
  if (!submitted.accepted)
    throw Error('Automation failed to submit shot: ' + JSON.stringify(submitted));
  await until(
    () => shooter.evaluate('window.__breakGame.physicsExecution?.solver==="LN"'),
    'actual authoritative solver',
    30000,
  );
  await capture(shooter, 'online-break');
  // Reload during the shot. Storage belongs to this isolated browser context.
  await pages[1].evaluate('window.__reloadMarker=true');
  await pages[1].send('Page.reload');
  const reloaded = await until(
    () =>
      pages[1].evaluate(
        `(()=>{const g=window.__breakGame;return !window.__reloadMarker&&g?.physics?.seed===${JSON.stringify(initial[0].physics.seed)}?{physics:g.physics,execution:g.physicsExecution,roomId:g.official.roomId}:false})()`,
      ),
    'same assembly after reload',
    30000,
  );
  await pages[1].send('Page.setWebLifecycleState', { state: 'frozen' });
  const finished = await until(
    () =>
      pages[0].evaluate(
        '(()=>{const g=window.__breakGame;return g&&g.phase!=="rolling"&&g.official.shotId===1?{physics:g.physics,execution:g.physicsExecution,phase:g.phase,turn:g.official.turnId}:false})()',
      ),
    'server continues while opponent hidden',
    30000,
  );
  await pages[1].send('Page.setWebLifecycleState', { state: 'active' });
  const returned = await until(
    () =>
      pages[1].evaluate(
        `(()=>{const g=window.__breakGame;return g?.official?.turnId===${finished.turn}?{physics:g.physics,execution:g.physicsExecution,phase:g.phase}:false})()`,
      ),
    'hidden client catches up',
  );
  await capture(pages[0], 'online-final');
  const summary = {
    dir,
    initial,
    reloaded,
    finished,
    returned,
    errors: pages.flatMap((p) => p.errors),
    clientURLCannotChoosePhysics: true,
    automaticStart: true,
    reloadPreservedAssembly: reloaded.roomId === initial[0].roomId,
    hiddenPreservedAssembly: returned.physics.seed === initial[0].physics.seed,
  };
  fs.writeFileSync(`${dir}/summary.json`, JSON.stringify(summary, null, 2));
  process.stdout.write(
    JSON.stringify({
      dir,
      errors: summary.errors,
      automaticStart: true,
      executed: finished.execution,
      reloadPreservedAssembly: summary.reloadPreservedAssembly,
      hiddenPreservedAssembly: summary.hiddenPreservedAssembly,
    }) + '\n',
  );
  if (summary.errors.length || !summary.reloadPreservedAssembly || !summary.hiddenPreservedAssembly)
    throw Error('Online browser failure');
} catch (error) {
  const state = await Promise.all(
    pages.map((p) =>
      p
        .evaluate(
          '({body:document.body.innerText,network:window.__breakGame?.networkMode,connected:window.__breakGame?.connected,recovering:window.__breakGame?.recovering,canAct:window.__breakGame?.canAct,phase:window.__breakGame?.phase,seat:window.__breakGame?.seat,official:window.__breakGame?.official})',
        )
        .catch((e) => String(e)),
    ),
  );
  fs.writeFileSync(
    `${dir}/failure.json`,
    JSON.stringify(
      { error: String(error), state, errors: pages.flatMap((p) => p.errors) },
      null,
      2,
    ),
  );
  throw error;
} finally {
  for (const page of pages) page.close();
  for (const context of contexts) await browser.send('Target.disposeBrowserContext', context);
  browser.close();
}
