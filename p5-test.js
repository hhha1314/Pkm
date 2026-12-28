// pkm-web/p5-test.js —— P5-2 网页版 relations 备份/恢复兼容性测试（Node，无网络）
const fs = require('fs');
const path = require('path');
const vm = require('vm');
const assert = require('assert');
const cloudRelationTypes = require('../cloudfunctions/pkm/lib/relationTypes');
const webRelationTypes = require('./relationTypes');

const store = {};
const localStorage = {
  getItem: function (k) { return Object.prototype.hasOwnProperty.call(store, k) ? store[k] : null; },
  setItem: function (k, v) { store[k] = String(v); }
};
const ctx = { localStorage, console };
ctx.globalThis = ctx;

const bundle = [
  fs.readFileSync(path.join(__dirname, 'taxonomy.js'), 'utf8'),
  fs.readFileSync(path.join(__dirname, 'relationTypes.js'), 'utf8'),
  fs.readFileSync(path.join(__dirname, 'storage.js'), 'utf8')
].join('\n;\n');
vm.runInNewContext(bundle, ctx, { filename: 'pkm-web-storage-bundle.js' });

let passed = 0;
let failed = 0;
function test(name, fn) {
  try { fn(); passed += 1; console.log('PASS ' + name); }
  catch (e) { failed += 1; console.log('FAIL ' + name + ': ' + (e && e.message)); }
}
function db() { return JSON.parse(store['pkm_web_v1']); }
function seed(value) { store['pkm_web_v1'] = JSON.stringify(value); }

const noteA = {
  id: 'n1', title: '知识 A', categoryId: 'cognition', status: 'published',
  reviewStatus: 'needs_review', reviewDate: '2026-12-30', reviewCount: 4,
  what: '完整知 A', brief: { what: '精简知 A', summary: '总结 A' },
  relatedIds: ['n2'], createdAt: '2026-12-01T00:00:00.000Z', updatedAt: '2026-12-02T00:00:00.000Z'
};
const noteB = {
  id: 'n2', title: '知识 B', categoryId: 'economy', status: 'published',
  reviewStatus: 'unmastered', reviewDate: '2026-12-31', reviewCount: 0,
  relatedIds: ['n1'], createdAt: '2026-12-01T00:00:00.000Z', updatedAt: '2026-12-02T00:00:00.000Z'
};

seed({
  version: 1,
  notes: [noteA, noteB],
  records: [{ id: 'r1', type: 'quiz_answer', noteId: 'n1', correct: true }],
  briefRecords: [{ id: 'br1', type: 'brief_review', noteId: 'n1', rating: 'understood' }],
  qaRecords: [{ id: 'qa1', type: 'qa_training', noteId: 'n1', title: '知识 A', mode: 'deep', trainedAt: '2026-12-28T10:00:00.000Z' }],
  relations: [{
    id: 'rel_original', fromId: 'n1', toId: 'n2', pairKey: 'n1__n2', createdAt: '2026-12-03T04:00:00.000Z',
    relationType: 'causal', description: '因果说明', source: 'manual', status: 'confirmed',
    updatedAt: 1760000000000, confirmedAt: 1750000000000, futureMeta: 'keep'
  }],
  learning: [],
  settings: { dailyCount: 20 },
  dailyTask: null,
  seeded: false
});

test('网页版导出包含完整 relations，保留 id/fromId/toId/pairKey/createdAt/扩展字段', function () {
  const exported = JSON.parse(ctx.exportJSON());
  assert.strictEqual(exported.summary.relations, 1);
  assert.strictEqual(exported.data.relations.length, 1);
  const rel = exported.data.relations[0];
  assert.strictEqual(rel.id, 'rel_original');
  assert.strictEqual(rel.fromId, 'n1');
  assert.strictEqual(rel.toId, 'n2');
  assert.strictEqual(rel.pairKey, 'n1__n2');
  assert.strictEqual(rel.createdAt, '2026-12-03T04:00:00.000Z');
  assert.strictEqual(rel.relationType, 'causal');
  assert.strictEqual(rel.description, '因果说明');
  assert.strictEqual(rel.source, 'manual');
  assert.strictEqual(rel.status, 'confirmed');
  assert.strictEqual(rel.updatedAt, 1760000000000);
  assert.strictEqual(rel.confirmedAt, 1750000000000);
  assert.strictEqual(rel.futureMeta, 'keep');
});

test('网页版导入导出后的备份，关系、relatedIds、brief/qa 记录及正式复习字段全部保留', function () {
  const exported = ctx.exportJSON();
  const res = ctx.importJSON(exported);
  assert.strictEqual(res.relations, 1);
  assert.strictEqual(res.briefRecords, 1);
  assert.strictEqual(res.qaRecords, 1);
  assert.strictEqual(res.records, 1);
  assert.strictEqual(db().relations.length, 1);
  assert.strictEqual(db().relations[0].id, 'rel_original');
  assert.deepStrictEqual(db().notes.find(function (n) { return n.id === 'n1'; }).relatedIds, ['n2']);
  assert.strictEqual(db().notes.find(function (n) { return n.id === 'n1'; }).reviewStatus, 'needs_review');
  assert.strictEqual(db().notes.find(function (n) { return n.id === 'n1'; }).reviewDate, '2026-12-30');
  assert.strictEqual(db().notes.find(function (n) { return n.id === 'n1'; }).reviewCount, 4);
  assert.strictEqual(db().relations[0].relationType, 'causal');
  assert.strictEqual(db().relations[0].futureMeta, 'keep');
});

test('旧版备份仅含 notes.relatedIds 时可以恢复并派生 relations', function () {
  const old = {
    format: 'pkm-backup', version: 1,
    data: {
      notes: [Object.assign({}, noteA, { id: undefined, _id: 'n1', relatedIds: ['n2'] }), Object.assign({}, noteB, { id: undefined, _id: 'n2', relatedIds: [] })],
      review_records: []
    }
  };
  const res = ctx.importJSON(JSON.stringify(old));
  assert.strictEqual(res.notes, 2);
  assert.strictEqual(res.relations, 1);
  assert.strictEqual(db().relations.length, 1);
  assert.strictEqual(db().relations[0].fromId, 'n1');
  assert.strictEqual(db().relations[0].toId, 'n2');
  assert.ok(db().notes.find(function (n) { return n.id === 'n2'; }).relatedIds.indexOf('n1') > -1);
});

test('导入云端备份的 relations._id/fromId/toId 能映射到网页版本地关系', function () {
  const cloudPayload = {
    format: 'pkm-backup', version: 1,
    data: {
      notes: [
        Object.assign({}, noteA, { id: undefined, _id: 'c1', relatedIds: ['c2'] }),
        Object.assign({}, noteB, { id: undefined, _id: 'c2', relatedIds: [] })
      ],
      relations: [{ _id: 'cloud_rel_1', fromId: 'c1', toId: 'c2', createdAt: '2026-12-03T04:00:00.000Z' }],
      review_records: []
    }
  };
  const res = ctx.importJSON(JSON.stringify(cloudPayload));
  assert.strictEqual(res.relations, 1);
  const rel = db().relations[0];
  assert.strictEqual(rel.id, 'cloud_rel_1');
  assert.strictEqual(rel.fromId, db().notes.find(function (n) { return n.title === '知识 A'; }).id);
  assert.strictEqual(rel.toId, db().notes.find(function (n) { return n.title === '知识 B'; }).id);
});

test('网页版导入 pending 关系时保留记录但不进入 relatedIds', function () {
  const payload = {
    format: 'pkm-backup', version: 1,
    data: {
      notes: [noteA, noteB],
      relations: [{
        _id: 'cloud_pending', fromId: 'n1', toId: 'n2', pairKey: 'n1__n2',
        source: 'ai', status: 'pending', relationType: 'similarity', createdAt: '2026-12-03T04:00:00.000Z'
      }],
      review_records: []
    }
  };
  const res = ctx.importJSON(JSON.stringify(payload));
  assert.strictEqual(res.relations, 1);
  assert.strictEqual(db().relations[0].status, 'pending');
  assert.strictEqual(db().notes.find(function (n) { return n.id === 'n1'; }).relatedIds.indexOf('n2'), -1);
  assert.strictEqual(db().notes.find(function (n) { return n.id === 'n2'; }).relatedIds.indexOf('n1'), -1);
});

test('本地旧数据只有 notes.relatedIds 时，新版导出也会派生 relations', function () {
  seed({
    version: 1,
    notes: [noteA, noteB],
    records: [], briefRecords: [], qaRecords: [], relations: [], learning: [],
    settings: { dailyCount: 20 }, dailyTask: null, seeded: false
  });
  const exported = JSON.parse(ctx.exportJSON());
  assert.strictEqual(exported.summary.relations, 1);
  assert.strictEqual(exported.data.relations.length, 1);
  assert.strictEqual(exported.data.relations[0].fromId, 'n1');
  assert.strictEqual(exported.data.relations[0].toId, 'n2');
});

test('新版备份 relations 与 relatedIds 同时存在时不产生重复关系', function () {
  const payload = {
    format: 'pkm-backup', version: 1,
    data: {
      notes: [noteA, noteB],
      relations: [
        { _id: 'rel_original', fromId: 'n1', toId: 'n2', pairKey: 'n1__n2', createdAt: '2026-12-03T04:00:00.000Z' },
        { _id: 'rel_duplicate', fromId: 'n2', toId: 'n1', pairKey: 'n1__n2', createdAt: '2026-12-04T04:00:00.000Z' }
      ]
    }
  };
  const res = ctx.importJSON(JSON.stringify(payload));
  assert.strictEqual(res.relations, 1);
  assert.strictEqual(db().relations.length, 1);
});

test('删除知识时同步清理其关系边与对方的 relatedIds', function () {
  ctx.importJSON(ctx.exportJSON());
  ctx.deleteNote('n1');
  assert.strictEqual(db().relations.length, 0);
  assert.strictEqual(db().notes.length, 1);
  assert.strictEqual(db().notes[0].relatedIds.indexOf('n1') >= 0, false);
});

test('网页版保存关系元数据：默认 manual+confirmed，非法类型被拒绝', function () {
  seed({
    version: 1, notes: [noteA, noteB], records: [], briefRecords: [], qaRecords: [],
    relations: [], learning: [], settings: { dailyCount: 20 }, dailyTask: null, seeded: false
  });
  const rel = ctx.saveRelationMeta('n1', 'n2', { relationType: 'causal', description: '因为所以' });
  assert.strictEqual(rel.relationType, 'causal');
  assert.strictEqual(rel.description, '因为所以');
  assert.strictEqual(rel.source, 'manual');
  assert.strictEqual(rel.status, 'confirmed');
  assert.strictEqual(typeof rel.confirmedAt, 'number');
  assert.ok(db().notes.find(function (n) { return n.id === 'n1'; }).relatedIds.indexOf('n2') > -1);
  assert.throws(function () {
    ctx.saveRelationMeta('n1', 'n2', { relationType: 'not_a_type' });
  });
});

test('网页版 AI 提议默认 pending，确认后 confirmed，拒绝后 rejected 且不进入有效关联', function () {
  seed({
    version: 1, notes: [noteA, noteB], records: [], briefRecords: [], qaRecords: [],
    relations: [], learning: [], settings: { dailyCount: 20 }, dailyTask: null, seeded: false
  });
  const pending = ctx.proposeRelation('n1', 'n2', { relationType: 'similarity', description: 'AI 建议' });
  assert.strictEqual(pending.source, 'ai');
  assert.strictEqual(pending.status, 'pending');
  assert.strictEqual(pending.confirmedAt, null);
  assert.strictEqual(db().notes.find(function (n) { return n.id === 'n1'; }).relatedIds.indexOf('n2'), -1);
  const confirmed = ctx.confirmRelation('n1', 'n2');
  assert.strictEqual(confirmed.status, 'confirmed');
  assert.strictEqual(typeof confirmed.confirmedAt, 'number');
  assert.ok(db().notes.find(function (n) { return n.id === 'n1'; }).relatedIds.indexOf('n2') > -1);
  const rejected = ctx.rejectRelation('n1', 'n2');
  assert.strictEqual(rejected.status, 'rejected');
  assert.strictEqual(rejected.confirmedAt, null);
  assert.strictEqual(db().notes.find(function (n) { return n.id === 'n1'; }).relatedIds.indexOf('n2'), -1);
  assert.strictEqual(db().relations.length, 1, 'rejected 关系保留状态记录');
});

test('网页版旧关系缺少新字段时正常读取，不自动写入 AI 来源', function () {
  seed({
    version: 1, notes: [noteA, noteB], records: [], briefRecords: [], qaRecords: [],
    relations: [{ id: 'rel_old', fromId: 'n1', toId: 'n2', pairKey: 'n1__n2', createdAt: '2026-12-01T00:00:00.000Z' }],
    learning: [], settings: { dailyCount: 20 }, dailyTask: null, seeded: false
  });
  const old = ctx.listRelations()[0];
  assert.strictEqual(old.id, 'rel_old');
  assert.strictEqual(old.relationType, undefined);
  assert.strictEqual(old.source, undefined);
  assert.strictEqual(old.status, undefined);
  const exported = JSON.parse(ctx.exportJSON());
  assert.strictEqual(exported.data.relations[0].source, undefined);
  assert.strictEqual(exported.data.relations[0].futureMeta, undefined);
});

test('网页版更新关系说明保留 createdAt 与扩展字段', function () {
  seed({
    version: 1, notes: [noteA, noteB], records: [], briefRecords: [], qaRecords: [],
    relations: [{
      id: 'rel_update', fromId: 'n1', toId: 'n2', pairKey: 'n1__n2',
      createdAt: '2026-12-03T04:00:00.000Z', relationType: 'causal', description: '旧说明',
      source: 'manual', status: 'confirmed', updatedAt: 1, confirmedAt: 2, futureMeta: 'keep'
    }],
    learning: [], settings: { dailyCount: 20 }, dailyTask: null, seeded: false
  });
  const updated = ctx.updateRelationMeta('n1', 'n2', { relationType: 'contrast', description: '新说明' });
  assert.strictEqual(updated.relationType, 'contrast');
  assert.strictEqual(updated.description, '新说明');
  assert.strictEqual(updated.createdAt, '2026-12-03T04:00:00.000Z');
  assert.strictEqual(updated.futureMeta, 'keep');
  assert.ok(updated.updatedAt > 1);
});

test('云端与网页版关系类型/来源/状态定义一致', function () {
  assert.deepStrictEqual(webRelationTypes.RELATION_TYPES, cloudRelationTypes.RELATION_TYPES);
  assert.deepStrictEqual(webRelationTypes.RELATION_SOURCES, cloudRelationTypes.RELATION_SOURCES);
  assert.deepStrictEqual(webRelationTypes.RELATION_STATUSES, cloudRelationTypes.RELATION_STATUSES);
});

console.log('\np5-test.js 结果: ' + passed + ' passed, ' + failed + ' failed');
process.exit(failed ? 1 : 0);
