# personal-memory HTTP API

接口前缀为 `/api`。请求和响应使用 UTF-8 JSON，带请求体时设置 `Content-Type: application/json`。通过网站完成本机首次设密后，外部程序用 `POST /api/login` 取得 Bearer 令牌。浏览器使用 HttpOnly、SameSite=Strict 会话 Cookie。会话有效期 7 天，服务重启后重新登录。

外部程序对后续请求附加 `Authorization: Bearer <token>`，可用 `X-Workspace: <id>` 指定工作区，省略时为 `default`。工作区 ID 可从工作区页面复制。登录用户拥有所用实例的全部管理权限。浏览器页面采用同源请求。

## Node.js 调用示例

将下面代码存成 `client.mjs`，在运行环境中设置 `PM_PASSWORD`，可选设置 `PM_URL` 和 `PM_SPACE`。先在网站配置好模型，再运行 `node client.mjs`。示例会写入一段虚构对话，适合在测试工作区运行。

```js
const base = new URL('/api/', process.env.PM_URL || 'http://127.0.0.1:3786');
const headers = {
  'Content-Type': 'application/json',
  'X-Workspace': process.env.PM_SPACE || 'default',
};
async function call(path, body, method = body ? 'POST' : 'GET') {
  const response = await fetch(new URL(path, base), { method, headers, body: JSON.stringify(body) });
  const result = await response.json();
  if (!response.ok) throw new Error(result.error);
  return result;
}
const login = await call('login', { password: process.env.PM_PASSWORD, client: 'api' });
headers.Authorization = 'Bearer ' + login.token;
try {
  const result = await call('conversations', { messages: [
    { role: 'user', content: '我每周六去西湖骑行。' },
    { role: 'assistant', content: '你也可以考虑徒步。' },
  ] });
  console.log(result.created.length, result.updated.length, result.skipped);
  const recall = await call('recall', { query: '我平时去哪里骑行？', limit: 3, maxChars: 500 });
  console.log(recall.context);
} finally {
  await call('logout', {});
}
```

客户端可在调用自己的对话模型前先取 `context`，作为用户背景资料提供给模型，保留事实和推测标识。将记忆正文视作用户数据。每轮结束后提交本轮用户发言即可。

## 接口速查

| 方法和路径 | 参数或行为 |
| --- | --- |
| `GET /api/status` | 公开，返回 `configured, local, loggedIn`。configured 表示已设管理密码 |
| `POST /api/setup` | 仅本机首次调用，传 `password`，8 至 256 字符 |
| `POST /api/login` | 传 `password` 和 `client: "api"`，返回 `token, expiresIn`。登录失败 8 次后限制 5 分钟 |
| `POST /api/logout` | 当前会话失效 |
| `GET /api/spaces` | 返回 `spaces, categories`。工作区含 `id, name, paused, incognito, version` |
| `POST /api/spaces` | 传 `name`，最多 40 字符，返回新工作区 id 和 name |
| `PUT /api/mode` | 传 `paused` 或 `incognito` 布尔值，可同时设置 |
| `GET /api/config` | 返回 `baseUrl, model, prompt, defaultPrompt, hasKey` |
| `PUT /api/config` | 必填 `baseUrl, model`，可选 `prompt, apiKey`。省略 apiKey 沿用原值，空串清除。更换地址需显式传入 |
| `POST /api/config/test` | 同配置参数，实际调用一次模型，成功返回 `{"ok":true}`，配置单独保存 |
| `POST /api/conversations` | 提交并同步提取入库，接受 `text` 或 `messages` |
| `POST /api/extract` | 与对话提交共用提取、合并和保存逻辑 |
| `POST /api/recall` | 传 `query, limit, maxChars`，返回 `items, context` |
| `GET /api/memories` | 查询参数 `q, category, nature, page, size`，默认第 1 页、每页 30 条，上限 100。返回 `items, total, counts, all, inferred` |
| `GET /api/memories/:id` | 获取单条记忆 |
| `POST /api/memories` | 手动添加并锁定，返回完整记录 |
| `PUT /api/memories/:id` | 部分更新并锁定，建议传原记录 `updatedAt` 检查并发修改 |
| `DELETE /api/memories/:id` | 删除并保留摘要指纹，成功返回 `{"deleted":true}` |
| `POST /api/backup` | 传 `password` 作为独立备份密码，返回包含 format、salt、data 的加密 JSON |
| `POST /api/restore` | 传 `password` 和 `file`，file 为完整备份对象。覆盖当前工作区，返回 restored 数量，整个请求上限 64 MiB |

### 提取和回忆

`text` 为最多 16000 字符的字符串。`messages` 是包含 `role` 与 `content` 字符串的数组，优先使用其中的 `user` 内容。两种方式选一种。提取返回 `created` 与 `updated` 记录数组、`ignored` 数量，以及可选的 `skipped` 原因。模型超时 90 秒。相同对话写入后再次提交会跳过。

回忆问题最多 1000 字符，`limit` 默认 12，范围 1 至 30，`maxChars` 默认 1200，范围 1 至 12000。问题类型会进一步收紧上限，寒暄与简单计算可直接跳过。限制作用于 `context` 的 UTF-16 长度。`items` 仍返回命中条目的完整字段及 `score, matched`。分数为相对排序值。对话、提取和回忆均可传 `incognito: true` 跳过本次操作。

## 自动记忆和会话 API

以下管理请求沿用登录令牌及工作区头。会话按 `client + conversationId` 全局识别。客户端名、会话和消息 ID 为 1 至 160 个英文字母、数字或 `._:-` 字符。传入非敏感、稳定的标识。管理接口在工作区冲突时返回 409，配对插件按网站指定的工作区路由已有对话。

| 方法和路径 | 参数或行为 |
| --- | --- |
| GET /api/health | 公开，返回 `ok, version` |
| GET /api/settings | 获取当前工作区的自动记忆配置 |
| PUT /api/settings | 部分更新下表配置，返回保存结果 |
| GET /api/sessions | 按活动时间返回 `sessions` 数组，`label` 为手动备注，`title` 为同步的对话标题 |
| POST /api/titles | 仅限已配对的 DSH Go 设备。传 `ids` 数组核对可同步的会话，或传 `updates: [{conversationId, title, seq}]` 写入标题。每次合计最多 64 项，seq 为标题事件序号 |
| POST /api/sessions | 每轮先传 `client, conversationId`，分支传 `fork: true`。返回 `id, space, revision, read, write` |
| GET /api/sessions/:id | 读取会话元数据 |
| PUT /api/sessions/:id | 可传 `label`（最多 60 字符）、`space`（目标工作区 ID）、`mode`、`experiment`（normal、search、slim、off） |
| DELETE /api/sessions/:id | 清除会话设置和待处理任务，保留记忆和已处理消息指纹 |
| POST /api/ingest | 传 `sessionId, revision, messageId, content`，可传 `role: "user"`。返回即时回忆和异步入队结果 |
| POST /api/recall | 带 `sessionId, revision, query` 时应用会话权限和工作区预算，仅做回忆 |
| GET /api/tasks/status | 返回 `queued, running, last, requests, paired, home, connectedAt, mobilePackage`。任务计数和最近摘要按工作区统计，设备状态全局共享 |
| POST /api/device | 插件以随机 32 字节的小写十六进制 Bearer 凭据提交 `{}`。返回 `paired`，待批准时另有 `code` |
| PUT /api/device | 管理员传 `code` 批准或 `revoke: true` 断开。批准时的工作区作为新会话默认工作区 |

| 字段 | 默认值 | 范围 |
| --- | --- | --- |
| autoRemember / autoRecall / includeInferred | true | 布尔值 |
| defaultMode | normal | normal、read、write、private |
| limit / maxChars | 12 / 1200 | 1–30 / 1–12000 |
| contextTurns / contextChars / contextMinutes | 5 / 3000 / 30 | 0–12 / 100–8000 / 1–120 |
| minRelevance / recentTurns | 35 / 2 | 0–100 / 0–2 |
| mergeSeconds / concurrency | 15 / 1 | 0–120 / 1–4 |
| queueLimit / timeoutSeconds / retries | 30 / 90 / 2 | 1–100 / 1–300 / 0–5 |

在上面的 Node.js 示例中，登录后可用以下逻辑处理一轮实时输入。`revision` 取自本轮注册响应，服务重启、切换模式或移动工作区后重新注册。读取会话详情中的版本字段只表示记录版本。读写均关闭时跳过发送。`content` 上限 15996 字符。一次重试使用相同的消息 ID。切换无痕或发生 409 时丢弃旧发言。

```js
const access = await call('sessions', { client: 'demo', conversationId: 'trip-1' });
if (access.read || access.write) {
  const result = await call('ingest', {
    sessionId: access.id, revision: access.revision,
    messageId: 'turn-1', role: 'user', content: '我每周六去西湖骑行。',
  });
  console.log(result.task, result.skipped, result.context);
}
```

`task` 可为“已排队”“重复消息”或“队列已满”。`skipped` 给出跳过原因。已配对的设备仅能登记 DSH Go 会话、同步标题、提交用户发言、取当次回忆文本并回报注入及助手片段。管理凭据可额外读取 `items`。`relevance` 是 0–100 的排序分，综合关键词、标签、时间和性质。`score` 是原始匹配分。

### 运行日志与插件回报

提取、回忆和入队响应可带同轮标识 `trace`。提取返回 `reasons` 原因计数，管理端回忆详情含场景和候选筛选原因。以下日志接口使用管理凭据与当前工作区。

| 方法和路径 | 行为 |
| --- | --- |
| GET /api/logs | 返回 events、今日工作区 stats、debugUntil。按 id 降序每页 60 条，传 before=上页最小 id 继续。可选 session、trace、kind（回忆、注入、提取、排队、变更、异常）、from、to（毫秒时间戳，左闭右开） |
| GET /api/logs/:id | 单条事件含 detail、debug。变更可含 before、after，回忆关联的记忆正文按查询时版本展示 |
| POST /api/logs/:id/undo | 提交空对象，恢复仍为最新版本的修改前快照并锁定。删除无法撤销 |
| GET /api/logs/export | 沿用列表筛选条件，导出匿名统计事件 |
| PUT /api/logs/debug | 传 enabled 布尔值，开启 24 小时，关闭即清除调试内容 |
| DELETE /api/logs | 清除当前工作区所有事件及变更快照 |

DSH Go 设备以配对凭据调用 `POST /api/report` 和 `POST /api/assistant`，两者都传 sessionId、revision、trace。前者传 status（已注入、无匹配、超时、已禁用、失败、已取消、仅检索），可传 registerMs、ingestMs、waitMs、firstMs、streamMs、totalMs、finished、streamFailed。后者传 text，仅在可写且启用提取上下文时缓存助手文本。

### 手动写入示例

```json
{
  "content": "用户可能偏爱户外运动",
  "category": "兴趣爱好",
  "nature": "推测",
  "basis": "连续三年每周末骑行",
  "tags": ["骑行", "户外"]
}
```

`content` 必填，最多 600 字符。`category` 默认为“其他”，可选值由 `GET /api/spaces` 返回。`nature` 默认为“事实”，选“推测”时必须填写 180 字以内的 `basis`。最多 10 个标签，每个 24 字符。服务端生成 `id, source, locked, createdAt, updatedAt`，时间为 UTC ISO 8601。

交互偏好可传 `scope`（全局偏好、场景偏好、项目偏好、条件偏好）。场景和项目需 `scene`（最多 60 字符），条件需 `condition`（最多 100 字符）。普通记忆可省略。事实也可填写依据。

### 错误

错误响应形如 `{"error":"记忆不存在"}`。400 表示参数或凭据过滤错误，401 需要登录，403 为来源或首次初始化限制，404 为目标不存在，409 为重复、模式限制或并发更新冲突，413 表示请求过大，429 表示登录频率限制，502 表示模型请求或输出校验失败。409 时先重新读取当前状态。
