// nav-test.js —— 第二期底部导航与复习中心导航回归测试（Node 纯 DOM）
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
  createElement: function () {
    return { className: '', textContent: '', style: {}, setAttribute: function () {}, select: function () {} };
  },
  body: { appendChild: function () {}, removeChild: function () {} }
};
const window = { scrollTo: function () {}, scrollY: 0, confirm: function () { return true; } };
const localStorage = {
  getItem: function (k) { return Object.prototype.hasOwnProperty.call(store, k) ? store[k] : null; },
  setItem: function (k, v) { store[k] = String(v); },
  removeItem: function (k) { delete store[k]; }
};
const navigator = { clipboard: { writeText: function () { return Promise.resolve(); } } };

function pad2(n) { return n < 10 ? '0' + n : String(n); }
function dateKey(d) {
  return d.getFullYear() + '-' + pad2(d.getMonth() + 1) + '-' + pad2(d.getDate());
}
function todayKey() { return dateKey(new Date()); }
function baseNote(id, title, extra) {
  return Object.assign({
    id: id, title: title, categoryId: 'cognition', status: 'published',
    reviewStatus: 'needs_review', reviewDate: todayKey(), reviewCount: 4,
    createdAt: '2026-12-01T00:00:00.000Z', updatedAt: '2026-12-02T00:00:00.000Z',
    tags: [], sourceText: '', relatedIds: [],
    what: '完整知识', why: '完整原因', principle: '完整原理', relation: '完整关联',
    reflection: '完整反思', application: '完整应用', thought: '完整思想'
  }, extra || {});
}
function seed() {
  store['pkm_web_v1'] = JSON.stringify({
    version: 1,
    notes: [baseNote('n1', '知识 A'), baseNote('n2', '知识 B'), baseNote('n3', '知识 C')],
    records: [],
    briefRecords: [{ id: 'brief_keep', type: 'brief_review', noteId: 'n1', rating: 'understood' }],
    qaRecords: [{ id: 'qa_keep', type: 'qa_training', noteId: 'n1', summary: '训练记录' }],
    relations: [],
    learning: [{ id: 'lr_keep', type: 'learning', date: todayKey(), minutes: 42, createdAt: '2026-12-01T01:00:00.000Z' }],
    settings: { dailyCount: 20 },
    dailyTask: null,
    seeded: false
  });
  delete store.dailyQuizRecords;
}
seed();

const ctx = {
  document, window, localStorage, navigator, console,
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
  fs.readFileSync(path.join(__dirname, 'questions.js'), 'utf8'),
  fs.readFileSync(path.join(__dirname, 'doubao.js'), 'utf8'),
  fs.readFileSync(path.join(__dirname, 'app.js'), 'utf8')
].join('\n;\n');
vm.runInNewContext(bundle, ctx, { filename: 'pkm-web-phase2-nav-bundle.js' });

function html() { return appEl.innerHTML; }
function click(action, dataset) {
  const el = { dataset: Object.assign({ action: action }, dataset || {}) };
  const target = {
    closest: function (sel) { return sel === '[data-action]' ? el : null; },
    classList: { contains: function () { return false; } }
  };
  (listeners.click || []).forEach(function (fn) { fn({ target: target }); });
}
function db() { return JSON.parse(store['pkm_web_v1']); }
function resetHome() {
  seed();
  click('go-tab', { tab: 'home' });
}
function activeReviewTab() {
  const m = html().match(/<div class="tab-item is-active" data-action="review-tab" data-tab="([^"]+)"/);
  return m ? m[1] : '';
}

let passed = 0;
let failed = 0;
function test(name, fn) {
  try {
    fn();
    passed += 1;
    console.log('PASS ' + name);
  } catch (e) {
    failed += 1;
    console.log('FAIL ' + name + ': ' + (e && e.message));
  }
}

test('底部主导航固定为 首页 / 知识库 / 复习中心 / 我的，不再包含学习', function () {
  resetHome();
  assert.ok(html().indexOf('<button class="tabbar__item is-active" data-action="go-tab" data-tab="home">') >= 0);
  assert.ok(html().indexOf('data-action="go-tab" data-tab="review">') >= 0);
  assert.ok(html().indexOf('>复习中心</span>') >= 0);
  assert.ok(html().indexOf('data-action="go-tab" data-tab="learning">') === -1);
  assert.ok(html().indexOf('>学习</span>') === -1);
});

test('复习中心图标资源存在', function () {
  assert.ok(fs.existsSync(path.join(__dirname, 'assets', 'tabbar', 'review.png')));
  assert.ok(fs.existsSync(path.join(__dirname, 'assets', 'tabbar', 'review-active.png')));
});

test('学习标签页路由不可达，学习历史数据仍保留且可导出', function () {
  resetHome();
  const before = JSON.stringify(db().learning);
  const home = html();
  click('go-tab', { tab: 'learning' });
  assert.strictEqual(html(), home, '学习路由不应再被 goTab 接受');
  assert.ok(html().indexOf('id="view-learning"') === -1);
  assert.strictEqual(JSON.stringify(db().learning), before);
  const backup = JSON.parse(ctx.exportJSON());
  assert.strictEqual(backup.data.learning_records.length, 1);
  assert.strictEqual(backup.data.learning_records[0].minutes, 42);
});

test('底部进入复习中心默认显示今日待复习，并清空领域筛选', function () {
  resetHome();
  click('go-tab', { tab: 'review' });
  assert.ok(html().indexOf('id="view-review"') >= 0);
  assert.strictEqual(activeReviewTab(), 'today');
  assert.ok(html().indexOf('<button class="tabbar__item is-active" data-action="go-tab" data-tab="review">') >= 0);
  click('review-domain', { id: 'cognition' });
  assert.ok(html().indexOf('<div class="domain-chip is-active" data-action="review-domain" data-id="cognition">') >= 0);
  click('review-tab', { tab: 'wrong' });
  assert.strictEqual(activeReviewTab(), 'wrong');
  click('go-tab', { tab: 'home' });
  click('go-tab', { tab: 'review' });
  assert.strictEqual(activeReviewTab(), 'today');
  assert.ok(html().indexOf('<div class="domain-chip is-active" data-action="review-domain" data-id="">') >= 0);
});

test('从复习中心二级页面返回时恢复原来的复习 tab', function () {
  resetHome();
  click('go-tab', { tab: 'review' });
  click('review-tab', { tab: 'wrong' });
  assert.strictEqual(activeReviewTab(), 'wrong');
  click('open-pending-relations');
  assert.ok(html().indexOf('id="view-relations"') >= 0 || html().indexOf('待确认知识关联') >= 0);
  click('back');
  assert.ok(html().indexOf('id="view-review"') >= 0);
  assert.strictEqual(activeReviewTab(), 'wrong');
});

test('我的菜单复习快捷入口与底部导航使用同一默认状态', function () {
  resetHome();
  click('go-tab', { tab: 'review' });
  click('review-tab', { tab: 'practice' });
  assert.strictEqual(activeReviewTab(), 'practice');
  click('go-tab', { tab: 'profile' });
  assert.ok(html().indexOf('id="view-profile"') >= 0);
  click('profile-menu', { key: 'review' });
  assert.ok(html().indexOf('id="view-review"') >= 0);
  assert.strictEqual(activeReviewTab(), 'today');
  assert.ok(html().indexOf('<button class="tabbar__item is-active" data-action="go-tab" data-tab="review">') >= 0);
});

test('首页待复习入口进入复习中心并落在今日待复习', function () {
  resetHome();
  click('open-review');
  assert.ok(html().indexOf('id="view-review"') >= 0);
  assert.strictEqual(activeReviewTab(), 'today');
});

test('复习中心五个模块按确认顺序展示', function () {
  resetHome();
  click('go-tab', { tab: 'review' });
  const text = html();
  const labels = ['知识复习', '每日选择题', '豆包主观问答', '错题重练', '随时练'];
  let last = -1;
  labels.forEach(function (label) {
    const index = text.indexOf('>' + label + '</button>');
    assert.ok(index > last, '模块顺序或缺失: ' + label);
    last = index;
  });
  assert.ok(text.indexOf('data-action="review-tab" data-tab="today">知识复习') >= 0);
  assert.ok(text.indexOf('data-action="start-daily-quiz">每日选择题') >= 0);
  assert.ok(text.indexOf('data-action="open-qa-records">豆包主观问答') >= 0);
  assert.ok(text.indexOf('data-action="review-tab" data-tab="wrong">错题重练') >= 0);
  assert.ok(text.indexOf('data-action="review-tab" data-tab="practice">随时练') >= 0);
});

test('复习中心保留五个内部 tab、移除精简知识复习并展示豆包训练卡', function () {
  resetHome();
  click('go-tab', { tab: 'review' });
  const text = html();
  ['随时练', '今日待复习', '错题本', '逾期', '已掌握'].forEach(function (label) {
    assert.ok(text.indexOf('>' + label) >= 0 || text.indexOf(label) >= 0, '内部 tab 缺失: ' + label);
  });
  assert.ok(text.indexOf('data-action="start-daily-quiz"') >= 0);
  assert.ok(text.indexOf('data-action="open-brief-review"') === -1);
  assert.ok(text.indexOf('精简知识复习') === -1);
  assert.ok(text.indexOf('主观问答训练记录') === -1);
  assert.ok(text.indexOf('data-action="open-qa-records"') >= 0);
  assert.ok(text.indexOf('data-action="open-pending-relations"') >= 0);
  assert.ok(text.indexOf('data-action="start-practice"') >= 0 || text.indexOf('data-tab="practice"') >= 0);
  assert.ok(text.indexOf('豆包主观问答训练') >= 0);
  assert.ok(text.indexOf('data-action="copy-doubao-deep"') >= 0);
  assert.ok(text.indexOf('手动复制') >= 0);
  assert.ok(text.indexOf('复制训练内容 → 打开手机豆包 App → 粘贴发送 → 开始训练') >= 0);
});

test('每日选择题模块可进入并返回原复习 tab', function () {
  resetHome();
  click('go-tab', { tab: 'review' });
  click('review-tab', { tab: 'overdue' });
  assert.strictEqual(activeReviewTab(), 'overdue');
  click('start-daily-quiz');
  assert.ok(html().indexOf('今日选择题练习') >= 0);
  click('back');
  assert.ok(html().indexOf('id="view-review"') >= 0);
  assert.strictEqual(activeReviewTab(), 'overdue');
});

test('豆包主观问答模块可进入并返回原复习 tab，学习数据不变', function () {
  resetHome();
  const before = JSON.stringify(db().learning);
  click('go-tab', { tab: 'review' });
  click('review-tab', { tab: 'wrong' });
  click('open-qa-records');
  assert.ok(html().indexOf('主观问答训练记录') >= 0);
  click('back');
  assert.ok(html().indexOf('id="view-review"') >= 0);
  assert.strictEqual(activeReviewTab(), 'wrong');
  assert.strictEqual(JSON.stringify(db().learning), before);
});

test('我的页面不再显示累计学习时长，且不出现学习中心入口', function () {
  resetHome();
  click('go-tab', { tab: 'profile' });
  assert.ok(html().indexOf('id="view-profile"') >= 0);
  assert.ok(html().indexOf('累计学习') === -1);
  assert.ok(html().indexOf('学习中心') === -1);
});

test('四个一级导航均可切换并显示正确激活态', function () {
  resetHome();
  [
    ['home', 'view-home', '首页'],
    ['library', 'view-library', '知识库'],
    ['review', 'view-review', '复习中心'],
    ['profile', 'view-profile', '我的']
  ].forEach(function (item) {
    click('go-tab', { tab: item[0] });
    assert.ok(html().indexOf('id="' + item[1] + '"') >= 0, '页面未渲染: ' + item[0]);
    assert.ok(html().indexOf('<button class="tabbar__item is-active" data-action="go-tab" data-tab="' + item[0] + '">') >= 0);
    assert.ok(html().indexOf('>' + item[2] + '</span>') >= 0);
  });
});

test('复习中心五个内部 tab 与核心入口可达，二级返回保持当前 tab', function () {
  resetHome();
  click('go-tab', { tab: 'review' });
  ['practice', 'today', 'wrong', 'overdue', 'mastered'].forEach(function (tab) {
    click('review-tab', { tab: tab });
    assert.strictEqual(activeReviewTab(), tab, '复习 tab 未切换: ' + tab);
  });

  click('review-tab', { tab: 'practice' });
  click('start-practice');
  assert.ok(html().indexOf('id="view-answer"') >= 0);
  click('back');
  assert.ok(html().indexOf('id="view-review"') >= 0);
  assert.strictEqual(activeReviewTab(), 'practice');

  click('copy-doubao-deep');
  assert.ok(html().indexOf('选择知识') >= 0);
  assert.ok(html().indexOf('review-doubao-sheet') >= 0);
  click('close-review-doubao-picker');
  assert.ok(html().indexOf('review-doubao-sheet') === -1);
  assert.strictEqual(activeReviewTab(), 'practice');
  click('copy-doubao-deep');
  click('copy-review-doubao-deep', { id: 'n1' });
  assert.ok(html().indexOf('review-doubao-sheet') === -1);
  assert.strictEqual(activeReviewTab(), 'practice');

  click('open-pending-relations');
  assert.ok(html().indexOf('待确认知识关联') >= 0);
  click('back');
  assert.strictEqual(activeReviewTab(), 'practice');

  click('open-settings');
  assert.ok(html().indexOf('每日复习题量') >= 0);
  click('close-settings');
  assert.ok(html().indexOf('id="view-review"') >= 0);
  assert.strictEqual(activeReviewTab(), 'practice');
});

test('豆包深度提示词包含标题、领域、七维、原文和分类名称', function () {
  const note = baseNote('prompt-note', '提示词样本', {
    sourceText: '完整原文内容',
    subCategoryName: '子分类甲',
    thirdCategoryName: '三级分类乙',
    tags: ['标签甲']
  });
  const prompt = ctx.PKMDoubao.buildDoubaoPrompt('deep', note);
  assert.ok(prompt.indexOf('你是一位私人知识教练。') >= 0);
  assert.ok(prompt.indexOf('【知识】提示词样本') >= 0);
  assert.ok(prompt.indexOf('领域：认知与思维') >= 0);
  assert.ok(prompt.indexOf('知 · 是什么：完整知识') >= 0);
  assert.ok(prompt.indexOf('因 · 为什么：完整原因') >= 0);
  assert.ok(prompt.indexOf('理 · 如何运行：完整原理') >= 0);
  assert.ok(prompt.indexOf('联 · 与哪些知识有关：完整关联') >= 0);
  assert.ok(prompt.indexOf('证 · 局限与反例：完整反思') >= 0);
  assert.ok(prompt.indexOf('用 · 如何应用：完整应用') >= 0);
  assert.ok(prompt.indexOf('思 · 我的总结：完整思想') >= 0);
  assert.ok(prompt.indexOf('分类：子分类甲 / 三级分类乙') >= 0);
  assert.ok(prompt.indexOf('【原文】\n完整原文内容') >= 0);
  assert.strictEqual(prompt.indexOf('标签甲'), -1);
  assert.strictEqual(prompt.indexOf('undefined'), -1);
});

test('豆包深度训练复制成功时传递完整提示词', function () {
  resetHome();
  const current = db();
  current.notes[0].sourceText = '复制原文内容';
  store['pkm_web_v1'] = JSON.stringify(current);
  click('open-note', { id: 'n1' });
  const original = navigator.clipboard.writeText;
  const copied = [];
  navigator.clipboard.writeText = function (text) {
    copied.push(text);
    return Promise.resolve();
  };
  try {
    click('copy-doubao-deep');
  } finally {
    navigator.clipboard.writeText = original;
  }
  assert.strictEqual(copied.length, 1);
  assert.ok(copied[0].indexOf('【知识】知识 A') >= 0);
  assert.ok(copied[0].indexOf('复制原文内容') >= 0);
});

test('豆包训练复制失败时展开完整可手动复制的提示词', function () {
  resetHome();
  const current = db();
  current.notes[0].sourceText = '失败场景原文';
  store['pkm_web_v1'] = JSON.stringify(current);
  click('open-note', { id: 'n1' });
  const beforeCopy = store['pkm_web_v1'];
  const originalClipboard = navigator.clipboard.writeText;
  const hadExec = Object.prototype.hasOwnProperty.call(document, 'execCommand');
  const originalExec = document.execCommand;
  navigator.clipboard.writeText = function () {
    return {
      then: function (resolve, reject) {
        reject(new Error('clipboard denied'));
      }
    };
  };
  document.execCommand = function () { return false; };
  try {
    click('copy-doubao-deep');
    assert.ok(html().indexOf('manual-copy-sheet') >= 0);
    assert.ok(html().indexOf('手动复制训练内容') >= 0);
    assert.ok(html().indexOf('id="manual-copy-text"') >= 0);
    assert.ok(html().indexOf('readonly') >= 0);
    assert.ok(html().indexOf('【知识】知识 A') >= 0);
    assert.ok(html().indexOf('失败场景原文') >= 0);
    assert.ok(html().indexOf('思 · 我的总结：完整思想') >= 0);
    assert.strictEqual(store['pkm_web_v1'], beforeCopy);

    const textarea = {
      value: 'placeholder',
      selected: false,
      focused: false,
      range: null,
      focus: function () { this.focused = true; },
      select: function () { this.selected = true; },
      setSelectionRange: function (start, end) { this.range = [start, end]; }
    };
    elements['manual-copy-text'] = textarea;
    click('select-manual-copy');
    assert.strictEqual(textarea.focused, true);
    assert.strictEqual(textarea.selected, true);
    assert.deepStrictEqual(textarea.range, [0, 'placeholder'.length]);

    click('close-manual-copy');
    assert.strictEqual(html().indexOf('manual-copy-sheet') === -1, true);
  } finally {
    delete elements['manual-copy-text'];
    navigator.clipboard.writeText = originalClipboard;
    if (hadExec) document.execCommand = originalExec;
    else delete document.execCommand;
    click('close-manual-copy');
  }
});

console.log('\nnav-test.js 结果: ' + passed + ' passed, ' + failed + ' failed');
process.exit(failed ? 1 : 0);
