import { DatabaseSync, backup } from 'node:sqlite';
import { copyFileSync, mkdirSync, renameSync, constants, chmodSync } from 'node:fs';
import { resolve, join } from 'node:path';
import { fileURLToPath } from 'node:url';

if (process.platform !== 'win32') process.umask(0o077);
const dir = resolve(process.env.PM_DATA_DIR || fileURLToPath(new URL('./data/', import.meta.url)));
const target = join(dir, 'snapshot-' + Date.now());
const staging = target + '.partial';
const source = new DatabaseSync(join(dir, 'memory.sqlite'), { readOnly: true });
try {
  mkdirSync(staging, { mode: 0o700 });
  const file = join(staging, 'memory.sqlite');
  await backup(source, file);
  const snapshot = new DatabaseSync(file);
  try {
    snapshot.exec('PRAGMA journal_mode=DELETE');
    if (snapshot.prepare('PRAGMA integrity_check').get().integrity_check !== 'ok') {
      throw new Error('快照完整性校验未通过');
    }
  } finally {
    snapshot.close();
  }
  const key = join(staging, 'model.key');
  copyFileSync(join(dir, 'model.key'), key, constants.COPYFILE_EXCL);
  chmodSync(key, 0o600);
  renameSync(staging, target);
  console.log('完整快照已保存到', target);
} finally {
  source.close();
}
