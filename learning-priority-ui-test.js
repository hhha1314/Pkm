// learning-priority-ui-test.js —— 第五期 5C 复习中心薄弱知识优先推荐 UI 测试（Node 纯 DOM）
const fs = require('fs');
const path = require('path');
const vm = require('vm');
const assert = require('assert');

const AS_OF = '2026-12-30';

function baseNote(id, title, extra) {
  return Object.assign({
    id: id,
    title: title,
    categoryId: 'cognition',
    status: 'published',
    reviewStatus: 'unmastered',
    reviewDate: AS_OF,
    reviewCount: 0,
    lastReviewedAt: '',
    createdAt: '2026-12-01T00:00:00.000Z',
    updatedAt: '2026-12-02T00:00:00.000Z',
    tags: [],
    sourceText: '',
    relatedIds: [],
    what: title + ' 的核心含义',
    why: title + ' 的存在原因',
    principle: title + ' 的底层原理',
    relation: title + ' 的相关知识',
    reflection: title + ' 的局限与反例',
    application: title + ' 的应用方式',
    thought: title + ' 的一句话总结'
  }, extra || {});
}

function formalWrong(noteId, eventId, createdAt, field) {
  return {
    id: 'record_' + eventId,
    type: 'quiz_answer',
    noteId: noteId,
    field: field || 'what',
    questionId: 'q_' + noteId + '_' + (field || 'what'),
    correct: false,
    selectedKey: 'A',
    selectedText: '错误选项',
    answerKey: 'B',
    answerText: '正确选项',
    explanation: '测试记录',
    rating: 'unmastered',
    nextReviewDate: AS_OF,
    wrongCount: 1,
    eventId: eventId,
    source: 'formal_review',
    createdAt: createdAt
  };
}

function seedWithRecommendations() {
  return {
    version: 1,
    notes: [
      baseNote('lp_a', '优先知识 A'),
      baseNote('lp_b', '优先知识 B'),
      baseNote('lp_c', '优先知识 C'),
      baseNote('lp_d', '优先知识 D')
    ],
    records: [
      formalWrong('lp_a', 'ev_lp_a', '2026-12-29T00:00:00.000Z'),
      formalWrong('lp_b', 'ev_lp_b', '2026-12-28T00:00:00.000Z'),
      formalWrong('lp_c', 'ev_lp_c', '2026-12-27T00:00:00.000Z'),
      formalWrong('lp_d', 'ev_lp_d', '2026-12-26T00:00:00.000Z')
    ],
    briefRecords: [],
    qaRecords: [],
    relations: [],
    learning: [],
    settings: { dailyCount: 20 },
    dailyTask: null,
    seeded: false
  };
}

function seedBaselineOnly() {
  return {
    version: 1,
    notes: [
      baseNote('lp_base_a', '基线知识 A'),
      baseNote('lp_base_b', '基线知识 B'),
      baseNote('lp_base_c', '基线知识 C')
    ],
    records: [],
    briefRecords: [],
    qaRecords: [],
    relations: [],
    learning: [],
    settings: { dailyCount: 20 },
    dailyTask: null,
    seeded: false
  };
}

function seedEmpty() {
  return {
    version: 1,
    notes: [],
    records: [],
    briefRecords: [],
    qaRecords: [],
    relations: [],
    learning: [],
    settings: { dailyCount: 20 },
    dailyTask: null,
    seeded: false
  };
}

function createRuntime(seed, options) {
  const opts = options || {};
  const store = opts.store ? JSON.parse(JSON.stringify(opts.store)) : {};
  if (seed) store['pkm_web_v1'] = JSON.stringify(seed);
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
    createElement: function () {
      return { className: '', textContent: '', style: {}, setAttribute: function () {}, select: function () {} };
    },
    body: { appendChild: function () {}, removeChild: function () {} }
  };
  const window = { scrollTo: function () {}, scrollY: 0, confirm: function () { return true; } };
  const localStorage = {
    getItem: function (key) {
      return Object.prototype.hasOwnProperty.call(store, key) ? store[key] : null;
    },
    setItem: function (key, value) { store[key] = String(value); },
    removeItem: function (key) { delete store[key]; }
  };
  const navigator = { clipboard: { writeText: function () { return Promise.resolve(); } } };
  const ctx = {
    document: document,
    window: window,
    localStorage: localStorage,
    navigator: navigator,
    console: console,
    setTimeout: function () { return 0; },
    clearTimeout: function () {},
    setInterval: function () { return 0; },
    clearInterval: function () {},
    alert: function () {},
    confirm: function () { return true; },
    Blob: function () {},
    FileReader: function () {},
    URL: { createObjectURL: function () { return ''; }, revokeObjectURL: function () {} }
  };
  ctx.globalThis = ctx;

  const bundle = [
    fs.readFileSync(path.join(__dirname, 'taxonomy.js'), 'utf8'),
    fs.readFileSync(path.join(__dirname, 'relationTypes.js'), 'utf8'),
    fs.readFileSync(path.join(__dirname, 'storage.js'), 'utf8'),
    'DB.todayKey = function () { return ' + JSON.stringify(AS_OF) + '; };',
    fs.readFileSync(path.join(__dirname, 'questions.js'), 'utf8'),
    fs.readFileSync(path.join(__dirname, 'doubao.js'), 'utf8'),
    'globalThis.__priorityCalls = [];',
    'globalThis.__priorityResults = [];',
    'globalThis.__priorityMock = null;',
    'globalThis.__priorityThrow = false;',
    'globalThis.__priorityOriginalBuild = buildLearningPriorityRecommendations;',
    'buildLearningPriorityRecommendations = function (options) {' +
      ' globalThis.__priorityCalls.push(options || {});' +
      ' if (globalThis.__priorityThrow) throw new Error("mock priority build failure");' +
      ' if (globalThis.__priorityMock) {' +
      '   globalThis.__priorityResults.push(globalThis.__priorityMock);' +
      '   return globalThis.__priorityMock;' +
      ' }' +
      ' const result = globalThis.__priorityOriginalBuild(options);' +
      ' globalThis.__priorityResults.push(result);' +
      ' return result;' +
      '};',
    fs.readFileSync(path.join(__dirname, 'app.js'), 'utf8')
  ].join('\n;\n');
  vm.runInNewContext(bundle, ctx, { filename: 'pkm-web-5c-priority-ui-test-bundle.js' });

  function html() { return appEl.innerHTML; }
  function click(action, dataset) {
    const el = { dataset: Object.assign({ action: action }, dataset || {}) };
    const target = {
      closest: function (selector) { return selector === '[data-action]' ? el : null; },
      classList: { contains: function () { return false; } }
    };
    (listeners.click || []).forEach(function (fn) { fn({ target: target }); });
  }
  function db() {
    return JSON.parse(store['pkm_web_v1']);
  }
  function installWriteSpy() {
    const counts = { set: 0, remove: 0 };
    const originalSet = localStorage.setItem;
    const originalRemove = localStorage.removeItem;
    localStorage.setItem = function (key, value) {
      counts.set += 1;
      return originalSet(key, value);
    };
    localStorage.removeItem = function (key) {
      counts.remove += 1;
      return originalRemove(key);
    };
    return counts;
  }
  return {
    ctx: ctx,
    store: store,
    localStorage: localStorage,
    click: click,
    html: html,
    db: db,
    installWriteSpy: installWriteSpy
  };
}

function prioritySectionHTML(html) {
  const match = String(html || '').match(/<section class="learning-priority card"[\s\S]*?<\/section>/);
  return match ? match[0] : '';
}

function cardIds(section) {
  const ids = [];
  const re = /data-learning-priority-card data-note-id="([^"]+)"/g;
  let match;
  while ((match = re.exec(section))) ids.push(match[1]);
  return ids;
}

let passed = 0;
let failed = 0;

function test(name, fn) {
  try {
    fn();
    passed += 1;
    console.log('✓ ' + passed + ' - ' + name);
  } catch (e) {
    failed += 1;
    console.log('✗ ' + name + ': ' + (e && e.stack ? e.stack : e));
  }
}

function enterReview(runtime) {
  runtime.click('go-tab', { tab: 'review' });
}

test('5C 调用 5B 统一入口一次，显式传入 asOf，并在同一页面周期复用', function () {
  const seed = seedWithRecommendations();
  const runtime = createRuntime(seed);
  enterReview(runtime);
  assert.strictEqual(runtime.ctx.__priorityCalls.length, 1);
  assert.strictEqual(runtime.ctx.__priorityCalls[0].asOf, AS_OF);
  assert.ok(runtime.ctx.__priorityResults[0].candidates.length >= 3);

  runtime.click('review-tab', { tab: 'overdue' });
  runtime.click('review-tab', { tab: 'today' });
  assert.strictEqual(runtime.ctx.__priorityCalls.length, 1);

  runtime.click('go-tab', { tab: 'home' });
  runtime.click('go-tab', { tab: 'review' });
  assert.strictEqual(runtime.ctx.__priorityCalls.length, 1);

  const refreshed = createRuntime(seed);
  enterReview(refreshed);
  assert.strictEqual(refreshed.ctx.__priorityCalls.length, 1);
});

test('优先推荐位于复习总览之后、每日选择题卡片之前', function () {
  const runtime = createRuntime(seedWithRecommendations());
  enterReview(runtime);
  const html = runtime.html();
  const heroIndex = html.indexOf('class="quiz-hero"');
  const sectionIndex = html.indexOf('id="learning-priority-section"');
  const dailyIndex = html.indexOf('class="daily-quiz-card card"');
  assert.ok(heroIndex >= 0);
  assert.ok(sectionIndex > heroIndex);
  assert.ok(dailyIndex > sectionIndex);
  assert.ok(html.indexOf('<div class="learning-priority__title">薄弱知识优先复习</div>') >= 0);
});

test('推荐按 5B 原排序展示且最多展示 3 条', function () {
  const runtime = createRuntime(seedWithRecommendations());
  enterReview(runtime);
  const result = runtime.ctx.__priorityResults[0];
  const section = prioritySectionHTML(runtime.html());
  const expected = [];
  for (let i = 0; i < Math.min(3, result.candidates.length); i += 1) {
    expected.push(result.candidates[i].noteId);
  }
  assert.ok(result.candidates.length >= 4);
  assert.strictEqual(expected.length, 3);
  assert.deepStrictEqual(cardIds(section), expected);
  assert.ok(section.indexOf('优先知识 D') === -1);
});

test('卡片展示知识标题、5B 事实理由和两个操作', function () {
  const runtime = createRuntime(seedWithRecommendations());
  enterReview(runtime);
  const result = runtime.ctx.__priorityResults[0];
  const first = result.candidates[0];
  const note = seedWithRecommendations().notes.filter(function (n) { return n.id === first.noteId; })[0];
  const section = prioritySectionHTML(runtime.html());
  assert.ok(section.indexOf('<div class="learning-priority-card__title">' + note.title + '</div>') >= 0);
  first.reasons.forEach(function (reason) {
    assert.ok(section.indexOf(reason) >= 0, '缺少 5B 理由: ' + reason);
  });
  assert.ok(section.indexOf('>查看知识</button>') >= 0);
  assert.ok(section.indexOf('>开始复习</button>') >= 0);
});

test('推荐区域不展示内部评分字段、掌握率或百分比', function () {
  const runtime = createRuntime(seedWithRecommendations());
  enterReview(runtime);
  const section = prioritySectionHTML(runtime.html());
  ['rankingScore', 'weakness', 'urgency', 'confidence', '薄弱度', '掌握程度', '掌握率', '正确率预测', '%'].forEach(function (token) {
    assert.strictEqual(section.indexOf(token), -1, '不应展示: ' + token);
  });
});

test('点击查看知识进入对应知识详情', function () {
  const runtime = createRuntime(seedWithRecommendations());
  enterReview(runtime);
  const result = runtime.ctx.__priorityResults[0];
  const first = result.candidates[0];
  const note = seedWithRecommendations().notes.filter(function (n) { return n.id === first.noteId; })[0];
  const section = prioritySectionHTML(runtime.html());
  assert.ok(section.indexOf('data-action="open-note" data-id="' + first.noteId + '"') >= 0);
  runtime.click('open-note', { id: first.noteId });
  assert.ok(runtime.html().indexOf('id="view-note-detail"') >= 0);
  assert.ok(runtime.html().indexOf(note.title) >= 0);
  assert.strictEqual(runtime.html().indexOf('这条知识暂时打不开'), -1);
});

test('点击开始复习进入现有正式答题页，不进入错题重练，也不直接修改复习字段', function () {
  const runtime = createRuntime(seedWithRecommendations());
  enterReview(runtime);
  const result = runtime.ctx.__priorityResults[0];
  const first = result.candidates[0];
  const before = runtime.db().notes.filter(function (n) { return n.id === first.noteId; })[0];
  const noteTitle = before.title;
  const retryBefore = runtime.store.wrongBookRetrySessions;
  runtime.click('start-priority-review', { id: first.noteId });
  assert.ok(runtime.html().indexOf('id="view-answer"') >= 0);
  assert.strictEqual(runtime.html().indexOf('id="view-wrong-retry"'), -1);
  assert.ok(runtime.html().indexOf(noteTitle) >= 0);
  assert.strictEqual(runtime.store.wrongBookRetrySessions, retryBefore);
  const after = runtime.db().notes.filter(function (n) { return n.id === first.noteId; })[0];
  assert.strictEqual(after.reviewStatus, before.reviewStatus);
  assert.strictEqual(after.reviewDate, before.reviewDate);
  assert.strictEqual(after.reviewCount, before.reviewCount);
  assert.strictEqual(after.lastReviewedAt, before.lastReviewedAt);
  assert.strictEqual(runtime.ctx.__priorityCalls.length, 1);
});

test('开始复习后的作答继续使用现有正式复习答题与记录逻辑', function () {
  const runtime = createRuntime(seedWithRecommendations());
  enterReview(runtime);
  const result = runtime.ctx.__priorityResults[0];
  const first = result.candidates[0];
  const beforeCount = runtime.db().notes.filter(function (n) { return n.id === first.noteId; })[0].reviewCount;
  runtime.click('start-priority-review', { id: first.noteId });
  const match = runtime.html().match(/data-action="choose-option" data-key="([^"]+)" data-text="([^"]+)"/);
  assert.ok(match, '正式答题页应有选项');
  runtime.click('choose-option', { key: match[1], text: match[2] });
  const db = runtime.db();
  const latestRecord = db.records[db.records.length - 1];
  assert.strictEqual(latestRecord.noteId, first.noteId);
  assert.strictEqual(latestRecord.source, 'practice');
  assert.strictEqual(runtime.store.wrongBookRetrySessions, undefined);
  const after = db.notes.filter(function (n) { return n.id === first.noteId; })[0];
  assert.strictEqual(after.reviewCount, beforeCount + 1);
});

test('无推荐时显示简洁空状态', function () {
  const runtime = createRuntime(seedEmpty());
  enterReview(runtime);
  const section = prioritySectionHTML(runtime.html());
  assert.strictEqual(cardIds(section).length, 0);
  assert.ok(section.indexOf('当前没有需要优先复习的知识。') >= 0);
});

test('仅有待建立基线知识时按 5B 分层展示，不误称为薄弱证据', function () {
  const runtime = createRuntime(seedBaselineOnly());
  enterReview(runtime);
  const result = runtime.ctx.__priorityResults[0];
  assert.ok(result.candidates.length >= 1);
  assert.ok(result.candidates.every(function (candidate) { return candidate.tier === 3; }));
  const section = prioritySectionHTML(runtime.html());
  assert.ok(section.indexOf('当前仅有待建立基线的知识。') >= 0);
  assert.ok(section.indexOf('缺少足够答题记录，待建立基线') >= 0);
  assert.strictEqual(section.indexOf('最近一次正式复习答错'), -1);
});

test('主知识数据不可用时不展示虚假推荐', function () {
  const runtime = createRuntime(seedWithRecommendations());
  runtime.ctx.__priorityMock = {
    candidates: [],
    notRecommended: [],
    excluded: [],
    diagnostics: { notesAvailable: false, complete: false }
  };
  enterReview(runtime);
  const section = prioritySectionHTML(runtime.html());
  assert.strictEqual(cardIds(section).length, 0);
  assert.ok(section.indexOf('知识主数据暂时不可用，未生成推荐。') >= 0);
  assert.strictEqual(section.indexOf('当前没有需要优先复习的知识。'), -1);
});

test('5A 来源不完整时显示保守提示但保留候选', function () {
  const runtime = createRuntime(seedWithRecommendations());
  runtime.ctx.__priorityMock = {
    candidates: [{
      noteId: 'lp_a',
      tier: 1,
      reasons: ['最近一次正式复习答错', '部分答题来源暂时无法读取，证据不完整']
    }],
    notRecommended: [],
    excluded: [],
    diagnostics: { notesAvailable: true, complete: false }
  };
  enterReview(runtime);
  const section = prioritySectionHTML(runtime.html());
  assert.deepStrictEqual(cardIds(section), ['lp_a']);
  assert.ok(section.indexOf('部分答题来源尚未完整读取，推荐结果可能不完整。') >= 0);
});

test('推荐数据结构异常或构建抛错时页面不崩溃', function () {
  const invalid = createRuntime(seedWithRecommendations());
  invalid.ctx.__priorityMock = { candidates: 'bad', diagnostics: {} };
  enterReview(invalid);
  assert.ok(invalid.html().indexOf('id="view-review"') >= 0);
  assert.ok(prioritySectionHTML(invalid.html()).indexOf('推荐数据暂时不可用。') >= 0);

  const thrown = createRuntime(seedWithRecommendations());
  thrown.ctx.__priorityThrow = true;
  enterReview(thrown);
  assert.ok(thrown.html().indexOf('id="view-review"') >= 0);
  assert.ok(prioritySectionHTML(thrown.html()).indexOf('推荐数据暂时不可用。') >= 0);
});

test('某条推荐知识缺失时跳过，不错误跳转或补入第 4 条', function () {
  const runtime = createRuntime(seedWithRecommendations());
  runtime.ctx.__priorityMock = {
    candidates: [
      { noteId: 'lp_missing', tier: 1, reasons: ['最近一次正式复习答错'] },
      { noteId: 'lp_b', tier: 1, reasons: ['最近一次正式复习答错'] },
      { noteId: 'lp_c', tier: 1, reasons: ['最近一次正式复习答错'] },
      { noteId: 'lp_d', tier: 1, reasons: ['最近一次正式复习答错'] }
    ],
    notRecommended: [],
    excluded: [],
    diagnostics: { notesAvailable: true, complete: true }
  };
  enterReview(runtime);
  const section = prioritySectionHTML(runtime.html());
  assert.deepStrictEqual(cardIds(section), ['lp_b', 'lp_c']);
  assert.strictEqual(section.indexOf('lp_missing'), -1);
  assert.strictEqual(section.indexOf('优先知识 D'), -1);

  runtime.click('open-note', { id: 'lp_missing' });
  assert.ok(runtime.html().indexOf('这条知识暂时打不开') >= 0);
  assert.strictEqual(runtime.html().indexOf('优先知识 B'), -1);
});

test('5C 推荐渲染、查看知识和开始复习不写入持久化数据', function () {
  const warm = createRuntime(seedWithRecommendations());
  enterReview(warm);
  const runtime = createRuntime(null, { store: warm.store });
  const spy = runtime.installWriteSpy();
  const before = JSON.stringify(runtime.store);

  enterReview(runtime);
  assert.strictEqual(runtime.ctx.__priorityCalls.length, 1);
  const firstId = runtime.ctx.__priorityResults[0].candidates[0].noteId;
  runtime.click('review-tab', { tab: 'practice' });
  runtime.click('open-note', { id: firstId });
  runtime.click('back');
  runtime.click('start-priority-review', { id: firstId });

  assert.strictEqual(spy.set, 0);
  assert.strictEqual(spy.remove, 0);
  assert.strictEqual(JSON.stringify(runtime.store), before);
});

test('5C 不影响每日选择题卡和原有复习中心入口', function () {
  const runtime = createRuntime(seedWithRecommendations());
  enterReview(runtime);
  const html = runtime.html();
  assert.ok(html.indexOf('id="learning-priority-section"') >= 0);
  assert.ok(html.indexOf('data-action="start-daily-quiz"') >= 0);
  assert.ok(html.indexOf('class="daily-quiz-card card"') >= 0);
  assert.ok(html.indexOf('data-action="review-tab" data-tab="today"') >= 0);
  assert.ok(html.indexOf('data-action="review-tab" data-tab="wrong"') >= 0);
  assert.ok(html.indexOf('data-action="review-tab" data-tab="practice"') >= 0);
  runtime.click('review-tab', { tab: 'practice' });
  assert.ok(runtime.html().indexOf('data-action="start-practice"') >= 0);
  assert.ok(html.indexOf('data-action="open-qa-records"') >= 0);
});

console.log('\nLearning priority UI tests: ' + passed + ' passed, ' + failed + ' failed, ' + (passed + failed) + ' total');
process.exit(failed ? 1 : 0);
