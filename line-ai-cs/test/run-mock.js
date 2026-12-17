// 本機模擬測試：用假的 Google 服務跑 Code.gs，不會真的呼叫 LINE 或 Claude。
// 執行：node line-ai-cs/test/run-mock.js
const fs = require('fs'), path = require('path'), vm = require('vm'), assert = require('assert');

function makeEnv(claudeReply, opts = {}) {
  const sheets = {};
  const props = Object.assign({ WEBHOOK_KEY: 'k', LINE_CHANNEL_ACCESS_TOKEN: 't', ANTHROPIC_API_KEY: 'a', OWNER_EMAIL: 'o@example.com' }, opts.props || {});
  const cache = {}; const sent = { line: [], mail: [], claude: [] };
  const sheet = (name) => ({
    data: [],
    getLastRow() { return this.data.length; }, getLastColumn() { return this.data[0] ? this.data[0].length : 0; },
    getRange(r, c, nr, nc) { const self = this; nr = nr || 1; nc = nc || 1;
      return { setValues(v) { v.forEach((row, i) => { self.data[r - 1 + i] = row.slice(); }); return this; },
        setFontWeight() { return this; },
        getDisplayValues() { return self.data.slice(r - 1, r - 1 + nr).map(row => row.slice(c - 1, c - 1 + nc).map(x => x instanceof Date ? x.toISOString() : String(x ?? ''))); } }; },
    appendRow(row) { this.data.push(row); }, setFrozenRows() {}, autoResizeColumns() {} });
  const ss = { getSheetByName: n => sheets[n] || null, insertSheet: n => (sheets[n] = sheet(n)), getName: () => '測試店' };
  const ctx = {
    console, JSON, Math, Date, String, Number,
    SpreadsheetApp: { getActive: () => ss },
    PropertiesService: { getScriptProperties: () => ({ getProperty: k => props[k] ?? null, setProperty: (k, v) => { props[k] = v; } }) },
    CacheService: { getScriptCache: () => ({ get: k => cache[k] ?? null, put: (k, v) => { cache[k] = v; } }) },
    LockService: { getScriptLock: () => ({ waitLock() {}, releaseLock() {} }) },
    Utilities: { formatDate: () => '202612' },
    MailApp: { sendEmail: (...a) => sent.mail.push(a) },
    ContentService: { createTextOutput: t => t },
    UrlFetchApp: { fetch(url, o) {
      if (url.includes('api.line.me')) { sent.line.push(JSON.parse(o.payload)); return { getResponseCode: () => 200, getContentText: () => '{}' }; }
      const body = JSON.parse(o.payload); sent.claude.push(body);
      const r = typeof claudeReply === 'function' ? claudeReply(body) : claudeReply;
      return { getResponseCode: () => r.code || 200, getContentText: () => JSON.stringify(r.body) };
    } }
  };
  vm.createContext(ctx);
  vm.runInContext(fs.readFileSync(path.join(__dirname, '..', 'Code.gs'), 'utf8'), ctx);
  ctx.setupSheets();
  return { ctx, sent, props, cache, sheets };
}
const ok = text => ({ body: { content: [{ type: 'thinking', thinking: '' }, { type: 'text', text }], stop_reason: 'end_turn',
  usage: { input_tokens: 300, cache_read_input_tokens: 2000, cache_creation_input_tokens: 0, output_tokens: 120 } } });
const post = (env, text, uid = 'U1', id = Math.random().toString(), key = 'k') => env.ctx.doPost({ parameter: { key },
  postData: { contents: JSON.stringify({ events: [{ type: 'message', replyToken: 'r', webhookEventId: id, source: { type: 'user', userId: uid }, message: { id, type: 'text', text } }] }) } });

let n = 0; const t = (name, fn) => { fn(); n++; console.log('✓ ' + name); };

t('一般問題：呼叫 Claude、回覆 LINE、寫紀錄、記費用', () => {
  const e = makeEnv(ok('大哥你好～週日公休喔，週一到週六 08:30 開始。'));
  post(e, '週日有開嗎');
  assert.strictEqual(e.sent.claude.length, 1);
  const b = e.sent.claude[0];
  assert.strictEqual(b.model, 'claude-opus-5-5'); assert.strictEqual(b.output_config.effort, 'low');
  assert.ok(b.system[0].cache_control); assert.ok(b.system[0].text.includes('好運汽車保養廠'));
  assert.ok(!('thinking' in b) && !('temperature' in b));
  assert.ok(b.messages[0].content.includes('<customer_message>週日有開嗎</customer_message>'));
  assert.strictEqual(e.sent.line[0].messages[0].text, '大哥你好～週日公休喔，週一到週六 08:30 開始。');
  assert.strictEqual(e.sheets['對話紀錄'].data.length, 2);
  assert.ok(Number(e.props['cost_202612']) > 0);
});

t('網址密鑰錯誤：完全不處理', () => {
  const e = makeEnv(ok('x')); post(e, 'hi', 'U1', '1', 'wrong');
  assert.strictEqual(e.sent.claude.length + e.sent.line.length, 0);
});

t('同一事件重送：只回一次', () => {
  const e = makeEnv(ok('好')); post(e, 'hi', 'U1', 'same'); post(e, 'hi', 'U1', 'same');
  assert.strictEqual(e.sent.line.length, 1);
});

t('客人打「真人」：不叫 AI、通知老闆、之後 AI 安靜', () => {
  const e = makeEnv(ok('x')); post(e, '我要找真人');
  assert.strictEqual(e.sent.claude.length, 0); assert.strictEqual(e.sent.mail.length, 1);
  assert.ok(e.sent.line[0].messages[0].text.includes('老闆'));
  post(e, '在嗎'); assert.strictEqual(e.sent.line.length, 1); // 第二則不回
});

t('長句含「老闆」不誤判', () => {
  const e = makeEnv(ok('推薦基本保養')); post(e, '老闆推薦哪一種保養方案比較划算呢');
  assert.strictEqual(e.sent.claude.length, 1);
});

t('AI 回覆帶 [轉真人]：標記被拿掉、通知老闆', () => {
  const e = makeEnv(ok('這個價格我請老闆親自跟您說明喔！[轉真人]')); post(e, '最低可以算多少');
  assert.strictEqual(e.sent.line[0].messages[0].text, '這個價格我請老闆親自跟您說明喔！');
  assert.strictEqual(e.sent.mail.length, 1);
});

t('API 錯誤：回固定句並轉真人，不把錯誤丟給客人', () => {
  const e = makeEnv({ code: 529, body: { error: { type: 'overloaded_error' } } }); post(e, 'hi');
  assert.ok(e.sent.line[0].messages[0].text.includes('老闆')); assert.strictEqual(e.sent.mail.length, 1);
});

t('refusal：同樣轉真人', () => {
  const e = makeEnv({ body: { content: [], stop_reason: 'refusal', usage: { input_tokens: 10, output_tokens: 0 } } }); post(e, 'hi');
  assert.strictEqual(e.sent.mail.length, 1);
});

t('本月額度用完：AI 暫停、轉真人', () => {
  const e = makeEnv(ok('x'), { props: { MONTHLY_BUDGET_USD: '1', cost_202612: '1.5' } }); post(e, '請問營業時間');
  assert.strictEqual(e.sent.claude.length, 0); assert.strictEqual(e.sent.mail.length, 1);
});

t('第二則訊息會帶入最近對話', () => {
  const e = makeEnv(ok('好的')); post(e, '我想約保養'); post(e, '週三下午');
  assert.ok(e.sent.claude[1].messages[0].content.includes('客人：我想約保養'));
});

t('群組訊息不回', () => {
  const e = makeEnv(ok('x'));
  e.ctx.doPost({ parameter: { key: 'k' }, postData: { contents: JSON.stringify({ events: [{ type: 'message', replyToken: 'r', webhookEventId: 'g', source: { type: 'group', userId: 'U1' }, message: { id: 'g', type: 'text', text: 'hi' } }] }) } });
  assert.strictEqual(e.sent.line.length, 0);
});

t('費用計算：Opus 5.5 每則約 US$0.004', () => {
  const e = makeEnv(ok('x'));
  const c = e.ctx.usageCostUsd_({ input_tokens: 300, cache_read_input_tokens: 2000, output_tokens: 120 }, 'claude-opus-5-5');
  assert.ok(Math.abs(c - (300 * 4 + 2000 * 0.2 + 120 * 20) / 1e6) < 1e-12);
});
console.log(`\n全部 ${n} 項通過`);
