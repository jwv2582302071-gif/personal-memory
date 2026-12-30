import { DatabaseSync } from 'node:sqlite';
import { mkdirSync, existsSync, readFileSync, writeFileSync } from 'node:fs';
import { randomBytes, randomUUID } from 'node:crypto';
import { join } from 'node:path';
import { check, hash, normalize, memory, now, derive, seal, open, str, safe, statementKey } from './common.js';

export function createStore(dir) {
  mkdirSync(dir, { recursive: true, mode: 0o700 });
  const keyPath = join(dir, 'model.key');
  const db = new DatabaseSync(join(dir, 'memory.sqlite'));
  db.exec(`
    PRAGMA busy_timeout=5000;
    PRAGMA journal_mode=WAL;
    PRAGMA foreign_keys=ON;
    PRAGMA secure_delete=ON;
    CREATE TABLE IF NOT EXISTS settings (name TEXT PRIMARY KEY, value TEXT NOT NULL);
    CREATE TABLE IF NOT EXISTS spaces (
      id TEXT PRIMARY KEY, name TEXT UNIQUE NOT NULL, paused INTEGER DEFAULT 0,
      incognito INTEGER DEFAULT 0, version INTEGER DEFAULT 0
    );
    INSERT OR IGNORE INTO spaces(id,name) VALUES ('default','个人空间');
    CREATE TABLE IF NOT EXISTS memories (
      space TEXT REFERENCES spaces(id), id TEXT, content TEXT, category TEXT,
      nature TEXT, basis TEXT, tags TEXT, source TEXT, locked INTEGER,
      createdAt TEXT, updatedAt TEXT, fingerprint TEXT,
      PRIMARY KEY(space,id), UNIQUE(space,fingerprint)
    );
    CREATE TABLE IF NOT EXISTS fingerprints (
      space TEXT REFERENCES spaces(id), kind TEXT, digest TEXT,
      PRIMARY KEY(space,kind,digest)
    );
  `);
  function transaction(fn) {
    db.exec('BEGIN IMMEDIATE');
    try {
      const result = fn();
      db.exec('COMMIT');
      return result;
    } catch (error) {
      db.exec('ROLLBACK');
      throw error;
    }
  }
  const get = (name) => db.prepare('SELECT value FROM settings WHERE name=?').get(name)?.value;
  transaction(() => db.exec(`
    CREATE TABLE IF NOT EXISTS memory_settings (
      space TEXT PRIMARY KEY REFERENCES spaces(id), config TEXT NOT NULL
    );
    CREATE TABLE IF NOT EXISTS client_sessions (
      id TEXT PRIMARY KEY, client TEXT NOT NULL, conversationId TEXT NOT NULL,
      space TEXT NOT NULL REFERENCES spaces(id), mode TEXT NOT NULL, label TEXT NOT NULL,
      activeAt TEXT NOT NULL, revision TEXT NOT NULL, UNIQUE(client,conversationId)
    );
    CREATE TABLE IF NOT EXISTS processed_messages (
      space TEXT REFERENCES spaces(id), digest TEXT NOT NULL, PRIMARY KEY(space,digest)
    );
  `));
  const preferences = (space) => JSON.parse(
    db.prepare('SELECT config FROM memory_settings WHERE space=?').get(space)?.config || '{}',
  );
  function savePreferences(space, config) {
    db.prepare('INSERT OR REPLACE INTO memory_settings VALUES (?,?)').run(space, JSON.stringify(config));
  }
  const sessionById = (id) => db.prepare('SELECT * FROM client_sessions WHERE id=?').get(id);
  function register(client, conversationId, space, mode, device) {
    return db.prepare(`INSERT INTO client_sessions VALUES (?,?,?,?,?,?,?,?)
      ON CONFLICT(client,conversationId) DO UPDATE SET activeAt=excluded.activeAt
      WHERE client_sessions.space=excluded.space OR ? RETURNING *`)
      .get(randomUUID(), client, conversationId, space, mode, '', now(), randomUUID(), Number(device));
  }
  function changeSession({ id, space, mode, label }) {
    return db.prepare('UPDATE client_sessions SET space=?,mode=?,label=?,revision=? WHERE id=? RETURNING *')
      .get(space, mode, label, randomUUID(), id);
  }
  const clientSessions = (space) => db.prepare(
    'SELECT * FROM client_sessions WHERE space=? ORDER BY activeAt DESC',
  ).all(space);
  const deleteSession = (id) => db.prepare('DELETE FROM client_sessions WHERE id=?').run(id);
  const processed = (space, digest) => !!db.prepare(
    'SELECT 1 FROM processed_messages WHERE space=? AND digest=?',
  ).get(space, digest);
  function finishMessages(space, digests) {
    const insert = db.prepare('INSERT OR IGNORE INTO processed_messages VALUES (?,?)');
    for (const digest of digests) insert.run(space, digest);
  }
  const set = (name, value) => db.prepare('INSERT OR REPLACE INTO settings VALUES (?,?)').run(name, value);
  if (!existsSync(keyPath) && !get('key'))
    writeFileSync(keyPath, randomBytes(32), { flag: 'wx', mode: 0o600 });
  const key = readFileSync(keyPath);
  function spaces() {
    return db
      .prepare('SELECT * FROM spaces ORDER BY rowid')
      .all()
      .map((row) => ({
        ...row,
        paused: !!row.paused,
        incognito: !!row.incognito,
      }));
  }
  function addSpace(name) {
    name = safe(str(name, 40, '工作区名称'));
    check(!spaces().some((s) => s.name === name), '工作区已存在', 409);
    const id = randomUUID();
    db.prepare('INSERT INTO spaces(id,name) VALUES (?,?)').run(id, name);
    return { id, name };
  }
  function mode(space, paused, incognito) {
    check(typeof paused === 'boolean' && typeof incognito === 'boolean', '模式参数无效');
    db.prepare('UPDATE spaces SET paused=?,incognito=?,version=version+1 WHERE id=?').run(
      Number(paused),
      Number(incognito),
      space,
    );
  }
  function list(space) {
    return db
      .prepare('SELECT * FROM memories WHERE space=? ORDER BY updatedAt DESC,rowid DESC')
      .all(space)
      .map(({ fingerprint, space, ...m }) => ({ ...m, tags: JSON.parse(m.tags), locked: !!m.locked }));
  }
  function mark(space, kind, digest) {
    db.prepare('INSERT OR IGNORE INTO fingerprints VALUES (?,?,?)').run(space, kind, digest);
  }
  function seen(space, kind, digest) {
    return !!db
      .prepare('SELECT 1 FROM fingerprints WHERE space=? AND kind=? AND digest=?')
      .get(space, kind, digest);
  }
  function touch(space) {
    db.prepare('UPDATE spaces SET version=version+1 WHERE id=?').run(space);
  }
  function retire(space, content) {
    mark(space, 'retired', hash(normalize(content)));
    const clause = statementKey(content);
    if (clause) mark(space, 'retired', clause);
  }
  function put(space, input, previous, auto = false, restored = false) {
    const item = memory(input);
    const digest = hash(normalize(item.content));
    const id = restored ? input.id : (previous?.id ?? randomUUID());
    check(
      !db.prepare('SELECT 1 FROM memories WHERE space=? AND fingerprint=? AND id<>?').get(space, digest, id),
      '已有相同记忆',
      409,
    );
    if (previous && normalize(previous.content) !== normalize(item.content)) {
      retire(space, previous.content);
    }
    const updatedAt = restored ? input.updatedAt : now();
    const createdAt = restored ? input.createdAt : (previous?.createdAt ?? updatedAt);
    const source = restored ? input.source : auto ? '对话提取' : previous ? '手动修正' : '手动添加';
    const locked = restored ? input.locked : !auto;
    db.prepare('INSERT OR REPLACE INTO memories VALUES (?,?,?,?,?,?,?,?,?,?,?,?)').run(
      space,
      id,
      item.content,
      item.category,
      item.nature,
      item.basis,
      JSON.stringify(item.tags),
      source,
      Number(locked),
      createdAt,
      updatedAt,
      digest,
    );
    touch(space);
    return { id, ...item, source, locked, createdAt, updatedAt };
  }
  function remove(space, item) {
    retire(space, item.content);
    db.prepare('DELETE FROM memories WHERE space=? AND id=?').run(space, item.id);
    touch(space);
    return { deleted: true };
  }
  function backup(space, password) {
    const salt = randomBytes(16).toString('hex');
    const fingerprints = db.prepare('SELECT kind,digest FROM fingerprints WHERE space=?').all(space);
    const data = JSON.stringify({ memories: list(space), fingerprints });
    return { format: 'personal-memory-v1', salt, data: seal(data, derive(password, salt)) };
  }
  function restore(space, password, file) {
    let payload;
    try {
      check(file.format === 'personal-memory-v1', '版本错误');
      payload = JSON.parse(open(file.data, derive(password, file.salt)));
      check(Array.isArray(payload.memories) && Array.isArray(payload.fingerprints), '无效数据');
    } catch {
      check(false, '备份文件无效或备份密码错误');
    }
    return transaction(() => {
      db.prepare('DELETE FROM memories WHERE space=?').run(space);
      db.prepare('DELETE FROM fingerprints WHERE space=?').run(space);
      db.prepare('DELETE FROM processed_messages WHERE space=?').run(space);
      for (const { kind, digest } of payload.fingerprints) {
        check(['retired', 'processed'].includes(kind) && /^[a-f0-9]{64}$/.test(digest), '无效指纹');
        mark(space, kind, digest);
      }
      const ids = new Set();
      for (const m of payload.memories) {
        check(
          /^[0-9a-f-]{36}$/.test(m.id) &&
            !ids.has(m.id) &&
            typeof m.locked === 'boolean' &&
            ['手动添加', '手动修正', '对话提取'].includes(m.source) &&
            typeof m.createdAt === 'string' && typeof m.updatedAt === 'string' &&
            Number.isFinite(Date.parse(m.createdAt)) &&
            Number.isFinite(Date.parse(m.updatedAt)),
          '备份记录无效',
        );
        ids.add(m.id);
        put(space, m, null, false, true);
      }
      touch(space);
      return { restored: ids.size };
    });
  }
  return {
    get,
    set,
    preferences, savePreferences, register, sessionById, changeSession, clientSessions, deleteSession,
    processed, finishMessages,
    transaction,
    spaces,
    addSpace,
    mode,
    list,
    put,
    remove,
    mark,
    seen,
    backup,
    restore,
    readKey: () => (get('key') ? open(get('key'), key) : ''),
    saveKey: (value) => set('key', value ? seal(value, key) : ''),
    close: () => db.close(),
  };
}
