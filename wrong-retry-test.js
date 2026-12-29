// wrong-retry-test.js —— 第四期 4B 错题重练独立机制测试
const fs = require('fs');
const path = require('path');
const vm = require('vm');
const assert = require('assert');

const bundles = [
  fs.readFileSync(path.join(__dirname, 'taxonomy.js'), 'utf8'),
  fs.readFileSync(path.join(__dirname, 'relationTypes.js'), 'utf8'),
  fs.readFileSync(path.join(__dirname, 'storage.js'), 'utf8'),
  fs.readFileSync(path.join(__dirname, 'questions.js'), 'utf8'),
  fs.readFileSync(path.join(__dirname, 'doubao.js'), 'utf8'),
  fs.readFileSync(path.join(__dirname, 'app.js'), 'utf8'),
  'globalThis.__TestQuestions = Questions;',
  'globalThis.__TestWrongBook = WrongBook;',
  'globalThis.__TestWrongRetry = WrongRetry;',
  'globalThis.__TestDB = DB;',
  'globalThis.__TestImportJSON = importJSON;',
  'globalThis.__TestExportJSON = exportJSON;',
  'globalThis.__TestResetAll = resetAll;'
].join('\n;\n');

function createRuntime(sharedStore) {
  const store = sharedStore || {};
  const listeners = {};
  const appEl = {
    _html: '',
    set innerHTML(v) { this._html = v; },
    get innerHTML() { return this._html; },
    addEventListener: function (type, fn) { (listeners[type] = listeners[type] || []).push(fn); },
    querySelectorAll: function () { return []; }
  };
  const document = {
    getElementById: function (id) { return id === 'app' ? appEl : null; },
    createElement: function () {
      return { className: '', textContent: '', style: {}, setAttribute: function () {}, select: function () {} };
    },
    body: { appendChild: function () {}, removeChild: function () {} }
  };
  const window = { scrollTo: function () {}, scrollY: 0, confirm: function () { return true; } };
  const localStorage = {
    getItem: function (key) { return Object.prototype.hasOwnProperty.call(store, key) ? store[key] : null; },
    setItem: function (key, value) { store[key] = String(value); },
    removeItem: function (key) { delete store[key]; }
  };
  const navigator = { clipboard: { writeText: function () { return Promise.resolve(); } } };
  const ctx = {
    document: document, window: window, localStorage: localStorage, navigator: navigator, console: console,
    setTimeout: function () { return 0; }, clearTimeout: function () {},
    setInterval: function () { return 0; }, clearInterval: function () {},
    alert: function () {}, confirm: function () { return true; },
    Blob: function () {}, FileReader: function () {},
    URL: { createObjectURL: function () { return ''; }, revokeObjectURL: function () {} }
  };
  ctx.globalThis = ctx;
  vm.runInNewContext(bundles, ctx, { filename: 'pkm-web-wrong-retry-bundle.js' });
  function click(action, dataset) {
    const el = { dataset: Object.assign({ action: action }, dataset || {}) };
    const target = {
      closest: function (sel) { return sel === '[data-action]' ? el : null; },
      classList: { contains: function () { return false; } }
    };
    (listeners.click || []).forEach(function (fn) { fn({ target: target }); });
  }
  return {
    ctx: ctx,
    store: store,
    appEl: appEl,
    window: window,
    click: click,
    html: function () { return appEl.innerHTML; }
  };
}

function pad(n) { return n < 10 ? '0' + n : String(n); }
function todayKey() {
  const d = new Date();
  return d.getFullYear() + '-' + pad(d.getMonth() + 1) + '-' + pad(d.getDate());
}
function shortNote(id, title) {
  return {
    id: id, title: title, categoryId: 'cognition', status: 'published',
    reviewStatus: 'unmastered', reviewDate: todayKey(), reviewCount: 0,
    createdAt: '2026-12-01T00:00:00.000Z', updatedAt: '2026-12-02T00:00:00.000Z',
    tags: [], sourceText: '', relatedIds: [],
    what: '短知识-' + id, why: '', principle: '', relation: '', reflection: '', application: '', thought: ''
  };
}
function seed(runtime, notes, records) {
  runtime.store['pkm_web_v1'] = JSON.stringify({
    version: 1,
    notes: notes,
    records: records || [],
    briefRecords: [], qaRecords: [], relations: [], learning: [],
    settings: { dailyCount: 20 }, dailyTask: null, seeded: false
  });
  delete runtime.store['dailyQuizRecords'];
  delete runtime.store['wrongBookRetrySessions'];
}
function db(runtime) { return JSON.parse(runtime.store['pkm_web_v1']); }
function dailyRecords(runtime) {
  return runtime.store['dailyQuizRecords'] ? JSON.parse(runtime.store['dailyQuizRecords']) : {};
}
function wrongOption(q) {
  return q.options.find(function (option) { return option.key !== q.answerKey; });
}
function correctOption(q) {
  return q.options.find(function (option) { return option.key === q.answerKey; });
}
function wrongRecord(question, extra) {
  return Object.assign({
    id: 'qr_' + question.id,
    type: 'quiz_answer',
    noteId: question.noteId,
    field: question.field,
    questionId: question.id,
    correct: false,
    selectedKey: wrongOption(question).key,
    selectedText: wrongOption(question).text,
    answerKey: question.answerKey,
    answerText: question.answerText,
    explanation: question.explanation || '',
    wrongCount: 1,
    eventId: 'ev_initial_' + question.id,
    source: 'practice',
    createdAt: '2026-12-01T09:00:00.000Z'
  }, extra || {});
}
function correctAnswer(q) {
  const option = correctOption(q);
  return { key: option.key, text: option.text };
}
function wrongAnswer(q) {
  const option = wrongOption(q);
  return { key: option.key, text: option.text };
}
function dailyRecord(date, question, answer) {
  return {
    date: date,
    questionIds: [question.id],
    questions: [JSON.parse(JSON.stringify(question))],
    answers: answer ? (function () { const obj = {}; obj[question.id] = answer; return obj; })() : {},
    answerIds: answer ? [question.id] : [],
    completedIds: answer ? [question.id] : [],
    completedCount: answer ? 1 : 0,
    correctCount: answer && answer.correct ? 1 : 0,
    wrongCount: answer && answer.correct === false ? 1 : 0,
    accuracy: answer && answer.correct ? 100 : 0,
    status: answer ? 'completed' : 'in_progress',
    createdAt: date + 'T00:00:00.000Z',
    updatedAt: date + 'T00:00:00.000Z'
  };
}
function openReview(runtime) {
  runtime.click('go-tab', { tab: 'home' });
  runtime.click('open-review');
}
function openWrongTab(runtime) {
  openReview(runtime);
  runtime.click('review-tab', { tab: 'wrong' });
}
function questionForSeed(runtime) {
  return runtime.ctx.__TestQuestions.buildPracticePool(db(runtime).notes)[0];
}
function testEntry(runtime, questionId) {
  return runtime.ctx.__TestWrongBook.getEntry(questionId);
}

let passed = 0;
let failed = 0;
function test(name, fn) {
  try { fn(); passed += 1; console.log('PASS ' + name); }
  catch (e) { failed += 1; console.log('FAIL ' + name + ': ' + (e && e.message)); }
}

test('没有独立重练数据时不创建新键且不影响 4A 存储', function () {
  const runtime = createRuntime();
  seed(runtime, [shortNote('s1', '短知识')], []);
  const beforeMain = runtime.store['pkm_web_v1'];
  assert.strictEqual(runtime.ctx.__TestWrongRetry.getStoreStatus().ok, true);
  assert.strictEqual(runtime.ctx.__TestWrongRetry.VERSION, 1);
  assert.strictEqual(runtime.ctx.__TestWrongRetry.listSessions().length, 0);
  const emptyStats = runtime.ctx.__TestWrongRetry.stats();
  assert.strictEqual(emptyStats.sessionCount, 0);
  assert.strictEqual(emptyStats.questionCount, 0);
  assert.strictEqual(emptyStats.correctCount, 0);
  assert.strictEqual(emptyStats.wrongCount, 0);
  assert.strictEqual(emptyStats.accuracy, 0);
  assert.strictEqual(emptyStats.lastRetryAt, '');
  assert.strictEqual(Object.prototype.hasOwnProperty.call(runtime.store, 'wrongBookRetrySessions'), false);
  assert.strictEqual(runtime.store['pkm_web_v1'], beforeMain);
});

test('重练会话保存独立 ID、版本化会话、题目快照且不写正式记录', function () {
  const runtime = createRuntime();
  seed(runtime, [shortNote('s1', '短知识')], []);
  const q = questionForSeed(runtime);
  const main = db(runtime);
  main.records.push(wrongRecord(q));
  runtime.store['pkm_web_v1'] = JSON.stringify(main);
  const beforeMain = runtime.store['pkm_web_v1'];
  const entry = testEntry(runtime, q.id);
  const started = runtime.ctx.__TestWrongRetry.startSession([entry], { now: '2026-12-28T10:00:00.000Z' });
  assert.ok(started.session.id.indexOf('wrs_') === 0);
  assert.strictEqual(started.session.status, 'in_progress');
  assert.strictEqual(started.session.startedAt, '2026-12-28T10:00:00.000Z');
  assert.strictEqual(started.session.completedAt, '');
  assert.strictEqual(started.session.items.length, 1);
  assert.strictEqual(started.session.items[0].answer, null);
  assert.strictEqual(started.session.items[0].questionId, q.id);
  assert.strictEqual(
    JSON.stringify(started.session.items[0].questionSnapshot),
    JSON.stringify(entry.question)
  );
  assert.strictEqual(runtime.store['pkm_web_v1'], beforeMain);
  assert.strictEqual(Object.prototype.hasOwnProperty.call(runtime.store, 'dailyQuizRecords'), false);
  const stored = JSON.parse(runtime.store['wrongBookRetrySessions']);
  assert.strictEqual(stored.version, 1);
  assert.ok(stored.sessions[started.session.id]);
});

test('错题重练答对更新派生状态，但不修改正式复习字段和 records', function () {
  const runtime = createRuntime();
  seed(runtime, [shortNote('s1', '短知识')], []);
  const q = questionForSeed(runtime);
  const main = db(runtime);
  main.records.push(wrongRecord(q));
  runtime.store['pkm_web_v1'] = JSON.stringify(main);
  openWrongTab(runtime);
  const beforeMain = runtime.store['pkm_web_v1'];
  const beforeDaily = runtime.store['dailyQuizRecords'] || null;
  runtime.click('open-quiz', { index: 0 });
  const session = runtime.ctx.__TestWrongRetry.getActiveSession();
  assert.ok(session);
  assert.ok(runtime.html().indexOf('错题重练') >= 0);
  const option = correctAnswer(q);
  runtime.click('wrong-retry-option', { key: option.key, text: option.text });
  const entry = testEntry(runtime, q.id);
  assert.strictEqual(entry.status, 'resolved');
  assert.strictEqual(entry.statusCertain, true);
  assert.strictEqual(entry.wrongCount, 1);
  assert.ok(entry.sources.indexOf('wrong_retry') >= 0);
  const afterDaily = runtime.store['dailyQuizRecords'] || null;
  assert.strictEqual(runtime.store['pkm_web_v1'], beforeMain);
  assert.strictEqual(afterDaily, beforeDaily);
  assert.strictEqual(JSON.stringify(dailyRecords(runtime)), beforeDaily ? JSON.stringify(JSON.parse(beforeDaily)) : '{}');
  assert.strictEqual(runtime.ctx.__TestWrongRetry.getSession(session.id).status, 'completed');
});

test('错题重练答错保持未解决并增加错误次数，不修改正式复习记录', function () {
  const runtime = createRuntime();
  seed(runtime, [shortNote('s1', '短知识')], []);
  const q = questionForSeed(runtime);
  const main = db(runtime);
  main.records.push(wrongRecord(q));
  runtime.store['pkm_web_v1'] = JSON.stringify(main);
  openWrongTab(runtime);
  const beforeMain = runtime.store['pkm_web_v1'];
  runtime.click('open-quiz', { index: 0 });
  const option = wrongAnswer(q);
  runtime.click('wrong-retry-option', { key: option.key, text: option.text });
  const entry = testEntry(runtime, q.id);
  assert.strictEqual(entry.status, 'unresolved');
  assert.strictEqual(entry.wrongCount, 2);
  assert.strictEqual(entry.eventCount, 2);
  assert.ok(entry.sources.indexOf('wrong_retry') >= 0);
  assert.strictEqual(runtime.store['pkm_web_v1'], beforeMain);
});

test('重练完成后保留历史，已解决错题再次答错会重新变为未解决', function () {
  const runtime = createRuntime();
  seed(runtime, [shortNote('s1', '短知识')], []);
  const q = questionForSeed(runtime);
  const main = db(runtime);
  main.records.push(wrongRecord(q));
  runtime.store['pkm_web_v1'] = JSON.stringify(main);
  openWrongTab(runtime);
  runtime.click('open-quiz', { index: 0 });
  let session = runtime.ctx.__TestWrongRetry.getActiveSession();
  const correct = correctAnswer(q);
  runtime.click('wrong-retry-option', { key: correct.key, text: correct.text });
  runtime.click('wrong-retry-next');
  session = runtime.ctx.__TestWrongRetry.getSession(session.id);
  assert.strictEqual(session.status, 'completed');
  assert.ok(session.completedAt);
  assert.strictEqual(testEntry(runtime, q.id).status, 'resolved');
  runtime.click('wrong-retry-history-list');
  assert.ok(runtime.html().indexOf('wrong-retry-open') >= 0);
  runtime.click('wrong-retry-open', { id: session.id });
  assert.ok(runtime.html().indexOf('错题重练完成') >= 0);
  assert.ok(runtime.html().indexOf(q.stem) >= 0);
  runtime.click('wrong-retry-history-all');
  assert.ok(runtime.html().indexOf('wrong-retry-practice-resolved') >= 0);
  runtime.click('wrong-retry-practice-resolved');
  const sessions = runtime.ctx.__TestWrongRetry.listSessions();
  assert.strictEqual(sessions.length, 2);
  const second = runtime.ctx.__TestWrongRetry.getActiveSession();
  assert.ok(second);
  assert.notStrictEqual(second.id, session.id);
  const wrong = wrongAnswer(q);
  runtime.click('wrong-retry-option', { key: wrong.key, text: wrong.text });
  assert.strictEqual(testEntry(runtime, q.id).status, 'unresolved');
  const firstAgain = runtime.ctx.__TestWrongRetry.getSession(session.id);
  assert.strictEqual(firstAgain.status, 'completed');
  assert.strictEqual(firstAgain.items[0].answer.correct, true);
});

test('页面重新加载后可恢复未完成重练会话', function () {
  const runtime = createRuntime();
  seed(runtime, [shortNote('s1', '短知识 1'), shortNote('s2', '短知识 2')], []);
  const main = db(runtime);
  const pool = runtime.ctx.__TestQuestions.buildPracticePool(main.notes);
  main.records.push(wrongRecord(pool[0], { id: 'wr_1', createdAt: '2026-12-01T09:00:00.000Z' }));
  main.records.push(wrongRecord(pool[1], { id: 'wr_2', createdAt: '2026-12-02T09:00:00.000Z' }));
  runtime.store['pkm_web_v1'] = JSON.stringify(main);
  openWrongTab(runtime);
  runtime.click('open-quiz', { index: 0 });
  let session = runtime.ctx.__TestWrongRetry.getActiveSession();
  assert.strictEqual(session.items.length, 2);
  const first = session.items[0].questionSnapshot;
  const choice = correctAnswer(first);
  runtime.click('wrong-retry-option', { key: choice.key, text: choice.text });
  runtime.click('wrong-retry-next');
  session = runtime.ctx.__TestWrongRetry.getActiveSession();
  assert.strictEqual(session.currentIndex, 1);
  assert.ok(session.items[0].answer);
  const storedId = session.id;
  const secondStem = session.items[1].questionSnapshot.stem;

  const refreshed = createRuntime(runtime.store);
  openWrongTab(refreshed);
  assert.ok(refreshed.html().indexOf('wrong-retry-resume') >= 0);
  refreshed.click('wrong-retry-resume');
  const restored = refreshed.ctx.__TestWrongRetry.getActiveSession();
  assert.strictEqual(restored.id, storedId);
  assert.strictEqual(restored.currentIndex, 1);
  assert.ok(restored.items[0].answer);
  assert.ok(refreshed.html().indexOf(secondStem) >= 0);
});

test('重复提交同一重练题目不会重复生成答案或错误计数', function () {
  const runtime = createRuntime();
  seed(runtime, [shortNote('s1', '短知识')], []);
  const q = questionForSeed(runtime);
  const main = db(runtime);
  main.records.push(wrongRecord(q));
  runtime.store['pkm_web_v1'] = JSON.stringify(main);
  const entry = testEntry(runtime, q.id);
  const started = runtime.ctx.__TestWrongRetry.startSession([entry], { now: '2026-12-28T10:00:00.000Z' });
  const item = started.session.items[0];
  const wrong = wrongAnswer(q);
  const first = runtime.ctx.__TestWrongRetry.answerItem(
    started.session.id, item.itemId, wrong.key, wrong.text, { now: '2026-12-28T10:01:00.000Z' }
  );
  const second = runtime.ctx.__TestWrongRetry.answerItem(
    started.session.id, item.itemId, correctAnswer(q).key, correctAnswer(q).text, { now: '2026-12-28T10:02:00.000Z' }
  );
  assert.strictEqual(first.duplicate, false);
  assert.strictEqual(second.duplicate, true);
  assert.strictEqual(second.session.items[0].answer.correct, false);
  assert.strictEqual(testEntry(runtime, q.id).wrongCount, 2);
  assert.strictEqual(testEntry(runtime, q.id).eventCount, 2);
  runtime.ctx.__TestWrongRetry.completeSession(started.session.id, { now: '2026-12-28T10:03:00.000Z' });
  assert.strictEqual(runtime.ctx.__TestWrongRetry.stats().questionCount, 1);
});

test('累计统计只计算已完成会话，进行中和已放弃会话不计入', function () {
  const runtime = createRuntime();
  seed(runtime, [shortNote('s1', '短知识')], []);
  const q = questionForSeed(runtime);
  const main = db(runtime);
  main.records.push(wrongRecord(q));
  runtime.store['pkm_web_v1'] = JSON.stringify(main);
  const entry = testEntry(runtime, q.id);
  const correct = correctAnswer(q);
  const wrong = wrongAnswer(q);

  let session = runtime.ctx.__TestWrongRetry.startSession([entry], { now: '2026-12-28T10:00:00.000Z' }).session;
  runtime.ctx.__TestWrongRetry.answerItem(session.id, session.items[0].itemId, correct.key, correct.text, { now: '2026-12-28T10:01:00.000Z' });
  runtime.ctx.__TestWrongRetry.completeSession(session.id, { now: '2026-12-28T10:02:00.000Z' });

  const extraSnapshot = JSON.parse(JSON.stringify(q));
  extraSnapshot.id = 'q_stats_extra';
  extraSnapshot.stem = '统计用第二道题';
  session = runtime.ctx.__TestWrongRetry.startSession([
    entry,
    { questionId: extraSnapshot.id, noteId: extraSnapshot.noteId, field: extraSnapshot.field,
      questionSource: 'current', question: extraSnapshot }
  ], { now: '2026-12-28T10:10:00.000Z' }).session;
  assert.strictEqual(session.items.length, 2);
  runtime.ctx.__TestWrongRetry.answerItem(session.id, session.items[0].itemId, wrong.key, wrong.text, { now: '2026-12-28T10:11:00.000Z' });
  runtime.ctx.__TestWrongRetry.abandonSession(session.id, { now: '2026-12-28T10:12:00.000Z' });

  runtime.ctx.__TestWrongRetry.startSession([entry], { now: '2026-12-28T10:20:00.000Z' });
  const stats = runtime.ctx.__TestWrongRetry.stats();
  assert.strictEqual(stats.sessionCount, 1);
  assert.strictEqual(stats.questionCount, 1);
  assert.strictEqual(stats.correctCount, 1);
  assert.strictEqual(stats.wrongCount, 0);
  assert.strictEqual(stats.accuracy, 100);
  assert.strictEqual(stats.lastRetryAt, '2026-12-28T10:01:00.000Z');
  assert.strictEqual(runtime.ctx.__TestWrongRetry.listSessions().length, 3);
  assert.strictEqual(runtime.ctx.__TestWrongRetry.getActiveSession().id, runtime.ctx.__TestWrongRetry.listSessions()[0].id);
});

test('会话期间笔记被删除仍可使用题目快照完成重练', function () {
  const runtime = createRuntime();
  seed(runtime, [shortNote('s1', '短知识')], []);
  const q = questionForSeed(runtime);
  const main = db(runtime);
  main.records.push(wrongRecord(q));
  runtime.store['pkm_web_v1'] = JSON.stringify(main);
  const entry = testEntry(runtime, q.id);
  const started = runtime.ctx.__TestWrongRetry.startSession([entry], { now: '2026-12-28T10:00:00.000Z' });
  const cleared = db(runtime);
  cleared.notes = [];
  runtime.store['pkm_web_v1'] = JSON.stringify(cleared);
  const correct = correctAnswer(q);
  runtime.ctx.__TestWrongRetry.answerItem(
    started.session.id, started.session.items[0].itemId, correct.key, correct.text, { now: '2026-12-28T10:01:00.000Z' }
  );
  runtime.ctx.__TestWrongRetry.completeSession(started.session.id, { now: '2026-12-28T10:02:00.000Z' });
  const completed = runtime.ctx.__TestWrongRetry.getSession(started.session.id);
  assert.strictEqual(completed.status, 'completed');
  assert.strictEqual(completed.items[0].questionSnapshot.stem, q.stem);
  assert.strictEqual(testEntry(runtime, q.id).status, 'resolved');
});

test('题目快照缺失时不创建无效重练会话', function () {
  const runtime = createRuntime();
  seed(runtime, [shortNote('s1', '短知识')], []);
  assert.throws(function () {
    runtime.ctx.__TestWrongRetry.startSession([{ questionId: 'missing', question: null }]);
  }, /快照/);
  assert.strictEqual(runtime.ctx.__TestWrongRetry.listSessions().length, 0);
  assert.strictEqual(hasNoRetryStore(runtime), true);
});

function hasNoRetryStore(runtime) {
  return !Object.prototype.hasOwnProperty.call(runtime.store, 'wrongBookRetrySessions');
}

test('损坏或不兼容版本的重练数据不会被覆盖', function () {
  const runtime = createRuntime();
  seed(runtime, [shortNote('s1', '短知识')], []);
  runtime.store['wrongBookRetrySessions'] = '{bad json';
  assert.strictEqual(runtime.ctx.__TestWrongRetry.getStoreStatus().ok, false);
  assert.strictEqual(runtime.ctx.__TestWrongRetry.listSessions().length, 0);
  assert.throws(function () {
    runtime.ctx.__TestWrongRetry.startSession([{ questionId: 'x', question: { id: 'x', stem: 'x', options: [{ key: 'A', text: 'x' }], answerKey: 'A', answerText: 'x' } }]);
  });
  assert.strictEqual(runtime.store['wrongBookRetrySessions'], '{bad json');
  runtime.store['wrongBookRetrySessions'] = JSON.stringify({ version: 2, sessions: {} });
  assert.strictEqual(runtime.ctx.__TestWrongRetry.getStoreStatus().ok, false);
  assert.throws(function () { runtime.ctx.__TestWrongRetry.startSession([]); });
  assert.strictEqual(runtime.store['wrongBookRetrySessions'], JSON.stringify({ version: 2, sessions: {} }));
});

test('空字符串重练存储视为损坏，拒绝写入并保留原始空字符串', function () {
  const runtime = createRuntime();
  seed(runtime, [shortNote('s1', '短知识')], []);
  const q = questionForSeed(runtime);
  const main = db(runtime);
  main.records.push(wrongRecord(q));
  runtime.store['pkm_web_v1'] = JSON.stringify(main);
  runtime.store['wrongBookRetrySessions'] = '';
  assert.strictEqual(runtime.ctx.__TestWrongRetry.getStoreStatus().ok, false);
  assert.strictEqual(runtime.ctx.__TestWrongRetry.listSessions().length, 0);
  const entry = testEntry(runtime, q.id);
  assert.ok(entry);
  assert.throws(function () {
    runtime.ctx.__TestWrongRetry.startSession([entry]);
  }, /重练记录数据不可用/);
  assert.strictEqual(runtime.store['wrongBookRetrySessions'], '');
  assert.strictEqual(runtime.ctx.__TestWrongRetry.listSessions().length, 0);
});

test('空字符串损坏时错题 tab 与重练页面显示异常且不写回损坏数据', function () {
  const runtime = createRuntime();
  seed(runtime, [shortNote('s1', '短知识')], []);
  const q = questionForSeed(runtime);
  const main = db(runtime);
  main.records.push(wrongRecord(q));
  runtime.store['pkm_web_v1'] = JSON.stringify(main);
  openWrongTab(runtime);
  runtime.click('open-quiz', { index: 0 });
  const correct = correctAnswer(q);
  runtime.click('wrong-retry-option', { key: correct.key, text: correct.text });
  runtime.click('wrong-retry-next');
  assert.ok(runtime.html().indexOf('错题重练完成') >= 0);
  runtime.store['wrongBookRetrySessions'] = '';
  runtime.click('wrong-retry-history-list');
  assert.ok(runtime.html().indexOf('重练记录暂不可用') >= 0);
  assert.strictEqual(runtime.html().indexOf('还没有重练记录'), -1);
  assert.strictEqual(runtime.html().indexOf('暂无重练会话'), -1);
  assert.strictEqual(runtime.store['wrongBookRetrySessions'], '');
  runtime.click('back');
  assert.ok(runtime.html().indexOf('错题重练数据不可用') >= 0);
  assert.strictEqual(runtime.html().indexOf('错题重练历史'), -1);
  assert.strictEqual(runtime.html().indexOf('暂无重练会话'), -1);
  runtime.click('open-quiz', { index: 0 });
  assert.strictEqual(runtime.store['wrongBookRetrySessions'], '');
  assert.strictEqual(runtime.ctx.__TestWrongRetry.getStoreStatus().ok, false);
  assert.strictEqual(runtime.ctx.__TestWrongRetry.listSessions().length, 0);
});

test('备份导出导入保留重练历史，旧备份不覆盖现有历史，无效导入不破坏数据', function () {
  const runtime = createRuntime();
  seed(runtime, [shortNote('s1', '短知识')], []);
  const q = questionForSeed(runtime);
  const main = db(runtime);
  main.records.push(wrongRecord(q));
  runtime.store['pkm_web_v1'] = JSON.stringify(main);
  const entry = testEntry(runtime, q.id);
  const started = runtime.ctx.__TestWrongRetry.startSession([entry], { now: '2026-12-28T10:00:00.000Z' });
  const correct = correctAnswer(q);
  runtime.ctx.__TestWrongRetry.answerItem(started.session.id, started.session.items[0].itemId, correct.key, correct.text, { now: '2026-12-28T10:01:00.000Z' });
  runtime.ctx.__TestWrongRetry.completeSession(started.session.id, { now: '2026-12-28T10:02:00.000Z' });
  const backup = runtime.ctx.__TestExportJSON();
  const parsed = JSON.parse(backup);
  assert.strictEqual(parsed.web.wrongRetrySessions.version, 1);
  assert.ok(parsed.web.wrongRetrySessions.sessions[started.session.id]);
  delete runtime.store['wrongBookRetrySessions'];
  runtime.ctx.__TestImportJSON(backup);
  assert.ok(runtime.ctx.__TestWrongRetry.getSession(started.session.id));

  const oldBackup = JSON.parse(backup);
  delete oldBackup.web.wrongRetrySessions;
  const retryBeforeOldImport = runtime.store['wrongBookRetrySessions'];
  runtime.ctx.__TestImportJSON(JSON.stringify(oldBackup));
  assert.strictEqual(runtime.store['wrongBookRetrySessions'], retryBeforeOldImport);

  const badBackup = JSON.parse(backup);
  badBackup.web.wrongRetrySessions.version = 99;
  const mainBeforeBad = runtime.store['pkm_web_v1'];
  const retryBeforeBad = runtime.store['wrongBookRetrySessions'];
  assert.throws(function () { runtime.ctx.__TestImportJSON(JSON.stringify(badBackup)); });
  assert.strictEqual(runtime.store['pkm_web_v1'], mainBeforeBad);
  assert.strictEqual(runtime.store['wrongBookRetrySessions'], retryBeforeBad);
});

test('每日选择题答对仍可解决此前的重练错误', function () {
  const runtime = createRuntime();
  seed(runtime, [shortNote('s1', '短知识')], []);
  const q = questionForSeed(runtime);
  const main = db(runtime);
  main.records.push(wrongRecord(q));
  runtime.store['pkm_web_v1'] = JSON.stringify(main);
  const entry = testEntry(runtime, q.id);
  const started = runtime.ctx.__TestWrongRetry.startSession([entry], { now: '2026-12-28T10:00:00.000Z' });
  const wrong = wrongAnswer(q);
  runtime.ctx.__TestWrongRetry.answerItem(started.session.id, started.session.items[0].itemId, wrong.key, wrong.text, { now: '2026-12-28T10:01:00.000Z' });
  assert.strictEqual(testEntry(runtime, q.id).status, 'unresolved');
  const date = '2099-01-01';
  const option = correctOption(q);
  const daily = dailyRecord(date, q, {
    questionId: q.id, correct: true, selectedKey: option.key, selectedText: option.text,
    answerKey: q.answerKey, answerText: q.answerText, explanation: '', answeredAt: '2099-01-01T10:00:00.000Z'
  });
  runtime.store['dailyQuizRecords'] = JSON.stringify({ [date]: daily });
  assert.strictEqual(testEntry(runtime, q.id).status, 'resolved');
});

test('resetAll 会清理独立重练存储且不删除 4A 主数据', function () {
  const runtime = createRuntime();
  seed(runtime, [shortNote('s1', '短知识')], []);
  const q = questionForSeed(runtime);
  const main = db(runtime);
  main.records.push(wrongRecord(q));
  runtime.store['pkm_web_v1'] = JSON.stringify(main);
  const entry = testEntry(runtime, q.id);
  runtime.ctx.__TestWrongRetry.startSession([entry], { now: '2026-12-28T10:00:00.000Z' });
  runtime.ctx.__TestResetAll();
  assert.strictEqual(runtime.ctx.__TestWrongRetry.listSessions().length, 0);
  assert.strictEqual(db(runtime).notes.length, 0);
  assert.strictEqual(db(runtime).records.length, 0);
});

console.log('\nwrong-retry-test.js 结果: ' + passed + ' passed, ' + failed + ' failed');
process.exit(failed ? 1 : 0);
