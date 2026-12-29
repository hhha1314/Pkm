// pkm-web/p5-4-test.js —— 知识关联展示/编辑/确认/拒绝/删除（Node 假 DOM）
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
function inputEl(id, value) {
  if (!elements[id]) elements[id] = { value: value || '', checked: false, dataset: {}, style: {}, setAttribute: function () {}, select: function () {} };
  return elements[id];
}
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

function baseNote(id, title, extra) {
  return Object.assign({
    id: id, title: title, categoryId: 'cognition', status: 'published',
    reviewStatus: 'needs_review', reviewDate: '2026-12-30', reviewCount: 4,
    createdAt: '2026-12-01T00:00:00.000Z', updatedAt: '2026-12-02T00:00:00.000Z',
    tags: [], sourceText: '',
    relatedIds: [],
    what: '完整知', why: '完整因', principle: '完整理', relation: '完整联',
    reflection: '完整证', application: '完整用', thought: '完整思'
  }, extra || {});
}
function seed(relations) {
  store['pkm_web_v1'] = JSON.stringify({
    version: 1,
    notes: [baseNote('n1', '知识 A'), baseNote('n2', '知识 B'), baseNote('n3', '知识 C')],
    records: [{ id: 'formal_keep', type: 'quiz_answer', noteId: 'n1', correct: true }],
    briefRecords: [{ id: 'brief_keep', type: 'brief_review', noteId: 'n1', rating: 'understood' }],
    qaRecords: [{ id: 'qa_keep', type: 'qa_training', noteId: 'n1', summary: '训练记录' }],
    relations: relations || [],
    learning: [], settings: { dailyCount: 20 }, dailyTask: null, seeded: false
  });
}
seed([]);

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
vm.runInNewContext(bundle, ctx, { filename: 'pkm-web-p5-4-bundle.js' });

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
function storedNote(id) { return db().notes.find(function (n) { return n.id === id; }); }
function fillForm(values) {
  Object.keys(values).forEach(function (id) { inputEl(id).value = values[id]; });
}

let passed = 0;
let failed = 0;
function test(name, fn) {
  try { fn(); passed += 1; console.log('PASS ' + name); }
  catch (e) { failed += 1; console.log('FAIL ' + name + ': ' + (e && e.message)); }
}

test('详情页显示关联知识区域和“新增关联”入口', function () {
  seed([]);
  click('open-note', { id: 'n1' });
  assert.ok(html().indexOf('关联知识') >= 0);
  assert.ok(html().indexOf('新增关联') >= 0);
  assert.ok(html().indexOf('还没有正式关联知识') >= 0);
});

test('手动新增关系：选择类型和说明后保存为 manual+confirmed，双向 relatedIds 同步', function () {
  seed([]);
  const before = JSON.stringify(storedNote('n1'));
  click('open-note', { id: 'n1' });
  click('open-relation-editor');
  assert.ok(html().indexOf('新增关联') >= 0);
  fillForm({ 'relation-other-select': 'n2', 'relation-type-select': 'causal', 'relation-description': '因为 A 所以 B' });
  click('relation-save');
  const rel = db().relations[0];
  assert.ok(rel);
  assert.strictEqual(rel.relationType, 'causal');
  assert.strictEqual(rel.description, '因为 A 所以 B');
  assert.strictEqual(rel.source, 'manual');
  assert.strictEqual(rel.status, 'confirmed');
  assert.strictEqual(typeof rel.confirmedAt, 'number');
  assert.strictEqual(typeof rel.createdAt, 'string');
  assert.ok(storedNote('n1').relatedIds.indexOf('n2') > -1);
  assert.ok(storedNote('n2').relatedIds.indexOf('n1') > -1);
  assert.ok(html().indexOf('因果关系') >= 0);
  assert.ok(html().indexOf('因为 A 所以 B') >= 0);
  assert.strictEqual(storedNote('n1').what, '完整知', '七维字段不得被关系操作改动');
  assert.strictEqual(storedNote('n1').reviewCount, 4, '正式复习字段不得被关系操作改动');
  assert.strictEqual(db().records.length, 1);
  assert.strictEqual(db().briefRecords.length, 1);
  assert.strictEqual(db().qaRecords.length, 1);
  assert.ok(before);
});

test('修改已有关系类型/说明：保留 createdAt，不重复创建关系', function () {
  const beforeRel = db().relations[0];
  click('open-relation-editor', { otherId: 'n2' });
  fillForm({ 'relation-type-select': 'contrast', 'relation-description': '修改后的说明' });
  click('relation-save');
  const rel = db().relations[0];
  assert.strictEqual(db().relations.length, 1);
  assert.strictEqual(rel.relationType, 'contrast');
  assert.strictEqual(rel.description, '修改后的说明');
  assert.strictEqual(rel.createdAt, beforeRel.createdAt);
  assert.strictEqual(rel.source, 'manual');
  assert.strictEqual(rel.status, 'confirmed');
  assert.ok(html().indexOf('对比关系') >= 0);
  assert.ok(html().indexOf('修改后的说明') >= 0);
});

test('删除已有有效关联：移除关系文档和双向 relatedIds', function () {
  click('open-relation-editor', { otherId: 'n2' });
  click('relation-delete');
  assert.strictEqual(db().relations.length, 0);
  assert.strictEqual(storedNote('n1').relatedIds.indexOf('n2'), -1);
  assert.strictEqual(storedNote('n2').relatedIds.indexOf('n1'), -1);
  assert.strictEqual(storedNote('n1').what, '完整知');
});

test('待确认建议单独显示，确认后才进入正式关联和 relatedIds', function () {
  seed([{
    id: 'rel_pending', fromId: 'n1', toId: 'n2', pairKey: 'n1__n2',
    relationType: 'similarity', description: 'AI 建议相似', source: 'ai', status: 'pending',
    createdAt: '2026-12-03T00:00:00.000Z', confirmedAt: null
  }]);
  click('open-note', { id: 'n1' });
  assert.ok(html().indexOf('待确认建议') >= 0);
  assert.ok(html().indexOf('AI 建议') >= 0);
  assert.ok(html().indexOf('相似关系') >= 0);
  assert.ok(html().indexOf('AI 建议相似') >= 0);
  assert.strictEqual(storedNote('n1').relatedIds.length, 0, 'pending 不得进入 relatedIds');
  click('relation-confirm', { fromId: 'n1', toId: 'n2' });
  const rel = db().relations[0];
  assert.strictEqual(rel.status, 'confirmed');
  assert.strictEqual(typeof rel.confirmedAt, 'number');
  assert.ok(storedNote('n1').relatedIds.indexOf('n2') > -1);
  assert.ok(storedNote('n2').relatedIds.indexOf('n1') > -1);
  assert.ok(html().indexOf('待确认建议') === -1);
});

test('拒绝建议保留 rejected 记录，不进入 relatedIds', function () {
  seed([{
    id: 'rel_pending', fromId: 'n1', toId: 'n2', pairKey: 'n1__n2',
    relationType: 'similarity', description: 'AI 建议相似', source: 'ai', status: 'pending',
    createdAt: '2026-12-03T00:00:00.000Z', confirmedAt: null
  }]);
  click('open-note', { id: 'n1' });
  click('relation-reject', { fromId: 'n1', toId: 'n2' });
  assert.strictEqual(db().relations.length, 1);
  assert.strictEqual(db().relations[0].status, 'rejected');
  assert.strictEqual(storedNote('n1').relatedIds.indexOf('n2'), -1);
  assert.strictEqual(storedNote('n2').relatedIds.indexOf('n1'), -1);
});

test('复习中心有“待确认知识关联”入口，待确认页显示两条知识/类型/说明并可确认', function () {
  seed([{
    id: 'rel_pending', fromId: 'n1', toId: 'n2', pairKey: 'n1__n2',
    relationType: 'application', description: '应用到另一个场景', source: 'ai', status: 'pending',
    createdAt: '2026-12-03T00:00:00.000Z', confirmedAt: null
  }]);
  click('open-review');
  assert.ok(html().indexOf('待确认知识关联') >= 0);
  click('open-pending-relations');
  assert.ok(html().indexOf('知识 A') >= 0);
  assert.ok(html().indexOf('知识 B') >= 0);
  assert.ok(html().indexOf('应用关系') >= 0);
  assert.ok(html().indexOf('应用到另一个场景') >= 0);
  click('relation-confirm', { fromId: 'n1', toId: 'n2' });
  assert.strictEqual(db().relations[0].status, 'confirmed');
  assert.ok(storedNote('n1').relatedIds.indexOf('n2') > -1);
});

test('旧关系无新字段时正常展示为历史关联', function () {
  seed([{
    id: 'rel_old', fromId: 'n1', toId: 'n2', pairKey: 'n1__n2',
    createdAt: '2026-12-03T00:00:00.000Z'
  }]);
  // 模拟旧数据只有 notes.relatedIds 的情况也要能显示。
  store['pkm_web_v1'] = JSON.stringify({
    version: 1,
    notes: [
      baseNote('n1', '知识 A', { relatedIds: ['n2'] }),
      baseNote('n2', '知识 B', { relatedIds: ['n1'] }),
      baseNote('n3', '知识 C')
    ],
    records: [], briefRecords: [], qaRecords: [], relations: [],
    learning: [], settings: { dailyCount: 20 }, dailyTask: null, seeded: false
  });
  click('open-note', { id: 'n1' });
  assert.ok(html().indexOf('历史关联') >= 0);
  assert.ok(html().indexOf('其他关系') >= 0);
});

test('知识详情移除精简切换、快速训练、训练记录操作区和底部复习快捷入口', function () {
  seed([]);
  click('open-note', { id: 'n1' });
  const text = html();
  assert.ok(text.indexOf('完整知识') >= 0);
  assert.ok(text.indexOf('豆包主观问答训练') >= 0);
  assert.ok(text.indexOf('复制深度训练') >= 0);
  assert.ok(text.indexOf('关联知识') >= 0);
  assert.strictEqual(text.indexOf('精简知识') === -1, true);
  assert.strictEqual(text.indexOf('复制快速训练') === -1, true);
  assert.strictEqual(text.indexOf('记录本次训练') === -1, true);
  assert.strictEqual(text.indexOf('查看训练记录') === -1, true);
  assert.strictEqual(text.indexOf('复习这条知识') === -1, true);
  assert.strictEqual(text.indexOf('qa-links') === -1, true);
  assert.strictEqual(text.indexOf('detail-quick') === -1, true);
});

console.log('\np5-4-test.js 结果: ' + passed + ' passed, ' + failed + ' failed');
process.exit(failed ? 1 : 0);
