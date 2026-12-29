// wrong-book-ui-test.js —— 第四期 4C 错题本筛选与详情 UI 测试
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
  'globalThis.__TestDB = DB;'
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
  vm.runInNewContext(bundles, ctx, { filename: 'pkm-web-wrong-book-ui-bundle.js' });
  function click(action, dataset) {
    const el = { dataset: Object.assign({ action: action }, dataset || {}) };
    const target = {
      closest: function (sel) { return sel === '[data-action]' ? el : null; },
      classList: { contains: function () { return false; } }
    };
    (listeners.click || []).forEach(function (fn) { fn({ target: target }); });
  }
  function clickNoAction() {
    const target = {
      closest: function () { return null; },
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
    clickNoAction: clickNoAction,
    html: function () { return appEl.innerHTML; }
  };
}

function pad(n) { return n < 10 ? '0' + n : String(n); }
function todayKey() {
  const d = new Date();
  return d.getFullYear() + '-' + pad(d.getMonth() + 1) + '-' + pad(d.getDate());
}
function shortNote(id, title, domainId) {
  return {
    id: id, title: title, categoryId: domainId || 'cognition', status: 'published',
    reviewStatus: 'unmastered', reviewDate: todayKey(), reviewCount: 0,
    createdAt: '2026-12-01T00:00:00.000Z', updatedAt: '2026-12-02T00:00:00.000Z',
    tags: [], sourceText: '', relatedIds: [],
    what: '短知识-' + id, why: '', principle: '', relation: '', reflection: '', application: '', thought: ''
  };
}
function seed(runtime, notes, records) {
  runtime.store['pkm_web_v1'] = JSON.stringify({
    version: 1, notes: notes, records: records || [],
    briefRecords: [], qaRecords: [], relations: [], learning: [],
    settings: { dailyCount: 20 }, dailyTask: null, seeded: false
  });
  delete runtime.store['dailyQuizRecords'];
  delete runtime.store['wrongBookRetrySessions'];
}
function db(runtime) { return JSON.parse(runtime.store['pkm_web_v1']); }
function addRecords(runtime, records) {
  const main = db(runtime);
  main.records = (main.records || []).concat(records);
  runtime.store['pkm_web_v1'] = JSON.stringify(main);
}
function questionForNote(runtime, noteId) {
  return runtime.ctx.__TestQuestions.buildPracticePool(db(runtime).notes).find(function (q) {
    return q.noteId === noteId;
  });
}
function wrongOption(q) {
  return q.options.find(function (option) { return option.key !== q.answerKey; });
}
function correctOption(q) {
  return q.options.find(function (option) { return option.key === q.answerKey; });
}
function wrongRecord(q, extra) {
  const option = wrongOption(q);
  return Object.assign({
    id: 'qr_wrong_' + q.id,
    type: 'quiz_answer',
    noteId: q.noteId,
    field: q.field,
    questionId: q.id,
    correct: false,
    selectedKey: option.key,
    selectedText: option.text,
    answerKey: q.answerKey,
    answerText: q.answerText,
    explanation: q.explanation || '',
    questionSnapshot: JSON.parse(JSON.stringify(q)),
    eventId: 'ev_wrong_' + q.id,
    source: 'practice',
    createdAt: '2026-12-01T09:00:00.000Z'
  }, extra || {});
}
function correctRecord(q, extra) {
  const option = correctOption(q);
  return Object.assign({
    id: 'qr_correct_' + q.id,
    type: 'quiz_answer',
    noteId: q.noteId,
    field: q.field,
    questionId: q.id,
    correct: true,
    selectedKey: option.key,
    selectedText: option.text,
    answerKey: q.answerKey,
    answerText: q.answerText,
    explanation: q.explanation || '',
    questionSnapshot: JSON.parse(JSON.stringify(q)),
    eventId: 'ev_correct_' + q.id,
    source: 'practice',
    createdAt: '2026-12-02T09:00:00.000Z'
  }, extra || {});
}
function openWrongTab(runtime) {
  runtime.click('go-tab', { tab: 'home' });
  runtime.click('open-review');
  runtime.click('review-tab', { tab: 'wrong' });
}
function activeSession(runtime) {
  return runtime.ctx.__TestWrongRetry.getActiveSession();
}
function statusCount(html, status) {
  const match = html.match(new RegExp('data-wrong-status-count="' + status + '">(\\d+)<'));
  return match ? Number(match[1]) : -1;
}
function activeStatus(html) {
  const match = html.match(/data-wrong-status-active="([^"]+)"/);
  return match ? match[1] : '';
}
function detailValue(html, field) {
  const match = html.match(new RegExp(
    'data-wrong-detail-field="' + field +
    '"><span class="wrong-detail__label">[^<]*</span><span class="wrong-detail__value">([^<]*)</span>'
  ));
  return match ? match[1] : null;
}
function detailMarkup(html, questionId) {
  const start = html.indexOf('data-wrong-detail="' + questionId + '"');
  if (start < 0) return '';
  const end = html.indexOf('<div class="wrong-card__actions"', start);
  return html.slice(start, end > start ? end : html.length);
}
function businessSnapshot(runtime) {
  return {
    main: runtime.store['pkm_web_v1'] || '',
    dailyQuiz: runtime.store['dailyQuizRecords'] || '',
    retry: runtime.store['wrongBookRetrySessions'] || ''
  };
}

let passed = 0;
let failed = 0;
function test(name, fn) {
  try { fn(); passed += 1; console.log('PASS ' + name); }
  catch (e) { failed += 1; console.log('FAIL ' + name + ': ' + (e && e.message)); }
}

test('初次进入错题本默认选中待解决并显示对应列表', function () {
  const runtime = createRuntime();
  seed(runtime, [shortNote('s1', '知识 1'), shortNote('s2', '知识 2'), shortNote('s3', '知识 3')], []);
  const q1 = questionForNote(runtime, 's1');
  const q2 = questionForNote(runtime, 's2');
  const q3 = questionForNote(runtime, 's3');
  addRecords(runtime, [wrongRecord(q1), wrongRecord(q2), wrongRecord(q3), correctRecord(q3)]);
  openWrongTab(runtime);
  assert.strictEqual(activeStatus(runtime.html()), 'unresolved');
  assert.strictEqual(statusCount(runtime.html(), 'unresolved'), 2);
  assert.strictEqual(statusCount(runtime.html(), 'resolved'), 1);
  assert.ok(runtime.html().indexOf('data-wrong-card="' + q1.id + '"') >= 0);
  assert.ok(runtime.html().indexOf('data-wrong-card="' + q2.id + '"') >= 0);
  assert.strictEqual(runtime.html().indexOf('data-wrong-card="' + q3.id + '"'), -1);
});

test('切换到已解决筛选显示已解决列表并可切回待解决', function () {
  const runtime = createRuntime();
  seed(runtime, [shortNote('s1', '知识 1'), shortNote('s2', '知识 2')], []);
  const q1 = questionForNote(runtime, 's1');
  const q2 = questionForNote(runtime, 's2');
  addRecords(runtime, [wrongRecord(q1), wrongRecord(q2), correctRecord(q2)]);
  openWrongTab(runtime);
  runtime.click('wrong-status', { status: 'resolved' });
  assert.strictEqual(activeStatus(runtime.html()), 'resolved');
  assert.ok(runtime.html().indexOf('data-wrong-card="' + q2.id + '"') >= 0);
  assert.strictEqual(runtime.html().indexOf('data-wrong-card="' + q1.id + '"'), -1);
  runtime.click('wrong-status', { status: 'unresolved' });
  assert.strictEqual(activeStatus(runtime.html()), 'unresolved');
  assert.ok(runtime.html().indexOf('data-wrong-card="' + q1.id + '"') >= 0);
});

test('待解决和已解决数量与各自列表一致', function () {
  const runtime = createRuntime();
  seed(runtime, [shortNote('s1', '知识 1'), shortNote('s2', '知识 2'), shortNote('s3', '知识 3')], []);
  const q1 = questionForNote(runtime, 's1');
  const q2 = questionForNote(runtime, 's2');
  const q3 = questionForNote(runtime, 's3');
  addRecords(runtime, [wrongRecord(q1), wrongRecord(q2), wrongRecord(q3), correctRecord(q3)]);
  openWrongTab(runtime);
  assert.strictEqual(statusCount(runtime.html(), 'unresolved'), 2);
  assert.strictEqual((runtime.html().match(/data-wrong-card="/g) || []).length, 2);
  runtime.click('wrong-status', { status: 'resolved' });
  assert.strictEqual(statusCount(runtime.html(), 'resolved'), 1);
  assert.strictEqual((runtime.html().match(/data-wrong-card="/g) || []).length, 1);
});

test('状态筛选与知识领域筛选可以组合', function () {
  const runtime = createRuntime();
  seed(runtime, [
    shortNote('c1', '认知 1', 'cognition'), shortNote('l1', '生命 1', 'life'),
    shortNote('c2', '认知 2', 'cognition'), shortNote('l2', '生命 2', 'life')
  ], []);
  const qC1 = questionForNote(runtime, 'c1');
  const qL1 = questionForNote(runtime, 'l1');
  const qC2 = questionForNote(runtime, 'c2');
  const qL2 = questionForNote(runtime, 'l2');
  addRecords(runtime, [
    wrongRecord(qC1), wrongRecord(qL1),
    wrongRecord(qC2), correctRecord(qC2),
    wrongRecord(qL2), correctRecord(qL2)
  ]);
  openWrongTab(runtime);
  assert.strictEqual(statusCount(runtime.html(), 'unresolved'), 2);
  assert.strictEqual(statusCount(runtime.html(), 'resolved'), 2);
  runtime.click('review-domain', { id: 'life' });
  assert.strictEqual(statusCount(runtime.html(), 'unresolved'), 1);
  assert.strictEqual(statusCount(runtime.html(), 'resolved'), 1);
  assert.ok(runtime.html().indexOf('data-wrong-card="' + qL1.id + '"') >= 0);
  assert.strictEqual(runtime.html().indexOf('data-wrong-card="' + qL2.id + '"'), -1);
  runtime.click('wrong-status', { status: 'resolved' });
  assert.ok(runtime.html().indexOf('data-wrong-card="' + qL2.id + '"') >= 0);
  assert.strictEqual(runtime.html().indexOf('data-wrong-card="' + qL1.id + '"'), -1);
  runtime.click('review-domain', { id: 'cognition' });
  assert.strictEqual(statusCount(runtime.html(), 'resolved'), 1);
  assert.ok(runtime.html().indexOf('data-wrong-card="' + qC2.id + '"') >= 0);
});

test('点击卡片展开详情，再次点击收起', function () {
  const runtime = createRuntime();
  seed(runtime, [shortNote('s1', '知识 1')], []);
  const q = questionForNote(runtime, 's1');
  addRecords(runtime, [wrongRecord(q)]);
  openWrongTab(runtime);
  assert.strictEqual(runtime.html().indexOf('data-wrong-detail="' + q.id + '"'), -1);
  runtime.click('wrong-card-toggle', { id: q.id });
  assert.ok(runtime.html().indexOf('data-wrong-detail="' + q.id + '"') >= 0);
  assert.ok(runtime.html().indexOf('最近一次错误答案') >= 0);
  runtime.click('wrong-card-toggle', { id: q.id });
  assert.strictEqual(runtime.html().indexOf('data-wrong-detail="' + q.id + '"'), -1);
});

test('展开详情不会创建重练会话或写业务存储', function () {
  const runtime = createRuntime();
  seed(runtime, [shortNote('s1', '知识 1')], []);
  const q = questionForNote(runtime, 's1');
  addRecords(runtime, [wrongRecord(q)]);
  openWrongTab(runtime);
  const before = businessSnapshot(runtime);
  runtime.click('wrong-card-toggle', { id: q.id });
  assert.strictEqual(activeSession(runtime), null);
  assert.strictEqual(runtime.store['wrongBookRetrySessions'], before.retry || undefined);
  assert.strictEqual(runtime.store['pkm_web_v1'], before.main);
  assert.strictEqual(runtime.store['dailyQuizRecords'] || '', before.dailyQuiz);
});

test('点击详情内部内容不会触发重练', function () {
  const runtime = createRuntime();
  seed(runtime, [shortNote('s1', '知识 1')], []);
  const q = questionForNote(runtime, 's1');
  addRecords(runtime, [wrongRecord(q)]);
  openWrongTab(runtime);
  runtime.click('wrong-card-toggle', { id: q.id });
  const detail = detailMarkup(runtime.html(), q.id);
  assert.ok(detail.length > 0);
  assert.strictEqual(detail.indexOf('data-action='), -1);
  const htmlBefore = runtime.html();
  runtime.clickNoAction();
  assert.strictEqual(activeSession(runtime), null);
  assert.strictEqual(runtime.html(), htmlBefore);
});

test('待解决错题按钮进入独立重练且不修改正式数据', function () {
  const runtime = createRuntime();
  seed(runtime, [shortNote('s1', '知识 1')], []);
  const q = questionForNote(runtime, 's1');
  addRecords(runtime, [wrongRecord(q)]);
  openWrongTab(runtime);
  const before = businessSnapshot(runtime);
  runtime.click('wrong-retry-entry', { id: q.id });
  assert.ok(runtime.html().indexOf('id="view-wrong-retry"') >= 0);
  const session = activeSession(runtime);
  assert.ok(session);
  assert.strictEqual(session.items.length, 1);
  assert.strictEqual(session.items[0].questionId, q.id);
  assert.strictEqual(runtime.store['pkm_web_v1'], before.main);
  assert.strictEqual(runtime.store['dailyQuizRecords'] || '', before.dailyQuiz);
});

test('已解决错题有再次重练入口并可创建新会话', function () {
  const runtime = createRuntime();
  seed(runtime, [shortNote('s1', '知识 1')], []);
  const q = questionForNote(runtime, 's1');
  addRecords(runtime, [wrongRecord(q), correctRecord(q)]);
  openWrongTab(runtime);
  runtime.click('wrong-status', { status: 'resolved' });
  assert.ok(runtime.html().indexOf('再次重练') >= 0);
  runtime.click('wrong-retry-entry', { id: q.id });
  const session = activeSession(runtime);
  assert.ok(session);
  assert.strictEqual(session.items[0].questionId, q.id);
});

test('最近错误答案为空时不伪造内容', function () {
  const runtime = createRuntime();
  seed(runtime, [shortNote('s1', '知识 1')], []);
  const q = questionForNote(runtime, 's1');
  addRecords(runtime, [
    wrongRecord(q, { id: 'qr_a', eventId: 'ev_a', createdAt: '', selectedKey: wrongOption(q).key }),
    wrongRecord(q, { id: 'qr_b', eventId: 'ev_b', createdAt: '', selectedKey: wrongOption(q).key })
  ]);
  const entry = runtime.ctx.__TestWrongBook.getEntry(q.id);
  assert.strictEqual(entry.lastWrong, null);
  openWrongTab(runtime);
  runtime.click('wrong-card-toggle', { id: q.id });
  assert.strictEqual(detailValue(runtime.html(), 'last-wrong-answer'), '暂无可确认的最近错误答案');
});

test('最近正确答案为空时不伪造内容', function () {
  const runtime = createRuntime();
  seed(runtime, [shortNote('s1', '知识 1')], []);
  const q = questionForNote(runtime, 's1');
  addRecords(runtime, [wrongRecord(q)]);
  assert.strictEqual(runtime.ctx.__TestWrongBook.getEntry(q.id).lastCorrect, null);
  openWrongTab(runtime);
  runtime.click('wrong-card-toggle', { id: q.id });
  assert.strictEqual(detailValue(runtime.html(), 'last-correct-answer'), '暂无可确认的最近正确答案');
});

test('不可靠时间不显示伪造日期', function () {
  const runtime = createRuntime();
  seed(runtime, [shortNote('s1', '知识 1')], []);
  const q = questionForNote(runtime, 's1');
  addRecords(runtime, [
    wrongRecord(q, { id: 'qr_a', eventId: 'ev_a', createdAt: '2026-12-01' }),
    wrongRecord(q, { id: 'qr_b', eventId: 'ev_b', createdAt: '2026-12-01' })
  ]);
  const entry = runtime.ctx.__TestWrongBook.getEntry(q.id);
  assert.strictEqual(entry.lastWrongAt, '');
  assert.strictEqual(entry.lastCorrectAt, '');
  openWrongTab(runtime);
  runtime.click('wrong-card-toggle', { id: q.id });
  assert.strictEqual(detailValue(runtime.html(), 'last-wrong-time'), '暂无可靠时间');
  assert.strictEqual(detailValue(runtime.html(), 'last-correct-time'), '暂无可靠时间');
  assert.strictEqual(detailMarkup(runtime.html(), q.id).indexOf('2026-12-01'), -1);
});

test('statusCertain 为 false 时显示状态不确定提示', function () {
  const runtime = createRuntime();
  seed(runtime, [shortNote('s1', '知识 1')], []);
  const q = questionForNote(runtime, 's1');
  addRecords(runtime, [
    wrongRecord(q, { id: 'qr_uncertain_wrong', eventId: 'ev_uncertain_wrong', createdAt: '' }),
    correctRecord(q, { id: 'qr_uncertain_correct', eventId: 'ev_uncertain_correct', createdAt: '' })
  ]);
  assert.strictEqual(runtime.ctx.__TestWrongBook.getEntry(q.id).statusCertain, false);
  openWrongTab(runtime);
  runtime.click('wrong-card-toggle', { id: q.id });
  assert.ok(runtime.html().indexOf('状态尚不能确定') >= 0);
});

test('pendingVerification 为 true 时显示待核验原因', function () {
  const runtime = createRuntime();
  seed(runtime, [shortNote('s1', '知识 1')], []);
  const q = questionForNote(runtime, 's1');
  addRecords(runtime, [
    wrongRecord(q, { id: 'qr_pending_a', eventId: 'ev_pending_a', createdAt: '' }),
    wrongRecord(q, { id: 'qr_pending_b', eventId: 'ev_pending_b', createdAt: '' })
  ]);
  const entry = runtime.ctx.__TestWrongBook.getEntry(q.id);
  assert.strictEqual(entry.pendingVerification, true);
  openWrongTab(runtime);
  runtime.click('wrong-card-toggle', { id: q.id });
  assert.ok(runtime.html().indexOf('存在历史数据待核验事项') >= 0);
  assert.ok(runtime.html().indexOf('不代表存储损坏') >= 0);
  assert.ok(runtime.html().indexOf('历史答题缺少可确认的答题时间') >= 0);
});

test('全部待解决错题已解决时显示正确空状态', function () {
  const runtime = createRuntime();
  seed(runtime, [shortNote('s1', '知识 1')], []);
  const q = questionForNote(runtime, 's1');
  addRecords(runtime, [wrongRecord(q), correctRecord(q)]);
  openWrongTab(runtime);
  assert.strictEqual(statusCount(runtime.html(), 'unresolved'), 0);
  assert.strictEqual(statusCount(runtime.html(), 'resolved'), 1);
  assert.ok(runtime.html().indexOf('待解决错题已全部解决') >= 0);
  assert.strictEqual(runtime.html().indexOf('错题本还是空的'), -1);
});

test('已解决筛选下没有错题时显示正确空状态', function () {
  const runtime = createRuntime();
  seed(runtime, [shortNote('s1', '知识 1')], []);
  const q = questionForNote(runtime, 's1');
  addRecords(runtime, [wrongRecord(q)]);
  openWrongTab(runtime);
  runtime.click('wrong-status', { status: 'resolved' });
  assert.ok(runtime.html().indexOf('还没有已解决错题') >= 0);
  assert.strictEqual(runtime.html().indexOf('data-wrong-card="' + q.id + '"'), -1);
});

test('从未有错题时区分默认空状态和已解决空状态', function () {
  const runtime = createRuntime();
  seed(runtime, [shortNote('s1', '知识 1')], []);
  openWrongTab(runtime);
  assert.ok(runtime.html().indexOf('错题本还是空的') >= 0);
  runtime.click('wrong-status', { status: 'resolved' });
  assert.ok(runtime.html().indexOf('还没有已解决错题') >= 0);
  assert.strictEqual(runtime.html().indexOf('错题本还是空的'), -1);
});

test('当前知识领域筛选下没有待解决错题时显示筛选空状态', function () {
  const runtime = createRuntime();
  seed(runtime, [shortNote('c1', '认知', 'cognition'), shortNote('l1', '生命', 'life')], []);
  const qC = questionForNote(runtime, 'c1');
  addRecords(runtime, [wrongRecord(qC)]);
  openWrongTab(runtime);
  runtime.click('review-domain', { id: 'life' });
  assert.strictEqual(statusCount(runtime.html(), 'unresolved'), 0);
  assert.ok(runtime.html().indexOf('当前筛选下没有错题') >= 0);
  assert.strictEqual(runtime.html().indexOf('待解决错题已全部解决'), -1);
  assert.strictEqual(runtime.html().indexOf('错题本还是空的'), -1);
});

test('无法恢复的历史题目不被冒充为当前题目', function () {
  const runtime = createRuntime();
  seed(runtime, [shortNote('s1', '知识 1')], []);
  const currentQ = questionForNote(runtime, 's1');
  addRecords(runtime, [
    {
      id: 'qr_missing_question', type: 'quiz_answer', noteId: 's1', field: 'what',
      questionId: 'legacy_missing_question_id', correct: false, selectedKey: 'A', selectedText: '历史选项',
      answerKey: 'A', answerText: '历史答案', explanation: '', source: 'practice',
      eventId: 'ev_missing_question', createdAt: '2026-12-01T09:00:00.000Z'
    },
    {
      id: 'qr_unidentified', type: 'quiz_answer', noteId: 's1', field: 'what',
      correct: false, selectedKey: 'A', selectedText: '无题目标识', answerKey: 'A',
      answerText: '无题目标识答案', explanation: '', source: 'practice',
      eventId: 'ev_unidentified', createdAt: '2026-12-01T10:00:00.000Z'
    }
  ]);
  openWrongTab(runtime);
  assert.ok(runtime.html().indexOf('题目快照无法恢复') >= 0);
  assert.ok(runtime.html().indexOf('legacy_missing_question_id') >= 0);
  assert.ok(runtime.html().indexOf('无法识别的历史记录') >= 0);
  assert.strictEqual(statusCount(runtime.html(), 'unresolved'), 1);
  assert.ok(runtime.html().indexOf('data-wrong-anomaly=') >= 0);
  assert.strictEqual(runtime.html().indexOf(currentQ.stem), -1);
});

test('损坏重练存储仍显示异常提示且不覆盖原值', function () {
  const runtime = createRuntime();
  seed(runtime, [shortNote('s1', '知识 1')], []);
  const q = questionForNote(runtime, 's1');
  addRecords(runtime, [wrongRecord(q)]);
  runtime.store['wrongBookRetrySessions'] = '{bad json';
  openWrongTab(runtime);
  assert.ok(runtime.html().indexOf('错题重练数据不可用') >= 0);
  assert.strictEqual(runtime.html().indexOf('错题重练历史'), -1);
  assert.strictEqual(runtime.html().indexOf('还没有重练记录'), -1);
  assert.strictEqual(runtime.store['wrongBookRetrySessions'], '{bad json');
});

test('筛选和重练入口使用可键盘操作的按钮', function () {
  const runtime = createRuntime();
  seed(runtime, [shortNote('s1', '知识 1')], []);
  const q = questionForNote(runtime, 's1');
  addRecords(runtime, [wrongRecord(q)]);
  openWrongTab(runtime);
  assert.ok(/<button type="button" class="wrong-status-btn[^"]*" data-action="wrong-status"/.test(runtime.html()));
  assert.ok(/<button type="button" class="wrong-retry-btn" data-action="wrong-retry-entry"/.test(runtime.html()));
  const css = fs.readFileSync(path.join(__dirname, 'style.css'), 'utf8');
  assert.ok(css.indexOf('#view-review .wrong-status-btn:focus-visible') >= 0);
  assert.ok(css.indexOf('#view-review .wrong-card__summary:focus-visible') >= 0);
  assert.ok(css.indexOf('#view-review .wrong-retry-btn:focus-visible') >= 0);
});

test('移动端样式允许换行且不依赖固定宽度', function () {
  const css = fs.readFileSync(path.join(__dirname, 'style.css'), 'utf8');
  const start = css.indexOf('/* 第四期 4C：错题状态筛选、卡片详情与异常历史 */');
  assert.ok(start >= 0);
  const block = css.slice(start);
  assert.ok(block.indexOf('flex-wrap: wrap') >= 0);
  assert.ok(block.indexOf('min-width: 0') >= 0);
  assert.ok(block.indexOf('overflow-wrap: anywhere') >= 0);
  assert.ok(block.indexOf('@media (max-width: 360px)') >= 0);
  assert.strictEqual(block.indexOf('white-space: nowrap'), -1);
  assert.strictEqual(block.indexOf('width: 480px'), -1);
});

test('筛选、查看已解决和展开详情不写业务存储', function () {
  const runtime = createRuntime();
  seed(runtime, [shortNote('c1', '认知', 'cognition'), shortNote('l1', '生命', 'life')], []);
  const qC = questionForNote(runtime, 'c1');
  const qL = questionForNote(runtime, 'l1');
  addRecords(runtime, [wrongRecord(qC), wrongRecord(qL), correctRecord(qL)]);
  openWrongTab(runtime);
  const before = businessSnapshot(runtime);
  runtime.click('wrong-status', { status: 'resolved' });
  runtime.click('review-domain', { id: 'life' });
  runtime.click('wrong-card-toggle', { id: qL.id });
  runtime.click('wrong-status', { status: 'unresolved' });
  runtime.click('review-domain', { id: '' });
  runtime.click('wrong-card-toggle', { id: qL.id });
  const after = businessSnapshot(runtime);
  assert.strictEqual(after.main, before.main);
  assert.strictEqual(after.dailyQuiz, before.dailyQuiz);
  assert.strictEqual(after.retry, before.retry);
  assert.strictEqual(runtime.ctx.__TestWrongBook.getEntry(qL.id).status, 'resolved');
});

test('展开详情展示题目、最近答案、来源、时间与状态', function () {
  const runtime = createRuntime();
  seed(runtime, [shortNote('s1', '知识 1')], []);
  const q = questionForNote(runtime, 's1');
  addRecords(runtime, [wrongRecord(q), correctRecord(q)]);
  openWrongTab(runtime);
  runtime.click('wrong-status', { status: 'resolved' });
  runtime.click('wrong-card-toggle', { id: q.id });
  const html = runtime.html();
  assert.ok(html.indexOf(q.stem) >= 0);
  assert.ok(html.indexOf('正确答案') >= 0);
  assert.ok(html.indexOf('最近一次错误答案') >= 0);
  assert.ok(detailValue(html, 'last-wrong-answer').indexOf(wrongOption(q).text) >= 0);
  assert.ok(detailValue(html, 'last-correct-answer').indexOf(correctOption(q).text) >= 0);
  assert.strictEqual(detailValue(html, 'wrong-count'), '1 次');
  assert.ok(detailValue(html, 'sources').indexOf('正式复习·随时练') >= 0);
  assert.notStrictEqual(detailValue(html, 'last-wrong-time'), '暂无可靠时间');
  assert.notStrictEqual(detailValue(html, 'last-correct-time'), '暂无可靠时间');
  assert.strictEqual(detailValue(html, 'current-status'), '已解决');
  assert.ok(html.indexOf('状态确定性') >= 0);
});

console.log('wrong-book-ui-test.js 结果: ' + passed + ' passed, ' + failed + ' failed');
if (failed) process.exit(1);
