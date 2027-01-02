import { randomUUID } from 'node:crypto';
import { check, sensitive } from './common.js';

const day = 86400000;
const columns = 'id, at, trace, session, kind, status, ms, failed';
export const traceFor = (session = '') => ({ session, trace: randomUUID() });
export const elapsed = start => Math.round((performance.now() - start) * 10) / 10;

export function createLogs(db) {
  db.exec(`CREATE TABLE IF NOT EXISTS events (
    id INTEGER PRIMARY KEY AUTOINCREMENT, space TEXT, at INTEGER, trace TEXT, session TEXT,
    kind TEXT, status TEXT, ms REAL, failed INTEGER, detail TEXT, debug TEXT, expires INTEGER,
    bytes INTEGER GENERATED ALWAYS AS (256 + length(CAST(coalesce(detail,'') AS BLOB)) +
      length(CAST(coalesce(debug,'') AS BLOB))) STORED
  );
  CREATE INDEX IF NOT EXISTS events_time ON events(at);
  CREATE INDEX IF NOT EXISTS events_space ON events(space,id);
  CREATE INDEX IF NOT EXISTS events_trace ON events(trace);
  CREATE TABLE IF NOT EXISTS log_size(id INTEGER PRIMARY KEY, total INTEGER);
  INSERT OR IGNORE INTO log_size SELECT 1,coalesce(sum(bytes),0) FROM events;
  CREATE TRIGGER IF NOT EXISTS log_added AFTER INSERT ON events BEGIN
    UPDATE log_size SET total=total+new.bytes WHERE id=1;
  END;
  CREATE TRIGGER IF NOT EXISTS log_removed AFTER DELETE ON events BEGIN
    UPDATE log_size SET total=total-old.bytes WHERE id=1;
  END;
  CREATE TRIGGER IF NOT EXISTS log_changed AFTER UPDATE OF detail,debug ON events BEGIN
    UPDATE log_size SET total=total+new.bytes-old.bytes WHERE id=1;
  END;
  CREATE TABLE IF NOT EXISTS debugging(space TEXT PRIMARY KEY, untilTime INTEGER);`);
  const until = space => db.prepare('SELECT untilTime FROM debugging WHERE space=?').get(space)?.untilTime || 0;
  const clear = space => db.prepare('DELETE FROM events WHERE space=?').run(space);
  function debug(space, enabled) {
    const end = enabled ? Date.now() + day : 0;
    db.prepare('INSERT OR REPLACE INTO debugging VALUES (?,?)').run(space, end);
    if (!enabled) db.prepare('UPDATE events SET debug=NULL WHERE space=? AND debug IS NOT NULL').run(space);
    return { debugUntil: end };
  }
  function prune() {
    const time = Date.now();
    db.prepare('DELETE FROM events WHERE at<?').run(time - 30 * day);
    db.prepare('UPDATE events SET detail=NULL WHERE detail IS NOT NULL AND at<?').run(time - 7 * day);
    db.prepare('UPDATE events SET debug=NULL WHERE debug IS NOT NULL AND expires<=?').run(time);
    trim();
  }
  function trim() {
    const cap = 30 * 1024 * 1024;
    if (db.prepare('SELECT total FROM log_size WHERE id=1').get().total > cap) {
      db.prepare(`DELETE FROM events WHERE id <= (SELECT max(id) FROM (
        SELECT id,sum(bytes) OVER (ORDER BY id DESC) used FROM events) WHERE used>?)`).run(cap * 0.95);
    }
  }
  function add(space, link, kind, status, { ms = null, failed = false, detail, diagnostic } = {}) {
    const { trace, session } = link || traceFor();
    try {
      const expires = diagnostic ? until(space) : 0;
      const data = expires > Date.now() ? JSON.stringify(diagnostic) : null;
      const row = db.prepare(`INSERT INTO events(space,at,trace,session,kind,status,ms,failed,detail,debug,expires)
        VALUES (?,?,?,?,?,?,?,?,?,?,?)`).run(space, Date.now(), trace, session, kind, status, ms, +failed,
          detail ? JSON.stringify(detail) : null, data, expires);
      trim();
      return row.lastInsertRowid;
    } catch { return null; }
  }
  function group(space, traces) {
    if (traces.length < 2) return;
    const stmt = db.prepare("UPDATE events SET detail=? WHERE space=? AND trace=? AND kind='排队'");
    const detail = JSON.stringify({ batch: traces.at(-1) });
    for (const trace of traces.slice(0,-1)) stmt.run(detail,space,trace);
  }
  function forget(space, id) {
    db.prepare(`UPDATE events SET detail=NULL,debug=NULL WHERE space=? AND
      (instr(detail,?)>0 OR instr(debug,?)>0)`).run(space, id, id);
    db.prepare('UPDATE events SET debug=NULL WHERE space=? AND debug IS NOT NULL').run(space);
  }
  function get(space, id) {
    const row = db.prepare('SELECT ' + columns + ',detail,debug,expires FROM events WHERE id=? AND space=?').get(id, space);
    check(row && row.at > Date.now() - 30 * day, '日志不存在或已过期', 404);
    row.detail = row.at > Date.now() - 7 * day ? JSON.parse(row.detail) : null;
    row.debug = row.expires > Date.now() ? JSON.parse(row.debug) : null;
    return row;
  }
  function report(space, link, body) {
    const row = db.prepare("SELECT id FROM events WHERE space=? AND trace=? AND session=? AND kind='注入'")
      .get(space, link.trace, link.session);
    check(row, '回报已过期', 409);
    const event = get(space, row.id);
    const detail = event.detail;
    check(detail && !detail.finished && event.at > Date.now() - 3600000, '回报已结束', 409);
    const status = body.status;
    check(['已注入','无匹配','超时','已禁用','失败','已取消','仅检索'].includes(status), '回报状态无效');
    check(status !== '已注入' || detail.chars > 0, '没有可注入的内容');
    for (const key of ['registerMs','ingestMs','waitMs','firstMs','streamMs','totalMs']) {
      const n = body[key];
      if (Number.isFinite(n) && n >= 0 && n <= 3600000) detail[key] = Math.round(n);
    }
    detail.finished = body.finished === true;
    detail.streamFailed = body.streamFailed === true;
    detail.injectedChars = status === '已注入' ? detail.chars : 0;
    const failed = ['超时','失败'].includes(status) || detail.streamFailed;
    db.prepare('UPDATE events SET status=?,ms=?,failed=?,detail=?,debug=? WHERE id=?')
      .run(status, detail.waitMs ?? null, +failed, JSON.stringify(detail),
        status === '已注入' && event.debug ? JSON.stringify(event.debug) : null, row.id);
    trim();
    return { ok: true };
  }
  function list(space, q, exporting = false) {
    let where = 'space=? AND at>=?';
    const args = [space,Date.now()-30*day];
    for (const [key, op] of [['session','session='],['trace','trace='],['from','at>='],['to','at<'],['before','id<']]) {
      if (q.get(key)) { where += ' AND ' + op + '?'; args.push(q.get(key)); }
    }
    if (q.get('kind') === '异常') where += ' AND failed=1';
    else if (q.get('kind')) { where += ' AND kind=?'; args.push(q.get('kind')); }
    const rows = db.prepare('SELECT ' + columns + ' FROM events WHERE ' + where + ' ORDER BY id DESC' +
      (exporting ? '' : ' LIMIT 60')).all(...args);
    if (exporting) {
      const aliases = new Map();
      return { events: rows.map(({ at, kind, status, ms, failed, trace }) => {
        if (!aliases.has(trace)) aliases.set(trace, aliases.size + 1);
        return { at, kind, status, ms, failed, group: aliases.get(trace) };
      }) };
    }
    const today = new Date().setHours(0,0,0,0);
    const stats = db.prepare(`SELECT count(DISTINCT CASE WHEN kind IN ('回忆','提取','排队') THEN trace END) processed,
      count(*) FILTER (WHERE status='新增') created, count(*) FILTER (WHERE status IN ('更新','撤销')) updated,
      round(avg(ms) FILTER (WHERE kind='回忆'),1) average, count(*) FILTER (WHERE failed=1) failures,
      count(*) FILTER (WHERE status='已注入') success,
      count(*) FILTER (WHERE kind='注入' AND status IN ('已注入','超时','失败')) attempts
      FROM events WHERE space=? AND at>=?`).get(space, today);
    return { events: rows, stats, debugUntil: until(space) };
  }
  prune();
  const sweep = setInterval(prune, 60000).unref();
  return { add, group, report, list, get, debug, clear, forget, close: () => clearInterval(sweep) };
}

export function preview(query) {
  if (sensitive(query)) return '';
  return query.replace(/https?:\/\/\S+|[\w.+-]+@[\w.-]+|\d+|[a-z0-9_-]{12,}/gi, '***')
    .slice(0, Math.min(48, Math.floor(query.length * 0.7))) + '…';
}
