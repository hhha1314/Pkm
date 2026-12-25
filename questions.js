// PKM 网页版 - 出题 / 判分 / 搜索摘录（纯前端）
const Questions = (function () {
  const MAX_OPTION_CHARS = 120;

  function norm(v) {
    return String(v === undefined || v === null ? '' : v).replace(/\s+/g, ' ').trim();
  }

  function truncate(v, max) {
    const text = norm(v);
    if (!text) return '';
    const limit = max || MAX_OPTION_CHARS;
    return text.length > limit ? text.slice(0, limit) + '…' : text;
  }

  function shuffle(list) {
    const arr = list.slice();
    for (let i = arr.length - 1; i > 0; i--) {
      const j = Math.floor(Math.random() * (i + 1));
      const t = arr[i]; arr[i] = arr[j]; arr[j] = t;
    }
    return arr;
  }

  function simpleHash(str) {
    let h = 0;
    for (let i = 0; i < str.length; i++) {
      h = (h * 31 + str.charCodeAt(i)) >>> 0;
    }
    return h.toString(16);
  }

  function questionId(noteId, field) {
    return 'q_' + simpleHash(String(noteId) + '|' + field);
  }

  // 同领域干扰项：同领域其它笔记的同字段 → 同领域其它字段 → 当前笔记其它字段
  function collectDistractors(note, field, pool) {
    const correct = truncate(note[field]);
    const seen = { [correct]: true };
    const same = [];
    const other = [];
    const own = [];
    (Array.isArray(pool) ? pool : []).forEach(function (c) {
      if (!c || c.id === note.id) return;
      if (c.categoryId !== note.categoryId) return; // 严禁跨领域
      const s = norm(c[field]);
      if (s) same.push(s);
      DIMENSION_KEYS.forEach(function (f) {
        if (f === field) return;
        const t = norm(c[f]);
        if (t) other.push(t);
      });
    });
    DIMENSION_KEYS.forEach(function (f) {
      if (f === field) return;
      const t = norm(note[f]);
      if (t) own.push(t);
    });
    const result = [];
    const sources = [same, other, own];
    for (let i = 0; i < sources.length && result.length < 3; i++) {
      sources[i].forEach(function (text) {
        const t = truncate(text);
        if (!t || seen[t]) return;
        seen[t] = true;
        result.push(t);
      });
    }
    return result.slice(0, 3);
  }

  function buildOptionBlock(correctFull, distractors) {
    const correct = truncate(correctFull);
    if (!correct) return null;
    const texts = [correct];
    const seen = { [correct]: true };
    (distractors || []).forEach(function (d) {
      if (texts.length >= 4) return;
      const t = truncate(d);
      if (!t || seen[t] || norm(d) === norm(correctFull)) return;
      seen[t] = true;
      texts.push(t);
    });
    if (texts.length < 4) return null; // 干扰项不足则跳过（领域题兜底）
    const ordered = shuffle(texts);
    const keys = ['A', 'B', 'C', 'D'];
    const options = ordered.map(function (t, i) { return { key: keys[i], text: t }; });
    const answerIndex = ordered.indexOf(correct);
    return { options: options, answerKey: keys[answerIndex], answerIndex: answerIndex, answerText: correct };
  }

  function domainQuestion(note) {
    const domain = getDomain(note.categoryId);
    const others = DOMAINS.filter(d => d.id !== domain.id).map(d => d.name);
    const block = buildOptionBlock(domain.name, shuffle(others).slice(0, 3));
    if (!block) return null;
    return {
      id: questionId(note.id, 'domain'),
      noteId: note.id, noteTitle: note.title, field: 'domain',
      fieldLabel: '知识领域', type: 'domain',
      stem: '知识点「' + (note.title || '未命名知识') + '」属于以下哪个领域？',
      domainId: note.categoryId, domainName: domain.name,
      reviewStatus: note.reviewStatus || 'unmastered',
      explanation: '「' + (note.title || '未命名知识') + '」属于「' + domain.name + '」。',
      options: block.options, answerKey: block.answerKey, answerIndex: block.answerIndex, answerText: block.answerText
    };
  }

  function fieldQuestion(note, field, pool) {
    const correct = norm(note[field]);
    if (correct.length < 2) return null;
    const distractors = collectDistractors(note, field, pool);
    const block = buildOptionBlock(correct, distractors);
    if (!block) return null;
    const domain = getDomain(note.categoryId);
    const stemMap = {
      what: '「' + note.title + '」的核心含义是？',
      why: '「' + note.title + '」为什么存在？',
      principle: '「' + note.title + '」的底层原理是？',
      relation: '「' + note.title + '」与哪些知识相关？',
      reflection: '「' + note.title + '」的局限与反例是？',
      application: '「' + note.title + '」如何应用？',
      thought: '关于「' + note.title + '」的一句话总结是？'
    };
    const labelMap = {};
    DIMENSIONS.forEach(function (d) { labelMap[d.key] = d.full; });
    return {
      id: questionId(note.id, field),
      noteId: note.id, noteTitle: note.title, field: field,
      fieldLabel: labelMap[field] || field, type: 'dimension',
      stem: stemMap[field] || stemMap.what,
      domainId: note.categoryId, domainName: domain.name,
      reviewStatus: note.reviewStatus || 'unmastered',
      explanation: '正确答案：' + block.answerText + '\n模块：' + (labelMap[field] || field) + '\n知识点：' + note.title,
      options: block.options, answerKey: block.answerKey, answerIndex: block.answerIndex, answerText: block.answerText
    };
  }

  // 单条笔记的题目集合：按优先级覆盖尽量多模块，领域题兜底
  function buildQuestionSetForNote(note, pool) {
    const result = [];
    FIELD_PRIORITY.forEach(function (field) {
      const q = fieldQuestion(note, field, pool);
      if (q) result.push(q);
    });
    if (!result.length) {
      const dq = domainQuestion(note);
      if (dq) result.push(dq);
    }
    return result;
  }

  // 全题库：每条笔记多题 + 跨笔记分散
  function buildPracticePool(notes) {
    const perNote = notes
      .filter(n => n.status !== 'draft')
      .map(function (n) { return buildQuestionSetForNote(n, notes); })
      .filter(list => list.length);
    const result = [];
    const max = Math.max.apply(null, perNote.map(l => l.length));
    for (let i = 0; i < max; i++) {
      perNote.forEach(function (list) {
        if (i < list.length) result.push(list[i]);
      });
    }
    return result;
  }

  function gradeQuestion(question, selectedKey, selectedText) {
    if (!question) return null;
    const text = norm(selectedText);
    let option = null;
    if (text) option = question.options.find(o => norm(o.text) === text) || null;
    if (!option && selectedKey) option = question.options.find(o => o.key === selectedKey) || null;
    if (!option) return null;
    const correct = text ? text === norm(question.answerText) : option.key === question.answerKey;
    return { correct: correct, selectedKey: option.key, selectedText: option.text };
  }

  // ---------- 全文搜索 ----------
  const SEARCH_FIELDS = [
    { key: 'title', label: '标题' },
    { key: 'sourceText', label: '正文' },
    { key: 'what', label: '知·是什么' },
    { key: 'why', label: '因·为什么' },
    { key: 'principle', label: '理·如何运行' },
    { key: 'relation', label: '联·与哪些知识有关' },
    { key: 'reflection', label: '证·局限与反例' },
    { key: 'application', label: '用·如何应用' },
    { key: 'thought', label: '思·我的总结' },
    { key: 'tags', label: '标签' }
  ];

  function fieldText(note, key) {
    if (key === 'tags') return Array.isArray(note.tags) ? note.tags.join(' ') : String(note.tags || '');
    return String(note[key] || '');
  }

  function findMatch(note, keyword) {
    const kw = norm(keyword).toLowerCase();
    if (!kw) return null;
    for (let i = 0; i < SEARCH_FIELDS.length; i++) {
      const f = SEARCH_FIELDS[i];
      const text = fieldText(note, f.key);
      const idx = text.toLowerCase().indexOf(kw);
      if (idx >= 0) return { key: f.key, label: f.label, text: text, index: idx };
    }
    return null;
  }

  function buildExcerpt(note, keyword) {
    const m = findMatch(note, keyword);
    if (!m) return '';
    const ctx = 20;
    const kw = norm(keyword);
    const start = Math.max(0, m.index - ctx);
    const end = Math.min(m.text.length, m.index + kw.length + ctx);
    return (start > 0 ? '…' : '') + m.text.slice(start, end) + (end < m.text.length ? '…' : '');
  }

  function highlightSegments(text, keyword) {
    const source = String(text || '');
    const kw = norm(keyword);
    if (!kw) return [{ text: source, hit: false }];
    const lower = source.toLowerCase();
    const lowerKw = kw.toLowerCase();
    const segs = [];
    let cursor = 0;
    while (cursor < source.length) {
      const idx = lower.indexOf(lowerKw, cursor);
      if (idx < 0) { segs.push({ text: source.slice(cursor), hit: false }); break; }
      if (idx > cursor) segs.push({ text: source.slice(cursor, idx), hit: false });
      segs.push({ text: source.slice(idx, idx + kw.length), hit: true });
      cursor = idx + kw.length;
    }
    if (!segs.length) segs.push({ text: source, hit: false });
    return segs;
  }

  return { buildQuestionSetForNote, buildPracticePool, gradeQuestion, findMatch, buildExcerpt, highlightSegments, norm };
})();
