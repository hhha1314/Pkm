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
  'globalThis.__TestQuestions = Questions;',
  'globalThis.__TestDB = DB;'
].join('\n;\n');
vm.runInNewContext(bundle, ctx, { filename: 'pkm-web-daily-quiz-bundle.js' });

function html() { return appEl.innerHTML; }
function withFakeToday(date, fn) {
  const original = ctx.__TestDB.todayKey;
  ctx.__TestDB.todayKey = function () { return date; };
  try { return fn(); }
  finally { ctx.__TestDB.todayKey = original; }
}
function withRandom(value, fn) {
  const math = vm.runInContext('Math', ctx);
  const original = math.random;
  math.random = function () { return value; };
  try { return fn(); }
  finally { math.random = original; }
}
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
  assert.ok(html().indexOf('今日练习：0/10') >= 0);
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
  assert.ok(html().indexOf('今日练习：1/10') >= 0);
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
  assert.ok(html().indexOf('今日练习：0/4') >= 0);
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

test('每日复习题量设置为 5 时独立每日选择题仍为 10 题，修改设置不重写当天记录', function () {
  seed([fullNote('n1', '知识 A'), fullNote('n2', '知识 B'), fullNote('n3', '知识 C')]);
  const main = db();
  main.settings.dailyCount = 5;
  store['pkm_web_v1'] = JSON.stringify(main);
  openReview();
  const first = todayRecord();
  assert.strictEqual(first.questions.length, 10);
  assert.strictEqual(db().dailyTask.limit, 5, '正式每日任务应使用当天的 dailyCount 设置');
  const firstIds = first.questionIds.slice();
  click('open-settings');
  click('set-daily-count', { count: 20 });
  assert.strictEqual(db().settings.dailyCount, 20);
  assert.strictEqual(db().dailyTask.limit, 5, '修改设置不应重建当天正式任务');
  assert.deepStrictEqual(todayRecord().questionIds, firstIds, '修改设置不应重抽独立每日选择题');
  openReview();
  assert.deepStrictEqual(todayRecord().questionIds, firstIds);
  assert.strictEqual(todayRecord().questions.length, 10);
});

test('当天记录不足 10 题时，后续新增知识不会补抽或改写当天记录', function () {
  seed([shortNote('s1', '短知识 1'), shortNote('s2', '短知识 2'), shortNote('s3', '短知识 3'), shortNote('s4', '短知识 4')]);
  openReview();
  const before = todayRecord();
  assert.strictEqual(before.questions.length, 4);
  const main = db();
  main.notes.push(fullNote('n5', '知识 5'), fullNote('n6', '知识 6'), fullNote('n7', '知识 7'));
  store['pkm_web_v1'] = JSON.stringify(main);
  openReview();
  const after = todayRecord();
  assert.deepStrictEqual(after.questionIds, before.questionIds);
  assert.strictEqual(after.questions.length, 4);
});

test('新日期生成每日选择题时不改写历史日期记录、答案和统计', function () {
  seed([fullNote('n1', '知识 A'), fullNote('n2', '知识 B'), fullNote('n3', '知识 C')]);
  openReview();
  click('start-daily-quiz');
  answerQuestion(todayRecord(), 0, true);
  const original = todayRecord();
  assert.strictEqual(original.completedCount, 1);
  const yesterday = addDaysKey(todayKey(), -1);
  const oldRecord = JSON.parse(JSON.stringify(original));
  oldRecord.date = yesterday;
  const all = dailyRecords();
  all[yesterday] = oldRecord;
  delete all[todayKey()];
  store['dailyQuizRecords'] = JSON.stringify(all);
  openReview();
  const oldAfter = dailyRecords()[yesterday];
  assert.deepStrictEqual(oldAfter, oldRecord);
  assert.strictEqual(oldAfter.completedCount, 1);
  const newToday = todayRecord();
  assert.ok(newToday);
  assert.strictEqual(newToday.date, todayKey());
  assert.strictEqual(newToday.completedCount, 0);
  assert.strictEqual(newToday.questions.length, 10);
});

test('跨午夜后重新渲染显示新日期题目，旧日期题目和进度不污染新日期', function () {
  seed([fullNote('n1', '知识 A'), fullNote('n2', '知识 B'), fullNote('n3', '知识 C')]);
  openReview();
  const oldRecord = todayRecord();
  const oldQuestion = oldRecord.questions[0];
  const oldOption = oldQuestion.options[0];
  const oldSnapshot = JSON.parse(JSON.stringify(oldRecord));
  const main = db();
  oldRecord.questionIds.forEach(function (id, index) {
    main.records.push({ id: 'old_seen_' + index, type: 'quiz_answer', questionId: id, correct: true, createdAt: new Date().toISOString() });
  });
  store['pkm_web_v1'] = JSON.stringify(main);
  click('start-daily-quiz');
  const tomorrow = addDaysKey(todayKey(), 1);
  withFakeToday(tomorrow, function () {
    click('daily-quiz-option', { key: oldOption.key, text: oldOption.text });
    const newRecord = dailyRecords()[tomorrow];
    assert.ok(newRecord, '跨午夜应读取或生成新日期记录');
    assert.strictEqual(newRecord.date, tomorrow);
    assert.strictEqual(newRecord.completedCount, 0);
    assert.strictEqual(newRecord.questionIds.indexOf(oldQuestion.id), -1, '新日期应优先抽取未做题');
    assert.ok(html().indexOf(newRecord.questions[0].stem) >= 0, '应显示新日期题目');
    assert.ok(html().indexOf('第 1 题 / ' + newRecord.questions.length + ' 题') >= 0, '新日期应从第一题开始');
    assert.strictEqual(html().indexOf('is-selected'), -1, '旧日期选择不得污染新日期');
    assert.deepStrictEqual(dailyRecords()[todayKey()], oldSnapshot, '旧日期记录不得被修改');
    const newQuestion = newRecord.questions[0];
    click('daily-quiz-option', { key: newQuestion.options[0].key, text: newQuestion.options[0].text });
    click('daily-quiz-submit');
    assert.strictEqual(dailyRecords()[tomorrow].completedCount, 1, '新日期应能正常答题并保存进度');
    assert.deepStrictEqual(dailyRecords()[todayKey()], oldSnapshot, '新日期答题不得修改旧日期记录');
  });
});

test('跨午夜前已选择但未提交的旧答案不会提交到新日期', function () {
  seed([fullNote('n1', '知识 A'), fullNote('n2', '知识 B'), fullNote('n3', '知识 C')]);
  openReview();
  const oldRecord = todayRecord();
  const oldQuestion = oldRecord.questions[0];
  click('start-daily-quiz');
  click('daily-quiz-option', { key: oldQuestion.options[0].key, text: oldQuestion.options[0].text });
  const tomorrow = addDaysKey(todayKey(), 1);
  withFakeToday(tomorrow, function () {
    click('daily-quiz-submit');
    const newRecord = dailyRecords()[tomorrow];
    assert.ok(newRecord, '跨午夜提交应读取或生成新日期记录');
    assert.deepStrictEqual(newRecord.answers, {});
    assert.strictEqual(newRecord.completedCount, 0);
    assert.strictEqual(dailyRecords()[todayKey()].answers[oldQuestion.id], undefined);
    assert.ok(html().indexOf(newRecord.questions[0].stem) >= 0, '应显示新日期题目');
    assert.strictEqual(html().indexOf('回答正确'), -1);
    assert.strictEqual(html().indexOf('回答错误'), -1);
  });
});

test('跨午夜后不沿用前一天答题结果页状态', function () {
  seed([fullNote('n1', '知识 A'), fullNote('n2', '知识 B'), fullNote('n3', '知识 C')]);
  openReview();
  click('start-daily-quiz');
  answerQuestion(todayRecord(), 0, true);
  assert.ok(html().indexOf('回答正确') >= 0);
  const tomorrow = addDaysKey(todayKey(), 1);
  withFakeToday(tomorrow, function () {
    click('daily-quiz-next');
    const newRecord = dailyRecords()[tomorrow];
    assert.ok(newRecord, '跨午夜应读取或生成新日期记录');
    assert.strictEqual(newRecord.completedCount, 0);
    assert.ok(html().indexOf(newRecord.questions[0].stem) >= 0, '应显示新日期第一题');
    assert.ok(html().indexOf('第 1 题 / ' + newRecord.questions.length + ' 题') >= 0, '新日期应从第一题开始');
    assert.strictEqual(html().indexOf('回答正确'), -1, '不得沿用旧日期结果页');
    assert.strictEqual(html().indexOf('今日选择题练习已完成'), -1, '不得错误进入完成页');
    assert.strictEqual(dailyRecords()[todayKey()].completedCount, 1, '旧日期进度应保留');
  });
});

test('跨午夜旧索引大于新日期题目数时，不误显示完成并显示新日期题目', function () {
  seed([fullNote('n1', '知识 A'), fullNote('n2', '知识 B'), fullNote('n3', '知识 C')]);
  openReview();
  click('start-daily-quiz');
  for (let i = 0; i < 9; i += 1) {
    answerQuestion(todayRecord(), i, true);
    click('daily-quiz-next');
  }
  const oldRecord = todayRecord();
  const oldQuestion = oldRecord.questions[9];
  assert.strictEqual(oldRecord.completedCount, 9);
  const main = db();
  main.notes = [shortNote('s1', '短知识 1'), shortNote('s2', '短知识 2'), shortNote('s3', '短知识 3'), shortNote('s4', '短知识 4')];
  store['pkm_web_v1'] = JSON.stringify(main);
  const tomorrow = addDaysKey(todayKey(), 1);
  withFakeToday(tomorrow, function () {
    click('daily-quiz-option', { key: oldQuestion.options[0].key, text: oldQuestion.options[0].text });
    const newRecord = dailyRecords()[tomorrow];
    assert.ok(newRecord, '跨午夜应生成新日期记录');
    assert.strictEqual(newRecord.questions.length, 4);
    assert.ok(html().indexOf(newRecord.questions[0].stem) >= 0, '应显示新日期第一题');
    assert.ok(html().indexOf('第 1 题 / 4 题') >= 0, '应从新日期第一题开始');
    assert.strictEqual(html().indexOf('今日选择题练习已完成'), -1, '不得沿用旧索引误显示完成');
    assert.strictEqual(dailyRecords()[todayKey()].completedCount, 9, '旧日期进度应保留');
  });
});

test('历史每日记录中抽到但未回答的题目不计入已做，后续仍优先未做题', function () {
  seed([fullNote('n1', '知识 A'), fullNote('n2', '知识 B'), fullNote('n3', '知识 C')]);
  const pool = ctx.__TestQuestions.buildPracticePool(db().notes);
  const drawnUnanswered = pool[0];
  const main = db();
  pool.slice(1).forEach(function (q, index) {
    main.records.push({ id: 'seen_' + index, type: 'quiz_answer', questionId: q.id, correct: true, createdAt: new Date().toISOString() });
  });
  store['pkm_web_v1'] = JSON.stringify(main);
  const oldDate = addDaysKey(todayKey(), -1);
  const oldRecords = {};
  oldRecords[oldDate] = {
    date: oldDate,
    questionIds: [drawnUnanswered.id],
    questions: [JSON.parse(JSON.stringify(drawnUnanswered))],
    answers: {},
    answerIds: [],
    completedIds: [],
    completedCount: 0,
    correctCount: 0,
    wrongCount: 0,
    accuracy: 0,
    status: 'in_progress',
    createdAt: new Date().toISOString(),
    updatedAt: new Date().toISOString()
  };
  store['dailyQuizRecords'] = JSON.stringify(oldRecords);
  withRandom(0, function () { openReview(); });
  const newRecord = todayRecord();
  assert.ok(newRecord);
  assert.strictEqual(newRecord.questions.length, 10);
  assert.strictEqual(new Set(newRecord.questionIds).size, 10);
  assert.strictEqual(newRecord.questionIds[0], drawnUnanswered.id, '仅抽到未回答的题目应作为未做题优先抽取');
  assert.strictEqual(newRecord.answers[drawnUnanswered.id], undefined);
  assert.deepStrictEqual(dailyRecords()[oldDate].questionIds, [drawnUnanswered.id], '历史记录应保留');
});

test('未做题不足 10 道时先用未做题补足，再由已做题补足且无重复', function () {
  seed([fullNote('n1', '知识 A'), fullNote('n2', '知识 B'), fullNote('n3', '知识 C')]);
  const pool = ctx.__TestQuestions.buildPracticePool(db().notes);
  assert.strictEqual(pool.length, 21);
  const unseenIds = Array.from(pool.slice(0, 5), function (q) { return q.id; });
  const seenIds = Array.from(pool.slice(5), function (q) { return q.id; });
  const main = db();
  pool.slice(5).forEach(function (q, index) {
    main.records.push({ id: 'seen_' + index, type: 'quiz_answer', questionId: q.id, correct: true, createdAt: new Date().toISOString() });
  });
  store['pkm_web_v1'] = JSON.stringify(main);
  openReview();
  const rec = todayRecord();
  assert.strictEqual(rec.questions.length, 10);
  assert.strictEqual(new Set(rec.questionIds).size, 10, '每日题目不得重复');
  assert.deepStrictEqual(rec.questionIds.slice(0, 5).slice().sort(), unseenIds.slice().sort(), '应先抽完全部未做题');
  assert.ok(rec.questionIds.slice(5).every(function (id) { return seenIds.indexOf(id) > -1; }), '不足部分应从已做题补足');
});

test('边界 B 组合回归：同日不重复、已回答计入已做、仅抽未答不计入已做、跨天未做优先并补足', function () {
  const partial = fullNote('n2', '部分知识');
  partial.why = '';
  partial.principle = '';
  partial.relation = '';
  seed([fullNote('n1', '知识 A'), partial]);
  const pool = ctx.__TestQuestions.buildPracticePool(db().notes);
  assert.strictEqual(pool.length, 11);
  const answered = pool[0];
  const drawnUnanswered = pool[2];
  const seenExtra = [pool[1], pool[3]];
  const seenIds = [answered.id].concat(seenExtra.map(function (q) { return q.id; }));
  const unseenIds = Array.from(pool.filter(function (q) { return seenIds.indexOf(q.id) < 0; }), function (q) { return q.id; });
  assert.ok(unseenIds.indexOf(drawnUnanswered.id) > -1, '仅抽到未回答的题目应属于未做题');
  assert.strictEqual(unseenIds.indexOf(answered.id), -1, '已回答题目应属于已做题');
  const main = db();
  seenExtra.forEach(function (q, index) {
    main.records.push({ id: 'seen_extra_' + index, type: 'quiz_answer', questionId: q.id, correct: true, createdAt: new Date().toISOString() });
  });
  const oldDate = addDaysKey(todayKey(), -1);
  const oldRecord = {
    date: oldDate,
    questionIds: [answered.id, drawnUnanswered.id],
    questions: [JSON.parse(JSON.stringify(answered)), JSON.parse(JSON.stringify(drawnUnanswered))],
    answers: {
      [answered.id]: {
        questionId: answered.id,
        selectedKey: answered.answerKey,
        selectedText: answered.answerText,
        correct: true,
        answerKey: answered.answerKey,
        answerText: answered.answerText,
        explanation: answered.explanation || '',
        answeredAt: new Date().toISOString()
      }
    },
    answerIds: [answered.id],
    completedIds: [answered.id],
    completedCount: 1,
    correctCount: 1,
    wrongCount: 0,
    accuracy: 100,
    status: 'in_progress',
    createdAt: new Date().toISOString(),
    updatedAt: new Date().toISOString()
  };
  store['pkm_web_v1'] = JSON.stringify(main);
  store['dailyQuizRecords'] = JSON.stringify({ [oldDate]: oldRecord });
  openReview();
  const rec = todayRecord();
  assert.strictEqual(rec.questions.length, 10);
  assert.strictEqual(new Set(rec.questionIds).size, 10, '同一天题目不得重复');
  assert.deepStrictEqual(rec.questionIds.slice(0, 8).slice().sort(), unseenIds.slice().sort(), '应先选择全部未做题');
  assert.ok(rec.questionIds.slice(0, 8).indexOf(drawnUnanswered.id) > -1, '仅抽到未回答的题目不得计入已做');
  assert.strictEqual(rec.questionIds.slice(0, 8).indexOf(answered.id), -1, '已回答题目应计入已做');
  assert.ok(rec.questionIds.slice(8).every(function (id) { return seenIds.indexOf(id) > -1; }), '未做题不足时应从已做题补足');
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
