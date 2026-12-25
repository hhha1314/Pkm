// PKM 网页版 - 主逻辑（知识库 / 复习中心 / 随时练 / 数据）
(function () {
  const state = {
    view: 'library',
    library: { q: '', domainId: '', sort: 'newest' },
    review: { tab: 'today' },
    practice: { pool: [], index: 0, batchId: '', seen: [], session: { answered: 0, correct: 0, wrong: 0 } },
    current: null,      // 当前答题题目
    editing: null,      // 正在编辑的笔记
    viewing: null       // 正在查看的笔记
  };

  const $ = sel => document.querySelector(sel);
  const $$ = sel => Array.from(document.querySelectorAll(sel));

  function esc(s) {
    return String(s === undefined || s === null ? '' : s).replace(/[&<>"']/g, function (c) {
      return { '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c];
    });
  }

  function todayKey() { return DB.todayKey(); }

  function notes() { return listNotes(); }
  function records() { return listRecords(); }

  // ============ 初始化 ============
  function init() {
    bindNav();
    bindLibrary();
    bindReview();
    bindData();
    render();
  }

  function bindNav() {
    $$('.nav-item').forEach(function (btn) {
      btn.addEventListener('click', function () {
        const v = btn.dataset.view;
        state.view = v;
        if (v === 'review') ensureDailyTask();
        render();
      });
    });
  }

  function showView(view) {
    $$('.view').forEach(function (el) { el.classList.add('hidden'); });
    $('#view-' + view).classList.remove('hidden');
    $$('.nav-item').forEach(function (b) { b.classList.toggle('active', b.dataset.view === view); });
  }

  function render() {
    showView(state.view);
    if (state.view === 'library') renderLibrary();
    else if (state.view === 'review') renderReview();
    else if (state.view === 'data') renderData();
  }

  // ============ 知识库 ============
  function bindLibrary() {
    $('#lib-search').addEventListener('input', function () {
      state.library.q = this.value;
      renderLibrary();
    });
    $('#lib-sort').addEventListener('change', function () {
      state.library.sort = this.value;
      renderLibrary();
    });
    $('#lib-new').addEventListener('click', function () { openEditor(null); });
  }

  function renderLibrary() {
    const q = state.library.q.trim().toLowerCase();
    const domainId = state.library.domainId;
    const sort = state.library.sort;
    let list = notes().filter(function (n) {
      if (domainId && n.categoryId !== domainId) return false;
      if (!q) return true;
      return Questions.findMatch(n, q) !== null;
    });
    list = list.slice().sort(function (a, b) {
      if (sort === 'oldest') return (a.createdAt || '').localeCompare(b.createdAt || '');
      if (sort === 'updated') return (b.updatedAt || '').localeCompare(a.updatedAt || '');
      return (b.createdAt || '').localeCompare(a.createdAt || '');
    });

    // 领域 chips
    const chips = DOMAINS.map(function (d) {
      const active = d.id === domainId ? ' active' : '';
      return '<button class="chip' + active + '" data-domain="' + d.id + '"><span class="dot" style="background:' + d.color + '"></span>' + esc(d.name) + '</button>';
    }).join('');
    $('#lib-domains').innerHTML = '<button class="chip' + (domainId ? '' : ' active') + '" data-domain="">全部</button>' + chips;
    $$('#lib-domains .chip').forEach(function (btn) {
      btn.addEventListener('click', function () {
        state.library.domainId = btn.dataset.domain;
        renderLibrary();
      });
    });

    $('#lib-count').textContent = list.length + ' 条';
    const itemsHtml = list.map(function (n) {
      const domain = getDomain(n.categoryId);
      const summary = n.sourceText || n.what || n.principle || n.application || n.thought || n.relation || n.reflection || n.why || '';
      let excerpt = summary;
      if (q) {
        const m = Questions.buildExcerpt(n, q);
        if (m) excerpt = highlightHtml(m, q);
      } else {
        excerpt = esc(truncateStr(summary, 96)) || '七维内容待补充';
      }
      const tags = (n.tags || []).slice(0, 3).map(function (t) { return '<span class="tag"># ' + esc(t) + '</span>'; }).join('');
      const status = getReviewStatus(n.reviewStatus);
      return '<div class="note-card" data-id="' + esc(n.id) + '">' +
        '<div class="note-card-top"><span class="domain" style="background:' + domain.softColor + ';color:' + domain.color + '">' + esc(domain.name) + '</span>' +
        (n.status === 'draft' ? '<span class="draft">草稿</span>' : '') + '</div>' +
        '<div class="note-card-title">' + esc(n.title || '未命名知识') + '</div>' +
        '<div class="note-card-excerpt">' + excerpt + '</div>' +
        '<div class="note-card-tags">' + tags + '</div>' +
        '<div class="note-card-foot"><span>' + esc(status.label) + '</span><span style="color:' + status.color + '">' + (n.reviewDate || '') + '</span></div>' +
        '</div>';
    }).join('');
    $('#lib-list').innerHTML = itemsHtml || '<div class="empty">' + (q || domainId ? '没有找到相关知识' : '知识库还是空的，点右下角「记录知识」开始') + '</div>';
    $$('#lib-list .note-card').forEach(function (el) {
      el.addEventListener('click', function () { openDetail(el.dataset.id); });
    });
  }

  function truncateStr(s, max) {
    const t = String(s || '');
    return t.length > max ? t.slice(0, max) + '…' : t;
  }

  function highlightHtml(text, kw) {
    return Questions.highlightSegments(text, kw).map(function (s) {
      return s.hit ? '<mark>' + esc(s.text) + '</mark>' : esc(s.text);
    }).join('');
  }

  function openEditor(noteId) {
    const n = noteId ? getNote(noteId) : null;
    state.editing = n ? Object.assign({}, n) : { id: null, title: '', categoryId: '', tags: [], importance: 3, status: 'published', sourceText: '', what: '', why: '', principle: '', relation: '', reflection: '', application: '', thought: '' };
    $('#editor-title').value = state.editing.title || '';
    $('#editor-domain').innerHTML = '<option value="">选择领域</option>' + DOMAINS.map(function (d) {
      return '<option value="' + d.id + '"' + (state.editing.categoryId === d.id ? ' selected' : '') + '>' + esc(d.name) + '</option>';
    }).join('');
    $('#editor-tags').value = (state.editing.tags || []).join(', ');
    $('#editor-source').value = state.editing.sourceText || '';
    $('#editor-reviewDate').value = state.editing.reviewDate || '';
    DIMENSION_KEYS.forEach(function (k) { $('#editor-' + k).value = state.editing[k] || ''; });
    $('#modal-editor').classList.remove('hidden');
  }

  function closeEditor() { $('#modal-editor').classList.add('hidden'); }

  function saveEditor() {
    const data = {
      id: state.editing ? state.editing.id : null,
      title: $('#editor-title').value,
      categoryId: $('#editor-domain').value,
      tags: $('#editor-tags').value,
      sourceText: $('#editor-source').value,
      reviewDate: $('#editor-reviewDate').value || undefined
    };
    DIMENSION_KEYS.forEach(function (k) { data[k] = $('#editor-' + k).value; });
    if (!data.title.trim()) { alert('请填写知识标题'); return; }
    saveNote(data);
    closeEditor();
    renderLibrary();
  }

  function openDetail(id) {
    const n = getNote(id);
    if (!n) return;
    state.viewing = n;
    const dims = DIMENSION_KEYS.map(function (k) {
      const d = DIMENSIONS.find(x => x.key === k);
      const val = n[k];
      return '<div class="dim"><div class="dim-label" style="color:' + d.color + '">' + d.full + '</div>' +
        '<div class="dim-text">' + (val ? esc(val) : '<span class="muted">未填写</span>') + '</div></div>';
    }).join('');
    $('#detail-body').innerHTML =
      '<div class="detail-title">' + esc(n.title) + '</div>' +
      '<div class="detail-meta">' + esc(getDomain(n.categoryId).name) + (n.tags && n.tags.length ? ' · #' + n.tags.join(' #') : '') + '</div>' +
      (n.sourceText ? '<div class="detail-source">' + esc(n.sourceText) + '</div>' : '') +
      '<div class="detail-dims">' + dims + '</div>';
    $('#modal-detail').classList.remove('hidden');
  }

  function closeDetail() { $('#modal-detail').classList.add('hidden'); }

  // ============ 复习中心 ============
  function bindReview() {
    $$('#review-tabs .tab').forEach(function (btn) {
      btn.addEventListener('click', function () {
        state.review.tab = btn.dataset.tab;
        renderReview();
      });
    });
    // 注意：#btn-start-practice 是动态渲染的，绑定在 renderReview 内完成，这里不重复绑定。
  }

  function ensureDailyTask() {
    let task = getDailyTask();
    const key = todayKey();
    const dueToday = notes().filter(function (n) {
      return n.status !== 'draft' && n.reviewStatus !== 'mastered' && n.reviewDate === key;
    }).slice(0, getSettings().dailyCount || DEFAULT_DAILY_COUNT);
    if (!task || task.date !== key || !Array.isArray(task.noteIds) || task.noteIds.length === 0) {
      task = {
        date: key,
        limit: getSettings().dailyCount || DEFAULT_DAILY_COUNT,
        noteIds: dueToday.map(n => n.id),
        completedIds: [],
        answers: {},
        status: 'in_progress',
        stats: { correct: 0, incorrect: 0 }
      };
      saveDailyTask(task);
    }
    return task;
  }

  function dailyView() {
    const task = ensureDailyTask();
    const total = (task.noteIds || []).length;
    const completed = (task.completedIds || []).length;
    let status = total === 0 ? 'empty' : (completed >= total ? 'completed' : 'in_progress');
    return { total, completed, remaining: total - completed, status, stats: task.stats || { correct: 0, incorrect: 0 }, accuracy: completed ? Math.round(task.stats.correct / completed * 100) : 0 };
  }

  function renderReview() {
    const daily = dailyView();
    const wrongCount = records().filter(r => r.correct === false).length;
    const overdue = notes().filter(n => n.status !== 'draft' && n.reviewStatus !== 'mastered' && n.reviewDate < todayKey());
    const mastered = notes().filter(n => n.status !== 'draft' && n.reviewStatus === 'mastered');
    const pool = Questions.buildPracticePool(notes());
    const dailyCount = getSettings().dailyCount || DEFAULT_DAILY_COUNT;

    $('#hero-today').textContent = daily.total;
    $('#hero-limit').textContent = dailyCount;
    $('#hero-remaining').textContent = daily.remaining;
    $('#hero-completed').textContent = daily.completed;
    $('#hero-incorrect').textContent = daily.stats.incorrect;
    $('#hero-accuracy').textContent = daily.accuracy + '%';

    const tabs = [
      { value: 'practice', label: '随时练', count: pool.length },
      { value: 'today', label: '今日待复习', count: daily.total },
      { value: 'wrong', label: '错题本', count: wrongCount },
      { value: 'overdue', label: '逾期', count: overdue.length },
      { value: 'mastered', label: '已掌握', count: mastered.length }
    ];
    $('#review-tabs').innerHTML = tabs.map(function (t) {
      const active = t.value === state.review.tab ? ' active' : '';
      return '<button class="tab' + active + '" data-tab="' + t.value + '">' + esc(t.label) + (t.count ? ' <span class="badge">' + t.count + '</span>' : '') + '</button>';
    }).join('');
    $$('#review-tabs .tab').forEach(function (btn) {
      btn.addEventListener('click', function () {
        state.review.tab = btn.dataset.tab;
        renderReview();
      });
    });

    const tab = state.review.tab;
    const container = $('#review-content');
    if (tab === 'practice') {
      container.innerHTML = pool.length
        ? '<div class="practice-entry"><div class="pe-title">🎲 随机练习</div><div class="pe-desc">从 ' + pool.length + ' 道题中随机抽取，每次一题，答完才显示答案。</div><button id="btn-start-practice" class="btn-primary">开始练习</button></div>'
        : '<div class="empty">知识库还没有可练习的知识</div>';
      const b = $('#btn-start-practice');
      if (b) b.addEventListener('click', startPractice);
    } else {
      container.innerHTML = renderQuestionList(tab, daily);
      $$('#review-content .quiz-item').forEach(function (el) {
        el.addEventListener('click', function () {
          openAnswerForNote(el.dataset.noteId, el.dataset.field, tab);
        });
      });
    }
  }

  function renderQuestionList(tab, daily) {
    const pool = Questions.buildPracticePool(notes());
    let items = [];
    if (tab === 'today') {
      const task = ensureDailyTask();
      items = (task.noteIds || []).map(function (id) {
        const n = getNote(id);
        if (!n) return null;
        const set = Questions.buildQuestionSetForNote(n, notes());
        const q = set[0] || null;
        return q ? { question: q, note: n, answered: !!task.answers[id] } : null;
      }).filter(Boolean);
    } else if (tab === 'wrong') {
      const wrongNotes = {};
      records().filter(r => r.correct === false).forEach(function (r) { wrongNotes[r.noteId] = true; });
      items = Object.keys(wrongNotes).map(function (id) {
        const n = getNote(id);
        if (!n) return null;
        const set = Questions.buildQuestionSetForNote(n, notes());
        const q = set[0] || null;
        return q ? { question: q, note: n, answered: false } : null;
      }).filter(Boolean);
    } else if (tab === 'overdue') {
      const list = notes().filter(n => n.status !== 'draft' && n.reviewStatus !== 'mastered' && n.reviewDate < todayKey());
      items = list.map(function (n) {
        const set = Questions.buildQuestionSetForNote(n, notes());
        const q = set[0] || null;
        return q ? { question: q, note: n, answered: false } : null;
      }).filter(Boolean);
    } else if (tab === 'mastered') {
      const list = notes().filter(n => n.status !== 'draft' && n.reviewStatus === 'mastered');
      items = list.map(function (n) {
        const set = Questions.buildQuestionSetForNote(n, notes());
        const q = set[0] || null;
        return q ? { question: q, note: n, answered: false } : null;
      }).filter(Boolean);
    }
    if (!items.length) {
      return '<div class="empty">' + (tab === 'today' ? '今天暂无待复习题目' : '暂无内容') + '</div>';
    }
    return items.map(function (item, i) {
      const q = item.question;
      const st = getReviewStatus(item.note.reviewStatus);
      const statusText = item.answered ? (item.note.reviewStatus === 'mastered' ? '已掌握' : '已答') : st.label;
      return '<div class="quiz-item" data-note-id="' + esc(q.noteId) + '" data-field="' + esc(q.field) + '">' +
        '<div class="quiz-no">' + String(i + 1).padStart(2, '0') + '</div>' +
        '<div class="quiz-body"><div class="quiz-stem">' + esc(q.stem) + '</div>' +
        '<div class="quiz-meta">' + esc(q.domainName) + ' · ' + esc(q.fieldLabel) + '</div></div>' +
        '<div class="quiz-status" style="color:' + st.color + '">' + esc(statusText) + '</div>' +
        '</div>';
    }).join('');
  }

  // ============ 随时练 ============
  function startPractice() {
    const pool = Questions.buildPracticePool(notes());
    if (!pool.length) return;
    state.practice = { pool: pool, index: 0, batchId: 'pb_' + Date.now(), seen: [], session: { answered: 0, correct: 0, wrong: 0 } };
    showAnswerOverlay(pool[0]);
  }

  function openAnswerForNote(noteId, field, tab) {
    const n = getNote(noteId);
    if (!n) return;
    const set = Questions.buildQuestionSetForNote(n, notes());
    const q = set.find(x => x.field === field) || set[0] || null;
    if (!q) return;
    state.current = { question: q, mode: tab };
    renderAnswer();
    $('#modal-answer').classList.remove('hidden');
  }

  function showAnswerOverlay(q) {
    state.current = { question: q, mode: 'practice' };
    renderAnswer();
    $('#modal-answer').classList.remove('hidden');
  }

  function renderAnswer() {
    const cur = state.current;
    if (!cur) return;
    const q = cur.question;
    $('#answer-index').textContent = cur.mode === 'practice' ? (state.practice.index + 1) + ' / ' + state.practice.pool.length : '';
    $('#answer-stem').textContent = q.stem;
    $('#answer-domain').textContent = q.domainName + ' · ' + q.fieldLabel;
    $('#answer-options').innerHTML = q.options.map(function (o) {
      return '<button class="opt" data-key="' + o.key + '" data-text="' + esc(o.text) + '"><span class="opt-key">' + o.key + '</span><span class="opt-text">' + esc(o.text) + '</span></button>';
    }).join('');
    $('#answer-result').classList.add('hidden');
    $('#answer-next').classList.add('hidden');
    $$('#answer-options .opt').forEach(function (btn) {
      btn.addEventListener('click', function () { submitAnswer(btn.dataset.key, btn.dataset.text); });
    });
  }

  function submitAnswer(key, text) {
    const cur = state.current;
    if (!cur) return;
    const q = cur.question;
    const graded = Questions.gradeQuestion(q, key, text);
    if (!graded) return;
    const note = getNote(q.noteId);
    const nextStatus = graded.correct ? (note.reviewStatus === 'mastered' ? 'mastered' : 'needs_review') : 'unmastered';
    const nextDate = DB.addDays(todayKey(), RATING_DAYS[nextStatus]);
    const prevWrong = records().filter(r => r.noteId === q.noteId && r.field === q.field && r.correct === false).length;
    const wrongCount = graded.correct ? prevWrong : prevWrong + 1;

    // 更新笔记排期
    Object.assign(note, {
      reviewStatus: nextStatus,
      reviewDate: nextDate,
      reviewCount: Number(note.reviewCount || 0) + 1,
      lastReviewedAt: new Date().toISOString(),
      updatedAt: new Date().toISOString()
    });
    // 写答题记录
    addRecord({ noteId: q.noteId, field: q.field, questionId: q.id, correct: graded.correct, wrongCount: wrongCount, rating: nextStatus });

    // 每日任务统计
    const task = ensureDailyTask();
    if (cur.mode === 'today' && (task.noteIds || []).indexOf(q.noteId) > -1 && !task.answers[q.noteId]) {
      task.answers[q.noteId] = { correct: graded.correct, selectedKey: graded.selectedKey, selectedText: graded.selectedText, answerKey: q.answerKey, answerText: q.answerText, explanation: q.explanation, rating: nextStatus, nextReviewDate: nextDate };
      task.completedIds = task.completedIds || [];
      if (task.completedIds.indexOf(q.noteId) < 0) task.completedIds.push(q.noteId);
      task.stats.correct += graded.correct ? 1 : 0;
      task.stats.incorrect += graded.correct ? 0 : 1;
      if (task.completedIds.length >= (task.noteIds || []).length) task.status = 'completed';
      saveDailyTask(task);
    }
    if (cur.mode === 'practice') {
      state.practice.session.answered += 1;
      state.practice.session.correct += graded.correct ? 1 : 0;
      state.practice.session.wrong += graded.correct ? 0 : 1;
    }

    // 渲染结果
    $('#answer-result').classList.remove('hidden');
    $('#answer-result').className = 'answer-result ' + (graded.correct ? 'correct' : 'wrong');
    $('#answer-result-title').textContent = graded.correct ? '回答正确' : '回答错误';
    $('#answer-your').textContent = '你的答案：' + graded.selectedKey + '. ' + graded.selectedText;
    $('#answer-correct-text').textContent = '正确答案：' + q.answerKey + '. ' + q.answerText;
    $('#answer-explain').textContent = q.explanation;
    $('#answer-review').textContent = '复习状态：' + getReviewStatus(nextStatus).label + '，下次复习 ' + nextDate;
    $$('#answer-options .opt').forEach(function (btn) {
      const isCorrect = btn.dataset.text === q.answerText;
      const isSelected = btn.dataset.key === graded.selectedKey;
      btn.classList.remove('opt-correct', 'opt-wrong');
      if (isCorrect) btn.classList.add('opt-correct');
      else if (isSelected && !graded.correct) btn.classList.add('opt-wrong');
      btn.disabled = true;
    });
    $('#answer-next').classList.remove('hidden');
  }

  function nextQuestion() {
    $('#modal-answer').classList.add('hidden');
    const cur = state.current;
    if (!cur) return;
    if (cur.mode === 'practice') {
      const pool = state.practice.pool;
      const idx = state.practice.index + 1;
      if (idx >= pool.length) {
        const s = state.practice.session;
        const acc = s.answered ? Math.round(s.correct / s.answered * 100) : 0;
        alert('本轮完成：共 ' + s.answered + ' 题，正确 ' + s.correct + '，正确率 ' + acc + '%');
        state.practice = { pool: [], index: 0, batchId: '', seen: [], session: { answered: 0, correct: 0, wrong: 0 } };
        renderReview();
        return;
      }
      state.practice.index = idx;
      showAnswerOverlay(pool[idx]);
    } else {
      renderReview();
    }
  }

  // ============ 数据 ============
  function bindData() {
    $('#btn-export').addEventListener('click', exportData);
    $('#btn-import').addEventListener('click', importData);
    $('#btn-reset').addEventListener('click', function () {
      if (confirm('确认清空本地所有知识数据？此操作不可恢复，建议先导出备份。')) {
        resetAll();
        renderData();
      }
    });
  }

  function renderData() {
    $('#data-stats').innerHTML =
      '<div>知识卡片：' + notes().length + '</div>' +
      '<div>答题记录：' + records().length + '</div>' +
      '<div>当前日期：' + todayKey() + '</div>';
  }

  function exportData() {
    const json = exportJSON();
    const blob = new Blob([json], { type: 'application/json' });
    const a = document.createElement('a');
    a.href = URL.createObjectURL(blob);
    a.download = 'pkm-backup-' + todayKey() + '.json';
    a.click();
    URL.revokeObjectURL(a.href);
  }

  function importData() {
    const file = $('#import-file').files[0];
    if (!file) { alert('请先选择 JSON 文件'); return; }
    const reader = new FileReader();
    reader.onload = function () {
      try {
        const res = importJSON(reader.result);
        alert('导入成功：' + res.notes + ' 条知识、' + res.records + ' 条答题记录');
        renderData();
      } catch (e) {
        alert('导入失败：' + (e && e.message));
      }
    };
    reader.readAsText(file);
  }

  // ============ 事件绑定（弹窗） ============
  function bindModals() {
    $('#editor-save').addEventListener('click', saveEditor);
    $('#editor-cancel').addEventListener('click', closeEditor);
    $('#editor-cancel2').addEventListener('click', closeEditor);
    $('#detail-edit').addEventListener('click', function () {
      const id = state.viewing ? state.viewing.id : null;
      closeDetail();
      if (id) openEditor(id);
    });
    $('#detail-delete').addEventListener('click', function () {
      const id = state.viewing ? state.viewing.id : null;
      if (id && confirm('确认删除这条知识？')) {
        deleteNote(id);
        closeDetail();
        render();
      }
    });
    $('#detail-close').addEventListener('click', closeDetail);
    $('#answer-next').addEventListener('click', nextQuestion);
  }

  document.addEventListener('DOMContentLoaded', function () {
    bindModals();
    init();
  });
})();
