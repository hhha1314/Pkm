// PKM 7B-1：知识图谱纯布局模块测试（纯 Node，无 DOM、无存储、无浏览器依赖）
const assert = require('assert');
const Network = require('./network');
const NetworkUI = require('./network-ui');

let passed = 0;
let failed = 0;

function test(name, fn) {
  try {
    fn();
    passed += 1;
    console.log('PASS ' + name);
  } catch (e) {
    failed += 1;
    console.log('FAIL ' + name + ': ' + ((e && e.message) || e));
  }
}

function note(id, title) {
  return {
    id: id,
    title: title,
    categoryId: 'cognition',
    status: 'published',
    reviewStatus: 'needs_review',
    reviewDate: '2026-12-30',
    reviewCount: 0,
    createdAt: '2026-12-01T00:00:00.000Z',
    updatedAt: '2026-12-02T00:00:00.000Z',
    tags: [],
    relatedIds: []
  };
}

function relation(fromId, toId) {
  return {
    id: 'rel_' + fromId + '_' + toId,
    fromId: fromId,
    toId: toId,
    relationType: 'causal',
    description: '布局测试关系',
    source: 'manual',
    status: 'confirmed'
  };
}

function buildCenterGraph(oneHopCount, twoHopCount, maxNodes) {
  const notes = [note('center', '中心知识节点')];
  const relations = [];
  for (let i = 1; i <= oneHopCount; i += 1) {
    notes.push(note('a' + i, '一跳节点' + i));
    relations.push(relation('center', 'a' + i));
  }
  for (let i = 1; i <= twoHopCount; i += 1) {
    notes.push(note('b' + i, '两跳节点' + i));
    relations.push(relation('a1', 'b' + i));
  }
  return Network.buildGraph(notes, relations, {
    centerId: 'center',
    depth: 2,
    maxNodes: maxNodes || 32,
    maxEdges: 96
  });
}

function buildComponentsGraph(componentCount, componentSize) {
  const notes = [];
  const relations = [];
  for (let c = 0; c < componentCount; c += 1) {
    notes.push(note('c' + c, '组件' + c + '中心'));
    for (let i = 1; i < componentSize; i += 1) {
      const leafId = 'c' + c + 'l' + i;
      notes.push(note(leafId, '组件' + c + '叶' + i));
      relations.push(relation('c' + c, leafId));
    }
  }
  return Network.buildGraph(notes, relations, {
    maxNodes: 32,
    maxEdges: 96
  });
}

function buildIsolatedGraph(count) {
  const notes = [];
  for (let i = 0; i < count; i += 1) notes.push(note('i' + i, '孤立节点' + i));
  return Network.buildGraph(notes, [], {
    maxNodes: count,
    maxEdges: 96
  });
}

function layoutOf(graph, width, height) {
  return NetworkUI.layout(graph, { width: width || 360, height: height || 360 });
}

function radialDistance(node, layout) {
  return Math.hypot(node.x - layout.center.x, node.y - layout.center.y);
}

function finiteNode(node) {
  return isFinite(node.x) && isFinite(node.y) && isFinite(node.radius) &&
    isFinite(node.distance) && isFinite(node.degree);
}

function assertSafe(layout) {
  layout.nodes.forEach(function (node) {
    assert.ok(node.x - node.radius >= -1e-6, '节点左侧越界: ' + node.id);
    assert.ok(node.x + node.radius <= layout.width + 1e-6, '节点右侧越界: ' + node.id);
    assert.ok(node.y - node.radius >= -1e-6, '节点顶部越界: ' + node.id);
    assert.ok(node.y + node.radius <= layout.height + 1e-6, '节点底部越界: ' + node.id);
  });
}

function assertNoObviousOverlap(layout) {
  for (let i = 0; i < layout.nodes.length; i += 1) {
    for (let j = i + 1; j < layout.nodes.length; j += 1) {
      const a = layout.nodes[i];
      const b = layout.nodes[j];
      const distance = Math.hypot(a.x - b.x, a.y - b.y);
      const minimum = a.radius + b.radius;
      assert.ok(distance >= minimum, '节点明显重叠: ' + a.id + ' / ' + b.id + ' distance=' + distance);
    }
  }
}

function assertUniqueCoordinates(nodes) {
  const seen = Object.create(null);
  nodes.forEach(function (node) {
    const key = node.x.toFixed(6) + ',' + node.y.toFixed(6);
    assert.strictEqual(seen[key], undefined, '节点坐标重复: ' + node.id);
    seen[key] = true;
  });
}

function assertAllPlaced(layout) {
  assert.strictEqual(layout.status, 'ok');
  assert.strictEqual(layout.fits, true);
  layout.nodes.forEach(function (node) {
    assert.strictEqual(node.placed, true, '节点未放置: ' + node.id);
    assert.strictEqual(isFinite(node.x), true);
    assert.strictEqual(isFinite(node.y), true);
  });
  layout.edges.forEach(function (edge) {
    assert.strictEqual(edge.placed, true, '边未放置: ' + edge.id);
    assert.strictEqual(isFinite(edge.x1), true);
    assert.strictEqual(isFinite(edge.y1), true);
    assert.strictEqual(isFinite(edge.x2), true);
    assert.strictEqual(isFinite(edge.y2), true);
  });
}

function assertSuccessfulLayout(layout, expectedNodes, expectedEdges) {
  assertAllPlaced(layout);
  assert.strictEqual(layout.nodes.length, expectedNodes);
  assert.strictEqual(layout.edges.length, expectedEdges);
  assert.strictEqual(layout.nodeStats.layoutCount, expectedNodes);
  assert.strictEqual(layout.nodeStats.retainedCount, expectedNodes);
  assert.strictEqual(layout.edgeLayoutStats.layoutCount, expectedEdges);
  assert.strictEqual(layout.edgeLayoutStats.retainedCount, expectedEdges);
  assertSafe(layout);
  assertNoObviousOverlap(layout);
  assertUniqueCoordinates(layout.nodes);
}

function deepFreeze(value) {
  if (value && typeof value === 'object' && !Object.isFrozen(value)) {
    Object.freeze(value);
    Object.keys(value).forEach(function (key) { deepFreeze(value[key]); });
  }
  return value;
}

test('空图返回安全空布局', function () {
  const fromNull = NetworkUI.layout(null);
  const fromEmpty = NetworkUI.layout({ nodes: [], edges: [] });
  [fromNull, fromEmpty].forEach(function (layout) {
    assert.strictEqual(layout.width, 360);
    assert.strictEqual(layout.height, 360);
    assert.strictEqual(layout.nodes.length, 0);
    assert.strictEqual(layout.edges.length, 0);
    assert.strictEqual(layout.centerId, '');
    assert.strictEqual(layout.anchorId, '');
    assert.strictEqual(layout.isGlobal, true);
    assert.strictEqual(layout.availableCount, 0);
    assert.strictEqual(layout.truncated, false);
    assert.strictEqual(layout.edgeStats.availableCount, 0);
    assert.strictEqual(layout.edgeLayoutStats.layoutCount, 0);
    assert.strictEqual(isFinite(layout.center.x), true);
    assert.strictEqual(isFinite(layout.center.y), true);
  });
});

test('公开 API 为 PKMNetworkUI.layout 且独立于 7A', function () {
  assert.strictEqual(typeof NetworkUI.layout, 'function');
  assert.strictEqual(typeof Network.buildGraph, 'function');
  assert.strictEqual(typeof Network.diagnose, 'function');
  assert.strictEqual(Network.PKMNetworkUI, undefined);
});

test('空节点但带边时安全跳过悬空边', function () {
  const graph = {
    nodes: [],
    edges: [{ id: 'edge_1', fromId: 'a', toId: 'b' }]
  };
  const layout = NetworkUI.layout(graph);
  assert.strictEqual(layout.nodes.length, 0);
  assert.strictEqual(layout.edges.length, 0);
  assert.strictEqual(layout.edgeLayoutStats.inputCount, 1);
  assert.strictEqual(layout.edgeLayoutStats.skippedDangling, 1);
});

test('单节点布局位于中心且中心标记正确', function () {
  const graph = {
    centerId: 'only',
    nodes: [{ id: 'only', title: '只有一条知识', degree: 0, distance: 0 }],
    edges: []
  };
  const layout = layoutOf(graph, 343, 343);
  const node = layout.nodes[0];
  assert.strictEqual(layout.nodes.length, 1);
  assert.strictEqual(node.x, 171.5);
  assert.strictEqual(node.y, 171.5);
  assert.strictEqual(node.isCenter, true);
  assert.strictEqual(node.isAnchor, true);
  assert.strictEqual(node.labelVisible, true);
  assert.strictEqual(node.labelText, '只有一条知识');
  assert.strictEqual(node.title, '只有一条知识');
});

test('中心节点位于画布中心', function () {
  const graph = buildCenterGraph(3, 2, 16);
  const layout = layoutOf(graph, 360, 360);
  const center = layout.nodes.filter(function (node) { return node.isCenter; })[0];
  assert.ok(center);
  assert.strictEqual(center.id, 'center');
  assert.strictEqual(center.x, 180);
  assert.strictEqual(center.y, 180);
  assert.strictEqual(layout.centerId, 'center');
  assert.strictEqual(layout.anchorId, 'center');
  assert.strictEqual(layout.isGlobal, false);
});

test('一跳节点使用内环，两跳节点使用外环', function () {
  const graph = buildCenterGraph(3, 2, 16);
  const layout = layoutOf(graph, 360, 360);
  const oneHop = layout.nodes.filter(function (node) { return node.distance === 1; });
  const twoHop = layout.nodes.filter(function (node) { return node.distance === 2; });
  assert.strictEqual(oneHop.length, 3);
  assert.strictEqual(twoHop.length, 2);
  oneHop.forEach(function (node) {
    assert.ok(Math.abs(radialDistance(node, layout) - layout.ringRadii.inner) < 1e-6);
  });
  twoHop.forEach(function (node) {
    assert.ok(Math.abs(radialDistance(node, layout) - layout.ringRadii.outer) < 1e-6);
  });
  assert.ok(layout.ringRadii.outer > layout.ringRadii.inner);
});

test('同一环内节点按稳定顺序均匀分布', function () {
  const graph = buildCenterGraph(8, 0, 16);
  const layout = layoutOf(graph, 360, 360);
  const ring = layout.nodes.filter(function (node) { return node.distance === 1; });
  assert.strictEqual(ring.length, 8);
  const angles = ring.map(function (node) {
    return Math.atan2(node.y - layout.center.y, node.x - layout.center.x);
  }).sort(function (a, b) { return a - b; });
  const expected = Math.PI * 2 / ring.length;
  for (let i = 0; i < angles.length; i += 1) {
    const current = angles[i];
    const next = i === angles.length - 1 ? angles[0] + Math.PI * 2 : angles[i + 1];
    assert.ok(Math.abs((next - current) - expected) < 1e-6);
  }
});

test('相同输入重复运行得到完全一致的布局', function () {
  const graph = buildCenterGraph(8, 7, 16);
  const first = layoutOf(graph, 343, 343);
  const second = layoutOf(graph, 343, 343);
  assert.strictEqual(JSON.stringify(first.nodes), JSON.stringify(second.nodes));
  assert.strictEqual(JSON.stringify(first.edges), JSON.stringify(second.edges));
  assert.strictEqual(JSON.stringify(first.ringRadii), JSON.stringify(second.ringRadii));
});

test('节点输入顺序变化不改变稳定布局结果', function () {
  const graph = buildCenterGraph(8, 7, 16);
  const reversed = Object.assign({}, graph, { nodes: graph.nodes.slice().reverse() });
  const first = layoutOf(graph, 343, 343);
  const second = layoutOf(reversed, 343, 343);
  first.nodes.forEach(function (node) {
    const other = second.nodeMap[node.id];
    assert.ok(other);
    assert.strictEqual(other.x, node.x);
    assert.strictEqual(other.y, node.y);
    assert.strictEqual(other.radius, node.radius);
    assert.strictEqual(other.labelVisible, node.labelVisible);
    assert.strictEqual(other.labelText, node.labelText);
  });
});

test('支持自定义画布宽高', function () {
  const graph = buildCenterGraph(3, 2, 16);
  const layout = layoutOf(graph, 480, 300);
  assert.strictEqual(layout.width, 480);
  assert.strictEqual(layout.height, 300);
  assert.strictEqual(layout.center.x, 240);
  assert.strictEqual(layout.center.y, 150);
  assert.ok(layout.ringRadii.outer + layout.nodeRadius <= 150);
  assertSafe(layout);
});

test('非法画布尺寸回退默认值', function () {
  const graph = buildCenterGraph(3, 2, 16);
  const invalid = NetworkUI.layout(graph, { width: NaN, height: -1 });
  assert.strictEqual(invalid.width, 360);
  assert.strictEqual(invalid.height, 360);
  const zero = NetworkUI.layout(graph, { width: 0, height: 'bad' });
  assert.strictEqual(zero.width, 360);
  assert.strictEqual(zero.height, 360);
  const stringSizes = NetworkUI.layout(graph, { width: '343', height: '358' });
  assert.strictEqual(stringSizes.width, 343);
  assert.strictEqual(stringSizes.height, 358);
  const wrongTypes = NetworkUI.layout(graph, { width: false, height: {} });
  assert.strictEqual(wrongTypes.width, 360);
  assert.strictEqual(wrongTypes.height, 360);
});

test('标签策略：中心完整、普通截断、过密隐藏', function () {
  const graph = {
    centerId: 'c',
    nodes: [
      { id: 'c', title: '中心节点完整标题', degree: 1, distance: 0 },
      { id: 'n', title: '这是一个很长的普通节点标题', degree: 1, distance: 1 }
    ],
    edges: [{ id: 'e', fromId: 'c', toId: 'n' }]
  };
  const sparse = layoutOf(graph, 360, 360);
  const center = sparse.nodeMap.c;
  const ordinary = sparse.nodeMap.n;
  assert.strictEqual(center.labelVisible, true);
  assert.strictEqual(center.labelText, '中心节点完整标题');
  assert.strictEqual(center.title, '中心节点完整标题');
  assert.strictEqual(ordinary.labelVisible, true);
  assert.strictEqual(ordinary.labelTruncated, true);
  assert.strictEqual(ordinary.title, '这是一个很长的普通节点标题');
  assert.notStrictEqual(ordinary.labelText, ordinary.title);
  assert.ok(ordinary.labelText.indexOf('…') >= 0);
  const dense = layoutOf(buildCenterGraph(8, 7, 16), 343, 343);
  const visible = dense.nodes.filter(function (node) { return node.labelVisible; });
  assert.ok(visible.length < dense.nodes.length);
  assert.strictEqual(dense.nodeMap.center.labelVisible, true);
});

test('节点坐标均为有限值且不重复', function () {
  const layout = layoutOf(buildCenterGraph(15, 16, 32), 343, 343);
  assert.strictEqual(layout.nodes.length, 32);
  layout.nodes.forEach(function (node) {
    assert.strictEqual(finiteNode(node), true);
  });
  assertUniqueCoordinates(layout.nodes);
});

test('边端点与节点坐标一致且保留 7A 顺序', function () {
  const graph = buildCenterGraph(8, 7, 16);
  const layout = layoutOf(graph, 360, 360);
  assert.strictEqual(layout.edges.length, graph.edges.length);
  layout.edges.forEach(function (edge, index) {
    assert.strictEqual(edge.id, graph.edges[index].id);
    assert.strictEqual(edge.fromId, graph.edges[index].fromId);
    assert.strictEqual(edge.toId, graph.edges[index].toId);
    const from = layout.nodeMap[edge.fromId];
    const to = layout.nodeMap[edge.toId];
    assert.ok(from);
    assert.ok(to);
    assert.strictEqual(edge.x1, from.x);
    assert.strictEqual(edge.y1, from.y);
    assert.strictEqual(edge.x2, to.x);
    assert.strictEqual(edge.y2, to.y);
  });
});

test('悬空边和自环边不会生成布局边', function () {
  const graph = {
    nodes: [{ id: 'a' }, { id: 'b' }],
    edges: [
      { id: 'valid', fromId: 'a', toId: 'b' },
      { id: 'dangling', fromId: 'a', toId: 'missing' },
      { id: 'self', fromId: 'a', toId: 'a' }
    ]
  };
  const layout = NetworkUI.layout(graph);
  assert.strictEqual(layout.edges.length, 1);
  assert.strictEqual(layout.edges[0].id, 'valid');
  assert.strictEqual(layout.edgeLayoutStats.skippedDangling, 1);
  assert.strictEqual(layout.edgeLayoutStats.skippedInvalid, 1);
});

test('重复边只生成一条布局边', function () {
  const graph = {
    nodes: [{ id: 'a' }, { id: 'b' }],
    edges: [
      { id: 'one', fromId: 'a', toId: 'b', pairKey: 'inconsistent-one' },
      { id: 'two', fromId: 'b', toId: 'a', pairKey: 'inconsistent-two' }
    ]
  };
  const layout = NetworkUI.layout(graph);
  assert.strictEqual(layout.edges.length, 1);
  assert.strictEqual(layout.edgeLayoutStats.skippedDuplicate, 1);
  assert.strictEqual(layout.edgeLayoutStats.layoutCount, 1);
});

test('节点和边裁剪统计完整保留', function () {
  const notes = [];
  for (let i = 0; i < 5; i += 1) notes.push(note('n' + i, '知识' + i));
  const relations = [];
  for (let i = 0; i < 5; i += 1) {
    for (let j = i + 1; j < 5; j += 1) relations.push(relation('n' + i, 'n' + j));
  }
  const nodeGraph = Network.buildGraph(notes, relations, { maxNodes: 2 });
  const nodeLayout = layoutOf(nodeGraph, 360, 360);
  assert.strictEqual(nodeLayout.availableCount, 5);
  assert.strictEqual(nodeLayout.displayedCount, 2);
  assert.strictEqual(nodeLayout.truncatedCount, 3);
  assert.strictEqual(nodeLayout.truncated, true);
  assert.strictEqual(nodeLayout.nodeStats.layoutCount, 2);
  const edgeGraph = Network.buildGraph(notes, relations, { maxEdges: 1 });
  const edgeLayout = layoutOf(edgeGraph, 360, 360);
  assert.strictEqual(edgeLayout.edgeStats.availableCount, 10);
  assert.strictEqual(edgeLayout.edgeStats.displayedCount, 1);
  assert.strictEqual(edgeLayout.edgeStats.truncatedCount, 9);
  assert.strictEqual(edgeLayout.edgeStats.truncated, true);
  assert.strictEqual(edgeLayout.edgeLayoutStats.layoutCount, 1);
});

test('布局不修改输入 graph', function () {
  const graph = deepFreeze(buildCenterGraph(3, 2, 16));
  const before = JSON.stringify(graph);
  NetworkUI.layout(graph, { width: 343, height: 343 });
  assert.strictEqual(JSON.stringify(graph), before);
});

test('布局不修改输入 nodes', function () {
  const graph = buildCenterGraph(3, 2, 16);
  deepFreeze(graph.nodes);
  const before = JSON.stringify(graph.nodes);
  NetworkUI.layout(graph);
  assert.strictEqual(JSON.stringify(graph.nodes), before);
});

test('布局不修改输入 edges', function () {
  const graph = buildCenterGraph(3, 2, 16);
  deepFreeze(graph.edges);
  const before = JSON.stringify(graph.edges);
  NetworkUI.layout(graph);
  assert.strictEqual(JSON.stringify(graph.edges), before);
});

test('输出节点、边、nodeMap 与输入引用隔离', function () {
  const graph = buildCenterGraph(3, 2, 16);
  const layout = layoutOf(graph, 360, 360);
  assert.notStrictEqual(layout.nodes[0], graph.nodes[0]);
  assert.notStrictEqual(layout.edges[0], graph.edges[0]);
  assert.notStrictEqual(layout.nodeMap[graph.nodes[0].id], graph.nodes[0]);
  assert.notStrictEqual(layout.edgeStats, graph.edgeStats);
});

test('无有效中心时使用确定性锚点', function () {
  const graph = {
    centerId: 'missing-center',
    nodes: [
      { id: 'a', title: 'A', degree: 2, distance: 0 },
      { id: 'b', title: 'B', degree: 1, distance: 0 },
      { id: 'c', title: 'C', degree: 1, distance: 0 }
    ],
    edges: [
      { id: 'ab', fromId: 'a', toId: 'b' },
      { id: 'ac', fromId: 'a', toId: 'c' }
    ]
  };
  const layout = NetworkUI.layout(graph, { width: 360, height: 360 });
  assert.strictEqual(layout.centerId, '');
  assert.strictEqual(layout.anchorId, 'a');
  assert.strictEqual(layout.isGlobal, true);
  assert.strictEqual(layout.nodeMap.a.x, 180);
  assert.strictEqual(layout.nodeMap.a.y, 180);
  assert.strictEqual(layout.nodeMap.a.isAnchor, true);
  assert.strictEqual(layout.nodeMap.a.isCenter, false);
  assert.strictEqual(layout.nodeMap.b.distance, 1);
  assert.strictEqual(layout.nodeMap.c.distance, 1);
});

test('options.centerId 可作为无效图中心的回退中心', function () {
  const graph = {
    centerId: 'missing-center',
    nodes: [
      { id: 'a', title: 'A', degree: 1, distance: 1 },
      { id: 'b', title: 'B', degree: 1, distance: 1 }
    ],
    edges: [{ id: 'ab', fromId: 'a', toId: 'b' }]
  };
  const layout = NetworkUI.layout(graph, { width: 360, height: 360, centerId: 'b' });
  assert.strictEqual(layout.centerId, 'b');
  assert.strictEqual(layout.anchorId, 'b');
  assert.strictEqual(layout.isGlobal, false);
  assert.strictEqual(layout.nodeMap.b.x, 180);
  assert.strictEqual(layout.nodeMap.b.y, 180);
  assert.strictEqual(layout.nodeMap.b.isCenter, true);
  assert.strictEqual(layout.nodeMap.a.distance, 1);
});

test('不同图规模均可正常布局', function () {
  const cases = [
    { one: 0, two: 0, expected: 1 },
    { one: 8, two: 0, expected: 9 },
    { one: 8, two: 7, expected: 16 },
    { one: 15, two: 16, expected: 32 }
  ];
  cases.forEach(function (item) {
    const graph = buildCenterGraph(item.one, item.two, 32);
    const layout = layoutOf(graph, 360, 360);
    assert.strictEqual(layout.nodes.length, item.expected);
    layout.nodes.forEach(function (node) { assert.strictEqual(finiteNode(node), true); });
    assertUniqueCoordinates(layout.nodes);
    assertSafe(layout);
    assertNoObviousOverlap(layout);
  });
});

function assertTypicalWidth(width) {
  const graph = buildCenterGraph(8, 7, 16);
  const layout = layoutOf(graph, width, width);
  assert.strictEqual(layout.width, width);
  assert.strictEqual(layout.height, width);
  assert.strictEqual(layout.center.x, width / 2);
  assert.strictEqual(layout.center.y, width / 2);
  assert.strictEqual(layout.nodes.length, 16);
  assert.ok(layout.nodeRadius >= 16 && layout.nodeRadius <= 20);
  assert.strictEqual(layout.nodeMap.center.isCenter, true);
  assert.strictEqual(layout.nodeMap.center.labelVisible, true);
  const visible = layout.nodes.filter(function (node) { return node.labelVisible; });
  assert.ok(visible.length < layout.nodes.length);
  layout.nodes.forEach(function (node) { assert.strictEqual(finiteNode(node), true); });
  assertSafe(layout);
  assertNoObviousOverlap(layout);
  const oneHop = layout.nodes.filter(function (node) { return node.distance === 1; });
  oneHop.forEach(function (node) {
    assert.ok(Math.abs(radialDistance(node, layout) - layout.ringRadii.inner) < 1e-6);
  });
}

test('343px 宽度下布局安全且环层正确', function () { assertTypicalWidth(343); });
test('358px 宽度下布局安全且环层正确', function () { assertTypicalWidth(358); });
test('448px 宽度下布局安全且环层正确', function () { assertTypicalWidth(448); });

test('缺少字段的节点和异常边不会导致布局崩溃', function () {
  const graph = {
    nodes: [
      null,
      { id: '' },
      { id: 'a' },
      { id: 'b', title: null, degree: 'bad', distance: NaN }
    ],
    edges: [
      { id: 'ab', fromId: 'a', toId: 'b' },
      { id: 'missing', fromId: 'a', toId: 'missing' },
      null
    ]
  };
  const layout = NetworkUI.layout(graph);
  assert.strictEqual(layout.nodes.length, 2);
  assert.strictEqual(layout.nodeMap.a.title, '未命名知识');
  assert.strictEqual(layout.nodeMap.b.title, '未命名知识');
  assert.strictEqual(layout.nodeMap.b.degree, 0);
  assert.strictEqual(layout.edges.length, 1);
  assert.strictEqual(layout.nodeStats.skippedInvalid, 2);
  assert.strictEqual(layout.edgeLayoutStats.skippedDangling, 1);
  layout.nodes.forEach(function (node) { assert.strictEqual(finiteNode(node), true); });
});

function assertDenseCase(graph, width, expectedNodes, expectedEdges) {
  const layout = layoutOf(graph, width, width);
  assertSuccessfulLayout(layout, expectedNodes, expectedEdges);
  assert.ok(layout.nodeRadius >= 16, '节点半径不应降到不可用范围: ' + layout.nodeRadius);
  return layout;
}

test('343/358/448px：1 个中心 + 4 个一跳无重叠', function () {
  const graph = buildCenterGraph(4, 0, 32);
  [343, 358, 448].forEach(function (width) {
    const layout = assertDenseCase(graph, width, 5, 4);
    assert.strictEqual(layout.centerId, 'center');
    assert.strictEqual(layout.anchorId, 'center');
    assert.strictEqual(layout.nodeMap.center.x, width / 2);
    assert.strictEqual(layout.nodeMap.center.y, width / 2);
    assert.strictEqual(layout.rings.length, 1);
    assert.strictEqual(layout.rings[0].count, 4);
  });
});

test('343/358/448px：1 个中心 + 8 个一跳 + 7 个两跳无重叠', function () {
  const graph = buildCenterGraph(8, 7, 16);
  [343, 358, 448].forEach(function (width) {
    const layout = assertDenseCase(graph, width, 16, 15);
    assert.strictEqual(layout.nodeMap.center.x, width / 2);
    assert.strictEqual(layout.nodeMap.center.y, width / 2);
    assert.strictEqual(layout.rings.length, 2);
    assert.ok(layout.rings[0].distance === 1);
    assert.ok(layout.rings[layout.rings.length - 1].distance === 2);
    const oneHop = layout.nodes.filter(function (node) { return node.distance === 1; });
    const twoHop = layout.nodes.filter(function (node) { return node.distance === 2; });
    const maxOneHop = Math.max.apply(null, oneHop.map(function (node) { return radialDistance(node, layout); }));
    const minTwoHop = Math.min.apply(null, twoHop.map(function (node) { return radialDistance(node, layout); }));
    assert.ok(maxOneHop < minTwoHop);
  });
});

test('343/358/448px：1 个中心 + 15 个一跳无重叠', function () {
  const graph = buildCenterGraph(15, 0, 32);
  [343, 358, 448].forEach(function (width) {
    const layout = assertDenseCase(graph, width, 16, 15);
    assert.strictEqual(layout.nodeMap.center.x, width / 2);
    assert.strictEqual(layout.nodeMap.center.y, width / 2);
    assert.strictEqual(layout.nodes.filter(function (node) { return node.distance === 1; }).length, 15);
  });
});

test('343/358/448px：1 个中心 + 31 个一跳无重叠', function () {
  const graph = buildCenterGraph(31, 0, 32);
  [343, 358, 448].forEach(function (width) {
    const layout = assertDenseCase(graph, width, 32, 31);
    assert.strictEqual(layout.nodeMap.center.x, width / 2);
    assert.strictEqual(layout.nodeMap.center.y, width / 2);
    assert.strictEqual(layout.nodes.filter(function (node) { return node.distance === 1; }).length, 31);
    assert.ok(layout.rings.length >= 2);
    assert.strictEqual(layout.rings.reduce(function (sum, ring) { return sum + ring.count; }, 0), 31);
  });
});

test('343/358/448px：32 个节点集中在同一距离层无重叠', function () {
  const graph = buildCenterGraph(31, 0, 32);
  [343, 358, 448].forEach(function (width) {
    const layout = assertDenseCase(graph, width, 32, 31);
    const oneHop = layout.nodes.filter(function (node) { return node.distance === 1; });
    assert.strictEqual(oneHop.length, 31);
    assert.strictEqual(layout.nodes.filter(function (node) { return node.distance === 2; }).length, 0);
    assert.ok(layout.rings.every(function (ring) { return ring.distance === 1; }));
    assert.ok(layout.rings.length >= 2);
  });
});

test('343/358/448px：4 个互不连通的 8 节点子图无重叠', function () {
  const graph = buildComponentsGraph(4, 8);
  [343, 358, 448].forEach(function (width) {
    const layout = assertDenseCase(graph, width, 32, 28);
    assert.strictEqual(layout.isGlobal, true);
    assert.strictEqual(layout.centerId, '');
    assert.strictEqual(layout.layoutMode, 'components');
    assert.strictEqual(layout.components.length, 4);
    assert.strictEqual(layout.componentCount, 4);
    layout.components.forEach(function (component) {
      assert.strictEqual(component.size, 8);
      assert.strictEqual(component.nodeIds.length, 8);
      assert.ok(component.cell);
    });
    assert.strictEqual(new Set(layout.nodes.map(function (node) { return node.componentIndex; })).size, 4);
    layout.nodes.forEach(function (node) {
      assert.strictEqual(node.componentId !== null, true);
      assert.ok(node.componentIndex >= 0 && node.componentIndex < 4);
    });
  });
});

test('343/358/448px：32 个孤立节点无重叠', function () {
  const graph = buildIsolatedGraph(32);
  [343, 358, 448].forEach(function (width) {
    const layout = assertDenseCase(graph, width, 32, 0);
    assert.strictEqual(layout.isGlobal, true);
    assert.strictEqual(layout.layoutMode, 'components');
    assert.strictEqual(layout.components.length, 32);
    assert.strictEqual(layout.componentCount, 32);
    layout.components.forEach(function (component) {
      assert.strictEqual(component.size, 1);
      assert.strictEqual(component.cell.width, width / 6);
    });
    layout.nodes.forEach(function (node) {
      assert.strictEqual(node.componentDistance, 0);
    });
  });
});

test('多连通分量排序和坐标在输入节点顺序反转后保持稳定', function () {
  const graph = buildComponentsGraph(4, 8);
  const first = layoutOf(graph, 343, 343);
  const reversed = Object.assign({}, graph, { nodes: graph.nodes.slice().reverse() });
  const second = layoutOf(reversed, 343, 343);
  const repeated = layoutOf(reversed, 343, 343);
  assertSuccessfulLayout(first, 32, 28);
  assertSuccessfulLayout(second, 32, 28);
  assert.strictEqual(JSON.stringify(second.nodes), JSON.stringify(repeated.nodes));
  assert.strictEqual(
    JSON.stringify(first.components.map(function (component) { return component.id; })),
    JSON.stringify(second.components.map(function (component) { return component.id; }))
  );
  first.nodes.forEach(function (node) {
    const other = second.nodeMap[node.id];
    assert.ok(other);
    assert.strictEqual(other.x, node.x);
    assert.strictEqual(other.y, node.y);
    assert.strictEqual(other.componentId, node.componentId);
    assert.strictEqual(other.componentIndex, node.componentIndex);
  });
});

test('一跳整体比两跳更靠近中心（多环布局）', function () {
  const graph = buildCenterGraph(25, 6, 32);
  [343, 358, 448].forEach(function (width) {
    const layout = assertDenseCase(graph, width, 32, 31);
    const oneHop = layout.nodes.filter(function (node) { return node.distance === 1; });
    const twoHop = layout.nodes.filter(function (node) { return node.distance === 2; });
    assert.strictEqual(oneHop.length, 25);
    assert.strictEqual(twoHop.length, 6);
    assert.ok(layout.rings.length >= 3);
    const maxOneHop = Math.max.apply(null, oneHop.map(function (node) { return radialDistance(node, layout); }));
    const minTwoHop = Math.min.apply(null, twoHop.map(function (node) { return radialDistance(node, layout); }));
    assert.ok(maxOneHop < minTwoHop);
  });
});

test('容量不足时返回明确状态且不丢失节点和边', function () {
  const graph = buildCenterGraph(31, 0, 32);
  const layout = NetworkUI.layout(graph, { width: 120, height: 120 });
  assert.strictEqual(layout.status, 'capacity_exceeded');
  assert.strictEqual(layout.fits, false);
  assert.strictEqual(layout.capacityReason, 'radial_capacity');
  assert.strictEqual(layout.capacity.fits, false);
  assert.strictEqual(layout.nodes.length, 32);
  assert.strictEqual(layout.edges.length, 31);
  assert.strictEqual(layout.nodeStats.layoutCount, 0);
  assert.strictEqual(layout.nodeStats.retainedCount, 32);
  assert.ok(layout.nodeRadius >= layout.capacity.minNodeRadius);
  assert.strictEqual(layout.edgeLayoutStats.layoutCount, 0);
  assert.strictEqual(layout.edgeLayoutStats.retainedCount, 31);
  assert.strictEqual(layout.rings.length, 0);
  layout.nodes.forEach(function (node) {
    assert.strictEqual(node.placed, false);
    assert.strictEqual(node.x, null);
    assert.strictEqual(node.y, null);
  });
  layout.edges.forEach(function (edge) {
    assert.strictEqual(edge.placed, false);
    assert.strictEqual(edge.x1, null);
    assert.strictEqual(edge.x2, null);
  });
  assert.strictEqual(Object.keys(layout.nodeMap).length, 32);
});

test('全局图容量不足时返回明确状态且不丢失节点', function () {
  const graph = buildIsolatedGraph(32);
  const layout = NetworkUI.layout(graph, { width: 80, height: 80 });
  assert.strictEqual(layout.status, 'capacity_exceeded');
  assert.strictEqual(layout.fits, false);
  assert.strictEqual(layout.capacityReason, 'component_grid_capacity');
  assert.strictEqual(layout.capacity.fits, false);
  assert.strictEqual(layout.nodes.length, 32);
  assert.strictEqual(layout.components.length, 32);
  assert.strictEqual(layout.nodeStats.retainedCount, 32);
  assert.strictEqual(layout.nodeStats.layoutCount, 0);
  layout.nodes.forEach(function (node) {
    assert.strictEqual(node.placed, false);
    assert.strictEqual(node.x, null);
    assert.strictEqual(node.y, null);
  });
});

test('标签在 4/5/8/9 节点边界平滑且中心始终完整', function () {
  const expectedRingVisible = { 4: 4, 5: 3, 8: 4, 9: 3 };
  [4, 5, 8, 9].forEach(function (ringCount) {
    const layout = layoutOf(buildCenterGraph(ringCount, 0, 32), 360, 360);
    assert.strictEqual(layout.status, 'ok');
    const ordinary = layout.nodes.filter(function (node) { return node.id !== 'center'; });
    assert.strictEqual(ordinary.length, ringCount);
    assert.strictEqual(ordinary.filter(function (node) { return node.labelVisible; }).length, expectedRingVisible[ringCount]);
    assert.strictEqual(layout.nodeMap.center.labelVisible, true);
    assert.strictEqual(layout.nodeMap.center.labelText, '中心知识节点');
  });
  const expectedTotalVisible = { 4: 4, 5: 5, 8: 5, 9: 5 };
  [4, 5, 8, 9].forEach(function (total) {
    const layout = layoutOf(buildCenterGraph(total - 1, 0, 32), 360, 360);
    assert.strictEqual(layout.nodes.filter(function (node) { return node.labelVisible; }).length, expectedTotalVisible[total]);
    assert.strictEqual(layout.nodeMap.center.labelVisible, true);
  });
  const eight = layoutOf(buildCenterGraph(8, 0, 32), 360, 360);
  const nine = layoutOf(buildCenterGraph(9, 0, 32), 360, 360);
  assert.ok(eight.nodes.filter(function (node) { return node.labelVisible && node.id !== 'center'; }).length > 0);
  assert.ok(nine.nodes.filter(function (node) { return node.labelVisible && node.id !== 'center'; }).length > 0);
});

test('空标题、长标题、空格标题和复杂 emoji 安全', function () {
  const graph = {
    centerId: 'c',
    nodes: [
      { id: 'c', title: '', degree: 3, distance: 0 },
      { id: 'long', title: '这是一个非常非常长的普通节点标题', degree: 1, distance: 1 },
      { id: 'emoji', title: 'AB👨‍👩‍👧‍👦CDEFGHIJK', degree: 1, distance: 1 },
      { id: 'spaces', title: '  前后空格  ', degree: 1, distance: 1 }
    ],
    edges: [
      { id: 'e1', fromId: 'c', toId: 'long' },
      { id: 'e2', fromId: 'c', toId: 'emoji' },
      { id: 'e3', fromId: 'c', toId: 'spaces' }
    ]
  };
  const layout = layoutOf(graph, 360, 360);
  assert.strictEqual(layout.status, 'ok');
  assert.strictEqual(layout.nodeMap.c.title, '未命名知识');
  assert.strictEqual(layout.nodeMap.c.labelText, '未命名知识');
  assert.strictEqual(layout.nodeMap.c.labelVisible, true);
  assert.strictEqual(layout.nodeMap.long.title, '这是一个非常非常长的普通节点标题');
  assert.strictEqual(layout.nodeMap.long.labelTruncated, true);
  assert.ok(layout.nodeMap.long.labelText.indexOf('…') >= 0);
  assert.strictEqual(layout.nodeMap.spaces.title, '  前后空格  ');
  assert.strictEqual(layout.nodeMap.emoji.title, 'AB👨‍👩‍👧‍👦CDEFGHIJK');
  assert.ok(layout.nodeMap.emoji.labelText.indexOf('👨‍👩‍👧‍👦') >= 0);
  assert.ok(layout.nodeMap.emoji.labelTruncated);
  assert.strictEqual(/[\u200d]…$/.test(layout.nodeMap.emoji.labelText), false);
});

test('BFS 正确处理环、自环、重复边和不可达节点', function () {
  const graph = {
    nodes: [
      { id: 'a', title: 'A', degree: 3 },
      { id: 'b', title: 'B', degree: 2 },
      { id: 'c', title: 'C', degree: 2 },
      { id: 'd', title: 'D', degree: 0 }
    ],
    edges: [
      { id: 'ab1', fromId: 'a', toId: 'b' },
      { id: 'ab2', fromId: 'a', toId: 'b' },
      { id: 'bc', fromId: 'b', toId: 'c' },
      { id: 'ca', fromId: 'c', toId: 'a' },
      { id: 'aa', fromId: 'a', toId: 'a' },
      { id: 'missing', fromId: 'c', toId: 'missing' }
    ]
  };
  const layout = layoutOf(graph, 360, 360);
  assertSuccessfulLayout(layout, 4, 3);
  assert.strictEqual(layout.anchorId, 'a');
  assert.strictEqual(layout.nodeMap.a.distance, 0);
  assert.strictEqual(layout.nodeMap.b.distance, 1);
  assert.strictEqual(layout.nodeMap.c.distance, 1);
  assert.strictEqual(layout.nodeMap.d.distance, 2);
  assert.strictEqual(layout.components.length, 2);
  assert.strictEqual(layout.edgeLayoutStats.inputCount, 6);
  assert.strictEqual(layout.edgeLayoutStats.skippedInvalid, 1);
  assert.strictEqual(layout.edgeLayoutStats.skippedDangling, 1);
  assert.strictEqual(layout.edgeLayoutStats.skippedDuplicate, 1);
  assert.deepStrictEqual(
    layout.edges.map(function (edge) { return edge.sourceIndex; }),
    [0, 2, 3]
  );
});

test('边布局保留 pairKey、relationType、legacy 和 sourceIndex', function () {
  const notes = [note('a', 'A'), note('b', 'B'), note('c', 'C'), note('d', 'D')];
  notes[2].relatedIds = ['d'];
  const relations = [
    {
      id: 'rel_ab',
      fromId: 'a',
      toId: 'b',
      relationType: 'causal',
      description: '',
      source: 'manual',
      status: 'confirmed'
    }
  ];
  const graph = Network.buildGraph(notes, relations, { maxNodes: 32, maxEdges: 96 });
  const layout = layoutOf(graph, 360, 360);
  assertSuccessfulLayout(layout, 4, 2);
  assert.strictEqual(layout.edges.length, graph.edges.length);
  layout.edges.forEach(function (edge, index) {
    const sourceEdge = graph.edges[index];
    assert.strictEqual(edge.id, sourceEdge.id);
    assert.strictEqual(edge.fromId, sourceEdge.fromId);
    assert.strictEqual(edge.toId, sourceEdge.toId);
    assert.strictEqual(edge.pairKey, [edge.fromId, edge.toId].sort().join('__'));
    assert.strictEqual(edge.relationType, sourceEdge.relationType);
    assert.strictEqual(edge.legacy, sourceEdge.legacy);
    assert.strictEqual(edge.sourceIndex, index);
  });
  assert.ok(layout.edges.some(function (edge) { return edge.legacy === true; }));
  assert.ok(layout.edges.some(function (edge) { return edge.legacy === false; }));
});

test('7A 同一 pair 的重复 confirmed 关系不会在布局中重复成边', function () {
  const notes = [note('a', 'A'), note('b', 'B')];
  const relations = [
    {
      id: 'rel_ab_1',
      fromId: 'a',
      toId: 'b',
      relationType: 'causal',
      description: '',
      source: 'manual',
      status: 'confirmed'
    },
    {
      id: 'rel_ab_2',
      fromId: 'a',
      toId: 'b',
      relationType: 'similarity',
      description: '',
      source: 'manual',
      status: 'confirmed'
    }
  ];
  const graph = Network.buildGraph(notes, relations, { maxNodes: 32, maxEdges: 96 });
  const layout = layoutOf(graph, 360, 360);
  assert.strictEqual(graph.edges.length, 1);
  assertSuccessfulLayout(layout, 2, 1);
  assert.strictEqual(layout.edges[0].relationType, 'causal');
});

test('布局不修改输入统计对象', function () {
  const graph = buildCenterGraph(8, 7, 16);
  deepFreeze(graph.edgeStats);
  const beforeEdgeStats = JSON.stringify(graph.edgeStats);
  const beforeAvailable = graph.availableCount;
  const beforeTruncated = graph.truncated;
  const layout = layoutOf(graph, 343, 343);
  assert.strictEqual(JSON.stringify(graph.edgeStats), beforeEdgeStats);
  assert.strictEqual(graph.availableCount, beforeAvailable);
  assert.strictEqual(graph.truncated, beforeTruncated);
  assert.notStrictEqual(layout.edgeStats, graph.edgeStats);
});

test('输出节点、边与 nodeMap 全部引用隔离', function () {
  const graph = buildCenterGraph(8, 7, 16);
  const layout = layoutOf(graph, 360, 360);
  graph.nodes.forEach(function (node) {
    assert.notStrictEqual(layout.nodeMap[node.id], node);
  });
  graph.edges.forEach(function (edge, index) {
    assert.notStrictEqual(layout.edges[index], edge);
  });
  layout.edges.forEach(function (edge) {
    assert.notStrictEqual(edge, graph.edges[edge.sourceIndex]);
  });
});

test('布局跳过异常边不混入 7A 裁剪统计', function () {
  const graph = {
    nodes: [
      { id: 'a', title: 'A', degree: 1 },
      { id: 'b', title: 'B', degree: 1 }
    ],
    edges: [
      { id: 'valid', fromId: 'a', toId: 'b' },
      { id: 'dangling', fromId: 'a', toId: 'missing' }
    ],
    edgeStats: {
      availableCount: 5,
      displayedCount: 5,
      truncatedCount: 0,
      truncated: false
    }
  };
  const layout = layoutOf(graph, 360, 360);
  assert.strictEqual(layout.edgeStats.availableCount, 5);
  assert.strictEqual(layout.edgeStats.displayedCount, 5);
  assert.strictEqual(layout.edgeStats.truncatedCount, 0);
  assert.strictEqual(layout.edgeStats.truncated, false);
  assert.strictEqual(layout.edgeLayoutStats.layoutCount, 1);
  assert.strictEqual(layout.edgeLayoutStats.retainedCount, 1);
  assert.strictEqual(layout.edgeLayoutStats.skippedDangling, 1);
});

console.log('\nKnowledge network 7B layout tests: ' + passed + ' passed, ' + failed + ' failed, ' + (passed + failed) + ' total');
process.exit(failed ? 1 : 0);
