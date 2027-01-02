const root = document.querySelector('#root');
const modal = document.querySelector('#modal');
const notice = document.querySelector('#notice');
const $ = (selector) => document.querySelector(selector);
const esc = (s) =>
  String(s ?? '')
    .replaceAll('&', '&amp;')
    .replaceAll('<', '&lt;')
    .replaceAll('>', '&gt;')
    .replaceAll('"', '&quot;');
const paths = {
  logs: 'M4 3h16v18H4zM8 8h8M8 12h8M8 16h4',
  library: 'M3 4v16M8 4v16M12 5l5-1 4 15-5 1z',
  settings: 'M12 3 3 7v5q1 6 9 10 8-4 9-10V7zM8 12l3 3 5-6',
  sessions: 'M4 4h16v13H9l-5 4zM8 9h8M8 13h5',
  spark: 'M10 4Q10 13 2 14Q10 14 10 22Q11 14 18 14Q10 13 10 4ZM19 2v6M16 5h6',
  recall: 'M18 18l4 4M20 11a9 9 0 1 1-18 0 9 9 0 0 1 18 0M11 7v4l3 2',
  config: 'M3 7h4m4 0h10M3 17h10m4 0h4M11 7a2 2 0 1 1-4 0 2 2 0 1 1 4 0M17 17a2 2 0 1 1-4 0 2 2 0 1 1 4 0',
  space: 'm12 3 10 5-10 5L2 8zM2 12l10 5 10-5M2 16l10 5 10-5',
  logout: 'M10 4H4v16h6M9 12h12m-4-4 4 4-4 4',
  plus: 'M12 4v16M4 12h16',
  search: 'M18 18l4 4M20 11a9 9 0 1 1-18 0 9 9 0 0 1 18 0',
  edit: 'M15 5l4 4M4 20l5-1L21 7l-4-4L5 15z',
  close: 'M5 5l14 14M5 19 19 5',
  delete: 'M3 6h18M9 6V3h6v3M5 6l1 15h12l1-15M10 10v7m4-7v7',
  arrow: 'M3 12h18m-6-6 6 6-6 6',
  lock: 'M5 10h14v11H5zM8 10V7a4 4 0 0 1 8 0v3M12 15v2',
  copy: 'M9 9h12v12H9zM5 15H3V3h12v2',
};
const icon = (name, size = 19) =>
  `<svg aria-hidden="true" width="${size}" height="${size}" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.75" stroke-linecap="round" stroke-linejoin="round"><path d="${paths[name]}"/></svg>`;
const brand = `<div class="brand"><svg width="42" height="42" viewBox="0 0 44 44" aria-hidden="true">
  <rect width="44" height="44" rx="14" fill="#126856"/><path fill="#d2f5de" d="M7 28Q20 1 31 10Q20 13 18 24L12 28Z"/><path fill="#fff" d="M16 30Q29 11 37 19Q32 17 28 29L23 33Z"/><path stroke="#fff" stroke-width="2" fill="none" d="M7 31Q15 28 20 32T36 31"/></svg>
  <div><strong>忆屿</strong><small>Personal Memory</small></div></div>`;
const pages = {
  library: '记忆库',
  spark: '对话提取',
  recall: '回忆',
  logs: '运行日志',
  settings: '记忆设置',
  sessions: '会话管理',
  config: '模型设置',
  space: '工作区',
};
let spaceId = localStorage.getItem('space') || 'default';
let spaces,
  current,
  categories,
  config,
  timer,
  view,
  listSequence = 0,
  renderSequence = 0;
let query = '',
  category = '',
  nature = '',
  page = 1;
const date = (value) => new Date(value).toLocaleString('zh-CN', { dateStyle: 'medium', timeStyle: 'short' });
const options = (list, selected) =>
  list.map((s) => `<option ${selected === s ? 'selected' : ''}>${esc(s)}</option>`).join('');
function notify(text, error = false) {
  clearTimeout(timer);
  notice.textContent = text;
  notice.hidden = false;
  notice.className = error ? 'error' : '';
  timer = setTimeout(() => (notice.hidden = true), 4000);
}
async function request(path, method = 'GET', data) {
  const response = await fetch('/api/' + path, {
    method,
    headers: { 'Content-Type': 'application/json', 'X-Workspace': spaceId },
    body: JSON.stringify(data),
  });
  const json = await response.json();
  if (response.status === 401 && path !== 'login') location.reload();
  if (!response.ok) throw new Error(json.error);
  return json;
}
// 用分层山脊和水面倒影绘制自适应的湖岛插画。
function paint() {
  const canvas = $('canvas');
  if (!canvas) return;
  const c = canvas.getContext('2d');
  const w = (canvas.width = canvas.clientWidth * 2);
  const h = (canvas.height = canvas.clientHeight * 2);
  const wide = w > h * 1.2;
  const u = Math.min(w, h * 1.5);
  const left = wide ? Math.max(w * 0.45, w - h * 3.5) : 0;
  const sky = c.createLinearGradient(0, 0, 0, h);
  ['#d3ede6', '#f5f2d9', '#a6d5c6'].forEach((color, i) => sky.addColorStop(i / 2, color));
  c.fillStyle = sky;
  c.fillRect(0, 0, w, h);
  let seed = 123;
  const rand = () => (seed = (seed * 16807) % 2147483647) / 2147483647;
  c.fillStyle = '#fff9db';
  c.beginPath();
  c.arc(w - u * 0.32, h * 0.36, u * 0.115, 0, Math.PI * 2);
  c.fill();
  const layers = ['#b9d8cc', '#8bbcae', '#5a9c8e', '#30776c', '#19574f'];
  layers.forEach((fill, i) => {
    c.fillStyle = fill;
    c.beginPath();
    c.moveTo(left, h * 0.72);
    for (let x = left; x <= w + 2; x += 2) {
      const t = (x - left) / (w - left);
      const side = i % 2 ? t : 1 - t;
      const y =
        h *
          (0.61 + i * 0.055 - 0.28 * side + 0.06 * Math.sin(11 * t + i * 4) + 0.018 * Math.sin(t * 35 + i)) +
        rand() * u * 0.008;
      c.lineTo(x, Math.min(h * 0.72, y));
    }
    c.lineTo(w, h * 0.72);
    c.fill();
  });
  c.save();
  c.beginPath();
  c.rect(0, h * 0.72, w, h * 0.28);
  c.clip();
  c.globalAlpha = 0.32;
  c.translate(0, h * 1.44);
  c.scale(1, -1);
  c.drawImage(canvas, 0, 0);
  c.restore();
  for (let i = 0; i < 160; i++) {
    c.fillStyle = 'rgba(255,255,239,' + rand() * 0.7 + ')';
    c.fillRect(left + rand() * (w - left), h * (0.72 + rand() * 0.28), rand() * u * 0.13, 1 + rand() * 2);
  }
  for (let i = 0; i < 4; i++) {
    const x = w - u * (0.44 + rand() * 0.24),
      y = h * (0.25 + rand() * 0.12),
      r = u * (0.014 + rand() * 0.012);
    c.beginPath();
    c.moveTo(x - r, y);
    c.quadraticCurveTo(x - r * 0.3, y, x, y + r * 0.4);
    c.quadraticCurveTo(x + r * 0.3, y, x + r, y - r * 0.15);
    c.strokeStyle = '#416b62';
    c.lineWidth = u * 0.004;
    c.stroke();
  }
  if (wide) {
    const fade = c.createLinearGradient(left - 1, 0, left + (w - left) * 0.55, 0);
    fade.addColorStop(0, '#dcefe5');
    fade.addColorStop(1, '#dcefe500');
    c.fillStyle = fade;
    c.fillRect(0, 0, w, h);
  }
}
window.addEventListener('resize', paint);
function gate({ configured, local }) {
  const setup = !configured;
  root.innerHTML = `<div class="login"><div class="gate">
    <div class="art"><canvas></canvas>${brand}</div>
    <form class="stack" id="login"><div><h1>${setup ? '创建管理密码' : '欢迎回来'}</h1>
    <p>${setup ? (local ? '设定密码，开启你的个人记忆库。' : '请先在服务器本机打开网站并设置管理密码。') : '登录你的个人记忆库'}</p></div>
    ${
      setup && !local
        ? ''
        : `<label>管理密码<input type="password" name="password" minlength="8" maxlength="256" placeholder="至少 8 个字符" autocomplete="${setup ? 'new' : 'current'}-password" required></label>
    ${setup ? '<label>确认密码<input type="password" name="again" placeholder="再次输入密码" autocomplete="new-password" required></label>' : ''}
    <button class="primary">${setup ? '创建并进入' : '登录'}${icon('arrow')}</button><p class="error small"></p>`
    }</form>
    </div></div>`;
  paint();
  $('#login').onsubmit = async (e) => {
    e.preventDefault();
    const form = e.target;
    try {
      const { password, again } = Object.fromEntries(new FormData(form));
      if (setup && password !== again) throw new Error('两次输入的密码不一致');
      await request(setup ? 'setup' : 'login', 'POST', { password });
      await render();
    } catch (error) {
      form.querySelector('.error').textContent = error.message;
    }
  };
}
function resetFilters() {
  query = '';
  category = '';
  nature = '';
  page = 1;
}
async function render() {
  clearInterval(logTimer);
  const seq = ++renderSequence;
  const data = await request('spaces');
  if (seq !== renderSequence) return;
  spaces = data.spaces;
  categories = data.categories;
  current = spaces.find((s) => s.id === spaceId) || spaces[0];
  spaceId = current.id;
  localStorage.setItem('space', spaceId);
  view = Object.hasOwn(pages, location.hash.slice(1)) ? location.hash.slice(1) : 'library';
  const mode = current.incognito ? '无痕模式' : current.paused ? '记忆已暂停' : '记忆已开启';
  root.innerHTML = `<div class="shell"><aside>${brand}
    <div class="row workspace"><select id="spaces" aria-label="切换工作区">${spaces.map((s) => `<option value="${s.id}" ${spaceId === s.id ? 'selected' : ''}>${esc(s.name)}</option>`).join('')}</select>
    <button class="icon" title="创建工作区" data-do="newSpace">${icon('plus')}</button></div>
    <nav>${Object.entries(pages)
      .map(
        ([key, title]) =>
          `<button data-page="${key}" class="${view === key ? 'active' : ''}">${icon(key)}${title}</button>`,
      )
      .join('')}</nav>
    <div class="foot"><div class="row status"><i class="dot ${current.paused || current.incognito ? 'off' : ''}"></i>${mode}</div>
    <button class="plain" data-do="logout" title="退出登录">${icon('logout')}<span>退出登录</span></button></div></aside>
    <main><header class="between"><h1>${pages[view]}</h1>${view === 'library' && !current.incognito ? `<button class="primary" data-do="new">${icon('plus')}新增记忆</button>` : ''}</header>
    ${view !== 'space' && (current.incognito || current.paused) ? `<div class="hint info">${mode} · ${current.incognito ? '已停止提取、回忆和写入' : '已停止自动提取'}，可在工作区设置中恢复。</div>` : ''}
    <section id="page"></section></main></div>`;
  const nav = $('nav');
  const selected = $('nav .active');
  if (nav.scrollWidth > nav.clientWidth) nav.scrollLeft = selected.offsetLeft - nav.clientWidth / 2;
  $('#spaces').onchange = (e) => {
    spaceId = e.target.value;
    root.replaceChildren();
    resetFilters();
    render().catch(fail);
  };
  if (view === 'config') {
    const settings = await request('config');
    if (seq !== renderSequence) return;
    config = settings;
  }
  await { library, spark, recall, logs: logsPage, settings: automationPage, sessions: sessionPage, config: settingsPage, space: spacePage }[view]();
}
function fail(error) {
  const box = modal.querySelector('p.error');
  if (!modal.open || !box) return notify(error.message, true);
  box.textContent = error.message;
  box.hidden = false;
  box.scrollIntoView({ block: 'nearest' });
}
function card(m, showScore = false) {
  return `<article class="card"><div class="between"><div class="row"><span class="badge">${esc(m.category)}</span>
    <span class="tag ${m.nature === '推测' ? 'guess' : ''}">${esc(m.nature)}</span>${m.locked ? '<small title="手动记忆优先">' + icon('lock', 15) + '</small>' : ''}</div>
    ${showScore ? `<small>相关度 ${m.relevance}%</small>` : `<small>${esc(m.source)}</small>`}</div>
    <div class="content">${esc(m.content)}</div>
    ${scopeText(m) ? `<p class="small">${esc(scopeText(m))}</p>` : ''}
    ${showScore ? `<small>${esc(m.reason)}</small>` : ''}${m.basis ? `<p class="small">判断依据 · ${esc(m.basis)}</p>` : ''}
    ${m.tags.length ? `<div class="tags">${m.tags.map((t) => `<button class="tag" data-tag="${esc(t)}"># ${esc(t)}</button>`).join('')}</div>` : ''}
    <footer class="between"><small>更新于 ${date(m.updatedAt)}</small><button class="plain" data-edit="${m.id}">${icon('edit', 15)}${current.incognito ? '详情' : '查看与编辑'}</button></footer></article>`;
}
async function library() {
  $('#page').innerHTML =
    `<div class="summary art"><canvas></canvas><div><span>全部记忆</span><b id="total">–</b></div><div><span>事实</span><b id="facts">–</b></div><div><span>推测</span><b id="guesses">–</b></div></div>
    <div class="filters"><div class="search">${icon('search')}<input id="search" aria-label="搜索记忆" type="search" value="${esc(query)}" placeholder="搜索记忆、标签或分类" maxlength="200"></div>
    <select aria-label="记忆性质" id="nature"><option value="">全部性质</option>${options(['事实', '推测'], nature)}</select></div>
    <div class="chips"></div><div id="list"></div>`;
  paint();
  let debounce;
  $('#search').oninput = (e) => {
    query = e.target.value;
    page = 1;
    clearTimeout(debounce);
    debounce = setTimeout(() => loadList().catch(fail), 220);
  };
  $('#nature').onchange = (e) => {
    nature = e.target.value;
    page = 1;
    loadList().catch(fail);
  };
  await loadList();
}
async function loadList() {
  if (view !== 'library') return;
  const seq = ++listSequence;
  const data = await request(
    'memories?' + new URLSearchParams({ q: query, nature, category, page, size: 12 }),
  );
  if (seq !== listSequence || view !== 'library') return;
  if (!data.items.length && page > 1) {
    page--;
    return loadList();
  }
  $('#total').textContent = data.all;
  $('#facts').textContent = data.all - data.inferred;
  $('#guesses').textContent = data.inferred;
  $('.chips').innerHTML = ['', ...categories]
    .map(
      (c) =>
        `<button class="chip ${category === c ? 'active' : ''}" data-category="${c}">${c || '全部'} <small>${c ? data.counts[c] : data.all}</small></button>`,
    )
    .join('');
  $('#list').innerHTML =
    `<div class="between list-top"><small>共 ${data.total} 条记忆</small><small>最近更新优先</small></div>` +
    (data.total
      ? `<div class="cards">${data.items.map((m) => card(m)).join('')}</div>${data.total > 12 ? `<div class="pages row"><button data-step="-1" ${page === 1 ? 'disabled' : ''}>上一页</button>${page} / ${Math.ceil(data.total / 12)}<button data-step="1" ${page * 12 >= data.total ? 'disabled' : ''}>下一页</button></div>` : ''}`
      : `<div class="empty"><div class="symbol">${icon(data.all ? 'search' : 'spark', 32)}</div><h3>${data.all ? '没有匹配的记忆' : '这里还没有记忆'}</h3>
    ${data.all ? '<button data-do="reset">清除筛选</button>' : current.incognito ? '' : `<p>手动添加第一条记忆，或从一段对话中提取。</p><button data-page="spark">${icon('spark')}从对话提取</button>`}</div>`);
}

function spark() {
  $('#page').innerHTML = `<div class="stack"><form class="panel stack form-area" id="spark">
    <label>输入或粘贴对话<textarea required name="text" rows="9" maxlength="16000" placeholder="用户：我平时喜欢拍胶片，最常用的是 35mm 镜头。&#10;助手：你通常拍什么题材？&#10;用户：主要是街头摄影。"></textarea></label>
    <p class="small">每位发言人另起一行，使用“用户：”和“助手：”标注。未标注的独立输入按你的发言处理。</p>
    <div class="hint">相关记忆和对话片段会发给提取模型。助手发言仅供理解语境。运行日志可查看处理结果。</div>
    <div class="between wrap"><button type="button" class="plain" data-page="config">${icon('config')}模型设置</button><button class="primary" ${current.incognito || current.paused ? 'disabled' : ''}>${icon('spark')}提取并保存</button></div>
    </form><div id="result"></div></div>`;
}
async function recall() {
  const seq = renderSequence;
  const settings = await request('settings');
  if (seq !== renderSequence) return;
  $('#page').innerHTML = `<div class="stack"><form class="panel stack form-area" id="recall">
    <label>你的问题<textarea name="query" required maxlength="1000" rows="3" placeholder="例如，我平时喜欢用什么镜头拍照？"></textarea></label>
    <div class="two"><label>最多回忆（条）<input type="number" name="limit" min="1" max="30" value="${settings.limit}" required></label><label>上下文上限（字符）<input name="maxChars" type="number" min="1" max="12000" value="${settings.maxChars}" required></label></div>
    <div class="actions"><button class="primary" ${current.incognito ? 'disabled' : ''}>${icon('recall')}开始回忆</button></div></form><div id="result"></div></div>`;
}
const experiments = { normal:'正常注入', search:'仅检索，不注入', slim:'精简注入', off:'关闭记忆' };
const modes = { normal: '正常', read: '只读 · 只回忆', write: '只写 · 只记忆', private: '无痕' };
const modeOptions = selected => Object.entries(modes).map(([key, title]) =>
  `<option value="${key}" ${key === selected ? 'selected' : ''}>${title}</option>`).join('');
const duration = ms => ms == null ? '—' : ms < 1000 ? ms + ' ms' : (ms / 1000).toFixed(2) + ' 秒';
const scopeText = m => [m.scope,m.scene,m.condition].filter(Boolean).join(' · ');
const reasonsText = reasons => Object.entries(reasons || {}).map(([key,n]) => key + ' × ' + n).join('、');
function sessionName(s) {
  return s.label || s.title || '未命名会话 · ' + date(s.activeAt);
}
let logTimer;
async function logsPage() {
  $('#page').innerHTML = `<div class="stack">
    <div class="between wrap"><h3>今日概览</h3><label class="check"><input type="checkbox" id="live" checked>每 5 秒刷新</label></div>
    <div class="metrics" id="stats"></div>
    <div class="stack panel"><div class="logFilters">
      <select id="kind" aria-label="日志类型"><option value="">全部类型</option>${options(['回忆','注入','排队','提取','变更','异常'])}</select>
      <select id="period" aria-label="日志时间"><option value="0">最近 30 天</option><option value="1">最近 1 小时</option><option value="24">最近 24 小时</option><option value="168">最近 7 天</option></select>
      <select id="sessionFilter" aria-label="日志会话"><option value="">全部会话</option></select>
      <button id="refreshLogs">刷新</button></div>
      <div id="timeline"></div><button id="older" hidden>加载更早记录</button></div>
    <div class="panel stack"><h3>日志与隐私</h3><p class="small">运行记录保留 30 天，详情与变更快照保留 7 天。调试会额外保存问题片段与注入文本，24 小时后自动关闭。关闭时清除调试内容。</p>
      <div class="between wrap"><small id="debugState"></small><button id="debug"></button></div>
      <div class="between wrap"><button id="exportLogs">按筛选导出匿名统计</button><button id="clearLogs" class="danger plain">清空日志</button></div></div></div>`;
  const list = $('#timeline');
  const live = $('#live');
  const debug = $('#debug');
  const older = $('#older');
  const sessionFilter = $('#sessionFilter');
  let sessionOptions;
  let cursor, generation = 0;
  const filters = () => new URLSearchParams({ kind: $('#kind').value, session: $('#sessionFilter').value,
    from: Number($('#period').value) ? Date.now() - Number($('#period').value) * 3600000 : '' });
  async function refresh(append = false) {
    if (!list.isConnected) return;
    const ticket = ++generation;
    const q = filters();
    if (append) { live.checked = false; q.set('before', cursor); }
    const [{ events, stats, debugUntil }, { sessions }] = await Promise.all([request('logs?' + q), request('sessions')]);
    if (!list.isConnected || ticket !== generation) return;
    const byId = new Map(sessions.map(s => [s.id, s]));
    const selected = q.get('session');
    if (selected && !byId.has(selected)) {
      sessionFilter.value = '';
      return refresh();
    }
    const names = sessions.map(s => `<option value="${s.id}">${esc(sessionName(s))}</option>`).join('');
    if (names !== sessionOptions) {
      sessionOptions = names;
      sessionFilter.innerHTML = '<option value="">全部会话</option>' + names;
      sessionFilter.value = selected;
    }
    const rate = stats.attempts ? Math.round(100 * stats.success / stats.attempts) + '%' : '—';
    $('#stats').innerHTML = Object.entries({ 处理轮次:stats.processed, 新增:stats.created, 更新:stats.updated,
      平均回忆:duration(stats.average), 注入成功率:rate, 异常:stats.failures })
      .map(([name,value]) => `<div><small>${name}</small><b>${value}</b></div>`).join('');
    const enabled = debugUntil > Date.now();
    $('#debugState').textContent = enabled ? '调试至 ' + date(debugUntil) : '调试已关闭';
    debug.textContent = enabled ? '关闭调试' : '开启调试';
    debug.disabled = current.incognito && !enabled;
    debug.onclick = async () => {
      if (!enabled && !confirm('调试期间将保存部分问题及实际注入的记忆，可能包含隐私。确认开启 24 小时？')) return;
      try { await request('logs/debug','PUT',{ enabled: !enabled }); await refresh(); } catch (e) { fail(e); }
    };
    if (!append) list.replaceChildren();
    for (const e of events) {
      const time = new Date(e.at).toLocaleString('zh-CN',{ month:'2-digit',day:'2-digit',hour:'2-digit',minute:'2-digit',second:'2-digit' });
      const session = byId.get(e.session);
      const label = session ? sessionName(session) : e.session ? '历史会话' : '管理页 / API';
      list.insertAdjacentHTML('beforeend', `<button data-event="${e.id}" class="event">
        <span class="badge">${esc(e.kind)}</span><span class="eventStatus ${e.failed ? 'error' : ''}">${esc(e.status)}<small title="${esc(label)}">${esc(label)}</small></span>
        <span>${duration(e.ms)}<small>${time}</small></span>${icon('arrow',16)}</button>`);
    }
    if (!list.childElementCount) list.innerHTML = '<p class="empty">当前筛选条件下还没有记录</p>';
    cursor = events.at(-1)?.id;
    older.hidden = events.length < 60;
  }
  for (const el of document.querySelectorAll('.logFilters select, #live')) el.onchange = () => refresh().catch(fail);
  $('#refreshLogs').onclick = () => refresh().catch(fail);
  older.onclick = () => refresh(true).catch(fail);
  $('#clearLogs').onclick = async () => {
    if (!confirm('清空当前工作区的所有日志和变更快照？清空后无法从日志撤销修改。')) return;
    try { await request('logs','DELETE'); await refresh(); } catch (e) { fail(e); }
  };
  $('#exportLogs').onclick = async () => {
    try {
      const data = await request('logs/export?' + filters());
      if (!list.isConnected) return;
      const a = document.createElement('a');
      a.href = URL.createObjectURL(new Blob([JSON.stringify(data,null,2)],{type:'application/json'}));
      a.download = 'memory-events.json';
      a.click();
      setTimeout(() => URL.revokeObjectURL(a.href), 5000);
    } catch (e) { fail(e); }
  };
  logTimer = setInterval(() => {
    if (live.checked && !document.hidden && !modal.open) refresh().catch(fail);
  }, 5000);
  await refresh();
}
async function showEvent(id, trace) {
  const seq = renderSequence;
  const first = id && await request('logs/' + id);
  if (seq !== renderSequence) return;
  const { events } = await request('logs?trace=' + encodeURIComponent(first?.trace || trace));
  if (!events.length) throw new Error('日志已清除或过期');
  if (seq !== renderSequence) return;
  const e = first || await request('logs/' + events[0].id);
  if (seq !== renderSequence) return;
  const d = e.detail || {};
  const fields = { intent:'问题类型',scene:'场景',total:'记忆总数',candidates:'候选数',limit:'最多条数',budget:'字符上限',
    chars:'生成字符',injectedChars:'实际注入字符',retrievalMs:'读取记忆',sortMs:'匹配与排序',buildMs:'构建上下文',
    registerMs:'核对会话',ingestMs:'提交与回忆',waitMs:'插件额外等待',firstMs:'模型首字',streamMs:'模型整轮流',totalMs:'发言至流结束',
    queuedMs:'排队等待',attempt:'第几次尝试',historyTurns:'参考历史轮数',messages:'本批用户发言',previous:'参考记忆数',
    modelMs:'提取模型',created:'新增',updated:'更新',ignored:'忽略' };
  const metrics = Object.entries(fields).filter(([k]) => d[k] != null && d[k] !== '').map(([k,label]) =>
    `<div class="between"><small>${label}</small><b>${k.endsWith('Ms') ? duration(d[k]) : esc(d[k])}</b></div>`).join('');
  const matches = rows => rows.map(m => `<div class="logMemory">${esc(m.content || '记忆已移除')}<small>${m.score ? m.score + '% · ' : ''}${esc(m.reason)}</small>
    ${m.content ? `<button type="button" class="plain small" data-edit="${m.id}">查看记忆</button>` : ''}</div>`).join('');
  const snapshot = (m,title) => m ? `<section class="hint"><b>${title} · ${esc(m.source)}</b><p>${esc(m.content)}</p><small>${esc([m.category,m.nature,scopeText(m),m.tags.join('、'),m.basis].filter(Boolean).join(' · '))}</small></section>` : '';
  const s = e.conversation;
  dialog('运行详情', `${s ? `<b class="session-id">${esc(s.label || s.title || '未命名会话')}</b>
    <small class="session-id">${esc(s.client)} · ${esc(s.conversationId)}</small>` : ''}
    <small class="session-id">${new Date(e.at).toLocaleString('zh-CN')} · 追踪编号 ${esc(e.trace)}</small>
    <div class="row wrap">${events.reverse().map(row => `<button type="button" class="chip ${row.id === e.id ? 'active' : ''}" data-event="${row.id}">${row.kind} · ${esc(row.status)}</button>`).join('')}</div>
    <div class="between"><h3>${esc(e.kind)} · ${esc(e.status)}</h3><b>${duration(e.ms)}</b></div>
    ${e.debug?.question ? `<p>问题片段 · ${esc(e.debug.question)}</p>` : ''}
    ${metrics ? `<div class="timings">${metrics}</div>` : ''}
    ${e.kind === '注入' ? `<p class="small">${d.streamFailed ? '模型流异常。' : ''}${d.firstMs == null ? '暂无首字回报。' : ''}插件等待与提交时间可能重叠。</p>` : ''}
    ${d.truncated ? '<small>已按字符上限裁剪或省略记忆</small>' : ''}
    ${d.selected ? `<h3>选中 ${d.selected.length} 条 · 当前内容</h3>${matches(d.selected)}<details><summary>排除原因（最多 40 条）</summary>${matches(d.excluded)}</details>` : ''}
    ${e.debug?.context ? `<h3>实际注入文本</h3><div class="context">${esc(e.debug.context)}</div>` : ''}
    ${d.reasons && reasonsText(d.reasons) ? `<p>跳过原因 · ${esc(reasonsText(d.reasons))}</p>` : ''}
    ${d.batch ? `<button type="button" data-trace="${d.batch}">查看合并后的提取</button>` : ''}
    ${d.traces?.length > 1 ? `<small>合并了 ${d.traces.length} 条发言</small>` : ''}
    ${snapshot(d.before,'修改前')}${snapshot(d.after,d.before ? '修改后' : '新增内容')}
    ${d.after ? `<div class="between"><button type="button" data-edit="${d.after.id}">查看当前记忆</button>${d.before && !current.incognito ? `<button type="button" data-undo="${e.id}">撤销此修改</button>` : ''}</div>` : ''}
    ${!e.detail && ['提取','注入','回忆','变更'].includes(e.kind) ? '<p class="small">无可用详情</p>' : ''}`,'eventDetail','');
  modal.scrollTop = 0;
}
async function sessionPage() {
  const seq = renderSequence;
  const { sessions } = await request('sessions');
  if (seq !== renderSequence) return;
  $('#page').innerHTML = `<div class="stack form-area">
    <div class="between"><p class="small">${esc(current.name)} · ${sessions.length} 个会话</p><button data-page="sessions">刷新</button></div>
    ${sessions.length ? sessions.map(s => `<article class="card stack">
      <div class="between"><h3 class="session-id">${esc(sessionName(s))}</h3><span class="badge">${modes[s.mode]}</span></div>
      <div class="between wrap"><small class="session-id">${esc(s.client)} · ${experiments[s.experiment]}${s.title || s.label ? ' · ' + date(s.activeAt) : ''}</small><button data-session="${s.id}">${icon('edit', 15)}管理</button></div></article>`).join('') :
      `<div class="empty"><div class="symbol">${icon('sessions', 32)}</div><h3>还没有会话</h3><p>连接 DSH Go 后，在这里管理每段对话的记忆模式。</p><button data-page="settings">前往记忆设置</button></div>`}
    </div>`;
}
async function refreshDevice() {
  const node = $('#device');
  const info = await request('tasks/status');
  if (!node?.isConnected) return;
  const home = spaces.find(s => s.id === info.home);
  node.innerHTML = `<div class="between wrap"><span class="badge">${info.paired ? '已配对' : '等待配对'}</span>
    <small>排队 ${info.queued} · 处理中 ${info.running}</small></div>
    ${info.paired ? `<p class="small">新会话工作区　${esc(home?.name)}<br>最近连接　${info.connectedAt ? date(info.connectedAt) : '等待设备发言'}</p>` :
      '<p class="small">在 DSH Go 的本机引擎中，打开「设置 → 插件 → 已安装 → 从本地导入」，选择下方安装包。重启引擎后刷新此处并确认配对。</p>'}
    ${info.requests.map(code => `<button data-pair="${code}">允许设备 · ${code}</button>`).join('')}
    ${info.last ? `<p class="hint">最近任务　${esc(info.last.summary)} · ${date(info.last.at)}</p>` : ''}
    <div class="between wrap"><a href="/dsh-personal-memory.tgz" download>下载 Android 插件包</a>
    ${info.mobilePackage ? '<a href="/personal-memory-arm64.tar.gz" download>下载 Ubuntu ARM64 服务包</a>' : ''}
    ${info.paired ? '<button data-pair="revoke" class="plain danger">断开设备</button>' : ''}</div>`;
}
async function automationPage() {
  const seq = renderSequence;
  const cfg = await request('settings');
  if (seq !== renderSequence) return;
  const toggle = (key, title) => `<label class="check"><input type="checkbox" name="${key}" ${cfg[key] ? 'checked' : ''}>${title}</label>`;
  const number = (key, title, min, max) => `<label>${title}<input type="number" name="${key}" min="${min}" max="${max}" value="${cfg[key]}" required></label>`;
  $('#page').innerHTML = `<div class="stack form-area">
    <section class="panel stack"><div class="between"><h2>DSH Go</h2><button data-do="refresh">刷新状态</button></div><div id="device" class="stack"></div></section>
    <form class="stack" id="automation"><section class="panel stack"><h2>${esc(current.name)}</h2>
      <div class="two">${toggle('autoRemember', '自动记忆')}${toggle('autoRecall', '自动回忆')}</div>
      <label>新会话默认模式<select name="defaultMode">${modeOptions(cfg.defaultMode)}</select></label>
      <p class="small">无痕时插件只核对会话标识。已有会话可在「会话管理」单独调整。</p></section>
    <section class="panel stack"><h2>回忆范围</h2><div class="two">
      ${number('limit','最多回忆（条）',1,30)}${number('maxChars','上下文上限（字符）',1,12000)}
      ${number('minRelevance','最低相关度（%）',0,100)}${number('recentTurns','最近用户发言（轮）',0,2)}
    </div>${toggle('includeInferred','允许回忆推测')}</section>
    <section class="panel stack"><h2>提取时参考的上下文</h2><p class="small">仅在内存中短暂保留同一会话的对话片段。设为 0 轮可关闭历史参考。助手发言只用于判断场景。</p><div class="two">
      ${number('contextTurns','历史轮数',0,12)}${number('contextChars','总字符上限',100,8000)}${number('contextMinutes','保留时间（分钟）',1,120)}</div></section>
    <section class="panel stack"><h2>后台提取</h2><div class="two">
      ${number('mergeSeconds','合并等待（秒）',0,120)}${number('concurrency','同时处理（个）',1,4)}
      ${number('queueLimit','排队上限（个）',1,100)}${number('timeoutSeconds','单次超时（秒）',1,300)}
      ${number('retries','失败重试（次）',0,5)}</div>
      <div class="actions"><button class="primary">保存记忆设置</button></div></section></form></div>`;
  await refreshDevice();
}
function settingsPage() {
  $('#page').innerHTML =
    `<form class="stack panel form-area" id="config"><div class="between"><h2>OpenAI 兼容接口</h2><span class="badge">${config.model ? '已配置' : '待配置'}</span></div>
    <label>Base URL<input required type="url" name="baseUrl" placeholder="https://example.com/v1" value="${esc(config.baseUrl)}"></label>
    <label>API Key<input type="password" name="apiKey" autocomplete="new-password" placeholder="${config.hasKey ? '已加密保存，留空沿用原密钥' : '本地免密服务可留空'}"></label>
    ${config.hasKey ? '<label class="check"><input type="checkbox" name="clear">清除已存密钥</label>' : ''}
    <label>模型名称<input required name="model" value="${esc(config.model)}" placeholder="填写服务商提供的模型 ID"></label>
    <div class="line"></div><div class="between"><h3>记忆提取提示词</h3><button type="button" class="plain small" data-do="default">恢复默认</button></div>
    <textarea name="prompt" aria-label="记忆提取提示词" rows="5" maxlength="4000" required>${esc(config.prompt)}</textarea>
    <p class="small">此配置供所有工作区共用。系统会自动附加记忆规则和 JSON 格式要求。</p>
    <div class="actions"><button value="test">测试连接</button><button class="primary" value="save">保存配置</button></div></form>`;
}
function spacePage() {
  $('#page').innerHTML =
    `<div class="stack form-area"><form class="panel stack" id="mode"><div class="between wrap"><h2>${esc(current.name)}</h2><button type="button" data-do="newSpace">${icon('plus')}新建工作区</button></div>
    <small>工作区 ID　${current.id}</small><div class="line"></div>
    <label class="check"><input type="checkbox" name="paused" ${current.paused ? 'checked' : ''}>暂停记忆</label><p class="small">暂停对话提取，仍可手动管理和回忆。</p>
    <label class="check"><input type="checkbox" name="incognito" ${current.incognito ? 'checked' : ''}>无痕模式</label><p class="small">停止自动提取、回忆、手动写入与备份操作。管理页仍可查看已有记忆。</p>
    <div class="actions"><button class="primary">保存模式</button></div></form>
    <form class="panel stack" id="backup"><h2>备份与恢复</h2><p class="small">加密备份包含当前工作区的记忆和去重指纹。恢复时会替换当前工作区的全部记忆。请妥善保管备份密码。</p>
    <label>备份密码<input type="password" autocomplete="new-password" name="password" minlength="8" maxlength="256" required placeholder="至少 8 个字符，恢复时使用同一密码"></label>
    <label>恢复文件<input class="file" type="file" name="file" accept=".pmbackup,.json"></label>
    <div class="actions"><button value="restore" ${current.incognito ? 'disabled' : ''}>恢复备份</button><button class="primary" value="backup" ${current.incognito ? 'disabled' : ''}>下载备份</button></div></form></div>`;
}
function dialog(title, body, id, save = '保存') {
  modal.innerHTML = `<form class="stack" id="${id}"><div class="between"><h2>${title}</h2><button type="button" class="plain icon" data-do="cancel" title="关闭">${icon('close')}</button></div>${body}
    <p class="error small" hidden></p><div class="actions"><button type="button" data-do="cancel">${save ? '取消' : '关闭'}</button>${save ? `<button class="primary">${save}</button>` : ''}</div></form>`;
  modal.showModal();
}
function edit(m = {}) {
  const existing = !!m.id;
  dialog(
    existing ? '记忆详情' : '新增记忆',
    `<input type="hidden" name="id" value="${m.id || ''}"><input type="hidden" name="updatedAt" value="${m.updatedAt || ''}">
    <label>记忆内容<textarea name="content" required maxlength="600" rows="4">${esc(m.content)}</textarea></label>
    <div class="two"><label>分类<select name="category">${options(categories, m.category || category)}</select></label><label>性质<select name="nature">${options(['事实', '推测'], m.nature)}</select></label></div>
    <label>标签<input name="tags" placeholder="用逗号分隔" value="${esc(m.tags?.join('，'))}"></label>
    <div class="two"><label>适用范围<select name="scope"><option value="">未限定</option>${options(['全局偏好','场景偏好','项目偏好','条件偏好'],m.scope)}</select></label>
    <label>场景或项目<input name="scene" maxlength="60" placeholder="例如，写作" value="${esc(m.scene)}"></label></div>
    <small>涉及纠错方式等交互偏好时，请指定适用范围。未限定的交互偏好会在回忆时跳过。</small>
    <label>触发条件<input name="condition" maxlength="100" placeholder="例如，明确要求校对" value="${esc(m.condition)}"></label>
    <label id="basis">判断依据（推测必填）<input name="basis" maxlength="180" value="${esc(m.basis)}"></label>
    ${
      existing
        ? `<div class="between"><small>来源　${esc(m.source)}${m.locked ? ' · 手动锁定' : ''}<br>创建　${date(m.createdAt)}<br>更新　${date(m.updatedAt)}</small>
    ${current.incognito ? '' : `<button type="button" class="danger plain" data-delete="${m.id}">${icon('delete')}删除</button>`}</div>`
        : ''
    }
    ${current.incognito ? '' : '<p class="small">手动保存后，模型无法再自动修改这条记忆。</p>'}`,
    'editor',
    current.incognito ? '' : '保存记忆',
  );
  const select = $('#editor select[name=nature]');
  select.onchange = () => {
    $('#basis input').required = select.value === '推测';
  };
  select.onchange();
  const fields = $('#editor').elements;
  fields.scope.onchange = () => {
    fields.scene.required = ['场景偏好','项目偏好'].includes(fields.scope.value);
    fields.condition.required = fields.scope.value === '条件偏好';
    fields.scene.disabled = fields.condition.disabled = fields.scope.value === '全局偏好';
  };
  fields.scope.onchange();
  if (current.incognito)
    modal.querySelectorAll('input,textarea,select').forEach((el) => (el.disabled = true));
}
function showResult(data, isRecall) {
  const items = isRecall ? data.items : [...data.created, ...data.updated];
  const summary = isRecall
    ? `回忆 ${items.length} 条记忆`
    : `新增 ${data.created.length} 条 · 更新 ${data.updated.length} 条 · 忽略 ${data.ignored} 条`;
  $('#result').innerHTML = `<div class="stack"><h3>${esc(data.skipped || summary)}</h3>
    ${data.detail ? `<p>${esc(data.detail.intent)} · ${esc(data.detail.scene || '无特定场景')} · ${duration(data.detail.ms)}</p>` : ''}
    ${reasonsText(data.reasons) ? `<p>跳过原因 · ${esc(reasonsText(data.reasons))}</p>` : ''}
    ${data.trace ? `<div><button data-trace="${data.trace}">查看运行详情</button></div>` : ''}
    ${data.context ? `<div class="panel stack"><div class="between"><h3>回忆上下文 · ${data.context.length} 字符</h3><button data-do="copy">${icon('copy')}复制</button></div><div class="context">${esc(data.context)}</div></div>` : ''}
    <div class="cards">${items.map((m) => card(m, isRecall)).join('')}</div></div>`;
}
async function submit(form, button) {
  const data = Object.fromEntries(new FormData(form));
  const action = button?.value;
  switch (form.getAttribute('id')) {
    case 'automation':
      for (const el of form.elements) {
        if (el.type === 'checkbox') data[el.name] = el.checked;
        if (el.type === 'number') data[el.name] = el.valueAsNumber;
      }
      await request('settings', 'PUT', data);
      notify('记忆设置已保存');
      break;
    case 'sessionEdit':
      await request('sessions/' + form.dataset.id, 'PUT', data);
      modal.close();
      await render();
      notify('会话设置已保存');
      break;
    case 'editor': {
      data.tags = data.tags
        .split(/[,，、]/)
        .map((t) => t.trim())
        .filter(Boolean);
      await request(data.id ? 'memories/' + data.id : 'memories', data.id ? 'PUT' : 'POST', data);
      modal.close();
      resetFilters();
      if (view === 'library') await render();
      else location.hash = 'library';
      notify('记忆已保存');
      break;
    }
    case 'newSpace': {
      const space = await request('spaces', 'POST', data);
      modal.close();
      root.replaceChildren();
      spaceId = space.id;
      resetFilters();
      await render();
      notify('已切换至新工作区');
      break;
    }
    case 'mode':
      await request('mode', 'PUT', { paused: !!data.paused, incognito: !!data.incognito });
      await render();
      notify('工作区模式已保存');
      break;
    case 'backup': {
      if (action === 'restore') {
        if (!data.file.size) throw new Error('请选择备份文件');
        if (!confirm('确定用备份替换当前工作区内的全部记忆吗？')) return;
        const file = JSON.parse(await data.file.text());
        if (!form.isConnected) return;
        const result = await request('restore', 'POST', { password: data.password, file });
        notify('已恢复 ' + result.restored + ' 条记忆');
      } else {
        const file = await request('backup', 'POST', { password: data.password });
        if (!form.isConnected) return;
        const a = document.createElement('a');
        a.href = URL.createObjectURL(new Blob([JSON.stringify(file)], { type: 'application/octet-stream' }));
        a.download = 'personal-memory-' + spaceId + '-' + new Date().toISOString().slice(0, 10) + '.pmbackup';
        a.click();
        setTimeout(() => URL.revokeObjectURL(a.href), 5000);
      }
      form.reset();
      break;
    }
    case 'config': {
      if (data.clear) data.apiKey = '';
      else if (!data.apiKey) delete data.apiKey;
      if (action === 'test') {
        await request('config/test', 'POST', data);
        notify('连接成功，模型已响应');
      } else {
        await request('config', 'PUT', data);
        await render();
        notify('模型配置已保存');
      }
      break;
    }
    case 'spark':
    case 'recall': {
      const isRecall = form.id === 'recall';
      $('#result').textContent = isRecall ? '正在回忆…' : '模型正在提取记忆…';
      try {
        const result = await request(isRecall ? 'recall' : 'conversations', 'POST', data);
        if (!form.isConnected) return;
        if (!isRecall && !result.skipped) form.reset();
        showResult(result, isRecall);
      } catch (e) {
        if (form.isConnected) $('#result').textContent = e.message;
      }
    }
  }
}
document.addEventListener('submit', async (e) => {
  e.preventDefault();
  const form = e.target;
  if (form.id === 'login') return;
  const buttons = form.querySelectorAll('button:not([type=button]):enabled');
  buttons.forEach((b) => (b.disabled = true));
  try {
    await submit(form, e.submitter);
  } catch (error) {
    if (modal.open) {
      const p = modal.querySelector('.error');
      p.hidden = false;
      p.textContent = error.message;
    } else fail(error);
  } finally {
    buttons.forEach((b) => (b.disabled = false));
  }
});
async function click(d) {
  if (d.event || d.trace) return showEvent(d.event, d.trace);
  if (d.undo && confirm('恢复修改前的内容并手动锁定这条记忆？')) {
    await request('logs/' + d.undo + '/undo','POST',{});
    modal.close();
    await render();
    notify('已撤销修改并锁定记忆');
  }
  if (d.session) {
    const seq = renderSequence;
    const s = await request('sessions/' + d.session);
    if (seq !== renderSequence) return;
    dialog('管理会话', `<p class="small session-id">${esc(s.client)} · ${esc(s.conversationId)}</p>
      ${s.title ? `<p class="session-id">对话标题 · ${esc(s.title)}</p>` : ''}
      <label>备注<input name="label" maxlength="60" value="${esc(s.label)}" placeholder="留空时显示对话标题"></label>
      <label>工作区<select name="space">${spaces.map(w => `<option value="${w.id}" ${w.id === s.space ? 'selected' : ''}>${esc(w.name)}</option>`).join('')}</select></label>
      <label>会话模式<select name="mode">${modeOptions(s.mode)}</select></label>
      <label>对照模式<select name="experiment">${Object.entries(experiments).map(([key,title]) => `<option value="${key}" ${s.experiment === key ? 'selected' : ''}>${title}</option>`).join('')}</select></label>
      <p class="small">仅检索和精简注入仍遵循会话读写权限。精简模式最多 3 条、280 字符。关闭记忆后停止读写与日志。</p>
      <p class="small">切换模式或工作区会取消这段会话的待处理任务。已有记忆保留在原工作区。</p>
      <button type="button" class="plain danger" data-forget="${s.id}">移除会话设置</button>`, 'sessionEdit');
    $('#sessionEdit').dataset.id = s.id;
  }
  if (d.forget && confirm('移除后，下次发言将按新会话默认模式处理。已有记忆会保留。确定移除？')) {
    await request('sessions/' + d.forget, 'DELETE');
    modal.close();
    await render();
  }
  if (d.pair && confirm(d.pair === 'revoke' ? '断开当前 DSH Go 设备？' : '允许这台设备使用忆屿？请确认配对码 ' + d.pair + '。新会话默认进入当前工作区。已有设备将断开。')) {
    await request('device', 'PUT', d.pair === 'revoke' ? { revoke: true } : { code: d.pair });
    await refreshDevice();
  }
  if (d.do === 'refresh') await refreshDevice();
  if (d.page) {
    if (d.page === view) return render();
    location.hash = d.page;
  }
  if (d.tag !== undefined) {
    resetFilters();
    query = d.tag;
    if (view === 'library') await render();
    else location.hash = 'library';
  }
  if (d.category !== undefined) {
    category = d.category;
    page = 1;
    await loadList();
  }
  if (d.step) {
    page += Number(d.step);
    await loadList();
  }
  if (d.edit) {
    const id = spaceId;
    const item = await request('memories/' + d.edit);
    if (id === spaceId) edit(item);
  }
  if (d.delete && confirm('删除这条记忆？再次提交相同对话也不会恢复。')) {
    await request('memories/' + d.delete, 'DELETE');
    modal.close();
    await render();
    notify('记忆已删除');
  }
  switch (d.do) {
    case 'logout':
      await request('logout', 'POST');
      location.reload();
      break;
    case 'new':
      edit();
      break;
    case 'newSpace':
      dialog(
        '新建工作区',
        '<label>工作区名称<input name="name" required maxlength="40" placeholder="例如，工作项目"></label>',
        'newSpace',
        '创建并切换',
      );
      break;
    case 'cancel':
      modal.close();
      break;
    case 'reset':
      resetFilters();
      await render();
      break;
    case 'default':
      $('#config textarea').value = config.defaultPrompt;
      break;
    case 'copy': {
      const node = $('.context');
      try {
        await navigator.clipboard.writeText(node.textContent);
        notify('已复制上下文');
      } catch {
        window.getSelection().selectAllChildren(node);
        notify('已选中上下文，请手动复制');
      }
    }
  }
}
document.addEventListener('click', (e) => {
  const button = e.target.closest('button');
  if (button) click(button.dataset).catch(fail);
});
window.addEventListener('hashchange', () => {
  if (current) {
    modal.close();
    render().catch(fail);
  }
});
try {
  const status = await request('status');
  if (status.loggedIn) await render();
  else gate(status);
} catch (e) {
  fail(e);
}
