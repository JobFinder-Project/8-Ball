import fs from 'node:fs';
import path from 'node:path';
import { pathToFileURL } from 'node:url';
import { connectCdp, until } from '../multiplayer/cdp.mjs';
const root = 'docs/retomada-p0-03';
const browser = await connectCdp(
  (await (await fetch('http://127.0.0.1:9243/json/version')).json()).webSocketDebuggerUrl,
);
const context = await browser.send('Target.createBrowserContext');
const target = await browser.send('Target.createTarget', {
  url: 'about:blank',
  browserContextId: context.browserContextId,
});
const info = (await (await fetch('http://127.0.0.1:9243/json')).json()).find(
  (t) => t.id === target.targetId,
);
const page = await connectCdp(info.webSocketDebuggerUrl);
try {
  await page.send('Runtime.enable');
  await page.send('Page.enable');
  await page.send('Emulation.setDeviceMetricsOverride', {
    width: 1400,
    height: 1000,
    deviceScaleFactor: 1,
    mobile: false,
  });
  await page.send('Page.navigate', { url: pathToFileURL(path.resolve(`${root}/index.html`)).href });
  await until(
    () => page.evaluate('document.querySelector("#seed-b")?.options.length===32'),
    'report initialized',
  );
  const combinations = await page.evaluate(
    `(()=>{let n=0;for(const side of ['a','b']){const m=document.getElementById('model-'+side),s=document.getElementById('seed-'+side);for(let model=0;model<m.options.length;model++){m.value=model;m.onchange();for(let seed=0;seed<s.options.length;seed++){s.value=seed;s.onchange();for(const time of [0,.5,1,1.5]){document.getElementById('time').value=time;document.getElementById('time').oninput();n++;}}}}return n})()`,
  );
  const links = await page.evaluate(
    '[...document.querySelectorAll("a[href]")].map(a=>a.getAttribute("href"))',
  );
  for (const link of links.filter((p) => !p.startsWith('#')))
    if (!fs.existsSync(path.join(root, link))) throw Error('Broken report link ' + link);
  const captures = [];
  for (const width of [1400, 600]) {
    await page.send('Emulation.setDeviceMetricsOverride', {
      width,
      height: 1000,
      deviceScaleFactor: 1,
      mobile: false,
    });
    await page.evaluate('document.querySelector("#evidencia").scrollIntoView()');
    const result = await page.send('Page.captureScreenshot', { format: 'png' });
    const file = `${root}/report-${width}.png`;
    fs.writeFileSync(file, Buffer.from(result.data, 'base64'));
    captures.push(file);
    if (await page.evaluate('document.documentElement.scrollWidth>innerWidth'))
      throw Error('Horizontal overflow');
  }
  const result = { combinations, links: links.length, captures, errors: page.errors };
  fs.writeFileSync(`${root}/report-review.json`, JSON.stringify(result, null, 2));
  process.stdout.write(JSON.stringify(result) + '\n');
  if (page.errors.length) throw Error('Report script failed');
} finally {
  page.close();
  await browser.send('Target.disposeBrowserContext', context);
  browser.close();
}
