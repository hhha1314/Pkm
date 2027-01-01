// PKM 网页版知识图谱纯布局模块（7B-1R）。
// 本模块只读取 7A 的图数据并生成确定性坐标，不访问 DOM、存储或浏览器 API。
(function (global) {
  'use strict';

  const DEFAULT_WIDTH = 360;
  const DEFAULT_HEIGHT = 360;
  const MIN_NODE_RADIUS = 8;
  const MAX_NODE_RADIUS = 20;
  const NODE_RADIUS_RATIO = 0.052;
  const RING_SAFE_MARGIN = 8;
  const RING_GAP = 0.5;
  const GRID_GAP = 2;
  const LABEL_MAX_CHARS = 8;
  const MAX_LABELS_PER_RING = 4;
  const MAX_GLOBAL_LABELS = 8;

  let graphemeSegmenter = null;
  try {
    if (typeof Intl !== 'undefined' && typeof Intl.Segmenter === 'function') {
      graphemeSegmenter = new Intl.Segmenter(undefined, { granularity: 'grapheme' });
    }
  } catch (error) {
    graphemeSegmenter = null;
  }

  function finiteNumber(value) {
    return typeof value === 'number' && isFinite(value);
  }

  function clamp(value, min, max) {
    return Math.max(min, Math.min(max, value));
  }

  function normalizeDimension(value, fallback) {
    if (finiteNumber(value) && value > 0) return value;
    if (typeof value === 'string' && value.trim() !== '') {
      const parsed = Number(value);
      if (isFinite(parsed) && parsed > 0) return parsed;
    }
    return fallback;
  }

  function compareText(left, right) {
    const a = String(left || '');
    const b = String(right || '');
    if (a < b) return -1;
    if (a > b) return 1;
    return 0;
  }

  function labelUnits(text) {
    const value = String(text || '');
    if (graphemeSegmenter) {
      const units = [];
      const iterator = graphemeSegmenter.segment(value);
      for (const part of iterator) units.push(part.segment);
      return units;
    }
    return Array.from(value);
  }

  function truncateLabel(text, max) {
    const units = labelUnits(text);
    if (units.length <= max) return units.join('');
    return units.slice(0, max).join('') + '…';
  }

  function nodeIdOf(node) {
    if (!node || node.id === undefined || node.id === null) return '';
    return String(node.id);
  }

  function titleOf(node) {
    if (node && typeof node.title === 'string' && node.title.trim() !== '') return node.title;
    return '未命名知识';
  }

  function degreeOf(node) {
    return finiteNumber(node && node.degree) && node.degree > 0 ? node.degree : 0;
  }

  function pairKeyOf(fromId, toId) {
    return [fromId, toId].sort().join('__');
  }

  function compareBasic(a, b) {
    if (a.degree !== b.degree) return b.degree - a.degree;
    const titleOrder = compareText(a.title, b.title);
    if (titleOrder !== 0) return titleOrder;
    return compareText(a.id, b.id);
  }

  function compareNodesForLayout(a, b, distanceMap) {
    const distanceA = distanceMap[a.id] || 0;
    const distanceB = distanceMap[b.id] || 0;
    if (distanceA !== distanceB) return distanceA - distanceB;
    return compareBasic(a, b);
  }

  function buildAdjacency(nodeMap, edges) {
    const adjacency = Object.create(null);
    Object.keys(nodeMap).forEach(function (id) { adjacency[id] = []; });
    (Array.isArray(edges) ? edges : []).forEach(function (edge) {
      if (!edge || typeof edge !== 'object') return;
      const fromId = edge.fromId === undefined || edge.fromId === null ? '' : String(edge.fromId);
      const toId = edge.toId === undefined || edge.toId === null ? '' : String(edge.toId);
      if (!fromId || !toId || fromId === toId) return;
      if (!adjacency[fromId] || !adjacency[toId]) return;
      adjacency[fromId].push(toId);
      adjacency[toId].push(fromId);
    });
    return adjacency;
  }

  function bfsDistances(anchorId, adjacency) {
    const distances = Object.create(null);
    const queue = [anchorId];
    distances[anchorId] = 0;
    let head = 0;
    while (head < queue.length) {
      const id = queue[head];
      head += 1;
      const nextDistance = distances[id] + 1;
      const neighbors = adjacency[id] || [];
      for (let i = 0; i < neighbors.length; i += 1) {
        const neighborId = neighbors[i];
        if (Object.prototype.hasOwnProperty.call(distances, neighborId)) continue;
        distances[neighborId] = nextDistance;
        queue.push(neighborId);
      }
    }
    return distances;
  }

  function edgeStatsOf(graph, edgeCount) {
    const source = graph && graph.edgeStats && typeof graph.edgeStats === 'object' ? graph.edgeStats : null;
    const availableCount = source && finiteNumber(source.availableCount)
      ? source.availableCount
      : edgeCount;
    const displayedCount = source && finiteNumber(source.displayedCount)
      ? source.displayedCount
      : edgeCount;
    const truncatedCount = source && finiteNumber(source.truncatedCount)
      ? source.truncatedCount
      : Math.max(0, availableCount - displayedCount);
    const truncated = source && typeof source.truncated === 'boolean'
      ? source.truncated
      : truncatedCount > 0;
    return {
      availableCount: availableCount,
      displayedCount: displayedCount,
      truncatedCount: truncatedCount,
      truncated: truncated
    };
  }

  function nodeStatsOf(graph, inputNodeCount) {
    const availableCount = graph && finiteNumber(graph.availableCount)
      ? graph.availableCount
      : inputNodeCount;
    const displayedCount = inputNodeCount;
    const truncatedCount = Math.max(0, availableCount - displayedCount);
    const truncated = graph && typeof graph.truncated === 'boolean'
      ? graph.truncated
      : truncatedCount > 0;
    return {
      availableCount: availableCount,
      displayedCount: displayedCount,
      truncatedCount: truncatedCount,
      truncated: truncated
    };
  }

  function ringCapacity(radius, separation) {
    if (!(radius > 0) || !(separation > 0)) return 0;
    let capacity = 1;
    while (capacity < 512) {
      const next = capacity + 1;
      const chord = 2 * radius * Math.sin(Math.PI / next);
      if (chord + 1e-9 < separation) break;
      capacity = next;
    }
    return capacity;
  }

  function allocateCounts(total, capacities) {
    const counts = capacities.map(function () { return 0; });
    if (!capacities.length || total <= 0) return counts;
    let totalCapacity = 0;
    capacities.forEach(function (capacity) { totalCapacity += capacity; });
    if (total > totalCapacity) return null;
    let assigned = 0;
    capacities.forEach(function (capacity, index) {
      const exact = total * capacity / totalCapacity;
      counts[index] = Math.floor(exact);
      assigned += counts[index];
    });
    let remaining = total - assigned;
    while (remaining > 0) {
      let bestIndex = -1;
      let bestFraction = -Infinity;
      for (let i = 0; i < capacities.length; i += 1) {
        if (counts[i] >= capacities[i]) continue;
        const exact = total * capacities[i] / totalCapacity;
        const fraction = exact - counts[i];
        if (fraction > bestFraction + 1e-12 ||
            (Math.abs(fraction - bestFraction) <= 1e-12 && (bestIndex < 0 || i < bestIndex))) {
          bestIndex = i;
          bestFraction = fraction;
        }
      }
      if (bestIndex < 0) return null;
      counts[bestIndex] += 1;
      remaining -= 1;
    }
    return counts;
  }

  function planRadialRings(n1, n2, nodeRadius, maxRing) {
    const separation = 2 * nodeRadius + RING_GAP;
    if (n1 === 0 && n2 === 0) {
      return {
        k: 0,
        k1: 0,
        k2: 0,
        radii: [],
        capacities: [],
        separation: separation
      };
    }
    if (!(maxRing >= separation - 1e-9)) return null;
    let maxK = 0;
    for (let k = 1; k <= 64; k += 1) {
      const first = maxRing - (k - 1) * separation;
      if (first < separation - 1e-9) break;
      maxK = k;
    }
    for (let k = 1; k <= maxK; k += 1) {
      const first = maxRing - (k - 1) * separation;
      const radii = [];
      const capacities = [];
      for (let i = 0; i < k; i += 1) {
        const radius = first + i * separation;
        radii.push(radius);
        capacities.push(ringCapacity(radius, separation));
      }
      let choices = [];
      if (n1 === 0) choices = [0];
      else if (n2 === 0) choices = [k];
      else {
        for (let k1 = 1; k1 < k; k1 += 1) choices.push(k1);
      }
      for (let c = 0; c < choices.length; c += 1) {
        const k1 = choices[c];
        const k2 = k - k1;
        if ((n1 > 0 && k1 === 0) || (n2 > 0 && k2 === 0)) continue;
        let cap1 = 0;
        let cap2 = 0;
        for (let i = 0; i < k; i += 1) {
          if (i < k1) cap1 += capacities[i];
          else cap2 += capacities[i];
        }
        if (cap1 >= n1 && cap2 >= n2) {
          return {
            k: k,
            k1: k1,
            k2: k2,
            radii: radii,
            capacities: capacities,
            separation: separation
          };
        }
      }
    }
    return null;
  }

  function compareComponents(a, b) {
    if (a.members.length !== b.members.length) return b.members.length - a.members.length;
    const degreeOrder = b.root.degree - a.root.degree;
    if (degreeOrder !== 0) return degreeOrder;
    const titleOrder = compareText(a.root.title, b.root.title);
    if (titleOrder !== 0) return titleOrder;
    return compareText(a.root.id, b.root.id);
  }

  function findComponents(nodeList, adjacency) {
    const ordered = nodeList.slice().sort(compareBasic);
    const visited = Object.create(null);
    const components = [];

    ordered.forEach(function (start) {
      if (visited[start.id]) return;
      const members = [];
      const queue = [start.id];
      visited[start.id] = true;
      let head = 0;
      while (head < queue.length) {
        const id = queue[head];
        head += 1;
        const node = nodeList.filter(function (item) { return item.id === id; })[0];
        if (node) members.push(node);
        const neighbors = adjacency[id] || [];
        for (let i = 0; i < neighbors.length; i += 1) {
          const neighborId = neighbors[i];
          if (visited[neighborId]) continue;
          visited[neighborId] = true;
          queue.push(neighborId);
        }
      }
      members.sort(compareBasic);
      const root = members[0];
      components.push({
        root: root,
        members: members,
        distances: bfsDistances(root.id, adjacency)
      });
    });

    components.forEach(function (component) {
      component.root = component.members[0];
      component.id = component.root.id;
      component.distances = bfsDistances(component.root.id, adjacency);
    });
    components.sort(compareComponents);
    components.forEach(function (component, index) {
      component.index = index;
    });
    return components;
  }

  function planComponentGrid(components, width, height, nodeRadius) {
    const separation = 2 * nodeRadius + RING_GAP;
    const pad = nodeRadius + GRID_GAP;
    const count = components.length;
    if (!count) {
      return {
        cols: 0,
        rows: 0,
        cellWidth: width,
        cellHeight: height,
        pad: pad,
        separation: separation,
        details: []
      };
    }
    const cols = Math.ceil(Math.sqrt(count));
    const rows = Math.ceil(count / cols);
    const cellWidth = width / cols;
    const cellHeight = height / rows;
    if (cellWidth < 2 * pad - 1e-9 || cellHeight < 2 * pad - 1e-9) return null;
    const details = [];
    for (let i = 0; i < components.length; i += 1) {
      const size = components[i].members.length;
      const localCols = Math.ceil(Math.sqrt(size));
      const localRows = Math.ceil(size / localCols);
      let stepX = 0;
      let stepY = 0;
      if (localCols > 1) {
        stepX = (cellWidth - 2 * pad) / (localCols - 1);
        if (stepX < separation - 1e-9) return null;
      }
      if (localRows > 1) {
        stepY = (cellHeight - 2 * pad) / (localRows - 1);
        if (stepY < separation - 1e-9) return null;
      }
      details.push({
        cols: localCols,
        rows: localRows,
        stepX: stepX,
        stepY: stepY
      });
    }
    return {
      cols: cols,
      rows: rows,
      cellWidth: cellWidth,
      cellHeight: cellHeight,
      pad: pad,
      separation: separation,
      details: details
    };
  }

  // 7A 的 graph.edges 保证同一 pair 最多一条 confirmed 边。
  // 这里只处理合法 7A 边，不扩展为任意多重边通用图引擎。
  function collectLayoutEdges(inputEdges, nodeMap) {
    const seenEdges = Object.create(null);
    const records = [];
    let skippedInvalidEdges = 0;
    let skippedDanglingEdges = 0;
    let skippedDuplicateEdges = 0;

    inputEdges.forEach(function (rawEdge, index) {
      if (!rawEdge || typeof rawEdge !== 'object') {
        skippedInvalidEdges += 1;
        return;
      }
      const fromId = rawEdge.fromId === undefined || rawEdge.fromId === null ? '' : String(rawEdge.fromId);
      const toId = rawEdge.toId === undefined || rawEdge.toId === null ? '' : String(rawEdge.toId);
      if (!fromId || !toId || fromId === toId) {
        skippedInvalidEdges += 1;
        return;
      }
      if (!nodeMap[fromId] || !nodeMap[toId]) {
        skippedDanglingEdges += 1;
        return;
      }
      const pairKey = pairKeyOf(fromId, toId);
      if (seenEdges[pairKey]) {
        skippedDuplicateEdges += 1;
        return;
      }
      seenEdges[pairKey] = true;
      records.push({
        id: rawEdge.id === undefined || rawEdge.id === null || String(rawEdge.id) === ''
          ? 'edge_' + pairKey
          : String(rawEdge.id),
        fromId: fromId,
        toId: toId,
        pairKey: pairKey,
        relationType: rawEdge.relationType === undefined || rawEdge.relationType === null || rawEdge.relationType === ''
          ? 'other'
          : String(rawEdge.relationType),
        legacy: Boolean(rawEdge.legacy),
        sourceIndex: index
      });
    });

    return {
      records: records,
      skippedInvalid: skippedInvalidEdges,
      skippedDangling: skippedDanglingEdges,
      skippedDuplicate: skippedDuplicateEdges
    };
  }

  function capacityInfo(mode, fits, reason, nodeRadius, maxRing, separation, ringCount, componentCount) {
    return {
      fits: fits,
      reason: reason,
      nodeRadius: nodeRadius,
      minNodeRadius: MIN_NODE_RADIUS,
      maxRing: maxRing,
      separation: separation,
      ringCount: ringCount,
      componentCount: componentCount,
      mode: mode
    };
  }

  function layout(graph, options) {
    const opts = options && typeof options === 'object' && !Array.isArray(options) ? options : {};
    const width = normalizeDimension(opts.width, DEFAULT_WIDTH);
    const height = normalizeDimension(opts.height, DEFAULT_HEIGHT);
    const source = graph && typeof graph === 'object' && !Array.isArray(graph) ? graph : {};
    const inputNodes = Array.isArray(source.nodes) ? source.nodes : [];
    const inputEdges = Array.isArray(source.edges) ? source.edges : [];
    const base = Math.min(width, height);
    const nodeRadius = clamp(base * NODE_RADIUS_RATIO, MIN_NODE_RADIUS, MAX_NODE_RADIUS);
    const centerX = width / 2;
    const centerY = height / 2;
    const maxRing = Math.max(0, base / 2 - nodeRadius - RING_SAFE_MARGIN);
    const separation = 2 * nodeRadius + RING_GAP;

    const normalizedNodes = [];
    const nodeMap = Object.create(null);
    let skippedInvalidNodes = 0;
    let skippedDuplicateNodes = 0;

    inputNodes.forEach(function (rawNode) {
      if (!rawNode || typeof rawNode !== 'object') {
        skippedInvalidNodes += 1;
        return;
      }
      const id = nodeIdOf(rawNode);
      if (!id) {
        skippedInvalidNodes += 1;
        return;
      }
      if (Object.prototype.hasOwnProperty.call(nodeMap, id)) {
        skippedDuplicateNodes += 1;
        return;
      }
      const node = {
        id: id,
        title: titleOf(rawNode),
        degree: degreeOf(rawNode),
        rawDistance: finiteNumber(rawNode.distance) ? rawNode.distance : null
      };
      nodeMap[id] = node;
      normalizedNodes.push(node);
    });

    const nodeBaseStats = nodeStatsOf(source, inputNodes.length);
    const edgeStats = edgeStatsOf(source, inputEdges.length);

    if (!normalizedNodes.length) {
      return {
        width: width,
        height: height,
        center: { x: centerX, y: centerY },
        centerId: '',
        anchorId: '',
        isGlobal: true,
        layoutMode: 'empty',
        status: 'ok',
        fits: true,
        capacityReason: '',
        ringRadii: { inner: 0, outer: 0 },
        rings: [],
        components: [],
        componentCount: 0,
        nodeRadius: nodeRadius,
        nodes: [],
        edges: [],
        nodeMap: Object.create(null),
        availableCount: nodeBaseStats.availableCount,
        displayedCount: nodeBaseStats.displayedCount,
        truncatedCount: nodeBaseStats.truncatedCount,
        truncated: nodeBaseStats.truncated,
        nodeStats: {
          availableCount: nodeBaseStats.availableCount,
          displayedCount: nodeBaseStats.displayedCount,
          truncatedCount: nodeBaseStats.truncatedCount,
          truncated: nodeBaseStats.truncated,
          layoutCount: 0,
          retainedCount: 0,
          skippedInvalid: skippedInvalidNodes,
          skippedDuplicate: skippedDuplicateNodes
        },
        edgeStats: edgeStats,
        edgeLayoutStats: {
          inputCount: inputEdges.length,
          layoutCount: 0,
          retainedCount: 0,
          skippedInvalid: 0,
          skippedDangling: inputEdges.length,
          skippedDuplicate: 0
        },
        capacity: capacityInfo('empty', true, '', nodeRadius, maxRing, separation, 0, 0),
        maxNodes: source.maxNodes,
        maxEdges: source.maxEdges
      };
    }

    function validCenter(value) {
      if (value === undefined || value === null) return '';
      const id = String(value);
      return Object.prototype.hasOwnProperty.call(nodeMap, id) ? id : '';
    }

    let centerId = validCenter(source.centerId);
    if (!centerId) centerId = validCenter(opts.centerId);
    let anchorId = centerId;
    if (!anchorId) {
      anchorId = normalizedNodes.slice().sort(compareBasic)[0].id;
    }

    const adjacency = buildAdjacency(nodeMap, inputEdges);
    const bfs = bfsDistances(anchorId, adjacency);
    const distances = Object.create(null);
    normalizedNodes.forEach(function (node) {
      if (node.id === anchorId) {
        distances[node.id] = 0;
      } else if (centerId && node.rawDistance !== null) {
        if (node.rawDistance === 0) {
          const fallback = bfs[node.id];
          distances[node.id] = fallback === 1 || fallback === 2 ? fallback : 1;
        } else {
          distances[node.id] = node.rawDistance >= 2 ? 2 : 1;
        }
      } else {
        const fallback = bfs[node.id];
        distances[node.id] = fallback === 1 || fallback === 2 ? fallback : 2;
      }
    });

    const sortedNodes = normalizedNodes.slice().sort(function (a, b) {
      return compareNodesForLayout(a, b, distances);
    });

    const nodesByDistance = { 1: [], 2: [] };
    sortedNodes.forEach(function (node) {
      if (distances[node.id] === 1) nodesByDistance[1].push(node);
      else if (distances[node.id] === 2) nodesByDistance[2].push(node);
    });

    let components = [];
    if (!centerId) components = findComponents(normalizedNodes, adjacency);
    const layoutMode = !centerId && components.length > 1 ? 'components' : 'radial';
    let ringPlan = null;
    let gridPlan = null;
    let failureReason = '';

    if (layoutMode === 'radial') {
      if (width < 2 * nodeRadius || height < 2 * nodeRadius) {
        failureReason = 'canvas_too_small';
      } else {
        ringPlan = planRadialRings(nodesByDistance[1].length, nodesByDistance[2].length, nodeRadius, maxRing);
        if (!ringPlan) failureReason = 'radial_capacity';
      }
    } else {
      gridPlan = planComponentGrid(components, width, height, nodeRadius);
      if (!gridPlan) failureReason = 'component_grid_capacity';
    }

    const fits = !failureReason;
    const componentByNode = Object.create(null);
    components.forEach(function (component) {
      component.members.forEach(function (node) {
        componentByNode[node.id] = component;
      });
    });

    const edgeData = collectLayoutEdges(inputEdges, nodeMap);
    const positions = Object.create(null);
    const labels = Object.create(null);
    const ringRecords = [];

    if (fits && layoutMode === 'radial') {
      const ringNodes = ringPlan.radii.map(function () { return []; });
      const remaining = nodesByDistance[1].slice();
      const n1 = remaining.length;
      const n2 = nodesByDistance[2].length;

      if (ringPlan.k1 > 0) {
        const capacities = ringPlan.capacities.slice(0, ringPlan.k1);
        const counts = allocateCounts(n1, capacities);
        let cursor = 0;
        for (let i = 0; i < ringPlan.k1; i += 1) {
          ringNodes[i] = remaining.slice(cursor, cursor + counts[i]);
          cursor += counts[i];
        }
      }

      if (ringPlan.k2 > 0) {
        const capacities = ringPlan.capacities.slice(ringPlan.k1);
        const counts = allocateCounts(n2, capacities);
        let cursor = 0;
        const remainingTwo = nodesByDistance[2].slice();
        for (let i = 0; i < ringPlan.k2; i += 1) {
          const ringIndex = ringPlan.k1 + i;
          ringNodes[ringIndex] = remainingTwo.slice(cursor, cursor + counts[i]);
          cursor += counts[i];
        }
      }

      for (let ringIndex = 0; ringIndex < ringPlan.radii.length; ringIndex += 1) {
        const ring = ringNodes[ringIndex];
        const radius = ringPlan.radii[ringIndex];
        const labelStep = Math.max(1, Math.ceil(ring.length / MAX_LABELS_PER_RING));
        ringRecords.push({
          index: ringIndex,
          distance: ringIndex < ringPlan.k1 ? 1 : 2,
          radius: radius,
          capacity: ringPlan.capacities[ringIndex],
          count: ring.length
        });
        for (let i = 0; i < ring.length; i += 1) {
          const node = ring[i];
          const angle = -Math.PI / 2 + (i * Math.PI * 2 / ring.length);
          positions[node.id] = {
            x: centerX + Math.cos(angle) * radius,
            y: centerY + Math.sin(angle) * radius,
            ring: ringIndex < ringPlan.k1 ? 1 : 2,
            ringIndex: ringIndex,
            ringRadius: radius,
            placed: true
          };
          labels[node.id] = {
            labelVisible: i % labelStep === 0,
            labelText: truncateLabel(node.title, LABEL_MAX_CHARS),
            labelTruncated: truncateLabel(node.title, LABEL_MAX_CHARS) !== node.title
          };
        }
      }

      sortedNodes.forEach(function (node) {
        if (node.id !== anchorId) return;
        positions[node.id] = {
          x: centerX,
          y: centerY,
          ring: 0,
          ringIndex: -1,
          ringRadius: 0,
          placed: true
        };
        labels[node.id] = {
          labelVisible: true,
          labelText: node.title,
          labelTruncated: false
        };
      });
    }

    if (fits && layoutMode === 'components') {
      for (let c = 0; c < components.length; c += 1) {
        const component = components[c];
        const detail = gridPlan.details[c];
        const cellCol = c % gridPlan.cols;
        const cellRow = Math.floor(c / gridPlan.cols);
        const cellX = cellCol * gridPlan.cellWidth;
        const cellY = cellRow * gridPlan.cellHeight;
        for (let i = 0; i < component.members.length; i += 1) {
          const node = component.members[i];
          const row = Math.floor(i / detail.cols);
          const col = i % detail.cols;
          const x = detail.cols === 1
            ? cellX + gridPlan.cellWidth / 2
            : cellX + gridPlan.pad + col * detail.stepX;
          const y = detail.rows === 1
            ? cellY + gridPlan.cellHeight / 2
            : cellY + gridPlan.pad + row * detail.stepY;
          positions[node.id] = {
            x: x,
            y: y,
            ring: null,
            ringIndex: null,
            ringRadius: null,
            placed: true
          };
          const localDistance = component.distances[node.id];
          const componentDistance = localDistance === 1 ? 1 : localDistance === 2 ? 2 : localDistance === 0 ? 0 : 2;
          positions[node.id].componentId = component.id;
          positions[node.id].componentIndex = c;
          positions[node.id].componentDistance = componentDistance;
          positions[node.id].isComponentAnchor = node.id === component.root.id;
        }
      }
    }

    if (!fits) {
      sortedNodes.forEach(function (node) {
        positions[node.id] = {
          x: null,
          y: null,
          ring: null,
          ringIndex: null,
          ringRadius: null,
          placed: false
        };
        labels[node.id] = {
          labelVisible: false,
          labelText: node.id === centerId
            ? node.title
            : truncateLabel(node.title, LABEL_MAX_CHARS),
          labelTruncated: node.id === centerId
            ? false
            : truncateLabel(node.title, LABEL_MAX_CHARS) !== node.title
        };
        if (layoutMode === 'components' && componentByNode[node.id]) {
          const component = componentByNode[node.id];
          const localDistance = component.distances[node.id];
          positions[node.id].componentId = component.id;
          positions[node.id].componentIndex = component.index;
          positions[node.id].componentDistance = localDistance === 1 ? 1 : localDistance === 2 ? 2 : localDistance === 0 ? 0 : 2;
          positions[node.id].isComponentAnchor = node.id === component.root.id;
        }
      });
    }

    if (fits && layoutMode === 'components') {
      const labelStep = Math.max(1, Math.ceil(sortedNodes.length / MAX_GLOBAL_LABELS));
      sortedNodes.forEach(function (node, index) {
        const labelText = truncateLabel(node.title, LABEL_MAX_CHARS);
        labels[node.id] = {
          labelVisible: index % labelStep === 0,
          labelText: labelText,
          labelTruncated: labelText !== node.title
        };
      });
    }

    const layoutNodes = sortedNodes.map(function (node) {
      const position = positions[node.id] || { x: null, y: null, placed: false };
      const label = labels[node.id] || {
        labelVisible: false,
        labelText: truncateLabel(node.title, LABEL_MAX_CHARS),
        labelTruncated: truncateLabel(node.title, LABEL_MAX_CHARS) !== node.title
      };
      const component = componentByNode[node.id];
      const localDistance = component ? component.distances[node.id] : undefined;
      const componentDistance = localDistance === 1 ? 1 : localDistance === 2 ? 2 : localDistance === 0 ? 0 : null;
      return {
        id: node.id,
        x: position.x,
        y: position.y,
        radius: nodeRadius,
        distance: distances[node.id],
        degree: node.degree,
        title: node.title,
        labelVisible: label.labelVisible,
        labelText: label.labelText,
        labelTruncated: label.labelTruncated,
        ring: position.ring,
        ringIndex: position.ringIndex,
        ringRadius: position.ringRadius,
        isCenter: Boolean(centerId) && node.id === centerId,
        isAnchor: node.id === anchorId,
        isComponentAnchor: Boolean(position.isComponentAnchor) ||
          Boolean(component && node.id === component.root.id),
        componentId: position.componentId || (component ? component.id : null),
        componentIndex: position.componentIndex !== undefined
          ? position.componentIndex
          : (component ? component.index : -1),
        componentDistance: position.componentDistance !== undefined
          ? position.componentDistance
          : componentDistance,
        placed: Boolean(position.placed)
      };
    });

    const layoutNodeMap = Object.create(null);
    layoutNodes.forEach(function (node) { layoutNodeMap[node.id] = node; });

    const layoutEdges = edgeData.records.map(function (record) {
      const fromNode = layoutNodeMap[record.fromId];
      const toNode = layoutNodeMap[record.toId];
      const placed = Boolean(fits && fromNode && toNode && fromNode.placed && toNode.placed);
      return {
        id: record.id,
        fromId: record.fromId,
        toId: record.toId,
        pairKey: record.pairKey,
        x1: placed ? fromNode.x : null,
        y1: placed ? fromNode.y : null,
        x2: placed ? toNode.x : null,
        y2: placed ? toNode.y : null,
        relationType: record.relationType,
        legacy: record.legacy,
        sourceIndex: record.sourceIndex,
        placed: placed
      };
    });

    let ringRadii = { inner: 0, outer: 0 };
    if (fits && ringRecords.length) {
      ringRadii = {
        inner: ringRecords[0].radius,
        outer: ringRecords[ringRecords.length - 1].radius
      };
    }

    const componentRecordsOut = components.map(function (component, index) {
      const detail = gridPlan && gridPlan.details ? gridPlan.details[index] : null;
      const cellCol = gridPlan ? index % gridPlan.cols : 0;
      const cellRow = gridPlan ? Math.floor(index / gridPlan.cols) : 0;
      return {
        id: component.id,
        index: index,
        anchorId: component.root.id,
        size: component.members.length,
        cols: detail ? detail.cols : null,
        rows: detail ? detail.rows : null,
        cell: gridPlan ? {
          x: cellCol * gridPlan.cellWidth,
          y: cellRow * gridPlan.cellHeight,
          width: gridPlan.cellWidth,
          height: gridPlan.cellHeight
        } : null,
        nodeIds: component.members.map(function (node) { return node.id; })
      };
    });

    const placedNodeCount = layoutNodes.filter(function (node) { return node.placed; }).length;
    const placedEdgeCount = layoutEdges.filter(function (edge) { return edge.placed; }).length;

    return {
      width: width,
      height: height,
      center: { x: centerX, y: centerY },
      centerId: centerId,
      anchorId: anchorId,
      isGlobal: !centerId,
      layoutMode: layoutMode,
      status: fits ? 'ok' : 'capacity_exceeded',
      fits: fits,
      capacityReason: failureReason,
      ringRadii: ringRadii,
      rings: fits && layoutMode === 'radial' ? ringRecords : [],
      components: componentRecordsOut,
      componentCount: components.length,
      nodeRadius: nodeRadius,
      nodes: layoutNodes,
      edges: layoutEdges,
      nodeMap: layoutNodeMap,
      availableCount: nodeBaseStats.availableCount,
      displayedCount: nodeBaseStats.displayedCount,
      truncatedCount: nodeBaseStats.truncatedCount,
      truncated: nodeBaseStats.truncated,
      nodeStats: {
        availableCount: nodeBaseStats.availableCount,
        displayedCount: nodeBaseStats.displayedCount,
        truncatedCount: nodeBaseStats.truncatedCount,
        truncated: nodeBaseStats.truncated,
        layoutCount: placedNodeCount,
        retainedCount: layoutNodes.length,
        skippedInvalid: skippedInvalidNodes,
        skippedDuplicate: skippedDuplicateNodes
      },
      edgeStats: edgeStats,
      edgeLayoutStats: {
        inputCount: inputEdges.length,
        layoutCount: placedEdgeCount,
        retainedCount: layoutEdges.length,
        skippedInvalid: edgeData.skippedInvalid,
        skippedDangling: edgeData.skippedDangling,
        skippedDuplicate: edgeData.skippedDuplicate
      },
      capacity: capacityInfo(
        layoutMode,
        fits,
        failureReason,
        nodeRadius,
        maxRing,
        separation,
        ringRecords.length,
        components.length
      ),
      maxNodes: source.maxNodes,
      maxEdges: source.maxEdges
    };
  }

  const api = {
    layout: layout
  };

  global.PKMNetworkUI = api;
  if (typeof globalThis !== 'undefined') globalThis.PKMNetworkUI = api;
  if (typeof module !== 'undefined' && module.exports) module.exports = api;
})(typeof globalThis !== 'undefined' ? globalThis : this);
