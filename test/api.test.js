import test from 'node:test';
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
