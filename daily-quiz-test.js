// daily-quiz-test.js —— 今日选择题练习（独立每日题库、离线答题、错题本、跨天）测试
const fs = require('fs');
const path = require('path');
const vm = require('vm');
const assert = require('assert');

const store = {};
const listeners = {};
const appEl = {
  _html: '',
  set innerHTML(v) { this._html = v; },
  get innerHTML() { return this._html; },
  addEventListener: function (type, fn) { (listeners[type] = listeners[type] || []).push(fn); },
  querySelectorAll: function () { return []; }
};
const elements = {};
const document = {
  getElementById: function (id) {
    if (id === 'app') return appEl;
    return elements[id] || null;
  },
  createElement: function () { return { className: '', textContent: '', style: {}, setAttribute: function () {}, select: function () {} }; },
  body: { appendChild: function () {}, removeChild: function () {} }
};
const window = { scrollTo: function () {}, scrollY: 0, confirm: function () { return true; } };
const localStorage = {
  getItem: function (k) { return Object.prototype.hasOwnProperty.call(store, k) ? store[k] : null; },
  setItem: function (k, v) { store[k] = String(v); }
};
const navigator = { clipboard: { writeText: function () { return Promise.resolve(); } } };

function pad(n) { return n < 10 ? '0' + n : String(n); }
function todayKey() {
  const d = new Date();
  return d.getFullYear() + '-' + pad(d.getMonth() + 1) + '-' + pad(d.getDate());
}
function addDaysKey(dateStr, days) {
  const d = new Date(dateStr + 'T00:00:00');
  d.setDate(d.getDate() + days);
  return d.getFullYear() + '-' + pad(d.getMonth() + 1) + '-' + pad(d.getDate());
}

function fullNote(id, title) {
  const suffix = id.toLowerCase();
  return {
    id: id, title: title, categoryId: 'cognition', status: 'published',
    reviewStatus: 'needs_review', reviewDate: todayKey(), reviewCount: 4,
    createdAt: '2026-12-01T00:00:00.000Z', updatedAt: '2026-12-02T00:00:00.000Z',
    tags: [], sourceText: '原文 ' + id, relatedIds: [],
    what: '完整知-' + suffix, why: '完整因-' + suffix, principle: '完整理-' + suffix,
    relation: '完整联-' + suffix, reflection: '完整证-' + suffix,
    application: '完整用-' + suffix, thought: '完整思-' + suffix
  };
}
function shortNote(id, title) {
  return {
    id: id, title: title, categoryId: 'cognition', status: 'published',
    reviewStatus: 'unmastered', reviewDate: todayKey(), reviewCount: 0,
    createdAt: '2026-12-01T00:00:00.000Z', updatedAt: '2026-12-02T00:00:00.000Z',
    tags: [], sourceText: '', relatedIds: [],
    what: '短知-' + id, why: '', principle: '', relation: '', reflection: '', application: '', thought: ''
  };
}
function seed(notes, records) {
  store['pkm_web_v1'] = JSON.stringify({
    version: 1,
    notes: notes,
    records: records || [],
    briefRecords: [], qaRecords: [], relations: [], learning: [],
    settings: { dailyCount: 20 }, dailyTask: null, seeded: false
  });
  delete store['dailyQuizRecords'];
}
function db() { return JSON.parse(store['pkm_web_v1']); }
function dailyRecords() { return store['dailyQuizRecords'] ? JSON.parse(store['dailyQuizRecords']) : {}; }
function todayRecord() { return dailyRecords()[todayKey()] || null; }

const ctx = {
  document, window, localStorage, navigator, console,
  setTimeout: function () { return 0; }, clearTimeout: function () {},
  setInterval: function () { return 0; }, clearInterval: function () {},
  alert: function () {}, confirm: function () { return true; },
  Blob: function () {}, FileReader: function () {},
  URL: { createObjectURL: function () { return ''; }, revokeObjectURL: function () {} }
};
ctx.globalThis = ctx;

const bundle = [
  fs.readFileSync(path.join(__dirname, 'taxonomy.js'), 'utf8'),
  fs.readFileSync(path.join(__dirname, 'relationTypes.js'), 'utf8'),
  fs.readFileSync(path.join(__dirname, 'storage.js'), 'utf8'),
  fs.readFileSync(path.join(__dirname, 'questions.js'), 'utf8'),
  fs.readFileSync(path.join(__dirname, 'doubao.js'), 'utf8'),
  fs.readFileSync(path.join(__dirname, 'app.js'), 'utf8'),
  'globalThis.__TestQuestions = Questions;'
].join('\n;\n');
vm.runInNewContext(bundle, ctx, { filename: 'pkm-web-daily-quiz-bundle.js' });

function html() { return appEl.innerHTML; }
function click(action, dataset) {
  const el = { dataset: Object.assign({ action: action }, dataset || {}) };
  const target = {
    closest: function (sel) { return sel === '[data-action]' ? el : null; },
    classList: { contains: function () { return false; } }
  };
  (listeners.click || []).forEach(function (fn) { fn({ target: target }); });
}
function openReview() {
  click('go-tab', { tab: 'home' });
  click('open-review');
}
function answerQuestion(record, index, correctly) {
  const q = record.questions[index];
  const option = correctly
    ? q.options.find(function (o) { return o.key === q.answerKey; })
    : q.options.find(function (o) { return o.key !== q.answerKey; });
  click('daily-quiz-option', { key: option.key, text: option.text });
  click('daily-quiz-submit');
}

let passed = 0;
let failed = 0;
function test(name, fn) {
  try { fn(); passed += 1; console.log('PASS ' + name); }
  catch (e) { failed += 1; console.log('FAIL ' + name + ': ' + (e && e.message)); }
}

test('复习中心显示今日选择题练习，并生成当天 10 道不重复题目', function () {
  seed([fullNote('n1', '知识 A'), fullNote('n2', '知识 B'), fullNote('n3', '知识 C')]);
  const before = JSON.stringify({ notes: db().notes, records: db().records });
  openReview();
  assert.ok(html().indexOf('今日选择题练习') >= 0);
  assert.ok(html().indexOf('今日练习 0/10') >= 0);
  assert.ok(html().indexOf('开始今日练习') >= 0);
  const rec = todayRecord();
  assert.ok(rec);
  assert.strictEqual(rec.date, todayKey());
  assert.strictEqual(rec.questions.length, 10);
  assert.strictEqual(rec.questionIds.length, 10);
  assert.strictEqual(new Set(rec.questionIds).size, 10);
  assert.strictEqual(JSON.stringify({ notes: db().notes, records: db().records }), before, '生成题目不能改动知识或复习记录');
});

test('同一天刷新或再次进入复习中心，题目保持不变', function () {
  seed([fullNote('n1', '知识 A'), fullNote('n2', '知识 B'), fullNote('n3', '知识 C')]);
  openReview();
  const first = todayRecord();
  openReview();
  const second = todayRecord();
  assert.deepStrictEqual(second.questionIds, first.questionIds);
  assert.strictEqual(second.date, first.date);
});

test('开始今日练习、选择答案并提交，进度和错题记录保存', function () {
  seed([fullNote('n1', '知识 A'), fullNote('n2', '知识 B'), fullNote('n3', '知识 C')]);
  openReview();
  const before = db();
  const rec = todayRecord();
  const q = rec.questions[0];
  const wrong = q.options.find(function (o) { return o.key !== q.answerKey; });
  click('start-daily-quiz');
  assert.ok(html().indexOf('第 1 题 / 10 题') >= 0);
  click('daily-quiz-option', { key: wrong.key, text: wrong.text });
  click('daily-quiz-submit');
  const after = todayRecord();
  assert.strictEqual(after.answers[q.id].correct, false);
  assert.strictEqual(after.completedCount, 1);
  assert.strictEqual(after.wrongCount, 1);
  assert.strictEqual(after.accuracy, 0);
  assert.ok(html().indexOf('回答错误') >= 0);
  const notes = db().notes;
  const beforeNotes = before.notes;
  assert.strictEqual(notes[0].reviewStatus, beforeNotes[0].reviewStatus, '每日练习不得修改正式复习状态');
  assert.strictEqual(notes[0].reviewDate, beforeNotes[0].reviewDate, '每日练习不得修改正式复习日期');
  assert.strictEqual(notes[0].reviewCount, beforeNotes[0].reviewCount, '每日练习不得修改正式复习次数');
  const wrongRecords = db().records.filter(function (r) { return r.questionId === q.id && r.correct === false; });
  assert.strictEqual(wrongRecords.length, 1, '答错题应加入现有错题本记录');
  click('back');
  assert.ok(html().indexOf('错题本 1 题') >= 0);
  click('review-tab', { tab: 'wrong' });
  assert.ok(html().indexOf(q.stem) >= 0, '错题应出现在现有错题本题目列表');
});

test('支持中途退出并从下一道未答题继续，不会重复计入已完成题', function () {
  seed([fullNote('n1', '知识 A'), fullNote('n2', '知识 B'), fullNote('n3', '知识 C')]);
  openReview();
  const rec = todayRecord();
  const q = rec.questions[0];
  const correct = q.options.find(function (o) { return o.key === q.answerKey; });
  click('start-daily-quiz');
  click('daily-quiz-option', { key: correct.key, text: correct.text });
  click('daily-quiz-submit');
  click('daily-quiz-next');
  assert.ok(html().indexOf('第 2 题 / 10 题') >= 0);
  click('back');
  assert.ok(html().indexOf('今日练习 1/10') >= 0);
  assert.ok(html().indexOf('继续今日练习') >= 0);
  click('start-daily-quiz');
  assert.ok(html().indexOf('第 2 题 / 10 题') >= 0);
  assert.strictEqual(todayRecord().completedCount, 1);
});

test('优先使用未做过的题目；已答题不足时再补足', function () {
  seed([fullNote('n1', '知识 A'), fullNote('n2', '知识 B'), fullNote('n3', '知识 C')]);
  openReview();
  const first = todayRecord();
  const oldIds = first.questionIds;
  const main = db();
  oldIds.forEach(function (id, index) {
    main.records.push({ id: 'seen_' + index, type: 'quiz_answer', questionId: id, correct: true, createdAt: new Date().toISOString() });
  });
  store['pkm_web_v1'] = JSON.stringify(main);
  delete store['dailyQuizRecords'];
  openReview();
  const second = todayRecord();
  assert.strictEqual(second.questions.length, 10);
  assert.strictEqual(second.questions.some(function (q) { return oldIds.indexOf(q.id) > -1; }), false, '有 11 道未答题时应全部优先未答题');
});

test('题库不足 10 道时抽取全部可用题目，不抛错', function () {
  seed([shortNote('s1', '短知识 1'), shortNote('s2', '短知识 2'), shortNote('s3', '短知识 3'), shortNote('s4', '短知识 4')]);
  openReview();
  assert.ok(html().indexOf('今日选择题练习') >= 0);
  const rec = todayRecord();
  assert.strictEqual(rec.questions.length, 4);
  assert.ok(html().indexOf('今日练习 0/4') >= 0);
  click('start-daily-quiz');
  assert.ok(html().indexOf('第 1 题 / 4 题') >= 0);
});

test('跨日期时生成新的当天记录，保留前一天记录', function () {
  seed([fullNote('n1', '知识 A'), fullNote('n2', '知识 B'), fullNote('n3', '知识 C')]);
  openReview();
  const first = todayRecord();
  const yesterday = addDaysKey(todayKey(), -1);
  const all = dailyRecords();
  all[yesterday] = first;
  delete all[todayKey()];
  store['dailyQuizRecords'] = JSON.stringify(all);
  openReview();
  const second = todayRecord();
  assert.ok(second);
  assert.strictEqual(second.date, todayKey());
  assert.ok(dailyRecords()[yesterday], '前一天记录应保留');
  assert.strictEqual(second.questions.length, 10);
});

test('完成全部题目后显示今日选择题练习完成统计', function () {
  seed([fullNote('n1', '知识 A'), fullNote('n2', '知识 B'), fullNote('n3', '知识 C')]);
  openReview();
  click('start-daily-quiz');
  for (let i = 0; i < 10; i += 1) {
    const rec = todayRecord();
    answerQuestion(rec, i, true);
    if (i < 9) click('daily-quiz-next');
  }
  click('daily-quiz-next');
  assert.ok(html().indexOf('今日选择题练习已完成') >= 0);
  assert.ok(html().indexOf('总题数') >= 0);
  assert.ok(html().indexOf('正确题数') >= 0);
  assert.ok(html().indexOf('错误题数') >= 0);
  assert.ok(html().indexOf('正确率') >= 0);
  const final = todayRecord();
  assert.strictEqual(final.completedCount, 10);
  assert.strictEqual(final.correctCount, 10);
  assert.strictEqual(final.wrongCount, 0);
  assert.strictEqual(final.accuracy, 100);
});

test('错题本不重复创建同一道题的错题记录', function () {
  seed([fullNote('n1', '知识 A'), fullNote('n2', '知识 B'), fullNote('n3', '知识 C')]);
  openReview();
  const q = todayRecord().questions[0];
  const main = db();
  main.records.push({ id: 'existing_wrong', type: 'quiz_answer', questionId: q.id, noteId: q.noteId, field: q.field, correct: false, createdAt: new Date(Date.now() - 1000).toISOString() });
  store['pkm_web_v1'] = JSON.stringify(main);
  click('start-daily-quiz');
  const wrong = q.options.find(function (o) { return o.key !== q.answerKey; });
  click('daily-quiz-option', { key: wrong.key, text: wrong.text });
  click('daily-quiz-submit');
  assert.strictEqual(db().records.filter(function (r) { return r.questionId === q.id && r.correct === false; }).length, 1);
});

test('原有随时练入口仍可用', function () {
  seed([fullNote('n1', '知识 A'), fullNote('n2', '知识 B'), fullNote('n3', '知识 C')]);
  openReview();
  assert.ok(html().indexOf('随时练') >= 0);
  click('start-practice');
  assert.ok(html().indexOf('复习答题') >= 0);
});

console.log('\ndaily-quiz-test.js 结果: ' + passed + ' passed, ' + failed + ' failed');
process.exit(failed ? 1 : 0);
