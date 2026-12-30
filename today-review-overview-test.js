// today-review-overview-test.js —— 第六期 6A 今日复习总览专项测试（Node 纯 DOM）
const fs = require('fs');
const path = require('path');
const vm = require('vm');
const assert = require('assert');

const AS_OF = '2026-12-30';
const OVERVIEW_TITLE = '今日复习总览';
const PRIORITY_TITLES = {
  c1: '优先知识一',
  c2: '优先知识二',
  c3: '优先知识三',
  c4: '优先知识四'
};

function makeNote(id, title, extra) {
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

function priorityNote(id) {
  const title = PRIORITY_TITLES[id];
  return makeNote(id, title, {
    what: title + ' 的核心含义',
    why: '',
    principle: '',
    relation: '',
    reflection: '',
    application: '',
    thought: ''
  });
}

function makeTask(noteIds, completedIds, extra) {
  const ids = (noteIds || []).slice();
  const done = (completedIds || []).slice();
  const answers = {};
  done.forEach(function (id) {
    answers[id] = {
      correct: true,
      selectedKey: 'A',
      selectedText: '选项 A',
      answerKey: 'A',
      answerText: '选项 A',
      explanation: '',
      rating: 'needs_review',
      nextReviewDate: '2027-01-06'
    };
  });
  return Object.assign({
    date: AS_OF,
    limit: 20,
    noteIds: ids,
    completedIds: done,
    answers: answers,
    status: ids.length === 0 ? 'empty' : (done.length >= ids.length ? 'completed' : 'in_progress'),
    stats: { correct: done.length, incorrect: 0 }
  }, extra || {});
}

function basePkm(notes, records, task, extra) {
  return Object.assign({
    version: 1,
    notes: notes || [],
    records: records || [],
    briefRecords: [],
    qaRecords: [],
    relations: [],
    learning: [],
    settings: { dailyCount: 20 },
    dailyTask: task || null,
    seeded: false
  }, extra || {});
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
    explanation: '总览测试记录',
    rating: 'unmastered',
    nextReviewDate: AS_OF,
    wrongCount: 1,
    eventId: eventId,
    source: 'formal_review',
    createdAt: createdAt
  };
}

function priorityPkm() {
  const notes = ['c1', 'c2', 'c3', 'c4'].map(priorityNote);
  const records = [
    formalWrong('c1', 'ev_c1', '2026-12-29T00:00:00.000Z'),
    formalWrong('c2', 'ev_c2', '2026-12-28T00:00:00.000Z'),
    formalWrong('c3', 'ev_c3', '2026-12-27T00:00:00.000Z'),
    formalWrong('c4', 'ev_c4', '2026-12-26T00:00:00.000Z')
  ];
  return basePkm(notes, records, makeTask(['c1', 'c2'], []));
}

function warmDailyQuizStore() {
  const question = {
    id: 'dq_warm',
    noteId: 'n1',
    field: 'what',
    stem: '预热每日选择题',
    options: [{ key: 'A', text: '选项 A' }, { key: 'B', text: '选项 B' }],
    answerKey: 'A',
    answerText: '选项 A',
    explanation: ''
  };
  const record = {
    date: AS_OF,
    questionIds: [question.id],
    questions: [question],
    answers: {},
    answerIds: [],
    completedIds: [],
    completedCount: 0,
    correctCount: 0,
    wrongCount: 0,
    accuracy: 0,
    status: 'in_progress',
    createdAt: AS_OF + 'T00:00:00.000Z',
    updatedAt: AS_OF + 'T00:00:00.000Z'
  };
  const records = {};
  records[AS_OF] = record;
  return records;
}

function createRuntime(seed, options) {
  const opts = options || {};
  const store = {};
  if (seed) store['pkm_web_v1'] = JSON.stringify(seed);
  if (opts.dailyQuizRecords) store['dailyQuizRecords'] = JSON.stringify(opts.dailyQuizRecords);
  if (opts.wrongRetry) store['wrongBookRetrySessions'] = JSON.stringify(opts.wrongRetry);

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
    fs.readFileSync(path.join(__dirname, 'app.js'), 'utf8'),
    'globalThis.__TestTodayReviewOverview = TodayReviewOverview;',
    'globalThis.__TestQuestions = Questions;',
    'globalThis.__TestWrongBook = WrongBook;',
    'globalThis.__TestWrongRetry = WrongRetry;'
  ].join('\n;\n');
  vm.runInNewContext(bundle, ctx, { filename: 'pkm-web-today-review-overview-test-bundle.js' });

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

function topBlock(html) {
  const start = html.indexOf('<div class="quiz-hero"');
  if (start < 0) return '';
  const end = html.indexOf('<section class="learning-priority card"', start);
  return end > start ? html.slice(start, end) : html.slice(start);
}

function overviewFromHtml(html) {
  const top = topBlock(html);
  if (!top) return null;
  const status = (top.match(/id="today-review-overview" data-today-overview-status="([^"]+)"/) || [])[1] || '';
  const title = (top.match(/class="quiz-hero__title">([^<]*)<\/div>/) || [])[1] || '';
  const summary = top.match(/class="today-overview__summary-text">已完成 <strong>(\d+)<\/strong> \/ 今日待复习 <strong>(\d+)<\/strong>/);
  const percent = top.match(/class="today-overview__percent">(\d+)%<\/div>/);
  const aria = top.match(/class="quiz-progress"[^>]*aria-valuenow="(\d+)"/);
  const width = top.match(/class="quiz-progress__bar" style="width:(\d+)%;"/);
  const statusText = (top.match(/class="today-overview__status">([^<]*)<\/span>/) || [])[1] || '';
  const unavailable = (top.match(/class="today-overview__unavailable"[^>]*>([^<]*)<\/div>/) || [])[1] || '';
  const settingText = (top.match(/class="quiz-hero__setting" data-action="open-settings">([^<]*)<\/div>/) || [])[1] || '';
  const stats = {};
  const statRe = /<div class="quiz-stat"><div class="quiz-stat__value">(\d+)<\/div><div class="quiz-stat__label">([^<]+)<\/div><\/div>/g;
  let match;
  while ((match = statRe.exec(top))) stats[match[2]] = Number(match[1]);
  return {
    status: status,
    title: title,
    completed: summary ? Number(summary[1]) : null,
    total: summary ? Number(summary[2]) : null,
    remaining: stats['剩余'] === undefined ? null : stats['剩余'],
    overdue: stats['另计逾期'] === undefined ? null : stats['另计逾期'],
    percent: percent ? Number(percent[1]) : null,
    progressAria: aria ? Number(aria[1]) : null,
    progressWidth: width ? Number(width[1]) : null,
    stats: stats,
    statusText: statusText,
    unavailable: unavailable,
    settingText: settingText
  };
}

function overviewSnapshot(overview) {
  return {
    status: overview.status,
    total: overview.total,
    completed: overview.completed,
    remaining: overview.remaining,
    overdue: overview.overdue,
    percent: overview.percent,
    statusText: overview.statusText
  };
}

function findChooseOption(html) {
  const match = html.match(/data-action="choose-option" data-key="([^"]+)" data-text="([^"]*)"/);
  return match ? { key: match[1], text: match[2] } : null;
}

function findAnswerOptionByText(html, text) {
  const re = /data-action="choose-option" data-key="([^"]+)" data-text="([^"]*)"/g;
  let match;
  let found = null;
  while ((match = re.exec(html))) {
    if (match[2] === text) found = { key: match[1], text: match[2] };
  }
  return found;
}

function enterReview(runtime) {
  runtime.click('go-tab', { tab: 'review' });
}

function forceOverviewResult(runtime, result) {
  const helper = runtime.ctx.__TestTodayReviewOverview;
  const original = helper.build;
  helper.build = function () { return result; };
  return function restore() { helper.build = original; };
}

function warmNormalSeed() {
  return basePkm(
    [makeNote('n1', '知识一'), makeNote('n2', '知识二')],
    [],
    makeTask(['n1', 'n2'], ['n1'])
  );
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

test('今日待复习总数只由 dailyTask.noteIds 决定', function () {
  const notes = [
    makeNote('n1', '知识一'), makeNote('n2', '知识二'),
    makeNote('n3', '知识三'), makeNote('n4', '知识四'),
    makeNote('n5', '今天额外到期'), makeNote('n6', '历史逾期', { reviewDate: '2026-12-29' })
  ];
  const runtime = createRuntime(basePkm(notes, [], makeTask(['n1', 'n2', 'n3', 'n4'], ['n1'])));
  enterReview(runtime);
  const overview = overviewFromHtml(runtime.html());
  assert.ok(overview);
  assert.strictEqual(overview.total, 4);
});

test('已完成数量使用 dailyTask.completedIds', function () {
  const runtime = createRuntime(basePkm(
    [makeNote('n1', '知识一'), makeNote('n2', '知识二'), makeNote('n3', '知识三'), makeNote('n4', '知识四')],
    [],
    makeTask(['n1', 'n2', 'n3', 'n4'], ['n1'])
  ));
  enterReview(runtime);
  assert.strictEqual(overviewFromHtml(runtime.html()).completed, 1);
});

test('剩余数量等于总数减已完成', function () {
  const runtime = createRuntime(basePkm(
    [makeNote('n1', '知识一'), makeNote('n2', '知识二'), makeNote('n3', '知识三'), makeNote('n4', '知识四')],
    [],
    makeTask(['n1', 'n2', 'n3', 'n4'], ['n1'])
  ));
  enterReview(runtime);
  assert.strictEqual(overviewFromHtml(runtime.html()).remaining, 3);
});

test('完成百分比和进度条按已完成数计算', function () {
  const runtime = createRuntime(basePkm(
    [makeNote('n1', '知识一'), makeNote('n2', '知识二'), makeNote('n3', '知识三'), makeNote('n4', '知识四')],
    [],
    makeTask(['n1', 'n2', 'n3', 'n4'], ['n1'])
  ));
  enterReview(runtime);
  const overview = overviewFromHtml(runtime.html());
  assert.strictEqual(overview.percent, 25);
  assert.strictEqual(overview.progressAria, 25);
  assert.strictEqual(overview.progressWidth, 25);
});

test('总数为 0 时显示 0% 和今日暂无复习安排', function () {
  const runtime = createRuntime(basePkm([], [], null));
  enterReview(runtime);
  const html = runtime.html();
  const overview = overviewFromHtml(html);
  assert.strictEqual(overview.status, 'empty');
  assert.strictEqual(overview.total, 0);
  assert.strictEqual(overview.completed, 0);
  assert.strictEqual(overview.percent, 0);
  assert.strictEqual(overview.statusText, '今日暂无复习安排');
  assert.strictEqual(html.indexOf('NaN'), -1);
});

test('全部完成时显示 100% 和今日任务已完成', function () {
  const runtime = createRuntime(basePkm(
    [makeNote('n1', '知识一'), makeNote('n2', '知识二')],
    [],
    makeTask(['n1', 'n2'], ['n1', 'n2'])
  ));
  enterReview(runtime);
  const overview = overviewFromHtml(runtime.html());
  assert.strictEqual(overview.status, 'completed');
  assert.strictEqual(overview.total, 2);
  assert.strictEqual(overview.completed, 2);
  assert.strictEqual(overview.remaining, 0);
  assert.strictEqual(overview.percent, 100);
  assert.strictEqual(overview.statusText, '今日任务已完成');
});

test('逾期数量独立显示并标注另计', function () {
  const notes = [
    makeNote('t1', '今日任务一'), makeNote('t2', '今日任务二'),
    makeNote('o1', '逾期一', { reviewDate: '2026-12-29' }),
    makeNote('o2', '逾期二', { reviewDate: '2026-12-28' })
  ];
  const runtime = createRuntime(basePkm(notes, [], makeTask(['t1', 't2'], ['t1'])));
  enterReview(runtime);
  const overview = overviewFromHtml(runtime.html());
  assert.strictEqual(overview.stats['另计逾期'], 2);
  assert.strictEqual(overview.overdue, 2);
});

test('逾期不进入今日总数、已完成、剩余和进度', function () {
  const notes = [
    makeNote('t1', '今日任务一'), makeNote('t2', '今日任务二'),
    makeNote('o1', '逾期一', { reviewDate: '2026-12-29' }),
    makeNote('o2', '逾期二', { reviewDate: '2026-12-28' }),
    makeNote('o3', '逾期三', { reviewDate: '2026-12-27' })
  ];
  const runtime = createRuntime(basePkm(notes, [], makeTask(['t1', 't2'], ['t1'])));
  enterReview(runtime);
  const overview = overviewFromHtml(runtime.html());
  assert.strictEqual(overview.total, 2);
  assert.strictEqual(overview.completed, 1);
  assert.strictEqual(overview.remaining, 1);
  assert.strictEqual(overview.percent, 50);
  assert.strictEqual(overview.overdue, 3);
});

test('已掌握知识不会被额外加入今日任务', function () {
  const notes = [
    makeNote('u1', '未掌握知识'),
    makeNote('m1', '已掌握知识', { reviewStatus: 'mastered' })
  ];
  const runtime = createRuntime(basePkm(notes, [], null));
  enterReview(runtime);
  const overview = overviewFromHtml(runtime.html());
  assert.strictEqual(overview.total, 1);
  assert.deepStrictEqual(runtime.db().dailyTask.noteIds, ['u1']);
});

test('每日选择题答题不改变今日总览', function () {
  const runtime = createRuntime(basePkm(
    [makeNote('n1', '知识一'), makeNote('n2', '知识二')],
    [],
    makeTask(['n1', 'n2'], [])
  ));
  enterReview(runtime);
  const before = overviewSnapshot(overviewFromHtml(runtime.html()));
  runtime.click('start-daily-quiz');
  const option = runtime.html().match(/data-action="daily-quiz-option" data-key="([^"]+)" data-text="([^"]*)"/);
  assert.ok(option);
  runtime.click('daily-quiz-option', { key: option[1], text: option[2] });
  runtime.click('daily-quiz-submit');
  runtime.click('back');
  const after = overviewSnapshot(overviewFromHtml(runtime.html()));
  assert.deepStrictEqual(after, before);
  const quiz = JSON.parse(runtime.store['dailyQuizRecords'])[AS_OF];
  assert.strictEqual(quiz.completedCount, 1);
});

test('错题重练会话不改变今日总览', function () {
  const runtime = createRuntime(basePkm(
    [makeNote('n1', '知识一'), makeNote('n2', '知识二')],
    [],
    makeTask(['n1', 'n2'], [])
  ));
  enterReview(runtime);
  const before = overviewSnapshot(overviewFromHtml(runtime.html()));
  const question = runtime.ctx.__TestQuestions.buildPracticePool(runtime.db().notes)[0];
  runtime.ctx.addRecord({
    noteId: question.noteId,
    field: question.field,
    questionId: question.id,
    questionSnapshot: question,
    correct: false,
    selectedKey: 'A',
    selectedText: '错误选项',
    answerKey: question.answerKey,
    answerText: question.answerText,
    explanation: question.explanation || '',
    wrongCount: 1,
    eventId: 'ev_retry_overview',
    source: 'practice'
  });
  const entry = runtime.ctx.__TestWrongBook.unresolvedEntries()[0];
  assert.ok(entry);
  const started = runtime.ctx.__TestWrongRetry.startSession([entry], { now: '2026-12-30T10:00:00.000Z' });
  assert.ok(started && started.session);
  runtime.click('review-tab', { tab: 'today' });
  const after = overviewSnapshot(overviewFromHtml(runtime.html()));
  assert.deepStrictEqual(after, before);
});

test('5C 优先复习不改变今日总览', function () {
  const runtime = createRuntime(priorityPkm());
  enterReview(runtime);
  const before = overviewSnapshot(overviewFromHtml(runtime.html()));
  assert.ok(runtime.html().indexOf('data-note-id="c1"') >= 0);
  runtime.click('start-priority-review', { id: 'c1' });
  const option = findAnswerOptionByText(runtime.html(), PRIORITY_TITLES.c1 + ' 的核心含义');
  assert.ok(option);
  runtime.click('choose-option', option);
  runtime.click('back');
  const after = overviewSnapshot(overviewFromHtml(runtime.html()));
  assert.deepStrictEqual(after, before);
  assert.strictEqual(runtime.db().dailyTask.completedIds.length, 0);
});

test('随时练不改变今日总览', function () {
  const runtime = createRuntime(basePkm(
    [makeNote('n1', '知识一'), makeNote('n2', '知识二')],
    [],
    makeTask(['n1', 'n2'], [])
  ));
  enterReview(runtime);
  const before = overviewSnapshot(overviewFromHtml(runtime.html()));
  runtime.click('review-tab', { tab: 'practice' });
  runtime.click('start-practice');
  const option = findChooseOption(runtime.html());
  assert.ok(option);
  runtime.click('choose-option', option);
  runtime.click('back');
  const after = overviewSnapshot(overviewFromHtml(runtime.html()));
  assert.deepStrictEqual(after, before);
});

test('手动评分不改变今日总览', function () {
  const runtime = createRuntime(basePkm(
    [makeNote('n1', '知识一'), makeNote('n2', '知识二')],
    [],
    makeTask(['n1', 'n2'], [])
  ));
  enterReview(runtime);
  const before = overviewSnapshot(overviewFromHtml(runtime.html()));
  runtime.click('open-note', { id: 'n1' });
  runtime.click('open-review-sheet');
  runtime.click('rate-note', { rating: 'mastered' });
  runtime.click('back');
  const after = overviewSnapshot(overviewFromHtml(runtime.html()));
  assert.deepStrictEqual(after, before);
  const note = runtime.db().notes.find(function (item) { return item.id === 'n1'; });
  assert.strictEqual(note.reviewStatus, 'mastered');
});

test('历史 records 不用于推断任务完成', function () {
  const runtime = createRuntime(basePkm(
    [makeNote('n1', '知识一'), makeNote('n2', '知识二')],
    [{
      id: 'record_history',
      type: 'quiz_answer',
      noteId: 'n1',
      field: 'what',
      questionId: 'q_n1_what',
      correct: true,
      eventId: 'ev_history',
      source: 'today',
      createdAt: '2026-12-30T01:00:00.000Z'
    }],
    makeTask(['n1', 'n2'], [])
  ));
  enterReview(runtime);
  const overview = overviewFromHtml(runtime.html());
  assert.strictEqual(overview.total, 2);
  assert.strictEqual(overview.completed, 0);
});

test('当天任务快照不因新增今天到期知识而变化', function () {
  const runtime = createRuntime(basePkm(
    [makeNote('n1', '知识一')],
    [],
    makeTask(['n1'], [])
  ));
  enterReview(runtime);
  const before = overviewFromHtml(runtime.html());
  const data = runtime.db();
  data.notes.push(makeNote('n2', '后加的今日到期知识'));
  runtime.store['pkm_web_v1'] = JSON.stringify(data);
  runtime.click('review-tab', { tab: 'today' });
  const after = overviewFromHtml(runtime.html());
  assert.strictEqual(before.total, 1);
  assert.strictEqual(after.total, 1);
  assert.deepStrictEqual(runtime.db().dailyTask.noteIds, ['n1']);
});

test('当天任务快照不因修改题量设置而变化', function () {
  const runtime = createRuntime(basePkm(
    [makeNote('n1', '知识一'), makeNote('n2', '知识二')],
    [],
    makeTask(['n1', 'n2'], [])
  ));
  enterReview(runtime);
  const before = overviewFromHtml(runtime.html());
  runtime.click('open-settings');
  runtime.click('set-daily-count', { count: 10 });
  const after = overviewFromHtml(runtime.html());
  assert.strictEqual(before.total, 2);
  assert.strictEqual(after.total, 2);
  assert.strictEqual(runtime.db().settings.dailyCount, 10);
  assert.strictEqual(runtime.db().dailyTask.limit, 20);
});

test('缺少 dailyTask 时 helper 返回不可用，显示层显示今日任务数据暂不可用', function () {
  const runtime = createRuntime(warmNormalSeed());
  const direct = runtime.ctx.__TestTodayReviewOverview.build(null, { today: AS_OF });
  assert.strictEqual(direct.ok, false);
  assert.strictEqual(direct.reason, 'missing_task');
  const restore = forceOverviewResult(runtime, { ok: false, reason: 'missing_task' });
  enterReview(runtime);
  const overview = overviewFromHtml(runtime.html());
  assert.strictEqual(overview.status, 'unavailable');
  assert.strictEqual(overview.unavailable, '今日任务数据暂不可用');
  assert.strictEqual(overview.total, null);
  restore();
});

test('任务日期不匹配时 helper 返回不可用，显示层显示不可用状态', function () {
  const runtime = createRuntime(warmNormalSeed());
  const stale = makeTask(['n1'], []);
  stale.date = '2026-12-29';
  const direct = runtime.ctx.__TestTodayReviewOverview.build(stale, { today: AS_OF });
  assert.strictEqual(direct.ok, false);
  assert.strictEqual(direct.reason, 'date_mismatch');
  const restore = forceOverviewResult(runtime, { ok: false, reason: 'date_mismatch' });
  enterReview(runtime);
  const overview = overviewFromHtml(runtime.html());
  assert.strictEqual(overview.status, 'unavailable');
  assert.strictEqual(overview.unavailable, '今日任务数据暂不可用');
  restore();
});

test('noteIds 重复时页面显示不可用', function () {
  const runtime = createRuntime(basePkm(
    [makeNote('n1', '知识一')],
    [],
    makeTask(['n1', 'n1'], [])
  ));
  enterReview(runtime);
  const overview = overviewFromHtml(runtime.html());
  assert.strictEqual(overview.status, 'unavailable');
  assert.strictEqual(overview.unavailable, '今日任务数据暂不可用');
  assert.strictEqual(overview.total, null);
});

test('completedIds 重复时页面显示不可用', function () {
  const runtime = createRuntime(basePkm(
    [makeNote('n1', '知识一'), makeNote('n2', '知识二')],
    [],
    makeTask(['n1', 'n2'], ['n1', 'n1'])
  ));
  enterReview(runtime);
  assert.strictEqual(overviewFromHtml(runtime.html()).status, 'unavailable');
});

test('completedIds 存在不属于 noteIds 的 ID 时页面显示不可用', function () {
  const runtime = createRuntime(basePkm(
    [makeNote('n1', '知识一'), makeNote('n2', '知识二')],
    [],
    makeTask(['n1', 'n2'], ['n1', 'n9'])
  ));
  enterReview(runtime);
  const overview = overviewFromHtml(runtime.html());
  assert.strictEqual(overview.status, 'unavailable');
  assert.strictEqual(overview.unavailable, '今日任务数据暂不可用');
});

test('completedIds 数量大于任务总数时页面显示不可用', function () {
  const runtime = createRuntime(basePkm(
    [makeNote('n1', '知识一'), makeNote('n2', '知识二')],
    [],
    makeTask(['n1', 'n2'], ['n1', 'n2', 'n9'])
  ));
  enterReview(runtime);
  const overview = overviewFromHtml(runtime.html());
  assert.strictEqual(overview.status, 'unavailable');
  assert.strictEqual(overview.unavailable, '今日任务数据暂不可用');
});

test('总览渲染不增加 localStorage 写入', function () {
  const runtime = createRuntime(warmNormalSeed(), { dailyQuizRecords: warmDailyQuizStore() });
  const spy = runtime.installWriteSpy();
  enterReview(runtime);
  assert.strictEqual(spy.writes.length, 0);
  assert.strictEqual(spy.removes.length, 0);
  assert.strictEqual(overviewFromHtml(runtime.html()).total, 2);
});

test('总览渲染沿用现有初始化，不额外调用任务创建或保存', function () {
  const runtime = createRuntime(warmNormalSeed(), { dailyQuizRecords: warmDailyQuizStore() });
  let getTaskCalls = 0;
  let getQuizRecordCalls = 0;
  let saveTaskCalls = 0;
  let saveQuizCalls = 0;
  const originalGetTask = runtime.ctx.getDailyTask;
  const originalGetQuizRecord = runtime.ctx.getDailyQuizRecord;
  const originalSaveTask = runtime.ctx.saveDailyTask;
  const originalSaveQuiz = runtime.ctx.saveDailyQuizRecord;
  runtime.ctx.getDailyTask = function () { getTaskCalls += 1; return originalGetTask(); };
  runtime.ctx.getDailyQuizRecord = function (date) { getQuizRecordCalls += 1; return originalGetQuizRecord(date); };
  runtime.ctx.saveDailyTask = function (task) { saveTaskCalls += 1; return originalSaveTask(task); };
  runtime.ctx.saveDailyQuizRecord = function (record) { saveQuizCalls += 1; return originalSaveQuiz(record); };
  enterReview(runtime);
  assert.strictEqual(getTaskCalls, 1);
  assert.strictEqual(getQuizRecordCalls, 1);
  assert.strictEqual(saveTaskCalls, 0);
  assert.strictEqual(saveQuizCalls, 0);
});

test('总览 helper 不调用 5B，且 5B 抛错时总览仍正确', function () {
  const runtime = createRuntime(warmNormalSeed());
  const task = runtime.db().dailyTask;
  const before = runtime.ctx.__priorityCalls.length;
  runtime.ctx.__TestTodayReviewOverview.build(task, { today: AS_OF });
  assert.strictEqual(runtime.ctx.__priorityCalls.length, before);
  runtime.ctx.__priorityThrow = true;
  enterReview(runtime);
  const overview = overviewFromHtml(runtime.html());
  assert.strictEqual(overview.status, 'in_progress');
  assert.strictEqual(overview.total, 2);
  assert.strictEqual(runtime.ctx.__priorityCalls.length, 1);
});

test('总览重复渲染不增加 5C 缓存计算次数', function () {
  const runtime = createRuntime(warmNormalSeed());
  enterReview(runtime);
  assert.strictEqual(runtime.ctx.__priorityCalls.length, 1);
  runtime.click('review-tab', { tab: 'overdue' });
  runtime.click('review-tab', { tab: 'today' });
  runtime.click('go-tab', { tab: 'home' });
  runtime.click('go-tab', { tab: 'review' });
  assert.strictEqual(runtime.ctx.__priorityCalls.length, 1);
});

test('5C 模块位于总览之后、每日选择题卡片之前', function () {
  const runtime = createRuntime(warmNormalSeed());
  enterReview(runtime);
  const html = runtime.html();
  const heroIndex = html.indexOf('class="quiz-hero"');
  const priorityIndex = html.indexOf('id="learning-priority-section"');
  const dailyQuizIndex = html.indexOf('class="daily-quiz-card card"');
  assert.ok(heroIndex >= 0);
  assert.ok(priorityIndex > heroIndex);
  assert.ok(dailyQuizIndex > priorityIndex);
});

test('豆包训练入口和历史入口仍然存在', function () {
  const runtime = createRuntime(warmNormalSeed());
  enterReview(runtime);
  const html = runtime.html();
  assert.ok(html.indexOf('data-action="copy-doubao-deep"') >= 0);
  assert.ok(html.indexOf('data-action="open-qa-records"') >= 0);
  runtime.click('open-qa-records');
  assert.ok(runtime.html().indexOf('id="view-qa-records"') >= 0);
  assert.ok(runtime.html().indexOf('主观问答训练记录') >= 0);
});

test('题量上限设置入口仍可正常使用', function () {
  const runtime = createRuntime(warmNormalSeed());
  enterReview(runtime);
  runtime.click('open-settings');
  assert.ok(runtime.html().indexOf('每日复习题量') >= 0);
  runtime.click('set-daily-count', { count: 10 });
  assert.strictEqual(runtime.db().settings.dailyCount, 10);
  assert.strictEqual(overviewFromHtml(runtime.html()).settingText, '题量上限 10');
});

test('顶部标题固定为今日复习总览，不再使用每日选择题练习', function () {
  const runtime = createRuntime(warmNormalSeed());
  enterReview(runtime);
  const overview = overviewFromHtml(runtime.html());
  assert.strictEqual(overview.title, OVERVIEW_TITLE);
  assert.strictEqual(topBlock(runtime.html()).indexOf('每日选择题练习'), -1);
});

test('进度条具备可访问名称、数值和视觉宽度', function () {
  const runtime = createRuntime(basePkm(
    [makeNote('n1', '知识一'), makeNote('n2', '知识二'), makeNote('n3', '知识三'), makeNote('n4', '知识四')],
    [],
    makeTask(['n1', 'n2', 'n3', 'n4'], ['n1'])
  ));
  enterReview(runtime);
  const top = topBlock(runtime.html());
  assert.ok(top.indexOf('role="progressbar"') >= 0);
  assert.ok(top.indexOf('aria-label="今日任务完成进度"') >= 0);
  assert.ok(top.indexOf('aria-valuemin="0"') >= 0);
  assert.ok(top.indexOf('aria-valuemax="100"') >= 0);
  assert.ok(top.indexOf('aria-valuenow="25"') >= 0);
  assert.ok(top.indexOf('style="width:25%;"') >= 0);
});

test('顶部总览不再混入正确率、错题数或全局错题本数量', function () {
  const runtime = createRuntime(warmNormalSeed());
  enterReview(runtime);
  const top = topBlock(runtime.html());
  assert.strictEqual(top.indexOf('正确率'), -1);
  assert.strictEqual(top.indexOf('错题本'), -1);
  assert.strictEqual(top.indexOf('待答题'), -1);
  assert.strictEqual(top.indexOf('>错题<'), -1);
});

test('另计逾期使用全局统计，不跟随领域筛选', function () {
  const notes = [
    makeNote('n1', '知识一'),
    makeNote('o1', '认知逾期', { reviewDate: '2026-12-29' }),
    makeNote('o2', '社会逾期', { reviewDate: '2026-12-28', categoryId: 'society' })
  ];
  const runtime = createRuntime(basePkm(notes, [], makeTask(['n1'], [])));
  enterReview(runtime);
  assert.strictEqual(overviewFromHtml(runtime.html()).overdue, 2);
  runtime.click('review-domain', { id: 'cognition' });
  assert.strictEqual(overviewFromHtml(runtime.html()).overdue, 2);
});

console.log('\nToday review overview tests: ' + passed + ' passed, ' + failed + ' failed, ' + (passed + failed) + ' total');
process.exit(failed ? 1 : 0);
