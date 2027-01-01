// PKM 网页版知识网络：7A 只读图数据与诊断基础。
// 本阶段不渲染界面、不修改知识/关系、不写入存储、不依赖外部图库。
(function (global) {
  'use strict';

  const VALID_STATUSES = {
    confirmed: true,
    pending: true,
    rejected: true
  };
  const VALID_RELATION_TYPES = {
    causal: true,
    similarity: true,
    contrast: true,
    common_principle: true,
    composition: true,
    application: true,
    dependency: true,
    other: true
  };
  const VALID_SOURCES = {
    manual: true,
    ai: true
  };
  const DEFAULT_MAX_EDGES = 96;

  function pairKey(idA, idB) {
    return [String(idA || ''), String(idB || '')].sort().join('__');
  }

  function effectiveStatus(relation) {
    if (!relation) return 'confirmed';
    if (relation.status === undefined || relation.status === null || relation.status === '') return 'confirmed';
    return String(relation.status);
  }

  function isConfirmedRelation(relation) {
    return effectiveStatus(relation) === 'confirmed';
  }

  function noteMapOf(notes) {
    const map = Object.create(null);
    (Array.isArray(notes) ? notes : []).forEach(function (note) {
      if (!note || note.id === undefined || note.id === null || String(note.id) === '') return;
      map[String(note.id)] = note;
    });
    return map;
  }

  function relationIdOf(relation, fallback) {
    if (relation && relation.id !== undefined && relation.id !== null && String(relation.id) !== '') {
      return String(relation.id);
    }
    return fallback;
  }

  function dateValue(value) {
    if (!value) return 0;
    const time = new Date(value).getTime();
    return isNaN(time) ? 0 : time;
  }

  function compareText(left, right) {
    const a = String(left || '');
    const b = String(right || '');
    if (a < b) return -1;
    if (a > b) return 1;
    return 0;
  }

  function normalizeMaxEdges(value) {
    if (typeof value !== 'number' && typeof value !== 'string') return DEFAULT_MAX_EDGES;
    if (typeof value === 'string' && value.trim() === '') return DEFAULT_MAX_EDGES;
    const number = Number(value);
    if (!isFinite(number) || number < 0) return DEFAULT_MAX_EDGES;
    return Math.floor(number);
  }

  function sortEdgesForDisplay(edges, degreeMap, centerId, distanceMap) {
    return edges.slice().sort(function (a, b) {
      function priority(edge) {
        if (!centerId) return 0;
        if (edge.fromId === centerId || edge.toId === centerId) return 0;
        const fromDistance = distanceMap[edge.fromId] || 0;
        const toDistance = distanceMap[edge.toId] || 0;
        if (fromDistance === 1 && toDistance === 1) return 1;
        return 2;
      }
      const priorityA = priority(a);
      const priorityB = priority(b);
      if (priorityA !== priorityB) return priorityA - priorityB;
      const degreeA = (degreeMap[a.fromId] || 0) + (degreeMap[a.toId] || 0);
      const degreeB = (degreeMap[b.fromId] || 0) + (degreeMap[b.toId] || 0);
      if (degreeA !== degreeB) return degreeB - degreeA;
      if (a.legacy !== b.legacy) return a.legacy ? 1 : -1;
      const pairOrder = compareText(a.pairKey, b.pairKey);
      if (pairOrder !== 0) return pairOrder;
      return compareText(a.id, b.id);
    });
  }

  // 一次读取后生成完整、去重后的有效边和诊断信息。
  // 返回的 edges 只包含 confirmed（含旧数据缺省 status）与 relatedIds 派生的历史边。
  function collect(notes, relations) {
    const noteList = Array.isArray(notes) ? notes : [];
    const relationList = Array.isArray(relations) ? relations : [];
    const noteMap = noteMapOf(noteList);
    const edges = [];
    const anyRelationPair = Object.create(null);
    const seenRelationPairs = Object.create(null);
    const seenConfirmedEdges = Object.create(null);
    const seenLegacyPairs = Object.create(null);
    const pairStatus = Object.create(null);
    const relatedIdSets = Object.create(null);
    const relatedIdsLength = Object.create(null);
    const legacySides = Object.create(null);
    const diagnostics = {
      relations: {
        total: 0,
        confirmed: 0,
        pending: 0,
        rejected: 0,
        unknownStatus: 0,
        unknownType: 0,
        unknownSource: 0,
        self: 0,
        dangling: 0,
        duplicates: 0,
        malformed: 0,
        usableEdges: 0
      },
      relatedIds: {
        totalRefs: 0,
        selfRefs: 0,
        danglingRefs: 0,
        duplicateRefs: 0,
        legacyEdges: 0
      },
      graph: {
        edges: 0,
        confirmed: 0,
        legacy: 0
      },
      consistency: {
        confirmedBothSides: 0,
        confirmedOneSideMissing: 0,
        confirmedBothSidesMissing: 0,
        pendingInRelatedIds: 0,
        rejectedInRelatedIds: 0,
        legacyBothSides: 0,
        legacyOneSide: 0,
        unverifiedMissing: 0,
        // Deprecated compatibility alias is defined below as a dynamic
        // getter/setter. It always reads and writes unverifiedMissing.
      },
      issues: [],
      consistencyIssues: []
    };

    // Deprecated compatibility alias. Do not add these two fields together.
    Object.defineProperty(diagnostics.consistency, 'uncertainDueToLimit', {
      enumerable: true,
      configurable: true,
      get: function () {
        return diagnostics.consistency.unverifiedMissing;
      },
      set: function (value) {
        diagnostics.consistency.unverifiedMissing = value;
      }
    });

    relationList.forEach(function (relation, index) {
      diagnostics.relations.total += 1;
      if (!relation || typeof relation !== 'object' || Array.isArray(relation)) {
        diagnostics.relations.malformed += 1;
        diagnostics.issues.push({ kind: 'malformed_relation', index: index });
        return;
      }

      const fromId = relation.fromId === undefined || relation.fromId === null ? '' : String(relation.fromId);
      const toId = relation.toId === undefined || relation.toId === null ? '' : String(relation.toId);
      const relationId = relationIdOf(relation, '');

      if (!fromId || !toId) {
        diagnostics.relations.dangling += 1;
        diagnostics.issues.push({
          kind: 'dangling_relation',
          index: index,
          relationId: relationId,
          fromId: fromId,
          toId: toId
        });
        return;
      }

      if (fromId === toId) {
        diagnostics.relations.self += 1;
        diagnostics.issues.push({
          kind: 'self_relation',
          index: index,
          relationId: relationId,
          noteId: fromId
        });
        return;
      }

      if (!noteMap[fromId] || !noteMap[toId]) {
        diagnostics.relations.dangling += 1;
        diagnostics.issues.push({
          kind: 'dangling_relation',
          index: index,
          relationId: relationId,
          fromId: fromId,
          toId: toId
        });
        return;
      }

      const key = pairKey(fromId, toId);
      // 只要存在任意显式关系记录，就不再从 relatedIds 派生历史边。
      anyRelationPair[key] = true;

      if (seenRelationPairs[key]) {
        diagnostics.relations.duplicates += 1;
        diagnostics.issues.push({
          kind: 'duplicate_relation',
          index: index,
          relationId: relationId,
          pairKey: key
        });
      } else {
        seenRelationPairs[key] = true;
      }

      const relationType = relation.relationType === undefined || relation.relationType === null || relation.relationType === ''
        ? 'other'
        : String(relation.relationType);
      if (!VALID_RELATION_TYPES[relationType]) {
        diagnostics.relations.unknownType += 1;
        diagnostics.issues.push({
          kind: 'unknown_relation_type',
          index: index,
          relationId: relationId,
          pairKey: key,
          relationType: relationType
        });
      }

      const source = relation.source === undefined || relation.source === null || relation.source === ''
        ? 'manual'
        : String(relation.source);
      if (!VALID_SOURCES[source]) {
        diagnostics.relations.unknownSource += 1;
        diagnostics.issues.push({
          kind: 'unknown_relation_source',
          index: index,
          relationId: relationId,
          pairKey: key,
          source: source
        });
      }

      const status = effectiveStatus(relation);
      let statusInfo = pairStatus[key];
      if (!statusInfo) {
        statusInfo = {
          pairKey: key,
          fromId: fromId,
          toId: toId,
          relationId: relationId,
          confirmed: false,
          pending: false,
          rejected: false,
          unknown: false
        };
        pairStatus[key] = statusInfo;
      } else if (!statusInfo.relationId && relationId) {
        statusInfo.relationId = relationId;
      }
      if (status === 'confirmed') statusInfo.confirmed = true;
      else if (status === 'pending') statusInfo.pending = true;
      else if (status === 'rejected') statusInfo.rejected = true;
      else statusInfo.unknown = true;

      if (status === 'pending') {
        diagnostics.relations.pending += 1;
        return;
      }
      if (status === 'rejected') {
        diagnostics.relations.rejected += 1;
        return;
      }
      if (!VALID_STATUSES[status]) {
        diagnostics.relations.unknownStatus += 1;
        diagnostics.issues.push({
          kind: 'unknown_status',
          index: index,
          relationId: relationId,
          status: status
        });
        return;
      }

      diagnostics.relations.confirmed += 1;
      if (seenConfirmedEdges[key]) return;
      seenConfirmedEdges[key] = true;
      edges.push({
        id: relationIdOf(relation, 'rel_' + key),
        fromId: fromId,
        toId: toId,
        pairKey: key,
        relationType: relationType,
        description: String(relation.description || ''),
        source: source,
        status: 'confirmed',
        legacy: false
      });
    });

    noteList.forEach(function (note) {
      if (!note || note.id === undefined || note.id === null || String(note.id) === '') return;
      const noteId = String(note.id);
      const related = Array.isArray(note.relatedIds) ? note.relatedIds : [];
      const refSet = Object.create(null);
      relatedIdsLength[noteId] = related.length;
      relatedIdSets[noteId] = refSet;
      const seenRefs = Object.create(null);
      related.forEach(function (rawOtherId) {
        diagnostics.relatedIds.totalRefs += 1;
        const otherId = rawOtherId === undefined || rawOtherId === null ? '' : String(rawOtherId);
        if (!otherId) return;
        refSet[otherId] = true;
        if (seenRefs[otherId]) {
          diagnostics.relatedIds.duplicateRefs += 1;
          diagnostics.issues.push({
            kind: 'duplicate_related_id',
            noteId: noteId,
            otherId: otherId
          });
          return;
        }
        seenRefs[otherId] = true;
        if (otherId === noteId) {
          diagnostics.relatedIds.selfRefs += 1;
          diagnostics.issues.push({ kind: 'self_related_id', noteId: noteId });
          return;
        }
        if (!noteMap[otherId]) {
          diagnostics.relatedIds.danglingRefs += 1;
          diagnostics.issues.push({
            kind: 'dangling_related_id',
            noteId: noteId,
            otherId: otherId
          });
          return;
        }
        const key = pairKey(noteId, otherId);
        if (anyRelationPair[key]) return;
        const sides = legacySides[key] || { a: noteId, b: otherId, present: Object.create(null) };
        sides.present[noteId] = true;
        legacySides[key] = sides;
        if (seenLegacyPairs[key]) return;
        seenLegacyPairs[key] = true;
        edges.push({
          id: 'legacy_' + key,
          fromId: noteId,
          toId: otherId,
          pairKey: key,
          relationType: 'other',
          description: '',
          source: 'manual',
          status: 'confirmed',
          legacy: true
        });
      });
    });

    // unverifiedMissing：当前存在镜像缺失，但现有数据无法证明原因属于
    // 历史 20 条上限截断或真实数据异常。不表示数据正常，也不表示已确认历史截断。
    const confirmedEdges = edges.filter(function (edge) { return !edge.legacy; });

    function hasRelated(noteId, otherId) {
      return Boolean(relatedIdSets[noteId] && relatedIdSets[noteId][otherId]);
    }

    confirmedEdges.forEach(function (edge) {
      const fromHas = hasRelated(edge.fromId, edge.toId);
      const toHas = hasRelated(edge.toId, edge.fromId);
      if (fromHas && toHas) {
        diagnostics.consistency.confirmedBothSides += 1;
        return;
      }
      const missingSides = [];
      const presentSides = [];
      if (fromHas) presentSides.push(edge.fromId);
      else missingSides.push(edge.fromId);
      if (toHas) presentSides.push(edge.toId);
      else missingSides.push(edge.toId);
      diagnostics.consistency.unverifiedMissing += 1;
      diagnostics.consistencyIssues.push({
        kind: 'unverified_missing',
        scope: 'confirmed',
        pairKey: edge.pairKey,
        relationId: edge.id,
        fromId: edge.fromId,
        toId: edge.toId,
        missingSides: missingSides,
        presentSides: presentSides
      });
    });

    Object.keys(pairStatus).forEach(function (key) {
      const info = pairStatus[key];
      if (info.confirmed) return;
      const status = info.pending ? 'pending' : (info.rejected ? 'rejected' : '');
      if (!status) return;
      const fromHas = hasRelated(info.fromId, info.toId);
      const toHas = hasRelated(info.toId, info.fromId);
      if (!fromHas && !toHas) return;
      const presentSides = [];
      if (fromHas) presentSides.push(info.fromId);
      if (toHas) presentSides.push(info.toId);
      if (status === 'pending') {
        diagnostics.consistency.pendingInRelatedIds += 1;
        diagnostics.consistencyIssues.push({
          kind: 'pending_in_related_ids',
          pairKey: key,
          relationId: info.relationId,
          fromId: info.fromId,
          toId: info.toId,
          presentSides: presentSides
        });
      } else {
        diagnostics.consistency.rejectedInRelatedIds += 1;
        diagnostics.consistencyIssues.push({
          kind: 'rejected_in_related_ids',
          pairKey: key,
          relationId: info.relationId,
          fromId: info.fromId,
          toId: info.toId,
          presentSides: presentSides
        });
      }
    });

    Object.keys(legacySides).forEach(function (key) {
      const sides = legacySides[key];
      const presentIds = Object.keys(sides.present);
      if (presentIds.length >= 2) {
        diagnostics.consistency.legacyBothSides += 1;
        return;
      }
      const missingId = sides.present[sides.a] ? sides.b : sides.a;
      const presentId = sides.present[sides.a] ? sides.a : sides.b;
      diagnostics.consistency.unverifiedMissing += 1;
      diagnostics.consistencyIssues.push({
        kind: 'unverified_missing',
        scope: 'legacy',
        pairKey: key,
        fromId: sides.a,
        toId: sides.b,
        missingSides: [missingId],
        presentSides: [presentId]
      });
    });

    diagnostics.relations.usableEdges = confirmedEdges.length;
    diagnostics.relatedIds.legacyEdges = edges.filter(function (edge) { return edge.legacy; }).length;
    diagnostics.graph.edges = edges.length;
    diagnostics.graph.confirmed = diagnostics.relations.usableEdges;
    diagnostics.graph.legacy = diagnostics.relatedIds.legacyEdges;

    return {
      noteMap: noteMap,
      edges: edges,
      diagnostics: diagnostics
    };
  }

  function domainAllowed(id, centerId, domainId, noteMap) {
    if (!domainId) return true;
    if (centerId && id === centerId) return true;
    return Boolean(noteMap[id] && noteMap[id].categoryId === domainId);
  }

  // 返回 { nodes, edges, centerId, domainId, depth, maxNodes, availableCount, truncated, diagnostics }。
  // 只读：不修改 notes/relations，不读写 localStorage，不依赖 UI。
  function buildGraph(notes, relations, options) {
    const opts = options || {};
    const collected = collect(notes, relations);
    const noteMap = collected.noteMap;
    const allEdges = collected.edges;
    const centerId = opts.centerId !== undefined && opts.centerId !== null && noteMap[String(opts.centerId)]
      ? String(opts.centerId)
      : '';
    const domainId = opts.domainId === undefined || opts.domainId === null ? '' : String(opts.domainId);
    const depth = Number(opts.depth) === 2 ? 2 : 1;
    const maxNodes = Math.max(1, Number(opts.maxNodes) || 32);
    const maxEdges = normalizeMaxEdges(opts.maxEdges);
    const degreeMap = Object.create(null);
    const adjacency = Object.create(null);

    Object.keys(noteMap).forEach(function (id) {
      degreeMap[id] = 0;
      adjacency[id] = [];
    });
    allEdges.forEach(function (edge) {
      degreeMap[edge.fromId] = (degreeMap[edge.fromId] || 0) + 1;
      degreeMap[edge.toId] = (degreeMap[edge.toId] || 0) + 1;
      adjacency[edge.fromId].push(edge.toId);
      adjacency[edge.toId].push(edge.fromId);
    });

    let selectedIds = [];
    const distanceMap = Object.create(null);

    if (centerId) {
      const queue = [{ id: centerId, distance: 0 }];
      const seen = Object.create(null);
      distanceMap[centerId] = 0;
      seen[centerId] = true;
      while (queue.length) {
        const item = queue.shift();
        if (item.distance >= depth) continue;
        (adjacency[item.id] || []).forEach(function (neighborId) {
          if (seen[neighborId]) return;
          if (!domainAllowed(neighborId, centerId, domainId, noteMap)) return;
          seen[neighborId] = true;
          distanceMap[neighborId] = item.distance + 1;
          queue.push({ id: neighborId, distance: item.distance + 1 });
        });
      }
      selectedIds = Object.keys(seen);
      selectedIds.sort(function (a, b) {
        return (distanceMap[a] || 0) - (distanceMap[b] || 0) ||
          (degreeMap[b] || 0) - (degreeMap[a] || 0) ||
          dateValue(noteMap[b].updatedAt) - dateValue(noteMap[a].updatedAt) ||
          compareText(noteMap[a].title, noteMap[b].title) ||
          compareText(a, b);
      });
    } else {
      selectedIds = Object.keys(noteMap).filter(function (id) {
        return domainAllowed(id, '', domainId, noteMap);
      });
      selectedIds.sort(function (a, b) {
        return (degreeMap[b] || 0) - (degreeMap[a] || 0) ||
          dateValue(noteMap[b].updatedAt) - dateValue(noteMap[a].updatedAt) ||
          compareText(noteMap[a].title, noteMap[b].title) ||
          compareText(a, b);
      });
    }

    const availableCount = selectedIds.length;
    const truncated = availableCount > maxNodes;
    const visibleIds = selectedIds.slice(0, maxNodes);
    const visibleSet = Object.create(null);
    visibleIds.forEach(function (id) { visibleSet[id] = true; });

    const nodes = visibleIds.map(function (id) {
      const note = noteMap[id];
      return {
        id: id,
        title: String(note.title || '未命名知识'),
        categoryId: String(note.categoryId || ''),
        updatedAt: note.updatedAt || '',
        degree: degreeMap[id] || 0,
        distance: centerId ? (distanceMap[id] || 0) : 0
      };
    });
    const availableEdges = sortEdgesForDisplay(allEdges.filter(function (edge) {
      return Boolean(visibleSet[edge.fromId] && visibleSet[edge.toId]);
    }), degreeMap, centerId, distanceMap);
    const visibleEdges = availableEdges.slice(0, maxEdges);
    const edgeStats = {
      availableCount: availableEdges.length,
      displayedCount: visibleEdges.length,
      truncatedCount: availableEdges.length - visibleEdges.length,
      truncated: availableEdges.length > visibleEdges.length
    };

    return {
      nodes: nodes,
      edges: visibleEdges,
      centerId: centerId,
      domainId: domainId,
      depth: depth,
      maxNodes: maxNodes,
      maxEdges: maxEdges,
      availableCount: availableCount,
      truncated: truncated,
      edgeStats: edgeStats,
      diagnostics: collected.diagnostics
    };
  }

  function diagnose(notes, relations) {
    return collect(notes, relations).diagnostics;
  }

  const api = {
    pairKey: pairKey,
    effectiveStatus: effectiveStatus,
    isConfirmedRelation: isConfirmedRelation,
    buildGraph: buildGraph,
    diagnose: diagnose
  };

  global.PKMNetwork = api;
  if (typeof globalThis !== 'undefined') globalThis.PKMNetwork = api;
  if (typeof module !== 'undefined' && module.exports) module.exports = api;
})(typeof globalThis !== 'undefined' ? globalThis : (typeof window !== 'undefined' ? window : this));
