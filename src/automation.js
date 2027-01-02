import { randomUUID } from 'node:crypto';
import { check, hash, normalize, now, safe, sensitive, str } from './common.js';
import { traceFor } from './logs.js';
import { extract, recall } from './intelligence.js';

const defaults = {
  autoRemember: true, autoRecall: true, includeInferred: true, defaultMode: 'normal',
  mergeSeconds: 15, concurrency: 1, queueLimit: 30, timeoutSeconds: 90, retries: 2,
  contextTurns: 5, contextChars: 3000, contextMinutes: 30, limit: 12, maxChars: 1200, minRelevance: 35, recentTurns: 2,
};
const ranges = {
  mergeSeconds: [0, 120], concurrency: [1, 4], queueLimit: [1, 100], timeoutSeconds: [1, 300],
  contextTurns: [0, 12], contextChars: [100, 8000], contextMinutes: [1, 120],
  retries: [0, 5], limit: [1, 30], maxChars: [1, 12000], minRelevance: [0, 100], recentTurns: [0, 2],
};
function mode(value) {
  check(['normal','read','write','private'].includes(value), '会话模式无效');
  return value;
}
function identifier(value) {
  check(typeof value === 'string' && /^[a-zA-Z0-9._:-]{1,160}$/.test(value), '客户端或会话标识无效');
  return value;
}
export function automation(store) {
  const pending = [], active = new Set(), last = new Map(), history = new Map();
  const epochs = new Map();
  let alarm, closed = false;
  const settings = id => ({ ...defaults, ...store.preferences(id) });
  const workspace = id => store.spaces().find(s => s.id === id);
  function policy(session) {
    const space = workspace(session.space);
    const config = settings(space.id);
    const allowed = !space.incognito && session.mode !== 'private' && session.experiment !== 'off';
    if (!epochs.has(space.id)) epochs.set(space.id, randomUUID());
    return {
      contextTurns: config.contextTurns, contextChars: config.contextChars,
      id: session.id, space: space.id, experiment: session.experiment || 'normal', revision: session.revision + epochs.get(space.id),
      read: allowed && config.autoRecall && session.mode !== 'write',
      write: allowed && config.autoRemember && !space.paused && session.mode !== 'read',
    };
  }
  function register(space, body, device = false) {
    const client = identifier(body.client);
    const conversation = identifier(body.conversationId);
    const config = settings(space);
    const initial = body.fork || workspace(space).incognito ? 'private' : config.defaultMode;
    const session = store.register(client, conversation, space, initial, device);
    check(session, '会话已分配到其他工作区', 409);
    return policy(session);
  }
  function titles(body) {
    const { ids = [], updates = [] } = body;
    check(Array.isArray(ids) && Array.isArray(updates) && ids.length + updates.length <= 64, '标题批次无效');
    const rows = updates.map(item => {
      check(typeof item?.title === 'string' && Number.isSafeInteger(item.seq) && item.seq >= 0, '标题格式无效');
      const text = item.title.replace(/[\s\p{Cc}]+/gu, ' ').trim();
      const title = sensitive(text) ? '' : Array.from(text).slice(0, 160).join('');
      return { conversationId: identifier(item.conversationId), title, seq: item.seq };
    });
    return { ids: store.syncTitles(ids.map(identifier), rows) };
  }
  function cancel(space, id, client) {
    const matches = job => job.space === space && (!id || id === job.id) && (!client || job.client === client);
    if (!id && !client) epochs.set(space, randomUUID());
    for (const [key, entry] of history) if (matches(entry)) history.delete(key);
    for (let i = pending.length - 1; i >= 0; i--) if (matches(pending[i])) pending.splice(i, 1);
    for (const job of active) if (matches(job)) job.controller.abort();
    pump();
  }
  function save(space, body) {
    const config = settings(space);
    for (const [key, value] of Object.entries(body)) {
      check(Object.hasOwn(defaults, key), '未知设置');
      if (key === 'defaultMode') mode(value);
      else if (ranges[key]) {
        const [min, max] = ranges[key];
        check(Number.isInteger(value) && value >= min && value <= max, '设置超出范围：' + key);
      } else check(typeof value === 'boolean', '开关参数无效');
      config[key] = value;
    }
    const previous = settings(space);
    store.savePreferences(space, config);
    if (!config.autoRemember && previous.autoRemember) cancel(space);
    if (previous.autoRecall !== config.autoRecall || previous.recentTurns !== config.recentTurns ||
        previous.autoRemember !== config.autoRemember || previous.contextTurns !== config.contextTurns ||
        previous.contextMinutes !== config.contextMinutes || previous.contextChars !== config.contextChars) {
      if (previous.contextTurns !== config.contextTurns || previous.contextMinutes !== config.contextMinutes ||
          previous.contextChars !== config.contextChars) cancel(space);
      for (const [key, entry] of history) if (entry.space === space) history.delete(key);
      epochs.set(space, randomUUID());
    }
    pump();
    return config;
  }
  function edit(session, body) {
    const space = body.space ?? session.space;
    check(workspace(space), '工作区不存在', 404);
    const label = safe(str(body.label ?? session.label, 60, '备注', false));
    const experiment = body.experiment ?? (session.experiment || 'normal');
    check(['normal','search','slim','off'].includes(experiment), '对照模式无效');
    const updated = store.changeSession({ ...session, space, experiment, label, mode: mode(body.mode ?? session.mode) });
    if (space !== session.space || updated.mode !== session.mode || experiment !== (session.experiment || 'normal')) cancel(session.space, session.id);
    return updated;
  }
  function status(space) {
    const count = jobs => [...jobs].filter(j => j.space === space).length;
    return { queued: count(pending), running: count(active), last: last.get(space) || null };
  }
  async function run(job) {
    const config = settings(job.space);
    const stop = job.controller.signal;
    const signal = AbortSignal.any([stop, AbortSignal.timeout(config.timeoutSeconds * 1000)]);
    try {
      const messages = job.entries.map(e => ({ role: 'user', content: e.text }));
      const traces = job.entries.map(e => e.link.trace);
      const past = job.history.filter(t => t.until > Date.now());
      if (traces.length > 1) {
        store.logs.group(job.space, traces);
        const turns = history.get(job.id)?.turns || [];
        for (const turn of turns) {
          if (turn.until > Date.now() && traces.slice(0,-1).includes(turn.trace)) past.push(turn);
        }
      }
      const result = await extract(store, workspace(job.space), { messages }, signal, {
        link: job.entries.at(-1).link, traces, messages: messages.length,
        history: past, attempt: job.attempt + 1, queuedMs: Date.now() - job.start,
      });
      if (stop.aborted) return;
      store.transaction(() => store.finishMessages(job.space, job.entries.map(e => e.digest)));
      const summary = result.skipped || ('新增 ' + result.created.length + ' 条，更新 ' + result.updated.length + ' 条');
      last.set(job.space, { at: now(), summary });
    } catch (error) {
      if (stop.aborted) return;
      const retry = signal.aborted || error.status === 502 || error.status === 409;
      if (retry && job.attempt < config.retries) {
        job.due = Date.now() + 500 * 2 ** job.attempt++;
        pending.unshift(job);
      } else {
        const summary = signal.aborted ? '提取超时' : error.status === 400 ? '请检查模型配置或输入' : '提取失败';
        last.set(job.space, { at: now(), summary });
      }
    } finally {
      active.delete(job);
      if (!closed) pump();
    }
  }
  function pump() {
    clearTimeout(alarm);
    if (closed) return;
    let next = Infinity;
    const blocked = new Set([...active].map(j => j.id));
    for (const job of [...pending]) {
      if (blocked.has(job.id)) continue;
      blocked.add(job.id);
      if (status(job.space).running >= settings(job.space).concurrency) continue;
      if (job.due > Date.now()) {
        next = Math.min(next, job.due);
        continue;
      }
      pending.splice(pending.indexOf(job), 1);
      active.add(job);
      void run(job);
    }
    if (Number.isFinite(next)) alarm = setTimeout(pump, Math.max(0, next - Date.now())).unref();
  }
  function enqueue(session, messageId, text, config, recent, link) {
    const { space, id } = session;
    const digest = hash(JSON.stringify([session.client, session.conversationId, messageId, normalize(text)]));
    const jobs = [...active, ...pending].filter(j => j.id === id && !j.controller.signal.aborted);
    if (store.processed(space, digest) || jobs.some(j => j.entries.some(e => e.digest === digest))) return '重复消息';
    let job = jobs.at(-1);
    if (job && pending.includes(job) && !job.attempt && job.due > Date.now()) {
      job.entries = job.entries.filter(e => e.messageId !== messageId);
      if (job.entries.reduce((n, e) => n + e.text.length + 4, text.length + 4) > 16000) job = null;
    } else job = null;
    if (!job) {
      if (status(space).queued >= config.queueLimit) {
        last.set(space, { at: now(), summary: '队列已满，跳过新消息' });
        return '队列已满';
      }
      job = { space, id, client: session.client, entries: [], history: recent.slice(), start: Date.now(), controller: new AbortController(), attempt: 0 };
      pending.push(job);
    }
    job.entries.push({ messageId, text, digest, link });
    job.due = Date.now() + config.mergeSeconds * 1000;
    pump();
    return '已排队';
  }
  function submit(body, client, readOnly = false) {
    const session = store.sessionById(identifier(body.sessionId));
    check(session && (!client || session.client === client), '会话不存在', 404);
    const access = policy(session);
    const empty = { context: '', items: [] };
    if (body.incognito) history.delete(session.id);
    if (body.incognito || (!access.read && !access.write)) return { ...empty, skipped: '会话已停用' };
    check(body.revision === access.revision, '会话模式已变化', 409);
    if (body.role !== undefined && body.role !== 'user') return { ...empty, skipped: '非用户发言' };
    if (readOnly && !access.read) return { ...empty, skipped: '回忆已停用' };
    const text = str(readOnly ? body.query : body.content, readOnly ? 1000 : 15996, '发言');
    if (text.split(/\r?\n/).some(sensitive)) return { ...empty, skipped: '敏感信息' };
    const config = settings(session.space);
    const messageId = readOnly ? null : identifier(body.messageId);
    const link = traceFor(session.id);
    const recent = (history.get(session.id)?.turns || []).filter(t => t.until > Date.now() && t.id !== messageId);
    let result = { ...empty, trace: link.trace };
    if (access.read) {
      result = recall(store, workspace(session.space), { query: text.slice(0, 1000) },
        { ...config, device: !!client, experiment: access.experiment }, recent.map(t => t.user.slice(0, 500)), link);
    }
    if (readOnly) return result;
    if (client && access.read) {
      const status = access.experiment === 'search' ? '仅检索' : '未回报';
      store.logs.add(session.space, link, '注入', status, {
        detail: { chars: result.context.length, ids: result.items.map(m => m.id) },
        diagnostic: result.context ? { context: result.context } : undefined,
      });
    }
    if (access.write) {
      result.task = enqueue(session, messageId, text, config, recent, link);
      store.logs.add(session.space, link, '排队', result.task, { failed: result.task === '队列已满' });
    }
    const count = Math.max(access.write ? config.contextTurns : 0, access.read ? config.recentTurns : 0);
    if (count && result.task !== '重复消息') {
      const expires = Date.now() + config.contextMinutes * 60000;
      const turn = { id: messageId, trace: link.trace, user: text.slice(0, config.contextChars), until: expires };
      const turns = [...recent, turn].slice(-count);
      history.set(session.id, { id: session.id, client: session.client, space: session.space, turns, expires });
    }
    return result;
  }
  function feedback(body, assistant) {
    const session = store.sessionById(identifier(body.sessionId));
    check(session?.client === 'DSH-Go', '会话不存在', 404);
    const access = policy(session);
    check((access.read || access.write) && access.revision === body.revision, '会话模式已变化', 409);
    const trace = identifier(body.trace);
    if (!assistant && !access.read) return { ok: true };
    if (!assistant) return store.logs.report(session.space, { session: session.id, trace }, body);
    const config = settings(session.space);
    const turn = history.get(session.id)?.turns.find(t => t.trace === trace);
    if (access.write && config.contextTurns && turn?.until > Date.now()) {
      const text = str(body.text, 8000, '助手消息');
      if (!text.split(/\r?\n/).some(sensitive)) turn.assistant = text.slice(0, config.contextChars);
    }
    return { ok: true };
  }
  const sweep = setInterval(() => {
    for (const [key, entry] of history) if (entry.expires <= Date.now()) history.delete(key);
  }, 60000).unref();
  function close() {
    closed = true;
    clearInterval(sweep);
    clearTimeout(alarm);
    for (const job of active) job.controller.abort();
    history.clear();
    pending.length = 0;
  }
  return { settings, save, register, titles, edit, submit, feedback, status, cancel, close };
}
