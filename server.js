import { createServer } from 'node:http';
import { randomBytes, timingSafeEqual } from 'node:crypto';
import { createReadStream, existsSync, readFileSync } from 'node:fs';
import { pipeline } from 'node:stream/promises';
import { fileURLToPath } from 'node:url';
import { networkInterfaces } from 'node:os';
import { createStore } from './src/store.js';
import { automation } from './src/automation.js';
import { categories, check, derive, hash, limit, normalize, safe, str } from './src/common.js';
import { configure, configuration, extract, recall } from './src/intelligence.js';

const staticFiles = new Map([
  ['/', ['index.html', 'text/html']],
  ['/app.js', ['app.js', 'text/javascript']],
  ['/style.css', ['style.css', 'text/css']],
  ['/dsh-personal-memory.tgz', ['dsh-personal-memory-0.3.3.tgz', 'application/gzip']],
]);
const localAddresses = ['127.0.0.1', '::1', '::ffff:127.0.0.1'];
const mobilePackage = new URL('./dist/personal-memory-arm64.tar.gz', import.meta.url);
const random = () => randomBytes(32).toString('hex');
const ttl = 7 * 86400;
function password(value) {
  check(
    typeof value === 'string' && value.trim().length >= 8 && value.length <= 256,
    '密码长度应为 8 到 256 个字符',
  );
  return value;
}
async function json(req, max) {
  check(req.headers['content-type']?.split(';')[0] === 'application/json', '请使用 application/json');
  let size = 0;
  const chunks = [];
  for await (const chunk of req) {
    size += chunk.length;
    check(size <= max, '提交内容过大', 413);
    chunks.push(chunk);
  }
  try {
    const body = JSON.parse(Buffer.concat(chunks).toString());
    if (body && typeof body === 'object' && !Array.isArray(body)) return body;
  } catch {}
  check(false, '请求 JSON 无效');
}
export function app(dir) {
  const store = createStore(dir);
  const auto = automation(store);
  const waiting = new Map();
  let connection;
  function deviceStatus(space) {
    const paired = store.get('dshDevice');
    const home = store.get('dshHome');
    const requests = [...waiting].filter(([, end]) => end > Date.now()).map(([key]) => key.slice(0, 10));
    return { ...auto.status(space), requests, paired: !!paired, home, connectedAt: connection,
      mobilePackage: existsSync(mobilePackage) };
  }
  const sessions = new Map();
  const failures = new Map();
  const cleanup = setInterval(() => {
    for (const [id, end] of sessions) if (end < Date.now()) sessions.delete(id);
    for (const [ip, f] of failures) if (f.end < Date.now()) failures.delete(ip);
    for (const [key, end] of waiting) if (end < Date.now()) waiting.delete(key);
  }, 60000).unref();
  async function api(req, res, url) {
    const { pathname: path, searchParams: q } = url;
    const route = req.method + ' ' + path;
    const ip = req.socket.remoteAddress;
    const local =
      localAddresses.includes(ip) && /^(localhost|127\.0\.0\.1|\[::1\])(:\d+)?$/.test(req.headers.host);
    const auth = req.headers.authorization?.match(/^Bearer (.+)$/)?.[1];
    const token = auth || req.headers.cookie?.match(/(?:^|; *)pm_session=([\da-f]+)/)?.[1];
    const sid = hash(token || '');
    const loggedIn = sessions.get(sid) > Date.now();
    const configured = !!store.get('password');
    if (route === 'GET /api/status') return { configured, local, loggedIn };
    if (route === 'GET /api/health') return { ok: true, version: '0.3.3' };
    if (req.headers.origin) check(req.headers.origin === 'http://' + req.headers.host, '跨站请求被拒绝', 403);
    if (route === 'POST /api/device') {
      check(configured && /^[a-f0-9]{64}$/.test(auth), '设备凭据无效', 401);
      if (sid !== store.get('dshDevice')) {
        check(waiting.has(sid) || waiting.size < 8, '配对请求过多', 429);
        waiting.set(sid, Date.now() + 300000);
        return { paired: false, code: sid.slice(0, 10) };
      }
      connection = new Date().toISOString();
      return { paired: true };
    }
    if (auth && sid === store.get('dshDevice')) {
      check(['POST /api/sessions', 'POST /api/titles', 'POST /api/ingest', 'POST /api/report', 'POST /api/assistant'].includes(route), '仅允许接入对话', 403);
      const body = await json(req, 80000);
      check(sid === store.get('dshDevice'), '请重新配对', 401);
      connection = new Date().toISOString();
      if (path === '/api/titles') return auto.titles(body);
      if (path === '/api/sessions') {
        return auto.register(store.get('dshHome'), { ...body, client: 'DSH-Go' }, true);
      }
      if (path === '/api/report' || path === '/api/assistant') return auto.feedback(body, path === '/api/assistant');
      const { context, task, skipped, trace } = auto.submit(body, 'DSH-Go');
      return { context, task, skipped, trace };
    }
    if (['POST /api/setup', 'POST /api/login'].includes(route)) {
      const body = await json(req, 4096);
      if (path === '/api/setup') {
        check(local && !store.get('password'), '请在服务器本机首次设置', 403);
        const salt = random();
        const digest = derive(password(body.password), salt).toString('hex');
        store.transaction(() => {
          store.set('salt', salt);
          store.set('password', digest);
        });
      } else {
        check(configured, '请先设置密码', 403);
        const recent = failures.get(ip);
        const f = recent?.end > Date.now() ? recent : { end: Date.now() + 300000, count: 0 };
        check(f.count < 8, '尝试次数过多，请 5 分钟后再试', 429);
        if (
          !timingSafeEqual(
            derive(password(body.password), store.get('salt')),
            Buffer.from(store.get('password'), 'hex'),
          )
        ) {
          failures.set(ip, { ...f, count: f.count + 1 });
          check(false, '密码错误', 401);
        }
        failures.delete(ip);
      }
      const value = random();
      sessions.set(hash(value), Date.now() + ttl * 1000);
      res.setHeader(
        'Set-Cookie',
        'pm_session=' + value + '; Path=/api; HttpOnly; SameSite=Strict; Max-Age=' + ttl,
      );
      return body.client === 'api' ? { token: value, expiresIn: ttl } : { loggedIn: true };
    }
    check(loggedIn, '请重新登录', 401);
    if (route === 'POST /api/logout') {
      sessions.delete(sid);
      res.setHeader('Set-Cookie', 'pm_session=; Path=/api; HttpOnly; SameSite=Strict; Max-Age=0');
      return { loggedIn: false };
    }
    const b = ['GET', 'DELETE'].includes(req.method)
      ? {}
      : await json(req, path === '/api/restore' ? 64 * 1024 ** 2 : 150000);
    if (route === 'GET /api/spaces') return { spaces: store.spaces(), categories };
    if (route === 'POST /api/spaces') return store.addSpace(b.name);
    if (route === 'GET /api/config') return configuration(store);
    if (route === 'PUT /api/config' || route === 'POST /api/config/test')
      return configure(store, b, req.method === 'POST');
    const id = req.headers['x-workspace'] ?? 'default';
    const space = store.spaces().find((s) => s.id === id);
    check(space, '工作区不存在', 404);
    if (route === 'GET /api/logs' || route === 'GET /api/logs/export') {
      return store.logs.list(id, q, path.endsWith('/export'));
    }
    if (route === 'DELETE /api/logs') {
      store.logs.clear(id);
      return { cleared: true };
    }
    if (route === 'PUT /api/logs/debug') {
      check(typeof b.enabled === 'boolean' && (!b.enabled || !space.incognito), '请检查调试设置与无痕模式');
      return store.logs.debug(id, b.enabled);
    }
    const log = path.match(/^\/api\/logs\/(\d+)(\/undo)?$/);
    if (log) {
      const event = store.logs.get(id, Number(log[1]));
      if (req.method === 'GET' && !log[2]) {
        const detail = event.detail;
        if (detail?.selected) {
          const memories = new Map(store.list(id).map(m => [m.id, m.content]));
          for (const m of [...detail.selected, ...detail.excluded]) m.content = memories.get(m.id);
        }
        if (event.kind === '注入' && event.status !== '已注入') event.debug = null;
        const session = event.session && store.sessionById(event.session);
        if (session?.space === id) {
          const { client, conversationId, title, label } = session;
          event.conversation = { client, conversationId, title, label };
        }
        return event;
      }
      if (req.method === 'POST' && log[2]) {
        check(!space.incognito && event.kind === '变更' && event.detail?.before, '此操作不可撤销', 409);
        const { before, after } = event.detail;
        return store.transaction(() => {
          const current = store.list(id).find(m => m.id === after.id);
          check(current && current.updatedAt === after.updatedAt, '记忆已变化或已删除', 409);
          return store.put(id, before, current, false, false, null, true);
        });
      }
    }
    if (route === 'GET /api/tasks/status') return deviceStatus(id);
    if (route === 'PUT /api/device') {
      const device = b.revoke ? '' : [...waiting.keys()].find(key => key.slice(0, 10) === b.code);
      check(b.revoke || waiting.get(device) > Date.now(), '配对申请已过期', 409);
      store.transaction(() => {
        store.set('dshDevice', device);
        store.set('dshHome', id);
      });
      for (const s of store.spaces()) auto.cancel(s.id, null, 'DSH-Go');
      connection = null;
      waiting.clear();
      return deviceStatus(id);
    }
    if (route === 'GET /api/settings') return auto.settings(id);
    if (route === 'PUT /api/settings') return auto.save(id, b);
    if (route === 'GET /api/sessions') return { sessions: store.clientSessions(id) };
    if (route === 'POST /api/sessions') return auto.register(id, b);
    const chat = path.match(/^\/api\/sessions\/([a-f0-9-]+)$/);
    if (chat) {
      const session = store.sessionById(chat[1]);
      check(session && session.space === id, '会话不存在', 404);
      if (req.method === 'GET') return session;
      if (req.method === 'PUT') return auto.edit(session, b);
      if (req.method === 'DELETE') {
        auto.cancel(id, session.id);
        store.deleteSession(session.id);
        return { deleted: true };
      }
    }
    if (route === 'POST /api/ingest' || (route === 'POST /api/recall' && b.sessionId)) {
      check(store.sessionById(str(b.sessionId, 160, '会话'))?.space === id, '会话不存在', 404);
      return auto.submit(b, null, path === '/api/recall');
    }
    if (route === 'PUT /api/mode') {
      store.mode(id, b.paused ?? space.paused, b.incognito ?? space.incognito);
      auto.cancel(id);
      return store.spaces().find((s) => s.id === id);
    }
    if (['POST /api/conversations', 'POST /api/extract'].includes(route)) return extract(store, space, b);
    if (route === 'POST /api/recall') return recall(store, space, b, auto.settings(id));
    if (route === 'GET /api/memories') {
      const term = normalize(safe(str(q.get('q') ?? '', 200, '搜索词', false)));
      const list = store.list(id);
      const items = list.filter(
        (m) =>
          (!q.get('category') || m.category === q.get('category')) &&
          (!q.get('nature') || m.nature === q.get('nature')) &&
          (!term || normalize([m.content, m.category, m.scope, m.scene, m.condition, ...m.tags].join(' ')).includes(term)),
      );
      const page = limit(q.get('page'), 1, 1000000);
      const size = limit(q.get('size'), 30, 100);
      const counts = Object.fromEntries(
        categories.map((c) => [c, list.filter((m) => m.category === c).length]),
      );
      return {
        items: items.slice((page - 1) * size, page * size),
        total: items.length,
        counts,
        all: list.length,
        inferred: list.filter((m) => m.nature === '推测').length,
      };
    }
    if (req.method !== 'GET') check(!space.incognito, '无痕模式下已停用写入与导出', 409);
    if (route === 'POST /api/backup') return store.backup(id, password(b.password));
    if (route === 'POST /api/restore') {
      const restored = store.restore(id, password(b.password), b.file);
      auto.cancel(id);
      return restored;
    }
    if (route === 'POST /api/memories') return store.transaction(() => store.put(id, b));
    const match = path.match(/^\/api\/memories\/([\da-f-]+)$/);
    if (match) {
      const m = store.list(id).find((item) => item.id === match[1]);
      check(m, '记忆不存在', 404);
      if (req.method === 'GET') return m;
      if (req.method === 'DELETE') return store.transaction(() => store.remove(id, m));
      if (req.method === 'PUT') {
        check(!b.updatedAt || b.updatedAt === m.updatedAt, '记忆已被更新，请刷新后重试', 409);
        return store.transaction(() => store.put(id, { ...m, ...b }, m));
      }
    }
    check(false, '接口不存在', 404);
  }
  const server = createServer(async (req, res) => {
    res.setHeader('Cache-Control', 'no-store');
    res.setHeader('X-Content-Type-Options', 'nosniff');
    res.setHeader(
      'Content-Security-Policy',
      "default-src 'self'; frame-ancestors 'none'; base-uri 'none'; object-src 'none'; form-action 'self'",
    );
    res.setHeader('Content-Type', 'application/json; charset=utf-8');
    try {
      const url = new URL(req.url, 'http://localhost');
      if (url.pathname === '/personal-memory-arm64.tar.gz' && req.method === 'GET') {
        check(existsSync(mobilePackage), '此主机未提供部署包', 404);
        res.setHeader('Content-Type', 'application/gzip');
        res.setHeader('Content-Disposition', 'attachment; filename="personal-memory-arm64.tar.gz"');
        await pipeline(createReadStream(mobilePackage), res);
        return;
      }
      const asset = staticFiles.get(url.pathname);
      if (asset && req.method === 'GET') {
        const data = readFileSync(new URL('./public/' + asset[0], import.meta.url));
        if (asset[1] === 'application/gzip') {
          res.setHeader('Content-Disposition', 'attachment; filename="' + asset[0] + '"');
          res.setHeader('Content-Type', asset[1]);
        } else res.setHeader('Content-Type', asset[1] + '; charset=utf-8');
        return res.end(data);
      }
      res.end(JSON.stringify(await api(req, res, url)));
    } catch (e) {
      if (res.destroyed || res.headersSent) return;
      const expected = Number.isInteger(e.status) && e.status >= 400 && e.status < 600;
      res.statusCode = expected ? e.status : 500;
      res.end(JSON.stringify({ error: expected ? e.message : '服务内部错误，请检查数据目录和配置' }));
    }
  });
  server.on('close', () => {
    clearInterval(cleanup);
    auto.close();
    store.close();
  });
  return server;
}
function ipv4Addresses() {
  try {
    return Object.values(networkInterfaces()).flat()
      .filter(i => i.family === 'IPv4' && !i.internal).map(i => i.address);
  } catch {
    // 部分 Android 环境限制了网卡枚举，仍可使用回环地址。
    return [];
  }
}
if (import.meta.main) {
  if (process.platform !== 'win32') process.umask(0o077);
  const host = process.env.PM_HOST || '0.0.0.0';
  const server = app(process.env.PM_DATA_DIR || fileURLToPath(new URL('./data/', import.meta.url)));
  server.listen(Number(process.env.PM_PORT ?? 3786), host, () => {
    const addresses = host === '0.0.0.0' ? ['127.0.0.1', ...ipv4Addresses()] : [host];
    for (const ip of addresses) {
      const address = ip.includes(':') ? '[' + ip + ']' : ip;
      console.log('Personal Memory  http://' + address + ':' + server.address().port);
    }
  });
}
