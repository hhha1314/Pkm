// daily-exploration-test.js — PKM 第八期 8A 每日知识探索专项测试
const fs = require('fs');
const path = require('path');
const vm = require('vm');
const assert = require('assert');

const root = __dirname;
const sourceFiles = [
  'taxonomy.js',
  'relationTypes.js',
  'storage.js',
  'questions.js',
  'doubao.js',
  'network.js',
  'network-ui.js'
];
const sourceText = {};
sourceFiles.forEach(function (name) {
  sourceText[name] = fs.readFileSync(path.join(root, name), 'utf8');
});
const appSource = fs.readFileSync(path.join(root, 'app.js'), 'utf8');
const styleSource = fs.readFileSync(path.join(root, 'style.css'), 'utf8');

const REQUIRED_WRITE_FUNCTIONS = [
  'saveNote',
  'updateNoteFields',
  'saveDailyTask',
  'saveDailyQuizRecord',
  'addRecord',
  'addQaRecord',
  'saveRelationMeta'
];

function makeNote(id, title, extra) {
  return Object.assign({
    id: id,
    title: title,
    categoryId: 'cognition',
    status: 'published',
    reviewStatus: 'unmastered',
    reviewDate: '2026-01-01',
    reviewCount: 0,
    lastReviewedAt: null,
    createdAt: '2025-01-01T00:00:00.000Z',
    updatedAt: '2025-01-02T00:00:00.000Z',
    tags: [],
    sourceText: '内容 ' + id,
    relatedIds: [],
    what: '',
    why: '',
    principle: '',
    relation: '',
    reflection: '',
    application: '',
    thought: ''
  }, extra || {});
}

function makeStoreData(notes, extra) {
  return Object.assign({
    version: 1,
    notes: notes || [],
    records: [],
    briefRecords: [],
    qaRecords: [],
    relations: [],
    learning: [],
    settings: { dailyCount: 20 },
    dailyTask: null,
    seeded: false
  }, extra || {});
}

function mount(notes, today, options) {
  options = options || {};
  const store = {};
  const data = makeStoreData(notes, options.extraData);
  const seed = JSON.stringify(data);
  store.pkm_web_v1 = seed;
  if (options.dailyQuizRecords !== undefined) {
    store.dailyQuizRecords = options.dailyQuizRecords;
  }
  const beforeKeys = Object.keys(store).sort();
  const listeners = {};
  const writeCounts = { dbSave: 0, setItem: 0, random: 0 };
  const functionCounts = {};
  const consoleErrors = [];

  const appEl = {
    _html: '',
    clientWidth: options.clientWidth || 390,
    set innerHTML(value) { this._html = value; },
    get innerHTML() { return this._html; },
    addEventListener: function (type, fn) {
      (listeners[type] = listeners[type] || []).push(fn);
    },
    querySelectorAll: function () { return []; },
    querySelector: function () { return null; }
  };
  const fakeConsole = {
    log: function () {},
    warn: function () {},
    error: function () {
      consoleErrors.push(Array.prototype.map.call(arguments, String).join(' '));
    }
  };
  const textProto = { select: function () {}, setSelectionRange: function () {} };
  const document = {
    getElementById: function (id) {
      if (id === 'app') return appEl;
      return null;
    },
    createElement: function () {
      return Object.assign({
        className: '',
        textContent: '',
        value: '',
        style: {},
        setAttribute: function () {},
        appendChild: function () {},
        removeChild: function () {}
      }, textProto);
    },
    body: {
      appendChild: function () {},
      removeChild: function () {}
    },
    querySelector: function () { return null; },
    querySelectorAll: function () { return []; }
  };
  const window = {
    scrollTo: function () {},
    scrollY: 0,
    addEventListener: function () {},
    removeEventListener: function () {},
    confirm: function () { return true; }
  };
  const localStorage = {
    getItem: function (key) {
      return Object.prototype.hasOwnProperty.call(store, key) ? store[key] : null;
    },
    setItem: function (key, value) {
      writeCounts.setItem += 1;
      store[key] = String(value);
    },
    removeItem: function (key) {
      delete store[key];
    }
  };
  const ctx = {
    document: document,
    window: window,
    localStorage: localStorage,
    navigator: { clipboard: { writeText: function () { return Promise.resolve(); } } },
    console: fakeConsole,
    setTimeout: function () { return 0; },
    clearTimeout: function () {},
    setInterval: function () { return 0; },
    clearInterval: function () {},
    alert: function () {},
    confirm: function () { return true; },
    Blob: function () {},
    FileReader: function () {},
    URL: { createObjectURL: function () { return ''; }, revokeObjectURL: function () {} },
    __writeCounts: writeCounts,
    __writeFunctionCounts: functionCounts
  };
  ctx.globalThis = ctx;

  const instrument = [
    'globalThis.__TestDB = DB;',
    'DB.todayKey = function () { return ' + JSON.stringify(today) + '; };',
    '(function () {',
    '  var originalSave = DB.save;',
    '  DB.save = function (data) {',
    '    globalThis.__writeCounts.dbSave += 1;',
    '    return originalSave.call(DB, data);',
    '  };',
    '  var originalRandom = Math.random;',
    '  Math.random = function () {',
    '    globalThis.__writeCounts.random += 1;',
    '    return originalRandom.apply(Math, arguments);',
    '  };',
    '  var names = ' + JSON.stringify(REQUIRED_WRITE_FUNCTIONS) + ';',
    '  names.forEach(function (name) {',
    '    var original = globalThis[name];',
    '    if (typeof original !== "function") return;',
    '    globalThis[name] = function () {',
    '      globalThis.__writeFunctionCounts[name] = (globalThis.__writeFunctionCounts[name] || 0) + 1;',
    '      return original.apply(this, arguments);',
    '    };',
    '  });',
    '})();'
  ].join('\n');

  const bundle = [
    sourceText['taxonomy.js'],
    sourceText['relationTypes.js'],
    sourceText['storage.js'],
    instrument,
    sourceText['questions.js'],
    sourceText['doubao.js'],
    sourceText['network.js'],
    sourceText['network-ui.js'],
    appSource
  ].join(';\n');

  vm.runInNewContext(bundle, ctx, { filename: 'pkm-web-phase8-daily-exploration-bundle.js' });
  return {
    ctx: ctx,
    appEl: appEl,
    store: store,
    listeners: listeners,
    writeCounts: writeCounts,
    functionCounts: functionCounts,
    consoleErrors: consoleErrors,
    seed: seed,
    beforeKeys: beforeKeys
  };
}

function click(env, action, data) {
  const target = {
    dataset: Object.assign({ action: action }, data || {}),
    classList: { contains: function () { return false; } },
    closest: function (selector) {
      return selector === '[data-action]' ? this : null;
    }
  };
  (env.listeners.click || []).forEach(function (fn) {
    fn({ target: target });
  });
}

function cardId(env) {
  const match = /<div class="daily-exploration-card[^"]*" data-action="open-note" data-id="([^"]+)"/.exec(env.appEl.innerHTML);
  return match ? match[1] : '';
}

function dailySection(html) {
  const start = html.indexOf('<div class="section daily-exploration-section">');
  if (start < 0) return '';
  const next = html.indexOf(
    '<div class="section"><div class="section-head"><div><div class="section-title">八大知识领域',
    start
  );
  return html.slice(start, next < 0 ? html.length : next);
}

function cardTitle(env) {
  const section = dailySection(env.appEl.innerHTML);
  const match = /<div class="daily-exploration-card__title">([\s\S]*?)<\/div>/.exec(section);
  return match ? match[1] : '';
}

function expectedDayIndex(dateKey) {
  const parts = String(dateKey).split('-').map(Number);
  return Math.round((Date.UTC(parts[0], parts[1] - 1, parts[2]) - Date.UTC(2000, 0, 1)) / 86400000);
}

function pickForDate(notes, date) {
  return mount(notes, date);
}

function test(name, fn) {
  tests.push({ name: name, fn: fn });
}
const tests = [];

test('同一天重复加载和重新进入首页，推荐 ID 一致', function () {
  const notes = [
    makeNote('a', '知识 A'),
    makeNote('b', '知识 B'),
    makeNote('c', '知识 C')
  ];
  const first = mount(notes, '2026-01-03');
  const second = mount(notes, '2026-01-03');
  assert.ok(cardId(first));
  assert.strictEqual(cardId(first), cardId(second));
  const before = cardId(first);
  click(first, 'go-tab', { tab: 'library' });
  assert.ok(first.appEl.innerHTML.indexOf('id="view-library"') >= 0);
  click(first, 'go-tab', { tab: 'home' });
  assert.strictEqual(cardId(first), before);
});

test('候选池稳定且大于一条时，连续日期不重复', function () {
  const notes = [
    makeNote('a', '知识 A'),
    makeNote('b', '知识 B'),
    makeNote('c', '知识 C')
  ];
  const one = cardId(pickForDate(notes, '2026-02-01'));
  const two = cardId(pickForDate(notes, '2026-02-02'));
  assert.ok(one);
  assert.ok(two);
  assert.notStrictEqual(one, two);
});

test('未正式复习的知识优先于已复习知识', function () {
  const notes = [
    makeNote('u1', '未复习一'),
    makeNote('u2', '未复习二'),
    makeNote('r1', '已复习', {
      reviewCount: 1,
      lastReviewedAt: '2025-12-01T00:00:00.000Z'
    })
  ];
  ['2026-03-01', '2026-03-02', '2026-03-03', '2026-03-04'].forEach(function (date) {
    const id = cardId(pickForDate(notes, date));
    assert.ok(id === 'u1' || id === 'u2', '不应优先选择已复习知识');
  });
});

test('未复习池为空时回退到全部合格知识', function () {
  const notes = [
    makeNote('r1', '已复习一', { reviewCount: 1, lastReviewedAt: '2025-12-01T00:00:00.000Z' }),
    makeNote('r2', '已复习二', { reviewCount: 2, lastReviewedAt: '2025-12-02T00:00:00.000Z' })
  ];
  const env = mount(notes, '2026-04-01');
  assert.ok(cardId(env) === 'r1' || cardId(env) === 'r2');
});

test('稳定排序按七维填充数、createdAt、id 进行并用于日期轮换', function () {
  const notes = [
    makeNote('b', '零填充', { createdAt: '2024-01-01T00:00:00.000Z' }),
    makeNote('z', '同填充较晚', {
      sourceText: '',
      what: '内容',
      createdAt: '2023-01-01T00:00:00.000Z'
    }),
    makeNote('a', '同填充较早', {
      sourceText: '',
      what: '内容',
      createdAt: '2023-01-01T00:00:00.000Z'
    })
  ];
  const ordered = ['b', 'a', 'z'];
  ['2025-12-31', '2026-01-01', '2026-01-02'].forEach(function (date) {
    const index = ((expectedDayIndex(date) % ordered.length) + ordered.length) % ordered.length;
    assert.strictEqual(cardId(pickForDate(notes, date)), ordered[index], date);
  });
});

test('仅选择严格 published 且标题有效的知识', function () {
  const invalid = [
    makeNote('draft', '草稿', { status: 'draft' }),
    makeNote('missing-status', '缺状态', { status: undefined }),
    makeNote('empty-title', '   '),
    makeNote('numeric-title', 123),
    makeNote('title-only', '只有标题', {
      sourceText: '',
      what: '',
      why: '',
      principle: '',
      relation: '',
      reflection: '',
      application: '',
      thought: ''
    })
  ];
  assert.strictEqual(cardId(mount(invalid, '2026-05-01')), '');
  const withValid = invalid.concat([makeNote('valid', '合格知识')]);
  assert.strictEqual(cardId(mount(withValid, '2026-05-01')), 'valid');
});

test('非对象、缺少 ID、重复 ID 被安全跳过或去重', function () {
  const duplicateA = makeNote('dup', '重复一');
  const duplicateB = makeNote('dup', '重复二');
  const notes = [
    null,
    '不是对象',
    42,
    [],
    { title: '缺少 ID', status: 'published', sourceText: '内容' },
    duplicateA,
    duplicateB,
    makeNote('valid', '有效知识')
  ];
  const env = mount(notes, '2026-05-02');
  assert.strictEqual(cardId(env) === 'dup' || cardId(env) === 'valid', true);
  ['2026-05-02', '2026-05-03', '2026-05-04'].forEach(function (date) {
    assert.strictEqual(cardTitle(mount([duplicateA, duplicateB], date)), '重复一');
  });
});

test('异常字段数据不导致首页渲染崩溃', function () {
  const weird = makeNote('weird', '异常字段', {
    categoryId: { bad: true },
    tags: [],
    sourceText: '可读内容',
    what: {},
    why: 123,
    createdAt: {},
    updatedAt: {},
    reviewDate: {},
    reviewCount: {},
    lastReviewedAt: {},
    brief: []
  });
  const invalidTitle = makeNote('bad-title', { nested: 'title' });
  const env = mount([null, invalidTitle, weird], '2026-05-05', {
    extraData: {
      records: [{ id: 'rec1', noteId: 'weird' }],
      briefRecords: [{ id: 'brief1', noteId: 'weird' }],
      qaRecords: [{ id: 'qa1', noteId: 'weird' }],
      relations: [{ id: 'rel1', fromId: 'weird', toId: 'bad-title', status: 'confirmed' }]
    }
  });
  assert.ok(env.appEl.innerHTML.indexOf('id="view-home"') >= 0);
  assert.ok(cardId(env) === 'weird' || cardId(env) === 'bad-title');
});

test('brief 的有效内容可以作为候选依据', function () {
  const note = makeNote('brief-only', '精简知识', {
    sourceText: '',
    what: '',
    brief: { summary: '精简摘要' }
  });
  const env = mount([note], '2026-05-06');
  assert.strictEqual(cardId(env), 'brief-only');
  const section = dailySection(env.appEl.innerHTML);
  assert.ok(section.indexOf('精简摘要') >= 0);
});

test('七维任一内容可以作为候选依据', function () {
  const note = makeNote('dimension-only', '七维知识', {
    sourceText: '',
    thought: '只有思维度'
  });
  const env = mount([note], '2026-05-07');
  assert.strictEqual(cardId(env), 'dimension-only');
});

test('无候选时显示指定空状态并可从知识库入口返回', function () {
  const env = mount([], '2026-05-08');
  const html = env.appEl.innerHTML;
  assert.ok(html.indexOf('暂无可探索的知识') >= 0);
  assert.ok(html.indexOf('添加或完善知识后，每日探索将在这里为你推荐内容。') >= 0);
  assert.ok(html.indexOf('data-action="go-library-tab"') >= 0);
  click(env, 'go-library-tab');
  assert.ok(env.appEl.innerHTML.indexOf('id="view-library"') >= 0);
});

test('首页卡片显示标题、领域、摘要和查看知识入口，且不显示复习信息', function () {
  const note = makeNote('show', '可探索知识', {
    categoryId: 'economy',
    sourceText: '这是一段用于展示的知识摘要。'
  });
  const env = mount([note], '2026-05-09');
  const html = env.appEl.innerHTML;
  const section = dailySection(html);
  assert.ok(section.indexOf('今日知识探索') >= 0);
  assert.ok(section.indexOf('经济与资源') >= 0);
  assert.ok(section.indexOf('可探索知识') >= 0);
  assert.ok(section.indexOf('这是一段用于展示的知识摘要。') >= 0);
  assert.ok(section.indexOf('查看知识') >= 0);
  assert.strictEqual(section.indexOf('note-card__review'), -1);
  assert.strictEqual(/复习|已掌握|待复习|完成/.test(section), false);
  const stats = html.indexOf('class="stat-grid"');
  const explore = html.indexOf('daily-exploration-section');
  const domains = html.indexOf('八大知识领域');
  assert.ok(stats >= 0 && stats < explore && explore < domains);
});

test('点击推荐卡进入正确知识详情', function () {
  const first = makeNote('detail-target', '目标知识', { sourceText: '详情内容' });
  const second = makeNote('other', '其他知识');
  const env = mount([first, second], '2026-05-10');
  const id = cardId(env);
  assert.strictEqual(id, 'detail-target');
  click(env, 'open-note', { id: id });
  assert.ok(env.appEl.innerHTML.indexOf('id="view-note-detail"') >= 0);
  assert.ok(env.appEl.innerHTML.indexOf('目标知识') >= 0);
});

test('异常 tags 不阻断首页，正常标签展示保持不变', function () {
  const cases = [
    { bad: true },
    'invalid',
    null,
    []
  ];
  cases.forEach(function (tags, index) {
    const note = makeNote('tag-case-' + index, '标签测试 ' + index, { tags: tags });
    const env = mount([note], '2026-05-14');
    assert.ok(env.appEl.innerHTML.indexOf('id="view-home"') >= 0);
    assert.strictEqual(cardId(env), 'tag-case-' + index);
    assert.ok(env.appEl.innerHTML.indexOf('标签测试 ' + index) >= 0);
    assert.strictEqual(env.store.pkm_web_v1, env.seed);
    assert.deepStrictEqual(JSON.parse(env.store.pkm_web_v1).notes[0].tags, tags);
    click(env, 'open-note', { id: 'tag-case-' + index });
    assert.ok(env.appEl.innerHTML.indexOf('id="view-note-detail"') >= 0);
    assert.strictEqual(env.consoleErrors.length, 0);
  });

  const tags = ['alpha', 'beta', 'gamma', 'delta'];
  const normal = makeNote('tag-array', '正常标签', { tags: tags });
  const env = mount([normal], '2026-05-14');
  const html = env.appEl.innerHTML;
  assert.ok(html.indexOf('# alpha') >= 0);
  assert.ok(html.indexOf('# beta') >= 0);
  assert.ok(html.indexOf('# gamma') >= 0);
  assert.ok(html.indexOf('note-card__tag-more') >= 0);
  assert.ok(html.indexOf('+1') >= 0);
  assert.strictEqual(html.indexOf('# delta'), -1);
  assert.strictEqual(env.store.pkm_web_v1, env.seed);
  assert.deepStrictEqual(JSON.parse(env.store.pkm_web_v1).notes[0].tags, tags);
});

test('non-object records coexist with recommendation and getNote skips them safely', function () {
  const valid = makeNote('valid-after-invalid', '有效知识');
  const env = mount([null, '字符串记录', 42, [], valid], '2026-05-15');
  const before = env.store.pkm_web_v1;
  assert.strictEqual(cardId(env), 'valid-after-invalid');
  assert.strictEqual(JSON.parse(before).notes.length, 5);
  assert.strictEqual(typeof env.ctx.getNote, 'function');
  assert.strictEqual(env.ctx.getNote('valid-after-invalid').id, 'valid-after-invalid');
  assert.strictEqual(env.ctx.getNote('missing-id'), null);
  assert.strictEqual(env.store.pkm_web_v1, before);
  click(env, 'open-note', { id: 'valid-after-invalid' });
  assert.ok(env.appEl.innerHTML.indexOf('id="view-note-detail"') >= 0);
  assert.ok(env.appEl.innerHTML.indexOf('有效知识') >= 0);
  assert.strictEqual(env.store.pkm_web_v1, before);
  assert.strictEqual(env.consoleErrors.length, 0);
});

test('异常维度字段进入详情页不崩溃，正常字符串内容保持不变', function () {
  const note = makeNote('abnormal-dimensions', '异常维度详情', {
    sourceText: '原文内容',
    what: {},
    why: [],
    principle: 123,
    reflection: null,
    application: { bad: true },
    thought: '正常的思考内容',
    brief: {
      what: { bad: true },
      summary: '精简摘要'
    }
  });
  const env = mount([note], '2026-05-16');
  const before = env.store.pkm_web_v1;
  assert.strictEqual(cardId(env), 'abnormal-dimensions');
  click(env, 'open-note', { id: 'abnormal-dimensions' });
  const html = env.appEl.innerHTML;
  assert.ok(html.indexOf('id="view-note-detail"') >= 0);
  assert.ok(html.indexOf('正常的思考内容') >= 0);
  assert.strictEqual(html.indexOf('[object Object]'), -1);
  assert.strictEqual(env.store.pkm_web_v1, before);
  assert.strictEqual(env.consoleErrors.length, 0);
});

test('首页渲染和点击推荐不调用任何数据写入接口', function () {
  const notes = [
    makeNote('safe', '只读知识', {
      relatedIds: ['other'],
      reviewCount: 2,
      lastReviewedAt: '2025-11-01T00:00:00.000Z'
    }),
    makeNote('other', '关联知识')
  ];
  const extraData = {
    records: [{ id: 'rec', noteId: 'safe' }],
    briefRecords: [{ id: 'brief', noteId: 'safe' }],
    qaRecords: [{ id: 'qa', noteId: 'safe' }],
    relations: [{
      id: 'rel',
      fromId: 'safe',
      toId: 'other',
      relationType: 'other',
      description: '',
      source: 'manual',
      status: 'confirmed',
      legacy: false
    }],
    dailyTask: {
      date: '2026-05-11',
      noteIds: ['safe'],
      completedIds: [],
      createdAt: '2026-05-11T00:00:00.000Z',
      updatedAt: '2026-05-11T00:00:00.000Z'
    }
  };
  const env = mount(notes, '2026-05-11', {
    extraData: extraData,
    dailyQuizRecords: '{}'
  });
  const beforeStore = JSON.stringify(env.store);
  const beforeKeys = Object.keys(env.store).sort();
  const id = cardId(env);
  click(env, 'open-note', { id: id });
  assert.ok(env.appEl.innerHTML.indexOf('id="view-note-detail"') >= 0);
  click(env, 'back');
  assert.ok(env.appEl.innerHTML.indexOf('id="view-home"') >= 0);
  assert.strictEqual(cardId(env), id);
  assert.strictEqual(env.writeCounts.dbSave, 0);
  assert.strictEqual(env.writeCounts.setItem, 0);
  assert.strictEqual(env.writeCounts.random, 0);
  REQUIRED_WRITE_FUNCTIONS.forEach(function (name) {
    assert.strictEqual(env.functionCounts[name] || 0, 0, name + ' 不应被调用');
  });
  assert.strictEqual(env.store.pkm_web_v1, env.seed);
  assert.strictEqual(JSON.stringify(env.store), beforeStore);
  assert.deepStrictEqual(Object.keys(env.store).sort(), beforeKeys);
  assert.strictEqual(env.consoleErrors.length, 0);
});

test('首页统计、知识库和复习中心既有入口保持存在', function () {
  const env = mount([makeNote('entry', '入口知识')], '2026-05-12');
  const html = env.appEl.innerHTML;
  assert.ok(html.indexOf('class="stat-grid"') >= 0);
  assert.ok(html.indexOf('知识总量') >= 0);
  assert.ok(html.indexOf('八大知识领域') >= 0);
  assert.ok(html.indexOf('data-action="open-review"') >= 0);
  assert.ok(html.indexOf('data-tab="library"') >= 0);
  assert.ok(html.indexOf('data-tab="review"') >= 0);
  click(env, 'go-tab', { tab: 'library' });
  assert.ok(env.appEl.innerHTML.indexOf('id="view-library"') >= 0);
  click(env, 'go-tab', { tab: 'home' });
  assert.ok(cardId(env));
});

test('390px 与 480px 首页每日探索保留流式宽度契约', function () {
  const cardRule = /#view-home \.daily-exploration-card \{([\s\S]*?)\}/.exec(styleSource);
  const emptyRule = /#view-home \.daily-exploration-empty \{([\s\S]*?)\}/.exec(styleSource);
  assert.ok(cardRule);
  assert.ok(emptyRule);
  [cardRule[1], emptyRule[1]].forEach(function (rule) {
    assert.ok(/width:\s*100%/.test(rule));
    assert.ok(/max-width:\s*100%/.test(rule));
    assert.ok(/min-width:\s*0/.test(rule));
  });
  [390, 480].forEach(function (width) {
    const env = mount([makeNote('responsive', '响应式知识')], '2026-05-13', { clientWidth: width });
    assert.strictEqual(cardId(env), 'responsive');
  });
});

let passed = 0;
let failed = 0;
tests.forEach(function (item) {
  try {
    item.fn();
    passed += 1;
    console.log('PASS ' + item.name);
  } catch (error) {
    failed += 1;
    console.log('FAIL ' + item.name);
    console.log(error && error.stack ? error.stack : error);
  }
});

console.log('\ndaily-exploration-test: ' + passed + ' passed, ' + failed + ' failed');
process.exit(failed ? 1 : 0);
