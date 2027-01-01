// PKM 7A：知识网络只读图数据与诊断测试（纯 Node，无 UI、无网络、无存储写入）
const fs = require('fs');
const path = require('path');
const vm = require('vm');
const assert = require('assert');
const Network = require('./network');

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

function note(id, extra) {
  return Object.assign({
    id: id,
    title: id.toUpperCase(),
    categoryId: 'cognition',
    status: 'published',
    reviewStatus: 'needs_review',
    reviewDate: '2026-12-30',
    reviewCount: 0,
    createdAt: '2026-12-01T00:00:00.000Z',
    updatedAt: '2026-12-02T00:00:00.000Z',
    tags: [],
    relatedIds: []
  }, extra || {});
}

function relation(fromId, toId, extra) {
  return Object.assign({
    id: 'rel_' + fromId + '_' + toId,
    fromId: fromId,
    toId: toId,
    relationType: 'causal',
    description: '关系说明',
    source: 'manual',
    status: 'confirmed'
  }, extra || {});
}

function historicalDeletionCase(confirmedCount, retainedCount) {
  const notes = [note('a')];
  for (let i = 1; i <= confirmedCount; i += 1) notes.push(note('n' + i));
  for (let i = 1; i <= confirmedCount; i += 1) notes[i].relatedIds = ['a'];
  notes[0].relatedIds = [];
  for (let i = 1; i <= retainedCount; i += 1) notes[0].relatedIds.push('n' + i);
  const relations = [];
  for (let i = 1; i <= confirmedCount; i += 1) relations.push(relation('a', 'n' + i));
  return {
    notes: notes,
    relations: relations,
    graph: Network.buildGraph(notes, relations, {})
  };
}

test('只将 confirmed 关系入图，pending/rejected 作为合法状态保留诊断', function () {
  const notes = [note('a'), note('b'), note('c'), note('d')];
  const relations = [
    relation('a', 'b'),
    relation('a', 'c', { status: 'pending', source: 'ai' }),
    relation('b', 'c', { status: 'rejected', source: 'ai' })
  ];
  const graph = Network.buildGraph(notes, relations, {});
  assert.strictEqual(graph.edges.length, 1);
  assert.strictEqual(graph.edges[0].fromId, 'a');
  assert.strictEqual(graph.edges[0].toId, 'b');
  assert.strictEqual(graph.nodes.length, 4);
  assert.strictEqual(graph.diagnostics.relations.confirmed, 1);
  assert.strictEqual(graph.diagnostics.relations.pending, 1);
  assert.strictEqual(graph.diagnostics.relations.rejected, 1);
  assert.strictEqual(graph.diagnostics.relations.duplicates, 0);
  assert.strictEqual(graph.diagnostics.issues.length, 0);
  assert.strictEqual(graph.diagnostics.relations.usableEdges, 1);
});

test('旧关系缺省 status/type/source 时按兼容规则入图', function () {
  const notes = [note('a'), note('b')];
  const relations = [{ id: 'rel_old', fromId: 'a', toId: 'b' }];
  const graph = Network.buildGraph(notes, relations, {});
  assert.strictEqual(graph.edges.length, 1);
  assert.strictEqual(graph.edges[0].status, 'confirmed');
  assert.strictEqual(graph.edges[0].relationType, 'other');
  assert.strictEqual(graph.edges[0].source, 'manual');
  assert.strictEqual(graph.edges[0].legacy, false);
  assert.strictEqual(graph.diagnostics.relations.unknownStatus, 0);
});

test('只有 relatedIds 时派生历史边，并且两端镜像不会重复', function () {
  const notes = [
    note('a', { relatedIds: ['b'] }),
    note('b', { relatedIds: ['a'] })
  ];
  const graph = Network.buildGraph(notes, [], {});
  assert.strictEqual(graph.edges.length, 1);
  assert.strictEqual(graph.edges[0].legacy, true);
  assert.strictEqual(graph.edges[0].pairKey, 'a__b');
  assert.strictEqual(graph.diagnostics.relatedIds.totalRefs, 2);
  assert.strictEqual(graph.diagnostics.relatedIds.legacyEdges, 1);
  assert.strictEqual(graph.diagnostics.graph.legacy, 1);
});

test('已有 pending 关系时抑制同配对的 relatedIds 历史边', function () {
  const notes = [note('a', { relatedIds: ['b'] }), note('b')];
  const relations = [relation('a', 'b', { status: 'pending', source: 'ai' })];
  const graph = Network.buildGraph(notes, relations, {});
  assert.strictEqual(graph.edges.length, 0);
  assert.strictEqual(graph.diagnostics.relations.pending, 1);
  assert.strictEqual(graph.diagnostics.relatedIds.legacyEdges, 0);
  assert.strictEqual(graph.diagnostics.graph.edges, 0);
});

test('以当前知识为中心时，一跳/两跳探索按距离扩展', function () {
  const notes = [note('a'), note('b'), note('c')];
  const relations = [relation('a', 'b'), relation('b', 'c')];
  const one = Network.buildGraph(notes, relations, { centerId: 'a', depth: 1 });
  const two = Network.buildGraph(notes, relations, { centerId: 'a', depth: 2 });
  assert.deepStrictEqual(one.nodes.map(function (n) { return n.id; }).sort(), ['a', 'b']);
  assert.deepStrictEqual(two.nodes.map(function (n) { return n.id; }).sort(), ['a', 'b', 'c']);
  assert.strictEqual(two.nodes.find(function (n) { return n.id === 'c'; }).distance, 2);
  assert.strictEqual(one.edges.length, 1);
  assert.strictEqual(two.edges.length, 2);
});

test('领域筛选会隐藏其他领域节点，但始终保留当前中心', function () {
  const notes = [
    note('a', { categoryId: 'cognition' }),
    note('b', { categoryId: 'economy' }),
    note('c', { categoryId: 'economy' })
  ];
  const relations = [relation('a', 'b'), relation('b', 'c')];
  const graph = Network.buildGraph(notes, relations, { centerId: 'b', domainId: 'cognition' });
  assert.deepStrictEqual(graph.nodes.map(function (n) { return n.id; }).sort(), ['a', 'b']);
  assert.strictEqual(graph.edges.length, 1);
});

test('节点上限、availableCount、truncated 和可见边范围正确', function () {
  const notes = [note('a'), note('b'), note('c'), note('d'), note('e')];
  const relations = [
    relation('a', 'b'),
    relation('a', 'c'),
    relation('a', 'd'),
    relation('a', 'e')
  ];
  const graph = Network.buildGraph(notes, relations, { centerId: 'a', maxNodes: 2 });
  assert.strictEqual(graph.nodes.length, 2);
  assert.strictEqual(graph.availableCount, 5);
  assert.strictEqual(graph.truncated, true);
  assert.strictEqual(graph.edges.length, 1);
  assert.strictEqual(graph.nodes.find(function (n) { return n.id === 'a'; }).degree, 4);
});

test('重复关系会被诊断，同一对只保留首个 confirmed 边', function () {
  const notes = [note('a'), note('b')];
  const relations = [
    relation('a', 'b', { id: 'first', relationType: 'causal' }),
    relation('b', 'a', { id: 'second', relationType: 'contrast' })
  ];
  const graph = Network.buildGraph(notes, relations, {});
  assert.strictEqual(graph.edges.length, 1);
  assert.strictEqual(graph.edges[0].id, 'first');
  assert.strictEqual(graph.edges[0].relationType, 'causal');
  assert.strictEqual(graph.diagnostics.relations.confirmed, 2);
  assert.strictEqual(graph.diagnostics.relations.duplicates, 1);
  assert.strictEqual(graph.diagnostics.relations.usableEdges, 1);
  assert.strictEqual(graph.diagnostics.issues.filter(function (item) {
    return item.kind === 'duplicate_relation';
  }).length, 1);
});

test('pending 先出现时，后续 confirmed 仍可成为该配对的可用边', function () {
  const notes = [note('a'), note('b')];
  const relations = [
    relation('a', 'b', { id: 'pending_one', status: 'pending', source: 'ai' }),
    relation('a', 'b', { id: 'confirmed_one', status: 'confirmed' })
  ];
  const graph = Network.buildGraph(notes, relations, {});
  assert.strictEqual(graph.edges.length, 1);
  assert.strictEqual(graph.edges[0].id, 'confirmed_one');
  assert.strictEqual(graph.diagnostics.relations.pending, 1);
  assert.strictEqual(graph.diagnostics.relations.confirmed, 1);
  assert.strictEqual(graph.diagnostics.relations.duplicates, 1);
  assert.strictEqual(graph.diagnostics.relations.usableEdges, 1);
});

test('自关联和悬空关系会被诊断且不会进入图', function () {
  const notes = [note('a'), note('b')];
  const relations = [
    relation('a', 'a', { id: 'self_one' }),
    relation('a', 'missing', { id: 'dangling_one' })
  ];
  const graph = Network.buildGraph(notes, relations, {});
  assert.strictEqual(graph.edges.length, 0);
  assert.strictEqual(graph.diagnostics.relations.self, 1);
  assert.strictEqual(graph.diagnostics.relations.dangling, 1);
  assert.strictEqual(graph.diagnostics.relations.confirmed, 0);
  assert.strictEqual(graph.diagnostics.issues.length, 2);
});

test('未知状态会被诊断且不会入图，并抑制同配对的 relatedIds 历史边', function () {
  const notes = [note('a', { relatedIds: ['b'] }), note('b')];
  const relations = [relation('a', 'b', { status: 'mystery', id: 'unknown_one' })];
  const graph = Network.buildGraph(notes, relations, {});
  assert.strictEqual(graph.edges.length, 0);
  assert.strictEqual(graph.diagnostics.relations.unknownStatus, 1);
  assert.strictEqual(graph.diagnostics.relations.pending, 0);
  assert.strictEqual(graph.diagnostics.relations.rejected, 0);
  assert.strictEqual(graph.diagnostics.relatedIds.legacyEdges, 0);
  assert.strictEqual(graph.diagnostics.issues.filter(function (item) {
    return item.kind === 'unknown_status';
  }).length, 1);
});

test('畸形关系对象被诊断为 malformed 且不抛错', function () {
  const notes = [note('a'), note('b')];
  const relations = [null, 'not-an-object', { fromId: 'a' }];
  const graph = Network.buildGraph(notes, relations, {});
  assert.strictEqual(graph.edges.length, 0);
  assert.strictEqual(graph.diagnostics.relations.total, 3);
  assert.strictEqual(graph.diagnostics.relations.malformed, 2);
  assert.strictEqual(graph.diagnostics.relations.dangling, 1);
});

test('relatedIds 的自引用、悬空和重复引用会被诊断', function () {
  const notes = [
    note('a', { relatedIds: ['a', 'missing', 'b', 'b'] }),
    note('b')
  ];
  const graph = Network.buildGraph(notes, [], {});
  assert.strictEqual(graph.edges.length, 1);
  assert.strictEqual(graph.diagnostics.relatedIds.totalRefs, 4);
  assert.strictEqual(graph.diagnostics.relatedIds.selfRefs, 1);
  assert.strictEqual(graph.diagnostics.relatedIds.danglingRefs, 1);
  assert.strictEqual(graph.diagnostics.relatedIds.duplicateRefs, 1);
  assert.strictEqual(graph.diagnostics.relatedIds.legacyEdges, 1);
  assert.strictEqual(graph.diagnostics.issues.length, 3);
});

test('显式 confirmed 关系存在时不再重复生成 relatedIds 历史边', function () {
  const notes = [note('a', { relatedIds: ['b'] }), note('b')];
  const relations = [relation('a', 'b')];
  const graph = Network.buildGraph(notes, relations, {});
  assert.strictEqual(graph.edges.length, 1);
  assert.strictEqual(graph.edges[0].legacy, false);
  assert.strictEqual(graph.diagnostics.relatedIds.legacyEdges, 0);
  assert.strictEqual(graph.diagnostics.graph.legacy, 0);
});

test('diagnose 与 buildGraph.diagnostics 一致，且不修改输入数据', function () {
  const notes = [
    note('a', { relatedIds: ['b', 'b', 'missing'] }),
    note('b'),
    note('c')
  ];
  const relations = [
    relation('a', 'b'),
    relation('b', 'c'),
    relation('b', 'c', { id: 'duplicate' }),
    relation('c', 'c', { id: 'self' })
  ];
  const beforeNotes = JSON.stringify(notes);
  const beforeRelations = JSON.stringify(relations);
  const graph = Network.buildGraph(notes, relations, { centerId: 'a', depth: 2 });
  const diagnostics = Network.diagnose(notes, relations);
  assert.deepStrictEqual(diagnostics, graph.diagnostics);
  assert.strictEqual(JSON.stringify(notes), beforeNotes);
  assert.strictEqual(JSON.stringify(relations), beforeRelations);
});

test('空输入返回安全空图', function () {
  const graph = Network.buildGraph(null, null, {});
  assert.deepStrictEqual(graph.nodes, []);
  assert.deepStrictEqual(graph.edges, []);
  assert.strictEqual(graph.centerId, '');
  assert.strictEqual(graph.availableCount, 0);
  assert.strictEqual(graph.truncated, false);
  assert.strictEqual(graph.diagnostics.relations.total, 0);
  assert.strictEqual(graph.diagnostics.relatedIds.totalRefs, 0);
});

test('全局图包含孤立节点；不存在的中心回退为全局视图', function () {
  const notes = [note('a'), note('b'), note('c')];
  const graph = Network.buildGraph(notes, [], { centerId: 'not-found' });
  assert.strictEqual(graph.centerId, '');
  assert.strictEqual(graph.nodes.length, 3);
  assert.strictEqual(graph.availableCount, 3);
  assert.strictEqual(graph.edges.length, 0);
});

test('作为浏览器全局脚本加载时暴露 PKMNetwork API', function () {
  const code = fs.readFileSync(path.join(__dirname, 'network.js'), 'utf8');
  const sandbox = {};
  vm.runInNewContext(code, sandbox, { filename: 'network.js' });
  assert.strictEqual(typeof sandbox.PKMNetwork, 'object');
  assert.strictEqual(typeof sandbox.PKMNetwork.buildGraph, 'function');
  assert.strictEqual(typeof sandbox.PKMNetwork.diagnose, 'function');
});

test('八种合法 relationType 逐一保留，不产生未知类型诊断', function () {
  const types = ['causal', 'similarity', 'contrast', 'common_principle', 'composition', 'application', 'dependency', 'other'];
  const notes = [note('a')];
  const relations = [];
  types.forEach(function (type, index) {
    const id = 'n' + index;
    notes.push(note(id));
    relations.push(relation('a', id, { relationType: type }));
  });
  const graph = Network.buildGraph(notes, relations, {});
  assert.strictEqual(graph.edges.length, 8);
  assert.strictEqual(graph.diagnostics.relations.unknownType, 0);
  assert.strictEqual(graph.diagnostics.issues.filter(function (item) {
    return item.kind === 'unknown_relation_type';
  }).length, 0);
  const found = graph.edges.map(function (edge) { return edge.relationType; }).sort();
  assert.deepStrictEqual(found, types.slice().sort());
});

test('未知 relationType 单独诊断、保留原值且不导致构图失败', function () {
  const notes = [note('a'), note('b')];
  const relations = [relation('a', 'b', { relationType: 'mystery' })];
  const before = JSON.stringify(relations);
  const graph = Network.buildGraph(notes, relations, {});
  assert.strictEqual(graph.edges.length, 1);
  assert.strictEqual(graph.edges[0].relationType, 'mystery');
  assert.strictEqual(graph.diagnostics.relations.unknownType, 1);
  assert.strictEqual(graph.diagnostics.issues.filter(function (item) {
    return item.kind === 'unknown_relation_type' && item.pairKey === 'a__b';
  }).length, 1);
  assert.strictEqual(JSON.stringify(relations), before);
});

test('合法 manual 和 ai 来源均保留', function () {
  const notes = [note('a'), note('b'), note('c')];
  const relations = [
    relation('a', 'b', { source: 'manual' }),
    relation('a', 'c', { source: 'ai' })
  ];
  const graph = Network.buildGraph(notes, relations, {});
  assert.strictEqual(graph.diagnostics.relations.unknownSource, 0);
  assert.strictEqual(graph.edges.length, 2);
  assert.strictEqual(graph.edges.find(function (edge) { return edge.toId === 'b'; }).source, 'manual');
  assert.strictEqual(graph.edges.find(function (edge) { return edge.toId === 'c'; }).source, 'ai');
});

test('未知 source 单独诊断、保留原值且不静默回退 manual', function () {
  const notes = [note('a'), note('b')];
  const relations = [relation('a', 'b', { source: 'robot' })];
  const before = JSON.stringify(relations);
  const graph = Network.buildGraph(notes, relations, {});
  assert.strictEqual(graph.edges.length, 1);
  assert.strictEqual(graph.edges[0].source, 'robot');
  assert.strictEqual(graph.diagnostics.relations.unknownSource, 1);
  assert.strictEqual(graph.diagnostics.issues.filter(function (item) {
    return item.kind === 'unknown_relation_source' && item.pairKey === 'a__b';
  }).length, 1);
  assert.strictEqual(JSON.stringify(relations), before);
});

test('pairKey、effectiveStatus、isConfirmedRelation 直接 API', function () {
  assert.strictEqual(Network.pairKey('b', 'a'), 'a__b');
  assert.strictEqual(Network.pairKey('a', 'b'), 'a__b');
  assert.strictEqual(Network.effectiveStatus({}), 'confirmed');
  assert.strictEqual(Network.effectiveStatus({ status: 'pending' }), 'pending');
  assert.strictEqual(Network.effectiveStatus({ status: 'weird' }), 'weird');
  assert.strictEqual(Network.effectiveStatus(null), 'confirmed');
  assert.strictEqual(Network.isConfirmedRelation({}), true);
  assert.strictEqual(Network.isConfirmedRelation({ status: 'confirmed' }), true);
  assert.strictEqual(Network.isConfirmedRelation({ status: 'pending' }), false);
  assert.strictEqual(Network.isConfirmedRelation({ status: 'weird' }), false);
});

test('输出节点和边不与输入共享可变引用', function () {
  const notes = [note('a', { title: '原始 A' }), note('b', { title: '原始 B' })];
  const relations = [relation('a', 'b', { description: '原始说明' })];
  const beforeNotes = JSON.stringify(notes);
  const beforeRelations = JSON.stringify(relations);
  const graph = Network.buildGraph(notes, relations, {});
  graph.nodes[0].title = '被改标题';
  graph.nodes[0].categoryId = 'changed';
  graph.edges[0].description = '被改说明';
  graph.edges[0].relationType = 'similarity';
  graph.diagnostics.relations.total = 999;
  graph.diagnostics.issues.push({ kind: 'test_mutation' });
  graph.diagnostics.consistency.confirmedBothSides = 999;
  assert.strictEqual(JSON.stringify(notes), beforeNotes);
  assert.strictEqual(JSON.stringify(relations), beforeRelations);
  assert.strictEqual(notes[0].title, '原始 A');
  assert.strictEqual(relations[0].description, '原始说明');
});

test('API 不访问 localStorage 或 DOM，可在无浏览器环境运行', function () {
  const code = fs.readFileSync(path.join(__dirname, 'network.js'), 'utf8');
  const sandbox = {};
  Object.defineProperty(sandbox, 'localStorage', {
    get: function () { throw new Error('localStorage should not be accessed'); }
  });
  Object.defineProperty(sandbox, 'document', {
    get: function () { throw new Error('document should not be accessed'); }
  });
  vm.runInNewContext(code, sandbox, { filename: 'network.js' });
  const graph = sandbox.PKMNetwork.buildGraph(
    [note('a'), note('b')],
    [relation('a', 'b')],
    {}
  );
  assert.strictEqual(graph.nodes.length, 2);
  assert.strictEqual(graph.edges.length, 1);
});

test('confirmed 关系双方 relatedIds 均存在时计数为 confirmedBothSides', function () {
  const notes = [note('a', { relatedIds: ['b'] }), note('b', { relatedIds: ['a'] })];
  const relations = [relation('a', 'b')];
  const graph = Network.buildGraph(notes, relations, {});
  assert.strictEqual(graph.diagnostics.consistency.confirmedBothSides, 1);
  assert.strictEqual(graph.diagnostics.consistency.confirmedOneSideMissing, 0);
  assert.strictEqual(graph.diagnostics.consistency.confirmedBothSidesMissing, 0);
  assert.strictEqual(graph.diagnostics.consistencyIssues.length, 0);
});

test('confirmed 关系只有一侧 relatedIds 时归入 unverifiedMissing', function () {
  const notes = [note('a', { relatedIds: ['b'] }), note('b')];
  const relations = [relation('a', 'b')];
  const graph = Network.buildGraph(notes, relations, {});
  assert.strictEqual(graph.diagnostics.consistency.confirmedBothSides, 0);
  assert.strictEqual(graph.diagnostics.consistency.unverifiedMissing, 1);
  assert.strictEqual(graph.diagnostics.consistency.uncertainDueToLimit, 1);
  assert.strictEqual(graph.diagnostics.consistency.confirmedOneSideMissing, 0);
  assert.strictEqual(graph.diagnostics.consistency.confirmedBothSidesMissing, 0);
  assert.strictEqual(graph.diagnostics.consistencyIssues.length, 1);
  assert.strictEqual(graph.diagnostics.consistencyIssues[0].kind, 'unverified_missing');
  assert.strictEqual(graph.diagnostics.consistencyIssues[0].scope, 'confirmed');
  assert.deepStrictEqual(graph.diagnostics.consistencyIssues[0].missingSides, ['b']);
  assert.deepStrictEqual(graph.diagnostics.consistencyIssues[0].presentSides, ['a']);
});

test('confirmed 关系双方 relatedIds 均缺失时归入 unverifiedMissing', function () {
  const notes = [note('a'), note('b')];
  const relations = [relation('a', 'b')];
  const graph = Network.buildGraph(notes, relations, {});
  assert.strictEqual(graph.diagnostics.consistency.unverifiedMissing, 1);
  assert.strictEqual(graph.diagnostics.consistency.uncertainDueToLimit, 1);
  assert.strictEqual(graph.diagnostics.consistency.confirmedBothSidesMissing, 0);
  assert.strictEqual(graph.diagnostics.consistencyIssues.length, 1);
  assert.strictEqual(graph.diagnostics.consistencyIssues[0].kind, 'unverified_missing');
  assert.strictEqual(graph.diagnostics.consistencyIssues[0].scope, 'confirmed');
  assert.deepStrictEqual(graph.diagnostics.consistencyIssues[0].missingSides, ['a', 'b']);
  assert.deepStrictEqual(graph.diagnostics.consistencyIssues[0].presentSides, []);
});

test('pending 和 rejected 关系出现在 relatedIds 时分别计数', function () {
  const notes = [
    note('a', { relatedIds: ['b'] }),
    note('b'),
    note('c', { relatedIds: ['d'] }),
    note('d')
  ];
  const relations = [
    relation('a', 'b', { status: 'pending', source: 'ai' }),
    relation('c', 'd', { status: 'rejected', source: 'ai' })
  ];
  const graph = Network.buildGraph(notes, relations, {});
  assert.strictEqual(graph.edges.length, 0);
  assert.strictEqual(graph.diagnostics.consistency.pendingInRelatedIds, 1);
  assert.strictEqual(graph.diagnostics.consistency.rejectedInRelatedIds, 1);
  assert.strictEqual(graph.diagnostics.consistencyIssues.filter(function (item) {
    return item.kind === 'pending_in_related_ids';
  }).length, 1);
  assert.strictEqual(graph.diagnostics.consistencyIssues.filter(function (item) {
    return item.kind === 'rejected_in_related_ids';
  }).length, 1);
});

test('legacy 关系区分双边历史与单边历史，双边不误报', function () {
  const notes = [
    note('a', { relatedIds: ['b'] }),
    note('b', { relatedIds: ['a'] }),
    note('c', { relatedIds: ['d'] }),
    note('d')
  ];
  const graph = Network.buildGraph(notes, [], {});
  assert.strictEqual(graph.edges.length, 2);
  assert.strictEqual(graph.diagnostics.consistency.legacyBothSides, 1);
  assert.strictEqual(graph.diagnostics.consistency.unverifiedMissing, 1);
  assert.strictEqual(graph.diagnostics.consistency.uncertainDueToLimit, 1);
  assert.strictEqual(graph.diagnostics.consistency.legacyOneSide, 0);
  assert.strictEqual(graph.diagnostics.relatedIds.legacyEdges, 2);
  assert.strictEqual(graph.diagnostics.consistencyIssues.length, 1);
  assert.strictEqual(graph.diagnostics.consistencyIssues[0].kind, 'unverified_missing');
  assert.strictEqual(graph.diagnostics.consistencyIssues[0].scope, 'legacy');
  assert.deepStrictEqual(graph.diagnostics.consistencyIssues[0].missingSides, ['d']);
  assert.deepStrictEqual(graph.diagnostics.consistencyIssues[0].presentSides, ['c']);
});

test('relatedIds 达到 20 条上限时 confirmed 缺失归入 unverifiedMissing', function () {
  const notes = [note('a'), note('b')];
  for (let i = 0; i < 21; i += 1) notes.push(note('x' + i));
  const xIds = [];
  for (let i = 0; i < 21; i += 1) xIds.push('x' + i);
  notes[0].relatedIds = ['b'];
  notes[1].relatedIds = xIds;
  for (let i = 2; i < notes.length; i += 1) notes[i].relatedIds = ['b'];
  const graph = Network.buildGraph(notes, [relation('a', 'b')], {});
  assert.strictEqual(graph.diagnostics.consistency.uncertainDueToLimit, 1);
  assert.strictEqual(graph.diagnostics.consistency.unverifiedMissing, 1);
  assert.strictEqual(graph.diagnostics.consistency.confirmedOneSideMissing, 0);
  assert.strictEqual(graph.diagnostics.consistency.confirmedBothSidesMissing, 0);
  assert.strictEqual(graph.diagnostics.consistency.legacyBothSides, 21);
  assert.strictEqual(graph.edges.length, 22);
  assert.strictEqual(graph.diagnostics.consistencyIssues.filter(function (item) {
    return item.kind === 'unverified_missing' && item.scope === 'confirmed';
  }).length, 1);
});

test('legacy 单边缺失在 20 条上限下同样归入 unverifiedMissing', function () {
  const notes = [note('a'), note('b')];
  for (let i = 0; i < 21; i += 1) notes.push(note('y' + i));
  const yIds = [];
  for (let i = 0; i < 21; i += 1) yIds.push('y' + i);
  notes[0].relatedIds = ['b'];
  notes[1].relatedIds = yIds;
  for (let i = 2; i < notes.length; i += 1) notes[i].relatedIds = ['b'];
  const graph = Network.buildGraph(notes, [], {});
  assert.strictEqual(graph.diagnostics.consistency.uncertainDueToLimit, 1);
  assert.strictEqual(graph.diagnostics.consistency.unverifiedMissing, 1);
  assert.strictEqual(graph.diagnostics.consistency.legacyOneSide, 0);
  assert.strictEqual(graph.diagnostics.consistency.legacyBothSides, 21);
  assert.strictEqual(graph.diagnostics.consistencyIssues.filter(function (item) {
    return item.kind === 'unverified_missing' && item.scope === 'legacy';
  }).length, 1);
});

test('重复 confirmed 关系和重复 relatedIds 不重复计入一致性异常', function () {
  const notes = [
    note('a'),
    note('b'),
    note('c', { relatedIds: ['d', 'd'] }),
    note('d', { relatedIds: ['c'] })
  ];
  const relations = [
    relation('a', 'b'),
    relation('a', 'b', { id: 'duplicate_ab' }),
    relation('c', 'd')
  ];
  const graph = Network.buildGraph(notes, relations, {});
  assert.strictEqual(graph.diagnostics.consistency.unverifiedMissing, 1);
  assert.strictEqual(graph.diagnostics.consistency.uncertainDueToLimit, 1);
  assert.strictEqual(graph.diagnostics.consistency.confirmedBothSidesMissing, 0);
  assert.strictEqual(graph.diagnostics.consistency.confirmedBothSides, 1);
  assert.strictEqual(graph.diagnostics.consistencyIssues.length, 1);
  assert.strictEqual(graph.diagnostics.consistencyIssues[0].kind, 'unverified_missing');
  assert.strictEqual(graph.diagnostics.relations.duplicates, 1);
  assert.strictEqual(graph.diagnostics.relatedIds.duplicateRefs, 1);
});

test('maxEdges 默认值为 96，边截断统计正确', function () {
  const notes = [];
  const relations = [];
  for (let i = 0; i < 16; i += 1) notes.push(note('n' + i));
  for (let i = 0; i < notes.length; i += 1) {
    for (let j = i + 1; j < notes.length; j += 1) {
      relations.push(relation('n' + i, 'n' + j));
    }
  }
  const graph = Network.buildGraph(notes, relations, {});
  assert.strictEqual(graph.maxEdges, 96);
  assert.strictEqual(graph.edgeStats.availableCount, 120);
  assert.strictEqual(graph.edgeStats.displayedCount, 96);
  assert.strictEqual(graph.edgeStats.truncatedCount, 24);
  assert.strictEqual(graph.edgeStats.truncated, true);
  assert.strictEqual(graph.edges.length, 96);
});

test('maxEdges 自定义、0 和非法值均安全处理', function () {
  const notes = [note('a'), note('b'), note('c'), note('d')];
  const relations = [
    relation('a', 'b'),
    relation('a', 'c'),
    relation('a', 'd'),
    relation('b', 'c'),
    relation('b', 'd'),
    relation('c', 'd')
  ];
  const custom = Network.buildGraph(notes, relations, { maxEdges: 2 });
  assert.strictEqual(custom.maxEdges, 2);
  assert.strictEqual(custom.edges.length, 2);
  assert.strictEqual(custom.edgeStats.availableCount, 6);
  assert.strictEqual(custom.edgeStats.truncatedCount, 4);
  const zero = Network.buildGraph(notes, relations, { maxEdges: 0 });
  assert.strictEqual(zero.maxEdges, 0);
  assert.strictEqual(zero.edges.length, 0);
  assert.strictEqual(zero.edgeStats.availableCount, 6);
  assert.strictEqual(zero.edgeStats.truncatedCount, 6);
  assert.strictEqual(zero.nodes.length, 4);
  [-1, 'abc', NaN, Infinity, false, true, {}, []].forEach(function (value) {
    const graph = Network.buildGraph(notes, relations, { maxEdges: value });
    assert.strictEqual(graph.maxEdges, 96);
    assert.strictEqual(graph.edges.length, 6);
    assert.strictEqual(graph.edgeStats.truncatedCount, 0);
  });
  assert.strictEqual(Network.buildGraph(notes, relations, { maxEdges: 2.9 }).edges.length, 2);
});

test('边裁剪顺序稳定、结果可重复，且所有边端点都在 nodes 中', function () {
  const notes = [note('a'), note('b'), note('c'), note('d')];
  const relations = [
    relation('a', 'b'),
    relation('a', 'c'),
    relation('a', 'd'),
    relation('b', 'c'),
    relation('b', 'd'),
    relation('c', 'd')
  ];
  const first = Network.buildGraph(notes, relations, { maxEdges: 3 });
  const second = Network.buildGraph(notes, relations.slice().reverse(), { maxEdges: 3 });
  const third = Network.buildGraph(notes, relations, { maxEdges: 3 });
  assert.deepStrictEqual(first.edges.map(function (edge) { return edge.pairKey; }),
    second.edges.map(function (edge) { return edge.pairKey; }));
  assert.deepStrictEqual(first.edges.map(function (edge) { return edge.pairKey; }),
    third.edges.map(function (edge) { return edge.pairKey; }));
  assert.deepStrictEqual(first.edgeStats, second.edgeStats);
  const visible = Object.create(null);
  first.nodes.forEach(function (node) { visible[node.id] = true; });
  first.edges.forEach(function (edge) {
    assert.ok(visible[edge.fromId]);
    assert.ok(visible[edge.toId]);
  });
});

test('边上限在节点筛选之后执行，不把被过滤节点的边计入可用边', function () {
  const notes = [note('a'), note('b'), note('c'), note('d')];
  const relations = [
    relation('a', 'b'),
    relation('a', 'c'),
    relation('a', 'd'),
    relation('b', 'c')
  ];
  const graph = Network.buildGraph(notes, relations, { centerId: 'a', maxNodes: 2, maxEdges: 5 });
  assert.strictEqual(graph.nodes.length, 2);
  assert.strictEqual(graph.availableCount, 4);
  assert.strictEqual(graph.truncated, true);
  assert.strictEqual(graph.edgeStats.availableCount, 1);
  assert.strictEqual(graph.edgeStats.displayedCount, 1);
  assert.strictEqual(graph.edgeStats.truncatedCount, 0);
  assert.strictEqual(graph.edges.length, 1);
});

test('confirmed 关系数 30 且 relatedIds 为 20 时，缺失仍按历史上限不确定', function () {
  const notes = [note('a')];
  for (let i = 1; i <= 30; i += 1) notes.push(note('n' + i));
  for (let i = 1; i <= 20; i += 1) notes[0].relatedIds.push('n' + i);
  for (let i = 1; i <= 30; i += 1) notes[i].relatedIds = ['a'];
  const relations = [];
  for (let i = 1; i <= 30; i += 1) relations.push(relation('a', 'n' + i));
  const graph = Network.buildGraph(notes, relations, {});
  assert.strictEqual(notes[0].relatedIds.length, 20);
  assert.strictEqual(graph.edges.length, 30);
  assert.strictEqual(graph.diagnostics.consistency.confirmedBothSides, 20);
  assert.strictEqual(graph.diagnostics.consistency.unverifiedMissing, 10);
  assert.strictEqual(graph.diagnostics.consistency.uncertainDueToLimit, 10);
  assert.strictEqual(graph.diagnostics.consistency.confirmedOneSideMissing, 0);
});

test('confirmed 关系数 25 且 relatedIds 降到 15 时，不误判为真实缺失', function () {
  const notes = [note('a')];
  for (let i = 1; i <= 25; i += 1) notes.push(note('n' + i));
  for (let i = 1; i <= 15; i += 1) notes[0].relatedIds.push('n' + i);
  for (let i = 1; i <= 25; i += 1) notes[i].relatedIds = ['a'];
  const relations = [];
  for (let i = 1; i <= 25; i += 1) relations.push(relation('a', 'n' + i));
  const before = JSON.stringify({ notes: notes, relations: relations });
  const graph = Network.buildGraph(notes, relations, {});
  assert.strictEqual(notes[0].relatedIds.length, 15);
  assert.strictEqual(graph.diagnostics.consistency.confirmedBothSides, 15);
  assert.strictEqual(graph.diagnostics.consistency.unverifiedMissing, 10);
  assert.strictEqual(graph.diagnostics.consistency.uncertainDueToLimit, 10);
  assert.strictEqual(graph.diagnostics.consistency.confirmedOneSideMissing, 0);
  assert.strictEqual(JSON.stringify({ notes: notes, relations: relations }), before);
});

test('两侧独立达到上限时，仅当前缺失的一侧仍按历史上限不确定', function () {
  const notes = [note('a'), note('b')];
  for (let i = 0; i < 20; i += 1) notes.push(note('x' + i));
  for (let i = 0; i < 20; i += 1) notes.push(note('y' + i));
  for (let i = 0; i < 20; i += 1) notes[2 + i].relatedIds = ['a'];
  for (let i = 0; i < 20; i += 1) notes[22 + i].relatedIds = ['b'];
  notes[0].relatedIds = ['b'];
  for (let i = 0; i < 19; i += 1) notes[0].relatedIds.push('x' + i);
  for (let i = 0; i < 20; i += 1) notes[1].relatedIds.push('y' + i);
  const relations = [relation('a', 'b')];
  for (let i = 0; i < 20; i += 1) relations.push(relation('a', 'x' + i));
  for (let i = 0; i < 20; i += 1) relations.push(relation('b', 'y' + i));
  const graph = Network.buildGraph(notes, relations, {});
  assert.strictEqual(notes[0].relatedIds.length, 20);
  assert.strictEqual(notes[1].relatedIds.length, 20);
  const abIssue = graph.diagnostics.consistencyIssues.filter(function (item) {
    return item.pairKey === 'a__b';
  })[0];
  assert.ok(abIssue);
  assert.strictEqual(abIssue.kind, 'unverified_missing');
  assert.strictEqual(abIssue.scope, 'confirmed');
});

test('pending/rejected 不计入 confirmed 关系数，单条 confirmed 缺失归入 unverifiedMissing', function () {
  const notes = [note('a'), note('b')];
  for (let i = 0; i < 19; i += 1) notes.push(note('x' + i));
  for (let i = 0; i < 10; i += 1) notes.push(note('y' + i));
  for (let i = 0; i < 10; i += 1) notes.push(note('z' + i));
  for (let i = 0; i < 19; i += 1) notes[2 + i].relatedIds = ['a'];
  notes[0].relatedIds = [];
  for (let i = 0; i < 19; i += 1) notes[0].relatedIds.push('x' + i);
  notes[1].relatedIds = ['a'];
  const relations = [relation('a', 'b')];
  for (let i = 0; i < 19; i += 1) relations.push(relation('a', 'x' + i));
  for (let i = 0; i < 10; i += 1) relations.push(relation('a', 'y' + i, { status: 'pending', source: 'ai' }));
  for (let i = 0; i < 10; i += 1) relations.push(relation('a', 'z' + i, { status: 'rejected', source: 'ai' }));
  const graph = Network.buildGraph(notes, relations, {});
  assert.strictEqual(graph.diagnostics.consistency.unverifiedMissing, 1);
  assert.strictEqual(graph.diagnostics.consistency.uncertainDueToLimit, 1);
  assert.strictEqual(graph.diagnostics.consistency.confirmedOneSideMissing, 0);
  assert.strictEqual(graph.diagnostics.relations.pending, 10);
  assert.strictEqual(graph.diagnostics.relations.rejected, 10);
});

test('同一知识对重复关系不重复计入 confirmed 关系数', function () {
  const notes = [note('a'), note('b')];
  for (let i = 0; i < 19; i += 1) notes.push(note('x' + i));
  for (let i = 0; i < 19; i += 1) notes[2 + i].relatedIds = ['a'];
  notes[0].relatedIds = [];
  for (let i = 0; i < 19; i += 1) notes[0].relatedIds.push('x' + i);
  notes[1].relatedIds = ['a'];
  const relations = [
    relation('a', 'b'),
    relation('a', 'b', { id: 'duplicate_ab' })
  ];
  for (let i = 0; i < 19; i += 1) relations.push(relation('a', 'x' + i));
  const graph = Network.buildGraph(notes, relations, {});
  assert.strictEqual(graph.diagnostics.relations.duplicates, 1);
  assert.strictEqual(graph.diagnostics.consistency.unverifiedMissing, 1);
  assert.strictEqual(graph.diagnostics.consistency.uncertainDueToLimit, 1);
  assert.strictEqual(graph.diagnostics.consistency.confirmedOneSideMissing, 0);
});

test('confirmed 关系数不超过 20 且 relatedIds 缺失时归入 unverifiedMissing', function () {
  const notes = [note('a'), note('b')];
  for (let i = 0; i < 14; i += 1) notes.push(note('x' + i));
  for (let i = 0; i < 14; i += 1) notes[2 + i].relatedIds = ['a'];
  notes[0].relatedIds = [];
  for (let i = 0; i < 14; i += 1) notes[0].relatedIds.push('x' + i);
  notes[1].relatedIds = ['a'];
  const relations = [relation('a', 'b')];
  for (let i = 0; i < 14; i += 1) relations.push(relation('a', 'x' + i));
  const graph = Network.buildGraph(notes, relations, {});
  assert.strictEqual(graph.diagnostics.consistency.unverifiedMissing, 1);
  assert.strictEqual(graph.diagnostics.consistency.uncertainDueToLimit, 1);
  assert.strictEqual(graph.diagnostics.consistency.confirmedOneSideMissing, 0);
});

test('legacy 单边缺失统一归入 unverifiedMissing', function () {
  const notes = [note('a'), note('b')];
  for (let i = 0; i < 21; i += 1) notes.push(note('x' + i));
  for (let i = 0; i < 21; i += 1) notes[2 + i].relatedIds = ['b'];
  notes[0].relatedIds = ['b'];
  notes[1].relatedIds = [];
  for (let i = 0; i < 15; i += 1) notes[1].relatedIds.push('x' + i);
  const relations = [];
  for (let i = 0; i < 21; i += 1) relations.push(relation('b', 'x' + i));
  const graph = Network.buildGraph(notes, relations, {});
  const abIssue = graph.diagnostics.consistencyIssues.filter(function (item) {
    return item.pairKey === 'a__b';
  })[0];
  assert.ok(abIssue);
  assert.strictEqual(abIssue.kind, 'unverified_missing');
  assert.strictEqual(abIssue.scope, 'legacy');
});

test('默认 maxEdges 下外围高密度关系不会挤掉中心节点全部直连边', function () {
  const notes = [note('c'), note('a'), note('b')];
  for (let i = 0; i < 29; i += 1) notes.push(note('x' + i));
  const relations = [relation('c', 'a'), relation('c', 'b'), relation('a', 'b')];
  for (let i = 0; i < 29; i += 1) {
    relations.push(relation('a', 'x' + i));
    relations.push(relation('b', 'x' + i));
  }
  for (let i = 0; i < 29; i += 1) {
    for (let j = i + 1; j < 29; j += 1) relations.push(relation('x' + i, 'x' + j));
  }
  const graph = Network.buildGraph(notes, relations, { centerId: 'c', depth: 2 });
  const centerEdges = graph.edges.filter(function (edge) {
    return edge.fromId === 'c' || edge.toId === 'c';
  });
  assert.strictEqual(graph.maxEdges, 96);
  assert.strictEqual(graph.edgeStats.availableCount, 467);
  assert.strictEqual(centerEdges.length, 2);
  const visible = Object.create(null);
  graph.nodes.forEach(function (node) { visible[node.id] = true; });
  graph.edges.forEach(function (edge) {
    assert.ok(visible[edge.fromId]);
    assert.ok(visible[edge.toId]);
  });
});

test('中心直连边优先于外围边，并支持小于、等于、大于中心边数量的边界', function () {
  const notes = [note('c')];
  for (let i = 0; i < 6; i += 1) notes.push(note('d' + i));
  for (let i = 0; i < 6; i += 1) notes.push(note('x' + i));
  const relations = [];
  for (let i = 0; i < 6; i += 1) relations.push(relation('c', 'd' + i));
  for (let i = 0; i < 6; i += 1) {
    for (let j = i + 1; j < 6; j += 1) relations.push(relation('d' + i, 'd' + j));
  }
  for (let i = 0; i < 6; i += 1) {
    for (let j = 0; j < 6; j += 1) relations.push(relation('d' + i, 'x' + j));
  }
  for (let i = 0; i < 6; i += 1) {
    for (let j = i + 1; j < 6; j += 1) relations.push(relation('x' + i, 'x' + j));
  }
  function centerCount(graph) {
    return graph.edges.filter(function (edge) {
      return edge.fromId === 'c' || edge.toId === 'c';
    }).length;
  }
  const less = Network.buildGraph(notes, relations, { centerId: 'c', depth: 2, maxEdges: 3 });
  const five = Network.buildGraph(notes, relations, { centerId: 'c', depth: 2, maxEdges: 5 });
  const exact = Network.buildGraph(notes, relations, { centerId: 'c', depth: 2, maxEdges: 6 });
  const more = Network.buildGraph(notes, relations, { centerId: 'c', depth: 2, maxEdges: 7 });
  const zero = Network.buildGraph(notes, relations, { centerId: 'c', depth: 2, maxEdges: 0 });
  assert.strictEqual(less.edges.length, 3);
  assert.strictEqual(centerCount(less), 3);
  assert.strictEqual(centerCount(five), 5);
  assert.strictEqual(centerCount(exact), 6);
  assert.strictEqual(exact.edges.length, 6);
  assert.strictEqual(more.edges.length, 7);
  assert.strictEqual(centerCount(more), 6);
  assert.strictEqual(zero.edges.length, 0);
  assert.strictEqual(less.edgeStats.availableCount, 72);
});

test('中心一跳关系先于两跳关系，节点距离层级在裁剪中保持', function () {
  const notes = [note('c'), note('a'), note('b')];
  for (let i = 0; i < 4; i += 1) notes.push(note('x' + i));
  const relations = [
    relation('c', 'a'),
    relation('c', 'b'),
    relation('a', 'b'),
    relation('a', 'x0'),
    relation('a', 'x1'),
    relation('b', 'x2'),
    relation('b', 'x3')
  ];
  const graph = Network.buildGraph(notes, relations, { centerId: 'c', depth: 2, maxEdges: 4 });
  assert.deepStrictEqual(graph.edges.map(function (edge) { return edge.pairKey; }), [
    'a__c', 'b__c', 'a__b', 'a__x0'
  ]);
  const byId = Object.create(null);
  graph.nodes.forEach(function (node) { byId[node.id] = node; });
  assert.strictEqual(byId.c.distance, 0);
  assert.strictEqual(byId.a.distance, 1);
  assert.strictEqual(byId.x0.distance, 2);
});

test('中心 confirmed 与 legacy 混合时 confirmed 优先，反转输入仍保持结果', function () {
  const notes = [
    note('c', { relatedIds: ['b'] }),
    note('a'),
    note('b', { relatedIds: ['c'] })
  ];
  const relations = [relation('c', 'a'), relation('a', 'b')];
  const first = Network.buildGraph(notes, relations, { centerId: 'c', depth: 1, maxEdges: 1 });
  const second = Network.buildGraph(notes, relations.slice().reverse(), { centerId: 'c', depth: 1, maxEdges: 1 });
  assert.strictEqual(first.edges.length, 1);
  assert.strictEqual(first.edges[0].pairKey, 'a__c');
  assert.strictEqual(first.edges[0].legacy, false);
  assert.deepStrictEqual(
    first.edges.map(function (edge) { return edge.pairKey; }),
    second.edges.map(function (edge) { return edge.pairKey; })
  );
});

test('第五轮 A：删除 5 条后 25 confirmed / 15 relatedIds 归入 unverifiedMissing', function () {
  const result = historicalDeletionCase(25, 15);
  assert.strictEqual(result.notes[0].relatedIds.length, 15);
  assert.strictEqual(result.graph.diagnostics.consistency.confirmedBothSides, 15);
  assert.strictEqual(result.graph.diagnostics.consistency.unverifiedMissing, 10);
  assert.strictEqual(result.graph.diagnostics.consistency.uncertainDueToLimit, 10);
  assert.strictEqual(result.graph.diagnostics.consistency.confirmedOneSideMissing, 0);
});

test('第五轮 B：删除 10 条后 20 confirmed / 10 relatedIds 归入 unverifiedMissing', function () {
  const result = historicalDeletionCase(20, 10);
  assert.strictEqual(result.notes[0].relatedIds.length, 10);
  assert.strictEqual(result.graph.diagnostics.consistency.confirmedBothSides, 10);
  assert.strictEqual(result.graph.diagnostics.consistency.unverifiedMissing, 10);
  assert.strictEqual(result.graph.diagnostics.consistency.uncertainDueToLimit, 10);
  assert.strictEqual(result.graph.diagnostics.consistency.confirmedOneSideMissing, 0);
});

test('第五轮 C：删除 15 条后 15 confirmed / 5 relatedIds 归入 unverifiedMissing', function () {
  const result = historicalDeletionCase(15, 5);
  assert.strictEqual(result.notes[0].relatedIds.length, 5);
  assert.strictEqual(result.graph.diagnostics.consistency.confirmedBothSides, 5);
  assert.strictEqual(result.graph.diagnostics.consistency.unverifiedMissing, 10);
  assert.strictEqual(result.graph.diagnostics.consistency.uncertainDueToLimit, 10);
  assert.strictEqual(result.graph.diagnostics.consistency.confirmedOneSideMissing, 0);
});

test('第五轮 D：删除 20 条后 10 confirmed / 0 relatedIds 归入 unverifiedMissing', function () {
  const result = historicalDeletionCase(10, 0);
  assert.strictEqual(result.notes[0].relatedIds.length, 0);
  assert.strictEqual(result.graph.diagnostics.consistency.confirmedBothSides, 0);
  assert.strictEqual(result.graph.diagnostics.consistency.unverifiedMissing, 10);
  assert.strictEqual(result.graph.diagnostics.consistency.uncertainDueToLimit, 10);
  assert.strictEqual(result.graph.diagnostics.consistency.confirmedOneSideMissing, 0);
});

test('第五轮 E：仅一侧删除后，另一侧仍有 20 条 relatedIds 仍归入 unverifiedMissing', function () {
  const notes = [note('a'), note('b')];
  for (let i = 1; i <= 14; i += 1) notes.push(note('x' + i));
  for (let i = 1; i <= 29; i += 1) notes.push(note('y' + i));
  for (let i = 1; i <= 14; i += 1) notes[1 + i].relatedIds = ['a'];
  for (let i = 1; i <= 29; i += 1) notes[15 + i].relatedIds = ['b'];
  for (let i = 1; i <= 5; i += 1) notes[0].relatedIds.push('x' + i);
  notes[1].relatedIds = ['a'];
  for (let i = 1; i <= 19; i += 1) notes[1].relatedIds.push('y' + i);
  const relations = [relation('a', 'b')];
  for (let i = 1; i <= 14; i += 1) relations.push(relation('a', 'x' + i));
  for (let i = 1; i <= 29; i += 1) relations.push(relation('b', 'y' + i));
  const graph = Network.buildGraph(notes, relations, {});
  assert.strictEqual(notes[0].relatedIds.length, 5);
  assert.strictEqual(notes[1].relatedIds.length, 20);
  const abIssue = graph.diagnostics.consistencyIssues.filter(function (item) {
    return item.pairKey === 'a__b';
  })[0];
  assert.ok(abIssue);
  assert.strictEqual(abIssue.kind, 'unverified_missing');
  assert.strictEqual(abIssue.scope, 'confirmed');
  assert.strictEqual(graph.diagnostics.consistency.confirmedOneSideMissing, 0);
});

test('第五轮 F：单条镜像缺失归入 unverifiedMissing', function () {
  const notes = [note('a', { relatedIds: ['b'] }), note('b')];
  const graph = Network.buildGraph(notes, [relation('a', 'b')], {});
  assert.strictEqual(graph.diagnostics.consistency.unverifiedMissing, 1);
  assert.strictEqual(graph.diagnostics.consistency.uncertainDueToLimit, 1);
  assert.strictEqual(graph.diagnostics.consistency.confirmedOneSideMissing, 0);
  assert.strictEqual(graph.diagnostics.consistency.confirmedBothSidesMissing, 0);
});

test('第五轮 G：pending/rejected 混合不影响 unverifiedMissing 判断', function () {
  const notes = [note('a')];
  for (let i = 1; i <= 15; i += 1) notes.push(note('n' + i));
  for (let i = 1; i <= 10; i += 1) notes.push(note('p' + i));
  for (let i = 1; i <= 10; i += 1) notes.push(note('z' + i));
  for (let i = 1; i <= 15; i += 1) notes[i].relatedIds = ['a'];
  for (let i = 1; i <= 5; i += 1) notes[0].relatedIds.push('n' + i);
  const relations = [];
  for (let i = 1; i <= 15; i += 1) relations.push(relation('a', 'n' + i));
  for (let i = 1; i <= 10; i += 1) relations.push(relation('a', 'p' + i, { status: 'pending', source: 'ai' }));
  for (let i = 1; i <= 10; i += 1) relations.push(relation('a', 'z' + i, { status: 'rejected', source: 'ai' }));
  const graph = Network.buildGraph(notes, relations, {});
  assert.strictEqual(graph.diagnostics.consistency.unverifiedMissing, 10);
  assert.strictEqual(graph.diagnostics.consistency.uncertainDueToLimit, 10);
  assert.strictEqual(graph.diagnostics.consistency.confirmedOneSideMissing, 0);
  assert.strictEqual(graph.diagnostics.consistency.pendingInRelatedIds, 0);
  assert.strictEqual(graph.diagnostics.consistency.rejectedInRelatedIds, 0);
  assert.strictEqual(graph.diagnostics.relations.pending, 10);
  assert.strictEqual(graph.diagnostics.relations.rejected, 10);
});

test('第五轮 H：confirmed 与 legacy 缺失统一进入 unverifiedMissing，legacy 双边保留', function () {
  const notes = [note('a')];
  for (let i = 1; i <= 15; i += 1) notes.push(note('n' + i));
  notes.push(note('c', { relatedIds: ['d'] }));
  notes.push(note('d', { relatedIds: ['c'] }));
  notes.push(note('e', { relatedIds: ['f'] }));
  notes.push(note('f'));
  for (let i = 1; i <= 15; i += 1) notes[i].relatedIds = ['a'];
  for (let i = 1; i <= 5; i += 1) notes[0].relatedIds.push('n' + i);
  const relations = [];
  for (let i = 1; i <= 15; i += 1) relations.push(relation('a', 'n' + i));
  const graph = Network.buildGraph(notes, relations, {});
  assert.strictEqual(graph.diagnostics.consistency.unverifiedMissing, 11);
  assert.strictEqual(graph.diagnostics.consistency.uncertainDueToLimit, 11);
  assert.strictEqual(graph.diagnostics.consistency.confirmedOneSideMissing, 0);
  assert.strictEqual(graph.diagnostics.consistency.legacyBothSides, 1);
  assert.strictEqual(graph.diagnostics.consistency.legacyOneSide, 0);
});

test('第五轮 I：深度冻结输入下诊断不修改输入且输出引用隔离', function () {
  function deepFreeze(value) {
    if (value && typeof value === 'object' && !Object.isFrozen(value)) {
      Object.freeze(value);
      Object.keys(value).forEach(function (key) { deepFreeze(value[key]); });
    }
    return value;
  }
  const notes = deepFreeze([
    note('a', { relatedIds: ['b'] }),
    note('b')
  ]);
  const relations = deepFreeze([relation('a', 'b')]);
  const before = JSON.stringify({ notes: notes, relations: relations });
  const graph = Network.buildGraph(notes, relations, { centerId: 'a', maxEdges: 1 });
  const diag = Network.diagnose(notes, relations);
  graph.nodes[0].title = 'changed';
  graph.edges[0].description = 'changed';
  diag.consistency.confirmedOneSideMissing = 99;
  assert.strictEqual(JSON.stringify({ notes: notes, relations: relations }), before);
  assert.notStrictEqual(graph.nodes[0], notes[0]);
  assert.notStrictEqual(graph.edges[0], relations[0]);
});

test('第六轮 A：单条历史上限截断进入 unverifiedMissing', function () {
  const notes = [note('a')];
  for (let i = 1; i <= 21; i += 1) notes.push(note('n' + i));
  for (let i = 6; i <= 21; i += 1) notes[i].relatedIds = ['a'];
  notes[0].relatedIds = ['n6', 'n7', 'n8', 'n9', 'n10', 'n11', 'n12', 'n13', 'n14', 'n15', 'n16', 'n17', 'n18', 'n19', 'n20'];
  const relations = [];
  for (let i = 6; i <= 21; i += 1) relations.push(relation('a', 'n' + i));
  const graph = Network.buildGraph(notes, relations, {});
  assert.strictEqual(relations.length, 16);
  assert.strictEqual(graph.diagnostics.consistency.confirmedBothSides, 15);
  assert.strictEqual(graph.diagnostics.consistency.unverifiedMissing, 1);
  assert.strictEqual(graph.diagnostics.consistency.uncertainDueToLimit, 1);
  assert.strictEqual(graph.diagnostics.consistency.confirmedOneSideMissing, 0);
  const issue = graph.diagnostics.consistencyIssues.filter(function (item) {
    return item.pairKey === 'a__n21';
  })[0];
  assert.ok(issue);
  assert.strictEqual(issue.kind, 'unverified_missing');
});

test('第六轮 B：多条真实异常全部进入 unverifiedMissing', function () {
  const notes = [
    note('a'),
    note('b', { relatedIds: ['a'] }),
    note('c', { relatedIds: ['a'] }),
    note('d', { relatedIds: ['a'] })
  ];
  const relations = [relation('a', 'b'), relation('a', 'c'), relation('a', 'd')];
  const graph = Network.buildGraph(notes, relations, {});
  assert.strictEqual(graph.diagnostics.consistency.unverifiedMissing, 3);
  assert.strictEqual(graph.diagnostics.consistency.uncertainDueToLimit, 3);
  assert.strictEqual(graph.diagnostics.consistency.confirmedOneSideMissing, 0);
  assert.strictEqual(graph.diagnostics.consistency.confirmedBothSidesMissing, 0);
});

test('第六轮 C：legacy 多侧缺失进入 unverifiedMissing', function () {
  const notes = [
    note('a'),
    note('b', { relatedIds: ['a'] }),
    note('c', { relatedIds: ['a'] }),
    note('d', { relatedIds: ['a'] })
  ];
  const graph = Network.buildGraph(notes, [], {});
  assert.strictEqual(graph.diagnostics.consistency.unverifiedMissing, 3);
  assert.strictEqual(graph.diagnostics.consistency.uncertainDueToLimit, 3);
  assert.strictEqual(graph.diagnostics.consistency.legacyOneSide, 0);
  assert.strictEqual(graph.diagnostics.consistency.legacyBothSides, 0);
});

test('第六轮 D：unverifiedMissing 与旧别名一致且不再生成旧 issue', function () {
  const notes = [note('a', { relatedIds: ['b'] }), note('b')];
  const graph = Network.buildGraph(notes, [relation('a', 'b')], {});
  assert.strictEqual(graph.diagnostics.consistency.unverifiedMissing, 1);
  assert.strictEqual(
    graph.diagnostics.consistency.uncertainDueToLimit,
    graph.diagnostics.consistency.unverifiedMissing
  );
  assert.strictEqual(graph.diagnostics.consistencyIssues.filter(function (item) {
    return item.kind === 'unverified_missing';
  }).length, 1);
  assert.strictEqual(graph.diagnostics.consistencyIssues.filter(function (item) {
    return item.kind === 'uncertain_due_to_limit';
  }).length, 0);
});

test('第六轮 E：confirmed 的 unverified_missing issue 定位字段完整', function () {
  const notes = [note('a', { relatedIds: ['b'] }), note('b')];
  const graph = Network.buildGraph(notes, [relation('a', 'b')], {});
  const issue = graph.diagnostics.consistencyIssues[0];
  assert.strictEqual(issue.kind, 'unverified_missing');
  assert.strictEqual(issue.scope, 'confirmed');
  assert.strictEqual(issue.pairKey, 'a__b');
  assert.strictEqual(issue.relationId, 'rel_a_b');
  assert.strictEqual(issue.fromId, 'a');
  assert.strictEqual(issue.toId, 'b');
  assert.deepStrictEqual(issue.missingSides, ['b']);
  assert.deepStrictEqual(issue.presentSides, ['a']);
});

test('第六轮 F：legacy 的 unverified_missing 无 relationId 且定位字段完整', function () {
  const notes = [note('a', { relatedIds: ['b'] }), note('b')];
  const graph = Network.buildGraph(notes, [], {});
  const issue = graph.diagnostics.consistencyIssues[0];
  assert.strictEqual(issue.kind, 'unverified_missing');
  assert.strictEqual(issue.scope, 'legacy');
  assert.strictEqual(issue.pairKey, 'a__b');
  assert.strictEqual(Object.prototype.hasOwnProperty.call(issue, 'relationId'), false);
  assert.strictEqual(issue.fromId, 'a');
  assert.strictEqual(issue.toId, 'b');
  assert.deepStrictEqual(issue.missingSides, ['b']);
  assert.deepStrictEqual(issue.presentSides, ['a']);
});

test('第六轮 G：结构异常、pending 与 unverifiedMissing 独立计数', function () {
  const notes = [note('a', { relatedIds: ['b', 'c'] }), note('b'), note('c')];
  const relations = [
    relation('a', 'b'),
    relation('a', 'c', { status: 'pending', source: 'ai' }),
    relation('a', 'a'),
    relation('a', 'missing_note')
  ];
  const graph = Network.buildGraph(notes, relations, {});
  assert.strictEqual(graph.diagnostics.consistency.unverifiedMissing, 1);
  assert.strictEqual(graph.diagnostics.consistency.confirmedOneSideMissing, 0);
  assert.strictEqual(graph.diagnostics.consistency.pendingInRelatedIds, 1);
  assert.strictEqual(graph.diagnostics.relations.self, 1);
  assert.strictEqual(graph.diagnostics.relations.dangling, 1);
  assert.strictEqual(graph.diagnostics.consistencyIssues.length, 2);
  assert.strictEqual(graph.diagnostics.issues.filter(function (item) {
    return item.kind === 'self_relation' || item.kind === 'dangling_relation';
  }).length, 2);
});

test('兼容别名：getter/setter 双向动态同步且不影响其他诊断字段', function () {
  const notes = [
    note('a', { relatedIds: ['b'] }),
    note('b', { relatedIds: ['a'] }),
    note('c', { relatedIds: ['d'] }),
    note('d'),
    note('e', { relatedIds: ['f'] }),
    note('f', { relatedIds: ['e'] }),
    note('g', { relatedIds: ['h'] }),
    note('h'),
    note('i', { relatedIds: ['j'] }),
    note('j'),
    note('k', { relatedIds: ['l'] }),
    note('l')
  ];
  const relations = [
    relation('a', 'b'),
    relation('c', 'd'),
    relation('i', 'j', { status: 'pending', source: 'ai' }),
    relation('k', 'l', { status: 'rejected', source: 'ai' })
  ];
  const before = JSON.stringify({ notes: notes, relations: relations });
  const consistency = Network.buildGraph(notes, relations, {}).diagnostics.consistency;
  assert.strictEqual(consistency.unverifiedMissing, 2);
  assert.strictEqual(consistency.uncertainDueToLimit, 2);
  const otherFields = {
    confirmedBothSides: consistency.confirmedBothSides,
    confirmedOneSideMissing: consistency.confirmedOneSideMissing,
    confirmedBothSidesMissing: consistency.confirmedBothSidesMissing,
    legacyBothSides: consistency.legacyBothSides,
    legacyOneSide: consistency.legacyOneSide,
    pendingInRelatedIds: consistency.pendingInRelatedIds,
    rejectedInRelatedIds: consistency.rejectedInRelatedIds
  };
  consistency.unverifiedMissing = 99;
  assert.strictEqual(consistency.uncertainDueToLimit, 99);
  consistency.uncertainDueToLimit = 77;
  assert.strictEqual(consistency.unverifiedMissing, 77);
  consistency.unverifiedMissing = 5;
  assert.strictEqual(consistency.uncertainDueToLimit, 5);
  consistency.uncertainDueToLimit = 6;
  assert.strictEqual(consistency.unverifiedMissing, 6);
  consistency.unverifiedMissing = 7;
  assert.strictEqual(consistency.uncertainDueToLimit, 7);
  assert.deepStrictEqual({
    confirmedBothSides: consistency.confirmedBothSides,
    confirmedOneSideMissing: consistency.confirmedOneSideMissing,
    confirmedBothSidesMissing: consistency.confirmedBothSidesMissing,
    legacyBothSides: consistency.legacyBothSides,
    legacyOneSide: consistency.legacyOneSide,
    pendingInRelatedIds: consistency.pendingInRelatedIds,
    rejectedInRelatedIds: consistency.rejectedInRelatedIds
  }, otherFields);
  assert.strictEqual(JSON.stringify({ notes: notes, relations: relations }), before);
});

test('兼容别名：JSON 序列化与 Object.keys 同时包含新旧字段', function () {
  const notes = [note('a', { relatedIds: ['b'] }), note('b')];
  const consistency = Network.buildGraph(notes, [relation('a', 'b')], {}).diagnostics.consistency;
  const keys = Object.keys(consistency);
  assert.ok(keys.indexOf('unverifiedMissing') > -1);
  assert.ok(keys.indexOf('uncertainDueToLimit') > -1);
  const descriptor = Object.getOwnPropertyDescriptor(consistency, 'uncertainDueToLimit');
  assert.strictEqual(descriptor.enumerable, true);
  assert.strictEqual(descriptor.configurable, true);
  assert.strictEqual(typeof descriptor.get, 'function');
  assert.strictEqual(typeof descriptor.set, 'function');
  const parsed = JSON.parse(JSON.stringify(consistency));
  assert.strictEqual(Object.prototype.hasOwnProperty.call(parsed, 'unverifiedMissing'), true);
  assert.strictEqual(Object.prototype.hasOwnProperty.call(parsed, 'uncertainDueToLimit'), true);
  assert.strictEqual(parsed.unverifiedMissing, 1);
  assert.strictEqual(parsed.uncertainDueToLimit, 1);
});

console.log('\nKnowledge network 7A tests: ' + passed + ' passed, ' + failed + ' failed, ' + (passed + failed) + ' total');
process.exit(failed ? 1 : 0);
