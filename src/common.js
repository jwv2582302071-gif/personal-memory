import { createHash, randomBytes, scryptSync, createCipheriv, createDecipheriv } from 'node:crypto';

export const categories = ['个人画像', '交互偏好', '兴趣爱好', '生活习惯', '知识技能', '项目', '灵感', '经验', '其他'];
export const now = () => new Date().toISOString();
export const hash = (value) => createHash('sha256').update(value).digest('hex');
export const normalize = (s) =>
  s
    .normalize('NFKC')
    .toLowerCase()
    .replace(/[\p{P}\p{Z}\s]/gu, '');
// 提交方有时只重复旧摘要的主句，忽略主语和不改变事实的频率助词。
export function statementKey(text) {
  const core = normalize(text.split(/[，,。；;]/)[0])
    .replace(/^(?:用户|我)/, '')
    .replace(/(?:都会|总会)/g, '');
  return core.length >= 6 ? hash('clause:' + core) : null;
}
export function check(ok, message, status = 400) {
  if (!ok) throw Object.assign(new Error(message), { status });
}
export function str(value, max, label, required = true) {
  check(
    typeof value === 'string' && value.trim().length <= max && (!required || value.trim()),
    label + '应为' + (required ? '1' : '0') + ' 到 ' + max + ' 个字符',
  );
  return value.trim();
}
export function limit(value, fallback, max) {
  const n = Number(value ?? fallback);
  check(Number.isInteger(n) && n > 0 && n <= max, '数量或长度超出范围，最大值为 ' + max);
  return n;
}
const secret =
  /(?:密码|口令|验证码|校验码|密钥|私钥|令牌|授权码|助记词|访问凭证|password|passcode|passwd|secret|api[ _-]?key|access[ _-]?key|token|bearer\s|otp\b|\bpin\b|sk-[\w-]{8,}|gh[pousr]_[\w]{12,}|AKIA[A-Z\d]{16}|eyJ[\w-]+\.[\w-]+\.|-----BEGIN|[a-z\d_+/-]{32,})/i;
export function sensitive(s) {
  const clean = s
    .normalize('NFKC')
    .replace(/[\u200B-\u200D\uFEFF]/g, '')
    .trim();
  return secret.test(clean) || /^\d{4,8}$/.test(clean);
}
export function safe(s) {
  check(!sensitive(s), '检测到可能的敏感凭据，请移除后再提交');
  return s;
}
export function memory(input) {
  const content = safe(str(input.content, 600, '记忆内容'));
  check(normalize(content).length, '记忆内容不能为空');
  const category = input.category ?? '其他';
  const nature = input.nature ?? '事实';
  check(categories.includes(category) && ['事实', '推测'].includes(nature), '分类或性质无效');
  const basis = safe(str(input.basis ?? '', 180, '依据', nature === '推测'));
  const tags = input.tags ?? [];
  check(Array.isArray(tags) && tags.length <= 10, '最多填写 10 个标签');
  const scope = input.scope ?? '';
  check(['', '全局偏好', '场景偏好', '项目偏好', '条件偏好'].includes(scope), '适用范围无效');
  const scene = safe(str(input.scene ?? '', 60, '场景或项目', ['场景偏好','项目偏好'].includes(scope)));
  const condition = safe(str(input.condition ?? '', 100, '条件', scope === '条件偏好'));
  const validated = [...new Set(tags.map((t) => safe(str(t, 24, '标签'))))];
  if (scope === '全局偏好') return { content, category, nature, basis, scope, scene: '', condition: '', tags: validated };
  return { content, category, nature, basis, scope: scope || (condition ? '条件偏好' : scene ? '场景偏好' : ''), scene, condition, tags: validated };
}
export function derive(password, salt) {
  return scryptSync(password, salt, 32, { N: 32768, maxmem: 64 * 1024 ** 2 });
}
export function seal(plain, key) {
  const iv = randomBytes(12);
  const cipher = createCipheriv('aes-256-gcm', key, iv);
  const body = Buffer.concat([cipher.update(plain, 'utf8'), cipher.final()]);
  return Buffer.concat([iv, cipher.getAuthTag(), body]).toString('base64');
}
export function open(box, key) {
  const buf = Buffer.from(box, 'base64');
  const cipher = createDecipheriv('aes-256-gcm', key, buf.subarray(0, 12));
  cipher.setAuthTag(buf.subarray(12, 28));
  return Buffer.concat([cipher.update(buf.subarray(28)), cipher.final()]).toString('utf8');
}
export function scopeKey(item) {
  return [item.scope, normalize(item.scene || ''), normalize(item.condition || '')].join('|');
}
