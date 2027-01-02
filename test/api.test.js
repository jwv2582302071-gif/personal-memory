import test from 'node:test';
import { DatabaseSync } from 'node:sqlite';
import { attach } from '../plugin/index.js';
import { randomUUID } from 'node:crypto';
import assert from 'node:assert/strict';
import { createServer } from 'node:http';
import { mkdtempSync, readFileSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { once } from 'node:events';
import { app } from '../server.js';

async function listen(server) {
  server.listen(0, '127.0.0.1');
  await once(server, 'listening');
  return 'http://127.0.0.1:' + server.address().port;
}
async function stop(server) {
  server.close();
  await once(server, 'close');
}
async function setup(t) {
  const dir = mkdtempSync(join(tmpdir(), 'memory-test-'));
  const state = { dir, received: [], answer: [] };
  const model = createServer(async (req, res) => {
    let body = '';
    for await (const part of req) body += part;
    state.received.push(JSON.parse(body));
    if (state.delay) await state.delay();
    const content = JSON.stringify({ memories: state.answer });
    res.end(JSON.stringify({ choices: [{ message: { content } }] }));
  });
  const baseUrl = (await listen(model)) + '/v1';
  let server = app(dir);
  let base = await listen(server);
  t.after(async () => {
    await stop(server);
    await stop(model);
    rmSync(dir, { recursive: true, force: true });
  });
  const credentials = { password: randomUUID(), client: 'api' };
  async function call(path, body, status = 200, method = body ? 'POST' : 'GET') {
    const headers = { 'Content-Type': 'application/json', 'X-Workspace': state.space || 'default' };
    if (state.token) headers.Authorization = 'Bearer ' + state.token;
    const res = await fetch(base + '/api/' + path, {
      method,
      headers,
      body: body ? JSON.stringify(body) : undefined,
    });
    const json = await res.json();
    assert.equal(res.status, status, path + ' ' + JSON.stringify(json.error));
    return json;
  }
  state.call = call;
  state.url = base;
  state.restart = async () => {
    await stop(server);
    server = app(dir);
    base = await listen(server);
    await call('spaces', null, 401);
    state.token = (await call('login', credentials)).token;
  };
  await call('memories', null, 401);
  state.token = (await call('setup', credentials)).token;
  state.config = { baseUrl, model: 'fixture', apiKey: randomUUID() };
  const cfg = await call('config', state.config, 200, 'PUT');
  assert.equal(cfg.hasKey, true);
  assert.equal(cfg.apiKey, undefined);
  return state;
}
const first = {
  content: '用户每周六去西湖骑行',
  category: '生活习惯',
  nature: '事实',
  tags: ['西湖', '骑行'],
  evidence: '每周六去西湖骑行',
};
const conversation = {
  text: '用户：我每周六去西湖骑行。\n助手：请你也试试游泳。\n用户：如果我喜欢足球就好了。\n例如我住在火星。\n我的验证码是473000。\n引用他的话“学会游泳”。',
};

test('提取、推测、过滤、重复提交、纠错、人工优先与删除保护', async (t) => {
  const s = await setup(t);
  const { call } = s;
  s.answer = [
    first,
    {
      ...first,
      category: '兴趣爱好',
      nature: '推测',
      content: '用户可能喜欢户外活动',
      basis: '长期进行周末骑行',
    },
    { ...first, content: '用户喜欢游泳', evidence: '游泳' },
  ];
  const result = await call('conversations', conversation);
  assert.equal(result.created.length, 2);
  assert.equal(result.created[1].basis, '长期进行周末骑行');
  const input = s.received[0].messages.at(-1).content;
  assert.doesNotMatch(input, /游泳|足球|火星|473000/);
  assert.ok((await call('extract', conversation)).skipped);
  assert.equal(s.received.length, 1);
  const id = result.created[0].id;
  s.answer = [
    { ...first, id: '1', content: '用户每周日去西湖骑行', tags: ['周日'], evidence: '改为每周日去西湖骑行' },
  ];
  const change = {
    messages: [
      { role: 'assistant', content: '我爱唱歌' },
      { role: 'user', content: '改为每周日去西湖骑行' },
    ],
  };
  const update = await call('extract', change);
  assert.equal(update.updated[0].id, id);
  assert.ok(update.updated[0].tags.includes('骑行'));
  assert.doesNotMatch(s.received.at(-1).messages.at(-1).content, /唱歌/);
  const path = 'memories/' + id;
  await call(path, { content: '我每周五去西湖骑行' }, 200, 'PUT');
  await call('extract', { text: '更正，改为每周日去西湖骑行' });
  assert.equal((await call(path)).content, '我每周五去西湖骑行');
  await call(path, null, 200, 'DELETE');
  await s.restart();
  assert.ok((await call('extract', change)).skipped);
  assert.ok((await call('extract', conversation)).skipped);
  assert.equal((await call('memories')).total, 1);
  await call('memories', { content: '我的密码是' + randomUUID() }, 400);
  await call('memories', { content: '天气不错', nature: '推测' }, 400);
  await call('config/test', { ...s.config, baseUrl: 'https://example.org', apiKey: undefined }, 400);
  const db = readFileSync(join(s.dir, 'memory.sqlite'));
  for (const item of [s.config.apiKey, conversation.text, '473000', '我的验证码', '试试游泳'])
    assert.ok(!db.includes(item));
});

test('回忆、隔离、暂停、无痕、重启和加密备份', async (t) => {
  const s = await setup(t);
  const { call } = s;
  const m = await call('memories', { content: '我喜欢拍飞鸟', tags: ['长焦摄影'] });
  await call('memories', { content: '正在学习摄影' });
  const recall = await call('recall', { query: '长焦摄影', limit: 1, maxChars: 12 });
  assert.equal(recall.items.length, 1);
  assert.equal(recall.items[0].id, m.id);
  assert.ok(recall.context.length <= 12);
  assert.equal((await call('memories?q=飞鸟')).total, 1);
  await call('mode', { paused: true }, 200, 'PUT');
  assert.ok((await call('extract', conversation)).skipped);
  assert.ok((await call('recall', { query: '摄影' })).context);
  await call('mode', { paused: false, incognito: true }, 200, 'PUT');
  assert.equal((await call('recall', { query: '摄影' })).context, '');
  await call('memories', { content: '不可保存' }, 409);
  assert.ok((await call('conversations', conversation)).skipped);
  await call('mode', { incognito: false }, 200, 'PUT');
  assert.ok((await call('conversations', { ...conversation, incognito: true })).skipped);
  assert.equal(s.received.length, 0);
  const password = randomUUID();
  const file = await call('backup', { password });
  assert.ok(!JSON.stringify(file).includes('飞鸟'));
  s.space = (await call('spaces', { name: '工作' })).id;
  assert.equal((await call('memories')).total, 0);
  await call('memories/' + m.id, null, 404);
  await call('restore', { file, password });
  await call('restore', { file, password: password + 'x' }, 400);
  assert.equal((await call('memories')).total, 2);
  await call('memories/' + m.id, null, 200, 'DELETE');
  s.space = 'default';
  await s.restart();
  assert.equal((await call('memories/' + m.id)).content, m.content);
  await call('config/test', { baseUrl: s.config.baseUrl, model: s.config.model });
});

test('纠正后再次提交旧摘要的主句或拼接旧对话', async (t) => {
  const s = await setup(t);
  const { call } = s;
  const content = '我每周六都会去西湖骑行，已经坚持了三年';
  s.answer = [{ ...first, content, evidence: content }];
  await call('extract', { text: content });
  const correction = '更正一下，我现在每周日去西湖骑行，周六不去了';
  s.answer = [{ ...first, content: correction, evidence: correction }];
  const update = await call('extract', { text: correction });
  assert.equal(update.updated.length, 1);
  s.answer = [first];
  const replay = await call('extract', { text: '我每周六去西湖骑行' });
  assert.equal(replay.ignored, 1);
  assert.equal((await call('memories')).total, 1);
  s.answer = [];
  await call('extract', { text: content + '。我有一辆蓝色自行车。' });
  assert.doesNotMatch(s.received.at(-1).messages.at(-1).content, /坚持了三年/);
});

async function idle(call) {
  const deadline = Date.now() + 6000;
  while (Date.now() < deadline) {
    const state = await call('tasks/status');
    if (!state.queued && !state.running) return state.last;
    await new Promise(resolve => setTimeout(resolve, 30));
  }
  assert.fail('提取队列未清空');
}

const chat = { client: 'demo', conversationId: 'trip' };
const message = (access, content, messageId = 'm1') => ({
  sessionId: access.id, revision: access.revision, messageId, content,
});

test('短消息合并、编辑替换、重启幂等与删除保护', async t => {
  const s = await setup(t);
  const { call } = s;
  await call('settings', { mergeSeconds: 1 }, 200, 'PUT');
  const access = await call('sessions', chat);
  s.answer = [first];
  const body = message(access, '我每周六去西湖骑行。');
  await call('ingest', message(access, '我的自行车是白色的。'));
  assert.equal((await call('ingest', body)).task, '已排队');
  assert.equal((await call('ingest', body)).task, '重复消息');
  await call('ingest', message(access, '我骑的是蓝色自行车。', 'm2'));
  assert.equal((await call('tasks/status')).queued, 1);
  assert.match((await idle(call)).summary, /新增 1 条/);
  assert.equal(s.received.length, 1);
  const sent = s.received[0].messages.at(-1).content;
  assert.match(sent, /蓝色/);
  assert.doesNotMatch(sent, /白色/);
  const item = (await call('memories')).items[0];
  await call('memories/' + item.id, null, 200, 'DELETE');
  await s.restart();
  assert.equal((await call('settings')).mergeSeconds, 1);
  await call('ingest', body, 409);
  const again = await call('sessions', chat);
  assert.equal((await call('ingest', message(again, body.content))).task, '重复消息');
  assert.equal((await call('memories')).total, 0);
});

test('会话四种模式、敏感值、分支、队列上限和工作区隔离', async t => {
  const { call } = await setup(t);
  await call('memories', first);
  await call('settings', { queueLimit: 1 }, 200, 'PUT');
  const a = await call('sessions', chat);
  const path = 'sessions/' + a.id;
  const send = async content => call('ingest', message(await call('sessions', chat), content, randomUUID()));
  assert.equal((await send('我的验证码是473000')).skipped, '敏感信息');
  assert.equal((await call('ingest', { ...message(a, '骑行'), role: 'assistant' })).skipped, '非用户发言');
  assert.match((await send('骑行')).context, /西湖/);
  const other = await call('sessions', { ...chat, conversationId: 'b' });
  assert.equal((await call('ingest', message(other, '我喜欢烹饪'))).task, '队列已满');
  await call(path, { mode: 'read' }, 200, 'PUT');
  await call('ingest', message(a, '骑行'), 409);
  assert.match((await send('骑行')).context, /西湖/);
  assert.match((await send('那在哪里？')).context, /西湖/);
  assert.equal((await call('tasks/status')).queued, 0);
  await call(path, { mode: 'write' }, 200, 'PUT');
  assert.equal((await send('骑行')).context, '');
  assert.equal((await call('tasks/status')).queued, 1);
  await call(path, { mode: 'private' }, 200, 'PUT');
  assert.equal((await send('骑行')).skipped, '会话已停用');
  assert.equal((await call('tasks/status')).queued, 0);
  const fork = await call('sessions', { ...chat, conversationId: 'fork', fork: true });
  assert.equal(fork.read || fork.write, false);
  const space = (await call('spaces', { name: '项目空间' })).id;
  await call(path, { mode: 'normal', space }, 200, 'PUT');
  await call('sessions', chat, 409);
  await call(path, null, 404);
  await call('ingest', message(a, '骑行'), 404);
});

test('后台失败重试，模型执行中切无痕取消写入', async t => {
  const s = await setup(t);
  const { call } = s;
  await call('settings', { mergeSeconds: 0, retries: 1 }, 200, 'PUT');
  const a = await call('sessions', chat);
  s.delay = () => { s.answer = s.received.length === 1 ? [{}] : [first]; };
  await call('ingest', message(a, '我每周六去西湖骑行。'));
  assert.match((await idle(call)).summary, /新增 1 条/);
  assert.equal(s.received.length, 2);
  const arrived = Promise.withResolvers();
  const release = Promise.withResolvers();
  s.answer = [{ ...first, content: '我喜欢滑雪', evidence: '喜欢滑雪' }];
  s.delay = () => {
    arrived.resolve();
    return release.promise;
  };
  try {
    await call('ingest', message(a, '我喜欢滑雪', 'm2'));
    await arrived.promise;
    await call('sessions/' + a.id, { mode: 'private' }, 200, 'PUT');
  } finally {
    release.resolve();
  }
  await idle(call);
  assert.equal((await call('memories')).total, 1);
});

test('设备配对、有限权限、工作区路由与撤销', async t => {
  const s = await setup(t);
  const { call } = s;
  const admin = s.token;
  const device = randomUUID().replaceAll('-', '').repeat(2);
  s.token = device;
  const { code } = await call('device', {});
  await call('sessions', chat, 401);
  s.token = admin;
  await call('device', { code }, 200, 'PUT');
  const space = (await call('spaces', { name: '手机' })).id;
  s.token = device;
  await call('memories', null, 403);
  await call('settings', null, 403);
  const a = await call('sessions', chat);
  s.token = admin;
  await call('sessions/' + a.id, { space, mode: 'read' }, 200, 'PUT');
  s.space = space;
  await call('memories', first);
  await s.restart();
  const freshAdmin = s.token;
  s.token = device;
  const access = await call('sessions', chat);
  assert.equal(access.space, space);
  const result = await call('ingest', message(access, '骑行'));
  assert.match(result.context, /西湖/);
  assert.equal(result.items, undefined);
  s.token = freshAdmin;
  await call('device', { revoke: true }, 200, 'PUT');
  s.token = device;
  await call('sessions', chat, 401);
});

test('画像回忆、推测开关与无关问题过滤', async t => {
  const { call } = await setup(t);
  await call('memories', first);
  await call('memories', { content: '用户可能喜欢徒步', category: '兴趣爱好', nature: '推测', basis: '多次提到徒步' });
  assert.equal((await call('recall', { query: '我是谁？' })).items.length, 2);
  await call('settings', { includeInferred: false }, 200, 'PUT');
  assert.equal((await call('recall', { query: '你记得我什么？' })).items.length, 1);
  for (const query of ['你好', '1+1等于多少', '推荐一款显示器', '徒步']) {
    assert.equal((await call('recall', { query })).context, '');
  }
});
test('模型等待时切换无痕，旧结果不可写入', async (t) => {
  const s = await setup(t);
  const { call } = s;
  s.answer = [first];
  const pending = Promise.withResolvers();
  const resume = Promise.withResolvers();
  s.delay = () => {
    pending.resolve();
    return resume.promise;
  };
  const inFlight = call('extract', conversation, 409);
  await pending.promise;
  await call('mode', { incognito: true }, 200, 'PUT');
  resume.resolve();
  await inFlight;
  assert.equal((await call('memories')).total, 0);
});

const preference = {
  category: '交互偏好', nature: '事实', content: '用户不喜欢自主纠错',
  scope: '全局偏好', evidence: '不喜欢自主纠错',
};

test('局部偏好独立保存，旧泛化、场景、项目、条件分别过滤，删除按范围保护', async t => {
  const s = await setup(t);
  const { call } = s;
  await call('memories', { content: preference.content });
  s.answer = [preference];
  const ambiguous = await call('extract', { text: '所有场景都用中文。我不喜欢自主纠错。' });
  assert.equal(ambiguous.reasons['适用范围不明'], 1);
  s.answer = [preference, { ...preference, evidence: '允许自主纠错', content: '用户允许自主纠错', id: '1' }];
  const { created } = await call('extract', { text: '写作时我不喜欢自主纠错。编程时我允许自主纠错。' });
  assert.deepEqual(created.map(m => m.scene), ['写作','编程']);
  assert.equal((await call('recall', { query: '自主纠错' })).context, '');
  await call('memories', { ...preference, content: '默认不要自主纠错' });
  const code = await call('recall', { query: '帮我调试这段代码' });
  assert.deepEqual(code.items.map(m => m.id), [created[1].id]);
  assert.match(code.context, /编程.*允许/);
  assert.ok(code.detail.excluded.some(m => m.reason === '旧偏好范围不明'));
  assert.match((await call('recall', { query: '润色这篇文章' })).context, /写作.*不喜欢/);
  await call('memories', { ...preference, scope: '项目偏好', scene: '蓝雀', content: '蓝雀允许自主纠错' });
  await call('memories', { ...preference, scope: '条件偏好', scene: '蓝雀', condition: '只读检查', content: '只读检查时禁止自主纠错' });
  assert.match((await call('recall', { query: '蓝雀代码' })).context, /蓝雀允许/);
  assert.match((await call('recall', { query: '蓝雀代码只读检查' })).context, /禁止/);
  await call('memories/' + created[1].id, null, 200, 'DELETE');
  s.answer = [s.answer[1]];
  const replay = await call('extract', { text: '我在编程方面允许自主纠错' });
  assert.equal(replay.reasons['已删除或已纠正'], 1);
});

test('上下文只解释场景，上一轮助手不能提供事实证据，推断降级', async t => {
  const s = await setup(t);
  s.answer = [preference, { ...first, evidence: '西湖骑行' }];
  const result = await s.call('extract', { messages: [
    { role: 'user', content: '能帮我调试程序吗？' },
    { role: 'assistant', content: '西湖骑行' },
    { role: 'user', content: '可以开始了吗？' },
    { role: 'assistant', content: '我们在润色文章。' },
    { role: 'user', content: '我不喜欢自主纠错。' },
  ] });
  assert.equal(result.created.length, 1);
  assert.equal(result.created[0].nature, '推测');
  assert.equal(result.created[0].scene, '写作');
  assert.equal(result.reasons['证据或字段无效'], 1);
  await s.call('settings', { contextTurns: 0 }, 200, 'PUT');
  s.answer = [preference];
  assert.equal((await s.call('extract', { text: '助手：我们在润色文章。\n用户：我不喜欢自主纠错。' })).created.length, 0);
});

test('同一证据按场景区分，后续助手回复不能反向限定先前发言', async t => {
  const s = await setup(t);
  s.answer = [preference];
  const early = await s.call('extract', { messages: [
    { role: 'user', content: '我不喜欢自主纠错。' },
    { role: 'assistant', content: '下面聊聊编程。' },
    { role: 'user', content: '好。' },
  ] });
  assert.equal(early.created.length, 0);
  s.answer = ['写作', '翻译'].map(scene => ({ ...preference, scene, scope: '场景偏好' }));
  const separate = await s.call('extract', { text: '写作时不喜欢自主纠错。翻译时也不喜欢自主纠错。' });
  assert.deepEqual(separate.created.map(m => m.scene), ['写作', '翻译']);
});

test('运行日志隔离、匿名导出、版本校验、删除清除、调试有效期和清空', async t => {
  const s = await setup(t);
  const { call } = s;
  const row = await call('memories', first);
  await call('memories/' + row.id, { content: '用户每周日去骑行' }, 200, 'PUT');
  const update = (await call('logs?kind=变更')).events[0];
  const path = 'logs/' + update.id;
  assert.equal((await call(path)).detail.before.content, first.content);
  const undo = await call(path + '/undo', {});
  assert.ok(undo.locked && undo.content === first.content);
  await call(path + '/undo', {}, 409);
  s.space = (await call('spaces', { name: '独立' })).id;
  await call(path, null, 404);
  assert.equal((await call('logs')).events.length, 0);
  s.space = 'default';
  const query = { query: '骑行路线该怎么安排呢' };
  await call('recall', query);
  const latest = async () => call('logs/' + (await call('logs?kind=回忆')).events[0].id);
  assert.equal((await latest()).debug, null);
  await call('logs/debug', { enabled: true }, 200, 'PUT');
  await call('recall', query);
  const debug = await latest();
  assert.match(debug.debug.question, /^骑行.*…$/);
  assert.doesNotMatch(JSON.stringify(await call('logs/export')), /骑行|trace|session|detail|debug/);
  const db = new DatabaseSync(join(s.dir, 'memory.sqlite'));
  db.prepare('UPDATE events SET expires=0 WHERE id=?').run(debug.id);
  assert.equal((await latest()).debug, null);
  db.prepare('UPDATE events SET at=? WHERE id=?').run(Date.now()-8*86400000, debug.id);
  assert.equal((await latest()).detail, null);
  db.close();
  await call('memories/' + row.id, null, 200, 'DELETE');
  assert.equal((await call(path)).detail, null);
  await call(path + '/undo', {}, 409);
  await call('logs', null, 200, 'DELETE');
  await call('mode', { incognito: true }, 200, 'PUT');
  await call('recall', query);
  await call('extract', conversation);
  assert.equal((await call('logs')).events.length, 0);
});

test('旧版 SQLite 表就地迁移，保留记忆与会话', async t => {
  const s = await setup(t);
  const row = await s.call('memories', first);
  const session = await s.call('sessions', chat);
  const db = new DatabaseSync(join(s.dir, 'memory.sqlite'));
  db.exec('ALTER TABLE client_sessions DROP COLUMN experiment');
  db.exec('ALTER TABLE client_sessions DROP COLUMN title');
  db.exec('ALTER TABLE client_sessions DROP COLUMN titleSeq');
  for (const field of ['scope','scene','condition']) db.exec('ALTER TABLE memories DROP COLUMN ' + field);
  db.close();
  await s.restart();
  assert.equal((await s.call('memories/' + row.id)).content, first.content);
  assert.equal((await s.call('sessions/' + session.id)).experiment, 'normal');
  assert.equal((await s.call('sessions/' + session.id)).title, '');
});

test('标题回填、重命名、旧日志、手动备注、无痕隔离和乱序更新', async t => {
  const s = await setup(t);
  const { call } = s;
  const admin = s.token;
  const key = randomUUID().replaceAll('-', '').repeat(2);
  s.token = key;
  const { code } = await call('device', {});
  s.token = admin;
  await call('device', { code }, 200, 'PUT');
  const dsh = { client: 'DSH-Go', conversationId: 'session-25' };
  const access = await call('sessions', dsh);
  const path = 'sessions/' + access.id;
  const before = await call(path);
  await call('sessions', { ...dsh, conversationId: 'private', fork: true });
  await call('recall', { sessionId: access.id, revision: access.revision, query: '骑行' });
  const detail = 'logs/' + (await call('logs')).events[0].id;
  const hooks = {};
  const queried = [];
  const query = {
    async listSessions() { return ['session-25','private','unregistered'].map(id => ({ header: { id } })); },
    async readTitleSnapshots(ids) {
      queried.push(...ids);
      return ids.map(sessionId => ({ sessionId, status: 'fulfilled', value: { title: { title: '周末骑行', eventSeq: 5 } } }));
    },
  };
  const ctx = { on(name, fn) { hooks[name] = fn; }, effect(fn) { t.after(fn()); },
    get(name) { if (name === 'sessionQuery') return query; } };
  attach(ctx, { url: s.url, key });
  async function waitTitle(expected) {
    for (let i = 0; i < 120; i++) {
      if ((await call(detail)).conversation.title === expected) return;
      await new Promise(resolve => setTimeout(resolve, 30));
    }
    assert.fail('标题未同步');
  }
  await waitTitle('周末骑行');
  assert.deepEqual(queried, ['session-25']);
  const session = { id: dsh.conversationId };
  const rename = (title, seq) => hooks['session/event'](session, { type: 'session/title', data: { title }, seq });
  rename('环湖  路线', 10);
  await waitTitle('环湖 路线');
  assert.equal((await call(path)).revision, before.revision);
  assert.equal((await call(path)).activeAt, before.activeAt);
  await call(path, { label: '我的备注' }, 200, 'PUT');
  s.token = key;
  const update = (title, seq) => call('titles', { updates: [{ conversationId: session.id, title, seq }] });
  await update('过期标题', 9);
  s.token = admin;
  assert.equal((await call(path)).title, '环湖 路线');
  rename('秋游', 11);
  await waitTitle('秋游');
  assert.equal((await call(detail)).conversation.label, '我的备注');
  assert.doesNotMatch(JSON.stringify(await call('logs/export')), /秋游|我的备注|session-25/);
  await call('mode', { incognito: true }, 200, 'PUT');
  s.token = key;
  await update('无痕标题', 12);
  assert.deepEqual((await call('titles', { ids: [session.id] })).ids, []);
  s.token = admin;
  assert.equal((await call(path)).title, '秋游');
  await call('mode', { incognito: false }, 200, 'PUT');
  rename('验证码 123456', 13);
  await waitTitle('');
  await call(path, { space: (await call('spaces', { name: '另一个工作区' })).id }, 200, 'PUT');
  assert.equal((await call(detail)).conversation, undefined);
});

test('插件只修改临时请求，回报首字、超时与仅检索，助手只进入后续上下文', async t => {
  const s = await setup(t);
  const { call } = s;
  const admin = s.token;
  const key = randomUUID().replaceAll('-', '').repeat(2);
  s.token = key;
  const { code } = await call('device', {});
  s.token = admin;
  await call('device', { code }, 200, 'PUT');
  await call('settings', { mergeSeconds: 0 }, 200, 'PUT');
  await call('memories', first);
  const hooks = {};
  const ctx = { on(name, fn) { hooks[name] = fn; }, effect(fn) { t.after(fn()); } };
  let slow = false;
  const proxy = createServer(async (req, res) => {
    let body = '';
    for await (const chunk of req) body += chunk;
    if (slow && req.url === '/api/ingest') await new Promise(resolve => setTimeout(resolve, 600));
    const reply = await fetch(s.url + req.url, { method: 'POST', body,
      headers: { 'Content-Type': 'application/json', Authorization: req.headers.authorization } });
    res.writeHead(reply.status);
    res.end(await reply.text());
  });
  t.after(() => stop(proxy));
  attach(ctx, { url: await listen(proxy), key });
  const session = { id: 'mock' };
  async function turn(id, text, status) {
    const user = { role: 'user', id, source: { kind: 'user' }, content: [{ type: 'text', text }] };
    hooks['session/event'](session, { type: 'user/message', data: user });
    let injected;
    async function* next() { yield { type: 'text-delta', text: '嗯' }; }
    const runtime = { stream(copy) { injected = copy.messages[0].content[1].text; return next(); } };
    const request = { sessionId: session.id, messages: [user] };
    await Array.fromAsync(hooks['llm/stream'].call(runtime, request, next));
    assert.equal(user.content.length, 1);
    assert.equal(!!injected, status === '已注入');
    for (let n=0; n<80; n++) {
      const log = (await call('logs?kind=注入')).events[0];
      if (log?.status === status) {
        const event = await call('logs/' + log.id);
        if (event.detail.finished) {
          assert.ok(event.detail.firstMs >= 0);
          assert.equal(event.detail.injectedChars, injected?.length || 0);
          return event.session;
        }
      }
      await new Promise(resolve => setTimeout(resolve, 20));
    }
    assert.fail('未收到插件回报 ' + status);
  }
  const id = await turn('1', '骑行', '已注入');
  hooks['session/event'](session, { type: 'assistant/message', data: { message: { content: [{ type: 'text', text: '下面讨论写作' }] } } });
  await idle(call);
  slow = true;
  await turn('2', '我不喜欢自主纠错', '超时');
  await idle(call);
  assert.match(s.received.at(-1).messages.at(-1).content, /下面讨论写作/);
  slow = false;
  await call('sessions/' + id, { experiment: 'search' }, 200, 'PUT');
  await turn('3', '骑行', '仅检索');
  await idle(call);
  await call('sessions/' + id, { experiment: 'off' }, 200, 'PUT');
  const access = await call('sessions', { client: 'DSH-Go', conversationId: 'mock' });
  assert.equal(access.read || access.write, false);
});
