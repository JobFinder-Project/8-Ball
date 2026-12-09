export async function connectCdp(url) {
  const ws = new WebSocket(url);
  await new Promise((resolve, reject) => {
    ws.addEventListener('open', resolve, { once: true });
    ws.addEventListener('error', reject, { once: true });
  });
  let id = 0;
  const pending = new Map(),
    errors = [],
    webSockets = [],
    httpRequests = [];
  ws.addEventListener('message', ({ data }) => {
    const m = JSON.parse(data);
    if (m.method === 'Runtime.exceptionThrown') errors.push(m.params.exceptionDetails);
    if (m.method === 'Network.webSocketCreated') webSockets.push(m.params.url);
    if (
      m.method === 'Network.requestWillBeSent' &&
      m.params.request.url.startsWith('http') &&
      httpRequests.length < 1000
    )
      httpRequests.push(m.params.request.url);
    const p = pending.get(m.id);
    if (!p) return;
    pending.delete(m.id);
    clearTimeout(p.timer);
    if (m.error) p.reject(Error(JSON.stringify(m.error)));
    else p.resolve(m.result);
  });
  const send = (method, params = {}) =>
    new Promise((resolve, reject) => {
      const key = ++id,
        timer = setTimeout(() => reject(Error('CDP timeout ' + method)), 30000);
      pending.set(key, { resolve, reject, timer });
      ws.send(JSON.stringify({ id: key, method, params }));
    });
  const evaluate = async (expression) => {
    const r = await send('Runtime.evaluate', {
      expression,
      awaitPromise: true,
      returnByValue: true,
    });
    if (r.exceptionDetails) throw Error(JSON.stringify(r.exceptionDetails));
    return r.result.value;
  };
  return { send, evaluate, errors, webSockets, httpRequests, close: () => ws.close() };
}
export async function until(fn, label, timeout = 15000) {
  const end = performance.now() + timeout;
  while (performance.now() < end) {
    try {
      const value = await fn();
      if (value) return value;
    } catch {
      /* Loading/reconnecting documents may temporarily lack a context. */
    }
    await new Promise((r) => setTimeout(r, 50));
  }
  throw Error('Timeout: ' + label);
}
