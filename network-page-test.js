// network-page-test.js —— 7B-2A 图谱页面壳层、脚本接入与导航守卫测试
const fs = require('fs');
const path = require('path');
const vm = require('vm');
const assert = require('assert');

const root = __dirname;
const appSource = fs.readFileSync(path.join(root, 'app.js'), 'utf8');
const networkSource = fs.readFileSync(path.join(root, 'network.js'), 'utf8');
const networkUISource = fs.readFileSync(path.join(root, 'network-ui.js'), 'utf8');
const indexSource = fs.readFileSync(path.join(root, 'index.html'), 'utf8');
const networkCSS = fs.readFileSync(path.join(root, 'network.css'), 'utf8');

function pad2(n) { return n < 10 ? '0' + n : String(n); }
function todayKey() {
  const d = new Date();
  return d.getFullYear() + '-' + pad2(d.getMonth() + 1) + '-' + pad2(d.getDate());
}

function baseNote(id, title, extra) {
  return Object.assign({
    id: id,
    title: title,
    categoryId: 'cognition',
    status: 'published',
    reviewStatus: 'needs_review',
    reviewDate: todayKey(),
    reviewCount: 0,
    createdAt: '2026-12-30T00:00:00.000Z',
    updatedAt: '2026-12-31T00:00:00.000Z',
    tags: [],
    sourceText: '',
    relatedIds: [],
    what: '内容',
    why: '',
    principle: '',
    relation: '',
    reflection: '',
    application: '',
    thought: ''
  }, extra || {});
}

function seed(store, notes, relations) {
  store.pkm_web_v1 = JSON.stringify({
    version: 1,
    notes: notes || [baseNote('n1', '知识 A'), baseNote('n2', '知识 B')],
    records: [],
    briefRecords: [],
    qaRecords: [],
    relations: relations || [],
    learning: [],
    settings: { dailyCount: 20 },
    dailyTask: null,
    seeded: false
  });
}

function relation(id, fromId, toId, extra) {
  return Object.assign({
    id: id,
    fromId: fromId,
    toId: toId,
    relationType: 'other',
    description: '',
    source: 'manual',
    status: 'confirmed',
    legacy: false
  }, extra || {});
}

function withRelated(notes, relations) {
  const related = Object.create(null);
  notes.forEach(function (note) { related[note.id] = []; });
  relations.forEach(function (item) {
    if (!item || item.status === 'pending' || item.status === 'rejected') return;
    if (!related[item.fromId] || !related[item.toId]) return;
    if (related[item.fromId].indexOf(item.toId) === -1) related[item.fromId].push(item.toId);
    if (related[item.toId].indexOf(item.fromId) === -1) related[item.toId].push(item.fromId);
  });
  return notes.map(function (note) {
    return Object.assign({}, note, { relatedIds: related[note.id].slice() });
  });
}

function makeNotes(count) {
  const notes = [baseNote('n1', '中心知识')];
  for (let i = 2; i <= count; i += 1) {
    notes.push(baseNote('n' + i, '关联知识' + (i - 1)));
  }
  return notes;
}

function makeMaxEdgeFixture() {
  const notes = makeNotes(16);
  const relations = [];
  for (let i = 2; i <= 16; i += 1) {
    relations.push(relation('r' + i, 'n1', 'n' + i));
  }
  let edgeId = 100;
  for (let i = 2; i <= 16 && relations.length < 25; i += 1) {
    for (let j = i + 1; j <= 16 && relations.length < 25; j += 1) {
      relations.push(relation('e' + edgeId, 'n' + i, 'n' + j));
      edgeId += 1;
    }
  }
  return { notes: withRelated(notes, relations), relations: relations };
}

function makeMaxNodeFixture() {
  const notes = makeNotes(17);
  const relations = [];
  for (let i = 2; i <= 17; i += 1) {
    relations.push(relation('r' + i, 'n1', 'n' + i));
  }
  return { notes: withRelated(notes, relations), relations: relations };
}

function makeSyntheticLayout() {
  const radius = 17.836;
  const center = {
    id: 'n1', x: 171.5, y: 171.5, radius: radius, distance: 0, degree: 1,
    title: '中心知识', labelVisible: true, labelText: '中心知识',
    isCenter: true, placed: true
  };
  const other = {
    id: 'n2', x: 280, y: 171.5, radius: radius, distance: 1, degree: 1,
    title: '关联知识1', labelVisible: true, labelText: '关联知识1',
    isCenter: false, placed: true
  };
  return {
    width: 343,
    height: 343,
    centerId: 'n1',
    isGlobal: false,
    status: 'ok',
    fits: true,
    nodes: [center, other],
    edges: [{
      id: 'r2', fromId: 'n1', toId: 'n2', pairKey: 'n1__n2',
      x1: center.x, y1: center.y, x2: other.x, y2: other.y,
      relationType: 'other', legacy: false, sourceIndex: 0, placed: true
    }]
  };
}

function countMatches(text, regex) {
  const matches = text.match(regex);
  return matches ? matches.length : 0;
}

function nodeCirclePositions(html) {
  const matches = html.match(/<circle class="network-node__circle"[^>]*cx="([^"]+)" cy="([^"]+)"/g) || [];
  return matches.join('|');
}

function parseLabelGeometry(html) {
  const labels = [];
  const regex = /<text class="([^"]*network-node__label[^"]*)" x="([^"]+)" y="([^"]+)" text-anchor="([^"]+)" data-label-width="([^"]+)"([^>]*)>([^<]*)<\/text>/g;
  let match = regex.exec(html);
  while (match) {
    const attrs = match[6] || '';
    const attr = function (name) {
      const found = attrs.match(new RegExp(' ' + name + '="([^"]*)"'));
      return found ? found[1] : null;
    };
    labels.push({
      className: match[1],
      x: Number(match[2]),
      y: Number(match[3]),
      anchor: match[4],
      width: Number(match[5]),
      layout: attr('data-label-layout'),
      hardHits: attr('data-label-hard-hits'),
      edgeHits: attr('data-label-edge-hits'),
      text: match[7]
    });
    match = regex.exec(html);
  }
  return labels;
}

function parseNodeGeometry(html) {
  const nodes = [];
  const regex = /<circle class="network-node__circle" cx="([^"]+)" cy="([^"]+)" r="([^"]+)"/g;
  let match = regex.exec(html);
  while (match) {
    nodes.push({ x: Number(match[1]), y: Number(match[2]), radius: Number(match[3]) });
    match = regex.exec(html);
  }
  return nodes;
}

function parseNodeIdGeometry(html) {
  const nodes = [];
  const regex = /<g class="(network-node[^"]*)" data-node-id="([^"]+)"[^>]*>[\s\S]*?<circle class="network-node__circle" cx="([^"]+)" cy="([^"]+)" r="([^"]+)"/g;
  let match = regex.exec(html);
  while (match) {
    nodes.push({
      className: match[1],
      id: match[2],
      x: Number(match[3]),
      y: Number(match[4]),
      radius: Number(match[5])
    });
    match = regex.exec(html);
  }
  return nodes;
}

function parseEdgeGeometry(html) {
  const edges = [];
  const regex = /<line class="network-edge[^"]*" x1="([^"]+)" y1="([^"]+)" x2="([^"]+)" y2="([^"]+)"/g;
  let match = regex.exec(html);
  while (match) {
    edges.push({
      x1: Number(match[1]), y1: Number(match[2]),
      x2: Number(match[3]), y2: Number(match[4])
    });
    match = regex.exec(html);
  }
  return edges;
}

function svgGeometryWidth(html) {
  const match = html.match(/<svg[^>]*viewBox="0 0 ([^"]+) ([^"]+)"/);
  return match ? Number(match[1]) : 0;
}

function labelGeometryBox(record) {
  let left = record.x;
  if (record.anchor === 'middle') left -= record.width / 2;
  else if (record.anchor === 'end') left -= record.width;
  return {
    left: left,
    right: left + record.width,
    top: record.y - 12,
    bottom: record.y + 4
  };
}

function testLabelStrokeBox(box) {
  return {
    left: box.left - 1.5,
    right: box.right + 1.5,
    top: box.top - 1.5,
    bottom: box.bottom + 1.5
  };
}

function testNodeStrokeBox(node) {
  let halfStroke = 1;
  if (node.className.indexOf('network-node--selected') >= 0) halfStroke = 1.5;
  else if (node.className.indexOf('network-node--center') >= 0) halfStroke = 1.25;
  return {
    left: node.x - node.radius - halfStroke,
    right: node.x + node.radius + halfStroke,
    top: node.y - node.radius - halfStroke,
    bottom: node.y + node.radius + halfStroke
  };
}

function testBoxesOverlap(left, right) {
  const width = Math.min(left.right, right.right) - Math.max(left.left, right.left);
  const height = Math.min(left.bottom, right.bottom) - Math.max(left.top, right.top);
  return width > 1 && height > 1;
}

function testBoxesOverlapStrict(left, right) {
  return left.left < right.right && left.right > right.left &&
    left.top < right.bottom && left.bottom > right.top;
}

function testSegmentIntersectsBox(segment, box) {
  let t0 = 0;
  let t1 = 1;
  const dx = segment.x2 - segment.x1;
  const dy = segment.y2 - segment.y1;
  const p = [-dx, dx, -dy, dy];
  const q = [
    segment.x1 - box.left,
    box.right - segment.x1,
    segment.y1 - box.top,
    box.bottom - segment.y1
  ];
  for (let i = 0; i < 4; i += 1) {
    if (Math.abs(p[i]) < 1e-9) {
      if (q[i] < 0) return false;
      continue;
    }
    const ratio = q[i] / p[i];
    if (p[i] < 0) {
      if (ratio > t1) return false;
      if (ratio > t0) t0 = ratio;
    } else {
      if (ratio < t0) return false;
      if (ratio < t1) t1 = ratio;
    }
  }
  return t0 <= t1;
}

function selectedLabelGeometry(html) {
  const labels = parseLabelGeometry(html);
  const selected = labels.filter(function (label) {
    return label.className.indexOf('network-node__label--selected') >= 0;
  })[0];
  if (!selected) return null;
  const box = labelGeometryBox(selected);
  const nodes = parseNodeIdGeometry(html);
  const edges = parseEdgeGeometry(html);
  const width = svgGeometryWidth(html);
  const labelBox = testLabelStrokeBox(box);
  let labelHits = 0;
  let nodeHits = 0;
  let edgeHits = 0;
  labels.forEach(function (label) {
    if (label === selected) return;
    if (testBoxesOverlap(labelBox, testLabelStrokeBox(labelGeometryBox(label)))) labelHits += 1;
  });
  nodes.forEach(function (node) {
    if (testBoxesOverlapStrict(labelBox, testNodeStrokeBox(node))) nodeHits += 1;
  });
  const padded = { left: box.left - 4, right: box.right + 4, top: box.top - 4, bottom: box.bottom + 4 };
  edges.forEach(function (edge) {
    if (testSegmentIntersectsBox(edge, padded)) edgeHits += 1;
  });
  return {
    selected: selected,
    labelHits: labelHits,
    nodeHits: nodeHits,
    edgeHits: edgeHits,
    inBounds: box.left >= 0 && box.top >= 0 && box.right <= width && box.bottom <= width
  };
}

function baseLabelMetrics(html, nodeId) {
  const labels = parseLabelGeometry(html);
  const selected = labels.filter(function (label) {
    return label.className.indexOf('network-node__label--selected') >= 0;
  })[0];
  if (!selected) return null;
  const nodesById = parseNodeIdGeometry(html);
  const center = nodesById.filter(function (node) { return node.id === 'n1'; })[0];
  const node = nodesById.filter(function (node) { return node.id === nodeId; })[0];
  if (!center || !node) return null;
  const width = svgGeometryWidth(html);
  const above = node.y > center.y + 0.001;
  const dx = node.x - center.x;
  let anchor = 'middle';
  if (dx < -width * 0.12) anchor = 'start';
  else if (dx > width * 0.12) anchor = 'end';
  const position = {
    x: node.x,
    y: above ? node.y - node.radius - 6 : node.y + node.radius + 12,
    anchor: anchor,
    width: selected.width
  };
  const box = labelGeometryBox(position);
  const edgeSegments = parseEdgeGeometry(html);
  const labelBox = testLabelStrokeBox(box);
  let labelHits = 0;
  let nodeHits = 0;
  let edgeHits = 0;
  labels.forEach(function (label) {
    if (label === selected) return;
    if (testBoxesOverlap(labelBox, testLabelStrokeBox(labelGeometryBox(label)))) labelHits += 1;
  });
  nodesById.forEach(function (item) {
    if (testBoxesOverlapStrict(labelBox, testNodeStrokeBox(item))) nodeHits += 1;
  });
  const padded = { left: box.left - 4, right: box.right + 4, top: box.top - 4, bottom: box.bottom + 4 };
  edgeSegments.forEach(function (edge) {
    if (testSegmentIntersectsBox(edge, padded)) edgeHits += 1;
  });
  return {
    labelHits: labelHits,
    nodeHits: nodeHits,
    edgeHits: edgeHits,
    inBounds: box.left >= 0 && box.top >= 0 && box.right <= width && box.bottom <= width
  };
}

function minimumCandidateEdge(html, nodeId) {
  const labels = parseLabelGeometry(html);
  const selected = labels.filter(function (label) {
    return label.className.indexOf('network-node__label--selected') >= 0;
  })[0];
  if (!selected) return null;
  const nodes = parseNodeIdGeometry(html);
  const center = nodes.filter(function (node) { return node.id === 'n1'; })[0];
  const node = nodes.filter(function (item) { return item.id === nodeId; })[0];
  if (!center || !node) return null;
  const width = svgGeometryWidth(html);
  const edges = parseEdgeGeometry(html);
  const otherLabels = labels.filter(function (label) { return label !== selected; });
  const labelBoxes = otherLabels.map(function (label) { return labelGeometryBox(label); });
  const nodeBoxes = nodes.map(function (item) {
    return testNodeStrokeBox(item);
  });
  const above = node.y > center.y + 0.001;
  const dx = node.x - center.x;
  let baseAnchor = 'middle';
  if (dx < -width * 0.12) baseAnchor = 'start';
  else if (dx > width * 0.12) baseAnchor = 'end';
  const base = {
    x: node.x,
    y: above ? node.y - node.radius - 6 : node.y + node.radius + 12,
    anchor: baseAnchor
  };
  const anchors = [base.anchor];
  ['start', 'middle', 'end'].forEach(function (anchor) {
    if (anchors.indexOf(anchor) === -1) anchors.push(anchor);
  });
  const offsets = [];
  for (let dx = -96; dx <= 96; dx += 6) {
    for (let dy = -96; dy <= 96; dy += 6) offsets.push([dx, dy]);
  }
  offsets.sort(function (left, right) {
    const leftDistance = left[0] * left[0] + left[1] * left[1];
    const rightDistance = right[0] * right[0] + right[1] * right[1];
    if (leftDistance !== rightDistance) return leftDistance - rightDistance;
    if (left[0] !== right[0]) return left[0] - right[0];
    return left[1] - right[1];
  });
  let best = null;
  let hardFreeCount = 0;
  offsets.forEach(function (offset) {
    anchors.forEach(function (anchor) {
      const position = {
        x: base.x + offset[0],
        y: base.y + offset[1],
        anchor: anchor,
        width: selected.width
      };
      const box = labelGeometryBox(position);
      if (box.left < 2 || box.top < 2 || box.right > width - 2 || box.bottom > width - 2) return;
      const labelBox = testLabelStrokeBox(box);
      if (labelBoxes.some(function (other) {
        return testBoxesOverlapStrict(labelBox, testLabelStrokeBox(other));
      })) return;
      if (nodeBoxes.some(function (other) {
        return testBoxesOverlapStrict(labelBox, other);
      })) return;
      hardFreeCount += 1;
      const padded = { left: box.left - 4, right: box.right + 4, top: box.top - 4, bottom: box.bottom + 4 };
      let edgeHits = 0;
      edges.forEach(function (edge) {
        if (testSegmentIntersectsBox(edge, padded)) edgeHits += 1;
      });
      if (!best || edgeHits < best.edgeHits) {
        best = {
          edgeHits: edgeHits,
          x: position.x,
          y: position.y,
          anchor: anchor,
          offset: offset
        };
      }
    });
  });
  return {
    minEdge: best ? best.edgeHits : Infinity,
    best: best,
    baseAnchor: baseAnchor,
    hardFreeCount: hardFreeCount
  };
}

function assertDenseLabelGeometry(mode, viewportWidth) {
  const fixture = denseLongLabelFixture(mode);
  const graph = createGraphRuntime({
    clientWidth: viewportWidth,
    stageWidth: viewportWidth - 32,
    notes: fixture.notes,
    relations: fixture.relations,
    labelMeasure: testLabelMeasure
  });
  graph.runtime.click('open-network', { id: 'n1' });
  let page = graph.runtime.html();
  assert.strictEqual(countMatches(page, /class="network-node__circle"/g), 16);
  assert.strictEqual(countMatches(page, /<line class="network-edge/g), 15);
  assert.ok(countMatches(page, /class="network-node__label/g) < 16);
  const initialPositions = nodeCirclePositions(page);
  let clearEdgeCount = 0;
  for (let i = 2; i <= 16; i += 1) {
    const nodeId = 'n' + i;
    graph.runtime.click('network-select-node', { nodeId: nodeId });
    page = graph.runtime.html();
    const geometry = selectedLabelGeometry(page);
    assert.ok(geometry, nodeId + ' 应有选中标签');
    assert.strictEqual(geometry.labelHits, 0, nodeId + ' 标签不应与其他标签碰撞');
    assert.strictEqual(geometry.nodeHits, 0, nodeId + ' 标签不应与节点碰撞');
    assert.ok(geometry.inBounds, nodeId + ' 标签应在画布内');
    assert.strictEqual(geometry.selected.layout, geometry.edgeHits > 0 ? 'edge' : 'clear', nodeId + ' 布局状态应与几何一致');
    assert.ok(geometry.selected.layout !== 'degraded', nodeId + ' 不应降级');
    assert.strictEqual(Number(geometry.selected.hardHits), 0);
    assert.strictEqual(Number(geometry.selected.edgeHits), geometry.edgeHits);
    const candidate = minimumCandidateEdge(page, nodeId);
    assert.ok(candidate, nodeId + ' 应有独立候选搜索');
    assert.strictEqual(geometry.edgeHits, candidate.minEdge, nodeId + ' 应达到独立候选最小值');
    if (mode === 'chinese') {
      assert.strictEqual(geometry.selected.width, 107, nodeId + ' 中文标签应使用 Canvas 测量宽度');
    }
    if (geometry.edgeHits === 0) clearEdgeCount += 1;
    assert.strictEqual(nodeCirclePositions(page), initialPositions, nodeId + ' 不应改变节点坐标');
    const base = baseLabelMetrics(page, nodeId);
    if (base && base.inBounds && base.labelHits === 0 && base.nodeHits === 0) {
      assert.ok(geometry.edgeHits <= base.edgeHits, nodeId + ' 关系边碰撞不应多于原始位置');
    }
  }
  assert.ok(clearEdgeCount > 0, '至少应有节点找到不与关系边相交的位置');
}

function svgOf(html) {
  const match = html.match(/<svg[\s\S]*?<\/svg>/);
  return match ? match[0] : '';
}

function createGraphRuntime(options) {
  options = options || {};
  const notes = options.notes || [baseNote('n1', '知识 A'), baseNote('n2', '知识 B')];
  const relations = options.relations || [relation('r1', 'n1', 'n2')];
  const runtime = createRuntime('actual', {
    notes: withRelated(notes, relations),
    relations: relations,
    clientWidth: options.clientWidth,
    stageWidth: options.stageWidth,
    noResizeObserver: options.noResizeObserver,
    labelMeasure: options.labelMeasure
  });
  const layoutCalls = [];
  const originalLayout = runtime.ctx.PKMNetworkUI.layout;
  runtime.ctx.PKMNetworkUI.layout = function (graph, layoutOptions) {
    layoutCalls.push({ width: layoutOptions.width, height: layoutOptions.height });
    return originalLayout.apply(this, arguments);
  };
  return { runtime: runtime, layoutCalls: layoutCalls };
}

function installSvgFailure(runtime) {
  const original = runtime.ctx.PKMNetworkUI.layout;
  runtime.ctx.PKMNetworkUI.layout = function (graph, layoutOptions) {
    const layout = original.apply(this, arguments);
    if (layout && Array.isArray(layout.nodes)) {
      layout.nodes.forEach(function (node) {
        if (node && String(node.id) === 'n2') {
          node.labelVisible = true;
          Object.defineProperty(node, 'labelText', {
            configurable: true,
            get: function () { throw new Error('injected svg label failure'); }
          });
        }
      });
    }
    return layout;
  };
  return function () {
    runtime.ctx.PKMNetworkUI.layout = original;
  };
}

function installDomainFailure(runtime) {
  const original = runtime.ctx.getDomain;
  runtime.ctx.getDomain = function () {
    throw new Error('injected domain failure');
  };
  return function () {
    runtime.ctx.getDomain = original;
  };
}

function installBuildMidFailure(runtime) {
  const original = runtime.ctx.PKMNetwork.buildGraph;
  runtime.ctx.PKMNetwork.buildGraph = function () {
    const graph = original.apply(this, arguments);
    if (graph && typeof graph === 'object') {
      Object.defineProperty(graph, 'diagnostics', {
        configurable: true,
        get: function () { throw new Error('injected diagnostics failure'); }
      });
    }
    return graph;
  };
  return function () {
    runtime.ctx.PKMNetwork.buildGraph = original;
  };
}

function activeObserverCount(runtime) {
  return runtime.resizeObservers.filter(function (observer) {
    return !observer.disconnected;
  }).length;
}

function twoEdgeFixture() {
  const notes = makeNotes(3);
  const relations = [
    relation('r1', 'n1', 'n2', { relationType: 'causal', description: '原因说明' }),
    relation('r2', 'n1', 'n3', { relationType: 'similarity', description: '相似说明' })
  ];
  return { notes: notes, relations: relations };
}

function scopeFixture() {
  return {
    notes: [
      baseNote('n1', '中心', { categoryId: 'cognition' }),
      baseNote('n2', '经济关联', { categoryId: 'economy' }),
      baseNote('n3', '认知关联', { categoryId: 'cognition' })
    ],
    relations: [
      relation('r1', 'n1', 'n2'),
      relation('r2', 'n1', 'n3')
    ]
  };
}

function chainFixture() {
  return {
    notes: [
      baseNote('n1', '中心', { categoryId: 'cognition' }),
      baseNote('n2', '一级关联', { categoryId: 'economy' }),
      baseNote('n3', '二级关联', { categoryId: 'cognition' })
    ],
    relations: [
      relation('r1', 'n1', 'n2'),
      relation('r2', 'n2', 'n3')
    ]
  };
}

function labelDensityFixture() {
  const notes = makeNotes(6);
  const relations = [];
  for (let i = 2; i <= 6; i += 1) {
    relations.push(relation('r' + i, 'n1', 'n' + i));
  }
  return { notes: withRelated(notes, relations), relations: relations };
}

function denseLongLabelFixture(mode) {
  const numbers = ['一', '二', '三', '四', '五', '六', '七', '八', '九', '十', '十一', '十二', '十三', '十四', '十五'];
  const notes = [];
  let centerTitle = '中心知识标题甲乙丙丁戊己';
  if (mode === 'mixed') centerTitle = 'Center中心LongTitle混合标题';
  if (mode === 'english') centerTitle = 'CenterKnowledgeNodeLongTitle';
  notes.push(baseNote('n1', centerTitle));
  for (let i = 2; i <= 16; i += 1) {
    let title = '知识节点' + numbers[i - 2] + '号长标题内容';
    if (mode === 'mixed') title = 'Node节点' + i + '长标题Mixed内容';
    if (mode === 'english') title = 'Note' + i + 'KnowledgeLongTitle';
    notes.push(baseNote('n' + i, title));
  }
  const relations = [];
  for (let i = 2; i <= 16; i += 1) {
    relations.push(relation('r' + i, 'n1', 'n' + i));
  }
  return { notes: withRelated(notes, relations), relations: relations };
}

function testLabelMeasure(text) {
  let width = 0;
  Array.from(String(text || '')).forEach(function (character) {
    const code = character.codePointAt(0) || 0;
    if (code >= 0x2E80) width += 11;
    else if (code >= 0x20 && code <= 0x7E) width += 7;
    else width += 11;
  });
  return width;
}

function recordBuildOptions(runtime) {
  const calls = [];
  const original = runtime.ctx.PKMNetwork.buildGraph;
  runtime.ctx.PKMNetwork.buildGraph = function (notes, relations, options) {
    calls.push(Object.assign({}, options || {}));
    return original.apply(this, arguments);
  };
  return calls;
}

function createRuntime(mode, options) {
  options = options || {};
  const store = {};
  seed(store, options.notes, options.relations);
  const listeners = {};
  const windowListeners = {};
  const resizeObservers = [];
  const stageEl = options.stageWidth !== undefined ? {
    clientWidth: options.stageWidth,
    getBoundingClientRect: function () {
      return { width: Number(this.clientWidth) };
    }
  } : null;
  const appEl = {
    clientWidth: options.clientWidth !== undefined ? options.clientWidth : 375,
    _html: '',
    set innerHTML(v) { this._html = v; },
    get innerHTML() { return this._html; },
    addEventListener: function (type, fn) {
      (listeners[type] = listeners[type] || []).push(fn);
    },
    querySelectorAll: function () { return []; }
  };
  const document = {
    getElementById: function (id) {
      if (id === 'app') return appEl;
      if (id === 'network-stage') return stageEl;
      return null;
    },
    createElement: function (tagName) {
      if (tagName === 'canvas' && typeof options.labelMeasure === 'function') {
        return {
          getContext: function () {
            return {
              font: '',
              measureText: function (text) {
                return { width: options.labelMeasure(String(text || '')) };
              }
            };
          }
        };
      }
      return {
        className: '',
        textContent: '',
        style: {},
        setAttribute: function () {},
        select: function () {}
      };
    },
    body: { appendChild: function () {}, removeChild: function () {} }
  };
  const window = {
    scrollTo: function () {},
    scrollY: 0,
    confirm: function () { return true; },
    addEventListener: function (type, fn) {
      (windowListeners[type] = windowListeners[type] || []).push(fn);
    },
    removeEventListener: function (type, fn) {
      const fnList = windowListeners[type] || [];
      const index = fnList.indexOf(fn);
      if (index >= 0) fnList.splice(index, 1);
    }
  };
  const localStorage = {
    getItem: function (key) {
      return Object.prototype.hasOwnProperty.call(store, key) ? store[key] : null;
    },
    setItem: function (key, value) { store[key] = String(value); },
    removeItem: function (key) { delete store[key]; }
  };
  const navigator = { clipboard: { writeText: function () { return Promise.resolve(); } } };
  function FakeResizeObserver(callback) {
    this.callback = callback;
    this.targets = [];
    this.disconnected = false;
    resizeObservers.push(this);
  }
  FakeResizeObserver.prototype.observe = function (target) {
    this.targets.push(target);
  };
  FakeResizeObserver.prototype.unobserve = function (target) {
    const index = this.targets.indexOf(target);
    if (index >= 0) this.targets.splice(index, 1);
  };
  FakeResizeObserver.prototype.disconnect = function () {
    this.disconnected = true;
    this.targets = [];
  };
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
  if (!options.noResizeObserver) ctx.ResizeObserver = FakeResizeObserver;
  ctx.globalThis = ctx;

  const scripts = [
    fs.readFileSync(path.join(root, 'taxonomy.js'), 'utf8'),
    fs.readFileSync(path.join(root, 'relationTypes.js'), 'utf8'),
    fs.readFileSync(path.join(root, 'storage.js'), 'utf8'),
    fs.readFileSync(path.join(root, 'questions.js'), 'utf8'),
    fs.readFileSync(path.join(root, 'doubao.js'), 'utf8')
  ];
  if (mode === 'actual') {
    scripts.push(networkSource, networkUISource);
  } else if (mode === 'missing') {
    // Intentionally do not define PKMNetwork or PKMNetworkUI.
  } else if (mode === 'bad-data-method') {
    scripts.push('globalThis.PKMNetwork = {}; globalThis.PKMNetworkUI = { layout: function () {} };');
  } else if (mode === 'bad-ui-method') {
    scripts.push('globalThis.PKMNetwork = { buildGraph: function () {} }; globalThis.PKMNetworkUI = {};');
  } else {
    throw new Error('unknown runtime mode: ' + mode);
  }
  scripts.push(appSource, 'globalThis.__TestDB = DB;');
  vm.runInNewContext(scripts.join('\n;\n'), ctx, { filename: 'pkm-web-network-page-bundle.js' });

  function click(action, dataset) {
    const el = { dataset: Object.assign({ action: action }, dataset || {}) };
    const target = {
      closest: function (sel) { return sel === '[data-action]' ? el : null; },
      classList: { contains: function () { return false; } }
    };
    (listeners.click || []).forEach(function (fn) { fn({ target: target }); });
  }

  function keydown(key, action, dataset) {
    const el = { dataset: Object.assign({ action: action }, dataset || {}) };
    const selector = '[data-action="' + action + '"]';
    const target = {
      closest: function (sel) {
        if (sel === '[data-action]') return el;
        if (sel && sel.indexOf(selector) >= 0) return el;
        return null;
      }
    };
    (listeners.keydown || []).forEach(function (fn) {
      fn({
        key: key,
        target: target,
        preventDefault: function () {}
      });
    });
  }

  function change(id, value) {
    const target = { id: id, value: value };
    (listeners.change || []).forEach(function (fn) {
      fn({ target: target });
    });
  }

  return {
    ctx: ctx,
    store: store,
    appEl: appEl,
    stageEl: stageEl,
    window: window,
    windowListeners: windowListeners,
    resizeObservers: resizeObservers,
    localStorage: localStorage,
    click: click,
    keydown: keydown,
    change: change,
    html: function () { return appEl.innerHTML; },
    triggerResize: function () {
      resizeObservers.slice().forEach(function (observer) {
        if (!observer.disconnected) observer.callback([]);
      });
    },
    triggerWindowResize: function () {
      (windowListeners.resize || []).slice().forEach(function (fn) {
        fn({ type: 'resize' });
      });
    }
  };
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

test('index.html 按顺序接入 network.js、network-ui.js、app.js 并加载 network.css', function () {
  const networkAt = indexSource.indexOf('src="network.js?v=1"');
  const networkUIAt = indexSource.indexOf('src="network-ui.js?v=1"');
  const appAt = indexSource.indexOf('src="app.js?v=20"');
  assert.ok(networkAt >= 0, '缺少 network.js');
  assert.ok(networkUIAt >= 0, '缺少 network-ui.js');
  assert.ok(appAt >= 0, '缺少 app.js?v=20');
  assert.ok(networkAt < networkUIAt, 'network.js 必须在 network-ui.js 之前');
  assert.ok(networkUIAt < appAt, '图谱模块必须在 app.js 之前');
  assert.ok(indexSource.indexOf('href="network.css?v=1"') >= 0, '缺少 network.css');
});

test('network.css 是页面作用域样式且不使用固定大画布', function () {
  assert.ok(networkCSS.indexOf('#view-network') >= 0, 'network.css 必须限定在 #view-network');
  assert.ok(networkCSS.indexOf('overflow-x: hidden') >= 0, '页面必须防止横向滚动');
  assert.ok(networkCSS.indexOf('.network-stage') >= 0, '缺少图谱 stage 样式');
  assert.ok(networkCSS.indexOf('aspect-ratio: 1 / 1') >= 0, '图谱 stage 应保持正方形');
  assert.ok(!/\b900px\b|\b700px\b/.test(networkCSS), '不得使用固定 900×700 画布');
});

test('模块正常加载时应用启动，中心图调用 buildGraph/layout 并渲染 SVG', function () {
  const notes = [baseNote('n1', '知识 A'), baseNote('n2', '知识 B')];
  const relations = [relation('r1', 'n1', 'n2')];
  const runtime = createRuntime('actual', {
    notes: withRelated(notes, relations),
    relations: relations
  });
  let buildCalls = 0;
  let layoutCalls = 0;
  let buildOptions = null;
  let layoutOptions = null;
  let loadCalls = 0;
  const originalBuild = runtime.ctx.PKMNetwork.buildGraph;
  const originalLayout = runtime.ctx.PKMNetworkUI.layout;
  const originalLoad = runtime.ctx.__TestDB.load;
  runtime.ctx.PKMNetwork.buildGraph = function (noteList, relationList, options) {
    buildCalls += 1;
    buildOptions = options;
    return originalBuild.apply(this, arguments);
  };
  runtime.ctx.PKMNetworkUI.layout = function (graph, options) {
    layoutCalls += 1;
    layoutOptions = options;
    return originalLayout.apply(this, arguments);
  };
  runtime.ctx.__TestDB.load = function () {
    loadCalls += 1;
    return originalLoad.apply(this, arguments);
  };
  const before = JSON.stringify(runtime.store);

  runtime.click('open-network', { id: 'n1' });
  const page = runtime.html();

  assert.ok(page.indexOf('id="view-network"') >= 0);
  assert.ok(page.indexOf('关联图谱') >= 0);
  assert.ok(page.indexOf('知识 A') >= 0);
  assert.ok(page.indexOf('<svg') >= 0, '正常图谱应渲染 SVG');
  assert.ok(page.indexOf('viewBox="0 0 343 343"') >= 0);
  assert.ok(page.indexOf('network-node--center') >= 0);
  assert.ok(page.indexOf('data-node-id="n1"') >= 0);
  assert.ok(page.indexOf('data-node-id="n2"') >= 0);
  assert.ok(page.indexOf('network-edge') >= 0);
  assert.ok(page.indexOf('图谱暂未接入') === -1);
  assert.ok(page.indexOf('class="tabbar"') === -1);
  assert.ok(page.indexOf('data-action="open-network"') === -1);
  assert.strictEqual(buildCalls, 1);
  assert.strictEqual(layoutCalls, 1);
  assert.strictEqual(loadCalls, 1);
  assert.strictEqual(buildOptions.centerId, 'n1');
  assert.strictEqual(buildOptions.depth, 1);
  assert.strictEqual(buildOptions.maxNodes, 16);
  assert.strictEqual(buildOptions.maxEdges, 24);
  assert.strictEqual(layoutOptions.width, 343);
  assert.strictEqual(layoutOptions.height, 343);
  assert.strictEqual(JSON.stringify(runtime.store), before);
});

test('network.js 不存在时应用仍启动，图谱页显示模块错误并可返回知识详情', function () {
  const runtime = createRuntime('missing');
  assert.ok(runtime.html().length > 0);
  runtime.click('open-note', { id: 'n1' });
  assert.ok(runtime.html().indexOf('id="view-note-detail"') >= 0);
  runtime.click('open-network', { id: 'n1' });
  const errorPage = runtime.html();
  assert.ok(errorPage.indexOf('图谱模块不可用') >= 0);
  assert.ok(errorPage.indexOf('PKMNetwork.buildGraph 不可用') >= 0);
  runtime.click('back');
  assert.ok(runtime.html().indexOf('id="view-note-detail"') >= 0);
});

test('PKMNetwork 对象存在但 buildGraph 缺失时显示错误而不崩溃', function () {
  const runtime = createRuntime('bad-data-method');
  runtime.click('open-network', { id: 'n1' });
  assert.ok(runtime.html().indexOf('PKMNetwork.buildGraph 不可用') >= 0);
});

test('PKMNetworkUI 对象存在但 layout 缺失时显示错误而不崩溃', function () {
  const runtime = createRuntime('bad-ui-method');
  runtime.click('open-network', { id: 'n1' });
  assert.ok(runtime.html().indexOf('PKMNetworkUI.layout 不可用') >= 0);
});

test('缺少知识 ID 时图谱页显示安全提示', function () {
  const runtime = createRuntime('actual');
  runtime.click('open-network');
  assert.ok(runtime.html().indexOf('缺少知识 ID') >= 0);
});

test('知识 ID 不存在时图谱页显示安全提示', function () {
  const runtime = createRuntime('actual');
  runtime.click('open-network', { id: 'not-exist' });
  assert.ok(runtime.html().indexOf('当前知识不存在') >= 0);
});

test('读取当前知识抛错时图谱页显示数据读取失败', function () {
  const runtime = createRuntime('actual');
  runtime.ctx.__TestDB.load = function () { throw new Error('read failed'); };
  runtime.click('open-network', { id: 'n1' });
  assert.ok(runtime.html().indexOf('图谱数据读取失败') >= 0);
});

test('从知识详情进入图谱再返回，来源路由和原有 back 行为保持不变', function () {
  const runtime = createRuntime('actual');
  runtime.click('open-note', { id: 'n1' });
  assert.ok(runtime.html().indexOf('id="view-note-detail"') >= 0);
  runtime.click('open-network', { id: 'n1' });
  assert.ok(runtime.html().indexOf('id="view-network"') >= 0);
  runtime.click('back');
  assert.ok(runtime.html().indexOf('id="view-note-detail"') >= 0);
  assert.ok(runtime.html().indexOf('知识 A') >= 0);
  runtime.click('back');
  assert.ok(runtime.html().indexOf('id="view-home"') >= 0);
});

test('知识详情页只有一个关系图入口，正确传递知识 ID 且保留原有关联知识入口', function () {
  const notes = [baseNote('n1', '知识 A'), baseNote('n2', '知识 B')];
  const relations = [relation('r1', 'n1', 'n2')];
  const runtime = createRuntime('actual', {
    notes: withRelated(notes, relations),
    relations: relations
  });
  assert.ok(runtime.html().indexOf('data-action="open-network"') === -1, '首页不应出现关系图入口');
  runtime.click('open-note', { id: 'n1' });
  const detail = runtime.html();
  assert.strictEqual(countMatches(detail, /data-action="open-network"/g), 1);
  assert.ok(detail.indexOf('data-action="open-network" data-id="n1"') >= 0);
  assert.ok(detail.indexOf('>关系图</button>') >= 0);
  assert.ok(detail.indexOf('data-action="open-relation-editor"') >= 0);
  assert.ok(detail.indexOf('+ 新增关联') >= 0);
  assert.ok(detail.indexOf('知识 B') >= 0, '原关联知识列表应保留');
  runtime.click('back');
  ['library', 'review', 'profile'].forEach(function (tab) {
    runtime.click('go-tab', { tab: tab });
    assert.ok(runtime.html().indexOf('data-action="open-network"') === -1, tab + ' 不应出现关系图入口');
  });
});

test('图谱页错误状态不写入 localStorage 或知识关系数据', function () {
  const runtime = createRuntime('actual');
  const before = JSON.stringify(runtime.store);
  runtime.click('open-network', { id: 'not-exist' });
  assert.ok(runtime.html().indexOf('当前知识不存在') >= 0);
  assert.strictEqual(JSON.stringify(runtime.store), before);
});

test('图谱固定一跳、最多16个节点和24条边，并显示7A裁剪统计', function () {
  const fixture = makeMaxEdgeFixture();
  const runtime = createRuntime('actual', fixture);
  let options = null;
  const originalBuild = runtime.ctx.PKMNetwork.buildGraph;
  runtime.ctx.PKMNetwork.buildGraph = function (notes, relations, opts) {
    options = opts;
    return originalBuild.apply(this, arguments);
  };
  runtime.click('open-network', { id: 'n1' });
  const page = runtime.html();
  assert.strictEqual(options.centerId, 'n1');
  assert.strictEqual(options.depth, 1);
  assert.strictEqual(options.maxNodes, 16);
  assert.strictEqual(options.maxEdges, 24);
  assert.strictEqual(countMatches(page, /data-node-id="/g), 16);
  assert.strictEqual(countMatches(page, /<line class="network-edge/g), 24);
  assert.ok(page.indexOf('节点 16 · 关系 24') >= 0);
  assert.ok(page.indexOf('关系边已按第一版上限显示：24 / 25') >= 0);
});

test('节点超过16个时按上限显示并提示节点裁剪', function () {
  const fixture = makeMaxNodeFixture();
  const runtime = createRuntime('actual', fixture);
  runtime.click('open-network', { id: 'n1' });
  const page = runtime.html();
  assert.strictEqual(countMatches(page, /data-node-id="/g), 16);
  assert.ok(page.indexOf('节点已按第一版上限显示：16 / 17') >= 0);
});

test('16节点24边在目标内容宽度下均生成一致viewBox的SVG', function () {
  const fixture = makeMaxEdgeFixture();
  [320, 343, 358, 375, 390, 448, 480].forEach(function (viewportWidth) {
    const runtime = createRuntime('actual', Object.assign({}, fixture, {
      clientWidth: viewportWidth
    }));
    runtime.click('open-network', { id: 'n1' });
    const page = runtime.html();
    const contentWidth = viewportWidth - 32;
    assert.ok(page.indexOf('<svg') >= 0, viewportWidth + ' 应生成 SVG');
    assert.ok(page.indexOf('viewBox="0 0 ' + contentWidth + ' ' + contentWidth + '"') >= 0);
    assert.strictEqual(countMatches(page, /data-node-id="/g), 16);
    assert.strictEqual(countMatches(page, /<line class="network-edge/g), 24);
    assert.ok(page.indexOf('NaN') === -1);
  });
});

test('pending和rejected关系不进入图谱', function () {
  const notes = [baseNote('n1', '中心'), baseNote('n2', '已确认'), baseNote('n3', '待确认'), baseNote('n4', '已拒绝')];
  const relations = [
    relation('r1', 'n1', 'n2'),
    relation('r2', 'n1', 'n3', { status: 'pending' }),
    relation('r3', 'n1', 'n4', { status: 'rejected' })
  ];
  const runtime = createRuntime('actual', {
    notes: withRelated(notes, relations),
    relations: relations
  });
  runtime.click('open-network', { id: 'n1' });
  const page = runtime.html();
  assert.ok(page.indexOf('data-node-id="n2"') >= 0);
  assert.ok(page.indexOf('data-node-id="n3"') === -1);
  assert.ok(page.indexOf('data-node-id="n4"') === -1);
  assert.strictEqual(countMatches(page, /<line class="network-edge/g), 1);
});

test('7A诊断独立提示且不自动补边或修复数据', function () {
  const notes = [baseNote('n1', '中心'), baseNote('n2', '关联')];
  const relations = [relation('r1', 'n1', 'n2'), null];
  const runtime = createRuntime('actual', { notes: notes, relations: relations });
  const before = JSON.stringify(runtime.store);
  runtime.click('open-network', { id: 'n1' });
  const page = runtime.html();
  assert.ok(page.indexOf('无法验证的镜像缺失') >= 0);
  assert.ok(page.indexOf('结构异常关系') >= 0);
  assert.strictEqual(countMatches(page, /<line class="network-edge/g), 1);
  assert.strictEqual(JSON.stringify(runtime.store), before);
});

test('buildGraph返回错误中心时显示数据异常，不回退全局图', function () {
  const runtime = createRuntime('actual');
  runtime.ctx.PKMNetwork.buildGraph = function () {
    return {
      centerId: '',
      nodes: [{ id: 'n1', title: '知识 A' }],
      edges: []
    };
  };
  runtime.click('open-network', { id: 'n1' });
  const page = runtime.html();
  assert.ok(page.indexOf('图谱中心数据异常') >= 0);
  assert.ok(page.indexOf('<svg') === -1);
});

test('buildGraph抛出异常时显示数据异常而不崩溃', function () {
  const runtime = createRuntime('actual');
  runtime.ctx.PKMNetwork.buildGraph = function () {
    throw new Error('build failed');
  };
  runtime.click('open-network', { id: 'n1' });
  const page = runtime.html();
  assert.ok(page.indexOf('图谱数据异常') >= 0);
  assert.ok(page.indexOf('<svg') === -1);
});

test('布局容量不足时不绘制SVG并明确显示容量提示', function () {
  const notes = [baseNote('n1', '知识 A'), baseNote('n2', '知识 B')];
  const relations = [relation('r1', 'n1', 'n2')];
  const runtime = createRuntime('actual', {
    notes: withRelated(notes, relations),
    relations: relations
  });
  runtime.ctx.PKMNetworkUI.layout = function () {
    return {
      centerId: 'n1',
      isGlobal: false,
      status: 'capacity_exceeded',
      fits: false,
      capacityReason: 'radial_capacity',
      width: 343,
      height: 343,
      nodes: [],
      edges: []
    };
  };
  runtime.click('open-network', { id: 'n1' });
  const page = runtime.html();
  assert.ok(page.indexOf('图谱容量不足') >= 0);
  assert.ok(page.indexOf('未绘制图谱') >= 0);
  assert.ok(page.indexOf('<svg') === -1);
  assert.ok(page.indexOf('当前知识暂无可展示') === -1);
});

test('layout抛出异常时显示布局异常而不崩溃', function () {
  const runtime = createRuntime('actual');
  runtime.ctx.PKMNetworkUI.layout = function () {
    throw new Error('layout failed');
  };
  runtime.click('open-network', { id: 'n1' });
  const page = runtime.html();
  assert.ok(page.indexOf('图谱布局异常') >= 0);
  assert.ok(page.indexOf('<svg') === -1);
});

test('布局中心不匹配时显示布局中心异常', function () {
  const runtime = createRuntime('actual');
  runtime.ctx.PKMNetworkUI.layout = function () {
    const layout = makeSyntheticLayout();
    layout.centerId = 'n2';
    return layout;
  };
  runtime.click('open-network', { id: 'n1' });
  assert.ok(runtime.html().indexOf('图谱布局中心异常') >= 0);
});

test('布局isGlobal为true时显示布局中心异常', function () {
  const runtime = createRuntime('actual');
  runtime.ctx.PKMNetworkUI.layout = function () {
    const layout = makeSyntheticLayout();
    layout.isGlobal = true;
    return layout;
  };
  runtime.click('open-network', { id: 'n1' });
  assert.ok(runtime.html().indexOf('图谱布局中心异常') >= 0);
});

test('布局尺寸与内容宽度不一致时显示布局尺寸异常', function () {
  const runtime = createRuntime('actual');
  runtime.ctx.PKMNetworkUI.layout = function () {
    const layout = makeSyntheticLayout();
    layout.width = 300;
    return layout;
  };
  runtime.click('open-network', { id: 'n1' });
  assert.ok(runtime.html().indexOf('图谱布局尺寸异常') >= 0);
});

test('中心节点坐标无效时显示错误，不绘制SVG', function () {
  const runtime = createRuntime('actual');
  runtime.ctx.PKMNetworkUI.layout = function () {
    const layout = makeSyntheticLayout();
    layout.nodes[0].x = NaN;
    return layout;
  };
  runtime.click('open-network', { id: 'n1' });
  const page = runtime.html();
  assert.ok(page.indexOf('图谱中心节点坐标无效') >= 0);
  assert.ok(page.indexOf('<svg') === -1);
});

test('中心节点缺失时显示错误，不绘制SVG', function () {
  const runtime = createRuntime('actual');
  runtime.ctx.PKMNetworkUI.layout = function () {
    const layout = makeSyntheticLayout();
    layout.nodes = [layout.nodes[1]];
    return layout;
  };
  runtime.click('open-network', { id: 'n1' });
  const page = runtime.html();
  assert.ok(page.indexOf('图谱中心节点缺失') >= 0);
  assert.ok(page.indexOf('<svg') === -1);
});

test('普通节点坐标无效时跳过该节点并提示，不输出NaN坐标', function () {
  const notes = [baseNote('n1', '知识 A'), baseNote('n2', '知识 B')];
  const relations = [relation('r1', 'n1', 'n2')];
  const runtime = createRuntime('actual', {
    notes: withRelated(notes, relations),
    relations: relations
  });
  runtime.ctx.PKMNetworkUI.layout = function () {
    const layout = makeSyntheticLayout();
    layout.nodes[1].x = NaN;
    return layout;
  };
  runtime.click('open-network', { id: 'n1' });
  const page = runtime.html();
  assert.ok(page.indexOf('<svg') >= 0);
  assert.ok(page.indexOf('data-node-id="n1"') >= 0);
  assert.ok(page.indexOf('data-node-id="n2"') === -1);
  assert.ok(page.indexOf('NaN') === -1);
  assert.ok(page.indexOf('无效节点') >= 0);
});

test('边sourceIndex越界时跳过该边并提示', function () {
  const notes = [baseNote('n1', '知识 A'), baseNote('n2', '知识 B')];
  const relations = [relation('r1', 'n1', 'n2')];
  const runtime = createRuntime('actual', {
    notes: withRelated(notes, relations),
    relations: relations
  });
  runtime.ctx.PKMNetworkUI.layout = function () {
    const layout = makeSyntheticLayout();
    layout.edges[0].sourceIndex = 99;
    return layout;
  };
  runtime.click('open-network', { id: 'n1' });
  const page = runtime.html();
  assert.strictEqual(countMatches(page, /<line class="network-edge/g), 0);
  assert.ok(page.indexOf('无效边') >= 0);
});

test('边坐标无效时跳过该边并提示，不输出NaN坐标', function () {
  const notes = [baseNote('n1', '知识 A'), baseNote('n2', '知识 B')];
  const relations = [relation('r1', 'n1', 'n2')];
  const runtime = createRuntime('actual', {
    notes: withRelated(notes, relations),
    relations: relations
  });
  runtime.ctx.PKMNetworkUI.layout = function () {
    const layout = makeSyntheticLayout();
    layout.edges[0].x1 = NaN;
    return layout;
  };
  runtime.click('open-network', { id: 'n1' });
  const page = runtime.html();
  assert.strictEqual(countMatches(page, /<line class="network-edge/g), 0);
  assert.ok(page.indexOf('NaN') === -1);
  assert.ok(page.indexOf('无效边') >= 0);
});

test('边端点不存在时跳过该边并提示', function () {
  const notes = [baseNote('n1', '知识 A'), baseNote('n2', '知识 B')];
  const relations = [relation('r1', 'n1', 'n2')];
  const runtime = createRuntime('actual', {
    notes: withRelated(notes, relations),
    relations: relations
  });
  runtime.ctx.PKMNetworkUI.layout = function () {
    const layout = makeSyntheticLayout();
    layout.edges[0].fromId = 'missing';
    return layout;
  };
  runtime.click('open-network', { id: 'n1' });
  const page = runtime.html();
  assert.strictEqual(countMatches(page, /<line class="network-edge/g), 0);
  assert.ok(page.indexOf('无效边') >= 0);
});

test('重复节点和重复边不会重复绘制', function () {
  const notes = [baseNote('n1', '知识 A'), baseNote('n2', '知识 B')];
  const relations = [relation('r1', 'n1', 'n2')];
  const runtime = createRuntime('actual', {
    notes: withRelated(notes, relations),
    relations: relations
  });
  runtime.ctx.PKMNetworkUI.layout = function () {
    const layout = makeSyntheticLayout();
    layout.nodes.push(Object.assign({}, layout.nodes[0]));
    layout.nodes.push(Object.assign({}, layout.nodes[1]));
    layout.edges.push(Object.assign({}, layout.edges[0]));
    return layout;
  };
  runtime.click('open-network', { id: 'n1' });
  const page = runtime.html();
  assert.strictEqual(countMatches(page, /data-node-id="/g), 2);
  assert.strictEqual(countMatches(page, /<line class="network-edge/g), 1);
  assert.ok(page.indexOf('重复节点') >= 0);
  assert.ok(page.indexOf('重复边') >= 0);
});

test('布局节点少于输入图节点时提示缺失，不修改图数据', function () {
  const notes = [baseNote('n1', '知识 A'), baseNote('n2', '知识 B')];
  const relations = [relation('r1', 'n1', 'n2')];
  const runtime = createRuntime('actual', {
    notes: withRelated(notes, relations),
    relations: relations
  });
  const before = JSON.stringify(runtime.store);
  runtime.ctx.PKMNetworkUI.layout = function () {
    const layout = makeSyntheticLayout();
    layout.nodes = [layout.nodes[0]];
    layout.edges = [];
    return layout;
  };
  runtime.click('open-network', { id: 'n1' });
  const page = runtime.html();
  assert.ok(page.indexOf('<svg') >= 0);
  assert.ok(page.indexOf('缺失节点') >= 0);
  assert.strictEqual(JSON.stringify(runtime.store), before);
});

test('空图数据不生成SVG并显示中心节点缺失', function () {
  const runtime = createRuntime('actual');
  runtime.ctx.PKMNetwork.buildGraph = function () {
    return { centerId: 'n1', nodes: [], edges: [] };
  };
  runtime.click('open-network', { id: 'n1' });
  const page = runtime.html();
  assert.ok(page.indexOf('图谱中心节点缺失') >= 0);
  assert.ok(page.indexOf('<svg') === -1);
});

test('无关联知识时仍显示中心节点和空提示', function () {
  const notes = [baseNote('n1', '知识 A'), baseNote('n2', '知识 B')];
  const runtime = createRuntime('actual', { notes: notes, relations: [] });
  runtime.click('open-network', { id: 'n1' });
  const page = runtime.html();
  assert.ok(page.indexOf('<svg') >= 0);
  assert.ok(page.indexOf('data-node-id="n1"') >= 0);
  assert.ok(page.indexOf('data-node-id="n2"') === -1);
  assert.ok(page.indexOf('当前知识暂无可展示的已确认关联知识') >= 0);
});

test('存在节点但没有有效边时仍渲染节点并提示', function () {
  const notes = [baseNote('n1', '知识 A'), baseNote('n2', '知识 B')];
  const relations = [relation('r1', 'n1', 'n2')];
  const runtime = createRuntime('actual', {
    notes: withRelated(notes, relations),
    relations: relations
  });
  runtime.ctx.PKMNetworkUI.layout = function () {
    const layout = makeSyntheticLayout();
    layout.edges = [];
    return layout;
  };
  runtime.click('open-network', { id: 'n1' });
  const page = runtime.html();
  assert.ok(page.indexOf('<svg') >= 0);
  assert.ok(page.indexOf('图谱包含节点，但没有可绘制的有效关系边') >= 0);
  assert.strictEqual(countMatches(page, /<line class="network-edge/g), 0);
});

test('legacy confirmed关系使用虚线样式', function () {
  const notes = [
    baseNote('n1', '知识 A', { relatedIds: ['n2'] }),
    baseNote('n2', '知识 B', { relatedIds: ['n1'] })
  ];
  const runtime = createRuntime('actual', { notes: notes, relations: [] });
  runtime.click('open-network', { id: 'n1' });
  const page = runtime.html();
  assert.ok(page.indexOf('network-edge--legacy') >= 0);
  assert.strictEqual(countMatches(page, /<line class="network-edge/g), 1);
});

test('中心节点短标题截断，完整标题保留在上方知识卡片', function () {
  const notes = [
    baseNote('n1', 'ABCDEFGHIJKLMNOP'),
    baseNote('n2', '1234567890')
  ];
  const relations = [relation('r1', 'n1', 'n2')];
  const runtime = createRuntime('actual', {
    notes: withRelated(notes, relations),
    relations: relations
  });
  runtime.click('open-network', { id: 'n1' });
  const page = runtime.html();
  assert.ok(page.indexOf('ABCDEFGHIJKLMNOP') >= 0);
  assert.ok(page.indexOf('ABCDEFGHIJKL…') >= 0);
  assert.ok(page.indexOf('12345678…') >= 0);
});

test('SVG标题和属性中的动态文本经过转义', function () {
  const notes = [
    baseNote('n1', '<img src=x onerror=alert(1)>'),
    baseNote('n2', '关联')
  ];
  const relations = [relation('r1', 'n1', 'n2')];
  const runtime = createRuntime('actual', {
    notes: withRelated(notes, relations),
    relations: relations
  });
  runtime.click('open-network', { id: 'n1' });
  const page = runtime.html();
  assert.ok(page.indexOf('<img') === -1);
  assert.ok(page.indexOf('&lt;img') >= 0);
});

test('SVG图层顺序为边、节点、标签', function () {
  const notes = [baseNote('n1', '知识 A'), baseNote('n2', '知识 B')];
  const relations = [relation('r1', 'n1', 'n2')];
  const runtime = createRuntime('actual', {
    notes: withRelated(notes, relations),
    relations: relations
  });
  runtime.click('open-network', { id: 'n1' });
  const page = runtime.html();
  const edgeAt = page.indexOf('network-edges');
  const nodeAt = page.indexOf('network-nodes');
  const labelAt = page.indexOf('network-labels');
  assert.ok(edgeAt >= 0 && nodeAt > edgeAt && labelAt > nodeAt);
});

test('无法读取 app.clientWidth 时使用360回退宽度并保持layout与viewBox一致', function () {
  const runtime = createRuntime('actual', { clientWidth: 0 });
  let options = null;
  const originalLayout = runtime.ctx.PKMNetworkUI.layout;
  runtime.ctx.PKMNetworkUI.layout = function (graph, opts) {
    options = opts;
    return originalLayout.apply(this, arguments);
  };
  runtime.click('open-network', { id: 'n1' });
  const page = runtime.html();
  assert.strictEqual(options.width, 360);
  assert.strictEqual(options.height, 360);
  assert.ok(page.indexOf('viewBox="0 0 360 360"') >= 0);
});

test('同一输入重复渲染的图谱SVG保持一致', function () {
  const notes = [baseNote('n1', '知识 A'), baseNote('n2', '知识 B')];
  const relations = [relation('r1', 'n1', 'n2')];
  const runtime = createRuntime('actual', {
    notes: withRelated(notes, relations),
    relations: relations
  });
  runtime.click('open-network', { id: 'n1' });
  const first = svgOf(runtime.html());
  runtime.click('back');
  runtime.click('open-network', { id: 'n1' });
  const second = svgOf(runtime.html());
  assert.ok(first.length > 0);
  assert.strictEqual(second, first);
});

test('图谱渲染不调用DB.save或localStorage写入，且notes、relations、relatedIds不变', function () {
  const notes = [baseNote('n1', '知识 A'), baseNote('n2', '知识 B')];
  const relations = [relation('r1', 'n1', 'n2')];
  const runtime = createRuntime('actual', {
    notes: withRelated(notes, relations),
    relations: relations
  });
  const before = JSON.stringify(runtime.store);
  let saveCalls = 0;
  let setCalls = 0;
  const originalSave = runtime.ctx.__TestDB.save;
  const originalSet = runtime.localStorage.setItem;
  runtime.ctx.__TestDB.save = function () {
    saveCalls += 1;
    return originalSave.apply(this, arguments);
  };
  runtime.localStorage.setItem = function () {
    setCalls += 1;
    return originalSet.apply(this, arguments);
  };
  runtime.click('open-network', { id: 'n1' });
  assert.ok(runtime.html().indexOf('<svg') >= 0);
  assert.strictEqual(saveCalls, 0);
  assert.strictEqual(setCalls, 0);
  assert.strictEqual(JSON.stringify(runtime.store), before);
});

test('7B-2B-R 初始容器465时按433内容宽度布局，stage为433时viewBox为433', function () {
  const graph = createGraphRuntime({ clientWidth: 465, stageWidth: 433 });
  graph.runtime.click('open-network', { id: 'n1' });
  const page = graph.runtime.html();
  assert.ok(page.indexOf('id="network-stage"') >= 0);
  assert.strictEqual(graph.runtime.stageEl.clientWidth, 433);
  assert.ok(page.indexOf('viewBox="0 0 433 433"') >= 0);
  assert.deepStrictEqual(graph.layoutCalls.map(function (item) { return item.width; }), [433]);
});

test('7B-2B-R 滚动条消失后stage变为448并重新布局为448', function () {
  const graph = createGraphRuntime({ clientWidth: 465, stageWidth: 433 });
  graph.runtime.click('open-network', { id: 'n1' });
  graph.runtime.appEl.clientWidth = 480;
  graph.runtime.stageEl.clientWidth = 448;
  graph.runtime.triggerResize();
  const page = graph.runtime.html();
  assert.strictEqual(graph.runtime.stageEl.clientWidth, 448);
  assert.ok(page.indexOf('viewBox="0 0 448 448"') >= 0);
  assert.deepStrictEqual(graph.layoutCalls.map(function (item) { return item.width; }), [433, 448]);
});

test('7B-2B-R 尺寸变化后viewBox从433更新为448', function () {
  const graph = createGraphRuntime({ clientWidth: 465, stageWidth: 433 });
  graph.runtime.click('open-network', { id: 'n1' });
  assert.ok(graph.runtime.html().indexOf('viewBox="0 0 433 433"') >= 0);
  graph.runtime.appEl.clientWidth = 480;
  graph.runtime.stageEl.clientWidth = 448;
  graph.runtime.triggerResize();
  const page = graph.runtime.html();
  assert.ok(page.indexOf('viewBox="0 0 433 433"') === -1);
  assert.ok(page.indexOf('viewBox="0 0 448 448"') >= 0);
});

test('7B-2B-R layout输入宽度和高度与最终stage实际宽度一致', function () {
  const graph = createGraphRuntime({ clientWidth: 465, stageWidth: 433 });
  graph.runtime.click('open-network', { id: 'n1' });
  graph.runtime.appEl.clientWidth = 480;
  graph.runtime.stageEl.clientWidth = 448;
  graph.runtime.triggerResize();
  const last = graph.layoutCalls[graph.layoutCalls.length - 1];
  assert.strictEqual(last.width, graph.runtime.stageEl.clientWidth);
  assert.strictEqual(last.height, graph.runtime.stageEl.clientWidth);
});

test('7B-2B-R 连续尺寸变化不会重复创建ResizeObserver', function () {
  const graph = createGraphRuntime({ clientWidth: 465, stageWidth: 433 });
  graph.runtime.click('open-network', { id: 'n1' });
  assert.strictEqual(graph.runtime.resizeObservers.length, 1);
  graph.runtime.appEl.clientWidth = 480;
  graph.runtime.stageEl.clientWidth = 448;
  graph.runtime.triggerResize();
  graph.runtime.triggerResize();
  graph.runtime.appEl.clientWidth = 480;
  graph.runtime.stageEl.clientWidth = 448;
  graph.runtime.triggerResize();
  assert.strictEqual(graph.runtime.resizeObservers.length, 1);
  assert.strictEqual(graph.runtime.resizeObservers[0].targets[0], graph.runtime.appEl);
});

test('7B-2B-R 离开图谱页后ResizeObserver被断开', function () {
  const graph = createGraphRuntime({ clientWidth: 465, stageWidth: 433 });
  graph.runtime.click('open-note', { id: 'n1' });
  graph.runtime.click('open-network', { id: 'n1' });
  assert.strictEqual(graph.runtime.resizeObservers.length, 1);
  graph.runtime.click('back');
  assert.ok(graph.runtime.html().indexOf('id="view-note-detail"') >= 0);
  assert.strictEqual(graph.runtime.resizeObservers[0].disconnected, true);
  assert.strictEqual(graph.runtime.resizeObservers[0].targets.length, 0);
  assert.strictEqual((graph.runtime.windowListeners.resize || []).length, 0);
});

test('7B-2B-R 相同尺寸触发不会重复进行无意义布局', function () {
  const graph = createGraphRuntime({ clientWidth: 465, stageWidth: 433 });
  graph.runtime.click('open-network', { id: 'n1' });
  assert.strictEqual(graph.layoutCalls.length, 1);
  graph.runtime.triggerResize();
  graph.runtime.triggerResize();
  assert.strictEqual(graph.layoutCalls.length, 1);
});

test('7B-2B-R 尺寸变化后中心节点和中心标题保持不变', function () {
  const graph = createGraphRuntime({ clientWidth: 465, stageWidth: 433 });
  graph.runtime.click('open-network', { id: 'n1' });
  graph.runtime.appEl.clientWidth = 480;
  graph.runtime.stageEl.clientWidth = 448;
  graph.runtime.triggerResize();
  const page = graph.runtime.html();
  assert.strictEqual(countMatches(page, /network-node--center/g), 1);
  assert.ok(page.indexOf('data-node-id="n1"') >= 0);
  assert.ok(page.indexOf('>知识 A<') >= 0);
});

test('7B-2B-R 尺寸变化后节点数和边数保持不变', function () {
  const graph = createGraphRuntime({ clientWidth: 465, stageWidth: 433 });
  graph.runtime.click('open-network', { id: 'n1' });
  const before = graph.runtime.html();
  const nodesBefore = countMatches(before, /network-node__circle/g);
  const edgesBefore = countMatches(before, /<line class="network-edge/g);
  graph.runtime.appEl.clientWidth = 480;
  graph.runtime.stageEl.clientWidth = 448;
  graph.runtime.triggerResize();
  const after = graph.runtime.html();
  assert.strictEqual(countMatches(after, /network-node__circle/g), nodesBefore);
  assert.strictEqual(countMatches(after, /<line class="network-edge/g), edgesBefore);
});

test('7B-2B-R 重新布局后坐标不包含NaN或Infinity', function () {
  const graph = createGraphRuntime({ clientWidth: 465, stageWidth: 433 });
  graph.runtime.click('open-network', { id: 'n1' });
  graph.runtime.appEl.clientWidth = 480;
  graph.runtime.stageEl.clientWidth = 448;
  graph.runtime.triggerResize();
  const page = graph.runtime.html();
  assert.ok(page.indexOf('NaN') === -1);
  assert.ok(page.indexOf('Infinity') === -1);
  assert.ok(page.indexOf('viewBox="0 0 448 448"') >= 0);
});

test('7B-2B-R ResizeObserver缺失时使用window resize安全降级', function () {
  const graph = createGraphRuntime({
    clientWidth: 465,
    stageWidth: 433,
    noResizeObserver: true
  });
  graph.runtime.click('open-network', { id: 'n1' });
  assert.strictEqual(graph.runtime.resizeObservers.length, 0);
  assert.strictEqual((graph.runtime.windowListeners.resize || []).length, 1);
  assert.ok(graph.runtime.html().indexOf('viewBox="0 0 433 433"') >= 0);
  graph.runtime.appEl.clientWidth = 480;
  graph.runtime.stageEl.clientWidth = 448;
  graph.runtime.triggerWindowResize();
  assert.ok(graph.runtime.html().indexOf('viewBox="0 0 448 448"') >= 0);
  graph.runtime.click('back');
  assert.strictEqual((graph.runtime.windowListeners.resize || []).length, 0);
});

test('7B-2B-R 重新布局抛错时显示布局异常错误页且不崩溃', function () {
  const graph = createGraphRuntime({ clientWidth: 465, stageWidth: 433 });
  graph.runtime.click('open-network', { id: 'n1' });
  graph.runtime.ctx.PKMNetworkUI.layout = function () {
    throw new Error('layout boom');
  };
  graph.runtime.appEl.clientWidth = 480;
  graph.runtime.stageEl.clientWidth = 448;
  graph.runtime.triggerResize();
  const page = graph.runtime.html();
  assert.ok(page.indexOf('图谱布局异常') >= 0);
  assert.ok(page.indexOf('<svg') === -1);
  assert.strictEqual(graph.runtime.resizeObservers[0].disconnected, true);
});

test('7B-2B-R 挂载后立即读取最终stage宽度并同步布局', function () {
  const graph = createGraphRuntime({ clientWidth: 465, stageWidth: 448 });
  graph.runtime.click('open-network', { id: 'n1' });
  assert.deepStrictEqual(
    graph.layoutCalls.map(function (item) { return item.width; }),
    [433, 448]
  );
  assert.ok(graph.runtime.html().indexOf('viewBox="0 0 448 448"') >= 0);
  assert.strictEqual(graph.runtime.resizeObservers.length, 1);
});

test('7B-2B-E networkSVG抛出异常时进入统一错误页且不保留SVG', function () {
  const graph = createGraphRuntime({ clientWidth: 465, stageWidth: 448 });
  graph.runtime.click('open-note', { id: 'n1' });
  const restore = installSvgFailure(graph.runtime);
  assert.doesNotThrow(function () {
    graph.runtime.click('open-network', { id: 'n1' });
  });
  restore();
  const page = graph.runtime.html();
  assert.ok(page.indexOf('图谱布局异常') >= 0);
  assert.ok(page.indexOf('<svg') === -1);
  assert.ok(page.indexOf('network-stage') === -1);
  assert.strictEqual(activeObserverCount(graph.runtime), 0);
});

test('7B-2B-E getDomain抛出异常时进入统一错误页', function () {
  const graph = createGraphRuntime({ clientWidth: 465, stageWidth: 448 });
  graph.runtime.click('open-note', { id: 'n1' });
  const restore = installDomainFailure(graph.runtime);
  assert.doesNotThrow(function () {
    graph.runtime.click('open-network', { id: 'n1' });
  });
  restore();
  const page = graph.runtime.html();
  assert.ok(page.indexOf('图谱布局异常') >= 0);
  assert.ok(page.indexOf('<svg') === -1);
  assert.strictEqual(activeObserverCount(graph.runtime), 0);
});

test('7B-2B-E 页面构建中途异常不会留下部分SVG或观察器', function () {
  const graph = createGraphRuntime({ clientWidth: 465, stageWidth: 448 });
  graph.runtime.click('open-note', { id: 'n1' });
  const restore = installBuildMidFailure(graph.runtime);
  assert.doesNotThrow(function () {
    graph.runtime.click('open-network', { id: 'n1' });
  });
  restore();
  const page = graph.runtime.html();
  assert.ok(page.indexOf('图谱布局异常') >= 0);
  assert.ok(page.indexOf('<svg') === -1);
  assert.ok(page.indexOf('network-stage') === -1);
  assert.strictEqual(activeObserverCount(graph.runtime), 0);
});

test('7B-2B-E layout成功但SVG重建失败时替换为错误页', function () {
  const graph = createGraphRuntime({ clientWidth: 465, stageWidth: 433 });
  graph.runtime.click('open-note', { id: 'n1' });
  graph.runtime.click('open-network', { id: 'n1' });
  assert.ok(graph.runtime.html().indexOf('viewBox="0 0 433 433"') >= 0);
  const restore = installSvgFailure(graph.runtime);
  graph.runtime.appEl.clientWidth = 480;
  graph.runtime.stageEl.clientWidth = 448;
  assert.doesNotThrow(function () {
    graph.runtime.triggerResize();
  });
  restore();
  const page = graph.runtime.html();
  assert.ok(page.indexOf('图谱布局异常') >= 0);
  assert.ok(page.indexOf('<svg') === -1);
  assert.ok(page.indexOf('viewBox="0 0 433 433"') === -1);
  assert.strictEqual(graph.layoutCalls[graph.layoutCalls.length - 1].width, 448);
  assert.strictEqual(activeObserverCount(graph.runtime), 0);
});

test('7B-2B-E ResizeObserver回调内的异常不会逃逸', function () {
  const graph = createGraphRuntime({ clientWidth: 465, stageWidth: 433 });
  graph.runtime.click('open-network', { id: 'n1' });
  const restore = installSvgFailure(graph.runtime);
  graph.runtime.appEl.clientWidth = 480;
  graph.runtime.stageEl.clientWidth = 448;
  assert.doesNotThrow(function () {
    graph.runtime.triggerResize();
  });
  restore();
  assert.ok(graph.runtime.html().indexOf('图谱布局异常') >= 0);
});

test('7B-2B-E 异常后显示统一错误页且没有旧SVG或stage', function () {
  const graph = createGraphRuntime({ clientWidth: 465, stageWidth: 433 });
  graph.runtime.click('open-network', { id: 'n1' });
  const restore = installSvgFailure(graph.runtime);
  graph.runtime.appEl.clientWidth = 480;
  graph.runtime.stageEl.clientWidth = 448;
  graph.runtime.triggerResize();
  restore();
  const page = graph.runtime.html();
  assert.ok(page.indexOf('图谱布局异常') >= 0);
  assert.ok(page.indexOf('当前图谱页面构建失败') >= 0);
  assert.ok(page.indexOf('data-action="back"') >= 0);
  assert.ok(page.indexOf('<svg') === -1);
  assert.ok(page.indexOf('network-node__circle') === -1);
  assert.ok(page.indexOf('network-stage') === -1);
});

test('7B-2B-E 异常后旧SVG viewBox不再存在', function () {
  const graph = createGraphRuntime({ clientWidth: 465, stageWidth: 433 });
  graph.runtime.click('open-network', { id: 'n1' });
  const oldViewBox = 'viewBox="0 0 433 433"';
  assert.ok(graph.runtime.html().indexOf(oldViewBox) >= 0);
  const restore = installSvgFailure(graph.runtime);
  graph.runtime.appEl.clientWidth = 480;
  graph.runtime.stageEl.clientWidth = 448;
  graph.runtime.triggerResize();
  restore();
  assert.ok(graph.runtime.html().indexOf(oldViewBox) === -1);
});

test('7B-2B-E 异常后ResizeObserver立即断开', function () {
  const graph = createGraphRuntime({ clientWidth: 465, stageWidth: 433 });
  graph.runtime.click('open-network', { id: 'n1' });
  assert.strictEqual(activeObserverCount(graph.runtime), 1);
  const restore = installSvgFailure(graph.runtime);
  graph.runtime.appEl.clientWidth = 480;
  graph.runtime.stageEl.clientWidth = 448;
  graph.runtime.triggerResize();
  restore();
  assert.strictEqual(graph.runtime.resizeObservers[0].disconnected, true);
  assert.strictEqual(graph.runtime.resizeObservers[0].targets.length, 0);
  assert.strictEqual(activeObserverCount(graph.runtime), 0);
});

test('7B-2B-E 异常后window resize降级监听立即移除', function () {
  const graph = createGraphRuntime({
    clientWidth: 465,
    stageWidth: 433,
    noResizeObserver: true
  });
  graph.runtime.click('open-network', { id: 'n1' });
  assert.strictEqual((graph.runtime.windowListeners.resize || []).length, 1);
  const restore = installSvgFailure(graph.runtime);
  graph.runtime.appEl.clientWidth = 480;
  graph.runtime.stageEl.clientWidth = 448;
  assert.doesNotThrow(function () {
    graph.runtime.triggerWindowResize();
  });
  restore();
  assert.ok(graph.runtime.html().indexOf('图谱布局异常') >= 0);
  assert.strictEqual((graph.runtime.windowListeners.resize || []).length, 0);
});

test('7B-2B-E 异常回调不产生未捕获异常', function () {
  const graph = createGraphRuntime({ clientWidth: 465, stageWidth: 433 });
  graph.runtime.click('open-network', { id: 'n1' });
  const restore = installSvgFailure(graph.runtime);
  graph.runtime.appEl.clientWidth = 480;
  graph.runtime.stageEl.clientWidth = 448;
  assert.doesNotThrow(function () {
    graph.runtime.triggerResize();
    graph.runtime.triggerResize();
  });
  restore();
  assert.ok(graph.runtime.html().indexOf('图谱布局异常') >= 0);
});

test('7B-2B-E 错误页可以返回知识详情', function () {
  const graph = createGraphRuntime({ clientWidth: 465, stageWidth: 433 });
  graph.runtime.click('open-note', { id: 'n1' });
  graph.runtime.click('open-network', { id: 'n1' });
  const restore = installSvgFailure(graph.runtime);
  graph.runtime.appEl.clientWidth = 480;
  graph.runtime.stageEl.clientWidth = 448;
  graph.runtime.triggerResize();
  restore();
  assert.strictEqual(activeObserverCount(graph.runtime), 0);
  graph.runtime.click('back');
  assert.ok(graph.runtime.html().indexOf('id="view-note-detail"') >= 0);
  assert.ok(graph.runtime.html().indexOf('知识 A') >= 0);
});

test('7B-2B-E 恢复后再次进入图谱可恢复正常', function () {
  const graph = createGraphRuntime({ clientWidth: 465, stageWidth: 433 });
  graph.runtime.click('open-note', { id: 'n1' });
  graph.runtime.click('open-network', { id: 'n1' });
  const restore = installSvgFailure(graph.runtime);
  graph.runtime.appEl.clientWidth = 480;
  graph.runtime.stageEl.clientWidth = 448;
  graph.runtime.triggerResize();
  restore();
  graph.runtime.click('back');
  graph.runtime.click('open-network', { id: 'n1' });
  const page = graph.runtime.html();
  assert.ok(page.indexOf('<svg') >= 0);
  assert.ok(page.indexOf('图谱布局异常') === -1);
  assert.strictEqual(activeObserverCount(graph.runtime), 1);
});

test('7B-2B-E 再次进入后SVG宽度与stage一致', function () {
  const graph = createGraphRuntime({ clientWidth: 465, stageWidth: 448 });
  graph.runtime.click('open-note', { id: 'n1' });
  graph.runtime.click('open-network', { id: 'n1' });
  const restore = installSvgFailure(graph.runtime);
  graph.runtime.appEl.clientWidth = 480;
  graph.runtime.stageEl.clientWidth = 448;
  graph.runtime.triggerResize();
  restore();
  graph.runtime.click('back');
  graph.runtime.click('open-network', { id: 'n1' });
  const page = graph.runtime.html();
  assert.ok(page.indexOf('viewBox="0 0 448 448"') >= 0);
  assert.strictEqual(graph.runtime.stageEl.clientWidth, 448);
});

test('7B-2B-E 重复异常不会累积观察器', function () {
  const graph = createGraphRuntime({ clientWidth: 465, stageWidth: 433 });
  graph.runtime.click('open-note', { id: 'n1' });
  graph.runtime.click('open-network', { id: 'n1' });
  const restore = installSvgFailure(graph.runtime);
  graph.runtime.appEl.clientWidth = 480;
  graph.runtime.stageEl.clientWidth = 448;
  graph.runtime.triggerResize();
  graph.runtime.triggerResize();
  assert.strictEqual(activeObserverCount(graph.runtime), 0);
  restore();
  graph.runtime.click('back');
  graph.runtime.click('open-network', { id: 'n1' });
  assert.strictEqual(activeObserverCount(graph.runtime), 1);
  assert.strictEqual(graph.runtime.resizeObservers.length, 2);
});

test('7B-2B-E 正常宽度变化路径不受异常处理影响', function () {
  const graph = createGraphRuntime({ clientWidth: 465, stageWidth: 433 });
  graph.runtime.click('open-network', { id: 'n1' });
  graph.runtime.appEl.clientWidth = 480;
  graph.runtime.stageEl.clientWidth = 448;
  graph.runtime.triggerResize();
  const page = graph.runtime.html();
  assert.ok(page.indexOf('viewBox="0 0 448 448"') >= 0);
  assert.ok(page.indexOf('图谱布局异常') === -1);
  assert.strictEqual(activeObserverCount(graph.runtime), 1);
});

test('7B-2C 点击节点选中并显示节点信息，不直接跳转详情', function () {
  const graph = createGraphRuntime({ clientWidth: 375, stageWidth: 343 });
  graph.runtime.click('open-network', { id: 'n1' });
  graph.runtime.click('network-select-node', { nodeId: 'n2' });
  const page = graph.runtime.html();
  assert.ok(page.indexOf('id="view-network"') >= 0);
  assert.ok(page.indexOf('id="view-note-detail"') === -1);
  assert.ok(page.indexOf('network-node--selected') >= 0);
  assert.ok(page.indexOf('network-node__selection') >= 0);
  assert.ok(page.indexOf('data-network-panel="node"') >= 0);
  assert.ok(page.indexOf('已选节点') >= 0);
  assert.ok(page.indexOf('知识 B') >= 0);
  assert.ok(page.indexOf('所属分类') >= 0);
  assert.ok(page.indexOf('认知与思维') >= 0);
  assert.ok(page.indexOf('关系距离') >= 0);
  assert.ok(page.indexOf('1 跳') >= 0);
  assert.strictEqual(countMatches(page, /data-action="open-note" data-id="n2"/g), 1);
});

test('7B-2C 切换选中节点并允许选中中心节点', function () {
  const graph = createGraphRuntime({ clientWidth: 375, stageWidth: 343 });
  graph.runtime.click('open-network', { id: 'n1' });
  graph.runtime.click('network-select-node', { nodeId: 'n2' });
  graph.runtime.click('network-select-node', { nodeId: 'n1' });
  const page = graph.runtime.html();
  assert.strictEqual(countMatches(page, /network-node--selected/g), 1);
  assert.ok(page.indexOf('network-node--center network-node--selected') >= 0);
  assert.ok(page.indexOf('0 跳（中心知识）') >= 0);
  assert.ok(page.indexOf('data-action="open-note" data-id="n1"') >= 0);
});

test('7B-2C 节点信息区域的独立按钮才进入知识详情', function () {
  const graph = createGraphRuntime({ clientWidth: 375, stageWidth: 343 });
  graph.runtime.click('open-network', { id: 'n1' });
  graph.runtime.click('network-select-node', { nodeId: 'n2' });
  const page = graph.runtime.html();
  assert.ok(page.indexOf('查看知识详情') >= 0);
  assert.strictEqual(countMatches(page, /data-action="open-note" data-id="n2"/g), 1);
  graph.runtime.click('open-note', { id: 'n2' });
  assert.ok(graph.runtime.html().indexOf('id="view-note-detail"') >= 0);
});

test('7B-2C 从详情返回图谱后恢复此前选中节点', function () {
  const graph = createGraphRuntime({ clientWidth: 375, stageWidth: 343 });
  graph.runtime.click('open-network', { id: 'n1' });
  graph.runtime.click('network-select-node', { nodeId: 'n2' });
  graph.runtime.click('open-note', { id: 'n2' });
  graph.runtime.click('back');
  const page = graph.runtime.html();
  assert.ok(page.indexOf('id="view-network"') >= 0);
  assert.ok(page.indexOf('network-node--selected') >= 0);
  assert.ok(page.indexOf('data-network-panel="node"') >= 0);
  assert.ok(page.indexOf('data-action="open-note" data-id="n2"') >= 0);
});

test('7B-2C 选中节点不存在时安全回退到中心节点', function () {
  const graph = createGraphRuntime({ clientWidth: 375, stageWidth: 343 });
  graph.runtime.click('open-network', { id: 'n1' });
  graph.runtime.click('network-select-node', { nodeId: 'n2' });
  graph.runtime.click('open-note', { id: 'n2' });
  const data = JSON.parse(graph.runtime.store.pkm_web_v1);
  data.notes = data.notes.filter(function (note) { return note.id !== 'n2'; });
  data.relations = data.relations.filter(function (rel) {
    return rel.fromId !== 'n2' && rel.toId !== 'n2';
  });
  data.notes.forEach(function (note) {
    note.relatedIds = (note.relatedIds || []).filter(function (id) { return id !== 'n2'; });
  });
  graph.runtime.store.pkm_web_v1 = JSON.stringify(data);
  graph.runtime.click('back');
  const page = graph.runtime.html();
  assert.ok(page.indexOf('network-node--selected') >= 0);
  assert.ok(page.indexOf('0 跳（中心知识）') >= 0);
  assert.ok(page.indexOf('data-action="open-note" data-id="n1"') >= 0);
  assert.ok(page.indexOf('知识 B') === -1);
});

test('7B-2C 点击关系边显示关系类型、说明、来源和性质', function () {
  const fixture = twoEdgeFixture();
  const graph = createGraphRuntime({ clientWidth: 375, stageWidth: 343, notes: fixture.notes, relations: fixture.relations });
  graph.runtime.click('open-network', { id: 'n1' });
  graph.runtime.click('network-select-edge', { edgeIndex: '0' });
  const page = graph.runtime.html();
  assert.ok(page.indexOf('data-network-panel="edge"') >= 0);
  assert.ok(page.indexOf('关系边详情 · 只读') >= 0);
  assert.ok(page.indexOf('因果关系') >= 0);
  assert.ok(page.indexOf('原因说明') >= 0);
  assert.ok(page.indexOf('手动建立') >= 0);
  assert.ok(page.indexOf('已确认关系') >= 0);
  assert.ok(page.indexOf('network-edge--selected') >= 0);
});

test('7B-2C 点击不同关系边时切换关系详情', function () {
  const fixture = twoEdgeFixture();
  const graph = createGraphRuntime({ clientWidth: 375, stageWidth: 343, notes: fixture.notes, relations: fixture.relations });
  graph.runtime.click('open-network', { id: 'n1' });
  graph.runtime.click('network-select-edge', { edgeIndex: '0' });
  graph.runtime.click('network-select-edge', { edgeIndex: '1' });
  const page = graph.runtime.html();
  const panelStart = page.indexOf('data-network-panel="edge"');
  const panelEnd = page.indexOf('</section>', panelStart);
  const panel = page.slice(panelStart, panelEnd);
  assert.ok(panel.indexOf('相似关系') >= 0);
  assert.ok(panel.indexOf('相似说明') >= 0);
  assert.ok(panel.indexOf('因果关系') === -1);
  assert.ok(panel.indexOf('原因说明') === -1);
});

test('7B-2C 点击关系边不影响已选节点', function () {
  const graph = createGraphRuntime({ clientWidth: 375, stageWidth: 343 });
  graph.runtime.click('open-network', { id: 'n1' });
  graph.runtime.click('network-select-node', { nodeId: 'n2' });
  graph.runtime.click('network-select-edge', { edgeIndex: '0' });
  const page = graph.runtime.html();
  assert.ok(page.indexOf('data-network-panel="node"') >= 0);
  assert.ok(page.indexOf('data-network-panel="edge"') >= 0);
  assert.ok(page.indexOf('network-node--selected') >= 0);
  assert.ok(page.indexOf('data-action="open-note" data-id="n2"') >= 0);
});

test('7B-2C 关系边详情没有编辑或删除入口', function () {
  const fixture = twoEdgeFixture();
  const graph = createGraphRuntime({ clientWidth: 375, stageWidth: 343, notes: fixture.notes, relations: fixture.relations });
  graph.runtime.click('open-network', { id: 'n1' });
  graph.runtime.click('network-select-edge', { edgeIndex: '0' });
  const page = graph.runtime.html();
  assert.ok(page.indexOf('data-network-panel="edge"') >= 0);
  assert.ok(page.indexOf('data-action="open-relation-editor"') === -1);
  assert.ok(page.indexOf('data-action="relation-delete"') === -1);
  assert.ok(page.indexOf('删除关联') === -1);
});

test('7B-2C pending和rejected关系不会因交互出现在图谱中', function () {
  const notes = [baseNote('n1', '知识 A'), baseNote('n2', '知识 B'), baseNote('n3', '知识 C')];
  const relations = [
    relation('r1', 'n1', 'n2', { status: 'pending' }),
    relation('r2', 'n1', 'n3', { status: 'rejected' })
  ];
  const graph = createGraphRuntime({ clientWidth: 375, stageWidth: 343, notes: notes, relations: relations });
  graph.runtime.click('open-network', { id: 'n1' });
  const page = graph.runtime.html();
  assert.ok(page.indexOf('<line class="network-edge') === -1);
  assert.ok(page.indexOf('network-hit') === -1);
  assert.ok(page.indexOf('data-action="network-select-edge"') === -1);
});

test('7B-2C 节点和关系边支持键盘聚焦及Enter/Space选择', function () {
  const graph = createGraphRuntime({ clientWidth: 375, stageWidth: 343 });
  graph.runtime.click('open-network', { id: 'n1' });
  let page = graph.runtime.html();
  assert.ok(page.indexOf('network-select-node" tabindex="0" role="button"') >= 0);
  assert.ok(page.indexOf('network-select-edge" data-edge-index="0"') >= 0);
  assert.ok(page.indexOf('data-edge-key=') >= 0);
  assert.ok(page.indexOf('tabindex="0" role="button"') >= 0);
  graph.runtime.keydown('Enter', 'network-select-node', { nodeId: 'n2' });
  page = graph.runtime.html();
  assert.ok(page.indexOf('network-node--selected') >= 0);
  graph.runtime.keydown(' ', 'network-select-edge', { edgeIndex: '0' });
  page = graph.runtime.html();
  assert.ok(page.indexOf('data-network-panel="edge"') >= 0);
  assert.ok(page.indexOf('data-network-panel="node"') >= 0);
});

test('7B-2C 节点和关系边交互具备焦点与选中样式', function () {
  assert.ok(networkCSS.indexOf('.network-node--selected .network-node__circle') >= 0);
  assert.ok(networkCSS.indexOf('.network-node:focus-visible .network-node__circle') >= 0);
  assert.ok(networkCSS.indexOf('.network-hit:focus-visible') >= 0);
  assert.ok(networkCSS.indexOf('.network-edge--selected') >= 0);
});

test('7B-2C 节点和关系边数量不因选择交互改变', function () {
  const graph = createGraphRuntime({ clientWidth: 375, stageWidth: 343 });
  graph.runtime.click('open-network', { id: 'n1' });
  const before = graph.runtime.html();
  const nodesBefore = countMatches(before, /network-node__circle/g);
  const edgesBefore = countMatches(before, /<line class="network-edge/g);
  graph.runtime.click('network-select-node', { nodeId: 'n2' });
  graph.runtime.click('network-select-edge', { edgeIndex: '0' });
  const after = graph.runtime.html();
  assert.strictEqual(countMatches(after, /network-node__circle/g), nodesBefore);
  assert.strictEqual(countMatches(after, /<line class="network-edge/g), edgesBefore);
});

test('7B-2C 信息区域具备窄屏防溢出样式', function () {
  assert.ok(networkCSS.indexOf('.network-info-card') >= 0);
  assert.ok(networkCSS.indexOf('min-width: 0') >= 0);
  assert.ok(networkCSS.indexOf('.network-info-description__text') >= 0);
  assert.ok(networkCSS.indexOf('overflow-wrap: anywhere') >= 0);
  assert.ok(networkCSS.indexOf('grid-template-columns: repeat(auto-fit, minmax(110px, 1fr))') >= 0);
});

test('7B-2C 从图谱查看详情后原有关联知识编辑入口仍存在', function () {
  const graph = createGraphRuntime({ clientWidth: 375, stageWidth: 343 });
  graph.runtime.click('open-network', { id: 'n1' });
  graph.runtime.click('network-select-node', { nodeId: 'n2' });
  graph.runtime.click('open-note', { id: 'n2' });
  const page = graph.runtime.html();
  assert.ok(page.indexOf('id="view-note-detail"') >= 0);
  assert.ok(page.indexOf('data-action="open-relation-editor"') >= 0);
  assert.ok(page.indexOf('+ 新增关联') >= 0);
});

test('7B-2C 选择节点和关系边不产生任何数据写入', function () {
  const graph = createGraphRuntime({ clientWidth: 375, stageWidth: 343 });
  const before = JSON.stringify(graph.runtime.store);
  let saveCalls = 0;
  let setCalls = 0;
  const originalSave = graph.runtime.ctx.__TestDB.save;
  const originalSet = graph.runtime.localStorage.setItem;
  graph.runtime.ctx.__TestDB.save = function () {
    saveCalls += 1;
    return originalSave.apply(this, arguments);
  };
  graph.runtime.localStorage.setItem = function () {
    setCalls += 1;
    return originalSet.apply(this, arguments);
  };
  graph.runtime.click('open-network', { id: 'n1' });
  graph.runtime.click('network-select-node', { nodeId: 'n2' });
  graph.runtime.click('network-select-edge', { edgeIndex: '0' });
  graph.runtime.click('network-select-node', { nodeId: 'n1' });
  assert.strictEqual(saveCalls, 0);
  assert.strictEqual(setCalls, 0);
  assert.strictEqual(JSON.stringify(graph.runtime.store), before);
});

test('7B-2C 宽度同步后仍保留当前节点选择', function () {
  const graph = createGraphRuntime({ clientWidth: 375, stageWidth: 343 });
  graph.runtime.click('open-network', { id: 'n1' });
  graph.runtime.click('network-select-node', { nodeId: 'n2' });
  graph.runtime.appEl.clientWidth = 480;
  graph.runtime.stageEl.clientWidth = 448;
  graph.runtime.triggerResize();
  const page = graph.runtime.html();
  assert.ok(page.indexOf('network-node--selected') >= 0);
  assert.ok(page.indexOf('data-network-panel="node"') >= 0);
  assert.ok(page.indexOf('data-action="open-note" data-id="n2"') >= 0);
});

test('7B-2C legacy关系边详情明确显示历史关联', function () {
  const notes = [
    baseNote('n1', '知识 A', { relatedIds: ['n2'] }),
    baseNote('n2', '知识 B', { relatedIds: ['n1'] })
  ];
  const runtime = createRuntime('actual', { clientWidth: 375, stageWidth: 343, notes: notes, relations: [] });
  runtime.click('open-network', { id: 'n1' });
  runtime.click('network-select-edge', { edgeIndex: '0' });
  const page = runtime.html();
  assert.ok(page.indexOf('历史关联（legacy）') >= 0);
});

test('7B-3 默认范围为一跳、全部领域且保留16节点24边上限', function () {
  const graph = createGraphRuntime({ clientWidth: 375, stageWidth: 343 });
  const calls = recordBuildOptions(graph.runtime);
  graph.runtime.click('open-network', { id: 'n1' });
  const page = graph.runtime.html();
  assert.strictEqual(calls[0].depth, 1);
  assert.strictEqual(calls[0].domainId, '');
  assert.strictEqual(calls[0].maxNodes, 16);
  assert.strictEqual(calls[0].maxEdges, 24);
  assert.ok(page.indexOf('当前范围：一跳 · 全部领域 · 最多 16 个节点 · 最多 24 条边') >= 0);
  assert.ok(page.indexOf('id="network-domain-filter"') >= 0);
  assert.strictEqual(countMatches(page, /data-action="network-set-depth"/g), 2);
  assert.ok(page.indexOf('id="network-depth-1" class="network-scope__option is-active"') >= 0);
  assert.ok(page.indexOf('id="network-depth-1" class="network-scope__option is-active" data-action="network-set-depth" data-depth="1" aria-pressed="true"') >= 0);
});

test('7B-3 切换两跳后按depth 2构建图谱并更新摘要', function () {
  const fixture = chainFixture();
  const graph = createGraphRuntime({
    clientWidth: 375,
    stageWidth: 343,
    notes: fixture.notes,
    relations: fixture.relations
  });
  const calls = recordBuildOptions(graph.runtime);
  graph.runtime.click('open-network', { id: 'n1' });
  const before = graph.runtime.html();
  assert.strictEqual(countMatches(before, /data-node-id="/g), 2);
  assert.strictEqual(countMatches(before, /<line class="network-edge/g), 1);
  graph.runtime.click('network-set-depth', { depth: '2' });
  const after = graph.runtime.html();
  assert.strictEqual(calls[calls.length - 1].depth, 2);
  assert.strictEqual(calls[calls.length - 1].maxNodes, 16);
  assert.strictEqual(calls[calls.length - 1].maxEdges, 24);
  assert.strictEqual(countMatches(after, /data-node-id="/g), 3);
  assert.strictEqual(countMatches(after, /<line class="network-edge/g), 2);
  assert.ok(after.indexOf('当前范围：两跳 · 全部领域') >= 0);
  assert.ok(after.indexOf('id="network-depth-2" class="network-scope__option is-active"') >= 0);
});

test('7B-3 两跳节点信息显示2跳距离', function () {
  const fixture = chainFixture();
  const graph = createGraphRuntime({
    clientWidth: 375,
    stageWidth: 343,
    notes: fixture.notes,
    relations: fixture.relations
  });
  graph.runtime.click('open-network', { id: 'n1' });
  graph.runtime.click('network-set-depth', { depth: '2' });
  graph.runtime.click('network-select-node', { nodeId: 'n3' });
  const page = graph.runtime.html();
  assert.ok(page.indexOf('data-network-panel="node"') >= 0);
  assert.ok(page.indexOf('二级关联') >= 0);
  assert.ok(page.indexOf('2 跳') >= 0);
});

test('7B-3 领域筛选只保留该领域节点并始终保留中心', function () {
  const fixture = scopeFixture();
  const graph = createGraphRuntime({
    clientWidth: 375,
    stageWidth: 343,
    notes: fixture.notes,
    relations: fixture.relations
  });
  const calls = recordBuildOptions(graph.runtime);
  graph.runtime.click('open-network', { id: 'n1' });
  graph.runtime.change('network-domain-filter', 'economy');
  const page = graph.runtime.html();
  assert.strictEqual(calls[calls.length - 1].domainId, 'economy');
  assert.strictEqual(countMatches(page, /data-node-id="/g), 2);
  assert.ok(page.indexOf('data-node-id="n1"') >= 0);
  assert.ok(page.indexOf('data-node-id="n2"') >= 0);
  assert.ok(page.indexOf('data-node-id="n3"') === -1);
  assert.ok(page.indexOf('当前范围：一跳 · 经济与资源') >= 0);
  assert.ok(page.indexOf('<option value="economy" selected>经济与资源</option>') >= 0);
});

test('7B-3 筛选结果为空时显示筛选空状态而不是原始无关联提示', function () {
  const fixture = scopeFixture();
  const graph = createGraphRuntime({
    clientWidth: 375,
    stageWidth: 343,
    notes: fixture.notes,
    relations: fixture.relations
  });
  graph.runtime.click('open-network', { id: 'n1' });
  graph.runtime.change('network-domain-filter', 'society');
  const page = graph.runtime.html();
  assert.strictEqual(countMatches(page, /data-node-id="/g), 1);
  assert.ok(page.indexOf('当前领域筛选条件下暂无可展示的已确认关联知识。') >= 0);
  assert.ok(page.indexOf('当前知识暂无可展示的已确认关联知识。') === -1);
  assert.ok(page.indexOf('当前范围：一跳 · 社会与人性') >= 0);
});

test('7B-3 筛选移除节点后选中节点回退中心', function () {
  const fixture = scopeFixture();
  const graph = createGraphRuntime({
    clientWidth: 375,
    stageWidth: 343,
    notes: fixture.notes,
    relations: fixture.relations
  });
  graph.runtime.click('open-network', { id: 'n1' });
  graph.runtime.click('network-select-node', { nodeId: 'n2' });
  assert.ok(graph.runtime.html().indexOf('data-action="open-note" data-id="n2"') >= 0);
  graph.runtime.change('network-domain-filter', 'cognition');
  const page = graph.runtime.html();
  assert.ok(page.indexOf('network-node--selected') >= 0);
  assert.ok(page.indexOf('0 跳（中心知识）') >= 0);
  assert.ok(page.indexOf('data-action="open-note" data-id="n1"') >= 0);
  assert.ok(page.indexOf('data-action="open-note" data-id="n2"') === -1);
});

test('7B-3 筛选移除已选关系边时按关系身份清空而不是误选同索引边', function () {
  const fixture = scopeFixture();
  const graph = createGraphRuntime({
    clientWidth: 375,
    stageWidth: 343,
    notes: fixture.notes,
    relations: fixture.relations
  });
  graph.runtime.click('open-network', { id: 'n1' });
  graph.runtime.click('network-select-edge', { edgeIndex: '0', edgeKey: 'n1__n2' });
  assert.ok(graph.runtime.html().indexOf('data-network-panel="edge"') >= 0);
  graph.runtime.change('network-domain-filter', 'cognition');
  const page = graph.runtime.html();
  assert.ok(page.indexOf('data-network-panel="edge"') === -1);
  assert.ok(page.indexOf('network-edge--selected') === -1);
});

test('7B-3 两跳和领域筛选摘要动态更新', function () {
  const fixture = chainFixture();
  const graph = createGraphRuntime({
    clientWidth: 375,
    stageWidth: 343,
    notes: fixture.notes,
    relations: fixture.relations
  });
  graph.runtime.click('open-network', { id: 'n1' });
  graph.runtime.change('network-domain-filter', 'economy');
  graph.runtime.click('network-set-depth', { depth: '2' });
  const page = graph.runtime.html();
  assert.ok(page.indexOf('当前范围：两跳 · 经济与资源 · 最多 16 个节点 · 最多 24 条边') >= 0);
});

test('7B-3 图谱范围状态在查看详情返回后保留', function () {
  const fixture = chainFixture();
  const graph = createGraphRuntime({
    clientWidth: 375,
    stageWidth: 343,
    notes: fixture.notes,
    relations: fixture.relations
  });
  graph.runtime.click('open-network', { id: 'n1' });
  graph.runtime.click('network-set-depth', { depth: '2' });
  graph.runtime.change('network-domain-filter', 'economy');
  graph.runtime.click('open-note', { id: 'n1' });
  assert.ok(graph.runtime.html().indexOf('id="view-note-detail"') >= 0);
  graph.runtime.click('back');
  const page = graph.runtime.html();
  assert.ok(page.indexOf('当前范围：两跳 · 经济与资源') >= 0);
  assert.ok(page.indexOf('id="network-depth-2" class="network-scope__option is-active"') >= 0);
  assert.ok(page.indexOf('<option value="economy" selected>经济与资源</option>') >= 0);
});

test('7B-3 无效领域值被规范为全部领域', function () {
  const fixture = scopeFixture();
  const graph = createGraphRuntime({
    clientWidth: 375,
    stageWidth: 343,
    notes: fixture.notes,
    relations: fixture.relations
  });
  const calls = recordBuildOptions(graph.runtime);
  graph.runtime.click('open-network', { id: 'n1' });
  graph.runtime.change('network-domain-filter', 'not-a-domain');
  const page = graph.runtime.html();
  assert.strictEqual(calls[calls.length - 1].domainId, '');
  assert.ok(page.indexOf('当前范围：一跳 · 全部领域') >= 0);
  assert.ok(page.indexOf('data-node-id="n3"') >= 0);
});

test('7B-3 范围和领域切换不产生数据写入', function () {
  const fixture = scopeFixture();
  const graph = createGraphRuntime({
    clientWidth: 375,
    stageWidth: 343,
    notes: fixture.notes,
    relations: fixture.relations
  });
  const before = JSON.stringify(graph.runtime.store);
  let saveCalls = 0;
  let setCalls = 0;
  const originalSave = graph.runtime.ctx.__TestDB.save;
  const originalSet = graph.runtime.localStorage.setItem;
  graph.runtime.ctx.__TestDB.save = function () {
    saveCalls += 1;
    return originalSave.apply(this, arguments);
  };
  graph.runtime.localStorage.setItem = function () {
    setCalls += 1;
    return originalSet.apply(this, arguments);
  };
  graph.runtime.click('open-network', { id: 'n1' });
  graph.runtime.click('network-set-depth', { depth: '2' });
  graph.runtime.change('network-domain-filter', 'economy');
  graph.runtime.change('network-domain-filter', '');
  graph.runtime.click('network-set-depth', { depth: '1' });
  assert.strictEqual(saveCalls, 0);
  assert.strictEqual(setCalls, 0);
  assert.strictEqual(JSON.stringify(graph.runtime.store), before);
});

test('7B-3 范围切换后宽度同步仍然保持一致', function () {
  const fixture = chainFixture();
  const graph = createGraphRuntime({
    clientWidth: 375,
    stageWidth: 343,
    notes: fixture.notes,
    relations: fixture.relations
  });
  graph.runtime.click('open-network', { id: 'n1' });
  graph.runtime.click('network-set-depth', { depth: '2' });
  graph.runtime.appEl.clientWidth = 480;
  graph.runtime.stageEl.clientWidth = 448;
  graph.runtime.triggerResize();
  const page = graph.runtime.html();
  assert.ok(page.indexOf('viewBox="0 0 448 448"') >= 0);
  assert.ok(page.indexOf('当前范围：两跳 · 全部领域') >= 0);
  assert.strictEqual(activeObserverCount(graph.runtime), 1);
});

test('7B-3 有效节点选择在两跳切换后保持', function () {
  const fixture = chainFixture();
  const graph = createGraphRuntime({
    clientWidth: 375,
    stageWidth: 343,
    notes: fixture.notes,
    relations: fixture.relations
  });
  graph.runtime.click('open-network', { id: 'n1' });
  graph.runtime.click('network-select-node', { nodeId: 'n2' });
  graph.runtime.click('network-set-depth', { depth: '2' });
  const page = graph.runtime.html();
  assert.ok(page.indexOf('network-node--selected') >= 0);
  assert.ok(page.indexOf('data-action="open-note" data-id="n2"') >= 0);
  assert.ok(page.indexOf('1 跳') >= 0);
});

test('7B-3 有效关系边选择在两跳切换后按关系身份保持', function () {
  const fixture = chainFixture();
  const graph = createGraphRuntime({
    clientWidth: 375,
    stageWidth: 343,
    notes: fixture.notes,
    relations: fixture.relations
  });
  graph.runtime.click('open-network', { id: 'n1' });
  graph.runtime.click('network-select-edge', { edgeIndex: '0', edgeKey: 'n1__n2' });
  assert.ok(graph.runtime.html().indexOf('data-network-panel="edge"') >= 0);
  graph.runtime.click('network-set-depth', { depth: '2' });
  const page = graph.runtime.html();
  assert.ok(page.indexOf('data-network-panel="edge"') >= 0);
  assert.ok(page.indexOf('中心 ↔ 一级关联') >= 0);
  assert.ok(page.indexOf('network-edge--selected') >= 0);
});

test('7B-3 切换图谱中心后会回到默认范围', function () {
  const fixture = chainFixture();
  const graph = createGraphRuntime({
    clientWidth: 375,
    stageWidth: 343,
    notes: fixture.notes,
    relations: fixture.relations
  });
  graph.runtime.click('open-network', { id: 'n1' });
  graph.runtime.click('network-set-depth', { depth: '2' });
  graph.runtime.change('network-domain-filter', 'economy');
  assert.ok(graph.runtime.html().indexOf('当前范围：两跳 · 经济与资源') >= 0);
  graph.runtime.click('open-note', { id: 'n2' });
  graph.runtime.click('open-network', { id: 'n2' });
  const page = graph.runtime.html();
  assert.ok(page.indexOf('当前范围：一跳 · 全部领域') >= 0);
  assert.ok(page.indexOf('id="network-depth-1" class="network-scope__option is-active"') >= 0);
  assert.ok(page.indexOf('<option value="">全部领域</option>') >= 0);
  assert.ok(page.indexOf('<option value="economy" selected>') === -1);
});

test('7B-4 未选择节点时不产生关联聚焦或弱化边', function () {
  const fixture = scopeFixture();
  const graph = createGraphRuntime({
    clientWidth: 375,
    stageWidth: 343,
    notes: fixture.notes,
    relations: fixture.relations
  });
  graph.runtime.click('open-network', { id: 'n1' });
  const page = graph.runtime.html();
  assert.strictEqual(countMatches(page, /network-edge--incident/g), 0);
  assert.strictEqual(countMatches(page, /network-edge--muted/g), 0);
  assert.strictEqual(countMatches(page, /<line class="network-edge/g), 2);
  assert.strictEqual(countMatches(page, /class="network-hit"/g), 2);
});

test('7B-4 选中节点后只聚焦直接关联边并弱化其他边', function () {
  const fixture = scopeFixture();
  const graph = createGraphRuntime({
    clientWidth: 375,
    stageWidth: 343,
    notes: fixture.notes,
    relations: fixture.relations
  });
  graph.runtime.click('open-network', { id: 'n1' });
  graph.runtime.click('network-select-node', { nodeId: 'n2' });
  const page = graph.runtime.html();
  assert.strictEqual(countMatches(page, /network-edge--incident/g), 1);
  assert.strictEqual(countMatches(page, /network-edge--muted/g), 1);
  assert.strictEqual(countMatches(page, /<line class="network-edge/g), 2);
  assert.strictEqual(countMatches(page, /class="network-hit"/g), 2);
  assert.ok(page.indexOf('data-node-id="n2"') >= 0);
});

test('7B-4 中心节点选中时仍按实际fromId和toId判定关联边', function () {
  const fixture = chainFixture();
  const graph = createGraphRuntime({
    clientWidth: 375,
    stageWidth: 343,
    notes: fixture.notes,
    relations: fixture.relations
  });
  graph.runtime.click('open-network', { id: 'n1' });
  graph.runtime.click('network-set-depth', { depth: '2' });
  graph.runtime.click('network-select-node', { nodeId: 'n1' });
  const page = graph.runtime.html();
  assert.strictEqual(countMatches(page, /<line class="network-edge/g), 2);
  assert.strictEqual(countMatches(page, /network-edge--incident/g), 1);
  assert.strictEqual(countMatches(page, /network-edge--muted/g), 1);
});

test('7B-4 被弱化的关系边仍可点击和键盘选择', function () {
  const fixture = scopeFixture();
  const graph = createGraphRuntime({
    clientWidth: 375,
    stageWidth: 343,
    notes: fixture.notes,
    relations: fixture.relations
  });
  graph.runtime.click('open-network', { id: 'n1' });
  graph.runtime.click('network-select-node', { nodeId: 'n2' });
  let page = graph.runtime.html();
  assert.ok(page.indexOf('data-action="network-select-edge" data-edge-index="1"') >= 0);
  assert.ok(page.indexOf('tabindex="0" role="button"') >= 0);
  assert.strictEqual(countMatches(page, /network-edge--muted/g), 1);
  graph.runtime.click('network-select-edge', { edgeIndex: '1', edgeKey: 'n1__n3' });
  page = graph.runtime.html();
  assert.ok(page.indexOf('data-network-panel="edge"') >= 0);
  assert.ok(page.indexOf('network-edge--selected') >= 0);
  graph.runtime.click('network-select-node', { nodeId: 'n2' });
  page = graph.runtime.html();
  graph.runtime.keydown(' ', 'network-select-edge', { edgeIndex: '1', edgeKey: 'n1__n3' });
  page = graph.runtime.html();
  assert.ok(page.indexOf('data-network-panel="edge"') >= 0);
  assert.ok(page.indexOf('network-edge--selected') >= 0);
});

test('7B-4 已选关系边在两跳图中保持最高选中优先级', function () {
  const fixture = chainFixture();
  const graph = createGraphRuntime({
    clientWidth: 375,
    stageWidth: 343,
    notes: fixture.notes,
    relations: fixture.relations
  });
  graph.runtime.click('open-network', { id: 'n1' });
  graph.runtime.click('network-set-depth', { depth: '2' });
  graph.runtime.click('network-select-node', { nodeId: 'n1' });
  graph.runtime.click('network-select-edge', { edgeIndex: '1', edgeKey: 'n2__n3' });
  const page = graph.runtime.html();
  assert.strictEqual(countMatches(page, /network-edge--selected/g), 1);
  assert.strictEqual(countMatches(page, /network-edge--incident/g), 1);
  assert.strictEqual(countMatches(page, /network-edge--muted/g), 0);
  assert.ok(page.indexOf('<line class="network-edge network-edge--selected"') >= 0);
});

test('7B-4 关联聚焦和弱化样式位于选中样式之前', function () {
  const incidentAt = networkCSS.indexOf('.network-edge--incident');
  const mutedAt = networkCSS.indexOf('.network-edge--muted');
  const selectedAt = networkCSS.indexOf('.network-edge--selected');
  assert.ok(incidentAt >= 0);
  assert.ok(mutedAt >= 0);
  assert.ok(selectedAt > incidentAt);
  assert.ok(selectedAt > mutedAt);
});

test('7B-4 被抽稀隐藏的选中节点显示标签，切换节点后恢复隐藏', function () {
  const fixture = labelDensityFixture();
  const graph = createGraphRuntime({
    clientWidth: 375,
    stageWidth: 343,
    notes: fixture.notes,
    relations: fixture.relations
  });
  graph.runtime.click('open-network', { id: 'n1' });
  let page = graph.runtime.html();
  assert.ok(page.indexOf('>关联知识2</text>') === -1);
  const labelCountBefore = countMatches(page, /class="network-node__label/g);
  const positionsBefore = nodeCirclePositions(page);
  graph.runtime.click('network-select-node', { nodeId: 'n3' });
  page = graph.runtime.html();
  assert.ok(page.indexOf('>关联知识2</text>') >= 0);
  assert.ok(page.indexOf('class="network-node__label network-node__label--selected"') >= 0);
  assert.strictEqual(countMatches(page, /class="network-node__label/g), labelCountBefore + 1);
  assert.strictEqual(nodeCirclePositions(page), positionsBefore);
  graph.runtime.click('network-select-node', { nodeId: 'n2' });
  page = graph.runtime.html();
  assert.ok(page.indexOf('>关联知识2</text>') === -1);
  assert.strictEqual(countMatches(page, /class="network-node__label/g), labelCountBefore);
});

test('7B-4 图谱操作提示完整显示在图谱区域之前', function () {
  const fixture = scopeFixture();
  const graph = createGraphRuntime({
    clientWidth: 375,
    stageWidth: 343,
    notes: fixture.notes,
    relations: fixture.relations
  });
  graph.runtime.click('open-network', { id: 'n1' });
  const page = graph.runtime.html();
  const hint = '点击节点查看信息并聚焦其关系边；点击关系边查看关系类型和说明。';
  assert.strictEqual(countMatches(page, new RegExp(hint, 'g')), 1);
  assert.ok(page.indexOf('class="network-help-hint"') >= 0);
  assert.ok(page.indexOf('class="network-help-hint"') < page.indexOf('id="network-stage"'));
  assert.ok(networkCSS.indexOf('.network-help-hint') >= 0);
  assert.ok(networkCSS.indexOf('overflow-wrap: anywhere') >= 0);
});

test('7B-4 筛选移除选中节点并回退中心后关联聚焦仍正确', function () {
  const fixture = scopeFixture();
  const graph = createGraphRuntime({
    clientWidth: 375,
    stageWidth: 343,
    notes: fixture.notes,
    relations: fixture.relations
  });
  graph.runtime.click('open-network', { id: 'n1' });
  graph.runtime.click('network-select-node', { nodeId: 'n2' });
  graph.runtime.change('network-domain-filter', 'cognition');
  const page = graph.runtime.html();
  assert.ok(page.indexOf('network-node--center network-node--selected') >= 0);
  assert.strictEqual(countMatches(page, /<line class="network-edge/g), 1);
  assert.strictEqual(countMatches(page, /network-edge--incident/g), 1);
  assert.strictEqual(countMatches(page, /network-edge--muted/g), 0);
});

test('7B-4 切换领域后关联聚焦随当前图谱更新', function () {
  const fixture = scopeFixture();
  const graph = createGraphRuntime({
    clientWidth: 375,
    stageWidth: 343,
    notes: fixture.notes,
    relations: fixture.relations
  });
  graph.runtime.click('open-network', { id: 'n1' });
  graph.runtime.click('network-select-node', { nodeId: 'n2' });
  graph.runtime.change('network-domain-filter', 'economy');
  const page = graph.runtime.html();
  assert.strictEqual(countMatches(page, /network-node--selected/g), 1);
  assert.strictEqual(countMatches(page, /<line class="network-edge/g), 1);
  assert.strictEqual(countMatches(page, /network-edge--incident/g), 1);
  assert.strictEqual(countMatches(page, /network-edge--muted/g), 0);
});

test('7B-4 查看详情返回后保留节点选择和关联聚焦', function () {
  const fixture = scopeFixture();
  const graph = createGraphRuntime({
    clientWidth: 375,
    stageWidth: 343,
    notes: fixture.notes,
    relations: fixture.relations
  });
  graph.runtime.click('open-network', { id: 'n1' });
  graph.runtime.click('network-select-node', { nodeId: 'n2' });
  graph.runtime.click('network-select-edge', { edgeIndex: '0', edgeKey: 'n1__n2' });
  graph.runtime.click('open-note', { id: 'n2' });
  assert.ok(graph.runtime.html().indexOf('id="view-note-detail"') >= 0);
  graph.runtime.click('back');
  const page = graph.runtime.html();
  assert.ok(page.indexOf('network-node--selected') >= 0);
  assert.ok(page.indexOf('network-node__label--selected') >= 0);
  assert.ok(page.indexOf('data-action="open-note" data-id="n2"') >= 0);
  assert.strictEqual(countMatches(page, /network-edge--selected/g), 1);
  assert.strictEqual(countMatches(page, /network-edge--incident/g), 0);
});

test('7B-4 关联聚焦、标签和操作提示不产生数据写入', function () {
  const fixture = scopeFixture();
  const graph = createGraphRuntime({
    clientWidth: 375,
    stageWidth: 343,
    notes: fixture.notes,
    relations: fixture.relations
  });
  const before = JSON.stringify(graph.runtime.store);
  let saveCalls = 0;
  let setCalls = 0;
  const originalSave = graph.runtime.ctx.__TestDB.save;
  const originalSet = graph.runtime.localStorage.setItem;
  graph.runtime.ctx.__TestDB.save = function () {
    saveCalls += 1;
    return originalSave.apply(this, arguments);
  };
  graph.runtime.localStorage.setItem = function () {
    setCalls += 1;
    return originalSet.apply(this, arguments);
  };
  graph.runtime.click('open-network', { id: 'n1' });
  graph.runtime.click('network-select-node', { nodeId: 'n2' });
  graph.runtime.click('network-select-edge', { edgeIndex: '1', edgeKey: 'n1__n3' });
  graph.runtime.click('network-set-depth', { depth: '2' });
  graph.runtime.change('network-domain-filter', 'economy');
  graph.runtime.change('network-domain-filter', '');
  assert.strictEqual(saveCalls, 0);
  assert.strictEqual(setCalls, 0);
  assert.strictEqual(JSON.stringify(graph.runtime.store), before);
});

test('7B-4 390px 16节点长中文标题逐节点选中后标签不碰撞节点和标签', function () {
  assertDenseLabelGeometry('chinese', 390);
});

test('7B-4 480px 16节点长中文标题逐节点选中后标签不碰撞节点和标签', function () {
  assertDenseLabelGeometry('chinese', 480);
});

test('7B-4 16节点中英文混合标题逐节点选中后标签不碰撞节点和标签', function () {
  assertDenseLabelGeometry('mixed', 390);
});

test('7B-4 16节点英文标题逐节点选中后标签不碰撞节点和标签', function () {
  assertDenseLabelGeometry('english', 390);
});

test('7B-4 480px 16节点中英文混合标题逐节点选中后标签不碰撞节点和标签', function () {
  assertDenseLabelGeometry('mixed', 480);
});

test('7B-4 480px 16节点英文标题逐节点选中后标签不碰撞节点和标签', function () {
  assertDenseLabelGeometry('english', 480);
});

test('7B-4 390px 长中文 n11 能找到已知更优候选', function () {
  const fixture = denseLongLabelFixture('chinese');
  const graph = createGraphRuntime({
    clientWidth: 390,
    stageWidth: 358,
    notes: fixture.notes,
    relations: fixture.relations,
    labelMeasure: testLabelMeasure
  });
  graph.runtime.click('open-network', { id: 'n1' });
  graph.runtime.click('network-select-node', { nodeId: 'n11' });
  const page = graph.runtime.html();
  const geometry = selectedLabelGeometry(page);
  const candidate = minimumCandidateEdge(page, 'n11');
  assert.ok(geometry);
  assert.ok(candidate);
  assert.ok(candidate.minEdge <= 1, 'n11 独立搜索应能找到不超过 1 条边碰撞的候选');
  assert.strictEqual(geometry.edgeHits, candidate.minEdge);
  assert.strictEqual(geometry.selected.width, 107, 'Canvas 测量后应使用 107px，而不是 114px 回退宽度');
});

test('7B-4 480px 长中文 n2、n4、n15 能找到已知更优候选', function () {
  const fixture = denseLongLabelFixture('chinese');
  const graph = createGraphRuntime({
    clientWidth: 480,
    stageWidth: 448,
    notes: fixture.notes,
    relations: fixture.relations,
    labelMeasure: testLabelMeasure
  });
  graph.runtime.click('open-network', { id: 'n1' });
  let alternateAnchorUsed = false;
  ['n2', 'n4', 'n15'].forEach(function (nodeId) {
    graph.runtime.click('network-select-node', { nodeId: nodeId });
    const page = graph.runtime.html();
    const geometry = selectedLabelGeometry(page);
    const candidate = minimumCandidateEdge(page, nodeId);
    assert.ok(geometry);
    assert.ok(candidate);
    assert.strictEqual(candidate.minEdge, 0, nodeId + ' 独立搜索应能找到无关系边碰撞候选');
    assert.strictEqual(geometry.edgeHits, 0, nodeId + ' 应使用无关系边碰撞候选');
    if (geometry.selected.anchor !== candidate.baseAnchor) alternateAnchorUsed = true;
  });
  assert.ok(alternateAnchorUsed, '至少应有一个节点需要使用非 base 锚点');
});

test('7B-4 标签碰撞计入双方各 1.5px 描边并消除四个原重叠场景', function () {
  const cases = [
    { mode: 'chinese', width: 480, nodes: ['n10', 'n13'] },
    { mode: 'mixed', width: 390, nodes: ['n13'] },
    { mode: 'english', width: 390, nodes: ['n13'] }
  ];
  cases.forEach(function (item) {
    const fixture = denseLongLabelFixture(item.mode);
    const graph = createGraphRuntime({
      clientWidth: item.width,
      stageWidth: item.width - 32,
      notes: fixture.notes,
      relations: fixture.relations,
      labelMeasure: testLabelMeasure
    });
    graph.runtime.click('open-network', { id: 'n1' });
    item.nodes.forEach(function (nodeId) {
      graph.runtime.click('network-select-node', { nodeId: nodeId });
      const page = graph.runtime.html();
      const geometry = selectedLabelGeometry(page);
      assert.ok(geometry, item.mode + ' ' + nodeId + ' 应有选中标签');
      assert.strictEqual(geometry.labelHits, 0, item.mode + ' ' + nodeId + ' 不应有双方 1.5px 描边重叠');
      assert.strictEqual(geometry.nodeHits, 0, item.mode + ' ' + nodeId + ' 标签不应与节点碰撞');
      assert.ok(geometry.inBounds, item.mode + ' ' + nodeId + ' 标签应在画布内');
      assert.ok(page.indexOf('network-node__label--degraded') < 0, item.mode + ' ' + nodeId + ' 不应降级');
    });
  });
});

test('7B-4 标签描边与节点实际描边碰撞检测消除已知十处接触', function () {
  const cases = [
    { mode: 'chinese', width: 390, nodes: ['n6', 'n13'] },
    { mode: 'chinese', width: 480, nodes: ['n9', 'n14'] },
    { mode: 'mixed', width: 390, nodes: ['n15', 'n5'] },
    { mode: 'mixed', width: 480, nodes: ['n16', 'n4'] },
    { mode: 'english', width: 390, nodes: ['n15', 'n5'] }
  ];
  cases.forEach(function (item) {
    const fixture = denseLongLabelFixture(item.mode);
    const graph = createGraphRuntime({
      clientWidth: item.width,
      stageWidth: item.width - 32,
      notes: fixture.notes,
      relations: fixture.relations,
      labelMeasure: testLabelMeasure
    });
    graph.runtime.click('open-network', { id: 'n1' });
    item.nodes.forEach(function (nodeId) {
      graph.runtime.click('network-select-node', { nodeId: nodeId });
      const page = graph.runtime.html();
      const geometry = selectedLabelGeometry(page);
      assert.ok(geometry, item.mode + ' ' + nodeId + ' 应有选中标签');
      assert.strictEqual(geometry.nodeHits, 0, item.mode + ' ' + nodeId + ' 标签描边不应碰撞节点描边');
      assert.strictEqual(geometry.labelHits, 0, item.mode + ' ' + nodeId + ' 标签描边不应碰撞其他标签');
      assert.ok(geometry.inBounds, item.mode + ' ' + nodeId + ' 标签应在画布内');
      assert.ok(page.indexOf('network-node__label--degraded') < 0, item.mode + ' ' + nodeId + ' 不应降级');
    });
  });
});

test('7B-4 网络页预留纵向滚动条槽并稳定图表宽度', function () {
  assert.ok(/html:has\(#view-network\)\s*\{[\s\S]*?scrollbar-gutter:\s*stable;/.test(networkCSS));
});

test('7B-4 标签候选全部碰撞时进入明确降级状态而不静默回退', function () {
  const graph = createGraphRuntime({
    clientWidth: 375,
    stageWidth: 343
  });
  const layout = makeSyntheticLayout();
  layout.nodes.forEach(function (node) {
    node.x = 171.5;
    node.y = 171.5;
    node.radius = 160;
  });
  layout.nodes[1].labelVisible = false;
  layout.edges[0].x1 = 171.5;
  layout.edges[0].y1 = 171.5;
  layout.edges[0].x2 = 171.5;
  layout.edges[0].y2 = 171.5;
  graph.runtime.ctx.PKMNetworkUI.layout = function () {
    return layout;
  };
  graph.runtime.click('open-network', { id: 'n1' });
  graph.runtime.click('network-select-node', { nodeId: 'n2' });
  const page = graph.runtime.html();
  assert.ok(page.indexOf('network-node__label--degraded') >= 0);
  assert.ok(page.indexOf('data-label-layout="degraded"') >= 0);
  assert.ok(page.indexOf('选中节点标签空间不足') >= 0);
  assert.ok(page.indexOf('data-network-panel="node"') >= 0);
  assert.ok(page.indexOf('查看知识详情') >= 0);
  const geometry = selectedLabelGeometry(page);
  assert.ok(geometry);
  assert.ok(geometry.labelHits + geometry.nodeHits > 0);
  assert.ok(geometry.inBounds);
});

console.log('');
console.log('network-page-test: ' + passed + ' passed, ' + failed + ' failed');
process.exitCode = failed ? 1 : 0;
