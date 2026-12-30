// learning-priority-cache-test.js —— 第五期 5C 正式答题后推荐缓存失效专项测试（Node 纯 DOM）
const fs = require('fs');
const path = require('path');
const vm = require('vm');
const assert = require('assert');

const AS_OF = '2026-12-30';
const CACHE_TITLES = {
  lp_5c_a: '5C 浏览器验收长标题优先知识 A（ID: lp_5c_a）',
  lp_5c_b: '5C 浏览器验收优先知识 B（ID: lp_5c_b）',
  lp_5c_c: '5C 浏览器验收优先知识 C（ID: lp_5c_c）',
  lp_5c_d: '5C 浏览器验收优先知识 D（ID: lp_5c_d）'
};

function cacheNote(id, title) {
  return {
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
    why: '',
    principle: '',
    relation: '',
    reflection: '',
    application: '',
    thought: ''
  };
}

function formalWrong(noteId, eventId, createdAt) {
  return {
    id: 'record_' + eventId,
    type: 'quiz_answer',
    noteId: noteId,
    field: 'what',
    questionId: 'q_' + noteId + '_what',
    correct: false,
    selectedKey: 'A',
    selectedText: '错误选项',
    answerKey: 'B',
    answerText: '正确选项',
    explanation: '缓存失效测试记录',
    rating: 'unmastered',
    nextReviewDate: AS_OF,
    wrongCount: 1,
    eventId: eventId,
    source: 'formal_review',
    createdAt: createdAt
  };
}

function seedCacheFlow() {
  return {
    version: 1,
    notes: [
      cacheNote('lp_5c_a', CACHE_TITLES.lp_5c_a),
      cacheNote('lp_5c_b', CACHE_TITLES.lp_5c_b),
      cacheNote('lp_5c_c', CACHE_TITLES.lp_5c_c),
      cacheNote('lp_5c_d', CACHE_TITLES.lp_5c_d)
    ],
    records: [
      formalWrong('lp_5c_a', 'ev_cache_a', '2026-12-29T00:00:00.000Z'),
      formalWrong('lp_5c_b', 'ev_cache_b', '2026-12-28T00:00:00.000Z'),
      formalWrong('lp_5c_c', 'ev_cache_c', '2026-12-27T00:00:00.000Z'),
      formalWrong('lp_5c_d', 'ev_cache_d', '2026-12-26T00:00:00.000Z')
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

function createRuntime(seed) {
  const store = {};
  store['pkm_web_v1'] = JSON.stringify(seed);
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
    'globalThis.__priorityThrow = false;',
    'globalThis.__priorityOriginalBuild = buildLearningPriorityRecommendations;',
    'buildLearningPriorityRecommendations = function (options) {' +
      ' globalThis.__priorityCalls.push(options || {});' +
      ' if (globalThis.__priorityThrow) throw new Error("mock priority build failure");' +
      ' const result = globalThis.__priorityOriginalBuild(options);' +
      ' globalThis.__priorityResults.push(result);' +
      ' return result;' +
      '};',
    fs.readFileSync(path.join(__dirname, 'app.js'), 'utf8')
  ].join('\n;\n');
  vm.runInNewContext(bundle, ctx, { filename: 'pkm-web-5c-cache-invalidation-test-bundle.js' });

  function html() { return appEl.innerHTML; }
  function click(action, dataset) {
    const el = { dataset: Object.assign({ action: action }, dataset || {}) };
    const target = {
      closest: function (selector) { return selector === '[data-action]' ? el : null; },
      classList: { contains: function () { return false; } }
    };
    (listeners.click || []).forEach(function (fn) { fn({ target: target }); });
  }
  function db() { return JSON.parse(store['pkm_web_v1']); }
  function installWriteSpy() {
    const writes = [];
    const removes = [];
    const originalSet = localStorage.setItem;
    const originalRemove = localStorage.removeItem;
    localStorage.setItem = function (key, value) {
      writes.push(String(key));
      return originalSet(key, value);
    };
    localStorage.removeItem = function (key) {
      removes.push(String(key));
      return originalRemove(key);
    };
    return { writes: writes, removes: removes };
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

function cardBlock(section, noteId) {
  const marker = 'data-learning-priority-card data-note-id="' + noteId + '"';
  const start = section.indexOf(marker);
  if (start < 0) return '';
  const end = section.indexOf('</article>', start);
  return end >= 0 ? section.slice(start, end + '</article>'.length) : '';
}

function cardReasons(section, noteId) {
  const block = cardBlock(section, noteId);
  const reasons = [];
  const re = /<li>([\s\S]*?)<\/li>/g;
  let match;
  while ((match = re.exec(block))) reasons.push(match[1]);
  return reasons;
}

function topIdsOf(result) {
  const ids = [];
  for (let i = 0; i < Math.min(3, result.candidates.length); i += 1) {
    ids.push(result.candidates[i].noteId);
  }
  return ids;
}

function answerTextFor(noteId) {
  return CACHE_TITLES[noteId] + ' 的核心含义';
}

function findOption(runtime, text) {
  const re = /data-action="choose-option" data-key="([^"]+)" data-text="([^"]*)"/g;
  let match;
  let found = null;
  while ((match = re.exec(runtime.html()))) {
    if (match[2] === text) found = { key: match[1], text: match[2] };
  }
  return found;
}

function enterReview(runtime) {
  runtime.click('go-tab', { tab: 'review' });
}

function answerA(runtime) {
  const option = findOption(runtime, answerTextFor('lp_5c_a'));
  assert.ok(option, '应能找到 A 的当前正确答案选项');
  runtime.click('choose-option', option);
}

function startAndAnswerA(runtime) {
  runtime.click('start-priority-review', { id: 'lp_5c_a' });
  answerA(runtime);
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

test('首次进入复习中心只计算一次推荐', function () {
  const runtime = createRuntime(seedCacheFlow());
  enterReview(runtime);
  assert.strictEqual(runtime.ctx.__priorityCalls.length, 1);
  assert.strictEqual(runtime.ctx.__priorityCalls[0].asOf, AS_OF);
  assert.deepStrictEqual(cardIds(prioritySectionHTML(runtime.html())), ['lp_5c_a', 'lp_5c_b', 'lp_5c_c']);
});

test('同一页面重复渲染继续使用缓存', function () {
  const runtime = createRuntime(seedCacheFlow());
  enterReview(runtime);
  assert.strictEqual(runtime.ctx.__priorityCalls.length, 1);
  runtime.click('go-tab', { tab: 'review' });
  runtime.click('go-tab', { tab: 'review' });
  assert.strictEqual(runtime.ctx.__priorityCalls.length, 1);
});

test('切换 Tab 不重复计算推荐', function () {
  const runtime = createRuntime(seedCacheFlow());
  enterReview(runtime);
  runtime.click('review-tab', { tab: 'overdue' });
  runtime.click('review-tab', { tab: 'wrong' });
  runtime.click('review-tab', { tab: 'today' });
  assert.strictEqual(runtime.ctx.__priorityCalls.length, 1);
});

test('查看知识并返回不重复计算推荐', function () {
  const runtime = createRuntime(seedCacheFlow());
  enterReview(runtime);
  const before = cardIds(prioritySectionHTML(runtime.html()));
  runtime.click('open-note', { id: 'lp_5c_a' });
  assert.ok(runtime.html().indexOf('id="view-note-detail"') >= 0);
  runtime.click('back');
  assert.ok(runtime.html().indexOf('id="view-review"') >= 0);
  assert.strictEqual(runtime.ctx.__priorityCalls.length, 1);
  assert.deepStrictEqual(cardIds(prioritySectionHTML(runtime.html())), before);
});

test('进入正式答题但未提交，不使缓存失效', function () {
  const runtime = createRuntime(seedCacheFlow());
  enterReview(runtime);
  runtime.click('start-priority-review', { id: 'lp_5c_a' });
  assert.ok(runtime.html().indexOf('id="view-answer"') >= 0);
  assert.strictEqual(runtime.ctx.__priorityCalls.length, 1);
  runtime.click('back');
  assert.ok(runtime.html().indexOf('id="view-review"') >= 0);
  assert.strictEqual(runtime.ctx.__priorityCalls.length, 1);
  assert.deepStrictEqual(cardIds(prioritySectionHTML(runtime.html())), ['lp_5c_a', 'lp_5c_b', 'lp_5c_c']);
});

test('取消正式答题，不使缓存失效', function () {
  const runtime = createRuntime(seedCacheFlow());
  enterReview(runtime);
  runtime.click('start-priority-review', { id: 'lp_5c_a' });
  runtime.click('answer-back');
  assert.ok(runtime.html().indexOf('id="view-review"') >= 0);
  assert.strictEqual(runtime.ctx.__priorityCalls.length, 1);
  assert.deepStrictEqual(cardIds(prioritySectionHTML(runtime.html())), ['lp_5c_a', 'lp_5c_b', 'lp_5c_c']);
});

test('正式答题提交失败，不使缓存失效', function () {
  const runtime = createRuntime(seedCacheFlow());
  enterReview(runtime);
  runtime.click('start-priority-review', { id: 'lp_5c_a' });
  const option = findOption(runtime, answerTextFor('lp_5c_a'));
  const beforeRecords = runtime.db().records.length;
  const originalAddRecord = runtime.ctx.addRecord;
  runtime.ctx.addRecord = function () { throw new Error('simulated addRecord failure'); };
  assert.throws(function () {
    runtime.click('choose-option', option);
  }, /simulated addRecord failure/);
  runtime.ctx.addRecord = originalAddRecord;
  assert.strictEqual(runtime.db().records.length, beforeRecords);
  runtime.click('back');
  assert.ok(runtime.html().indexOf('id="view-review"') >= 0);
  assert.strictEqual(runtime.ctx.__priorityCalls.length, 1);
  assert.deepStrictEqual(cardIds(prioritySectionHTML(runtime.html())), ['lp_5c_a', 'lp_5c_b', 'lp_5c_c']);
});

test('正式答题成功并完成写入后，缓存失效', function () {
  const runtime = createRuntime(seedCacheFlow());
  const spy = runtime.installWriteSpy();
  enterReview(runtime);
  startAndAnswerA(runtime);
  const db = runtime.db();
  const noteA = db.notes.find(function (note) { return note.id === 'lp_5c_a'; });
  const record = db.records[db.records.length - 1];
  assert.strictEqual(noteA.reviewStatus, 'needs_review');
  assert.strictEqual(noteA.reviewDate, '2027-01-06');
  assert.strictEqual(noteA.reviewCount, 1);
  assert.strictEqual(record.noteId, 'lp_5c_a');
  assert.strictEqual(record.correct, true);
  assert.strictEqual(record.source, 'practice');
  assert.strictEqual(runtime.ctx.__priorityCalls.length, 1);
  assert.ok(spy.writes.length > 0);
  runtime.click('back');
  assert.strictEqual(runtime.ctx.__priorityCalls.length, 2);
});

test('返回复习中心重新计算一次，并继续使用显式 asOf 的统一入口', function () {
  const runtime = createRuntime(seedCacheFlow());
  enterReview(runtime);
  startAndAnswerA(runtime);
  assert.strictEqual(runtime.ctx.__priorityCalls.length, 1);
  runtime.click('back');
  assert.strictEqual(runtime.ctx.__priorityCalls.length, 2);
  assert.strictEqual(runtime.ctx.__priorityCalls[1].asOf, AS_OF);
  runtime.click('review-tab', { tab: 'overdue' });
  runtime.click('review-tab', { tab: 'today' });
  assert.strictEqual(runtime.ctx.__priorityCalls.length, 2);
});

test('返回后展示最新推荐顺序 A/B/C -> B/C/D', function () {
  const runtime = createRuntime(seedCacheFlow());
  enterReview(runtime);
  startAndAnswerA(runtime);
  runtime.click('back');
  const section = prioritySectionHTML(runtime.html());
  const latest = runtime.ctx.__priorityResults[1];
  assert.deepStrictEqual(cardIds(section), ['lp_5c_b', 'lp_5c_c', 'lp_5c_d']);
  assert.deepStrictEqual(cardIds(section), topIdsOf(latest));
  assert.strictEqual(section.indexOf('ID: lp_5c_a'), -1);
  const initial = runtime.ctx.__priorityResults[0];
  assert.deepStrictEqual(topIdsOf(initial), ['lp_5c_a', 'lp_5c_b', 'lp_5c_c']);
});

test('返回后展示最新事实型推荐理由且不再显示 A 旧卡片', function () {
  const runtime = createRuntime(seedCacheFlow());
  enterReview(runtime);
  startAndAnswerA(runtime);
  runtime.click('back');
  const section = prioritySectionHTML(runtime.html());
  const latest = runtime.ctx.__priorityResults[1];
  const before = runtime.ctx.__priorityResults[0];
  const beforeA = before.candidates.find(function (candidate) { return candidate.noteId === 'lp_5c_a'; });
  const latestA = latest.candidates.find(function (candidate) { return candidate.noteId === 'lp_5c_a'; });
  assert.strictEqual(section.indexOf('data-note-id="lp_5c_a"'), -1);
  assert.strictEqual(section.indexOf(CACHE_TITLES.lp_5c_a), -1);
  assert.ok(beforeA && latestA);
  assert.notDeepStrictEqual(latestA.reasons, beforeA.reasons);
  latest.candidates.slice(0, 3).forEach(function (candidate) {
    const actual = cardReasons(section, candidate.noteId);
    assert.strictEqual(actual.join('|'), Array.from(candidate.reasons).join('|'));
  });
});

test('重新计算成功后再次渲染不重复计算', function () {
  const runtime = createRuntime(seedCacheFlow());
  enterReview(runtime);
  startAndAnswerA(runtime);
  runtime.click('back');
  assert.strictEqual(runtime.ctx.__priorityCalls.length, 2);
  runtime.click('review-tab', { tab: 'wrong' });
  runtime.click('review-tab', { tab: 'today' });
  runtime.click('open-note', { id: 'lp_5c_b' });
  runtime.click('back');
  assert.strictEqual(runtime.ctx.__priorityCalls.length, 2);
});

test('重新计算失败时不展示旧缓存冒充最新结果', function () {
  const runtime = createRuntime(seedCacheFlow());
  enterReview(runtime);
  startAndAnswerA(runtime);
  runtime.ctx.__priorityThrow = true;
  runtime.click('back');
  assert.strictEqual(runtime.ctx.__priorityCalls.length, 2);
  const section = prioritySectionHTML(runtime.html());
  assert.strictEqual(cardIds(section).length, 0);
  assert.ok(section.indexOf('推荐数据暂时不可用。') >= 0);
  assert.strictEqual(section.indexOf('ID: lp_5c_a'), -1);
  assert.strictEqual(section.indexOf('ID: lp_5c_b'), -1);
});

test('答题成功后不进入错题重练页面或创建重练会话', function () {
  const runtime = createRuntime(seedCacheFlow());
  enterReview(runtime);
  startAndAnswerA(runtime);
  assert.ok(runtime.html().indexOf('id="view-answer"') >= 0);
  assert.strictEqual(runtime.html().indexOf('id="view-wrong-retry"'), -1);
  assert.strictEqual(runtime.store.wrongBookRetrySessions, undefined);
  runtime.click('back');
  assert.strictEqual(runtime.store.wrongBookRetrySessions, undefined);
});

test('缓存失效和重新计算不写存储，不改变持久化结构', function () {
  const runtime = createRuntime(seedCacheFlow());
  enterReview(runtime);
  const pkmBefore = runtime.db();
  const dailyTaskBefore = JSON.stringify(pkmBefore.dailyTask);
  const dailyQuizBefore = runtime.store.dailyQuizRecords;
  const topKeysBefore = Object.keys(runtime.store).sort();
  const spy = runtime.installWriteSpy();
  runtime.click('start-priority-review', { id: 'lp_5c_a' });
  assert.strictEqual(spy.writes.length, 0);
  answerA(runtime);
  assert.strictEqual(spy.writes.length, 2);
  assert.deepStrictEqual(spy.writes, ['pkm_web_v1', 'pkm_web_v1']);
  assert.strictEqual(spy.removes.length, 0);
  runtime.click('back');
  assert.strictEqual(runtime.ctx.__priorityCalls.length, 2);
  assert.strictEqual(spy.writes.length, 2);
  assert.strictEqual(spy.removes.length, 0);
  const pkmAfter = runtime.db();
  assert.strictEqual(JSON.stringify(pkmAfter.dailyTask), dailyTaskBefore);
  assert.strictEqual(runtime.store.dailyQuizRecords, dailyQuizBefore);
  assert.strictEqual(runtime.store.wrongBookRetrySessions, undefined);
  assert.deepStrictEqual(Object.keys(runtime.store).sort(), topKeysBefore);
  assert.deepStrictEqual(Object.keys(pkmAfter), Object.keys(pkmBefore));
  assert.strictEqual(pkmAfter.notes.length, pkmBefore.notes.length);
  assert.strictEqual(pkmAfter.records.length, pkmBefore.records.length + 1);
});

console.log('\nLearning priority cache tests: ' + passed + ' passed, ' + failed + ' failed, ' + (passed + failed) + ' total');
process.exit(failed ? 1 : 0);
