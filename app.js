// PKM 网页版 - 主逻辑（复刻微信小程序页面：首页/知识库/复习中心/我的/答题/编辑/详情/备份/帮助）
// 第六期 6A：今日复习总览只读计算。只校验当天 dailyTask，不修复、不写入、不创建任务。
const TodayReviewOverview = (function () {
  function isNonEmptyString(value) {
    return typeof value === 'string' && value.trim() !== '';
  }

  function hasDuplicateIds(ids) {
    const seen = Object.create(null);
    for (let i = 0; i < ids.length; i += 1) {
      const id = ids[i];
      if (seen[id]) return true;
      seen[id] = true;
    }
    return false;
  }

  function unavailable(reason) {
    return { ok: false, reason: reason };
  }

  function build(task, options) {
    const today = options && options.today;
    if (!task || typeof task !== 'object' || Array.isArray(task)) {
      return unavailable('missing_task');
    }
    if (!isNonEmptyString(today) || task.date !== today) {
      return unavailable('date_mismatch');
    }
    if (!Array.isArray(task.noteIds) || !Array.isArray(task.completedIds)) {
      return unavailable('invalid_ids');
    }
    if (task.noteIds.some(function (id) { return !isNonEmptyString(id); }) ||
        task.completedIds.some(function (id) { return !isNonEmptyString(id); })) {
      return unavailable('invalid_ids');
    }
    if (hasDuplicateIds(task.noteIds)) {
      return unavailable('duplicate_note_ids');
    }
    if (hasDuplicateIds(task.completedIds)) {
      return unavailable('duplicate_completed_ids');
    }

    const total = task.noteIds.length;
    const completed = task.completedIds.length;
    if (completed > total) {
      return unavailable('completed_exceeds_total');
    }
    if (task.completedIds.some(function (id) { return task.noteIds.indexOf(id) < 0; })) {
      return unavailable('completed_not_in_task');
    }

    return {
      ok: true,
      total: total,
      completed: completed,
      remaining: total - completed,
      percent: total ? Math.round(completed * 100 / total) : 0,
      status: total === 0 ? 'empty' : (completed === total ? 'completed' : 'in_progress')
    };
  }

  return { build: build };
})();

(function () {
  const app = document.getElementById('app');

  const state = {
    route: 'home',
    stack: [],
    params: {},
    home: { q: '' },
    library: { q: '', domainId: '', sort: 'newest', tag: '', filterOpen: false },
    learning: {
      monthShift: 0,
      selectedDate: DB.todayKey(),
      timerRunning: false,
      timerStart: 0,
      timerText: '00:00',
      logOpen: false,
      logMinutes: 30,
      logDate: DB.todayKey()
    },
    review: { tab: 'today', domainId: '', wrongStatus: 'unresolved', openWrongId: '', settingsOpen: false, doubaoPickerOpen: false },
    briefReview: { tab: 'review', index: 0 },
    qa: { filterNoteId: '', formOpen: false, editingId: '', formNoteId: '' },
    relation: { editorOpen: false, editingOtherId: '' },
    network: { centerId: '', selectedNodeId: '', selectedEdgeIndex: -1, selectedEdgeKey: '', depth: 1, domainId: '' },
    dailyQuiz: null,
    answer: null,
    retry: { view: '', sessionId: '', resultSessionId: '' },
    edit: null,
    detail: { reviewOpen: false, customOpen: false, customDate: '', moreOpen: false, viewMode: 'full', briefEditorOpen: false },
    manualCopy: { open: false, text: '' },
    backup: { helpOpen: false },
    help: { openFaq: -1 }
  };
  let timerInterval = null;
  let composing = false;
  // 5C：推荐结果只在当前页面生命周期内缓存，浏览器刷新后重新计算。
  let priorityRecommendationsCache = null;
  // 7B-2B-R：图谱页面生命周期和尺寸同步状态。
let networkView = null;
let networkResizeObserver = null;
let networkResizeFallback = null;
let networkLabelMeasureContext = null;
let networkLabelMeasureFailed = false;

  // ---------------- 基础工具 ----------------
  function esc(v) {
    return String(v === undefined || v === null ? '' : v).replace(/[&<>"']/g, function (c) {
      return { '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c];
    });
  }
  function pad(n) { return n < 10 ? '0' + n : String(n); }
  function truncate(text, max) {
    const s = String(text || '').replace(/\s+/g, ' ').trim();
    if (!s) return '';
    return s.length > max ? s.slice(0, max) + '…' : s;
  }
  function parseDateValue(input) {
    if (input instanceof Date) return input;
    if (typeof input === 'string' && /^\d{4}-\d{2}-\d{2}$/.test(input)) {
      const parts = input.split('-').map(Number);
      return new Date(parts[0], parts[1] - 1, parts[2]);
    }
    const d = new Date(input);
    return isNaN(d.getTime()) ? null : d;
  }
  function dateKeyOf(input) {
    if (typeof input === 'string' && /^\d{4}-\d{2}-\d{2}$/.test(input)) return input;
    const d = parseDateValue(input);
    if (!d) return '';
    return d.getFullYear() + '-' + pad(d.getMonth() + 1) + '-' + pad(d.getDate());
  }
  function todayKey() { return DB.todayKey(); }
  function addDays(dateKey, days) { return DB.addDays(dateKey, days); }
  function formatDate(input, sep) {
    const d = parseDateValue(input);
    if (!d) return '';
    const s = sep === undefined ? '-' : sep;
    return d.getFullYear() + s + pad(d.getMonth() + 1) + s + pad(d.getDate());
  }
  function formatDateCN(input) {
    const d = parseDateValue(input);
    if (!d) return '';
    return (d.getMonth() + 1) + '月' + d.getDate() + '日';
  }
  function formatDateTime(input) {
    const d = parseDateValue(input);
    if (!d) return '';
    return d.getFullYear() + '-' + pad(d.getMonth() + 1) + '-' + pad(d.getDate()) + ' ' + pad(d.getHours()) + ':' + pad(d.getMinutes());
  }
  function formatRelative(input) {
    const d = parseDateValue(input);
    if (!d) return '';
    const diff = Date.now() - d.getTime();
    if (diff < 0) return formatDateCN(d);
    const minute = 60000, hour = 3600000, day = 86400000;
    if (diff < minute) return '刚刚';
    if (diff < hour) return Math.floor(diff / minute) + ' 分钟前';
    if (diff < day) return Math.floor(diff / hour) + ' 小时前';
    if (diff < 7 * day) return Math.floor(diff / day) + ' 天前';
    if (d.getFullYear() === new Date().getFullYear()) return formatDateCN(d);
    return d.getFullYear() + '年' + formatDateCN(d);
  }
  function weekdayShort(input) {
    const d = parseDateValue(input);
    if (!d) return '';
    return ['日', '一', '二', '三', '四', '五', '六'][d.getDay()];
  }
  function diffDays(fromKey, toKey) {
    const a = parseDateValue(fromKey), b = parseDateValue(toKey);
    if (!a || !b) return 0;
    return Math.round((new Date(b.getFullYear(), b.getMonth(), b.getDate()) - new Date(a.getFullYear(), a.getMonth(), a.getDate())) / 86400000);
  }
  function formatReviewHint(reviewDate) {
    if (!reviewDate) return '未设置复习日期';
    const target = dateKeyOf(reviewDate);
    if (!target) return '';
    const diff = diffDays(todayKey(), target);
    if (diff === 0) return '今天复习';
    if (diff === 1) return '明天复习';
    if (diff > 1) return diff + ' 天后复习';
    if (diff === -1) return '逾期 1 天';
    return '逾期 ' + Math.abs(diff) + ' 天';
  }
  function formatTimer(seconds) {
    const total = Math.max(0, Math.floor(Number(seconds) || 0));
    return pad(Math.floor(total / 60)) + ':' + pad(total % 60);
  }
  function startOfWeekKey(dateKey) {
    const d = parseDateValue(dateKey || todayKey());
    if (!d) return todayKey();
    const day = (d.getDay() + 6) % 7; // 周一=0
    return addDays(dateKeyOf(d), -day);
  }
  function toast(msg) {
    const el = document.createElement('div');
    el.className = 'web-toast';
    el.textContent = msg;
    document.body.appendChild(el);
    setTimeout(function () { if (el.parentNode) el.parentNode.removeChild(el); }, 1600);
  }
  function qsAll(sel) { return Array.from(app.querySelectorAll(sel)); }

  // ---------------- 笔记/统计辅助 ----------------
  function isNoteRecord(value) {
    return Boolean(value) && typeof value === 'object' && !Array.isArray(value);
  }
  function allNotes() { return listNotes().filter(isNoteRecord); }
  function publishedNotes() { return allNotes().filter(function (n) { return n.status !== 'draft'; }); }
  function dueNotes() {
    const today = todayKey();
    return publishedNotes().filter(function (n) {
      return n.reviewStatus !== 'mastered' && n.reviewDate && n.reviewDate <= today;
    });
  }
  function overdueNotes() {
    const today = todayKey();
    return publishedNotes().filter(function (n) { return n.reviewStatus !== 'mastered' && n.reviewDate && n.reviewDate < today; });
  }
  function masteredNotes() { return publishedNotes().filter(function (n) { return n.reviewStatus === 'mastered'; }); }
  function noteFilledCount(note) {
    let count = 0;
    DIMENSION_KEYS.forEach(function (k) { if (String(note[k] || '').trim()) count += 1; });
    return count;
  }
  function noteCompleteness(note) {
    const filled = noteFilledCount(note);
    return { filled: filled, total: 7, percent: Math.round(filled * 100 / 7) };
  }
  function noteSummary(note) {
    const keys = ['sourceText', 'what', 'principle', 'application', 'thought', 'relation', 'reflection', 'why'];
    for (let i = 0; i < keys.length; i++) {
      if (String(note[keys[i]] || '').trim()) return note[keys[i]];
    }
    return '';
  }
  // ---------------- 第八期 8A：每日知识探索 ----------------
  function dailyExplorationIsPlainObject(value) {
    if (!value || typeof value !== 'object' || Array.isArray(value)) return false;
    try {
      const proto = Object.getPrototypeOf(value);
      return proto === Object.prototype || proto === null;
    } catch (e) {
      return false;
    }
  }
  function dailyExplorationText(value) {
    return typeof value === 'string' && value.trim() !== '';
  }
  function dailyExplorationHasContent(note) {
    if (dailyExplorationText(note.sourceText)) return true;
    for (let i = 0; i < DIMENSION_KEYS.length; i += 1) {
      if (dailyExplorationText(note[DIMENSION_KEYS[i]])) return true;
    }
    if (dailyExplorationIsPlainObject(note.brief)) {
      for (let i = 0; i < BRIEF_KEYS_WEB.length; i += 1) {
        if (dailyExplorationText(note.brief[BRIEF_KEYS_WEB[i]])) return true;
      }
    }
    return false;
  }
  function dailyExplorationCandidates() {
    const notes = listNotes();
    if (!Array.isArray(notes)) return [];
    const seen = new Set();
    const candidates = [];
    notes.forEach(function (note) {
      try {
        if (!dailyExplorationIsPlainObject(note)) return;
        if (typeof note.id !== 'string' || note.id.trim() === '') return;
        if (seen.has(note.id)) return;
        if (typeof note.title !== 'string' || note.title.trim() === '') return;
        if (note.status !== 'published') return;
        if (!dailyExplorationHasContent(note)) return;
        seen.add(note.id);
        candidates.push(note);
      } catch (e) {
        // 单条异常知识不能阻断首页其余内容。
      }
    });
    return candidates;
  }
  function dailyExplorationReviewCount(note) {
    try {
      return Number(note.reviewCount);
    } catch (e) {
      return NaN;
    }
  }
  function dailyExplorationCompare(left, right) {
    const leftFilled = noteFilledCount(left);
    const rightFilled = noteFilledCount(right);
    if (leftFilled !== rightFilled) return leftFilled - rightFilled;
    const leftCreated = String(left.createdAt || '');
    const rightCreated = String(right.createdAt || '');
    if (leftCreated < rightCreated) return -1;
    if (leftCreated > rightCreated) return 1;
    const leftId = String(left.id);
    const rightId = String(right.id);
    if (leftId < rightId) return -1;
    if (leftId > rightId) return 1;
    return 0;
  }
  function dailyExplorationDayIndex(dateKey) {
    const match = /^(\d{4})-(\d{2})-(\d{2})$/.exec(String(dateKey || ''));
    if (!match) return 0;
    const year = Number(match[1]);
    const month = Number(match[2]);
    const day = Number(match[3]);
    const date = new Date(Date.UTC(year, month - 1, day));
    if (date.getUTCFullYear() !== year ||
        date.getUTCMonth() !== month - 1 ||
        date.getUTCDate() !== day) {
      return 0;
    }
    return Math.round((date.getTime() - Date.UTC(2000, 0, 1)) / 86400000);
  }
  function dailyExplorationPick() {
    const candidates = dailyExplorationCandidates();
    if (!candidates.length) return null;
    const primary = candidates.filter(function (note) {
      return dailyExplorationReviewCount(note) === 0 && !note.lastReviewedAt;
    });
    const pool = (primary.length ? primary : candidates).slice();
    pool.sort(dailyExplorationCompare);
    const dayIndex = dailyExplorationDayIndex(DB.todayKey());
    const index = ((dayIndex % pool.length) + pool.length) % pool.length;
    return pool[index];
  }
  function dailyExplorationSummary(note) {
    let summary = noteSummary(note);
    if (!dailyExplorationText(summary) && dailyExplorationIsPlainObject(note.brief)) {
      const keys = ['summary'].concat(BRIEF_KEYS_WEB);
      for (let i = 0; i < keys.length; i += 1) {
        if (dailyExplorationText(note.brief[keys[i]])) {
          summary = note.brief[keys[i]];
          break;
        }
      }
    }
    return dailyExplorationText(summary) ? truncate(String(summary).trim(), 96) : '点击查看这条知识';
  }
  function dailyExplorationCardHTML() {
    const picked = dailyExplorationPick();
    const head = '<div class="section-head"><div>' +
      '<div class="section-title">今日知识探索</div>' +
      '<div class="section-subtitle">每天重新认识一条知识</div>' +
      '</div></div>';
    if (!picked) {
      return '<div class="section daily-exploration-section">' + head +
        '<div class="daily-exploration-empty card">' +
        '<div class="daily-exploration-empty__title">暂无可探索的知识</div>' +
        '<div class="daily-exploration-empty__desc">添加或完善知识后，每日探索将在这里为你推荐内容。</div>' +
        '<button type="button" class="daily-exploration-empty__action" data-action="go-library-tab">去知识库</button>' +
        '</div></div>';
    }
    const domain = getDomain(picked.categoryId);
    const summary = dailyExplorationSummary(picked);
    return '<div class="section daily-exploration-section">' + head +
      '<div class="daily-exploration-card card card-press" data-action="open-note" data-id="' + esc(picked.id) + '">' +
      '<div class="daily-exploration-card__meta">' +
      '<span class="daily-exploration-card__domain" style="background:' + esc(domain.softColor) + ';color:' + esc(domain.color) + ';">' +
      '<span class="daily-exploration-card__dot" style="background:' + esc(domain.color) + ';"></span>' +
      esc(domain.name) + '</span></div>' +
      '<div class="daily-exploration-card__title">' + esc(picked.title) + '</div>' +
      '<div class="daily-exploration-card__summary">' + esc(summary) + '</div>' +
      '<div class="daily-exploration-card__foot"><span>查看知识</span><span class="chevron-right"></span></div>' +
      '</div></div>';
  }
  // ---- 精简知识（brief）----
  const BRIEF_KEYS_WEB = ['what', 'why', 'principle', 'relation', 'reflection', 'application', 'thought', 'summary'];
  function hasBriefContent(brief) {
    return Boolean(brief) && BRIEF_KEYS_WEB.some(function (k) { return String(brief[k] || '').trim(); });
  }
  function buildBriefFields(brief) {
    const fields = DIMENSIONS.map(function (d) {
      return {
        key: d.key, label: d.full, color: d.color, placeholder: d.placeholder,
        value: String((brief && brief[d.key]) || '')
      };
    });
    fields.push({
      key: 'summary', label: '一句话总结', color: '#6366F1',
      placeholder: '用一句话概括这条知识', value: String((brief && brief.summary) || '')
    });
    return fields;
  }
  const BRIEF_RATINGS = [
    { value: 'understood', label: '已理解', color: '#10B981', softColor: '#E8F8F1' },
    { value: 'reinforce', label: '还需巩固', color: '#F59E0B', softColor: '#FFF5E5' },
    { value: 'not_understood', label: '尚未理解', color: '#EF4444', softColor: '#FDECEC' }
  ];
  function briefRatingLabel(value) {
    const found = BRIEF_RATINGS.filter(function (r) { return r.value === value; })[0];
    return found ? found.label : '未标记';
  }
  function briefReviewNotes() {
    return publishedNotes()
      .filter(function (n) { return hasBriefContent(n.brief); })
      .sort(function (a, b) { return new Date(b.updatedAt || 0).getTime() - new Date(a.updatedAt || 0).getTime(); });
  }
  // ---- 主观问答训练记录 ----
  const QA_DIMENSION_KEYS = ['what', 'why', 'principle', 'relation', 'reflection', 'application', 'thought'];
  function qaModeLabel(mode) {
    return mode === 'quick' ? '精简版快速训练' : '完整版深度训练';
  }
  function qaRecordsSorted() {
    return listQaRecords().slice().sort(function (a, b) {
      return new Date(b.trainedAt || b.createdAt || 0).getTime() - new Date(a.trainedAt || a.createdAt || 0).getTime();
    });
  }
  function qaInputDateTime(value) {
    const d = parseDateValue(value) || new Date();
    return d.getFullYear() + '-' + pad(d.getMonth() + 1) + '-' + pad(d.getDate()) + 'T' + pad(d.getHours()) + ':' + pad(d.getMinutes());
  }
  function qaField(inputId) {
    const el = document.getElementById(inputId);
    return el ? String(el.value || '') : '';
  }
  // ---- 知识关系展示/编辑辅助 ----
  function relationTypeText(relation) {
    return PKMRelationTypes.relationTypeLabel(relation && relation.relationType);
  }
  function relationSourceText(relation) {
    return PKMRelationTypes.relationSourceLabel(relation && relation.source);
  }
  function relationRowsForNote(noteId) {
    const note = getNote(noteId);
    if (!note) return [];
    const rows = [];
    const seen = {};
    listRelations().forEach(function (rel) {
      if (!rel) return;
      if (rel.fromId !== noteId && rel.toId !== noteId) return;
      const otherId = rel.fromId === noteId ? rel.toId : rel.fromId;
      if (!otherId || otherId === noteId) return;
      const other = getNote(otherId);
      if (!other) return;
      const key = relationPairKey(noteId, otherId);
      seen[key] = true;
      rows.push({ rel: rel, other: other, otherId: otherId, virtual: false });
    });
    (Array.isArray(note.relatedIds) ? note.relatedIds : []).forEach(function (otherId) {
      if (!otherId || otherId === noteId) return;
      const key = relationPairKey(noteId, otherId);
      if (seen[key]) return;
      const other = getNote(otherId);
      if (!other) return;
      seen[key] = true;
      rows.push({
        rel: {
          id: 'legacy_' + key,
          fromId: noteId,
          toId: otherId,
          pairKey: key,
          relationType: 'other',
          description: '',
          source: 'manual',
          status: 'confirmed',
          legacy: true
        },
        other: other,
        otherId: otherId,
        virtual: true
      });
    });
    return rows;
  }
  function pendingRelationRows() {
    const rows = [];
    listRelations().forEach(function (rel) {
      if (!rel || effectiveRelationStatus(rel) !== 'pending') return;
      const from = getNote(rel.fromId);
      const to = getNote(rel.toId);
      if (!from || !to) return;
      rows.push({ rel: rel, from: from, to: to });
    });
    return rows;
  }
  function relationTypeOptions(selected) {
    return PKMRelationTypes.RELATION_TYPES.map(function (item) {
      return '<option value="' + item.value + '"' + (item.value === selected ? ' selected' : '') + '>' + esc(item.label) + '</option>';
    }).join('');
  }
  function relationAvailableTargets(noteId) {
    const note = getNote(noteId);
    if (!note) return [];
    const related = Array.isArray(note.relatedIds) ? note.relatedIds : [];
    return allNotes().filter(function (item) {
      return item.id !== noteId && !findRelation(noteId, item.id) && related.indexOf(item.id) === -1;
    }).sort(function (a, b) {
      return new Date(b.updatedAt || 0).getTime() - new Date(a.updatedAt || 0).getTime();
    });
  }

  function relationSectionHTML(note) {
    const rows = relationRowsForNote(note.id);
    const confirmed = rows.filter(function (row) {
      return effectiveRelationStatus(row.rel) === 'confirmed';
    });
    const pending = rows.filter(function (row) {
      return effectiveRelationStatus(row.rel) === 'pending';
    });
    const confirmedHtml = confirmed.length
      ? confirmed.map(function (row) {
        const rel = row.rel;
        const legacy = rel.legacy || (rel.relationType === undefined && rel.source === undefined && rel.status === undefined);
        const desc = String(rel.description || '').trim();
        return '<div class="relation-row">' +
          '<div class="relation-row__main" data-action="open-note" data-id="' + esc(row.otherId) + '">' +
          '<div class="relation-row__title">' + esc(row.other.title || '未命名知识') + '</div>' +
          '<div class="relation-row__meta"><span class="relation-type-badge">' + esc(relationTypeText(rel)) + '</span>' +
          (legacy ? '<span class="relation-history">历史关联</span>' : '<span class="relation-source">' + esc(relationSourceText(rel)) + '</span>') +
          '</div>' +
          (desc ? '<div class="relation-row__desc">' + esc(desc) + '</div>' : '<div class="relation-row__desc is-empty">暂无关系说明</div>') +
          '</div>' +
          '<button class="relation-edit-btn" data-action="open-relation-editor" data-other-id="' + esc(row.otherId) + '">编辑</button>' +
          '</div>';
      }).join('')
      : '<div class="relation-empty">还没有正式关联知识。可以把相关、对比、应用的知识连起来。</div>';
    const pendingHtml = pending.length
      ? '<div class="relation-pending-block">' +
        '<div class="relation-pending-head"><span>待确认建议</span><span class="relation-pending-count">' + pending.length + ' 条</span></div>' +
        pending.map(function (row) {
          const desc = String(row.rel.description || '').trim();
          return '<div class="relation-pending-row">' +
            '<div class="relation-pending-row__title">' + esc(note.title || '未命名知识') + ' ↔ ' + esc(row.other.title || '未命名知识') + '</div>' +
            '<div class="relation-pending-row__meta">' + esc(relationTypeText(row.rel)) + ' · AI 建议</div>' +
            (desc ? '<div class="relation-pending-row__desc">' + esc(desc) + '</div>' : '') +
            '<div class="relation-pending-row__actions">' +
            '<button class="primary-btn relation-pending-btn" data-action="relation-confirm" data-from-id="' + esc(note.id) + '" data-to-id="' + esc(row.otherId) + '">确认</button>' +
            '<button class="ghost-btn relation-pending-btn" data-action="relation-reject" data-from-id="' + esc(note.id) + '" data-to-id="' + esc(row.otherId) + '">拒绝</button>' +
            '</div></div>';
        }).join('') + '</div>'
      : '';
    return '<div class="detail-block relation-block card">' +
      '<div class="block-title block-title--row"><span>关联知识</span>' +
      '<span class="relation-block__actions">' +
      '<button class="relation-graph-btn" data-action="open-network" data-id="' + esc(note.id) + '">关系图</button>' +
      '<button class="relation-add-btn" data-action="open-relation-editor">+ 新增关联</button>' +
      '</span></div>' +
      confirmedHtml + pendingHtml + '</div>';
  }

  function relationEditorSheetHTML(note) {
    if (!state.relation.editorOpen) return '';
    const editingOtherId = state.relation.editingOtherId || '';
    const editingRow = editingOtherId
      ? relationRowsForNote(note.id).filter(function (row) { return row.otherId === editingOtherId; })[0]
      : null;
    const target = editingOtherId ? getNote(editingOtherId) : null;
    if (editingOtherId && (!target || !editingRow)) return '';
    const current = editingRow ? editingRow.rel : null;
    const relationType = current && PKMRelationTypes.isValidRelationType(current.relationType)
      ? current.relationType
      : PKMRelationTypes.DEFAULT_RELATION_TYPE;
    const description = current ? String(current.description || '') : '';
    let targetHtml = '';
    if (editingOtherId) {
      targetHtml = '<div class="relation-target"><span>关联知识</span><strong>' + esc(target.title || '未命名知识') + '</strong></div>';
    } else {
      const targets = relationAvailableTargets(note.id);
      targetHtml = '<div class="relation-field"><div class="relation-field__label">关联知识</div>' +
        '<select class="qa-input" id="relation-other-select">' +
        targets.map(function (item) {
          return '<option value="' + esc(item.id) + '">' + esc(item.title || '未命名知识') + '</option>';
        }).join('') + '</select></div>';
    }
    return '<div class="sheet-mask" data-mask="relation"><div class="sheet relation-sheet"><div class="sheet-handle"></div>' +
      '<div class="sheet-head"><div><div class="sheet-title">' + (editingOtherId ? '编辑关联' : '新增关联') + '</div>' +
      '<div class="sheet-subtitle">只编辑关系类型和说明，不影响知识内容</div></div>' +
      '<div class="sheet-close" data-action="close-relation-editor">×</div></div>' +
      '<div class="relation-sheet-body">' + targetHtml +
      '<div class="relation-field"><div class="relation-field__label">关系类型</div>' +
      '<select class="qa-input" id="relation-type-select">' + relationTypeOptions(relationType) + '</select></div>' +
      '<div class="relation-field"><div class="relation-field__label">关系说明</div>' +
      '<textarea class="qa-textarea" id="relation-description" rows="4" placeholder="这两条知识为什么有关联？">' + esc(description) + '</textarea></div>' +
      '</div>' +
      '<div class="sheet-actions">' +
      (editingOtherId ? '<button class="ghost-btn relation-delete-btn" data-action="relation-delete">删除关联</button>' : '') +
      '<button class="ghost-btn" data-action="close-relation-editor">取消</button>' +
      '<button class="primary-btn" data-action="relation-save">' + (editingOtherId ? '保存修改' : '保存关联') + '</button></div>' +
      '<div class="safe-spacer"></div></div></div>';
  }
  function calcStreak() {
    const dates = {};
    listNotes().forEach(function (n) { const k = dateKeyOf(n.createdAt); if (k) dates[k] = true; });
    listRecords().forEach(function (r) { const k = dateKeyOf(r.createdAt); if (k) dates[k] = true; });
    listLearning().forEach(function (r) { if (r.date) dates[r.date] = true; });
    const today = todayKey();
    let cursor = dates[today] ? today : addDays(today, -1);
    let streak = 0;
    while (dates[cursor]) { streak += 1; cursor = addDays(cursor, -1); }
    return streak;
  }
  function learningStats() {
    const learning = listLearning();
    const today = todayKey();
    const weekStart = startOfWeekKey(today);
    let totalMinutes = 0, weekMinutes = 0, todayMinutes = 0, weekSessions = 0;
    learning.forEach(function (r) {
      const m = Math.max(0, Number(r.minutes) || 0);
      totalMinutes += m;
      const k = r.date || dateKeyOf(r.createdAt);
      if (k >= weekStart && k <= today) { weekMinutes += m; weekSessions += 1; }
      if (k === today) todayMinutes += m;
    });
    return { list: learning, totalMinutes: totalMinutes, weekMinutes: weekMinutes, todayMinutes: todayMinutes, totalSessions: learning.length, weekSessions: weekSessions };
  }
  function domainCounts() {
    const counts = {};
    DOMAINS.forEach(function (d) { counts[d.id] = 0; });
    allNotes().forEach(function (n) { if (counts[n.categoryId] !== undefined) counts[n.categoryId] += 1; });
    return counts;
  }
  function noteById(id) { return getNote(id); }

  // 最新答题记录映射（按 questionId 或 noteId+field）
  function recordKey(r) { return r.questionId || (r.noteId + ':' + r.field); }
  function latestRecordMap() {
    const map = {};
    listRecords().forEach(function (r) {
      const key = recordKey(r);
      const prev = map[key];
      if (!prev || String(r.createdAt || '') >= String(prev.createdAt || '')) map[key] = r;
    });
    return map;
  }
  function latestWrongRecords() {
    return WrongBook.unresolvedEntries().filter(function (entry) {
      if (!entry.noteId || !noteById(entry.noteId)) return false;
      if (!entry.question) return false;
      return entry.pendingReasons.indexOf('noteId-remap-pending') < 0 &&
        entry.pendingReasons.indexOf('noteId-conflict') < 0;
    }).map(function (entry) {
      const last = entry.lastWrong || {};
      return {
        id: last.eventId || entry.questionId,
        createdAt: entry.lastWrongAt || '',
        noteId: entry.noteId,
        field: entry.field,
        questionId: entry.questionId,
        correct: false,
        selectedKey: last.selectedKey || '',
        selectedText: last.selectedText || '',
        answerKey: last.answerKey || '',
        answerText: last.answerText || (entry.question && entry.question.answerText) || '',
        explanation: last.explanation || (entry.question && entry.question.explanation) || '',
        wrongCount: entry.wrongCount,
        historyQuestion: entry.question,
        pendingVerification: entry.pendingVerification === true,
        pendingReasons: entry.pendingReasons.slice(),
        statusCertain: entry.statusCertain !== false
      };
    });
  }
  function wrongBookCount() { return latestWrongRecords().length; }

  // ---------------- 每日任务 ----------------
  function dueTodayForTask() {
    const today = todayKey();
    const limit = Number(getSettings().dailyCount) || DEFAULT_DAILY_COUNT;
    return publishedNotes().filter(function (n) {
      return n.reviewStatus !== 'mastered' && n.reviewDate === today;
    }).sort(function (a, b) { return String(a.reviewDate || '').localeCompare(String(b.reviewDate || '')); }).slice(0, limit);
  }
  function ensureDailyTask() {
    let task = getDailyTask();
    const key = todayKey();
    const hasNotes = task && Array.isArray(task.noteIds) && task.noteIds.length > 0;
    if (!task || task.date !== key || !hasNotes) {
      // 同日已完成、且 noteIds 非空时不会重建；同日空任务会重建（P1 修复逻辑）
      const due = dueTodayForTask();
      task = {
        date: key,
        limit: Number(getSettings().dailyCount) || DEFAULT_DAILY_COUNT,
        noteIds: due.map(function (n) { return n.id; }),
        completedIds: [],
        answers: {},
        status: due.length ? 'in_progress' : 'empty',
        stats: { correct: 0, incorrect: 0 }
      };
      saveDailyTask(task);
    }
    if (!task.answers) task.answers = {};
    if (!Array.isArray(task.completedIds)) task.completedIds = [];
    if (!task.stats) task.stats = { correct: 0, incorrect: 0 };
    return task;
  }
  function dailyView(task) {
    const total = (task.noteIds || []).length;
    const completed = (task.completedIds || []).length;
    const stats = task.stats || { correct: 0, incorrect: 0 };
    let status = 'in_progress';
    if (total === 0) status = 'empty';
    else if (completed >= total) status = 'completed';
    return {
      date: task.date,
      limit: task.limit,
      total: total,
      completedCount: completed,
      remaining: Math.max(0, total - completed),
      status: status,
      insufficient: false,
      stats: { correct: Number(stats.correct || 0), incorrect: Number(stats.incorrect || 0) },
      accuracy: completed ? Math.round(Number(stats.correct || 0) * 100 / completed) : 0
    };
  }

  // ---------------- 今日选择题练习（独立于正式复习） ----------------
  function dailyQuizAttemptedKeys() {
    const keys = {};
    listRecords().forEach(function (record) {
      if (record.questionId) keys['id:' + record.questionId] = true;
      if (record.noteId && record.field) keys['nf:' + record.noteId + ':' + record.field] = true;
    });
    const records = listDailyQuizRecords();
    Object.keys(records).forEach(function (date) {
      const rec = records[date] || {};
      Object.keys(rec.answers || {}).forEach(function (id) { keys['id:' + id] = true; });
    });
    return keys;
  }

  function dailyQuizQuestionSeen(question, attempted) {
    if (!question) return true;
    return Boolean(attempted['id:' + question.id] || attempted['nf:' + question.noteId + ':' + question.field]);
  }

  function syncDailyQuizStats(record) {
    const questions = Array.isArray(record.questions) ? record.questions : [];
    const answers = record.answers && typeof record.answers === 'object' ? record.answers : {};
    const completedIds = questions.filter(function (q) { return Boolean(answers[q.id]); }).map(function (q) { return q.id; });
    const correctCount = completedIds.filter(function (id) { return answers[id] && answers[id].correct === true; }).length;
    const completedCount = completedIds.length;
    record.answerIds = Object.keys(answers);
    record.completedIds = completedIds;
    record.completedCount = completedCount;
    record.correctCount = correctCount;
    record.wrongCount = completedCount - correctCount;
    record.accuracy = completedCount ? Math.round(correctCount * 100 / completedCount) : 0;
    record.status = questions.length === 0 ? 'empty' : (completedCount >= questions.length ? 'completed' : 'in_progress');
    record.updatedAt = new Date().toISOString();
    return record;
  }

  function createDailyQuizRecord(date) {
    const pool = reviewPracticePool('');
    const uniquePool = [];
    const seenQuestionIds = {};
    pool.forEach(function (q) {
      if (!q || !q.id || seenQuestionIds[q.id]) return;
      seenQuestionIds[q.id] = true;
      uniquePool.push(q);
    });
    const attempted = dailyQuizAttemptedKeys();
    const unseen = [];
    const seen = [];
    uniquePool.forEach(function (q) {
      if (dailyQuizQuestionSeen(q, attempted)) seen.push(q);
      else unseen.push(q);
    });
    const selected = shuffle(unseen).concat(shuffle(seen)).slice(0, DAILY_QUIZ_LIMIT);
    const questions = selected.map(function (q) { return JSON.parse(JSON.stringify(q)); });
    const now = new Date().toISOString();
    return syncDailyQuizStats({
      date: date,
      questionIds: questions.map(function (q) { return q.id; }),
      questions: questions,
      answers: {},
      answerIds: [],
      completedIds: [],
      completedCount: 0,
      correctCount: 0,
      wrongCount: 0,
      accuracy: 0,
      status: questions.length ? 'in_progress' : 'empty',
      createdAt: now,
      updatedAt: now
    });
  }

  function ensureDailyQuiz() {
    const date = todayKey();
    const existing = getDailyQuizRecord(date);
    if (existing && Array.isArray(existing.questions) && existing.questions.length) {
      return syncDailyQuizStats(existing);
    }
    const generated = createDailyQuizRecord(date);
    if (!generated.questions.length && existing) return existing;
    saveDailyQuizRecord(generated);
    return generated;
  }

  function dailyQuizView(record) {
    const questions = record && Array.isArray(record.questions) ? record.questions : [];
    const answers = record && record.answers && typeof record.answers === 'object' ? record.answers : {};
    const completedIds = questions.filter(function (q) { return Boolean(answers[q.id]); }).map(function (q) { return q.id; });
    const correct = completedIds.filter(function (id) { return answers[id] && answers[id].correct === true; }).length;
    const total = questions.length;
    const completed = completedIds.length;
    return {
      total: total,
      completed: completed,
      remaining: Math.max(0, total - completed),
      correct: correct,
      wrong: completed - correct,
      accuracy: completed ? Math.round(correct * 100 / completed) : 0,
      status: total === 0 ? 'empty' : (completed >= total ? 'completed' : (completed ? 'in_progress' : 'ready'))
    };
  }

  function createDailyQuizState(record) {
    const questions = Array.isArray(record.questions) ? record.questions : [];
    const answers = record.answers || {};
    let index = questions.findIndex(function (q) { return !answers[q.id]; });
    if (index < 0) index = 0;
    return {
      date: record.date,
      index: index,
      phase: questions.length && !answers[questions[index].id] ? 'answering' : 'completed',
      selectedKey: '',
      selectedText: '',
      result: null
    };
  }

  function syncDailyQuizState(record) {
    const current = state.dailyQuiz;
    if (!current) return { state: null, reset: false };
    if (current.date === record.date) return { state: current, reset: false };
    state.dailyQuiz = createDailyQuizState(record);
    return { state: state.dailyQuiz, reset: true };
  }

  function dailyQuizCardHTML(record) {
    const view = dailyQuizView(record);
    let statusText = '未开始';
    let buttonText = '开始今日练习';
    if (view.total === 0) {
      statusText = '题库不足';
      buttonText = '暂无可练习题目';
    } else if (view.status === 'completed') {
      statusText = '今日选择题练习已完成';
      buttonText = '查看今日成绩';
    } else if (view.status === 'in_progress') {
      statusText = '进行中';
      buttonText = '继续今日练习';
    }
    const desc = view.total === 0
      ? '当前题库还不足，先记录知识后再来。'
      : (view.total < DAILY_QUIZ_LIMIT
        ? '题库不足 ' + DAILY_QUIZ_LIMIT + ' 道，今日已抽取全部可用 ' + view.total + ' 道。'
        : '每天从随时练题库随机抽取 ' + DAILY_QUIZ_LIMIT + ' 道选择题。');
    return '<div class="daily-quiz-card card">' +
      '<div class="daily-quiz-card__head"><div><div class="daily-quiz-card__title">今日选择题练习</div>' +
      '<div class="daily-quiz-card__desc">' + esc(desc) + '</div></div>' +
      '<div class="daily-quiz-card__badge">今日练习：' + view.completed + '/' + view.total + '</div></div>' +
      '<div class="daily-quiz-card__stats">' +
      '<div><div class="daily-quiz-card__num">' + view.completed + '</div><div class="daily-quiz-card__label">已完成</div></div>' +
      '<div><div class="daily-quiz-card__num">' + view.remaining + '</div><div class="daily-quiz-card__label">剩余</div></div>' +
      '<div><div class="daily-quiz-card__num">' + view.accuracy + '%</div><div class="daily-quiz-card__label">今日正确率</div></div>' +
      '</div>' +
      '<div class="daily-quiz-card__status">' + esc(statusText) + '</div>' +
      '<button class="primary-btn daily-quiz-card__btn" data-action="start-daily-quiz"' + (view.total ? '' : ' disabled') + '>' + esc(buttonText) + '</button>' +
      '</div>';
  }

  function startDailyQuiz() {
    const record = ensureDailyQuiz();
    const questions = Array.isArray(record.questions) ? record.questions : [];
    if (!questions.length) { toast('题库不足，暂无可练习题目'); return; }
    state.dailyQuiz = createDailyQuizState(record);
    goSub('daily-quiz', {});
  }

  function currentDailyQuestion() {
    const record = ensureDailyQuiz();
    const synced = syncDailyQuizState(record);
    const a = synced.state;
    if (!a || !record.questions || !record.questions[a.index]) return null;
    return record.questions[a.index];
  }

  function chooseDailyOption(key, text) {
    if (!state.dailyQuiz) return;
    const record = ensureDailyQuiz();
    const synced = syncDailyQuizState(record);
    if (synced.reset) { render(); return; }
    const a = synced.state;
    if (!a || a.phase !== 'answering') return;
    a.selectedKey = key || '';
    a.selectedText = text || '';
    render();
  }

  function recordDailyWrong(question, graded, eventId) {
    const latest = latestRecordMap();
    const previous = latest[question.id] || latest[question.noteId + ':' + question.field];
    if (previous && previous.correct === false) return;
    const previousWrong = listRecords().filter(function (record) {
      return record.questionId === question.id && record.correct === false;
    }).length;
    addRecord({
      noteId: question.noteId,
      field: question.field,
      questionId: question.id,
      correct: false,
      selectedKey: graded.selectedKey,
      selectedText: graded.selectedText,
      answerKey: question.answerKey,
      answerText: question.answerText,
      explanation: question.explanation || '',
      wrongCount: previousWrong + 1,
      eventId: eventId || DB.uid('ev'),
      source: WrongBook.SOURCES.DAILY_QUIZ
    });
  }

  function submitDailyAnswer() {
    if (!state.dailyQuiz) return;
    const record = ensureDailyQuiz();
    const synced = syncDailyQuizState(record);
    if (synced.reset) { render(); return; }
    const a = synced.state;
    if (!a || a.phase !== 'answering') return;
    const questions = Array.isArray(record.questions) ? record.questions : [];
    const question = questions[a.index];
    if (!question) return;
    if (record.answers && record.answers[question.id]) {
      a.result = record.answers[question.id];
      a.phase = 'result';
      render();
      return;
    }
    if (!a.selectedKey && !a.selectedText) { toast('请选择一个答案'); return; }
    const graded = Questions.gradeQuestion(question, a.selectedKey, a.selectedText);
    if (!graded) { toast('答案无效，请重新选择'); return; }
    const eventId = DB.uid('ev');
    const answer = {
      questionId: question.id,
      selectedKey: graded.selectedKey,
      selectedText: graded.selectedText,
      correct: graded.correct,
      answerKey: question.answerKey,
      answerText: question.answerText,
      explanation: question.explanation || '',
      eventId: eventId,
      source: WrongBook.SOURCES.DAILY_QUIZ,
      answeredAt: new Date().toISOString()
    };
    record.answers[question.id] = answer;
    syncDailyQuizStats(record);
    saveDailyQuizRecord(record);
    if (!graded.correct) recordDailyWrong(question, graded, eventId);
    a.result = answer;
    a.phase = 'result';
    a.selectedKey = graded.selectedKey;
    a.selectedText = graded.selectedText;
    render();
  }

  function dailyQuizNext() {
    if (!state.dailyQuiz) return;
    const record = ensureDailyQuiz();
    const synced = syncDailyQuizState(record);
    if (synced.reset) { render(); return; }
    const a = synced.state;
    if (!a || a.phase !== 'result') return;
    const questions = Array.isArray(record.questions) ? record.questions : [];
    const answers = record.answers || {};
    let index = questions.findIndex(function (q, i) { return i > a.index && !answers[q.id]; });
    if (index < 0) index = questions.findIndex(function (q) { return !answers[q.id]; });
    if (index < 0) {
      a.phase = 'completed';
      render();
      return;
    }
    a.index = index;
    a.phase = 'answering';
    a.result = null;
    a.selectedKey = '';
    a.selectedText = '';
    render();
  }

  // ---------------- 通用组件 HTML ----------------
  function pageHeader(title, opts) {
    opts = opts || {};
    return '<div class="app-header"><div class="app-header__bar">' +
      (opts.back ? '<button class="app-header__back" data-action="back" aria-label="返回"><div class="app-header__chevron"></div></button>' : '') +
      '<div class="app-header__title">' + esc(title) + '</div>' +
      (opts.right || '') +
      '</div></div>';
  }
  function tabbarHTML(active) {
    const tabs = [
      { route: 'home', label: '首页', icon: 'home' },
      { route: 'library', label: '知识库', icon: 'library' },
      { route: 'review', label: '复习中心', icon: 'review' },
      { route: 'profile', label: '我的', icon: 'profile' }
    ];
    return '<nav class="tabbar"><div class="tabbar__inner">' + tabs.map(function (t) {
      const on = t.route === active;
      return '<button class="tabbar__item' + (on ? ' is-active' : '') + '" data-action="go-tab" data-tab="' + t.route + '">' +
        '<img src="assets/tabbar/' + t.icon + (on ? '-active' : '') + '.png" alt="">' +
        '<span>' + t.label + '</span></button>';
    }).join('') + '</div></nav>';
  }
  function emptyStateHTML(opts) {
    const icon = opts.icon || 'book';
    return '<div class="empty-state">' +
      '<div class="empty-state__art"><div class="empty-state__circle"></div><div class="empty-state__sheet">' +
      '<div class="empty-state__line empty-state__line--long"></div>' +
      '<div class="empty-state__line"></div>' +
      '<div class="empty-state__line empty-state__line--short"></div>' +
      (icon === 'search' ? '<div class="empty-state__search"></div>' : icon === 'review' ? '<div class="empty-state__check">✓</div>' : '<div class="empty-state__dot"></div>') +
      '</div></div>' +
      '<div class="empty-state__title">' + esc(opts.title) + '</div>' +
      (opts.desc ? '<div class="empty-state__desc">' + esc(opts.desc) + '</div>' : '') +
      (opts.actionText ? '<button class="empty-state__action" data-action="' + esc(opts.action || '') + '">' + esc(opts.actionText) + '</button>' : '') +
      '</div>';
  }
  function noteCardHTML(note, q) {
    const domain = getDomain(note.categoryId);
    const status = getReviewStatus(note.reviewStatus);
    const tagList = Array.isArray(note.tags) ? note.tags : [];
    const tags = tagList.slice(0, 3);
    const extraTags = tagList.length - tags.length;
    const summary = noteSummary(note);
    let excerptHtml = '';
    if (q) {
      const excerpt = Questions.buildExcerpt(note, q);
      if (excerpt) {
        excerptHtml = Questions.highlightSegments(excerpt, q).map(function (seg) {
          return seg.hit ? '<span class="note-card__hl">' + esc(seg.text) + '</span>' : esc(seg.text);
        }).join('');
      }
    }
    if (!excerptHtml) {
      const text = summary ? truncate(summary, 96) : '七维内容待补充，点击继续完善';
      excerptHtml = esc(text);
    }
    const reviewText = note.status !== 'draft' ? formatReviewHint(note.reviewDate) : '';
    return '<div class="note-card" data-action="open-note" data-id="' + esc(note.id) + '">' +
      '<div class="note-card__top">' +
      '<div class="note-card__domain" style="background:' + domain.softColor + ';color:' + domain.color + ';">' +
      '<div class="note-card__domain-dot" style="background:' + domain.color + ';"></div>' +
      '<span>' + esc(domain.name) + '</span>' +
      '</div>' +
      (note.status === 'draft' ? '<div class="note-card__draft">草稿</div>' : '') +
      '</div>' +
      '<div class="note-card__title">' + esc(note.title || '未命名知识') + '</div>' +
      '<div class="note-card__excerpt">' + excerptHtml + '</div>' +
      (tags.length ? '<div class="note-card__tags">' + tags.map(function (t) { return '<span class="note-card__tag"># ' + esc(t) + '</span>'; }).join('') + (extraTags > 0 ? '<span class="note-card__tag-more">+' + extraTags + '</span>' : '') + '</div>' : '') +
      '<div class="note-card__bottom"><span class="note-card__date">' + esc(formatRelative(note.createdAt)) + '</span>' +
      (reviewText ? '<span class="note-card__review" style="color:' + status.color + ';background:' + status.softColor + ';">' + esc(reviewText) + '</span>' : '') +
      '</div></div>';
  }

  // ---------------- 路由 ----------------
  function isTabRoute(route) { return ['home', 'library', 'review', 'profile'].indexOf(route) > -1; }
  function goTab(route) {
    if (!isTabRoute(route)) return;
    if (route === 'review') {
      state.review.tab = 'today';
      state.review.domainId = '';
      state.review.wrongStatus = 'unresolved';
      state.review.openWrongId = '';
      state.review.doubaoPickerOpen = false;
    }
    state.stack = [];
    state.route = route;
    state.params = {};
    state.library.filterOpen = false;
    render();
  }
  function goSub(route, params) {
    state.stack.push({ route: state.route, params: state.params });
    state.route = route;
    state.params = params || {};
    render();
  }
  function back() {
    if (state.stack.length) {
      const prev = state.stack.pop();
      state.route = prev.route;
      state.params = prev.params || {};
    } else {
      state.route = 'home';
      state.params = {};
    }
    render();
  }
  function replaceSub(route, params) {
    state.route = route;
    state.params = params || {};
    const top = state.stack[state.stack.length - 1];
    if (top && top.route === route && JSON.stringify(top.params || {}) === JSON.stringify(params || {})) state.stack.pop();
    render();
  }

  function render(opts) {
    opts = opts || {};
    networkCleanup();
    let html = '';
    if (state.route === 'home') html = renderHome();
    else if (state.route === 'library') html = renderLibrary();
    else if (state.route === 'profile') html = renderProfile();
    else if (state.route === 'review') html = renderReview();
    else if (state.route === 'brief-review') html = renderBriefReview();
    else if (state.route === 'qa-records') html = renderQaRecords();
    else if (state.route === 'daily-quiz') html = renderDailyQuiz();
    else if (state.route === 'pending-relations') html = renderPendingRelations();
    else if (state.route === 'answer') html = renderAnswer();
    else if (state.route === 'wrong-retry') html = renderWrongRetry();
    else if (state.route === 'note-edit') html = renderNoteEdit();
    else if (state.route === 'note-detail') html = renderNoteDetail();
    else if (state.route === 'network') html = renderNetwork();
    else if (state.route === 'backup') html = renderBackup();
    else if (state.route === 'help') html = renderHelp();
    else html = renderHome();
    if (isTabRoute(state.route)) html += tabbarHTML(state.route);
    if (state.manualCopy.open) html += manualCopySheetHTML();
    app.innerHTML = html;
    if (state.route === 'network') networkAfterRender();
    syncTimer();
    if (opts.focusId) {
      const el = document.getElementById(opts.focusId);
      if (el) {
        el.focus();
        if (el.setSelectionRange) { try { el.setSelectionRange(el.value.length, el.value.length); } catch (e) {} }
      }
    }
    if (opts.keepScroll) window.scrollTo(0, opts.scrollY || window.scrollY || 0);
    else window.scrollTo(0, 0);
  }

  // ---------------- 首页 ----------------
  function renderHome() {
    const notes = allNotes();
    const published = notes.filter(function (n) { return n.status !== 'draft'; });
    const total = notes.length;
    const drafts = total - published.length;
    const due = dueNotes().length;
    const weekStart = startOfWeekKey(todayKey());
    const weekNew = notes.filter(function (n) { return n.createdAt && dateKeyOf(n.createdAt) >= weekStart; }).length;
    const counts = domainCounts();
    const recent = notes.slice().sort(function (a, b) {
      return String(b.createdAt || '').localeCompare(String(a.createdAt || ''));
    }).slice(0, 3);
    const hour = new Date().getHours();
    const greeting = hour < 6 ? '夜深了' : hour < 12 ? '早上好' : hour < 14 ? '中午好' : hour < 18 ? '下午好' : '晚上好';
    const dateLabel = formatDateCN(new Date()) + ' · 周' + weekdayShort(new Date());
    const q = state.home.q;

    const domainCards = DOMAINS.map(function (d) {
      return '<div class="domain-card card card-press" data-action="home-domain" data-id="' + d.id + '">' +
        '<div class="domain-card__icon" style="background:' + d.softColor + ';color:' + d.color + ';">' + esc(d.short) + '</div>' +
        '<div class="domain-card__body"><div class="domain-card__name">' + esc(d.name) + '</div>' +
        '<div class="domain-card__desc">' + esc(d.desc) + '</div></div>' +
        '<div class="domain-card__count" style="color:' + d.color + ';">' + (counts[d.id] || 0) + '</div></div>';
    }).join('');

    const recentHtml = recent.length
      ? recent.map(function (n) { return '<div class="recent-item">' + noteCardHTML(n) + '</div>'; }).join('')
      : emptyStateHTML({ title: '从第一条知识开始', desc: '不必等想清楚再记录。先写下「知」，之后可以随时补充另外六个维度。', actionText: '记录一条知识', action: 'new-note', icon: 'book' });

    return '<div class="pkm-page" id="view-home">' +
      pageHeader('李鹏飞知识管理') +
      '<div class="page-content page-with-tabbar home">' +
      '<div class="home-date"><span>' + esc(dateLabel) + '</span><div class="sync-dot"><div class="sync-dot__dot"></div>本地已保存</div></div>' +
      '<div class="hero fade-up">' +
      '<div class="hero__ring hero__ring--one"></div><div class="hero__ring hero__ring--two"></div>' +
      '<div class="hero__eyebrow">' + esc(greeting) + '，李鹏飞</div>' +
      '<div class="hero__title">把零散的知识，<br>连成自己的体系。</div>' +
      '<div class="hero__foot"><span>输入</span><span class="hero__dot">·</span><span>理解</span><span class="hero__dot">·</span><span>连接</span><span class="hero__dot">·</span><span>应用</span><span class="hero__dot">·</span><span>复习</span></div>' +
      '</div>' +
      '<div class="search-wrap"><div class="search-box"><div class="search-icon"></div>' +
      '<input class="search-input" id="home-search" value="' + esc(q) + '" placeholder="搜索标题、正文或标签">' +
      '<div class="search-clear" id="home-search-clear" data-action="clear-home-search" style="' + (q ? '' : 'display:none;') + '">×</div>' +
      '</div></div>' +
      '<div class="stat-grid">' +
      '<div class="stat-card card card-press" data-action="go-tab" data-tab="library"><div class="stat-card__value">' + total + '</div><div class="stat-card__label">知识总量</div><div class="stat-card__hint">全部知识卡片</div></div>' +
      '<div class="stat-card card"><div class="stat-card__value stat-card__value--green">' + weekNew + '</div><div class="stat-card__label">本周新增</div><div class="stat-card__hint">持续输入</div></div>' +
      '<div class="stat-card card card-press" data-action="open-review"><div class="stat-card__value stat-card__value--orange">' + due + '</div><div class="stat-card__label">待复习</div><div class="stat-card__hint">今日 + 逾期</div></div>' +
      '</div>' +
      dailyExplorationCardHTML() +
      '<div class="section"><div class="section-head"><div><div class="section-title">八大知识领域</div><div class="section-subtitle">选择一个领域，开始构建你的知识地图</div></div></div>' +
      '<div class="domain-grid">' + domainCards + '</div></div>' +
      '<div class="section"><div class="section-head"><div class="flex"><div class="section-title">最近添加</div>' + (drafts ? '<div class="draft-badge">' + drafts + ' 篇草稿</div>' : '') + '</div>' +
      '<div class="section-link" data-action="go-tab" data-tab="library">全部<div class="chevron-right"></div></div></div>' +
      recentHtml + '</div>' +
      '</div>' +
      '<div class="fab" data-action="new-note"><div class="fab-plus"></div><span>记录知识</span></div>' +
      '</div>';
  }

  // ---------------- 知识库 ----------------
  function libraryFiltered() {
    const lib = state.library;
    const q = lib.q.trim();
    let list = allNotes().filter(function (n) {
      if (lib.domainId && n.categoryId !== lib.domainId) return false;
      if (lib.tag && (n.tags || []).indexOf(lib.tag) < 0) return false;
      if (q && !Questions.findMatch(n, q)) return false;
      return true;
    });
    list.sort(function (a, b) {
      if (lib.sort === 'oldest') return String(a.createdAt || '').localeCompare(String(b.createdAt || ''));
      if (lib.sort === 'updated') return String(b.updatedAt || '').localeCompare(String(a.updatedAt || ''));
      return String(b.createdAt || '').localeCompare(String(a.createdAt || ''));
    });
    return list;
  }
  function libraryTags() {
    const map = {};
    allNotes().forEach(function (n) {
      if (state.library.domainId && n.categoryId !== state.library.domainId) return;
      (n.tags || []).forEach(function (t) { map[t] = (map[t] || 0) + 1; });
    });
    return Object.keys(map).map(function (t) { return { name: t, count: map[t] }; })
      .sort(function (a, b) { return b.count - a.count; });
  }
  function renderLibrary() {
    const lib = state.library;
    const q = lib.q.trim();
    const list = libraryFiltered();
    const tags = libraryTags();
    const sort = SORTS.find(function (s) { return s.value === lib.sort; }) || SORTS[0];
    const activeCount = (lib.tag ? 1 : 0);

    const domainChips = [{ id: '', name: '全部' }].concat(DOMAINS).map(function (d) {
      const active = lib.domainId === d.id;
      return '<div class="domain-chip' + (active ? ' active' : '') + '" data-action="lib-domain" data-id="' + d.id + '">' +
        (d.id ? '<div class="domain-chip__dot" style="background:' + d.color + ';"></div>' : '') +
        '<span>' + esc(d.name) + '</span></div>';
    }).join('');

    const listHtml = list.length
      ? list.map(function (n) { return '<div class="note-item">' + noteCardHTML(n, q) + '</div>'; }).join('')
      : emptyStateHTML({
          title: (q || lib.domainId || lib.tag) ? '没有找到相关知识' : '知识库还是空的',
          desc: (q || lib.domainId || lib.tag) ? '换一个关键词，或清除筛选条件再试试。' : '先记录一条知识，之后可以继续补充七维内容。',
          actionText: (q || lib.domainId || lib.tag) ? '清除搜索条件' : '记录第一条知识',
          action: (q || lib.domainId || lib.tag) ? 'clear-library-filters' : 'new-note',
          icon: (q || lib.domainId || lib.tag) ? 'search' : 'book'
        });

    const filterSheet = lib.filterOpen ? (
      '<div class="sheet-mask" data-mask="filter">' +
      '<div class="sheet">' +
      '<div class="sheet-handle"></div>' +
      '<div class="sheet-head"><div><div class="sheet-title">筛选知识</div><div class="sheet-subtitle">' + (lib.domainId ? esc(getDomain(lib.domainId).name) : '全部领域') + '</div></div>' +
      '<div class="sheet-close" data-action="close-filter">×</div></div>' +
      '<div class="sheet-body">' +
      '<div class="filter-group"><div class="filter-group__head">标签</div>' +
      (tags.length ? '<div class="filter-options"><div class="option-chip' + (!lib.tag ? ' active' : '') + '" data-action="pick-tag" data-tag="">不限</div>' +
        tags.map(function (t) {
          return '<div class="option-chip' + (lib.tag === t.name ? ' active' : '') + '" data-action="pick-tag" data-tag="' + esc(t.name) + '"># ' + esc(t.name) + '</div>';
        }).join('') + '</div>' : '<div class="filter-empty">还没有标签，在知识录入时添加</div>') +
      '</div></div>' +
      '<div class="sheet-actions"><button class="ghost-btn sheet-reset" data-action="reset-filter">重置筛选</button>' +
      '<button class="primary-btn sheet-apply" data-action="close-filter">查看结果</button></div>' +
      '<div class="safe-spacer"></div></div></div>'
    ) : '';

    const activeFilterHtml = lib.tag ? '<div class="active-filters"><div class="active-filter" data-action="clear-lib-tag"><span># ' + esc(lib.tag) + '</span><span class="active-filter__x">×</span></div></div>' : '';

    return '<div class="pkm-page" id="view-library">' +
      pageHeader('知识库') +
      '<div class="page-content page-with-tabbar library">' +
      '<div class="search-box"><div class="search-icon"></div>' +
      '<input class="search-input" id="lib-search" value="' + esc(lib.q) + '" placeholder="搜索标题、正文、标签">' +
      (lib.q ? '<div class="search-clear" data-action="clear-lib-search">×</div>' : '') + '</div>' +
      '<div class="domain-scroll"><div class="domain-list">' + domainChips + '</div></div>' +
      '<div class="library-tools">' +
      '<div class="tool-btn" data-action="open-filter"><div class="filter-icon"><div></div><div></div><div></div></div><span>筛选</span>' + (activeCount ? '<div class="tool-badge">' + activeCount + '</div>' : '') + '</div>' +
      '<div class="tool-btn" data-action="cycle-sort"><span>' + esc(sort.label) + '</span><div class="sort-caret"></div></div>' +
      '<div class="result-count">' + list.length + ' 条</div></div>' +
      activeFilterHtml +
      listHtml +
      '</div>' +
      '<div class="fab" data-action="new-note"><div class="fab-plus"></div><span>记录知识</span></div>' +
      filterSheet +
      '</div>';
  }

  // ---------------- 学习中心（历史实现，已移除用户入口与路由分发） ----------------
  function getMonthCells(year, month, selectedDate) {
    const today = todayKey();
    const first = new Date(year, month - 1, 1);
    const leading = (first.getDay() + 6) % 7; // 周一开头
    const daysInMonth = new Date(year, month, 0).getDate();
    const activity = {};
    function add(map, key) { if (key) activity[key] = (activity[key] || 0) + 1; }
    const counts = {};
    listNotes().forEach(function (n) { const k = dateKeyOf(n.createdAt); if (k) counts[k] = (counts[k] || 0) + 1; });
    listLearning().forEach(function (r) { const k = r.date; if (k) counts[k] = (counts[k] || 0) + 1; });
    listRecords().forEach(function (r) { const k = dateKeyOf(r.createdAt); if (k) counts[k] = (counts[k] || 0) + 1; });
    const cells = [];
    for (let i = 0; i < leading; i++) cells.push({ blank: true, key: 'b' + i });
    for (let day = 1; day <= daysInMonth; day++) {
      const date = year + '-' + pad(month) + '-' + pad(day);
      const c = counts[date] || 0;
      cells.push({
        blank: false, key: date, day: day, date: date,
        isToday: date === today, selected: date === selectedDate,
        level: c >= 4 ? 3 : c >= 2 ? 2 : c >= 1 ? 1 : 0
      });
    }
    while (cells.length % 7 !== 0) cells.push({ blank: true, key: 't' + cells.length });
    return cells;
  }

  function renderLearning() {
    const notes = allNotes();
    const published = notes.filter(function (n) { return n.status !== 'draft'; });
    const ls = learningStats();
    const today = todayKey();
    const weekStart = startOfWeekKey(today);
    const weekNotes = notes.filter(function (n) { return n.createdAt && dateKeyOf(n.createdAt) >= weekStart; }).length;
    const masteredCount = notes.filter(function (n) { return n.reviewStatus === 'mastered'; }).length;
    const streak = calcStreak();
    const masteryRate = published.length ? Math.round(masteredCount * 100 / published.length) : 0;
    let completenessSum = 0;
    published.forEach(function (n) { completenessSum += noteFilledCount(n); });
    const avgCompleteness = published.length ? Math.round(completenessSum * 100 / (published.length * 7)) : 0;

    const selectedDate = state.learning.selectedDate;
    const selectedLabel = formatDateCN(selectedDate) + ' · 周' + weekdayShort(selectedDate);
    const dayNotes = notes.filter(function (n) { return dateKeyOf(n.createdAt) === selectedDate; });
    const dayLearning = ls.list.filter(function (r) { return r.date === selectedDate; });
    const dayMinutes = dayLearning.reduce(function (sum, r) { return sum + (Number(r.minutes) || 0); }, 0);
    const daySessionCount = dayLearning.length;

    // 月历
    const base = new Date();
    const target = new Date(base.getFullYear(), base.getMonth() + state.learning.monthShift, 1);
    const year = target.getFullYear(), month = target.getMonth() + 1;
    const monthTitle = year + '年' + month + '月';
    const cells = getMonthCells(year, month, selectedDate);
    const calendarHtml = cells.map(function (c) {
      if (c.blank) return '<div class="calendar-cell is-blank"></div>';
      return '<div class="calendar-cell' + (c.isToday ? ' is-today' : '') + (c.selected ? ' is-selected' : '') + '" data-action="pick-date" data-date="' + c.date + '">' +
        '<div class="calendar-day">' + c.day + '</div>' +
        '<div class="calendar-dots">' + (c.level >= 1 ? '<div class="calendar-dot"></div>' : '') +
        (c.level >= 2 ? '<div class="calendar-dot calendar-dot--mid"></div>' : '') +
        (c.level >= 3 ? '<div class="calendar-dot calendar-dot--high"></div>' : '') + '</div></div>';
    }).join('');

    // 最近 7 天趋势
    const trendDays = [];
    for (let i = 6; i >= 0; i--) {
      const key = addDays(today, -i);
      const minutes = ls.list.filter(function (r) { return r.date === key; }).reduce(function (s, r) { return s + (Number(r.minutes) || 0); }, 0);
      trendDays.push({ date: key, minutes: minutes, label: weekdayShort(key), isToday: key === today });
    }
    const maxMinutes = Math.max.apply(null, trendDays.map(function (d) { return d.minutes; }).concat([1]));
    const trendHtml = trendDays.map(function (d) {
      return '<div class="trend-col"><div class="trend-value">' + d.minutes + '</div>' +
        '<div class="trend-bar-wrap"><div class="trend-bar" style="height:' + Math.round(d.minutes * 100 / maxMinutes) + '%;"></div></div>' +
        '<div class="trend-label' + (d.isToday ? ' is-today' : '') + '">' + d.label + '</div></div>';
    }).join('');

    // 领域分布
    const counts = domainCounts();
    const maxDomain = Math.max.apply(null, DOMAINS.map(function (d) { return counts[d.id] || 0; }).concat([1]));
    const domainBars = DOMAINS.map(function (d) {
      const c = counts[d.id] || 0;
      return '<div class="domain-bar"><div class="domain-bar__head"><div class="domain-bar__name"><div class="domain-bar__dot" style="background:' + d.color + ';"></div><span>' + esc(d.name) + '</span></div>' +
        '<span class="domain-bar__count">' + c + '</span></div>' +
        '<div class="domain-bar__track"><div class="domain-bar__fill" style="width:' + Math.round(c * 100 / maxDomain) + '%;background:' + d.color + ';"></div></div></div>';
    }).join('');

    const dayNotesHtml = dayNotes.length
      ? dayNotes.map(function (n) {
          const domain = getDomain(n.categoryId);
          return '<div class="day-note" data-action="open-note" data-id="' + esc(n.id) + '">' +
            '<div class="day-note__dot" style="background:' + domain.color + ';"></div>' +
            '<div class="day-note__body"><div class="day-note__title">' + esc(n.title || '未命名知识') + '</div>' +
            '<div class="day-note__meta">' + esc(domain.name) + '</div></div><div class="chevron-right"></div></div>';
        }).join('')
      : daySessionCount
        ? '<div class="day-note-empty">这一天只有学习时长记录，没有新增知识。</div>'
        : '<div class="day-empty"><div class="day-empty__text">这一天还没有记录</div><div class="day-empty__action" data-action="new-note">记录一条知识</div></div>';

    const timerRunning = state.learning.timerRunning;
    const timerText = timerRunning ? formatTimer(Math.floor((Date.now() - state.learning.timerStart) / 1000)) : '00:00';

    const logSheet = state.learning.logOpen ? (
      '<div class="sheet-mask" data-mask="log">' +
      '<div class="sheet">' +
      '<div class="sheet-handle"></div>' +
      '<div class="sheet-head"><div><div class="sheet-title">记录学习时长</div><div class="sheet-subtitle">用于统计专注投入，不会修改知识内容</div></div>' +
      '<div class="sheet-close" data-action="close-log">×</div></div>' +
      '<div class="log-quick">' + [15, 30, 45, 60, 90].map(function (m) {
        return '<div class="log-quick__item' + (Number(state.learning.logMinutes) === m ? ' is-active' : '') + '" data-action="pick-log-minutes" data-minutes="' + m + '">' + m + ' 分钟</div>';
      }).join('') + '</div>' +
      '<div class="log-input-row"><span class="log-input-row__label">自定义</span>' +
      '<input class="log-input" id="log-minutes" type="number" min="1" max="600" value="' + esc(state.learning.logMinutes) + '">' +
      '<span class="log-input-row__unit">分钟</span></div>' +
      '<div class="date-picker-row"><span class="date-picker-row__label">学习日期</span>' +
      '<input class="native-date" id="log-date" type="date" value="' + esc(state.learning.logDate) + '" style="flex:1;margin-left:8px;"></div>' +
      '<div class="sheet-actions"><button class="primary-btn" data-action="save-log">保存记录</button></div>' +
      '<div class="safe-spacer"></div></div></div>'
    ) : '';

    return '<div class="pkm-page" id="view-learning">' +
      pageHeader('学习中心') +
      '<div class="page-content page-with-tabbar learning-page">' +
      '<div class="learning-date"><span>' + esc(selectedLabel) + '</span>' + (streak > 0 ? '<div class="streak-pill">连续 ' + streak + ' 天</div>' : '') + '</div>' +
      '<div class="learning-hero"><div class="learning-hero__ring"></div>' +
      '<div class="learning-hero__eyebrow">学习累计</div>' +
      '<div class="learning-hero__value">' + ls.totalMinutes + '<text>分钟</text></div>' +
      '<div class="learning-hero__desc">本周 ' + ls.weekMinutes + ' 分钟 · 共 ' + ls.totalSessions + ' 次记录</div>' +
      '<div class="learning-hero__grid">' +
      '<div class="hero-metric"><div class="hero-metric__value">' + published.length + '</div><div class="hero-metric__label">已收录知识</div></div>' +
      '<div class="hero-metric"><div class="hero-metric__value">' + masteryRate + '%</div><div class="hero-metric__label">掌握率</div></div>' +
      '<div class="hero-metric"><div class="hero-metric__value">' + avgCompleteness + '%</div><div class="hero-metric__label">七维完整度</div></div>' +
      '</div></div>' +
      '<div class="metric-grid">' +
      '<div class="metric-card card"><div class="metric-card__label">知识总量</div><div class="metric-card__value">' + notes.length + '</div><div class="metric-card__hint">' + (notes.length - published.length) + ' 篇草稿</div></div>' +
      '<div class="metric-card card"><div class="metric-card__label">本周新增</div><div class="metric-card__value metric-card__value--green">' + weekNotes + '</div><div class="metric-card__hint">持续输入</div></div>' +
      '<div class="metric-card card"><div class="metric-card__label">已掌握</div><div class="metric-card__value metric-card__value--orange">' + masteredCount + '</div><div class="metric-card__hint">复习巩固</div></div>' +
      '<div class="metric-card card"><div class="metric-card__label">连续学习</div><div class="metric-card__value">' + streak + '<text>天</text></div><div class="metric-card__hint">保持节奏</div></div>' +
      '</div>' +
      '<div class="card timer-card"><div class="timer-card__head"><div><div class="timer-card__title">专注计时</div><div class="timer-card__desc">学习结束后自动记录本次时长</div></div>' +
      '<div class="timer-status' + (timerRunning ? ' is-running' : '') + '">' + (timerRunning ? '计时中' : '待开始') + '</div></div>' +
      '<div class="timer-display' + (timerRunning ? ' is-running' : '') + '" id="timer-display">' + esc(timerText) + '</div>' +
      '<div class="timer-actions">' +
      (timerRunning ? '<button class="primary-btn timer-btn timer-btn--stop" data-action="timer-stop">结束并记录</button>' : '<button class="primary-btn timer-btn" data-action="timer-start">开始计时</button>') +
      '<button class="ghost-btn timer-btn timer-btn--manual" data-action="open-log">手动记录</button></div></div>' +
      '<div class="card calendar-card"><div class="calendar-head"><div class="calendar-month">' + monthTitle + '</div>' +
      '<div class="calendar-nav"><div class="calendar-nav__btn" data-action="change-month" data-delta="-1">‹</div><div class="calendar-nav__btn" data-action="change-month" data-delta="1">›</div></div></div>' +
      '<div class="calendar-weekdays">' + ['一', '二', '三', '四', '五', '六', '日'].map(function (w) { return '<div class="calendar-weekday">' + w + '</div>'; }).join('') + '</div>' +
      '<div class="calendar-grid">' + calendarHtml + '</div>' +
      '<div class="calendar-legend"><span>记录知识或学习时长都会点亮当天</span><div class="calendar-legend__dots"><div class="legend-dot"></div><div class="legend-dot legend-dot--mid"></div><div class="legend-dot legend-dot--high"></div></div></div></div>' +
      '<div class="card trend-card"><div class="section-head"><div><div class="section-title">最近 7 天</div><div class="section-subtitle">输入与学习节奏</div></div></div>' +
      '<div class="trend-chart">' + trendHtml + '</div></div>' +
      '<div class="card domain-card"><div class="section-head"><div><div class="section-title">领域分布</div><div class="section-subtitle">知识在各领域的积累</div></div></div>' +
      '<div class="domain-bars">' + domainBars + '</div></div>' +
      '<div class="card day-card"><div class="section-head"><div><div class="section-title">当天记录</div><div class="section-subtitle">' + esc(selectedLabel) + ' · ' + dayMinutes + ' 分钟 · ' + daySessionCount + ' 次</div></div></div>' +
      dayNotesHtml + '</div>' +
      '</div>' +
      '<div class="study-log-fab" data-action="open-log"><div class="study-log-fab__plus">+</div><span>记录时长</span></div>' +
      logSheet +
      '</div>';
  }

  // ---------------- 我的 ----------------
  function renderProfile() {
    const notes = allNotes();
    const published = notes.filter(function (n) { return n.status !== 'draft'; });
    const mastered = notes.filter(function (n) { return n.reviewStatus === 'mastered'; }).length;
    const due = dueNotes().length;
    const weekStart = startOfWeekKey(todayKey());
    const weekNew = notes.filter(function (n) { return n.createdAt && dateKeyOf(n.createdAt) >= weekStart; }).length;
    const draftCount = notes.length - published.length;
    const percent = notes.length ? Math.round(published.length * 100 / notes.length) : 0;
    const groups = [
      { title: '知识管理', items: [
        { key: 'review', icon: '复', tone: '#F59E0B', soft: '#FFF5E5', title: '复习中心', desc: '安排今天要复习的知识' },
        { key: 'backup', icon: '备', tone: '#2563EB', soft: '#EAF2FF', title: '数据备份与恢复', desc: '导出与导入 JSON 备份' }
      ] },
      { title: '系统', items: [
        { key: 'help', icon: '?', tone: '#10B981', soft: '#E8F8F1', title: '使用说明', desc: '七维模型与常见问题' }
      ] }
    ];
    const menuHtml = groups.map(function (g) {
      return '<div class="menu-group"><div class="menu-group__title">' + esc(g.title) + '</div><div class="menu-card card">' +
        g.items.map(function (it) {
          return '<div class="menu-item" data-action="profile-menu" data-key="' + it.key + '">' +
            '<div class="menu-icon" style="background:' + it.soft + ';color:' + it.tone + ';">' + esc(it.icon) + '</div>' +
            '<div class="menu-body"><div class="menu-title">' + esc(it.title) + '</div><div class="menu-desc">' + esc(it.desc) + '</div></div>' +
            '<div class="chevron-right"></div></div>';
        }).join('') + '</div></div>';
    }).join('');

    return '<div class="pkm-page" id="view-profile">' +
      pageHeader('我的') +
      '<div class="page-content page-with-tabbar profile-page">' +
      '<div class="profile-hero"><div class="profile-hero__bg">PKM</div>' +
      '<div class="profile-avatar"><span>李</span></div>' +
      '<div class="profile-info"><div class="profile-name">李鹏飞</div><div class="profile-sub">个人知识管理系统 · V1.0.0</div>' +
      '<div class="profile-openid">数据模式 本地浏览器存储</div></div>' +
      '<div class="profile-badge">长期主义</div></div>' +
      '<div class="profile-stats card">' +
      '<div class="profile-stat"><div class="profile-stat__value">' + notes.length + '</div><div class="profile-stat__label">知识总量</div></div>' +
      '<div class="profile-stat"><div class="profile-stat__value">' + published.length + '</div><div class="profile-stat__label">已收录</div></div>' +
      '<div class="profile-stat"><div class="profile-stat__value">' + mastered + '</div><div class="profile-stat__label">已掌握</div></div>' +
      '<div class="profile-stat"><div class="profile-stat__value profile-stat__value--orange">' + due + '</div><div class="profile-stat__label">待复习</div></div>' +
      '</div>' +
      '<div class="sync-card card" data-action="profile-menu" data-key="backup">' +
      '<div class="sync-icon is-online"><div class="sync-icon__dot"></div></div>' +
      '<div class="sync-body"><div class="sync-title">本地保存正常</div><div class="sync-desc">数据已保存在当前浏览器（localStorage），建议定期导出备份</div></div>' +
      '<div class="sync-action">数据备份</div></div>' +
      '<div class="library-overview card"><div class="overview-head"><div><div class="overview-title">我的知识库</div>' +
      '<div class="overview-sub">本周新增 ' + weekNew + ' 条</div></div>' +
      '<div class="overview-link" data-action="open-review">复习<div class="chevron-right"></div></div></div>' +
      '<div class="overview-bar"><div class="overview-bar__fill" style="width:' + percent + '%;"></div></div>' +
      '<div class="overview-foot"><span>' + draftCount + ' 篇草稿待完善</span><span>' + mastered + ' 条已掌握</span></div></div>' +
      menuHtml +
      '<div class="profile-footer" data-action="about"><div class="profile-footer__name">李鹏飞知识管理 PKM</div>' +
      '<div class="profile-footer__version">Version 1.0.0 · 网页版（数据保存在本机浏览器）</div></div>' +
      '</div></div>';
  }

  // ---------------- 复习中心 ----------------
  function reviewPoolNotes(domainId) {
    return publishedNotes().filter(function (n) { return !domainId || n.categoryId === domainId; });
  }
  function reviewPracticePool(domainId) {
    return Questions.buildPracticePool(reviewPoolNotes(domainId));
  }
  function questionForNote(note, field) {
    const set = Questions.buildQuestionSetForNote(note, allNotes());
    if (!set.length) return null;
    if (field) {
      const found = set.find(function (q) { return q.field === field; });
      if (found) return found;
    }
    return set[0];
  }
  function annotateQuestion(q, answered, correct, selectedKey, selectedText, answerKey, answerText, explanation, wrongCount) {
    const finalAnswerKey = (answerKey === undefined || answerKey === null || answerKey === '') ? (q.answerKey || '') : answerKey;
    const finalAnswerText = (answerText === undefined || answerText === null || answerText === '') ? (q.answerText || '') : answerText;
    const finalExplanation = (explanation === undefined || explanation === null || explanation === '') ? (q.explanation || '') : explanation;
    return Object.assign({}, q, {
      answered: answered === true,
      correct: correct === true,
      selectedKey: selectedKey || '',
      selectedText: selectedText || '',
      answerKey: finalAnswerKey,
      answerText: finalAnswerText,
      explanation: finalExplanation,
      wrongCount: Number(wrongCount || 0)
    });
  }
  function decorateReviewItem(item, number) {
    const status = getReviewStatus(item.reviewStatus);
    let statusText = status.label;
    let statusClass = 'is-pending';
    if (item.answered) {
      statusText = item.correct ? '已答对' : '已答错';
      statusClass = item.correct ? 'is-correct' : 'is-wrong';
    }
    return Object.assign({}, item, {
      number: number,
      indexLabel: number < 10 ? '0' + number : String(number),
      statusText: statusText,
      statusClass: statusClass,
      statusColor: status.color,
      meta: (item.domainName || '知识领域') + ' · ' + (item.fieldLabel || '知识选择题'),
      tapHint: item.answered ? '查看解析' : '点击题目进入答题'
    });
  }
  function buildReviewItems(tab, task, daily) {
    const domainId = state.review.domainId;
    const poolNotes = reviewPoolNotes(domainId);
    const list = [];
    if (tab === 'today') {
      (task.noteIds || []).forEach(function (id) {
        const note = noteById(id);
        if (!note) return;
        if (domainId && note.categoryId !== domainId) return;
        const q = questionForNote(note, null);
        if (!q) return;
        const ans = task.answers ? task.answers[id] : null;
        let item = annotateQuestion(q, false);
        if (ans) {
          item = annotateQuestion(q, true, ans.correct, ans.selectedKey, ans.selectedText, ans.answerKey || q.answerKey, ans.answerText || q.answerText, ans.explanation || q.explanation, 0);
        }
        // 附带错题次数
        const wrongCount = listRecords().filter(function (r) { return r.questionId === q.id && r.correct === false; }).length;
        item.wrongCount = wrongCount;
        list.push(item);
      });
    } else if (tab === 'wrong') {
      latestWrongRecords().forEach(function (rec) {
        const note = noteById(rec.noteId);
        if (!note) return;
        if (domainId && note.categoryId !== domainId) return;
        const q = rec.historyQuestion;
        if (!q) return;
        const item = annotateQuestion(q, true, false, rec.selectedKey, rec.selectedText, rec.answerKey || q.answerKey, rec.answerText || rec.correctText || q.answerText, rec.explanation || q.explanation, rec.wrongCount || 1);
        item.pendingVerification = rec.pendingVerification;
        item.pendingReasons = rec.pendingReasons;
        item.statusCertain = rec.statusCertain;
        list.push(item);
      });
    } else if (tab === 'overdue') {
      const notes = overdueNotes().filter(function (n) { return !domainId || n.categoryId === domainId; })
        .sort(function (a, b) { return String(a.reviewDate || '').localeCompare(String(b.reviewDate || '')); });
      const latest = latestRecordMap();
      notes.forEach(function (note) {
        const q = questionForNote(note, null);
        if (!q) return;
        const rec = latest[q.id];
        list.push(rec ? annotateQuestion(q, true, rec.correct, rec.selectedKey, rec.selectedText, rec.answerKey || q.answerKey, rec.answerText || rec.correctText || q.answerText, rec.explanation || q.explanation, rec.wrongCount || 0) : annotateQuestion(q, false));
      });
    } else if (tab === 'mastered') {
      const notes = masteredNotes().filter(function (n) { return !domainId || n.categoryId === domainId; })
        .sort(function (a, b) { return String(b.lastReviewedAt || b.updatedAt || '').localeCompare(String(a.lastReviewedAt || a.updatedAt || '')); });
      const latest = latestRecordMap();
      notes.forEach(function (note) {
        const q = questionForNote(note, null);
        if (!q) return;
        const rec = latest[q.id];
        list.push(rec ? annotateQuestion(q, true, rec.correct, rec.selectedKey, rec.selectedText, rec.answerKey || q.answerKey, rec.answerText || rec.correctText || q.answerText, rec.explanation || q.explanation, rec.wrongCount || 0) : annotateQuestion(q, false));
      });
    }
    return list.map(function (item, index) { return decorateReviewItem(item, index + 1); });
  }

  function reviewModulesHTML() {
    return '<div class="review-modules" aria-label="复习模块">' +
      '<button class="review-module-btn" data-action="review-tab" data-tab="today">知识复习</button>' +
      '<button class="review-module-btn" data-action="start-daily-quiz">每日选择题</button>' +
      '<button class="review-module-btn" data-action="open-qa-records">豆包主观问答</button>' +
      '<button class="review-module-btn" data-action="review-tab" data-tab="wrong">错题重练</button>' +
      '<button class="review-module-btn" data-action="review-tab" data-tab="practice">随时练</button>' +
      '</div>';
  }

  function doubaoCardHTML() {
    return '<div class="doubao-card card">' +
      '<div class="doubao-card__head"><div><div class="doubao-card__title">豆包主观问答训练</div>' +
      '<div class="doubao-card__desc">复制训练内容后粘贴到豆包 App 开始训练</div></div>' +
      '<div class="doubao-card__badge">手动复制</div></div>' +
      '<div class="doubao-card__actions">' +
      '<button class="primary-btn doubao-card__btn" data-action="copy-doubao-deep">复制深度训练</button>' +
      '</div>' +
      '<div class="doubao-card__hint">复制训练内容 → 打开手机豆包 App → 粘贴发送 → 开始训练</div>' +
      '</div>';
  }

  function renderReviewDoubaoPicker() {
    const notes = allNotes().slice().sort(function (a, b) {
      return new Date(b.updatedAt || 0).getTime() - new Date(a.updatedAt || 0).getTime();
    });
    const listHtml = notes.length ? notes.map(function (note) {
      const domain = getDomain(note.categoryId);
      return '<button class="review-doubao-item" data-action="copy-review-doubao-deep" data-id="' + esc(note.id) + '">' +
        '<span class="review-doubao-item__title">' + esc(note.title || '未命名知识') + '</span>' +
        '<span class="review-doubao-item__meta">' + esc(domain.name || '未分类') + '</span>' +
        '</button>';
    }).join('') : '<div class="review-doubao-empty">知识库中还没有可用于训练的知识。</div>';
    return '<div class="sheet-mask" data-mask="review-doubao"><div class="sheet review-doubao-sheet">' +
      '<div class="sheet-handle"></div>' +
      '<div class="sheet-head"><div><div class="sheet-title">选择知识</div>' +
      '<div class="sheet-subtitle">选择一条知识，复制完整版深度训练内容</div></div>' +
      '<div class="sheet-close" data-action="close-review-doubao-picker">×</div></div>' +
      '<div class="review-doubao-list">' + listHtml + '</div>' +
      '<div class="safe-spacer"></div></div></div>';
  }

  // ---------------- 5C：薄弱知识优先推荐 ----------------
  function getPriorityRecommendations() {
    if (priorityRecommendationsCache) return priorityRecommendationsCache;
    try {
      const result = buildLearningPriorityRecommendations({ asOf: DB.todayKey() });
      if (!result || !Array.isArray(result.candidates) || !result.diagnostics || typeof result.diagnostics !== 'object') {
        priorityRecommendationsCache = { ok: false };
      } else {
        priorityRecommendationsCache = { ok: true, result: result };
      }
    } catch (e) {
      priorityRecommendationsCache = { ok: false };
    }
    return priorityRecommendationsCache;
  }

  function priorityReasonsHTML(candidate) {
    const reasons = candidate && Array.isArray(candidate.reasons)
      ? candidate.reasons.filter(function (reason) { return typeof reason === 'string' && reason.trim(); })
      : [];
    if (!reasons.length) {
      return '<div class="learning-priority-card__fallback">推荐理由暂时不可读取</div>';
    }
    return '<ul class="learning-priority-card__reasons">' + reasons.map(function (reason) {
      return '<li>' + esc(reason) + '</li>';
    }).join('') + '</ul>';
  }

  function priorityCardHTML(candidate) {
    if (!candidate || !candidate.noteId) return '';
    const note = getNote(candidate.noteId);
    if (!note || note.status === 'draft') return '';
    const title = note.title || '未命名知识';
    return '<article class="learning-priority-card" data-learning-priority-card data-note-id="' + esc(note.id) + '">' +
      '<div class="learning-priority-card__title">' + esc(title) + '</div>' +
      priorityReasonsHTML(candidate) +
      '<div class="learning-priority-card__actions">' +
      '<button type="button" class="ghost-btn learning-priority-card__btn" data-action="open-note" data-id="' + esc(note.id) + '">查看知识</button>' +
      '<button type="button" class="primary-btn learning-priority-card__btn" data-action="start-priority-review" data-id="' + esc(note.id) + '">开始复习</button>' +
      '</div></article>';
  }

  function prioritySectionHTML(notice, body) {
    return '<section class="learning-priority card" id="learning-priority-section" aria-label="薄弱知识优先复习">' +
      '<div class="learning-priority__head"><div>' +
      '<div class="learning-priority__title">薄弱知识优先复习</div>' +
      '<div class="learning-priority__sub">结合已有答题证据与复习日期</div>' +
      '</div></div>' +
      (notice || '') +
      (body || '') +
      '</section>';
  }

  function priorityReviewHTML() {
    try {
      const payload = getPriorityRecommendations();
      if (!payload || !payload.ok) {
        return prioritySectionHTML('', '<div class="learning-priority__state is-unavailable" role="status">推荐数据暂时不可用。</div>');
      }
      const result = payload.result;
      const diagnostics = result.diagnostics || {};
      if (diagnostics.notesAvailable === false) {
        return prioritySectionHTML('', '<div class="learning-priority__state is-unavailable" role="status">知识主数据暂时不可用，未生成推荐。</div>');
      }

      let notice = '';
      if (diagnostics.complete !== true) {
        notice = '<div class="learning-priority__notice" role="status">部分答题来源尚未完整读取，推荐结果可能不完整。</div>';
      }
      const candidates = Array.isArray(result.candidates) ? result.candidates : [];
      const top = candidates.slice(0, 3);
      const cards = top.map(priorityCardHTML).filter(Boolean);
      if (cards.length) {
        const allBaseline = candidates.length > 0 && candidates.every(function (candidate) {
          return candidate && candidate.tier === 3;
        });
        const context = allBaseline
          ? '<div class="learning-priority__context" role="status">当前仅有待建立基线的知识。</div>'
          : '';
        return prioritySectionHTML(notice, context + '<div class="learning-priority__cards">' + cards.join('') + '</div>');
      }
      if (top.length) {
        return prioritySectionHTML(notice, '<div class="learning-priority__state is-unavailable" role="status">推荐内容暂时无法读取。</div>');
      }
      if (diagnostics.complete === true) {
        return prioritySectionHTML(notice, '<div class="learning-priority__state" role="status">当前没有需要优先复习的知识。</div>');
      }
      return prioritySectionHTML(notice, '<div class="learning-priority__state" role="status">当前没有可确认的优先推荐。</div>');
    } catch (e) {
      return prioritySectionHTML('', '<div class="learning-priority__state is-unavailable" role="status">推荐暂时无法生成。</div>');
    }
  }

  function todayReviewOverviewHTML(overview, overdueTotal, dailyCount) {
    const limit = Number(dailyCount) || DEFAULT_DAILY_COUNT;
    const header = '<div class="quiz-hero__top"><div>' +
      '<div class="quiz-hero__title">今日复习总览</div></div>' +
      '<div class="quiz-hero__setting" data-action="open-settings">题量上限 ' + esc(limit) + '</div></div>';
    if (!overview || !overview.ok) {
      return '<div class="quiz-hero" id="today-review-overview" data-today-overview-status="unavailable">' +
        header +
        '<div class="today-overview__unavailable" role="status">今日任务数据暂不可用</div>' +
        '</div>';
    }
    const statusText = overview.status === 'empty'
      ? '今日暂无复习安排'
      : (overview.status === 'completed' ? '今日任务已完成' : '今日任务进行中');
    return '<div class="quiz-hero" id="today-review-overview" data-today-overview-status="' + esc(overview.status) + '">' +
      header +
      '<div class="today-overview__summary">' +
        '<div class="today-overview__summary-text">已完成 <strong>' + overview.completed + '</strong> / 今日待复习 <strong>' + overview.total + '</strong></div>' +
        '<div class="today-overview__percent">' + overview.percent + '%</div>' +
      '</div>' +
      '<div class="quiz-progress" role="progressbar" aria-label="今日任务完成进度" aria-valuemin="0" aria-valuemax="100" aria-valuenow="' + overview.percent + '">' +
        '<div class="quiz-progress__bar" style="width:' + overview.percent + '%;"></div>' +
      '</div>' +
      '<div class="quiz-stats today-overview__stats">' +
        '<div class="quiz-stat"><div class="quiz-stat__value">' + overview.total + '</div><div class="quiz-stat__label">今日待复习</div></div>' +
        '<div class="quiz-stat"><div class="quiz-stat__value">' + overview.completed + '</div><div class="quiz-stat__label">已完成</div></div>' +
        '<div class="quiz-stat"><div class="quiz-stat__value">' + overview.remaining + '</div><div class="quiz-stat__label">剩余</div></div>' +
        '<div class="quiz-stat"><div class="quiz-stat__value">' + (Number(overdueTotal) || 0) + '</div><div class="quiz-stat__label">另计逾期</div></div>' +
      '</div>' +
      '<div class="quiz-hero__foot"><span class="today-overview__status">' + statusText + '</span></div>' +
      '</div>';
  }

  function renderReview() {
    const task = ensureDailyTask();
    const daily = dailyView(task);
    const dailyQuizRecord = ensureDailyQuiz();
    const dailyCount = Number(getSettings().dailyCount) || DEFAULT_DAILY_COUNT;
    const overview = TodayReviewOverview.build(task, { today: todayKey() });
    const poolAll = reviewPracticePool(state.review.domainId);
    const wrongView = buildWrongBookView();
    const wrongCount = wrongView.counts.unresolved;
    const overdueAll = overdueNotes();
    const overdueCount = overdueAll.filter(function (n) { return !state.review.domainId || n.categoryId === state.review.domainId; }).length;
    const overdueTotal = overdueAll.length;
    const masteredCount = masteredNotes().filter(function (n) { return !state.review.domainId || n.categoryId === state.review.domainId; }).length;
    const pendingRelationCount = pendingRelationRows().length;
    const tab = state.review.tab;
    const counts = { practice: poolAll.length, today: daily.total, wrong: wrongCount, overdue: overdueCount, mastered: masteredCount };
    const tabs = [
      { value: 'practice', label: '随时练' },
      { value: 'today', label: '今日待复习' },
      { value: 'wrong', label: '错题本' },
      { value: 'overdue', label: '逾期' },
      { value: 'mastered', label: '已掌握' }
    ];
    const items = (tab !== 'practice' && tab !== 'wrong') ? buildReviewItems(tab, task, daily) : [];

    const domainChips = [{ id: '', name: '全部' }].concat(DOMAINS).map(function (d) {
      const active = state.review.domainId === d.id;
      return '<div class="domain-chip' + (active ? ' is-active' : '') + '" data-action="review-domain" data-id="' + d.id + '">' + esc(d.name) + '</div>';
    }).join('');
    const tabHtml = tabs.map(function (t) {
      const c = counts[t.value] || 0;
      const ariaLabel = t.value === 'wrong' ? ' aria-label="错题本 ' + c + ' 题"' : '';
      return '<div class="tab-item' + (t.value === tab ? ' is-active' : '') + '" data-action="review-tab" data-tab="' + t.value + '"' + ariaLabel + '>' +
        '<span>' + esc(t.label) + '</span>' + (c ? '<span class="tab-count">' + c + '</span>' : '') + '</div>';
    }).join('');

    let content = '';
    if (tab === 'practice') {
      if (poolAll.length) {
        content = '<div class="practice-entry card"><div class="practice-entry__icon">🎲</div>' +
          '<div class="practice-entry__title">随机练习</div>' +
          '<div class="practice-entry__desc">从 ' + poolAll.length + ' 道题中随机抽取，每次只显示一题，答完才显示答案与解析。</div>' +
          '<button class="primary-btn practice-entry__btn" data-action="start-practice">开始练习</button></div>';
      } else {
        content = emptyStateHTML({ title: '知识库还没有可练习的知识', desc: '先去知识库记录或导入更多知识，随时练会随机抽取选择题。', actionText: '去知识库', action: 'go-library-tab', icon: 'review' });
      }
    } else if (tab === 'wrong') {
      content = renderWrongBookSection(wrongView);
    } else if (items.length) {
      content = items.map(function (item, index) {
        const optionsHtml = (item.options || []).map(function (option) {
          let cls = 'quiz-option-preview';
          if (item.answered && item.answerText && option.text === item.answerText) cls += ' is-correct';
          if (item.answered && item.correct === false && item.selectedText && option.text === item.selectedText) cls += ' is-wrong';
          return '<div class="' + cls + '"><span class="quiz-option-preview__key">' + esc(option.key) + '</span>' +
            '<span class="quiz-option-preview__text">' + esc(option.text) + '</span></div>';
        }).join('');
        return '<div class="quiz-card' + (item.answered ? ' is-answered' : '') + '" data-action="open-quiz" data-index="' + index + '">' +
          '<div class="quiz-card__top"><span class="quiz-card__no">' + esc(item.indexLabel) + '.</span>' +
          '<span class="quiz-card__status ' + item.statusClass + '">' + esc(item.statusText) + '</span></div>' +
          '<div class="quiz-card__stem">' + esc(item.stem) + '</div>' +
          '<div class="quiz-card__meta">' + esc(item.meta) + '</div>' +
          '<div class="quiz-card__options">' + optionsHtml + '</div>' +
          (item.answered && item.answerText ? '<div class="quiz-card__answer"><span class="quiz-card__answer-label">正确答案</span><span class="quiz-card__answer-text">' + esc(item.answerText) + '</span></div>' : '') +
          (item.answered && item.explanation ? '<div class="quiz-card__explain">' + esc(item.explanation) + '</div>' : '') +
          (item.wrongCount ? '<div class="quiz-card__wrong">累计答错 ' + item.wrongCount + ' 次</div>' : '') +
          '<div class="quiz-card__foot"><span class="quiz-card__hint">' + esc(item.tapHint) + '</span><span class="quiz-card__arrow">›</span></div>' +
          '</div>';
      }).join('');
    } else {
      let copy;
      if (tab === 'today') {
        copy = daily.total === 0
          ? { title: '今天暂无待复习题目', desc: '去知识库记录更多知识，或到「随时练」自由练习。' }
          : { title: '这个筛选下没有题目', desc: '切换知识领域筛选，或查看其它分组。' };
      } else if (tab === 'wrong') {
        copy = { title: '错题本还是空的', desc: '答错的题会自动进入错题本，方便集中复习。' };
      } else {
        copy = { title: '这个分组还没有知识', desc: '复习状态变化后，知识会自动进入对应分组。' };
      }
      content = emptyStateHTML({ title: copy.title, desc: copy.desc, actionText: '去知识库', action: 'go-library-tab', icon: 'review' });
    }
    if (tab === 'wrong') content = wrongRetryPanelHTML() + content;

    const settingsSheet = state.review.settingsOpen ? (
      '<div class="sheet-mask" data-mask="settings">' +
      '<div class="sheet"><div class="sheet-handle"></div>' +
      '<div class="sheet-head"><div><div class="sheet-title">每日复习题量</div><div class="sheet-subtitle">系统按复习优先级生成选择题，题量不足时按实际数量展示</div></div>' +
      '<div class="sheet-close" data-action="close-settings">×</div></div>' +
      '<div class="quiz-count-options">' + DAILY_COUNT_OPTIONS.map(function (c) {
        return '<div class="quiz-count-chip' + (dailyCount === c ? ' is-active' : '') + '" data-action="set-daily-count" data-count="' + c + '">' + c + ' 题</div>';
      }).join('') + '</div>' +
      '<div class="sheet-date-hint">修改后次日生效，今天的任务保持不变。</div>' +
      '<div class="sheet-actions"><button class="primary-btn" data-action="close-settings">完成</button></div>' +
      '<div class="safe-spacer"></div></div></div>'
    ) : '';
    const doubaoPickerSheet = state.review.doubaoPickerOpen ? renderReviewDoubaoPicker() : '';

    return '<div class="pkm-page" id="view-review">' +
      pageHeader('复习中心') +
      '<div class="page-content page-with-tabbar review-page">' +
      reviewModulesHTML() +
      todayReviewOverviewHTML(overview, overdueTotal, dailyCount) +
      priorityReviewHTML() +
      dailyQuizCardHTML(dailyQuizRecord) +
      doubaoCardHTML() +
      '<div class="brief-entry card" data-action="open-pending-relations">' +
      '<div class="brief-entry__icon">🔗</div>' +
      '<div class="brief-entry__body"><div class="brief-entry__title">待确认知识关联</div>' +
      '<div class="brief-entry__desc">AI 建议需确认后才进入正式关联' + (pendingRelationCount ? '（' + pendingRelationCount + ' 条）' : '') + '</div></div>' +
      '<div class="chevron-right"></div></div>' +
      '<div class="domain-scroll"><div class="domain-list">' + domainChips + '</div></div>' +
      '<div class="tab-scroll"><div class="tab-list">' + tabHtml + '</div></div>' +
      content +
      '</div>' +
      settingsSheet + doubaoPickerSheet +
      '</div>';
  }

  // ---------------- 今日选择题练习 ----------------
  function dailyQuizSummaryHTML(view) {
    return '<div class="pkm-page daily-quiz-page" id="view-answer">' +
      pageHeader('今日选择题练习', { back: true }) +
      '<div class="page-content answer-page">' +
      '<div class="answer-complete card"><div class="answer-complete__badge">✓</div>' +
      '<div class="answer-complete__title">今日选择题练习已完成</div>' +
      '<div class="answer-complete__desc">' + (view.total >= DAILY_QUIZ_LIMIT ? '今天完成了 ' + view.total + ' 道选择题' : '题库不足 ' + DAILY_QUIZ_LIMIT + ' 道，今天完成了全部 ' + view.total + ' 道') + '</div>' +
      '<div class="answer-complete__stats daily-quiz-summary-stats">' +
      '<div><div class="answer-complete__num">' + view.total + '</div><div class="answer-complete__label">总题数</div></div>' +
      '<div><div class="answer-complete__num">' + view.correct + '</div><div class="answer-complete__label">正确题数</div></div>' +
      '<div><div class="answer-complete__num">' + view.wrong + '</div><div class="answer-complete__label">错误题数</div></div>' +
      '<div><div class="answer-complete__num">' + view.accuracy + '%</div><div class="answer-complete__label">正确率</div></div>' +
      '</div>' +
      '<button class="primary-btn answer-complete__back" data-action="back">返回复习中心</button></div>' +
      '</div></div>';
  }

  function renderDailyQuiz() {
    const record = ensureDailyQuiz();
    const synced = syncDailyQuizState(record);
    const questions = Array.isArray(record.questions) ? record.questions : [];
    const view = dailyQuizView(record);
    if (!questions.length) {
      return '<div class="pkm-page daily-quiz-page" id="view-answer">' +
        pageHeader('今日选择题练习', { back: true }) +
        '<div class="page-content answer-page">' +
        emptyStateHTML({ title: '题库不足，暂无可练习题目', desc: '先记录知识，系统会从随时练题库中抽取选择题。', actionText: '返回复习中心', action: 'back', icon: 'review' }) +
        '</div></div>';
    }
    const a = synced.state;
    if (!a) {
      return '<div class="pkm-page daily-quiz-page" id="view-answer">' +
        pageHeader('今日选择题练习', { back: true }) +
        '<div class="page-content answer-page">' +
        emptyStateHTML({ title: '还没有开始今日练习', desc: '请返回复习中心，点击开始今日练习。', actionText: '返回复习中心', action: 'back', icon: 'review' }) +
        '</div></div>';
    }
    if (a.phase === 'completed' || (!a.result && view.status === 'completed')) {
      return dailyQuizSummaryHTML(view);
    }
    const q = questions[a.index];
    if (!q) return dailyQuizSummaryHTML(view);
    const result = a.phase === 'result' ? a.result : null;
    const selectedKey = a.selectedKey || '';
    const selectedText = a.selectedText || '';
    const optionsHtml = (q.options || []).map(function (option) {
      let cls = 'answer-option';
      if (a.phase === 'answering' && selectedKey === option.key) cls += ' is-selected';
      if (result && option.text === result.answerText) cls += ' is-correct';
      if (result && result.correct === false && option.text === result.selectedText) cls += ' is-wrong';
      if (a.phase !== 'answering') cls += ' is-locked';
      return '<button class="' + cls + '" data-action="daily-quiz-option" data-key="' + esc(option.key) + '" data-text="' + esc(option.text) + '">' +
        '<span class="answer-option__key">' + esc(option.key) + '</span>' +
        '<span class="answer-option__text">' + esc(option.text) + '</span></button>';
    }).join('');
    let resultHtml = '';
    if (result) {
      resultHtml = '<div class="answer-result ' + (result.correct ? 'is-correct' : 'is-wrong') + '">' +
        '<div class="answer-result__top"><div class="answer-result__icon">' + (result.correct ? '✓' : '×') + '</div>' +
        '<div><div class="answer-result__title">' + (result.correct ? '回答正确' : '回答错误') + '</div>' +
        '<div class="answer-result__sub">' + (result.correct ? '已记录到今日练习' : '已加入错题本') + '</div></div></div>' +
        '<div class="answer-result__row"><span class="answer-result__label">正确答案</span><span class="answer-result__value">' + esc(result.answerText) + '</span></div>' +
        (result.correct === false ? '<div class="answer-result__row"><span class="answer-result__label">你的答案</span><span class="answer-result__value answer-result__value--wrong">' + esc(result.selectedText) + '</span></div>' : '') +
        (result.explanation ? '<div class="answer-result__explain">' + esc(result.explanation) + '</div>' : '') +
        '<div class="answer-result__meta"><span>今日已完成 ' + view.completed + ' / ' + view.total + '</span><span>正确率 ' + view.accuracy + '%</span></div>' +
        '<button class="primary-btn answer-next-btn" data-action="daily-quiz-next">' + (a.index + 1 < view.total ? '下一题' : '查看成绩') + '</button></div>';
    }
    return '<div class="pkm-page daily-quiz-page" id="view-answer">' +
      pageHeader('今日选择题练习', { back: true }) +
      '<div class="page-content answer-page">' +
      '<div class="answer-head"><div class="answer-head__domain"><div class="answer-head__dot" style="background:' + esc(q.domainColor || getDomain(q.domainId).color) + ';"></div>' +
      '<span>' + esc(q.domainName || '') + '</span></div>' +
      '<div class="answer-head__progress">第 ' + (a.index + 1) + ' 题 / ' + view.total + ' 题</div></div>' +
      '<div class="answer-card"><div class="answer-card__tag">' + esc(q.fieldLabel || '') + '</div>' +
      '<div class="answer-card__stem">' + esc(q.stem || '') + '</div>' +
      '<div class="answer-options">' + optionsHtml + '</div>' +
      (a.phase === 'answering' ? '<div class="answer-hint">选择答案后点击提交</div>' : '') +
      '</div>' +
      resultHtml +
      (a.phase === 'answering'
        ? '<div class="daily-quiz-submit-wrap"><button class="primary-btn daily-quiz-submit" data-action="daily-quiz-submit"' + (selectedKey ? '' : ' disabled') + '>提交答案</button></div>'
        : '') +
      '<button class="ghost-btn answer-back" data-action="back">暂时退出，稍后继续</button>' +
      '</div></div>';
  }

  // ---------------- 待确认知识关联 ----------------
  function renderPendingRelations() {
    const rows = pendingRelationRows();
    const content = rows.length
      ? rows.map(function (row) {
        const rel = row.rel;
        const desc = String(rel.description || '').trim();
        return '<div class="card relation-pending-card">' +
          '<div class="relation-pending-card__head"><span class="relation-pending-card__badge">AI 建议</span>' +
          '<span class="relation-pending-card__status">待确认</span></div>' +
          '<div class="relation-pending-card__title">' +
          '<span data-action="open-note" data-id="' + esc(row.from.id) + '">' + esc(row.from.title || '未命名知识') + '</span>' +
          '<span class="relation-pending-card__arrow">↔</span>' +
          '<span data-action="open-note" data-id="' + esc(row.to.id) + '">' + esc(row.to.title || '未命名知识') + '</span>' +
          '</div>' +
          '<div class="relation-pending-card__meta">' + esc(relationTypeText(rel)) + ' · ' + esc(relationSourceText(rel)) + '</div>' +
          (desc ? '<div class="relation-pending-card__desc">' + esc(desc) + '</div>' : '') +
          '<div class="relation-pending-card__actions">' +
          '<button class="primary-btn relation-pending-btn" data-action="relation-confirm" data-from-id="' + esc(row.from.id) + '" data-to-id="' + esc(row.to.id) + '">确认关联</button>' +
          '<button class="ghost-btn relation-pending-btn" data-action="relation-reject" data-from-id="' + esc(row.from.id) + '" data-to-id="' + esc(row.to.id) + '">拒绝</button>' +
          '</div></div>';
      }).join('')
      : emptyStateHTML({ title: '没有待确认的关联建议', desc: 'AI 提出的关联会先停在这里，只有你确认后才会进入正式关联。', actionText: '返回', action: 'back', icon: 'search' });
    return '<div class="pkm-page" id="view-pending-relations">' +
      pageHeader('待确认知识关联', { back: true }) +
      '<div class="page-content relation-pending-page">' +
      '<div class="relation-pending-intro">这里只显示尚未确认的 AI 建议。确认后才会写入正式关联和 relatedIds；拒绝会保留历史状态记录。</div>' +
      content + '</div></div>';
  }

  // ---------------- 精简知识复习 ----------------
  function briefGroupsHTML(brief) {
    return DIMENSION_GROUPS.map(function (g) {
      const dims = DIMENSIONS.filter(function (d) { return d.group === g.key; }).map(function (d) {
        const val = String((brief && brief[d.key]) || '');
        return '<div class="detail-section card' + (val.trim() ? '' : ' is-empty') + '" style="border-left-color:' + (val.trim() ? d.color : '#E5EAF2') + ';">' +
          '<div class="detail-section__head"><div class="detail-section__badge" style="background:' + d.softColor + ';color:' + d.color + ';">' + esc(d.label) + '</div>' +
          '<div class="detail-section__name">' + esc(d.name) + '</div>' +
          (val.trim() ? '' : '<div class="detail-section__empty">待补充</div>') + '</div>' +
          (val.trim() ? '<div class="detail-section__content">' + esc(val) + '</div>' : '<div class="detail-section__placeholder">精简内容待补充</div>') + '</div>';
      }).join('');
      return '<div class="detail-group"><div class="detail-group__head"><div class="detail-group__title">' + esc(g.label) + '</div><div class="detail-group__line"></div></div>' + dims + '</div>';
    }).join('');
  }

  function renderBriefReview() {
    const tab = state.briefReview.tab === 'history' ? 'history' : 'review';
    const notes = briefReviewNotes();
    const rawIndex = Number(state.briefReview.index) || 0;
    const index = Math.max(0, Math.min(rawIndex, notes.length));
    const finished = notes.length > 0 && index >= notes.length;
    const current = !finished && notes[index] ? notes[index] : null;
    const tabsHtml = '<div class="brief-review-tabs">' +
      '<div class="brief-review-tab' + (tab === 'review' ? ' is-active' : '') + '" data-action="brief-review-tab" data-tab="review">精简复习</div>' +
      '<div class="brief-review-tab' + (tab === 'history' ? ' is-active' : '') + '" data-action="brief-review-tab" data-tab="history">复习历史</div>' +
      '</div>';

    let body = '';
    if (tab === 'review') {
      if (current) {
        const domain = getDomain(current.categoryId);
        const brief = current.brief || {};
        const summary = String(brief.summary || '');
        body = '<div class="brief-review-progress"><span>第 ' + (index + 1) + ' / ' + notes.length + ' 条</span><span>只看已填写精简知识的知识</span></div>' +
          '<div class="brief-review-hero card">' +
          '<div class="brief-review-hero__domain" style="background:' + domain.color + ';">' + esc(domain.name) + '</div>' +
          '<div class="brief-review-hero__title">' + esc(current.title || '未命名知识') + '</div>' +
          '<div class="brief-review-hero__label">精简知识</div></div>' +
          '<div class="brief-review-content">' + briefGroupsHTML(brief) +
          (summary.trim() ? '<div class="brief-summary"><div class="brief-summary__label">一句话总结</div><div class="brief-summary__text">' + esc(summary) + '</div></div>' : '') +
          '</div>' +
          '<div class="brief-review-viewfull"><button class="ghost-btn" data-action="open-note" data-id="' + esc(current.id) + '">查看完整知识</button></div>' +
          '<div class="brief-review-mark"><div class="brief-review-mark__title">这次精简复习感觉如何？</div>' +
          '<div class="brief-review-mark__desc">只记录精简复习，不影响正式复习计划</div>' +
          '<div class="brief-review-mark__actions">' + BRIEF_RATINGS.map(function (item) {
            return '<div class="brief-review-rating" style="border-color:' + item.color + ';" data-action="brief-review-mark" data-rating="' + item.value + '">' +
              '<div class="brief-review-rating__dot" style="background:' + item.color + ';"></div>' +
              '<div class="brief-review-rating__label" style="color:' + item.color + ';">' + esc(item.label) + '</div></div>';
          }).join('') + '</div></div>';
      } else if (finished) {
        body = '<div class="brief-review-done card"><div class="brief-review-done__icon">✓</div>' +
          '<div class="brief-review-done__title">本轮精简复习完成</div>' +
          '<div class="brief-review-done__desc">已经复习完 ' + notes.length + ' 条精简知识</div>' +
          '<div class="brief-review-done__actions">' +
          '<button class="ghost-btn" data-action="brief-review-restart">再复习一轮</button>' +
          '<button class="primary-btn" data-action="brief-review-tab" data-tab="history">查看复习历史</button>' +
          '</div></div>';
      } else {
        body = emptyStateHTML({
          title: '还没有精简知识',
          desc: '先在知识详情里创建精简知识，再回来做精简复习。',
          actionText: '去知识库', action: 'go-library-tab', icon: 'review'
        });
      }
    } else {
      const history = listBriefRecords().slice().sort(function (a, b) {
        return new Date(b.createdAt || 0).getTime() - new Date(a.createdAt || 0).getTime();
      });
      if (history.length) {
        body = history.map(function (record) {
          const note = record.noteId ? getNote(record.noteId) : null;
          const title = record.title || (note && note.title) || '未命名知识';
          const domainName = record.domainName || (note ? getDomain(note.categoryId).name : '');
          return '<div class="brief-history-card card" data-action="open-note" data-id="' + esc(record.noteId || '') + '">' +
            '<div class="brief-history-card__head"><span class="brief-history-card__title">' + esc(title) + '</span>' +
            '<span class="brief-history-card__rating">' + esc(briefRatingLabel(record.rating)) + '</span></div>' +
            '<div class="brief-history-card__meta">' + esc(domainName) + ' · ' + esc(formatDateTime(record.createdAt)) + '</div></div>';
        }).join('');
      } else {
        body = emptyStateHTML({
          title: '还没有精简复习记录',
          desc: '在「精简复习」里完成一次标记后，就会记录在这里。',
          icon: 'review'
        });
      }
    }

    return '<div class="pkm-page" id="view-brief-review">' +
      pageHeader('精简知识复习', { back: true }) +
      '<div class="page-content brief-review-page">' + tabsHtml + body + '</div></div>';
  }

  // ---------------- 主观问答训练记录 ----------------
  function qaRecordFieldHTML(label, value) {
    if (!String(value || '').trim()) return '';
    return '<div class="qa-record__section"><div class="qa-record__label">' + esc(label) + '</div>' +
      '<div class="qa-record__text">' + esc(value) + '</div></div>';
  }

  function renderQaFormSheet() {
    const editing = state.qa.editingId ? getQaRecord(state.qa.editingId) : null;
    const notes = allNotes().slice().sort(function (a, b) {
      return new Date(b.updatedAt || 0).getTime() - new Date(a.updatedAt || 0).getTime();
    });
    let selectedNoteId = editing ? editing.noteId : (state.qa.formNoteId || state.qa.filterNoteId || (notes[0] && notes[0].id) || '');
    const noteExists = notes.some(function (n) { return n.id === selectedNoteId; });
    let noteOptions = '';
    if (selectedNoteId && !noteExists) {
      noteOptions += '<option value="' + esc(selectedNoteId) + '" selected>' +
        esc((editing && editing.title) || '已删除的知识') + '（已删除）</option>';
    }
    noteOptions += notes.map(function (n) {
      return '<option value="' + esc(n.id) + '"' + (n.id === selectedNoteId ? ' selected' : '') + '>' + esc(n.title || '未命名知识') + '</option>';
    }).join('');
    const mode = editing && editing.mode === 'quick' ? 'quick' : 'deep';
    const trainedAt = qaInputDateTime(editing ? editing.trainedAt : new Date());
    const dims = editing ? (editing.dimensions || []) : QA_DIMENSION_KEYS;
    const value = function (key) {
      return editing ? String(editing[key] || '') : '';
    };
    return '<div class="sheet-mask" data-mask="qa"><div class="sheet qa-sheet"><div class="sheet-handle"></div>' +
      '<div class="sheet-head"><div><div class="sheet-title">' + (editing ? '编辑训练记录' : '新增训练记录') + '</div>' +
      '<div class="sheet-subtitle">只记录个人训练结果，不影响正式复习</div></div>' +
      '<div class="sheet-close" data-action="qa-close">×</div></div>' +
      '<div class="qa-sheet-body">' +
      '<div class="qa-field"><div class="qa-field__label">关联知识</div>' +
      '<select id="qa-note-select" class="qa-input">' + noteOptions + '</select></div>' +
      '<div class="qa-field"><div class="qa-field__label">训练方式</div>' +
      '<select id="qa-mode-select" class="qa-input">' +
      '<option value="deep"' + (mode === 'deep' ? ' selected' : '') + '>完整版深度训练</option>' +
      '<option value="quick"' + (mode === 'quick' ? ' selected' : '') + '>精简版快速训练（需已有精简知识）</option>' +
      '</select></div>' +
      '<div class="qa-field"><div class="qa-field__label">训练时间</div>' +
      '<input id="qa-trained-at" class="qa-input" type="datetime-local" value="' + esc(trainedAt) + '"></div>' +
      '<div class="qa-field"><div class="qa-field__label">本次训练涉及的维度</div><div class="qa-checks">' +
      DIMENSIONS.map(function (d) {
        return '<label class="qa-check"><input type="checkbox" data-qa-dim="' + d.key + '"' +
          (dims.indexOf(d.key) > -1 ? ' checked' : '') + '><span>' + esc(d.full) + '</span></label>';
      }).join('') + '</div></div>' +
      '<div class="qa-field"><div class="qa-field__label">已经理解和掌握的内容</div>' +
      '<textarea id="qa-mastered" class="qa-textarea" rows="3">' + esc(value('mastered')) + '</textarea></div>' +
      '<div class="qa-field"><div class="qa-field__label">理解不足或容易遗忘的内容</div>' +
      '<textarea id="qa-weak" class="qa-textarea" rows="3">' + esc(value('weak')) + '</textarea></div>' +
      '<div class="qa-field"><div class="qa-field__label">本次训练总结</div>' +
      '<textarea id="qa-summary" class="qa-textarea" rows="3">' + esc(value('summary')) + '</textarea></div>' +
      '<div class="qa-field"><div class="qa-field__label">下一步学习建议</div>' +
      '<textarea id="qa-next" class="qa-textarea" rows="3">' + esc(value('nextSteps')) + '</textarea></div>' +
      '<div class="qa-field"><div class="qa-field__label">用户补充反思</div>' +
      '<textarea id="qa-reflection" class="qa-textarea" rows="3">' + esc(value('reflection')) + '</textarea></div>' +
      '</div>' +
      '<div class="sheet-actions"><button class="ghost-btn" data-action="qa-close">取消</button>' +
      '<button class="primary-btn" data-action="qa-save">保存训练记录</button></div>' +
      '<div class="safe-spacer"></div></div></div>';
  }

  function renderQaRecords() {
    const filterNoteId = state.qa.filterNoteId || '';
    const allRecords = qaRecordsSorted();
    const records = filterNoteId ? allRecords.filter(function (r) { return r.noteId === filterNoteId; }) : allRecords;
    const notes = allNotes().slice().sort(function (a, b) {
      return new Date(b.updatedAt || 0).getTime() - new Date(a.updatedAt || 0).getTime();
    });
    const filterOptions = '<option value="">全部知识</option>' + notes.map(function (n) {
      return '<option value="' + esc(n.id) + '"' + (n.id === filterNoteId ? ' selected' : '') + '>' + esc(n.title || '未命名知识') + '</option>';
    }).join('');

    let listHtml = '';
    if (records.length) {
      listHtml = records.map(function (record) {
        const note = record.noteId ? getNote(record.noteId) : null;
        const title = record.title || (note && note.title) || '未命名知识';
        const dims = (record.dimensions || []).map(function (key) {
          const dim = DIMENSIONS.filter(function (d) { return d.key === key; })[0];
          return dim ? '<span class="qa-dim-chip">' + esc(dim.full) + '</span>' : '';
        }).join('');
        return '<div class="qa-record card">' +
          '<div class="qa-record__head"><div class="qa-record__title">' + esc(title) + '</div>' +
          '<button class="qa-record__edit" data-action="qa-edit" data-id="' + esc(record.id) + '">编辑</button></div>' +
          '<div class="qa-record__meta"><span class="qa-mode">' + esc(qaModeLabel(record.mode)) + '</span>' +
          '<span>' + esc(formatDateTime(record.trainedAt)) + '</span></div>' +
          (dims ? '<div class="qa-record__dims">' + dims + '</div>' : '') +
          qaRecordFieldHTML('已经理解和掌握的内容', record.mastered) +
          qaRecordFieldHTML('理解不足或容易遗忘的内容', record.weak) +
          qaRecordFieldHTML('本次训练总结', record.summary) +
          qaRecordFieldHTML('下一步学习建议', record.nextSteps) +
          qaRecordFieldHTML('用户补充反思', record.reflection) +
          '<div class="qa-record__actions"><button class="ghost-btn qa-record__delete" data-action="qa-delete" data-id="' + esc(record.id) + '">删除记录</button></div>' +
          '</div>';
      }).join('');
    } else {
      listHtml = emptyStateHTML({
        title: filterNoteId ? '这条知识还没有训练记录' : '还没有训练记录',
        desc: '完成一轮豆包主观问答训练后，把结果记录在这里。',
        actionText: '新增训练记录', action: 'qa-new', icon: 'review'
      });
    }

    return '<div class="pkm-page" id="view-qa-records">' +
      pageHeader('主观问答训练记录', { back: true }) +
      '<div class="page-content qa-page">' +
      '<div class="qa-top card"><div class="qa-top__title">独立训练记录</div>' +
      '<div class="qa-top__desc">完整版和精简版训练都可以记录；训练记录不改变正式复习计划。</div></div>' +
      '<div class="qa-toolbar"><select id="qa-filter-note" class="qa-input qa-filter">' + filterOptions + '</select>' +
      '<button class="primary-btn qa-add-btn" data-action="qa-new">新增训练记录</button></div>' +
      listHtml +
      '</div>' +
      (state.qa.formOpen ? renderQaFormSheet() : '') +
      '</div>';
  }

  // ---------------- 答题 ----------------
  function shuffle(list) {
    const arr = list.slice();
    for (let i = arr.length - 1; i > 0; i--) {
      const j = Math.floor(Math.random() * (i + 1));
      const t = arr[i]; arr[i] = arr[j]; arr[j] = t;
    }
    return arr;
  }
  function startPractice() {
    const pool = reviewPracticePool(state.review.domainId);
    if (!pool.length) return;
    const shuffled = shuffle(pool);
    state.answer = {
      mode: 'practice',
      list: shuffled,
      index: 0,
      phase: 'answering',
      result: null,
      selectedKey: '',
      selectedText: '',
      session: { answered: 0, correct: 0, wrong: 0 },
      reviewList: [],
      reviewOpen: true
    };
    goSub('answer', {});
  }
  function startPriorityReview(noteId) {
    if (!noteId) return;
    const note = getNote(noteId);
    if (!note) {
      toast('知识不存在');
      return;
    }
    // 复用现有正式练习题库与答题会话结构，只把题目范围限定到该知识。
    const pool = reviewPracticePool('').filter(function (q) { return q.noteId === note.id; });
    if (!pool.length) {
      toast('该知识暂无可复习题目');
      return;
    }
    state.answer = {
      mode: 'practice',
      list: shuffle(pool),
      index: 0,
      phase: 'answering',
      result: null,
      selectedKey: '',
      selectedText: '',
      session: { answered: 0, correct: 0, wrong: 0 },
      reviewList: [],
      reviewOpen: true
    };
    goSub('answer', {});
  }
  function openQuiz() {
    if (!state.answer) return;
    goSub('answer', {});
  }
  function openReviewItem(tab, index) {
    if (tab === 'wrong') {
      startOrResumeWrongRetry(index);
      return;
    }
    const task = ensureDailyTask();
    const daily = dailyView(task);
    const items = buildReviewItems(tab, task, daily);
    const item = items[index];
    if (!item) return;
    state.answer = {
      mode: tab,
      list: items,
      index: index,
      phase: 'answering',
      result: null,
      selectedKey: '',
      selectedText: '',
      session: { answered: 0, correct: 0, wrong: 0 },
      reviewList: [],
      reviewOpen: true
    };
    if (tab === 'today') {
      const ans = task.answers && task.answers[item.noteId];
      if (ans) {
        state.answer.phase = 'result';
        state.answer.result = {
          correct: ans.correct === true,
          selectedKey: ans.selectedKey || '',
          selectedText: ans.selectedText || '',
          answerKey: ans.answerKey || item.answerKey || '',
          answerText: ans.answerText || item.answerText || '',
          explanation: ans.explanation || item.explanation || '',
          rating: ans.rating || '',
          nextReviewDate: ans.nextReviewDate || '',
          wrongCount: 0
        };
        state.answer.selectedKey = ans.selectedKey || '';
        state.answer.selectedText = ans.selectedText || '';
      }
    }
    goSub('answer', {});
  }
  function currentQuestion() {
    const a = state.answer;
    if (!a || !a.list) return null;
    return a.list[a.index] || null;
  }
  function renderAnswer() {
    const a = state.answer;
    if (!a) {
      return '<div class="pkm-page" id="view-answer">' + pageHeader('复习答题', { back: true }) +
        '<div class="page-content answer-page">' + emptyStateHTML({ title: '没有正在进行的练习', desc: '请返回复习中心重新选择。', actionText: '返回', action: 'back', icon: 'review' }) + '</div></div>';
    }
    const header = pageHeader('复习答题', { back: true });
    let body = '';
    if (a.phase === 'completed') {
      const answered = a.session.answered;
      const correct = a.session.correct;
      const wrong = a.session.wrong;
      const accuracy = answered ? Math.round(correct * 100 / answered) : 0;
      const task = ensureDailyTask();
      const daily = dailyView(task);
      const reviewOpen = a.reviewOpen !== false;
      body = '<div class="answer-complete card"><div class="answer-complete__badge">✓</div>' +
        '<div class="answer-complete__title">本组练习完成</div>' +
        '<div class="answer-complete__desc">已完成 ' + answered + ' 题</div>' +
        '<div class="answer-complete__stats"><div><div class="answer-complete__num">' + answered + '</div><div class="answer-complete__label">完成</div></div>' +
        '<div><div class="answer-complete__num">' + accuracy + '%</div><div class="answer-complete__label">正确率</div></div>' +
        '<div><div class="answer-complete__num">' + wrong + '</div><div class="answer-complete__label">错题</div></div></div>' +
        '<div class="answer-complete__daily">今日任务 ' + daily.completedCount + ' / ' + daily.total + ' · 正确率 ' + daily.accuracy + '%</div>' +
        (a.reviewList && a.reviewList.length ?
          '<div class="answer-review"><div class="answer-review__toggle" data-action="toggle-review-list"><span>查看本轮解析</span><span class="answer-review__arrow">' + (reviewOpen ? '收起' : '展开') + '</span></div>' +
          (reviewOpen ? '<div class="answer-review__list">' + a.reviewList.map(function (item) {
            return '<div class="answer-review__item ' + (item.correct ? 'is-correct' : 'is-wrong') + '">' +
              '<div class="answer-review__stem">' + esc(item.stem) + '</div>' +
              '<div class="answer-review__row">你的答案：' + esc(item.selectedText) + '</div>' +
              '<div class="answer-review__row">正确答案：' + esc(item.answerText) + '</div>' +
              (item.explanation ? '<div class="answer-review__explain">' + esc(item.explanation) + '</div>' : '') +
              '</div>';
          }).join('') + '</div>' : '') + '</div>' : '') +
        '<button class="primary-btn answer-complete__back" data-action="back">返回题目列表</button></div>';
    } else {
      const q = currentQuestion();
      if (!q) {
        body = emptyStateHTML({ title: '没有题目', desc: '返回题目列表重试。', actionText: '返回', action: 'back', icon: 'review' });
      } else {
        const idx = a.index + 1;
        const total = a.list.length;
        const result = a.result;
        const mode = a.mode;
        const optionsHtml = (q.options || []).map(function (o) {
          let cls = 'answer-option';
          if (a.phase === 'answering' && a.selectedKey === o.key) cls += ' is-selected';
          if (a.phase === 'result' && result && o.text === result.answerText) cls += ' is-correct';
          if (a.phase === 'result' && result && result.correct === false && o.text === result.selectedText) cls += ' is-wrong';
          if (a.phase !== 'answering') cls += ' is-locked';
          return '<button class="' + cls + '" data-action="choose-option" data-key="' + esc(o.key) + '" data-text="' + esc(o.text) + '">' +
            '<span class="answer-option__key">' + esc(o.key) + '</span>' +
            '<span class="answer-option__text">' + esc(o.text) + '</span></button>';
        }).join('');
        let resultHtml = '';
        if (a.phase === 'result' && result) {
          const task = ensureDailyTask();
          const daily = dailyView(task);
          resultHtml = '<div class="answer-result ' + (result.correct ? 'is-correct' : 'is-wrong') + '">' +
            '<div class="answer-result__top"><div class="answer-result__icon">' + (result.correct ? '✓' : '×') + '</div>' +
            '<div><div class="answer-result__title">' + (result.correct ? '回答正确' : '回答错误') + '</div>' +
            '<div class="answer-result__sub">' + (result.correct ? '已记录掌握程度' : '已自动加入错题本') + '</div></div></div>' +
            (result.answerText ? '<div class="answer-result__row"><span class="answer-result__label">正确答案</span><span class="answer-result__value">' + esc(result.answerText) + '</span></div>' : '') +
            (result.correct === false ? '<div class="answer-result__row"><span class="answer-result__label">你的答案</span><span class="answer-result__value answer-result__value--wrong">' + esc(result.selectedText) + '</span></div>' : '') +
            (result.explanation ? '<div class="answer-result__explain">' + esc(result.explanation) + '</div>' : '') +
            '<div class="answer-result__meta"><span>' + esc(formatReviewHint(result.nextReviewDate)) + '</span>' +
            '<span>今日 ' + daily.completedCount + ' / ' + daily.total + ' · 正确率 ' + daily.accuracy + '%</span></div>' +
            '<button class="primary-btn answer-next-btn" data-action="answer-next">' + (a.index + 1 < total ? '下一题' : '查看完成') + '</button></div>';
        }
        body = '<div class="answer-head"><div class="answer-head__domain"><div class="answer-head__dot" style="background:' + esc(q.domainColor || getDomain(q.domainId).color) + ';"></div>' +
          '<span>' + esc(q.domainName || '') + '</span></div>' +
          '<div class="answer-head__progress">第 ' + idx + ' 题 / ' + total + ' 题</div></div>' +
          '<div class="answer-card"><div class="answer-card__tag">' + esc(q.fieldLabel || '') + '</div>' +
          '<div class="answer-card__stem">' + esc(q.stem || '') + '</div>' +
          '<div class="answer-options">' + optionsHtml + '</div>' +
          (a.phase === 'answering' ? '<div class="answer-hint">点击一个选项即可自动判断</div>' : '') +
          '</div>' +
          resultHtml +
          (a.phase === 'answer-result-never' ? '' : '') +
          '<button class="ghost-btn answer-back" data-action="answer-back">返回题目列表</button>';
      }
    }
    return '<div class="pkm-page" id="view-answer">' + header + '<div class="page-content answer-page">' + body + '</div></div>';
  }
  function chooseAnswer(key, text) {
    const a = state.answer;
    if (!a || a.phase !== 'answering') return;
    const q = currentQuestion();
    if (!q) return;
    const graded = Questions.gradeQuestion(q, key, text);
    if (!graded) return;
    const note = getNote(q.noteId);
    if (!note) { toast('知识不存在'); return; }
    const correct = graded.correct;
    const oldStatus = note.reviewStatus || 'unmastered';
    const nextStatus = correct ? (oldStatus === 'mastered' ? 'mastered' : 'needs_review') : 'unmastered';
    const nextDate = addDays(todayKey(), RATING_DAYS[nextStatus] || 1);
    const now = new Date().toISOString();
    updateNoteFields(note.id, {
      reviewStatus: nextStatus,
      reviewDate: nextDate,
      reviewCount: Number(note.reviewCount || 0) + 1,
      lastReviewedAt: now,
      updatedAt: now
    });
    const prevWrong = listRecords().filter(function (r) { return r.questionId === q.id && r.correct === false; }).length;
    const wrongCount = prevWrong + (correct ? 0 : 1);
    addRecord({
      noteId: note.id, field: q.field, questionId: q.id,
      correct: correct, selectedKey: graded.selectedKey, selectedText: graded.selectedText,
      answerKey: q.answerKey, answerText: q.answerText, explanation: q.explanation || '',
      rating: nextStatus, nextReviewDate: nextDate, wrongCount: wrongCount,
      eventId: DB.uid('ev'), source: WrongBook.sourceForMode(a.mode)
    });
    a.session.answered += 1;
    if (correct) a.session.correct += 1; else a.session.wrong += 1;
    a.reviewList.push({ stem: q.stem, correct: correct, selectedText: graded.selectedText, answerText: q.answerText, explanation: q.explanation || '' });
      if (a.mode === 'today') {
        const task = ensureDailyTask();
        if (task.noteIds.indexOf(note.id) > -1 && !task.answers[note.id]) {
        task.answers[note.id] = {
          correct: correct, selectedKey: graded.selectedKey, selectedText: graded.selectedText,
          answerKey: q.answerKey, answerText: q.answerText, explanation: q.explanation || '',
          rating: nextStatus, nextReviewDate: nextDate
        };
        if (task.completedIds.indexOf(note.id) < 0) task.completedIds.push(note.id);
        task.stats.correct = Number(task.stats.correct || 0) + (correct ? 1 : 0);
        task.stats.incorrect = Number(task.stats.incorrect || 0) + (correct ? 0 : 1);
        if (task.completedIds.length >= task.noteIds.length) task.status = 'completed';
          saveDailyTask(task);
        }
      }
      // 5C：正式答题及其数据写入已成功完成，失效本页推荐缓存；仅清空内存，不写存储。
      priorityRecommendationsCache = null;
      a.result = {
      correct: correct, selectedKey: graded.selectedKey, selectedText: graded.selectedText,
      answerKey: q.answerKey, answerText: q.answerText, explanation: q.explanation || '',
      rating: nextStatus, nextReviewDate: nextDate, wrongCount: wrongCount
    };
    a.selectedKey = graded.selectedKey;
    a.selectedText = graded.selectedText;
    a.phase = 'result';
    render();
  }
  function answerNext() {
    const a = state.answer;
    if (!a || a.phase !== 'result') return;
    if (a.index + 1 < a.list.length) {
      a.index += 1;
      a.phase = 'answering';
      a.result = null;
      a.selectedKey = '';
      a.selectedText = '';
      render();
    } else {
      a.phase = 'completed';
      render();
    }
  }

  // ---------------- 错题本 4C 状态筛选与详情 ----------------
  function wrongBookStatusValue() {
    return state.review.wrongStatus === 'resolved' ? 'resolved' : 'unresolved';
  }

  function wrongBookRelationUncertain(entry) {
    return entry.pendingReasons.indexOf('noteId-remap-pending') >= 0 ||
      entry.pendingReasons.indexOf('noteId-conflict') >= 0;
  }

  function buildWrongBookView() {
    const entries = WrongBook.listEntries();
    const built = WrongBook.build();
    const unidentified = built.unidentified || [];
    const domainId = state.review.domainId;
    const selectedStatus = wrongBookStatusValue();
    const counts = { unresolved: 0, resolved: 0 };
    const totalCounts = { unresolved: 0, resolved: 0 };
    const cards = [];
    const anomalies = [];
    let outsideAnomalies = 0;

    entries.forEach(function (entry) {
      const status = entry.status === WrongBook.STATUS.RESOLVED ? 'resolved' : 'unresolved';
      totalCounts[status] += 1;
      const note = entry.noteId ? noteById(entry.noteId) : null;
      const relationUncertain = wrongBookRelationUncertain(entry);
      const inDomain = !domainId || (note && !relationUncertain && note.categoryId === domainId);
      if (!inDomain) {
        if (domainId && status === selectedStatus && (!note || relationUncertain)) outsideAnomalies += 1;
        return;
      }
      counts[status] += 1;
      if (status !== selectedStatus) return;
      const usable = Boolean(note) && Boolean(entry.question) && !relationUncertain;
      if (usable) cards.push({ entry: entry, note: note });
      else anomalies.push({ entry: entry, note: note, relationUncertain: relationUncertain });
    });

    return {
      entries: entries,
      unidentified: unidentified,
      domainId: domainId,
      selectedStatus: selectedStatus,
      counts: counts,
      totalCounts: totalCounts,
      selectedCount: counts[selectedStatus],
      cards: cards,
      anomalies: anomalies,
      outsideAnomalies: outsideAnomalies
    };
  }

  function wrongBookStatusText(status) {
    return status === WrongBook.STATUS.RESOLVED ? '已解决' : '待解决';
  }

  function wrongBookStatusClass(status) {
    return status === WrongBook.STATUS.RESOLVED ? 'is-resolved' : 'is-unresolved';
  }

  function wrongBookSourceLabel(source) {
    const labels = {};
    labels[WrongBook.SOURCES.PRACTICE] = '正式复习·随时练';
    labels[WrongBook.SOURCES.TODAY] = '正式复习·今日待复习';
    labels[WrongBook.SOURCES.WRONG] = '正式复习·错题本';
    labels[WrongBook.SOURCES.OVERDUE] = '正式复习·逾期';
    labels[WrongBook.SOURCES.MASTERED] = '正式复习·已掌握';
    labels[WrongBook.SOURCES.DAILY_QUIZ] = '每日选择题';
    labels[WrongBook.SOURCES.WRONG_RETRY] = '错题重练';
    labels[WrongBook.SOURCES.UNKNOWN] = '未知来源';
    return labels[source] || '未知来源';
  }

  function wrongBookQuestionSourceLabel(source) {
    if (source === 'current') return '当前题目（题目 ID 一致）';
    if (source === 'record') return '历史复习记录题目快照';
    if (source === 'daily_quiz') return '每日选择题题目快照';
    if (source === WrongBook.SOURCES.WRONG_RETRY) return '错题重练题目快照';
    return source ? '其他来源（' + source + '）' : '暂无题目快照来源';
  }

  function wrongBookPendingReasonLabel(reason) {
    const labels = {
      'answer-time-missing': '历史答题缺少可确认的答题时间',
      'answer-time-date-only': '历史答题只有日期，无法确定精确先后',
      'answer-time-tied': '历史答题时间相同且结果冲突',
      'legacy-record-daily-answer-conflict': '历史正式记录与每日选择题记录存在冲突',
      'event-conflict': '同一个答题事件存在冲突信息',
      'noteId-conflict': '历史题目关联了多个知识',
      'field-conflict': '历史题目关联了多个知识字段',
      'noteId-remap-pending': '知识 ID 映射待核验',
      'legacy-record-daily-overlap': '历史正式记录与每日选择题记录存在重叠',
      'questionId-noteId-mismatch': '题目 ID 与知识 ID 的关联不一致',
      'answer-state-uncertain': '历史答题状态尚不能确定'
    };
    return labels[reason] || reason;
  }

  function wrongBookTimeText(value) {
    if (!value) return '暂无可靠时间';
    return formatDateTime(value) || value;
  }

  function wrongBookAnswerValue(event) {
    if (!event) return '';
    const key = event.selectedKey || '';
    const value = event.selectedText || '';
    if (!key && !value) return '';
    if (key && value) return '选项 ' + key + '：' + value;
    if (value) return value;
    return '选项 ' + key + '（选项文本未记录）';
  }

  function wrongBookDetailRow(field, label, value) {
    return '<div class="wrong-detail__row" data-wrong-detail-field="' + esc(field) + '">' +
      '<span class="wrong-detail__label">' + esc(label) + '</span>' +
      '<span class="wrong-detail__value">' + esc(value) + '</span></div>';
  }

  function wrongBookDetailHTML(entry) {
    const q = entry.question;
    const lastWrong = entry.lastWrong;
    const lastCorrect = entry.lastCorrect;
    const wrongAnswer = wrongBookAnswerValue(lastWrong);
    const correctAnswer = wrongBookAnswerValue(lastCorrect);
    const answerText = q.answerText || (lastWrong && lastWrong.answerText) || '';
    const sourceText = entry.sources.length
      ? entry.sources.map(wrongBookSourceLabel).join('、')
      : '暂无来源记录';
    const optionsHtml = (q.options || []).map(function (option) {
      let cls = 'quiz-option-preview';
      if (answerText && option.text === answerText) cls += ' is-correct';
      if (lastWrong && lastWrong.selectedText && option.text === lastWrong.selectedText) cls += ' is-wrong';
      return '<div class="' + cls + '"><span class="quiz-option-preview__key">' + esc(option.key) + '</span>' +
        '<span class="quiz-option-preview__text">' + esc(option.text) + '</span></div>';
    }).join('');
    const reasons = entry.pendingReasons.map(wrongBookPendingReasonLabel);
    let warningHtml = '';
    if (entry.statusCertain === false) {
      warningHtml += '<div class="wrong-detail__warning is-uncertain" data-wrong-warning="uncertain">' +
        '状态尚不能确定：历史时间证据不足，按 4A 保守规则继续按待解决处理。</div>';
    } else {
      warningHtml += '<div class="wrong-detail__note" data-wrong-certainty="certain">' +
        '状态确定性：当前历史证据可以确定状态。</div>';
    }
    if (entry.pendingVerification) {
      warningHtml += '<div class="wrong-detail__warning is-pending" data-wrong-warning="pending">' +
        '存在历史数据待核验事项（不代表存储损坏）。</div>';
      if (reasons.length) {
        warningHtml += '<ul class="wrong-detail__reasons" data-wrong-pending-reasons>' +
          reasons.map(function (reason) { return '<li>' + esc(reason) + '</li>'; }).join('') + '</ul>';
      }
    } else {
      warningHtml += '<div class="wrong-detail__note" data-wrong-pending="none">暂无历史数据待核验事项。</div>';
    }

    return '<div class="wrong-detail">' +
      '<div class="wrong-detail__section">' +
      '<div class="wrong-detail__stem">' + esc(q.stem || '') + '</div>' +
      '<div class="wrong-detail__options">' + optionsHtml + '</div>' +
      (answerText ? '<div class="wrong-detail__answer"><span>正确答案</span><strong>' + esc(answerText) + '</strong></div>' : '') +
      (q.explanation ? '<div class="wrong-detail__explain">' + esc(q.explanation) + '</div>' : '') +
      '</div>' +
      '<div class="wrong-detail__rows">' +
      wrongBookDetailRow('last-wrong-answer', '最近一次错误答案', wrongAnswer || '暂无可确认的最近错误答案') +
      wrongBookDetailRow('last-correct-answer', '最近一次正确答案', correctAnswer || '暂无可确认的最近正确答案') +
      wrongBookDetailRow('wrong-count', '累计错误次数', String(entry.wrongCount || 0) + ' 次') +
      wrongBookDetailRow('sources', '答题来源', sourceText) +
      wrongBookDetailRow('last-wrong-time', '最近错误时间', wrongBookTimeText(entry.lastWrongAt)) +
      wrongBookDetailRow('last-correct-time', '最近正确时间', wrongBookTimeText(entry.lastCorrectAt)) +
      wrongBookDetailRow('current-status', '当前状态', wrongBookStatusText(entry.status)) +
      wrongBookDetailRow('question-source', '题目快照来源', wrongBookQuestionSourceLabel(entry.questionSource)) +
      '</div>' +
      '<div class="wrong-detail__messages" data-wrong-detail-field="certainty">' + warningHtml + '</div>' +
      '</div>';
  }

  function wrongBookCardHTML(entry, note, index) {
    const open = state.review.openWrongId === entry.questionId;
    const q = entry.question;
    const domainName = note ? getDomain(note.categoryId).name : '知识领域';
    const fieldLabel = q.fieldLabel || entry.field || '知识选择题';
    const detailId = 'wrong-detail-' + String(index);
    return '<div class="wrong-card' + (open ? ' is-open' : '') + '" data-wrong-card="' + esc(entry.questionId) +
      '" data-wrong-card-status="' + esc(entry.status) + '">' +
      '<button type="button" class="wrong-card__summary" data-action="wrong-card-toggle" data-id="' + esc(entry.questionId) +
      '" aria-expanded="' + (open ? 'true' : 'false') + '" aria-controls="' + detailId + '">' +
      '<span class="wrong-card__top"><span class="wrong-card__status ' + wrongBookStatusClass(entry.status) + '">' +
      esc(wrongBookStatusText(entry.status)) + '</span>' +
      ((entry.pendingVerification || entry.statusCertain === false)
        ? '<span class="wrong-card__badge">待核验</span>' : '') +
      '<span class="wrong-card__wrong">累计答错 ' + esc(entry.wrongCount) + ' 次</span></span>' +
      '<span class="wrong-card__stem">' + esc(q.stem || '') + '</span>' +
      '<span class="wrong-card__meta">' + esc(domainName + ' · ' + fieldLabel) + '</span>' +
      '<span class="wrong-card__foot"><span>' + (open ? '收起详情' : '展开详情') + '</span><span aria-hidden="true">›</span></span>' +
      '</button>' +
      (open ? '<div class="wrong-card__detail" id="' + detailId + '" data-wrong-detail="' + esc(entry.questionId) + '">' +
        wrongBookDetailHTML(entry) + '</div>' : '') +
      '<div class="wrong-card__actions">' +
      '<button type="button" class="wrong-retry-btn" data-action="wrong-retry-entry" data-id="' + esc(entry.questionId) + '">' +
      (entry.status === WrongBook.STATUS.RESOLVED ? '再次重练' : '开始重练') + '</button>' +
      '</div></div>';
  }

  function wrongBookAnomalyHTML(item) {
    const entry = item.entry;
    const note = item.note;
    const reasons = [];
    if (!note) reasons.push('知识关联缺失');
    if (item.relationUncertain) reasons.push('知识关联待核验');
    if (!entry.question) reasons.push('题目快照无法恢复');
    if (!reasons.length) reasons.push('历史关联信息不足');
    const identification = [];
    identification.push('题目 ID：' + (entry.questionId || '无'));
    identification.push('知识 ID：' + (entry.noteId || '无'));
    if (note) identification.push('知识：' + (note.title || '未命名'));
    if (entry.field) identification.push('字段：' + entry.field);
    const pending = entry.pendingReasons.length
      ? '<div class="wrong-anomaly__reasons">待核验原因：' + esc(entry.pendingReasons.map(wrongBookPendingReasonLabel).join('；')) + '</div>'
      : '';
    return '<div class="wrong-anomaly" data-wrong-anomaly="' + esc(entry.questionId) + '" data-wrong-card-status="' + esc(entry.status) + '">' +
      '<div class="wrong-anomaly__title">历史异常 · ' + esc(reasons.join('；')) + '</div>' +
      '<div class="wrong-anomaly__meta">' + esc(identification.join(' · ')) + '</div>' +
      '<div class="wrong-anomaly__meta">状态：' + esc(wrongBookStatusText(entry.status)) +
      ' · 累计答错 ' + esc(entry.wrongCount) + ' 次 · 最近可靠错误时间：' +
      esc(wrongBookTimeText(entry.lastWrongAt)) + '</div>' +
      pending +
      '<div class="wrong-anomaly__hint">该记录保留在历史中，但不作为普通错题展开，也不提供重练按钮。</div>' +
      '</div>';
  }

  function wrongBookUnidentifiedHTML(items) {
    if (!items.length) return '';
    const reasonLabels = {
      'missing-questionId': '缺少题目 ID',
      'invalid-correct': '答题结果无效'
    };
    const kindLabels = {
      record: '正式复习历史记录',
      daily: '每日选择题历史记录',
      wrong_retry: '错题重练历史记录'
    };
    return '<section class="wrong-history" data-wrong-unidentified-section>' +
      '<div class="wrong-history__title">无法识别的历史记录（' + items.length + '）</div>' +
      '<div class="wrong-history__desc">这些记录缺少可用的题目 ID 或答题结果，未归入上方错题状态数量；原始历史没有被删除。</div>' +
      items.map(function (item) {
        const raw = item.raw || {};
        const itemDate = item.date || raw.date || '';
        const identifiers = [];
        if (raw.id) identifiers.push('记录 ID：' + raw.id);
        if (raw.eventId) identifiers.push('事件 ID：' + raw.eventId);
        if (raw.noteId) identifiers.push('知识 ID：' + raw.noteId);
        if (raw.questionId) identifiers.push('题目 ID：' + raw.questionId);
        if (itemDate) identifiers.push('日期：' + itemDate);
        if (raw.createdAt) identifiers.push('记录时间：' + raw.createdAt);
        if (raw.field) identifiers.push('字段：' + raw.field);
        if (raw.source) identifiers.push('来源：' + wrongBookSourceLabel(raw.source));
        return '<div class="wrong-history__item" data-wrong-unidentified>' +
          '<div class="wrong-history__item-title">' + esc(kindLabels[item.kind] || '历史记录') + ' · ' +
          esc(reasonLabels[item.reason] || item.reason || '无法识别') + '</div>' +
          '<div class="wrong-history__item-meta">' + esc(identifiers.join(' · ') || '没有可用于定位的记录信息') + '</div>' +
          '</div>';
      }).join('') +
      '</section>';
  }

  function wrongBookEmptyHTML(view) {
    let title;
    let desc;
    const hasAny = view.entries.length > 0 || view.unidentified.length > 0;
    if (!hasAny) {
      if (view.selectedStatus === 'resolved') {
        return emptyStateHTML({
          title: '还没有已解决错题',
          desc: '答对并满足 4A 状态确定条件后，错题会出现在这里。',
          icon: 'review'
        });
      }
      title = '错题本还是空的';
      desc = '答错的题会自动进入错题本，方便集中复习。';
      return emptyStateHTML({ title: title, desc: desc, actionText: '去知识库', action: 'go-library-tab', icon: 'review' });
    }
    if (view.selectedStatus === 'resolved') {
      if (view.counts.resolved === 0) {
        if (view.totalCounts.resolved === 0) {
          title = '还没有已解决错题';
          desc = '答对并满足 4A 状态确定条件后，错题会出现在这里。';
        } else {
          title = '当前筛选下没有错题';
          desc = '切换知识领域或状态筛选查看其他错题。';
        }
      } else {
        title = '当前筛选下没有错题';
        desc = '切换知识领域或状态筛选查看其他错题。';
      }
    } else if (view.counts.unresolved === 0) {
      if (view.totalCounts.unresolved === 0 && view.totalCounts.resolved > 0) {
        title = '待解决错题已全部解决';
        desc = '可在“已解决”中查看历史错题并再次重练；答对不会删除历史。';
      } else {
        title = '当前筛选下没有错题';
        desc = '切换知识领域或状态筛选查看其他错题。';
      }
    } else {
      title = '当前筛选下没有错题';
      desc = '切换知识领域或状态筛选查看其他错题。';
    }
    return emptyStateHTML({ title: title, desc: desc, icon: 'review' });
  }

  function wrongBookStatusFilterHTML(view) {
    let html = '<div class="wrong-status-filter" role="group" aria-label="错题状态筛选" data-wrong-status-active="' + esc(view.selectedStatus) + '">';
    ['unresolved', 'resolved'].forEach(function (status) {
      const active = view.selectedStatus === status;
      html += '<button type="button" class="wrong-status-btn' + (active ? ' is-active' : '') +
        '" data-action="wrong-status" data-status="' + status + '" aria-pressed="' + (active ? 'true' : 'false') + '">' +
        esc(status === 'resolved' ? '已解决' : '待解决') +
        ' <span class="wrong-status-btn__count" data-wrong-status-count="' + status + '">' +
        esc(view.counts[status]) + '</span></button>';
    });
    return html + '</div>';
  }

  function renderWrongBookSection(view) {
    let html = wrongBookStatusFilterHTML(view);
    if (view.selectedCount === 0) {
      html += wrongBookEmptyHTML(view);
    } else {
      html += '<div class="wrong-list-summary" data-wrong-list-summary>' +
        (view.selectedStatus === 'resolved' ? '已解决' : '待解决') + ' ' + view.selectedCount + ' 条' +
        (view.anomalies.length ? '，其中历史异常 ' + view.anomalies.length + ' 条' : '') +
        '</div>';
      html += view.cards.map(function (card, index) {
        return wrongBookCardHTML(card.entry, card.note, index);
      }).join('');
      if (view.anomalies.length) {
        html += '<section class="wrong-history" data-wrong-anomaly-section>' +
          '<div class="wrong-history__title">历史异常（' + view.anomalies.length + '）</div>' +
          '<div class="wrong-history__desc">这些记录状态已计入上方数量，但题目快照或知识关联无法安全恢复，不显示为普通错题。</div>' +
          view.anomalies.map(wrongBookAnomalyHTML).join('') +
          '</section>';
      }
    }
    if (view.outsideAnomalies) {
      html += '<div class="wrong-history__note" data-wrong-outside-anomalies>' +
        '另有 ' + view.outsideAnomalies + ' 条历史异常记录无法归属当前知识领域，切换到“全部”领域后可查看。</div>';
    }
    html += wrongBookUnidentifiedHTML(view.unidentified);
    return html;
  }

  function setWrongBookStatus(status) {
    if (status !== 'unresolved' && status !== 'resolved') return;
    state.review.wrongStatus = status;
    state.review.openWrongId = '';
    render({ keepScroll: true });
  }

  function toggleWrongBookCard(questionId) {
    if (!questionId) return;
    state.review.openWrongId = state.review.openWrongId === questionId ? '' : questionId;
    render({ keepScroll: true });
  }

  // ---------------- 错题重练（独立于正式复习） ----------------
  function wrongRetryError(error) {
    toast(error && error.message ? error.message : '错题重练操作失败');
  }

  function wrongRetryEntries(status) {
    const domainId = state.review.domainId;
    return WrongBook.listEntries().filter(function (entry) {
      if (status && entry.status !== status) return false;
      const note = entry.noteId ? noteById(entry.noteId) : null;
      if (!note || !entry.question) return false;
      if (entry.pendingReasons.indexOf('noteId-remap-pending') >= 0) return false;
      if (entry.pendingReasons.indexOf('noteId-conflict') >= 0) return false;
      if (domainId && note.categoryId !== domainId) return false;
      return true;
    });
  }

  function startWrongRetryEntries(entries, startIndex) {
    try {
      const result = WrongRetry.startSession(entries, { startIndex: Number(startIndex) || 0 });
      if (result.resumed) toast('已恢复进行中的错题重练');
      else if (result.skipped) toast('已跳过 ' + result.skipped + ' 道缺少题目快照的错题');
      return result.session;
    } catch (error) {
      wrongRetryError(error);
      return null;
    }
  }

  function showWrongRetrySession(sessionId, navigate) {
    const session = WrongRetry.getSession(sessionId);
    if (!session) {
      toast('重练会话不存在');
      return;
    }
    state.retry = { view: 'session', sessionId: session.id, resultSessionId: '' };
    if (navigate) goSub('wrong-retry', {});
    else render();
  }

  function startOrResumeWrongRetry(startIndex) {
    const storeStatus = WrongRetry.getStoreStatus();
    if (!storeStatus.ok) {
      toast(storeStatus.error || '重练记录数据不可用');
      return;
    }
    const active = WrongRetry.getActiveSession();
    if (active) {
      showWrongRetrySession(active.id, true);
      return;
    }
    const entries = wrongRetryEntries(WrongBook.STATUS.UNRESOLVED);
    if (!entries.length) {
      toast('暂无可重练的错题');
      return;
    }
    let index = Number(startIndex);
    if (!Number.isInteger(index) || index < 0 || index >= entries.length) index = 0;
    const ordered = entries.slice(index).concat(entries.slice(0, index));
    const session = startWrongRetryEntries(ordered, 0);
    if (session) showWrongRetrySession(session.id, true);
  }

  function openWrongRetryHistory(navigate) {
    state.retry = { view: 'history', sessionId: '', resultSessionId: '' };
    if (navigate) goSub('wrong-retry', {});
    else render();
  }

  function startWrongRetryFromEntry(questionId) {
    const entry = WrongBook.getEntry(questionId);
    if (!entry || !entry.question) {
      toast('该错题缺少题目快照，无法重练');
      return;
    }
    const session = startWrongRetryEntries([entry], 0);
    if (session) showWrongRetrySession(session.id, true);
  }

  function startWrongRetryFromResolved() {
    const entries = wrongRetryEntries(WrongBook.STATUS.RESOLVED);
    if (!entries.length) {
      toast('暂无已解决错题可供重练');
      return;
    }
    const session = startWrongRetryEntries(entries, 0);
    if (session) showWrongRetrySession(session.id, false);
  }

  function startWrongRetryFromItem(sessionId, itemId) {
    const source = WrongRetry.getSession(sessionId);
    if (!source) { toast('重练会话不存在'); return; }
    const item = source.items.find(function (entry) { return entry.itemId === itemId; });
    if (!item || !item.questionSnapshot) { toast('该题缺少题目快照，无法重练'); return; }
    const session = startWrongRetryEntries([{
      questionId: item.questionId,
      noteId: item.noteId,
      field: item.field,
      questionSource: item.questionSource,
      question: item.questionSnapshot
    }], 0);
    if (session) showWrongRetrySession(session.id, false);
  }

  function chooseWrongRetryOption(key, text) {
    const session = WrongRetry.getSession(state.retry.sessionId);
    if (!session || session.status !== WrongRetry.STATUS.IN_PROGRESS) return;
    const item = session.items[session.currentIndex];
    if (!item) return;
    try {
      const result = WrongRetry.answerItem(session.id, item.itemId, key, text);
      state.retry.resultSessionId = result.session.status === WrongRetry.STATUS.COMPLETED ? session.id : '';
      render({ keepScroll: true });
    } catch (error) {
      wrongRetryError(error);
    }
  }

  function wrongRetryNext() {
    const session = WrongRetry.getSession(state.retry.sessionId);
    if (!session) return;
    if (state.retry.resultSessionId === session.id) {
      state.retry.resultSessionId = '';
      render();
      return;
    }
    if (session.status !== WrongRetry.STATUS.IN_PROGRESS) return;
    try {
      const advanced = WrongRetry.advanceSession(session.id);
      if (!advanced.hasNext) WrongRetry.completeSession(session.id);
      render();
    } catch (error) {
      wrongRetryError(error);
    }
  }

  function abandonWrongRetry() {
    const session = WrongRetry.getSession(state.retry.sessionId);
    if (!session || session.status !== WrongRetry.STATUS.IN_PROGRESS) return;
    if (!window.confirm('放弃本次错题重练？已作答内容会保留在重练历史中。')) return;
    try {
      WrongRetry.abandonSession(session.id);
      openWrongRetryHistory(false);
    } catch (error) {
      wrongRetryError(error);
    }
  }

  function wrongRetryPanelHTML() {
    const storeStatus = WrongRetry.getStoreStatus();
    if (!storeStatus.ok) {
      return '<div class="practice-entry card"><div class="practice-entry__icon">!</div>' +
        '<div class="practice-entry__body"><div class="practice-entry__title">错题重练数据不可用</div>' +
        '<div class="practice-entry__desc">' + esc(storeStatus.error || '重练记录解析失败') + '，原始数据未被覆盖。</div></div></div>';
    }
    const active = WrongRetry.getActiveSession();
    const sessions = WrongRetry.listSessions();
    let html = '';
    if (active) {
      const answered = active.items.filter(function (item) { return Boolean(item.answer); }).length;
      html += '<div class="practice-entry card"><div class="practice-entry__icon">↻</div>' +
        '<div class="practice-entry__body"><div class="practice-entry__title">继续错题重练</div>' +
        '<div class="practice-entry__desc">已答 ' + answered + ' / ' + active.items.length + ' 题；独立于正式复习</div></div>' +
        '<button class="primary-btn practice-entry__btn" data-action="wrong-retry-resume">继续</button></div>';
    }
    html += '<div class="brief-entry card" data-action="wrong-retry-history">' +
      '<div class="brief-entry__icon">▤</div><div class="brief-entry__body">' +
      '<div class="brief-entry__title">错题重练历史</div>' +
      '<div class="brief-entry__desc">' + (sessions.length ? '已保存 ' + sessions.length + ' 次重练会话；不覆盖旧记录' : '暂无重练会话；重练不影响正式复习') + '</div></div>' +
      '<div class="chevron-right"></div></div>';
    return html;
  }

  function renderWrongRetryErrorPage(message) {
    return '<div class="pkm-page" id="view-wrong-retry">' + pageHeader('错题重练', { back: true }) +
      '<div class="page-content answer-page">' +
      emptyStateHTML({ title: '重练记录暂不可用', desc: message || '重练记录数据解析失败', actionText: '返回', action: 'back', icon: 'review' }) +
      '</div></div>';
  }

  function renderWrongRetry() {
    const storeStatus = WrongRetry.getStoreStatus();
    if (!storeStatus.ok) return renderWrongRetryErrorPage(storeStatus.error);
    if (state.retry.view === 'history') return renderWrongRetryHistory();
    let session = state.retry.sessionId ? WrongRetry.getSession(state.retry.sessionId) : null;
    if (!session) session = WrongRetry.getActiveSession();
    if (!session) return renderWrongRetryHistory();
    state.retry = {
      view: 'session',
      sessionId: session.id,
      resultSessionId: state.retry.resultSessionId === session.id ? session.id : ''
    };
    if (session.status === WrongRetry.STATUS.IN_PROGRESS || state.retry.resultSessionId === session.id) {
      return renderWrongRetryInProgress(session);
    }
    return renderWrongRetryFinished(session);
  }

  function renderWrongRetryInProgress(session) {
    const item = session.items[session.currentIndex];
    if (!item) return renderWrongRetryErrorPage('当前重练题目不存在');
    const q = item.questionSnapshot;
    const result = item.answer;
    const optionsHtml = (q.options || []).map(function (option) {
      let cls = 'answer-option';
      if (!result && option.key === (state.retry.selectedKey || '')) cls += ' is-selected';
      if (result && option.text === result.answerText) cls += ' is-correct';
      if (result && result.correct === false && option.text === result.selectedText) cls += ' is-wrong';
      if (result) cls += ' is-locked';
      return '<button class="' + cls + '" data-action="wrong-retry-option" data-key="' + esc(option.key) + '" data-text="' + esc(option.text) + '">' +
        '<span class="answer-option__key">' + esc(option.key) + '</span>' +
        '<span class="answer-option__text">' + esc(option.text) + '</span></button>';
    }).join('');
    const nextLabel = session.currentIndex + 1 < session.items.length ? '下一题' : '查看完成';
    const abandonHtml = session.status === WrongRetry.STATUS.IN_PROGRESS
      ? '<button class="ghost-btn" data-action="wrong-retry-abandon">放弃本次重练</button>'
      : '';
    const resultHtml = result ? (
      '<div class="answer-result ' + (result.correct ? 'is-correct' : 'is-wrong') + '">' +
      '<div class="answer-result__top"><div class="answer-result__icon">' + (result.correct ? '✓' : '×') + '</div>' +
      '<div><div class="answer-result__title">' + (result.correct ? '回答正确' : '回答错误') + '</div>' +
      '<div class="answer-result__sub">重练结果已独立保存，不改变正式复习记录</div></div></div>' +
      (result.answerText ? '<div class="answer-result__row"><span class="answer-result__label">正确答案</span><span class="answer-result__value">' + esc(result.answerText) + '</span></div>' : '') +
      (result.correct === false ? '<div class="answer-result__row"><span class="answer-result__label">你的答案</span><span class="answer-result__value answer-result__value--wrong">' + esc(result.selectedText) + '</span></div>' : '') +
      (result.explanation ? '<div class="answer-result__explain">' + esc(result.explanation) + '</div>' : '') +
      '<button class="primary-btn answer-next-btn" data-action="wrong-retry-next">' + nextLabel + '</button>' +
      '</div>'
    ) : '';
    const color = q.domainColor || (q.domainId ? getDomain(q.domainId).color : '#888888');
    return '<div class="pkm-page" id="view-wrong-retry">' + pageHeader('错题重练', { back: true }) +
      '<div class="page-content answer-page">' +
      '<div class="answer-head"><div class="answer-head__domain"><div class="answer-head__dot" style="background:' + esc(color) + ';"></div>' +
      '<span>' + esc(q.domainName || '') + '</span></div>' +
      '<div class="answer-head__progress">第 ' + (session.currentIndex + 1) + ' 题 / ' + session.items.length + ' 题</div></div>' +
      '<div class="answer-card"><div class="answer-card__tag">' + esc(q.fieldLabel || '错题重练') + '</div>' +
      '<div class="answer-card__stem">' + esc(q.stem || '') + '</div>' +
      '<div class="answer-options">' + optionsHtml + '</div>' +
      (!result ? '<div class="answer-hint">选择答案后立即判题并保存到独立重练历史</div>' : '') +
      '</div>' + resultHtml +
      abandonHtml +
      '</div></div>';
  }

  function wrongRetryStatusText(status) {
    if (status === WrongRetry.STATUS.COMPLETED) return '已完成';
    if (status === WrongRetry.STATUS.ABANDONED) return '已放弃';
    return '进行中';
  }

  function wrongRetryStatusClass(status) {
    if (status === WrongRetry.STATUS.COMPLETED) return 'is-correct';
    if (status === WrongRetry.STATUS.ABANDONED) return 'is-wrong';
    return 'is-pending';
  }

  function renderWrongRetryFinished(session) {
    const total = session.items.length;
    const answered = session.items.filter(function (item) { return Boolean(item.answer); }).length;
    const correct = session.items.filter(function (item) { return item.answer && item.answer.correct === true; }).length;
    const wrong = session.items.filter(function (item) { return item.answer && item.answer.correct === false; }).length;
    const accuracy = answered ? Math.round(correct * 100 / answered) : 0;
    const finishedAt = session.status === WrongRetry.STATUS.COMPLETED ? session.completedAt : session.abandonedAt;
    const itemsHtml = session.items.map(function (item) {
      const answer = item.answer;
      const q = item.questionSnapshot;
      return '<div class="answer-review__item ' + (answer ? (answer.correct ? 'is-correct' : 'is-wrong') : '') + '">' +
        '<div class="answer-review__stem">' + esc(q.stem || '') + '</div>' +
        (answer
          ? '<div class="answer-review__row">你的答案：' + esc(answer.selectedText) + '</div>' +
            '<div class="answer-review__row">正确答案：' + esc(answer.answerText) + '</div>' +
            (answer.explanation ? '<div class="answer-review__explain">' + esc(answer.explanation) + '</div>' : '')
          : '<div class="answer-review__row">未作答</div>') +
        '<button class="ghost-btn" data-action="wrong-retry-practice-item" data-session-id="' + esc(session.id) +
        '" data-item-id="' + esc(item.itemId) + '">再练此题</button>' +
        '</div>';
    }).join('');
    return '<div class="pkm-page" id="view-wrong-retry">' + pageHeader(session.status === WrongRetry.STATUS.COMPLETED ? '重练完成' : '重练记录', { back: true }) +
      '<div class="page-content answer-page">' +
      '<div class="answer-complete card"><div class="answer-complete__badge">' + (session.status === WrongRetry.STATUS.COMPLETED ? '✓' : '—') + '</div>' +
      '<div class="answer-complete__title">' + (session.status === WrongRetry.STATUS.COMPLETED ? '错题重练完成' : '本次错题重练已放弃') + '</div>' +
      '<div class="answer-complete__desc">开始：' + esc(formatDateTime(session.startedAt) || session.startedAt) +
      (finishedAt ? ' · ' + (session.status === WrongRetry.STATUS.COMPLETED ? '完成：' : '放弃：') + esc(formatDateTime(finishedAt) || finishedAt) : '') + '</div>' +
      '<div class="answer-complete__stats"><div><div class="answer-complete__num">' + total + '</div><div class="answer-complete__label">总题数</div></div>' +
      '<div><div class="answer-complete__num">' + correct + '</div><div class="answer-complete__label">答对</div></div>' +
      '<div><div class="answer-complete__num">' + wrong + '</div><div class="answer-complete__label">答错</div></div>' +
      '<div><div class="answer-complete__num">' + accuracy + '%</div><div class="answer-complete__label">正确率</div></div></div></div>' +
      '<div class="answer-review"><div class="answer-review__toggle"><span>本轮结果</span><span>' + answered + ' / ' + total + ' 题已答</span></div>' +
      '<div class="answer-review__list">' + itemsHtml + '</div></div>' +
      '<button class="primary-btn" data-action="wrong-retry-history-list">返回重练历史</button>' +
      '<button class="ghost-btn" data-action="wrong-retry-history-all">全部重练历史</button>' +
      '</div></div>';
  }

  function renderWrongRetryHistory() {
    const sessions = WrongRetry.listSessions();
    const stats = WrongRetry.stats();
    const active = WrongRetry.getActiveSession();
    const resolved = wrongRetryEntries(WrongBook.STATUS.RESOLVED);
    let html = '<div class="pkm-page" id="view-wrong-retry">' + pageHeader('重练历史', { back: true }) +
      '<div class="page-content answer-page">' +
      '<div class="answer-complete card"><div class="answer-complete__badge">↻</div>' +
      '<div class="answer-complete__title">错题重练统计</div>' +
      '<div class="answer-complete__desc">累计统计仅包含已完成会话；中断会话保留历史但不计入</div>' +
      '<div class="answer-complete__stats"><div><div class="answer-complete__num">' + stats.sessionCount + '</div><div class="answer-complete__label">完成会话</div></div>' +
      '<div><div class="answer-complete__num">' + stats.questionCount + '</div><div class="answer-complete__label">重练题目</div></div>' +
      '<div><div class="answer-complete__num">' + stats.correctCount + '</div><div class="answer-complete__label">答对</div></div>' +
      '<div><div class="answer-complete__num">' + stats.accuracy + '%</div><div class="answer-complete__label">正确率</div></div></div>' +
      '<div class="answer-complete__daily">最近完成：' + (stats.lastRetryAt ? esc(formatDateTime(stats.lastRetryAt)) : '暂无') + '</div></div>';
    if (!active && resolved.length) {
      html += '<div class="practice-entry card"><div class="practice-entry__icon">✓</div><div class="practice-entry__body">' +
        '<div class="practice-entry__title">已解决错题</div><div class="practice-entry__desc">可再次重练已解决错题；答错会重新回到待解决状态</div></div>' +
        '<button class="primary-btn practice-entry__btn" data-action="wrong-retry-practice-resolved">重练已解决（' + resolved.length + '）</button></div>';
    }
    if (sessions.length) {
      html += sessions.map(function (session) {
        const answered = session.items.filter(function (item) { return Boolean(item.answer); }).length;
        const correct = session.items.filter(function (item) { return item.answer && item.answer.correct === true; }).length;
        const accuracy = answered ? Math.round(correct * 100 / answered) : 0;
        const timeText = session.status === WrongRetry.STATUS.COMPLETED
          ? '完成：' + (formatDateTime(session.completedAt) || session.completedAt)
          : (session.status === WrongRetry.STATUS.ABANDONED
            ? '放弃：' + (formatDateTime(session.abandonedAt) || session.abandonedAt)
            : '开始：' + (formatDateTime(session.startedAt) || session.startedAt));
        return '<div class="quiz-card" data-action="wrong-retry-open" data-id="' + esc(session.id) + '">' +
          '<div class="quiz-card__top"><span class="quiz-card__no">重练</span>' +
          '<span class="quiz-card__status ' + wrongRetryStatusClass(session.status) + '">' + wrongRetryStatusText(session.status) + '</span></div>' +
          '<div class="quiz-card__stem">' + (session.status === WrongRetry.STATUS.COMPLETED ? '错题重练已完成' : (session.status === WrongRetry.STATUS.ABANDONED ? '错题重练已放弃' : '错题重练进行中')) + '</div>' +
          '<div class="quiz-card__meta">' + esc(timeText) + '</div>' +
          '<div class="quiz-card__wrong">' + answered + ' / ' + session.items.length + ' 题已答 · 正确率 ' + accuracy + '%</div>' +
          '<div class="quiz-card__foot"><span class="quiz-card__hint">查看详情</span><span class="quiz-card__arrow">›</span></div></div>';
      }).join('');
    } else {
      html += emptyStateHTML({
        title: '还没有重练记录',
        desc: active ? '继续当前重练会话后可在此查看记录。' : '从错题本进入重练后，历史会保存在这里。',
        actionText: '返回错题本', action: 'back', icon: 'review'
      });
    }
    html += '</div></div>';
    return html;
  }

  function wrongRetryPracticeResolved() {
    startWrongRetryFromResolved();
  }

  // ---------------- 笔记编辑 ----------------
  function blankEdit() {
    const obj = {
      id: null, title: '', categoryId: '', sourceText: '',
      tags: [], reviewDate: addDays(todayKey(), 3), status: 'published',
      tagInput: ''
    };
    DIMENSION_KEYS.forEach(function (k) { obj[k] = ''; });
    return obj;
  }
  function openEditor(noteId) {
    state.detail.reviewOpen = false;
    state.detail.customOpen = false;
    state.detail.moreOpen = false;
    const n = noteId ? getNote(noteId) : null;
    if (n) {
      const e = blankEdit();
      e.id = n.id; e.title = n.title || ''; e.categoryId = n.categoryId || ''; e.sourceText = n.sourceText || '';
      e.tags = (n.tags || []).slice(); e.reviewDate = n.reviewDate || addDays(todayKey(), 3); e.status = n.status || 'published';
      DIMENSION_KEYS.forEach(function (k) { e[k] = n[k] || ''; });
      state.edit = e;
    } else {
      state.edit = blankEdit();
    }
    goSub('note-edit', {});
  }
  function collectEditForm() {
    const e = state.edit;
    if (!e) return;
    const titleEl = document.getElementById('edit-title');
    if (titleEl) e.title = titleEl.value;
    const domainEl = document.getElementById('edit-domain');
    if (domainEl) e.categoryId = domainEl.value;
    const sourceEl = document.getElementById('edit-source');
    if (sourceEl) e.sourceText = sourceEl.value;
    DIMENSION_KEYS.forEach(function (k) {
      const el = document.getElementById('edit-dim-' + k);
      if (el) e[k] = el.value;
    });
    const dateEl = document.getElementById('edit-reviewDate');
    if (dateEl) e.reviewDate = dateEl.value;
    const tagEl = document.getElementById('edit-tag-input');
    if (tagEl) e.tagInput = tagEl.value;
  }
  function renderNoteEdit() {
    const e = state.edit || blankEdit();
    const isEdit = Boolean(e.id);
    const domainOptions = '<option value="">选择知识领域</option>' + DOMAINS.map(function (d) {
      return '<option value="' + d.id + '"' + (e.categoryId === d.id ? ' selected' : '') + '>' + esc(d.name) + '</option>';
    }).join('');
    const filled = DIMENSION_KEYS.filter(function (k) { return String(e[k] || '').trim(); }).length;
    const groupsHtml = DIMENSION_GROUPS.map(function (g) {
      const dims = DIMENSIONS.filter(function (d) { return d.group === g.key; }).map(function (d) {
        const val = e[d.key] || '';
        return '<div class="card dimension-card' + (val.trim() ? ' is-filled' : '') + '">' +
          '<div class="dimension-card__head">' +
          '<div class="dimension-card__label" style="background:' + d.softColor + ';color:' + d.color + ';">' + esc(d.label) + '</div>' +
          '<div class="dimension-card__meta"><div class="dimension-card__name">' + esc(d.name) + '</div><div class="dimension-card__hint">' + esc(d.hint) + '</div></div>' +
          (val.trim() ? '<div class="dimension-card__done">已填写</div>' : '') + '</div>' +
          '<textarea class="dimension-textarea" data-dim="' + d.key + '" id="edit-dim-' + d.key + '" placeholder="' + esc(d.placeholder) + '">' + esc(val) + '</textarea></div>';
      }).join('');
      return '<div class="dimension-group"><div class="dimension-group__head"><div class="dimension-group__title">' + esc(g.label) + '</div><div class="dimension-group__desc">' + esc(g.desc) + '</div></div>' + dims + '</div>';
    }).join('');
    const tagChips = (e.tags || []).map(function (t) {
      return '<div class="tag-chip"><span># ' + esc(t) + '</span><span class="tag-chip__x" data-action="remove-tag" data-tag="' + esc(t) + '">×</span></div>';
    }).join('');
    const allTags = {};
    allNotes().forEach(function (n) { (n.tags || []).forEach(function (t) { allTags[t] = (allTags[t] || 0) + 1; }); });
    const suggestions = Object.keys(allTags).filter(function (t) { return (e.tags || []).indexOf(t) < 0; })
      .sort(function (a, b) { return allTags[b] - allTags[a]; }).slice(0, 6);
    const suggestionHtml = suggestions.length
      ? '<div class="tag-suggest"><span class="tag-suggest__label">常用标签</span><div class="tag-suggest__list">' +
        suggestions.map(function (t) { return '<div class="tag-suggest__item" data-action="add-tag-suggestion" data-tag="' + esc(t) + '"># ' + esc(t) + '</div>'; }).join('') + '</div></div>'
      : '';
    return '<div class="pkm-page" id="view-note-edit">' +
      pageHeader(isEdit ? '编辑知识' : '记录知识', { back: true }) +
      '<div class="page-content editor-page">' +
      '<div class="editor-intro"><div class="editor-intro__title">把一条知识，拆成七个可补充的维度</div><div class="editor-intro__desc">不必一次写完。先保存，想到时再回来补。</div></div>' +
      '<div class="card form-card">' +
      '<div class="form-label"><span>知识标题</span><span class="required">*</span></div>' +
      '<input class="title-input" id="edit-title" maxlength="120" value="' + esc(e.title) + '" placeholder="一句话说清楚这条知识">' +
      '<div class="form-divider"></div>' +
      '<div class="form-label">所属领域</div>' +
      '<select class="native-select" id="edit-domain">' + domainOptions + '</select>' +
      '</div>' +
      '<div class="card source-card"><div class="source-head"><div class="source-title"><span>原文内容</span><span class="source-optional">选填</span></div>' +
      '<span class="source-count" id="source-count">' + (e.sourceText || '').length + ' 字</span></div>' +
      '<textarea class="source-textarea" id="edit-source" placeholder="粘贴或摘录原文、书中段落、对话记录、文章内容……">' + esc(e.sourceText) + '</textarea>' +
      '<div class="source-tip">原文只作为参考，不要求改写；七维内容仍然独立填写。</div></div>' +
      '<div class="dimension-summary"><div><div class="dimension-summary__title">七维内容</div><div class="dimension-summary__desc">当前已填写 <span id="dim-filled-count">' + filled + '</span> / 7 个维度</div></div>' +
      '<div class="dimension-summary__count"><span id="dim-filled-big">' + filled + '</span><text>/7</text></div></div>' +
      '<div class="progress-track"><div class="progress-bar" id="dim-progress" style="width:' + Math.round(filled * 100 / 7) + '%;"></div></div>' +
      groupsHtml +
      '<div class="card form-card"><div class="form-label">标签</div>' +
      (tagChips ? '<div class="tag-list">' + tagChips + '</div>' : '') +
      '<div class="tag-input-row"><input class="tag-input" id="edit-tag-input" maxlength="16" value="' + esc(e.tagInput || '') + '" placeholder="输入标签，回车添加">' +
      '<button class="tag-add-btn" data-action="add-tag">添加</button></div>' + suggestionHtml + '</div>' +
      '<div class="card form-card"><div class="form-label">下次复习</div>' +
      '<div class="review-row"><div class="review-date"><span class="review-date__icon">◷</span>' +
      '<input class="native-date" id="edit-reviewDate" type="date" value="' + esc(e.reviewDate) + '"></div>' +
      '<span class="review-hint" id="review-hint">' + esc(formatReviewHint(e.reviewDate)) + '</span></div></div>' +
      '<div class="editor-bottom-space"></div>' +
      '</div>' +
      '<div class="editor-footer"><button class="ghost-btn editor-footer__draft" data-action="save-draft">' + (isEdit && e.status === 'published' ? '转为草稿' : '保存草稿') + '</button>' +
      '<button class="primary-btn editor-footer__save" data-action="save-published">' + (isEdit ? '保存修改' : '保存知识') + '</button></div>' +
      '</div>';
  }
  function addTag(tag) {
    collectEditForm();
    const t = String(tag || '').trim().replace(/^#+/, '').trim();
    if (!t) return;
    const e = state.edit;
    if (!e.tags) e.tags = [];
    if (e.tags.indexOf(t) < 0 && e.tags.length < 10) e.tags.push(t);
    e.tagInput = '';
    render({ keepScroll: true, focusId: 'edit-tag-input' });
  }
  function saveEditor(status) {
    collectEditForm();
    const e = state.edit;
    if (!e) return;
    if (!String(e.title || '').trim()) { toast('请先填写知识标题'); return; }
    const input = {
      id: e.id, title: e.title, categoryId: e.categoryId, sourceText: e.sourceText,
      tags: e.tags, reviewDate: e.reviewDate, status: status
    };
    DIMENSION_KEYS.forEach(function (k) { input[k] = e[k]; });
    const id = saveNote(input);
    state.edit = null;
    replaceSub('note-detail', { id: id });
    toast(status === 'draft' ? '草稿已保存' : '知识已保存');
  }

  // ---------------- 笔记详情 ----------------
  function detailText(value) {
    return typeof value === 'string' ? value : '';
  }
  function renderNoteDetail() {
    const id = state.params && state.params.id;
    const note = id ? getNote(id) : null;
    if (!note) {
      return '<div class="pkm-page" id="view-note-detail">' + pageHeader('知识详情', { back: true }) +
        '<div class="page-content detail-page">' + emptyStateHTML({ title: '这条知识暂时打不开', desc: '可能已被删除。', actionText: '返回', action: 'back', icon: 'search' }) + '</div></div>';
    }
    const domain = getDomain(note.categoryId);
    const comp = noteCompleteness(note);
    const createdText = formatDateTime(note.createdAt);
    const updatedText = formatDateTime(note.updatedAt);
    const viewMode = state.detail.viewMode || 'full';
    const brief = note.brief || null;
    const hasBrief = hasBriefContent(brief);
    const groups = DIMENSION_GROUPS.map(function (g) {
      const dims = DIMENSIONS.filter(function (d) { return d.group === g.key; }).map(function (d) {
        const val = detailText(note[d.key]);
        return '<div class="detail-section card' + (val.trim() ? '' : ' is-empty') + '" style="border-left-color:' + (val.trim() ? d.color : '#E5EAF2') + ';">' +
          '<div class="detail-section__head"><div class="detail-section__badge" style="background:' + d.softColor + ';color:' + d.color + ';">' + esc(d.label) + '</div>' +
          '<div class="detail-section__name">' + esc(d.name) + '</div>' +
          (val.trim() ? '' : '<div class="detail-section__empty">待补充</div>') + '</div>' +
          (val.trim() ? '<div class="detail-section__content">' + esc(val) + '</div>' : '<div class="detail-section__placeholder">' + esc(d.placeholder) + '</div>') + '</div>';
      }).join('');
      return '<div class="detail-group"><div class="detail-group__head"><div class="detail-group__title">' + esc(g.label) + '</div><div class="detail-group__line"></div></div>' + dims + '</div>';
    }).join('');
    const detailTags = Array.isArray(note.tags) ? note.tags : [];
    const tagsHtml = detailTags.length ? '<div class="detail-block card"><div class="block-title">标签</div><div class="detail-tags">' +
      detailTags.map(function (t) { return '<div class="detail-tag"># ' + esc(t) + '</div>'; }).join('') + '</div></div>' : '';
    const sourceHtml = note.sourceText
      ? '<div class="detail-block source-block card"><div class="block-title block-title--row"><div class="source-title"><span>原文内容</span><span class="source-badge">原文</span></div><span class="block-count">' + note.sourceText.length + ' 字</span></div>' +
        '<div class="detail-source">' + esc(note.sourceText) + '</div></div>'
      : '<div class="detail-block source-block card"><div class="block-title block-title--row"><div class="source-title"><span>原文内容</span></div><span class="block-count">未填写</span></div>' +
        '<div class="source-empty"><div class="source-empty__text">这条知识还没有填写原文内容</div><div class="source-empty__action" data-action="edit-note">去补充原文</div></div></div>';

    const briefGroups = DIMENSION_GROUPS.map(function (g) {
      const dims = DIMENSIONS.filter(function (d) { return d.group === g.key; }).map(function (d) {
        const val = detailText(brief && brief[d.key]);
        return '<div class="detail-section card' + (val.trim() ? '' : ' is-empty') + '" style="border-left-color:' + (val.trim() ? d.color : '#E5EAF2') + ';">' +
          '<div class="detail-section__head"><div class="detail-section__badge" style="background:' + d.softColor + ';color:' + d.color + ';">' + esc(d.label) + '</div>' +
          '<div class="detail-section__name">' + esc(d.name) + '</div>' +
          (val.trim() ? '' : '<div class="detail-section__empty">待补充</div>') + '</div>' +
          (val.trim() ? '<div class="detail-section__content">' + esc(val) + '</div>' : '<div class="detail-section__placeholder">精简内容待补充</div>') + '</div>';
      }).join('');
      return '<div class="detail-group"><div class="detail-group__head"><div class="detail-group__title">' + esc(g.label) + '</div><div class="detail-group__line"></div></div>' + dims + '</div>';
    }).join('');
    const briefViewHtml = hasBrief
      ? '<div class="detail-block brief-block card">' +
          '<div class="block-title block-title--row"><span>精简知识</span><span class="brief-edit-btn" data-action="open-brief-editor">编辑精简知识</span></div>' +
          briefGroups +
          (brief && String(brief.summary || '').trim() ? '<div class="brief-summary"><div class="brief-summary__label">一句话总结</div><div class="brief-summary__text">' + esc(brief.summary) + '</div></div>' : '') +
        '</div>'
      : '<div class="brief-empty card">' +
          '<div class="brief-empty__icon">✂️</div>' +
          '<div class="brief-empty__title">这条知识还没有精简版本</div>' +
          '<div class="brief-empty__desc">用一句话和七个维度提炼核心，方便快速回顾；不会自动压缩完整知识。</div>' +
          '<button class="primary-btn brief-empty__btn" data-action="open-brief-editor">创建精简知识</button>' +
        '</div>';
    const briefEditorSheet = state.detail.briefEditorOpen ? (
      '<div class="sheet-mask" data-mask="brief"><div class="sheet brief-sheet"><div class="sheet-handle"></div>' +
      '<div class="sheet-head"><div><div class="sheet-title">' + (hasBrief ? '编辑精简知识' : '创建精简知识') + '</div><div class="sheet-subtitle">只保存精简内容，不影响完整知识</div></div>' +
      '<div class="sheet-close" data-action="close-brief-editor">×</div></div>' +
      '<div class="brief-sheet-body">' +
      buildBriefFields(brief).map(function (f, i) {
        return '<div class="brief-field"><div class="brief-field__label" style="color:' + f.color + ';">' + esc(f.label) + '</div>' +
          '<textarea class="brief-field__input" data-brief-index="' + i + '" placeholder="' + esc(f.placeholder) + '">' + esc(f.value) + '</textarea></div>';
      }).join('') +
      '</div>' +
      '<div class="sheet-actions"><button class="ghost-btn" data-action="close-brief-editor">取消</button>' +
      '<button class="primary-btn" data-action="save-brief">保存精简知识</button></div>' +
      '<div class="safe-spacer"></div></div></div>'
    ) : '';

    const reviewSheet = state.detail.reviewOpen ? (
      '<div class="sheet-mask" data-mask="review">' +
      '<div class="sheet"><div class="sheet-handle"></div>' +
      '<div class="sheet-head"><div><div class="sheet-title">这次掌握得怎么样？</div><div class="sheet-subtitle">选择后会按记忆节奏安排下次复习</div></div>' +
      '<div class="sheet-close" data-action="close-review-sheet">×</div></div>' +
      '<div class="review-options">' +
      [['unmastered', '未掌握', '1 天后再复习', '#EF4444'], ['needs_review', '需要巩固', '7 天后再复习', '#F59E0B'], ['mastered', '已掌握', '30 天后再复习', '#10B981']].map(function (o) {
        return '<div class="review-option" data-action="rate-note" data-rating="' + o[0] + '">' +
          '<div class="review-option__dot" style="background:' + o[3] + ';"></div>' +
          '<div class="review-option__body"><div class="review-option__title">' + o[1] + '</div><div class="review-option__desc">' + o[2] + '</div></div>' +
          '<div class="chevron-right"></div></div>';
      }).join('') + '</div>' +
      '<div class="review-custom" data-action="toggle-custom-date"><span>自定义下次复习日期</span><div class="chevron-right"></div></div>' +
      (state.detail.customOpen ? '<div class="date-picker-row"><span class="date-picker-row__label">复习日期</span>' +
        '<input class="native-date" id="detail-custom-date" type="date" value="' + esc(state.detail.customDate || note.reviewDate || todayKey()) + '" style="flex:1;margin-left:8px;">' +
        '<button class="primary-btn" data-action="save-custom-date" style="height:36px;padding:0 14px;font-size:13px;">确定</button></div>' : '') +
      '<div class="safe-spacer"></div></div></div>'
    ) : '';
    const moreSheet = state.detail.moreOpen ? (
      '<div class="sheet-mask" data-mask="more"><div class="sheet"><div class="sheet-handle"></div>' +
      '<div class="sheet-head"><div><div class="sheet-title">更多操作</div><div class="sheet-subtitle">' + esc(note.title || '') + '</div></div>' +
      '<div class="sheet-close" data-action="close-note-more">×</div></div>' +
      '<div class="sheet-actions" style="flex-direction:column;">' +
      '<button class="primary-btn" data-action="edit-note">编辑这条知识</button>' +
      '<button class="danger-btn" data-action="delete-note">删除这条知识</button>' +
      '<button class="ghost-btn" data-action="close-note-more">取消</button></div>' +
      '<div class="safe-spacer"></div></div></div>'
    ) : '';

    return '<div class="pkm-page" id="view-note-detail">' +
      pageHeader('知识详情', { back: true, right: '<button class="detail-more" data-action="open-note-more">···</button>' }) +
      '<div class="page-content detail-page">' +
      '<div class="detail-hero"><div class="detail-hero__top">' +
      '<div class="detail-domain" style="background:' + domain.softColor + ';color:' + domain.color + ';"><div class="detail-domain__dot" style="background:' + domain.color + ';"></div>' +
      '<span>' + esc(domain.name) + '</span></div>' +
      (note.status === 'draft' ? '<div class="detail-draft">草稿</div>' : '') + '</div>' +
      '<div class="detail-title">' + esc(note.title || '未命名知识') + '</div>' +
      '<div class="detail-meta"><span>' + esc(createdText) + '</span>' +
      (updatedText && updatedText !== createdText ? '<span class="detail-updated">更新于 ' + esc(updatedText) + '</span>' : '') + '</div>' +
      '<div class="detail-progress"><div class="detail-progress__head"><span>七维完整度</span><span class="detail-progress__value">' + comp.filled + '/7</span></div>' +
      '<div class="detail-progress__track"><div class="detail-progress__bar" style="width:' + comp.percent + '%;background:' + domain.color + ';"></div></div></div>' +
      '</div>' +
      doubaoCardHTML() +
      relationSectionHTML(note) +
      (viewMode === 'full'
        ? sourceHtml +
          groups + tagsHtml
        : briefViewHtml) +
      '<div class="detail-footnote">最后更新：' + esc(updatedText || createdText) + '</div>' +
      '<div class="detail-bottom-space"></div>' +
      '</div>' +
      '<div class="detail-footer"><button class="ghost-btn detail-footer__edit" data-action="edit-note">编辑</button>' +
      '<button class="primary-btn detail-footer__review" data-action="open-review-sheet">开始复习</button></div>' +
      reviewSheet + moreSheet + briefEditorSheet + relationEditorSheetHTML(note) +
      '</div>';
  }

  // ---------------- 关联图谱（7B-2A / 7B-2B） ----------------
  function networkModuleIssue() {
    const root = typeof globalThis !== 'undefined'
      ? globalThis
      : (typeof window !== 'undefined' ? window : null);
    const network = root && root.PKMNetwork;
    const networkUI = root && root.PKMNetworkUI;
    if (!network || typeof network.buildGraph !== 'function') {
      return '图谱数据模块 PKMNetwork.buildGraph 不可用。';
    }
    if (!networkUI || typeof networkUI.layout !== 'function') {
      return '图谱布局模块 PKMNetworkUI.layout 不可用。';
    }
    return '';
  }

  function renderNetworkStatePage(title, desc) {
    return '<div class="pkm-page" id="view-network">' +
      pageHeader('关联图谱', { back: true }) +
      '<div class="page-content network-page">' +
      emptyStateHTML({
        title: title,
        desc: desc,
        actionText: '返回',
        action: 'back',
        icon: 'search'
      }) +
      '</div></div>';
  }

  function networkContentWidth() {
    const raw = Number(app.clientWidth);
    if (!Number.isFinite(raw) || raw <= 32) return 360;
    return Math.max(1, Math.floor(raw - 32));
  }

  function networkMeasureStageWidth() {
    const stage = document.getElementById('network-stage');
    if (!stage) return 0;
    const width = Number(stage.clientWidth);
    if (Number.isFinite(width) && width > 0) return width;
    if (typeof stage.getBoundingClientRect === 'function') {
      const rect = stage.getBoundingClientRect();
      const rectWidth = rect && Number(rect.width);
      if (Number.isFinite(rectWidth) && rectWidth > 0) return rectWidth;
    }
    return 0;
  }

  function networkDisconnectResizeHandles() {
    if (networkResizeObserver) {
      try { networkResizeObserver.disconnect(); } catch (e) {}
      networkResizeObserver = null;
    }
    if (networkResizeFallback) {
      if (typeof window !== 'undefined' && typeof window.removeEventListener === 'function') {
        try { window.removeEventListener('resize', networkResizeFallback); } catch (e) {}
      }
      networkResizeFallback = null;
    }
  }

  function networkCleanup() {
    networkDisconnectResizeHandles();
    networkView = null;
  }

  function networkBuildErrorPage() {
    try {
      return renderNetworkStatePage(
        '图谱布局异常',
        '当前图谱页面构建失败，未绘制图谱，也未修改任何数据。'
      );
    } catch (e) {
      return '<div class="pkm-page" id="view-network">' +
        '<div class="page-content network-page">' +
        '<div class="network-notice network-notice--warn">图谱布局异常。未绘制图谱，也未修改任何数据。</div>' +
        '</div></div>';
    }
  }

  function networkShowBuildError() {
    const onNetwork = state.route === 'network';
    networkCleanup();
    if (!onNetwork) return;
    app.innerHTML = networkBuildErrorPage();
  }

  function networkHandleResize() {
    if (state.route !== 'network' || !networkView) {
      networkDisconnectResizeHandles();
      return;
    }
    try {
      const width = networkMeasureStageWidth();
      if (width > 0 && Math.abs(width - networkView.width) > 0.01) {
        networkApplyWidth(width);
      }
    } catch (e) {
      networkShowBuildError();
    }
  }

  function networkAttachResizeHandles() {
    if (state.route !== 'network' || !networkView || !networkMeasureStageWidth()) return;
    networkDisconnectResizeHandles();
    if (typeof ResizeObserver === 'function') {
      networkResizeObserver = new ResizeObserver(function () {
        networkHandleResize();
      });
      networkResizeObserver.observe(app);
      return;
    }
    if (typeof window !== 'undefined' && typeof window.addEventListener === 'function') {
      networkResizeFallback = function () {
        networkHandleResize();
      };
      window.addEventListener('resize', networkResizeFallback);
    }
  }

  function networkApplyWidth(width) {
    if (!networkView || state.route !== 'network') return;
    try {
      const rendered = networkBuildPage(networkView, width);
      if (!rendered.ok) {
        networkCleanup();
        app.innerHTML = rendered.html;
        return;
      }
      app.innerHTML = rendered.html;
      networkView.width = width;
    } catch (e) {
      networkShowBuildError();
    }
  }

  function networkAfterRender() {
    if (state.route !== 'network' || !networkView) return;
    try {
      const width = networkMeasureStageWidth();
      if (width > 0 && Math.abs(width - networkView.width) > 0.01) {
        networkApplyWidth(width);
      }
      if (state.route === 'network' && networkView) networkAttachResizeHandles();
    } catch (e) {
      networkShowBuildError();
    }
  }

  function networkShortTitle(text, max) {
    const normalized = String(text === undefined || text === null ? '' : text)
      .replace(/\s+/g, ' ').trim() || '未命名知识';
    let parts = null;
    if (typeof Intl !== 'undefined' && Intl && typeof Intl.Segmenter === 'function') {
      try {
        parts = Array.from(
          new Intl.Segmenter(undefined, { granularity: 'grapheme' }).segment(normalized),
          function (part) { return part.segment; }
        );
      } catch (e) {
        parts = null;
      }
    }
    if (!parts) parts = Array.from(normalized);
    if (parts.length <= max) return normalized;
    return parts.slice(0, max).join('') + '…';
  }

  function networkIsFiniteNumber(value) {
    return typeof value === 'number' && Number.isFinite(value);
  }

  function networkNoticeHTML(kind, text) {
    return '<div class="network-notice network-notice--' + kind + '">' + esc(text) + '</div>';
  }

  function networkNoticeListHTML(notices) {
    if (!notices || !notices.length) return '';
    return '<div class="network-notices">' + notices.map(function (notice) {
      return networkNoticeHTML(notice.kind, notice.text);
    }).join('') + '</div>';
  }

  function networkCapacityMessage(reason) {
    if (reason === 'canvas_too_small') return '当前画布尺寸不足以容纳图谱。';
    if (reason === 'radial_capacity') return '当前画布无法容纳以当前知识为中心的一跳图谱。';
    return '当前画布无法容纳该图谱。';
  }

  function networkNormalizeDepth(value) {
    return Number(value) === 2 ? 2 : 1;
  }

  function networkNormalizeDomainId(value) {
    const id = value === undefined || value === null ? '' : String(value);
    if (!id) return '';
    if (typeof DOMAINS === 'undefined' || !Array.isArray(DOMAINS)) return '';
    const exists = DOMAINS.some(function (domain) { return domain && domain.id === id; });
    return exists ? id : '';
  }

  function networkEnsureScope(centerId) {
    if (state.network.centerId !== centerId) {
      state.network.centerId = centerId;
      state.network.selectedNodeId = '';
      state.network.selectedEdgeIndex = -1;
      state.network.selectedEdgeKey = '';
      state.network.depth = 1;
      state.network.domainId = '';
    }
    state.network.depth = networkNormalizeDepth(state.network.depth);
    state.network.domainId = networkNormalizeDomainId(state.network.domainId);
  }

  function networkScopeText() {
    const depthText = state.network.depth === 2 ? '两跳' : '一跳';
    const domainText = state.network.domainId ? getDomain(state.network.domainId).name : '全部领域';
    return '当前范围：' + depthText + ' · ' + domainText + ' · 最多 16 个节点 · 最多 24 条边';
  }

  function networkScopeHTML() {
    const depth = state.network.depth === 2 ? 2 : 1;
    const domainId = networkNormalizeDomainId(state.network.domainId);
    const options = ['<option value="">全部领域</option>'].concat(DOMAINS.map(function (domain) {
      return '<option value="' + esc(domain.id) + '"' +
        (domain.id === domainId ? ' selected' : '') + '>' + esc(domain.name) + '</option>';
    })).join('');
    const hint = domainId
      ? '中心知识始终保留，即使不属于所选领域。'
      : '默认显示一跳关联，可切换为两跳。';
    return '<div class="network-scope" role="group" aria-label="图谱范围">' +
      '<div class="network-scope__row">' +
      '<div class="network-scope__label">关联距离</div>' +
      '<div class="network-scope__segmented" role="group" aria-label="关联距离">' +
      '<button type="button" id="network-depth-1" class="network-scope__option' +
      (depth === 1 ? ' is-active' : '') + '" data-action="network-set-depth" data-depth="1"' +
      ' aria-pressed="' + (depth === 1 ? 'true' : 'false') + '">一跳</button>' +
      '<button type="button" id="network-depth-2" class="network-scope__option' +
      (depth === 2 ? ' is-active' : '') + '" data-action="network-set-depth" data-depth="2"' +
      ' aria-pressed="' + (depth === 2 ? 'true' : 'false') + '">两跳</button>' +
      '</div>' +
      '</div>' +
      '<div class="network-scope__row">' +
      '<label class="network-scope__label" for="network-domain-filter">知识领域</label>' +
      '<select id="network-domain-filter" class="network-scope__select" aria-label="知识领域">' +
      options +
      '</select>' +
      '</div>' +
      '<div class="network-scope__hint">' + esc(hint) + '</div>' +
      '</div>';
  }

  function networkResolveSelection(prepared, centerId) {
    if (state.network.centerId !== centerId) {
      state.network.centerId = centerId;
      state.network.selectedNodeId = '';
      state.network.selectedEdgeIndex = -1;
      state.network.selectedEdgeKey = '';
    }
    let nodeId = state.network.selectedNodeId ? String(state.network.selectedNodeId) : '';
    if (nodeId && !prepared.nodeMap[nodeId]) {
      nodeId = centerId;
      state.network.selectedNodeId = centerId;
    }
    let edgeIndex = -1;
    let edgeKey = state.network.selectedEdgeKey ? String(state.network.selectedEdgeKey) : '';
    let edgeMatch = null;
    if (edgeKey) {
      edgeMatch = prepared.edges.filter(function (edge) {
        return String(edge.pairKey || '') === edgeKey;
      })[0] || null;
    } else if (Number.isInteger(state.network.selectedEdgeIndex) && state.network.selectedEdgeIndex >= 0) {
      edgeMatch = prepared.edges.filter(function (edge) {
        return edge.sourceIndex === state.network.selectedEdgeIndex;
      })[0] || null;
    }
    if (edgeMatch) {
      edgeIndex = edgeMatch.sourceIndex;
      edgeKey = String(edgeMatch.pairKey || '');
    } else {
      edgeKey = '';
    }
    state.network.selectedEdgeIndex = edgeIndex;
    state.network.selectedEdgeKey = edgeKey;
    return { nodeId: nodeId, edgeIndex: edgeIndex };
  }

  function networkInfoItem(label, value) {
    if (!value) return '';
    return '<div class="network-info-meta__item">' +
      '<div class="network-info-meta__label">' + esc(label) + '</div>' +
      '<div class="network-info-meta__value">' + esc(value) + '</div>' +
      '</div>';
  }

  function networkNodeInfoHTML(prepared, selection) {
    if (!selection || !selection.nodeId) return '';
    const graphNode = prepared.graphNodeMap[selection.nodeId];
    const layoutNode = prepared.nodeMap[selection.nodeId];
    if (!graphNode) return '';
    const title = String(graphNode.title || '未命名知识');
    let category = '';
    if (graphNode.categoryId) {
      const domain = getDomain(graphNode.categoryId);
      if (domain && domain.name) category = String(domain.name);
    }
    let distance = '';
    if (layoutNode && networkIsFiniteNumber(layoutNode.distance)) {
      distance = layoutNode.distance === 0
        ? '0 跳（中心知识）'
        : String(layoutNode.distance) + ' 跳';
    }
    const meta = networkInfoItem('所属分类', category) + networkInfoItem('关系距离', distance);
    return '<section class="network-info-card network-info-card--node" data-network-panel="node" aria-live="polite">' +
      '<div class="network-info-card__head">' +
      '<div class="network-info-card__heading">' +
      '<div class="network-info-card__eyebrow">已选节点</div>' +
      '<div class="network-info-card__title">' + esc(title) + '</div>' +
      '</div>' +
      '<button type="button" class="network-info-action" data-action="open-note" data-id="' +
      esc(selection.nodeId) + '">查看知识详情</button>' +
      '</div>' +
      (meta ? '<div class="network-info-meta">' + meta + '</div>' : '') +
      '</section>';
  }

  function networkEdgeInfoHTML(view, prepared, edgeIndex) {
    if (!Number.isInteger(edgeIndex) || edgeIndex < 0) return '';
    const edge = view.graph.edges[edgeIndex];
    if (!edge) return '';
    const fromNode = prepared.graphNodeMap[String(edge.fromId)];
    const toNode = prepared.graphNodeMap[String(edge.toId)];
    const fromTitle = fromNode && fromNode.title ? String(fromNode.title) : '未命名知识';
    const toTitle = toNode && toNode.title ? String(toNode.title) : '未命名知识';
    const description = String(edge.description || '').trim();
    const meta = networkInfoItem('关系类型', relationTypeText(edge)) +
      networkInfoItem('关系来源', relationSourceText(edge)) +
      networkInfoItem('关系性质', edge.legacy ? '历史关联（legacy）' : '已确认关系');
    return '<section class="network-info-card network-info-card--edge" data-network-panel="edge" aria-live="polite">' +
      '<div class="network-info-card__head">' +
      '<div class="network-info-card__heading">' +
      '<div class="network-info-card__eyebrow">关系边详情 · 只读</div>' +
      '<div class="network-info-card__title">' + esc(fromTitle) + ' ↔ ' + esc(toTitle) + '</div>' +
      '</div>' +
      '</div>' +
      '<div class="network-info-meta">' + meta + '</div>' +
      '<div class="network-info-description">' +
      '<div class="network-info-meta__label">关系说明</div>' +
      '<div class="network-info-description__text">' + esc(description || '暂无说明') + '</div>' +
      '</div>' +
      '</section>';
  }

  function networkInfoStackHTML(view, prepared, selection) {
    const nodeHtml = networkNodeInfoHTML(prepared, selection);
    const edgeHtml = networkEdgeInfoHTML(view, prepared, selection ? selection.edgeIndex : -1);
    if (!nodeHtml && !edgeHtml) return '';
    return '<div class="network-info-stack">' + nodeHtml + edgeHtml + '</div>';
  }

  function networkFocusCurrentSelection() {
    if (!app || typeof app.querySelectorAll !== 'function') return;
    const edgeIndex = state.network.selectedEdgeIndex;
    const nodeId = state.network.selectedNodeId;
    let candidates = [];
    let match = null;
    if (Number.isInteger(edgeIndex) && edgeIndex >= 0) {
      candidates = app.querySelectorAll('[data-action="network-select-edge"]');
      for (let i = 0; i < candidates.length; i += 1) {
        if (candidates[i] && candidates[i].dataset &&
            String(candidates[i].dataset.edgeIndex) === String(edgeIndex)) {
          match = candidates[i];
          break;
        }
      }
    } else if (nodeId) {
      candidates = app.querySelectorAll('[data-action="network-select-node"]');
      for (let i = 0; i < candidates.length; i += 1) {
        if (candidates[i] && candidates[i].dataset &&
            String(candidates[i].dataset.nodeId) === String(nodeId)) {
          match = candidates[i];
          break;
        }
      }
    }
    if (!match || typeof match.focus !== 'function') return;
    try {
      match.focus({ preventScroll: true });
    } catch (e) {
      try { match.focus(); } catch (err) {}
    }
  }

  function networkReadSnapshot() {
    try {
      const snapshot = DB.load();
      if (!snapshot || !Array.isArray(snapshot.notes) || !Array.isArray(snapshot.relations)) {
        return { error: '图谱数据读取失败' };
      }
      return { snapshot: snapshot };
    } catch (e) {
      return { error: '图谱数据读取失败' };
    }
  }

  function networkBuildGraphData(id, snapshot) {
    let graph = null;
    try {
      graph = PKMNetwork.buildGraph(snapshot.notes, snapshot.relations, {
        centerId: id,
        depth: state.network.depth,
        domainId: state.network.domainId,
        maxNodes: 16,
        maxEdges: 24
      });
    } catch (e) {
      return { error: '图谱数据异常' };
    }
    if (!graph || typeof graph !== 'object' || Array.isArray(graph)) {
      return { error: '图谱数据异常' };
    }
    if (!Array.isArray(graph.nodes) || !Array.isArray(graph.edges)) {
      return { error: '图谱数据异常' };
    }
    if (graph.centerId !== id) {
      return { error: '图谱中心数据异常' };
    }
    if (!graph.nodes.some(function (node) {
      return node && node.id !== undefined && node.id !== null && String(node.id) === id;
    })) {
      return { error: '图谱中心节点缺失' };
    }
    return { graph: graph };
  }

  function networkBuildLayoutData(graph, width) {
    let layout = null;
    try {
      layout = PKMNetworkUI.layout(graph, { width: width, height: width });
    } catch (e) {
      return { error: '图谱布局异常' };
    }
    if (!layout || typeof layout !== 'object' || Array.isArray(layout)) {
      return { error: '图谱布局异常' };
    }
    if (layout.isGlobal || layout.centerId !== graph.centerId) {
      return { error: '图谱布局中心异常' };
    }
    if (layout.status === 'capacity_exceeded' || layout.fits === false) {
      return { capacity: true, layout: layout };
    }
    if (layout.status !== 'ok' || layout.fits !== true) {
      return { error: '图谱布局异常' };
    }
    if (!networkIsFiniteNumber(layout.width) ||
        !networkIsFiniteNumber(layout.height) ||
        Math.abs(layout.width - width) > 0.01 ||
        Math.abs(layout.height - width) > 0.01) {
      return { error: '图谱布局尺寸异常' };
    }
    if (!Array.isArray(layout.nodes) || !Array.isArray(layout.edges)) {
      return { error: '图谱布局异常' };
    }
    return { layout: layout };
  }

  function networkNodeIsDrawable(node, width) {
    if (!node || node.placed !== true) return false;
    if (!networkIsFiniteNumber(node.x) ||
        !networkIsFiniteNumber(node.y) ||
        !networkIsFiniteNumber(node.radius) ||
        node.radius <= 0) {
      return false;
    }
    return node.x - node.radius >= -0.001 &&
      node.y - node.radius >= -0.001 &&
      node.x + node.radius <= width + 0.001 &&
      node.y + node.radius <= width + 0.001;
  }

  function networkPrepareRender(graph, layout, id, width) {
    const graphNodeMap = Object.create(null);
    graph.nodes.forEach(function (node) {
      if (!node || node.id === undefined || node.id === null) return;
      graphNodeMap[String(node.id)] = node;
    });
    if (!graphNodeMap[id]) {
      return { error: '图谱中心节点缺失' };
    }

    let centerNode = null;
    for (let i = 0; i < layout.nodes.length; i += 1) {
      const candidate = layout.nodes[i];
      if (candidate && candidate.id !== undefined && candidate.id !== null &&
          String(candidate.id) === id) {
        centerNode = candidate;
        break;
      }
    }
    if (!centerNode) {
      return { error: '图谱中心节点缺失' };
    }
    if (!networkNodeIsDrawable(centerNode, width)) {
      return { error: '图谱中心节点坐标无效' };
    }

    const validNodes = [centerNode];
    const validNodeMap = Object.create(null);
    validNodeMap[id] = centerNode;
    const seenNodeIds = Object.create(null);
    seenNodeIds[id] = true;
    const layoutNodeIds = Object.create(null);
    layout.nodes.forEach(function (node) {
      if (node && node.id !== undefined && node.id !== null) {
        layoutNodeIds[String(node.id)] = true;
      }
    });
    let duplicateNodes = 0;
    let invalidNodes = 0;
    let extraNodes = 0;

    layout.nodes.forEach(function (node) {
      if (!node || node.id === undefined || node.id === null) {
        invalidNodes += 1;
        return;
      }
      const nodeId = String(node.id);
      if (nodeId === id) {
        if (node !== centerNode) duplicateNodes += 1;
        return;
      }
      if (seenNodeIds[nodeId]) {
        duplicateNodes += 1;
        return;
      }
      if (!graphNodeMap[nodeId]) {
        extraNodes += 1;
        return;
      }
      if (!networkNodeIsDrawable(node, width)) {
        invalidNodes += 1;
        return;
      }
      seenNodeIds[nodeId] = true;
      validNodeMap[nodeId] = node;
      validNodes.push(node);
    });

    let missingNodes = 0;
    graph.nodes.forEach(function (node) {
      if (!node || node.id === undefined || node.id === null) return;
      if (!layoutNodeIds[String(node.id)]) missingNodes += 1;
    });

    const validEdges = [];
    const seenEdgeKeys = Object.create(null);
    const layoutEdgeSourceIndices = Object.create(null);
    layout.edges.forEach(function (edge) {
      if (edge && Number.isInteger(edge.sourceIndex) &&
          edge.sourceIndex >= 0 && edge.sourceIndex < graph.edges.length) {
        layoutEdgeSourceIndices[edge.sourceIndex] = true;
      }
    });
    let invalidEdges = 0;
    let duplicateEdges = 0;

    layout.edges.forEach(function (edge) {
      if (!edge ||
          !Number.isInteger(edge.sourceIndex) ||
          edge.sourceIndex < 0 ||
          edge.sourceIndex >= graph.edges.length) {
        invalidEdges += 1;
        return;
      }
      const rawEdge = graph.edges[edge.sourceIndex];
      if (!rawEdge || typeof rawEdge !== 'object') {
        invalidEdges += 1;
        return;
      }
      const fromId = edge.fromId === undefined || edge.fromId === null ? '' : String(edge.fromId);
      const toId = edge.toId === undefined || edge.toId === null ? '' : String(edge.toId);
      if (!fromId || !toId || !validNodeMap[fromId] || !validNodeMap[toId]) {
        invalidEdges += 1;
        return;
      }
      if (edge.placed !== true ||
          !networkIsFiniteNumber(edge.x1) ||
          !networkIsFiniteNumber(edge.y1) ||
          !networkIsFiniteNumber(edge.x2) ||
          !networkIsFiniteNumber(edge.y2)) {
        invalidEdges += 1;
        return;
      }
      const fromNode = validNodeMap[fromId];
      const toNode = validNodeMap[toId];
      if (Math.abs(edge.x1 - fromNode.x) > 0.01 ||
          Math.abs(edge.y1 - fromNode.y) > 0.01 ||
          Math.abs(edge.x2 - toNode.x) > 0.01 ||
          Math.abs(edge.y2 - toNode.y) > 0.01) {
        invalidEdges += 1;
        return;
      }
      if (String(rawEdge.fromId) !== fromId || String(rawEdge.toId) !== toId) {
        invalidEdges += 1;
        return;
      }
      const pairKey = edge.pairKey
        ? String(edge.pairKey)
        : (fromId < toId ? fromId + '__' + toId : toId + '__' + fromId);
      if (seenEdgeKeys[pairKey]) {
        duplicateEdges += 1;
        return;
      }
      seenEdgeKeys[pairKey] = true;
      validEdges.push(edge);
    });

    return {
      nodes: validNodes,
      nodeMap: validNodeMap,
      centerNode: centerNode,
      edges: validEdges,
      graphNodeMap: graphNodeMap,
      counts: {
        duplicateNodes: duplicateNodes,
        invalidNodes: invalidNodes,
        extraNodes: extraNodes,
        invalidEdges: invalidEdges,
        duplicateEdges: duplicateEdges,
        missingNodes: missingNodes,
        missingEdges: graph.edges.filter(function (edge, index) {
          return !layoutEdgeSourceIndices[index];
        }).length
      }
    };
  }

  function networkBuildNotices(graph, prepared) {
    const top = [];
    const bottom = [];
    const edgeStats = graph.edgeStats || {};
    if (graph.truncated) {
      top.push({
        kind: 'info',
        text: '节点已按第一版上限显示：' + graph.nodes.length + ' / ' + graph.availableCount + '。'
      });
    }
    if (edgeStats.truncated || Number(edgeStats.truncatedCount) > 0) {
      top.push({
        kind: 'info',
        text: '关系边已按第一版上限显示：' + graph.edges.length + ' / ' + edgeStats.availableCount + '。'
      });
    }

    const diagnostics = graph.diagnostics || {};
    const consistency = diagnostics.consistency || {};
    const unverifiedMissing = Number(consistency.unverifiedMissing);
    if (Number.isFinite(unverifiedMissing) && unverifiedMissing > 0) {
      top.push({
        kind: 'warn',
        text: '数据诊断：发现 ' + unverifiedMissing + ' 条无法验证的镜像缺失；图谱不会自动补边或修复。'
      });
    }
    const issueCount = Array.isArray(diagnostics.issues) ? diagnostics.issues.length : 0;
    if (issueCount > 0) {
      top.push({
        kind: 'warn',
        text: '数据诊断：发现 ' + issueCount + ' 条结构异常关系；未自动修复。'
      });
    }

    const counts = prepared.counts;
    const partialParts = [];
    if (counts.invalidNodes) partialParts.push('无效节点 ' + counts.invalidNodes + ' 个');
    if (counts.duplicateNodes) partialParts.push('重复节点 ' + counts.duplicateNodes + ' 个');
    if (counts.extraNodes) partialParts.push('额外节点 ' + counts.extraNodes + ' 个');
    if (counts.invalidEdges) partialParts.push('无效边 ' + counts.invalidEdges + ' 条');
    if (counts.duplicateEdges) partialParts.push('重复边 ' + counts.duplicateEdges + ' 条');
    if (counts.missingNodes) partialParts.push('缺失节点 ' + counts.missingNodes + ' 个');
    if (counts.missingEdges) partialParts.push('缺失边 ' + counts.missingEdges + ' 条');
    if (partialParts.length) {
      top.push({
        kind: 'warn',
        text: '图谱部分数据未绘制：' + partialParts.join('，') + '。'
      });
    }

    const domainFiltered = Boolean(graph.domainId);
    if (prepared.nodes.length === 1 && graph.edges.length === 0) {
      bottom.push({
        kind: 'info',
        text: domainFiltered
          ? '当前领域筛选条件下暂无可展示的已确认关联知识。'
          : '当前知识暂无可展示的已确认关联知识。'
      });
    } else if (prepared.edges.length === 0) {
      bottom.push({
        kind: 'warn',
        text: domainFiltered
          ? '当前筛选范围内有节点，但没有可绘制的有效关系边。'
          : '图谱包含节点，但没有可绘制的有效关系边。'
      });
    }

    return { top: top, bottom: bottom };
  }

  function networkLabelPlacement(node, centerNode, width) {
    const above = node.y > centerNode.y + 0.001;
    const dx = node.x - centerNode.x;
    let anchor = 'middle';
    if (dx < -width * 0.12) anchor = 'start';
    else if (dx > width * 0.12) anchor = 'end';
    return {
      x: node.x,
      y: above ? node.y - node.radius - 6 : node.y + node.radius + 12,
      anchor: anchor
    };
  }

  function networkLabelApproxWidth(text) {
    let width = 0;
    Array.from(String(text || '')).forEach(function (character) {
      const code = character.codePointAt(0) || 0;
      if (code >= 0x2E80) width += 12;
      else if (code >= 0x20 && code <= 0x7E) width += 6.8;
      else width += 12;
    });
    return Math.ceil(width) + 6;
  }

  function networkLabelFontFamily() {
    try {
      if (typeof document !== 'undefined' && document.body &&
          typeof getComputedStyle === 'function') {
        const family = getComputedStyle(document.body).fontFamily;
        if (family) return family;
      }
    } catch (e) {
      return 'sans-serif';
    }
    return 'sans-serif';
  }

  // The app has no web-font faces; labels use the system stack from style.css.
  // Resolve and measure synchronously with the same family, size and weight.
  function networkLabelWidth(text, fontWeight) {
    const approx = networkLabelApproxWidth(text);
    if (networkLabelMeasureFailed) return approx;
    try {
      if (!networkLabelMeasureContext) {
        if (typeof document === 'undefined' || typeof document.createElement !== 'function') {
          throw new Error('canvas unavailable');
        }
        const canvas = document.createElement('canvas');
        if (!canvas || typeof canvas.getContext !== 'function') {
          throw new Error('canvas unavailable');
        }
        networkLabelMeasureContext = canvas.getContext('2d');
        if (!networkLabelMeasureContext ||
            typeof networkLabelMeasureContext.measureText !== 'function') {
          throw new Error('measureText unavailable');
        }
      }
      networkLabelMeasureContext.font = String(fontWeight || 600) +
        ' 11px ' + networkLabelFontFamily();
      const measured = networkLabelMeasureContext.measureText(String(text || '')).width;
      if (isFinite(measured) && measured > 0) return Math.max(8, Math.ceil(measured) + 8);
    } catch (e) {
      networkLabelMeasureFailed = true;
    }
    return approx;
  }

  function networkLabelBox(text, position, fontWeight) {
    const labelWidth = networkLabelWidth(text, fontWeight || 600);
    let left = position.x;
    if (position.anchor === 'middle') left -= labelWidth / 2;
    else if (position.anchor === 'end') left -= labelWidth;
    return {
      left: left,
      right: left + labelWidth,
      top: position.y - 12,
      bottom: position.y + 4
    };
  }

  function networkLabelBoxesOverlap(left, right) {
    return left.left < right.right && left.right > right.left &&
      left.top < right.bottom && left.bottom > right.top;
  }

  function networkSegmentIntersectsBox(segment, box) {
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

  function networkLabelEdgeHits(box, edges) {
    if (!Array.isArray(edges) || !edges.length) return 0;
    const padded = {
      left: box.left - 4,
      right: box.right + 4,
      top: box.top - 4,
      bottom: box.bottom + 4
    };
    let hits = 0;
    edges.forEach(function (edge) {
      if (networkSegmentIntersectsBox(edge, padded)) hits += 1;
    });
    return hits;
  }

  function networkLabelStrokeBox(box) {
    return {
      left: box.left - 1.5,
      right: box.right + 1.5,
      top: box.top - 1.5,
      bottom: box.bottom + 1.5
    };
  }

  function networkLabelScore(box, labelBoxes, nodeBoxes, edges) {
    let labelHits = 0;
    let nodeHits = 0;
    let hardArea = 0;
    const labelBox = networkLabelStrokeBox(box);
    labelBoxes.forEach(function (other) {
      const otherBox = networkLabelStrokeBox(other);
      if (networkLabelBoxesOverlap(labelBox, otherBox)) {
        labelHits += 1;
        const width = Math.min(labelBox.right, otherBox.right) - Math.max(labelBox.left, otherBox.left);
        const height = Math.min(labelBox.bottom, otherBox.bottom) - Math.max(labelBox.top, otherBox.top);
        hardArea += Math.max(0, width) * Math.max(0, height);
      }
    });
    nodeBoxes.forEach(function (other) {
      if (networkLabelBoxesOverlap(labelBox, other)) {
        nodeHits += 1;
        const width = Math.min(labelBox.right, other.right) - Math.max(labelBox.left, other.left);
        const height = Math.min(labelBox.bottom, other.bottom) - Math.max(labelBox.top, other.top);
        hardArea += Math.max(0, width) * Math.max(0, height);
      }
    });
    return {
      hardHits: labelHits + nodeHits,
      labelHits: labelHits,
      nodeHits: nodeHits,
      hardArea: hardArea,
      edgeHits: networkLabelEdgeHits(box, edges)
    };
  }

  function networkClampLabelPosition(position, labelWidth, width) {
    const maxLeft = Math.max(2, width - labelWidth - 2);
    let left = position.x;
    if (position.anchor === 'middle') left -= labelWidth / 2;
    else if (position.anchor === 'end') left -= labelWidth;
    left = Math.min(Math.max(2, left), maxLeft);
    const top = Math.min(Math.max(2, position.y - 12), Math.max(2, width - 18));
    const anchor = position.anchor || 'middle';
    return {
      x: anchor === 'middle' ? left + labelWidth / 2 : (anchor === 'end' ? left + labelWidth : left),
      y: top + 12,
      anchor: anchor
    };
  }

  function networkScoreIsBetter(left, right) {
    if (left.hardHits !== right.hardHits) return left.hardHits < right.hardHits;
    if (left.hardArea !== right.hardArea) return left.hardArea < right.hardArea;
    return left.edgeHits < right.edgeHits;
  }

  function networkLabelCandidateOffsets(maxOffset, step) {
    const offsets = [];
    for (let x = -maxOffset; x <= maxOffset; x += step) {
      for (let y = -maxOffset; y <= maxOffset; y += step) {
        offsets.push([x, y]);
      }
    }
    offsets.sort(function (left, right) {
      const leftDistance = left[0] * left[0] + left[1] * left[1];
      const rightDistance = right[0] * right[0] + right[1] * right[1];
      if (leftDistance !== rightDistance) return leftDistance - rightDistance;
      if (left[0] !== right[0]) return left[0] - right[0];
      return left[1] - right[1];
    });
    return offsets;
  }

  function networkSelectedLabelPlacement(node, text, centerNode, width, labelBoxes, nodeBoxes, edges, fontWeight) {
    const base = networkLabelPlacement(node, centerNode, width);
    const anchors = [base.anchor];
    ['start', 'middle', 'end'].forEach(function (anchor) {
      if (anchors.indexOf(anchor) === -1) anchors.push(anchor);
    });
    // Bounded 96px grid at 6px resolution, nearest first. Bounds and hard collisions
    // are rejected before edge scoring; returning on a clear candidate is safe because
    // every not-yet-visited candidate is at least as far from the base position.
    const offsets = networkLabelCandidateOffsets(96, 6);
    let bestHardFree = null;
    let bestDegraded = null;
    for (let i = 0; i < offsets.length; i += 1) {
      for (let a = 0; a < anchors.length; a += 1) {
        const position = {
          x: base.x + offsets[i][0],
          y: base.y + offsets[i][1],
          anchor: anchors[a]
        };
        const box = networkLabelBox(text, position, fontWeight);
        if (box.left < 2 || box.top < 2 || box.right > width - 2 || box.bottom > width - 2) continue;
        const score = networkLabelScore(box, labelBoxes, nodeBoxes, edges);
        if (score.hardHits === 0 && score.edgeHits === 0) {
          return { position: position, score: score, degraded: false };
        }
        if (score.hardHits === 0 &&
            (!bestHardFree || score.edgeHits < bestHardFree.score.edgeHits)) {
          bestHardFree = { position: position, score: score, degraded: false };
        }
        if (!bestDegraded || networkScoreIsBetter(score, bestDegraded.score)) {
          bestDegraded = { position: position, score: score, degraded: true };
        }
      }
    }
    if (bestHardFree) return bestHardFree;
    if (bestDegraded) return bestDegraded;
    const labelWidth = networkLabelWidth(text, fontWeight);
    const fallbackPosition = networkClampLabelPosition(base, labelWidth, width);
    const fallbackBox = networkLabelBox(text, fallbackPosition, fontWeight);
    return {
      position: fallbackPosition,
      score: networkLabelScore(fallbackBox, labelBoxes, nodeBoxes, edges),
      degraded: true
    };
  }

  function networkEdgeLabelSegment(edge) {
    return {
      x1: Number(edge.x1),
      y1: Number(edge.y1),
      x2: Number(edge.x2),
      y2: Number(edge.y2)
    };
  }

  function networkEdgeAriaLabel(prepared, edge) {
    const fromNode = prepared.graphNodeMap[String(edge.fromId)];
    const toNode = prepared.graphNodeMap[String(edge.toId)];
    const fromTitle = fromNode && fromNode.title ? String(fromNode.title) : '未命名知识';
    const toTitle = toNode && toNode.title ? String(toNode.title) : '未命名知识';
    return '查看关系：' + fromTitle + ' ↔ ' + toTitle + '，' + relationTypeText(edge);
  }

  function networkSVG(graph, prepared, note, id, width, selection) {
    selection = selection || { nodeId: '', edgeIndex: -1 };
    const selectedNodeId = selection.nodeId ? String(selection.nodeId) : '';
    const edgeHtml = prepared.edges.map(function (edge) {
      const legacy = edge.legacy ? ' network-edge--legacy' : '';
      const selectedEdge = selection.edgeIndex === edge.sourceIndex;
      const selected = selectedEdge ? ' network-edge--selected' : '';
      const incident = selectedNodeId && (
        String(edge.fromId || '') === selectedNodeId ||
        String(edge.toId || '') === selectedNodeId
      );
      const focus = selectedEdge
        ? ''
        : (incident
          ? ' network-edge--incident'
          : (selectedNodeId ? ' network-edge--muted' : ''));
      const hit = '<line class="network-hit"' +
        ' x1="' + edge.x1.toFixed(2) + '" y1="' + edge.y1.toFixed(2) + '"' +
        ' x2="' + edge.x2.toFixed(2) + '" y2="' + edge.y2.toFixed(2) + '"' +
        ' data-action="network-select-edge" data-edge-index="' + edge.sourceIndex + '"' +
        ' data-edge-key="' + esc(edge.pairKey || '') + '"' +
        ' tabindex="0" role="button" aria-label="' +
        esc(networkEdgeAriaLabel(prepared, edge)) + '"></line>';
      return hit +
        '<line class="network-edge' + legacy + focus + selected + '"' +
        ' x1="' + edge.x1.toFixed(2) + '" y1="' + edge.y1.toFixed(2) + '"' +
        ' x2="' + edge.x2.toFixed(2) + '" y2="' + edge.y2.toFixed(2) + '"' +
        ' data-edge-source-index="' + edge.sourceIndex + '"' +
        ' data-edge-id="' + esc(edge.id) + '" aria-hidden="true"></line>';
    }).join('');

    const nodeHtml = prepared.nodes.map(function (node) {
      const nodeId = String(node.id);
      const isCenter = nodeId === id;
      const graphNode = prepared.graphNodeMap[nodeId];
      const domain = getDomain(graphNode ? graphNode.categoryId : '');
      const selectedNode = selection.nodeId === nodeId;
      const cls = 'network-node' + (isCenter ? ' network-node--center' : '') +
        (selectedNode ? ' network-node--selected' : '');
      const halo = isCenter
        ? '<circle class="network-node__halo" cx="' + node.x.toFixed(2) + '" cy="' + node.y.toFixed(2) +
          '" r="' + (node.radius + 5).toFixed(2) + '"></circle>'
        : '';
      const selectionRing = selectedNode
        ? '<circle class="network-node__selection" cx="' + node.x.toFixed(2) + '" cy="' + node.y.toFixed(2) +
          '" r="' + (node.radius + 7).toFixed(2) + '"></circle>'
        : '';
      const style = isCenter
        ? ''
        : ' style="fill:' + esc(domain.softColor) + ';stroke:' + esc(domain.color) + ';"';
      return '<g class="' + cls + '" data-node-id="' + esc(nodeId) + '"' +
        ' data-center="' + (isCenter ? '1' : '0') + '"' +
        ' data-distance="' + esc(node.distance === undefined || node.distance === null ? '' : node.distance) + '"' +
        ' data-action="network-select-node" tabindex="0" role="button"' +
        ' aria-label="选择节点：' + esc(graphNode && graphNode.title ? graphNode.title : node.title || '未命名知识') + '"' +
        ' aria-pressed="' + (selectedNode ? 'true' : 'false') + '">' +
        halo +
        selectionRing +
        '<circle class="network-node__circle" cx="' + node.x.toFixed(2) + '" cy="' + node.y.toFixed(2) +
        '" r="' + node.radius.toFixed(2) + '"' + style + '></circle>' +
        '</g>';
    }).join('');

    const labelRecords = prepared.nodes.map(function (node) {
      const nodeId = String(node.id);
      const isCenter = nodeId === id;
      const selectedNode = selection.nodeId === nodeId;
      if (!isCenter && node.labelVisible !== true && !selectedNode) return '';
      const label = isCenter
        ? networkShortTitle(note.title, 12)
        : (node.labelText
          ? String(node.labelText)
          : networkShortTitle(node.title, 8));
      return {
        node: node,
        isCenter: isCenter,
        selectedNode: selectedNode,
        label: label,
        hidden: !isCenter && node.labelVisible !== true,
        weight: isCenter || selectedNode ? 700 : 600,
        pos: networkLabelPlacement(node, prepared.centerNode, width)
      };
    }).filter(function (record) { return record && typeof record === 'object'; });
    const labelBoxes = labelRecords.map(function (record) {
      return networkLabelBox(record.label, record.pos, record.weight);
    });
    const nodeBoxes = prepared.nodes.map(function (node) {
      const nodeId = String(node.id);
      const strokeHalf = nodeId === selectedNodeId
        ? 1.5
        : (nodeId === String(id) ? 1.25 : 1);
      return {
        left: node.x - node.radius - strokeHalf,
        right: node.x + node.radius + strokeHalf,
        top: node.y - node.radius - strokeHalf,
        bottom: node.y + node.radius + strokeHalf
      };
    });
    const edgeSegments = prepared.edges.map(networkEdgeLabelSegment);
    let labelDegraded = false;
    let selectedLabelEdgeHits = 0;
    const labelHtml = labelRecords.map(function (record, index) {
      let pos = record.pos;
      let labelLayout = null;
      if (record.selectedNode && !record.isCenter) {
        const otherLabelBoxes = labelBoxes.filter(function (box, boxIndex) {
          return boxIndex !== index;
        });
        labelLayout = networkSelectedLabelPlacement(
          record.node,
          record.label,
          prepared.centerNode,
          width,
          otherLabelBoxes,
          nodeBoxes,
          edgeSegments,
          record.weight
        );
        pos = labelLayout.position;
        if (labelLayout.degraded) labelDegraded = true;
        selectedLabelEdgeHits = labelLayout.score.edgeHits;
      }
      const layoutState = labelLayout
        ? (labelLayout.degraded ? 'degraded' : (labelLayout.score.edgeHits > 0 ? 'edge' : 'clear'))
        : '';
      const labelWidth = networkLabelWidth(record.label, record.weight);
      return '<text class="network-node__label' + (record.isCenter ? ' network-node__label--center' : '') +
        (record.selectedNode ? ' network-node__label--selected' : '') +
        (labelLayout && labelLayout.degraded ? ' network-node__label--degraded' : '') + '"' +
        ' x="' + pos.x.toFixed(2) + '" y="' + pos.y.toFixed(2) + '"' +
        ' text-anchor="' + pos.anchor + '"' +
        ' data-label-width="' + labelWidth.toFixed(2) + '"' +
        (layoutState
          ? ' data-label-layout="' + layoutState + '"' +
            ' data-label-hard-hits="' + labelLayout.score.hardHits + '"' +
            ' data-label-edge-hits="' + labelLayout.score.edgeHits + '"'
          : '') +
        '>' + esc(record.label) + '</text>';
    }).join('');

    const summary = '以' + (note.title || '未命名知识') + '为中心的关联图谱，显示 ' +
      prepared.nodes.length + ' 个节点、' + prepared.edges.length + ' 条关系。';
    return {
      html: '<svg class="network-svg" viewBox="0 0 ' + width + ' ' + width + '"' +
        ' width="100%" height="100%" preserveAspectRatio="xMidYMid meet"' +
        ' role="group" aria-label="' + esc(summary) + '">' +
        '<title>' + esc(summary) + '</title>' +
        '<desc>仅展示已确认及历史确认关系；待确认和已拒绝关系不会进入图谱。</desc>' +
        '<g class="network-layer network-edges">' + edgeHtml + '</g>' +
        '<g class="network-layer network-nodes">' + nodeHtml + '</g>' +
        '<g class="network-layer network-labels">' + labelHtml + '</g>' +
        '</svg>',
      labelDegraded: labelDegraded,
      selectedLabelEdgeHits: selectedLabelEdgeHits
    };
  }

  function networkBuildPage(view, width) {
    try {
      return networkBuildPageUnsafe(view, width);
    } catch (e) {
      return { ok: false, html: networkBuildErrorPage() };
    }
  }

  function networkBuildPageUnsafe(view, width) {
    const layoutResult = networkBuildLayoutData(view.graph, width);
    if (layoutResult.error) {
      return {
        ok: false,
        html: renderNetworkStatePage(
          layoutResult.error,
          '当前图谱布局结果无效，未绘制图谱，也未修改任何数据。'
        )
      };
    }
    if (layoutResult.capacity) {
      const capacityReason = layoutResult.layout && layoutResult.layout.capacityReason;
      return {
        ok: false,
        html: renderNetworkStatePage(
          '图谱容量不足',
          networkCapacityMessage(capacityReason) + '未绘制图谱，未删除任何节点或关系。'
        )
      };
    }
    const layout = layoutResult.layout;
    const prepared = networkPrepareRender(view.graph, layout, view.id, width);
    if (prepared.error) {
      return {
        ok: false,
        html: renderNetworkStatePage(
          prepared.error,
          '当前图谱数据不完整，未绘制图谱，也未修改任何数据。'
        )
      };
    }

    const selection = networkResolveSelection(prepared, view.id);
    const notices = networkBuildNotices(view.graph, prepared);
    const svgResult = networkSVG(view.graph, prepared, view.note, view.id, width, selection);
    const svg = svgResult.html;
    if (svgResult.labelDegraded) {
      notices.top.push({
        kind: 'warn',
        text: '选中节点标签空间不足，已采用最小碰撞位置；完整标题见下方节点信息。'
      });
    }
    const infoHtml = networkInfoStackHTML(view, prepared, selection);
    const statsText = '节点 ' + prepared.nodes.length + ' · 关系 ' + prepared.edges.length;

    return {
      ok: true,
      html: '<div class="pkm-page" id="view-network">' +
        pageHeader('关联图谱', { back: true }) +
        '<div class="page-content network-page">' +
        '<div class="network-shell-card card">' +
        '<div class="network-shell-kicker">当前知识</div>' +
        '<div class="network-shell-title">' + esc(view.note.title || '未命名知识') + '</div>' +
        '<div class="network-shell-desc">' + esc(networkScopeText()) + '</div>' +
        '<div class="network-shell-stats">' + esc(statsText) + '</div>' +
        '</div>' +
        networkScopeHTML() +
        networkNoticeListHTML(notices.top) +
        '<div class="network-help-hint" role="note">点击节点查看信息并聚焦其关系边；点击关系边查看关系类型和说明。</div>' +
        '<div class="network-stage" id="network-stage">' + svg + '</div>' +
        infoHtml +
        networkNoticeListHTML(notices.bottom) +
        '</div></div>'
    };
  }

  function renderNetwork() {
    const id = state.params && state.params.id ? String(state.params.id) : '';
    if (!id) {
      return renderNetworkStatePage(
        '缺少知识 ID',
        '无法确定要以哪条知识为中心，请从知识详情重新进入。'
      );
    }

    const moduleIssue = networkModuleIssue();
    if (moduleIssue) {
      return renderNetworkStatePage(
        '图谱模块不可用',
        moduleIssue + '当前仅能使用知识详情和关系列表。'
      );
    }

    const loaded = networkReadSnapshot();
    if (loaded.error) {
      return renderNetworkStatePage(
        '图谱数据读取失败',
        '读取当前知识时发生异常，图谱暂时无法打开。'
      );
    }
    const snapshot = loaded.snapshot;
    let note = null;
    for (let i = 0; i < snapshot.notes.length; i += 1) {
      const candidate = snapshot.notes[i];
      if (candidate && candidate.id !== undefined && candidate.id !== null &&
          String(candidate.id) === id) {
        note = candidate;
        break;
      }
    }
    if (!note) {
      return renderNetworkStatePage(
        '当前知识不存在',
        '这条知识可能已被删除，图谱无法打开。'
      );
    }

    networkEnsureScope(id);
    const built = networkBuildGraphData(id, snapshot);
    if (built.error) {
      return renderNetworkStatePage(
        built.error,
        '当前知识图谱无法安全构建，未绘制图谱，也未修改任何数据。'
      );
    }
    const graph = built.graph;
    const view = { id: id, graph: graph, note: note };
    const width = networkContentWidth();
    const rendered = networkBuildPage(view, width);
    if (!rendered.ok) return rendered.html;
    networkView = { id: id, graph: graph, note: note, width: width };
    return rendered.html;
  }

  function rateNoteStatus(rating) {
    const id = state.params && state.params.id;
    const note = id ? getNote(id) : null;
    if (!note) return;
    const nextDate = addDays(todayKey(), RATING_DAYS[rating] || 1);
    const now = new Date().toISOString();
    updateNoteFields(note.id, {
      reviewStatus: rating,
      reviewDate: nextDate,
      lastReviewedAt: now,
      updatedAt: now,
      reviewCount: Number(note.reviewCount || 0) + 1
    });
    state.detail.reviewOpen = false;
    state.detail.customOpen = false;
    render();
    toast('已安排下次复习');
  }

  // ---------------- 备份 ----------------
  function renderBackup() {
    const notes = allNotes();
    const records = listRecords();
    const briefRecords = listBriefRecords();
    const qaRecords = listQaRecords();
    const learning = listLearning();
    const settings = getSettings();
    const dailyQuizDays = Object.keys(listDailyQuizRecords()).length;
    const lastExport = settings.lastExportAt ? formatDateTime(settings.lastExportAt) : '尚未导出';
    const helpOpen = state.backup.helpOpen;
    return '<div class="pkm-page" id="view-backup">' +
      pageHeader('数据备份与恢复', { back: true }) +
      '<div class="page-content backup-page">' +
      '<div class="backup-hero"><div class="backup-hero__eyebrow">本地 JSON 备份</div>' +
      '<div class="backup-hero__title">把长期积累，安全地留住。</div>' +
      '<div class="backup-hero__desc">知识、标签、学习与复习记录、每日选择题记录可以打包为一个 JSON 文件，保存在你的设备上。导入兼容旧微信小程序备份格式。</div>' +
      '<div class="backup-hero__actions">' +
      '<button class="backup-hero__primary" data-action="export-data">导出 JSON 备份</button>' +
      '<button class="backup-hero__secondary" data-action="choose-import">导入 JSON</button></div></div>' +
      '<div class="backup-tip"><div class="backup-tip__icon">✓</div><div class="backup-tip__body">' +
      '<div class="backup-tip__title">数据只保存在你的浏览器</div>' +
      '<div class="backup-tip__desc">本网页版没有后端，换设备或清浏览器缓存前请先导出备份。导入时会按当前文件整体覆盖本地主数据；备份包含每日选择题记录时也会一并恢复。</div></div></div>' +
      '<div class="section-head backup-list-head"><div><div class="section-title">当前本地数据</div><div class="section-subtitle">最近导出时间：' + esc(lastExport) + '</div></div></div>' +
      '<div class="backup-item card"><div class="backup-item__head"><div class="backup-item__icon">JSON</div>' +
      '<div class="backup-item__meta"><div class="backup-item__date">' + notes.length + ' 条知识 · ' + records.length + ' 条答题记录</div>' +
      '<div class="backup-item__sub">' + briefRecords.length + ' 条精简复习记录 · ' + qaRecords.length + ' 条训练记录 · ' + learning.length + ' 条学习时长记录</div>' +
      '<div class="backup-item__sub">每日选择题记录 ' + dailyQuizDays + ' 天</div>' +
      '<div class="backup-item__sub">导出格式：PKM JSON v1（含 data.notes / data.review_records / data.brief_review_records / data.qa_records / data.learning_records / web.dailyQuizRecords）</div></div></div></div>' +
      '<input class="import-file-hidden" id="import-file" type="file" accept=".json,.jsonl,.ndjson,.txt,application/json">' +
      '<div class="card help-card"><div class="help-card__head" data-action="toggle-backup-help">' +
      '<div class="help-card__title">备份与恢复说明</div><div class="help-card__toggle">' + (helpOpen ? '收起' : '展开') + '</div></div>' +
      (helpOpen ? '<div class="help-card__body">' +
      '<div class="help-step"><span class="help-step__num">1</span><span>导出文件包含知识、答题记录、学习时长记录和每日选择题记录，不包含任何账号隐私信息。</span></div>' +
      '<div class="help-step"><span class="help-step__num">2</span><span>导入会整体替换当前浏览器中的主数据；如果备份包含每日选择题记录，也会一并恢复。建议先导出一次作为安全备份。</span></div>' +
      '<div class="help-step"><span class="help-step__num">3</span><span>支持标准 JSON、JSON 数组、每行一条 JSON（NDJSON）以及旧微信小程序备份（data.notes / data.review_records）。</span></div>' +
      '<div class="help-step"><span class="help-step__num">4</span><span>换设备时：在新设备打开本网页，导入之前导出的 JSON 文件即可恢复。</span></div>' +
      '</div>' : '') + '</div>' +
      '<button class="danger-btn" data-action="reset-local" style="width:100%;margin-top:16px;">清空本地数据</button>' +
      '<div class="backup-footer">数据安全优先 · 全部处理在本机浏览器完成</div>' +
      '</div></div>';
  }
  function exportData() {
    const json = exportJSON();
    const blob = new Blob([json], { type: 'application/json' });
    const url = URL.createObjectURL(blob);
    const a = document.createElement('a');
    a.href = url;
    a.download = 'pkm-backup-' + todayKey() + '.json';
    document.body.appendChild(a);
    a.click();
    document.body.removeChild(a);
    setTimeout(function () { URL.revokeObjectURL(url); }, 1000);
    saveSettings({ lastExportAt: new Date().toISOString() });
    render({ keepScroll: true });
    toast('备份文件已生成');
  }
  function handleImportFile(event) {
    const file = event.target.files && event.target.files[0];
    if (!file) return;
    const reader = new FileReader();
    reader.onload = function () {
      try {
        const res = importJSON(String(reader.result || ''));
        if (!res.notes && !res.records && !res.briefRecords && !res.qaRecords && !res.learning && !res.relations && !res.dailyQuizRecords) {
          alert('文件已解析，但未识别到知识或答题记录。\n请确认文件为 PKM 备份/导出，或「每行一条 JSON」的笔记导出文件。');
        } else {
          alert('导入成功：' + res.notes + ' 条知识、' + res.records + ' 条答题记录' +
            (res.briefRecords ? '、' + res.briefRecords + ' 条精简复习记录' : '') +
            (res.qaRecords ? '、' + res.qaRecords + ' 条训练记录' : '') +
            (res.learning ? '、' + res.learning + ' 条学习记录' : '') +
            (res.dailyQuizRecords ? '、' + res.dailyQuizRecords + ' 天每日选择题记录' : '') +
            (res.ambiguousRecordRefs ? '；另有 ' + res.ambiguousRecordRefs + ' 条答题记录的 noteId 因冲突待核验' : '') +
            (res.ambiguousDailyRecordRefs ? '；另有 ' + res.ambiguousDailyRecordRefs + ' 天每日选择题主记录的 noteId 因冲突待核验' : '') +
            (res.ambiguousDailyQuestionRefs ? '；另有 ' + res.ambiguousDailyQuestionRefs + ' 道每日选择题快照的 noteId 因冲突待核验' : ''));
        }
        event.target.value = '';
        render({ keepScroll: true });
      } catch (e) {
        alert('导入失败：' + (e && e.message) + '\n\n支持格式：PKM 备份 JSON、笔记 JSON 数组、每行一条 JSON（NDJSON）。');
      }
    };
    reader.readAsText(file);
  }

  // ---------------- 使用说明 ----------------
  function renderHelp() {
    const openFaq = state.help.openFaq;
    const faqs = [
      { q: '数据保存在哪里？', a: '网页版没有云端服务器，所有数据保存在当前浏览器的 localStorage 中。换设备或清缓存会丢失数据，请定期到「我的 → 数据备份与恢复」导出 JSON。' },
      { q: '如何从微信小程序迁移数据？', a: '在「数据备份与恢复」页面导入旧小程序导出的 JSON 备份即可，支持 data.notes / data.review_records / data.learning_records。' },
      { q: '七维模型是什么？', a: '七维把每条知识拆成：知（是什么）、因（为什么）、理（如何运行）、联（与哪些知识有关）、证（局限与反例）、用（如何应用）、思（我的总结）。每个维度都可以独立补充。' },
      { q: '复习是怎么安排的？', a: '答对后进入「需要巩固」7 天后再复习；答错进入「未掌握」1 天后再复习；已掌握的知识再次答对则 30 天后再复习。' }
    ];
    return '<div class="pkm-page" id="view-help">' +
      pageHeader('使用说明', { back: true }) +
      '<div class="page-content help-page">' +
      '<div class="help-hero"><div class="help-hero__badge">PKM · 七维知识管理</div>' +
      '<div class="help-hero__title">输入 → 理解 → 连接<br>→ 应用 → 复习</div>' +
      '<div class="help-hero__desc">不是收藏更多，而是让每一条知识都能被找回、被使用、被验证。</div></div>' +
      '<div class="section-head help-section-head"><div><div class="section-title">七维模型</div><div class="section-subtitle">每个维度都可以独立补充</div></div></div>' +
      DIMENSION_GROUPS.map(function (g) {
        return '<div class="model-group card"><div class="model-group__head"><div class="model-group__title">' + esc(g.label) + '</div><div class="model-group__desc">' + esc(g.desc) + '</div></div>' +
          '<div class="model-items">' + DIMENSIONS.filter(function (d) { return d.group === g.key; }).map(function (d) {
            return '<div class="model-item"><div class="model-item__label" style="background:' + d.softColor + ';color:' + d.color + ';">' + esc(d.label) + '</div>' +
              '<div class="model-item__body"><div class="model-item__name">' + esc(d.name) + '</div><div class="model-item__hint">' + esc(d.hint) + '</div></div></div>';
          }).join('') + '</div></div>';
      }).join('') +
      '<div class="section-head help-section-head"><div><div class="section-title">常见问题</div><div class="section-subtitle">点击展开</div></div></div>' +
      '<div class="faq-card card">' + faqs.map(function (f, i) {
        return '<div class="faq-item" data-action="toggle-faq" data-index="' + i + '">' +
          '<div class="faq-item__head"><div class="faq-item__q">' + esc(f.q) + '</div>' +
          '<div class="faq-item__icon' + (openFaq === i ? ' is-open' : '') + '">+</div></div>' +
          (openFaq === i ? '<div class="faq-item__a">' + esc(f.a) + '</div>' : '') + '</div>';
      }).join('') + '</div>' +
      '<div class="card privacy-card"><div class="privacy-card__title">数据与隐私</div>' +
      '<div class="privacy-row"><span class="privacy-row__dot"></span><span>所有数据只保存在你当前设备的浏览器中，不会上传到任何服务器。</span></div>' +
      '<div class="privacy-row"><span class="privacy-row__dot"></span><span>无需登录，也没有账号或 OpenID。</span></div>' +
      '<div class="privacy-row"><span class="privacy-row__dot"></span><span>请定期导出 JSON 备份，避免清缓存或换设备后丢失。</span></div></div>' +
      '<div class="help-footer">个人知识管理系统 PKM · 网页版</div>' +
      '</div></div>';
  }

  // ---------------- 计时器 ----------------
  function syncTimer() {
    if (state.learning.timerRunning) {
      if (!timerInterval) timerInterval = setInterval(updateTimerDisplay, 500);
      updateTimerDisplay();
    } else if (timerInterval) {
      clearInterval(timerInterval);
      timerInterval = null;
    }
  }
  function updateTimerDisplay() {
    if (!state.learning.timerRunning) return;
    const text = formatTimer(Math.floor((Date.now() - state.learning.timerStart) / 1000));
    state.learning.timerText = text;
    const el = document.getElementById('timer-display');
    if (el) el.textContent = text;
  }

  // ---------------- 豆包训练复制 ----------------
  function showManualCopy(text) {
    state.manualCopy.open = true;
    state.manualCopy.text = String(text || '');
    render({ keepScroll: true });
    toast('自动复制失败，请手动复制');
  }
  function manualCopySheetHTML() {
    if (!state.manualCopy.open) return '';
    return '<div class="sheet-mask" data-mask="manual-copy"><div class="sheet manual-copy-sheet">' +
      '<div class="sheet-handle"></div>' +
      '<div class="sheet-head"><div><div class="sheet-title">手动复制训练内容</div>' +
      '<div class="sheet-subtitle">浏览器未能自动复制，请手动选择并复制下方内容</div></div>' +
      '<div class="sheet-close" data-action="close-manual-copy">×</div></div>' +
      '<div class="manual-copy-body">' +
      '<div class="manual-copy-hint">点击“选中全部”，再按 Ctrl+C 或长按复制。</div>' +
      '<textarea class="manual-copy-textarea" id="manual-copy-text" readonly wrap="soft" spellcheck="false" aria-label="豆包主观问答训练内容">' + esc(state.manualCopy.text) + '</textarea>' +
      '</div>' +
      '<div class="sheet-actions manual-copy-actions">' +
      '<button type="button" class="ghost-btn" data-action="close-manual-copy">关闭</button>' +
      '<button type="button" class="primary-btn" data-action="select-manual-copy">选中全部</button>' +
      '</div>' +
      '<div class="safe-spacer"></div></div></div>';
  }
  function copyText(text, successMsg) {
    const fallback = function () {
      let ta = null;
      let ok = false;
      try {
        ta = document.createElement('textarea');
        ta.value = text;
        ta.setAttribute && ta.setAttribute('readonly', 'readonly');
        ta.style.position = 'fixed';
        ta.style.opacity = '0';
        document.body.appendChild(ta);
        ta.select();
        ok = document.execCommand ? document.execCommand('copy') : false;
      } catch (e) {
        ok = false;
      }
      try {
        if (ta && ta.parentNode) ta.parentNode.removeChild(ta);
      } catch (e) {}
      if (ok) toast(successMsg);
      else showManualCopy(text);
    };
    if (typeof navigator !== 'undefined' && navigator.clipboard && navigator.clipboard.writeText) {
      try {
        const pending = navigator.clipboard.writeText(text);
        if (pending && typeof pending.then === 'function') {
          pending.then(function () { toast(successMsg); }, fallback);
          return;
        }
        fallback();
      } catch (e) {
        fallback();
      }
    } else {
      fallback();
    }
  }

  function copyDoubao(mode, noteOverride) {
    const id = state.params && state.params.id;
    const note = noteOverride || (id ? getNote(id) : null);
    if (!note) {
      if (state.route === 'review') {
        state.review.doubaoPickerOpen = true;
        render({ keepScroll: true });
        return;
      }
      toast('知识不存在');
      return;
    }
    if (mode === 'quick' && !hasBriefContent(note.brief)) {
      toast('还没有精简知识，请先创建');
      return;
    }
    if (typeof PKMDoubao === 'undefined') { toast('豆包训练内容生成失败'); return; }
    const text = PKMDoubao.buildDoubaoPrompt(mode, note);
    copyText(text, mode === 'quick' ? '已复制快速训练内容，去豆包 App 粘贴' : '已复制深度训练内容，去豆包 App 粘贴');
  }

  function saveQaForm() {
    const editing = state.qa.editingId ? getQaRecord(state.qa.editingId) : null;
    const noteId = qaField('qa-note-select');
    const note = noteId ? getNote(noteId) : null;
    if (!note && !editing) { toast('请选择关联知识'); return; }
    const mode = qaField('qa-mode-select') === 'quick' ? 'quick' : 'deep';
    if (mode === 'quick' && note && !hasBriefContent(note.brief)) {
      toast('该知识没有精简知识，请选择完整版深度训练');
      return;
    }
    const dims = [];
    Array.from(app.querySelectorAll('[data-qa-dim]')).forEach(function (el) {
      if (el.checked && QA_DIMENSION_KEYS.indexOf(el.dataset.qaDim) > -1) dims.push(el.dataset.qaDim);
    });
    const trainedRaw = qaField('qa-trained-at');
    let trainedAt = trainedRaw ? new Date(trainedRaw) : new Date();
    if (isNaN(trainedAt.getTime())) trainedAt = new Date();
    const patch = {
      noteId: noteId || (editing && editing.noteId) || '',
      title: note ? (note.title || '未命名知识') : ((editing && editing.title) || '未命名知识'),
      mode: mode,
      trainedAt: trainedAt.toISOString(),
      dimensions: dims,
      mastered: qaField('qa-mastered').trim(),
      weak: qaField('qa-weak').trim(),
      summary: qaField('qa-summary').trim(),
      nextSteps: qaField('qa-next').trim(),
      reflection: qaField('qa-reflection').trim()
    };
    if (editing) {
      updateQaRecord(editing.id, patch);
      toast('训练记录已更新');
    } else {
      addQaRecord(patch);
      toast('训练记录已保存');
    }
    state.qa.formOpen = false;
    state.qa.editingId = '';
    state.qa.formNoteId = '';
    render();
  }

  // ---------------- 事件处理 ----------------
  function handleAction(action, el) {
    switch (action) {
      case 'back': back(); return;
      case 'close-manual-copy':
        state.manualCopy.open = false;
        render({ keepScroll: true });
        return;
      case 'select-manual-copy': {
        const textarea = document.getElementById('manual-copy-text');
        if (textarea) {
          textarea.focus();
          if (textarea.select) textarea.select();
          if (textarea.setSelectionRange) {
            try { textarea.setSelectionRange(0, textarea.value.length); } catch (e) {}
          }
        }
        return;
      }
      case 'go-tab': goTab(el.dataset.tab); return;
      case 'go-library-tab': goTab('library'); return;
      case 'open-review':
        goTab('review');
        return;
      case 'open-brief-review':
        state.briefReview.tab = 'review';
        state.briefReview.index = 0;
        goSub('brief-review', {});
        return;
      case 'brief-review-tab':
        state.briefReview.tab = el.dataset.tab === 'history' ? 'history' : 'review';
        render();
        return;
      case 'brief-review-mark': {
        const notes = briefReviewNotes();
        const index = Math.max(0, Math.min(Number(state.briefReview.index) || 0, notes.length - 1));
        const note = notes[index];
        const rating = el.dataset.rating;
        if (!note || !BRIEF_RATINGS.some(function (r) { return r.value === rating; })) return;
        addBriefRecord({
          noteId: note.id,
          title: note.title || '未命名知识',
          domainName: getDomain(note.categoryId).name,
          rating: rating
        });
        state.briefReview.index = index + 1;
        toast('已记录：' + briefRatingLabel(rating));
        render();
        return;
      }
      case 'brief-review-restart':
        state.briefReview.index = 0;
        render();
        return;
      case 'open-qa-records':
        state.qa.filterNoteId = '';
        state.qa.formOpen = false;
        state.qa.editingId = '';
        state.qa.formNoteId = '';
        goSub('qa-records', {});
        return;
      case 'open-pending-relations':
        goSub('pending-relations', {});
        return;
      case 'qa-open-note': {
        const id = el.dataset.id || '';
        state.qa.filterNoteId = id;
        state.qa.formOpen = false;
        state.qa.editingId = '';
        state.qa.formNoteId = '';
        if (state.route === 'qa-records') render();
        else goSub('qa-records', { noteId: id });
        return;
      }
      case 'qa-new': {
        if (!allNotes().length) { toast('请先创建知识'); return; }
        const id = el.dataset.id || state.qa.filterNoteId || '';
        state.qa.filterNoteId = id;
        state.qa.formOpen = true;
        state.qa.editingId = '';
        state.qa.formNoteId = id;
        if (state.route === 'qa-records') render();
        else goSub('qa-records', { noteId: id });
        return;
      }
      case 'qa-edit': {
        const record = getQaRecord(el.dataset.id);
        if (!record) return;
        state.qa.formOpen = true;
        state.qa.editingId = record.id;
        state.qa.formNoteId = record.noteId || '';
        render();
        return;
      }
      case 'qa-delete': {
        const id = el.dataset.id;
        if (!id) return;
        if (!confirm('确认删除这条训练记录？删除后不可恢复。')) return;
        deleteQaRecord(id);
        if (state.qa.editingId === id) {
          state.qa.formOpen = false;
          state.qa.editingId = '';
        }
        render();
        toast('训练记录已删除');
        return;
      }
      case 'qa-close':
        state.qa.formOpen = false;
        state.qa.editingId = '';
        state.qa.formNoteId = '';
        render();
        return;
      case 'qa-save':
        saveQaForm();
        return;
      case 'open-backup': goSub('backup', {}); return;
      case 'open-help': goSub('help', {}); return;
      case 'new-note': openEditor(null); return;
      case 'about':
        alert('李鹏飞知识管理 PKM · 网页版 V1.0.0\n本地浏览器存储 · 无需登录 · 支持 JSON 导入导出');
        return;
      case 'home-domain':
        state.library.q = ''; state.library.tag = ''; state.library.sort = 'newest';
        state.library.domainId = el.dataset.id || '';
        goTab('library');
        return;
      case 'clear-home-search':
        state.home.q = '';
        state.learning.selectedDate = state.learning.selectedDate || todayKey();
        render({ focusId: 'home-search' });
        return;
      case 'lib-domain':
        state.library.domainId = el.dataset.id || '';
        state.library.filterOpen = false;
        render();
        return;
      case 'clear-lib-search':
        state.library.q = '';
        render({ focusId: 'lib-search' });
        return;
      case 'clear-library-filters':
        state.library.q = ''; state.library.domainId = ''; state.library.tag = '';
        render({ focusId: 'lib-search' });
        return;
      case 'open-filter':
        state.library.filterOpen = true; render(); return;
      case 'close-filter':
        state.library.filterOpen = false; render(); return;
      case 'reset-filter':
        state.library.tag = ''; state.library.filterOpen = false; render(); return;
      case 'pick-tag':
        state.library.tag = el.dataset.tag || '';
        state.library.filterOpen = false;
        render();
        return;
      case 'clear-lib-tag':
        state.library.tag = ''; render(); return;
      case 'cycle-sort': {
        const idx = SORTS.findIndex(function (s) { return s.value === state.library.sort; });
        state.library.sort = SORTS[(idx + 1) % SORTS.length].value;
        render({ keepScroll: true });
        return;
      }
      case 'profile-menu': {
        const key = el.dataset.key;
        if (key === 'review') goTab('review');
        else if (key === 'backup') goSub('backup', {});
        else if (key === 'help') goSub('help', {});
        else if (key === 'ai') alert('AI 能力暂未接入（网页版暂不提供）');
        return;
      }
      case 'start-practice': startPractice(); return;
      case 'start-priority-review': startPriorityReview(el.dataset.id); return;
      case 'start-daily-quiz': startDailyQuiz(); return;
      case 'daily-quiz-option':
        chooseDailyOption(el.dataset.key, el.dataset.text);
        return;
      case 'daily-quiz-submit': submitDailyAnswer(); return;
      case 'daily-quiz-next': dailyQuizNext(); return;
      case 'review-tab':
        if (state.review.tab !== (el.dataset.tab || 'today')) state.review.openWrongId = '';
        state.review.tab = el.dataset.tab || 'today';
        render();
        return;
      case 'review-domain':
        state.review.domainId = el.dataset.id || '';
        state.review.openWrongId = '';
        render();
        return;
      case 'open-settings':
        state.review.settingsOpen = true; render(); return;
      case 'close-settings':
        state.review.settingsOpen = false; render(); return;
      case 'set-daily-count':
        saveSettings({ dailyCount: Number(el.dataset.count) || DEFAULT_DAILY_COUNT });
        state.review.settingsOpen = false;
        render();
        toast('已设置，次日生效');
        return;
      case 'open-quiz':
        openReviewItem(state.review.tab, Number(el.dataset.index));
        return;
      case 'wrong-status':
        setWrongBookStatus(el.dataset.status);
        return;
      case 'wrong-card-toggle':
        toggleWrongBookCard(el.dataset.id);
        return;
      case 'wrong-retry-entry':
        startWrongRetryFromEntry(el.dataset.id);
        return;
      case 'choose-option':
        if (state.answer) chooseAnswer(el.dataset.key, el.dataset.text);
        return;
      case 'answer-next': answerNext(); return;
      case 'answer-back': back(); return;
      case 'wrong-retry-resume': {
        const active = WrongRetry.getActiveSession();
        if (active) showWrongRetrySession(active.id, true);
        else toast('没有进行中的错题重练');
        return;
      }
      case 'wrong-retry-history':
        openWrongRetryHistory(true);
        return;
      case 'wrong-retry-open':
        showWrongRetrySession(el.dataset.id, false);
        return;
      case 'wrong-retry-option':
        chooseWrongRetryOption(el.dataset.key, el.dataset.text);
        return;
      case 'wrong-retry-next':
        wrongRetryNext();
        return;
      case 'wrong-retry-abandon':
        abandonWrongRetry();
        return;
      case 'wrong-retry-history-list':
      case 'wrong-retry-history-all':
        openWrongRetryHistory(false);
        return;
      case 'wrong-retry-practice-item':
        startWrongRetryFromItem(el.dataset.sessionId, el.dataset.itemId);
        return;
      case 'wrong-retry-practice-resolved':
        startWrongRetryFromResolved();
        return;
      case 'toggle-review-list':
        if (state.answer) { state.answer.reviewOpen = state.answer.reviewOpen === false; render({ keepScroll: true }); }
        return;
      case 'timer-start':
        if (!state.learning.timerRunning) {
          state.learning.timerRunning = true;
          state.learning.timerStart = Date.now();
          render({ keepScroll: true });
        }
        return;
      case 'timer-stop': {
        if (!state.learning.timerRunning) return;
        const seconds = Math.floor((Date.now() - state.learning.timerStart) / 1000);
        const minutes = Math.max(1, Math.round(seconds / 60));
        addLearning({ minutes: minutes, date: todayKey(), source: 'timer' });
        state.learning.timerRunning = false;
        state.learning.timerStart = 0;
        state.learning.timerText = '00:00';
        render({ keepScroll: true });
        toast('已记录 ' + minutes + ' 分钟');
        return;
      }
      case 'open-log':
        state.learning.logOpen = true;
        state.learning.logDate = todayKey();
        render();
        return;
      case 'close-log':
        state.learning.logOpen = false; render(); return;
      case 'pick-log-minutes':
        state.learning.logMinutes = Number(el.dataset.minutes) || 30;
        render();
        return;
      case 'save-log': {
        const minutes = Math.max(1, Math.round(Number(state.learning.logMinutes) || 0));
        const date = state.learning.logDate || todayKey();
        addLearning({ minutes: minutes, date: date, source: 'manual' });
        state.learning.logOpen = false;
        state.learning.selectedDate = date;
        render({ keepScroll: true });
        toast('已记录 ' + minutes + ' 分钟');
        return;
      }
      case 'change-month':
        state.learning.monthShift += Number(el.dataset.delta) || 0;
        render({ keepScroll: true });
        return;
      case 'pick-date':
        state.learning.selectedDate = el.dataset.date;
        render({ keepScroll: true });
        return;
      case 'network-set-depth': {
        const depth = networkNormalizeDepth(el.dataset && el.dataset.depth);
        if (state.network.depth === depth) return;
        state.network.depth = depth;
        render({ keepScroll: true, focusId: 'network-depth-' + depth });
        return;
      }
      case 'network-select-node': {
        const nodeId = el.dataset && el.dataset.nodeId ? String(el.dataset.nodeId) : '';
        if (!nodeId) return;
        if (state.network.selectedNodeId === nodeId && state.network.selectedEdgeIndex < 0) return;
        state.network.selectedNodeId = nodeId;
        state.network.selectedEdgeIndex = -1;
        state.network.selectedEdgeKey = '';
        render({ keepScroll: true });
        networkFocusCurrentSelection();
        return;
      }
      case 'network-select-edge': {
        const edgeIndex = Number(el.dataset && el.dataset.edgeIndex);
        const edgeKey = el.dataset && el.dataset.edgeKey ? String(el.dataset.edgeKey) : '';
        if (!Number.isInteger(edgeIndex) || edgeIndex < 0) return;
        if (state.network.selectedEdgeIndex === edgeIndex &&
            (!edgeKey || state.network.selectedEdgeKey === edgeKey)) return;
        state.network.selectedEdgeIndex = edgeIndex;
        state.network.selectedEdgeKey = edgeKey;
        render({ keepScroll: true });
        networkFocusCurrentSelection();
        return;
      }
      case 'open-network': {
        const networkId = el.dataset && el.dataset.id ? String(el.dataset.id) : '';
        goSub('network', networkId ? { id: networkId } : {});
        return;
      }
      case 'open-note':
        state.detail.viewMode = 'full';
        state.detail.briefEditorOpen = false;
        state.relation.editorOpen = false;
        state.relation.editingOtherId = '';
        goSub('note-detail', { id: el.dataset.id });
        return;
      case 'edit-note':
        openEditor((state.params && state.params.id) || (state.edit && state.edit.id));
        return;
      case 'save-draft': saveEditor('draft'); return;
      case 'save-published': saveEditor('published'); return;
      case 'add-tag': addTag(document.getElementById('edit-tag-input') ? document.getElementById('edit-tag-input').value : ''); return;
      case 'add-tag-suggestion': addTag(el.dataset.tag); return;
      case 'remove-tag': {
        collectEditForm();
        state.edit.tags = (state.edit.tags || []).filter(function (t) { return t !== el.dataset.tag; });
        render({ keepScroll: true });
        return;
      }
      case 'open-note-more':
        state.detail.moreOpen = true; render(); return;
      case 'close-note-more':
        state.detail.moreOpen = false; render(); return;
      case 'open-brief-editor':
        state.detail.briefEditorOpen = true;
        render();
        return;
      case 'close-brief-editor':
        state.detail.briefEditorOpen = false;
        render();
        return;
      case 'save-brief': {
        const id = state.params && state.params.id;
        if (!id) return;
        const brief = {};
        const els = app.querySelectorAll('.brief-field__input');
        BRIEF_KEYS_WEB.forEach(function (k, i) { brief[k] = els[i] ? els[i].value : ''; });
        saveBrief(id, brief);
        state.detail.briefEditorOpen = false;
        state.detail.viewMode = 'brief';
        render();
        toast('精简知识已保存');
        return;
      }
      case 'copy-doubao-quick':
        copyDoubao('quick');
        return;
      case 'copy-doubao-deep':
        copyDoubao('deep');
        return;
      case 'copy-review-doubao-deep': {
        const noteId = el.dataset.id || '';
        const note = noteId ? getNote(noteId) : null;
        state.review.doubaoPickerOpen = false;
        render({ keepScroll: true });
        if (!note) {
          toast('知识不存在');
          return;
        }
        copyDoubao('deep', note);
        return;
      }
      case 'close-review-doubao-picker':
        state.review.doubaoPickerOpen = false;
        render({ keepScroll: true });
        return;
      case 'open-relation-editor': {
        const noteId = state.params && state.params.id;
        if (!noteId) return;
        const otherId = el.dataset.otherId || '';
        if (otherId) {
          const row = relationRowsForNote(noteId).filter(function (item) { return item.otherId === otherId; })[0];
          if (!row) { toast('这条关联已不存在'); return; }
        } else if (!relationAvailableTargets(noteId).length) {
          toast('没有可新增的关联知识');
          return;
        }
        state.relation.editorOpen = true;
        state.relation.editingOtherId = otherId;
        render();
        return;
      }
      case 'close-relation-editor':
        state.relation.editorOpen = false;
        state.relation.editingOtherId = '';
        render();
        return;
      case 'relation-save': {
        const noteId = state.params && state.params.id;
        if (!noteId) return;
        const editingOtherId = state.relation.editingOtherId || '';
        const select = document.getElementById('relation-other-select');
        const otherId = editingOtherId || (select ? select.value : '');
        if (!otherId) { toast('请选择要关联的知识'); return; }
        const relationType = qaField('relation-type-select') || 'other';
        const description = qaField('relation-description');
        try {
          const existing = findRelation(noteId, otherId);
          if (editingOtherId && existing && effectiveRelationStatus(existing) === 'confirmed') {
            updateRelationMeta(noteId, otherId, { relationType: relationType, description: description });
          } else if (existing && effectiveRelationStatus(existing) === 'confirmed') {
            updateRelationMeta(noteId, otherId, { relationType: relationType, description: description });
          } else if (existing) {
            // 用户在详情页手动补录已有 pending/rejected 配对时，视为用户明确确认。
            saveRelationMeta(noteId, otherId, {
              relationType: relationType,
              description: description,
              source: 'manual',
              status: 'confirmed'
            }, { allowAiConfirmed: true });
          } else {
            saveRelationMeta(noteId, otherId, { relationType: relationType, description: description });
          }
          state.relation.editorOpen = false;
          state.relation.editingOtherId = '';
          render();
          toast(editingOtherId ? '关联已修改' : '关联已保存');
        } catch (err) {
          toast((err && err.message) || '保存关联失败');
        }
        return;
      }
      case 'relation-delete': {
        const noteId = state.params && state.params.id;
        const otherId = state.relation.editingOtherId || '';
        if (!noteId || !otherId) return;
        if (typeof window.confirm === 'function' && !window.confirm('确定删除这条关联吗？')) return;
        deleteRelation(noteId, otherId);
        state.relation.editorOpen = false;
        state.relation.editingOtherId = '';
        render();
        toast('关联已删除');
        return;
      }
      case 'relation-confirm': {
        const fromId = el.dataset.fromId || '';
        const toId = el.dataset.toId || '';
        if (!fromId || !toId) return;
        try {
          confirmRelation(fromId, toId);
          render();
          toast('关联已确认');
        } catch (err) {
          toast((err && err.message) || '确认关联失败');
        }
        return;
      }
      case 'relation-reject': {
        const fromId = el.dataset.fromId || '';
        const toId = el.dataset.toId || '';
        if (!fromId || !toId) return;
        try {
          rejectRelation(fromId, toId);
          render();
          toast('已拒绝这条建议');
        } catch (err) {
          toast((err && err.message) || '拒绝关联失败');
        }
        return;
      }
      case 'open-review-sheet':
        state.detail.reviewOpen = true; state.detail.customOpen = false;
        state.detail.customDate = '';
        render();
        return;
      case 'close-review-sheet':
        state.detail.reviewOpen = false; state.detail.customOpen = false; render(); return;
      case 'rate-note':
        rateNoteStatus(el.dataset.rating); return;
      case 'toggle-custom-date':
        state.detail.customOpen = true; render(); return;
      case 'save-custom-date': {
        const input = document.getElementById('detail-custom-date');
        const val = input ? input.value : '';
        if (!val) { toast('请选择日期'); return; }
        const note = getNote(state.params.id);
        if (!note) return;
        const now = new Date().toISOString();
        updateNoteFields(note.id, { reviewDate: val, lastReviewedAt: now, updatedAt: now });
        state.detail.reviewOpen = false; state.detail.customOpen = false;
        render();
        toast('复习日期已更新');
        return;
      }
      case 'delete-note': {
        const id = state.params && state.params.id;
        if (!id) return;
        if (!confirm('确认删除这条知识？删除后不可恢复（答题记录也会一并删除）。')) return;
        deleteNote(id);
        state.detail.moreOpen = false;
        state.stack = [];
        state.route = 'library';
        state.params = {};
        render();
        toast('已删除');
        return;
      }
      case 'export-data': exportData(); return;
      case 'choose-import': {
        const input = document.getElementById('import-file');
        if (input) input.click();
        return;
      }
      case 'toggle-backup-help':
        state.backup.helpOpen = !state.backup.helpOpen; render({ keepScroll: true }); return;
      case 'reset-local':
        if (confirm('确认清空本地所有知识、答题记录与学习记录？此操作不可恢复。')) {
          resetAll();
          state.answer = null; state.edit = null;
          render();
          toast('已清空');
        }
        return;
      case 'toggle-faq':
        state.help.openFaq = state.help.openFaq === Number(el.dataset.index) ? -1 : Number(el.dataset.index);
        render({ keepScroll: true });
        return;
      default:
        return;
    }
  }

  function closeSheetIfMask(target) {
    if (!target || !target.classList || !target.classList.contains('sheet-mask')) return false;
    const mask = target.dataset.mask;
    if (mask === 'filter') state.library.filterOpen = false;
    else if (mask === 'settings') state.review.settingsOpen = false;
    else if (mask === 'log') state.learning.logOpen = false;
    else if (mask === 'review') { state.detail.reviewOpen = false; state.detail.customOpen = false; }
    else if (mask === 'more') state.detail.moreOpen = false;
    else if (mask === 'brief') state.detail.briefEditorOpen = false;
    else if (mask === 'review-doubao') state.review.doubaoPickerOpen = false;
    else if (mask === 'relation') { state.relation.editorOpen = false; state.relation.editingOtherId = ''; }
    else if (mask === 'qa') { state.qa.formOpen = false; state.qa.editingId = ''; }
    else if (mask === 'manual-copy') state.manualCopy.open = false;
    render({ keepScroll: true });
    return true;
  }

  app.addEventListener('click', function (e) {
    if (closeSheetIfMask(e.target)) return;
    const actionEl = e.target.closest('[data-action]');
    if (actionEl) {
      handleAction(actionEl.dataset.action, actionEl);
    }
  });

  app.addEventListener('input', function (e) {
    const t = e.target;
    if (!t || !t.id) return;
    if (t.id === 'home-search') {
      state.home.q = t.value;
      const clear = document.getElementById('home-search-clear');
      if (clear) clear.style.display = t.value ? '' : 'none';
      return;
    }
    if (t.id === 'lib-search') {
      if (composing) return;
      state.library.q = t.value;
      render({ focusId: 'lib-search', keepScroll: true, scrollY: window.scrollY });
      return;
    }
    if (t.id === 'edit-title') { if (state.edit) state.edit.title = t.value; return; }
    if (t.id === 'edit-source') {
      if (state.edit) state.edit.sourceText = t.value;
      const count = document.getElementById('source-count');
      if (count) count.textContent = t.value.length + ' 字';
      return;
    }
    if (t.id === 'edit-tag-input') { if (state.edit) state.edit.tagInput = t.value; return; }
    if (t.id === 'log-minutes') {
      state.learning.logMinutes = Number(t.value) || 0;
      return;
    }
    if (t.dataset && t.dataset.dim && state.edit) {
      const k = t.dataset.dim;
      state.edit[k] = t.value;
      const filled = DIMENSION_KEYS.filter(function (key) { return String(state.edit[key] || '').trim(); }).length;
      const a = document.getElementById('dim-filled-count');
      const b = document.getElementById('dim-filled-big');
      const p = document.getElementById('dim-progress');
      if (a) a.textContent = filled;
      if (b) b.textContent = filled;
      if (p) p.style.width = Math.round(filled * 100 / 7) + '%';
      return;
    }
  });
  app.addEventListener('compositionstart', function () { composing = true; });
  app.addEventListener('compositionend', function (e) {
    composing = false;
    if (e.target && e.target.id === 'lib-search') {
      state.library.q = e.target.value;
      render({ focusId: 'lib-search', keepScroll: true, scrollY: window.scrollY });
    }
  });
  app.addEventListener('keydown', function (e) {
    const t = e.target;
    if (!t) return;
    const networkActionEl = typeof t.closest === 'function'
      ? t.closest('[data-action="network-select-node"], [data-action="network-select-edge"]')
      : null;
    if (networkActionEl && (e.key === 'Enter' || e.key === ' ' || e.key === 'Spacebar')) {
      e.preventDefault();
      handleAction(networkActionEl.dataset.action, networkActionEl);
      return;
    }
    if (e.key !== 'Enter') return;
    if (t.id === 'home-search') {
      e.preventDefault();
      state.library.q = state.home.q.trim();
      state.library.domainId = ''; state.library.tag = '';
      goTab('library');
    } else if (t.id === 'edit-tag-input') {
      e.preventDefault();
      addTag(t.value);
    } else if (t.id === 'lib-search') {
      e.preventDefault();
      t.blur();
    }
  });
  app.addEventListener('change', function (e) {
    const t = e.target;
    if (!t || !t.id) return;
    if (t.id === 'network-domain-filter') {
      state.network.domainId = networkNormalizeDomainId(t.value);
      render({ keepScroll: true, focusId: 'network-domain-filter' });
      return;
    }
    if (t.id === 'import-file') { handleImportFile(e); return; }
    if (t.id === 'edit-reviewDate' && state.edit) {
      state.edit.reviewDate = t.value;
      const hint = document.getElementById('review-hint');
      if (hint) hint.textContent = formatReviewHint(t.value);
      return;
    }
    if (t.id === 'log-date') { state.learning.logDate = t.value; return; }
    if (t.id === 'log-minutes') { state.learning.logMinutes = Number(t.value) || 0; return; }
    if (t.id === 'detail-custom-date') { state.detail.customDate = t.value; return; }
    if (t.id === 'edit-domain' && state.edit) { state.edit.categoryId = t.value; return; }
    if (t.id === 'qa-filter-note') { state.qa.filterNoteId = t.value; render({ keepScroll: true }); return; }
  });

  // 启动
  render();
})();
