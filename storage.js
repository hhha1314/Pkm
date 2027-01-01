// PKM 网页版 - 本地存储数据层（localStorage，单设备，无后端）
const STORAGE_KEY = 'pkm_web_v1';

const DB = (function () {
  function blank() {
    return {
      version: 1,
      notes: [],
      records: [],
      briefRecords: [],
      qaRecords: [],
      relations: [],
      learning: [],
      settings: { dailyCount: DEFAULT_DAILY_COUNT },
      dailyTask: null,
      seeded: false
    };
  }

  function load() {
    try {
      const raw = localStorage.getItem(STORAGE_KEY);
      if (!raw) return blank();
      const data = JSON.parse(raw);
      const base = blank();
      Object.assign(base, data);
      base.notes = Array.isArray(base.notes) ? base.notes : [];
      base.records = Array.isArray(base.records) ? base.records : [];
      base.briefRecords = Array.isArray(base.briefRecords) ? base.briefRecords : [];
      base.qaRecords = Array.isArray(base.qaRecords) ? base.qaRecords : [];
      base.relations = Array.isArray(base.relations) ? base.relations : [];
      base.learning = Array.isArray(base.learning) ? base.learning : [];
      base.settings = Object.assign({ dailyCount: DEFAULT_DAILY_COUNT }, base.settings || {});
      return base;
    } catch (e) {
      console.error('[pkm-web] load failed', e);
      return blank();
    }
  }

  function save(data) {
    try {
      localStorage.setItem(STORAGE_KEY, JSON.stringify(data));
    } catch (e) {
      console.error('[pkm-web] save failed', e);
    }
  }

  function uid(prefix) {
    return (prefix || 'n') + '_' + Date.now().toString(36) + '_' + Math.random().toString(36).slice(2, 8);
  }

  function todayKey() {
    const d = new Date();
    const p = n => (n < 10 ? '0' + n : String(n));
    return d.getFullYear() + '-' + p(d.getMonth() + 1) + '-' + p(d.getDate());
  }

  function addDays(dateStr, days) {
    const d = new Date(dateStr + 'T00:00:00');
    d.setDate(d.getDate() + days);
    const p = n => (n < 10 ? '0' + n : String(n));
    return d.getFullYear() + '-' + p(d.getMonth() + 1) + '-' + p(d.getDate());
  }

  return { blank, load, save, uid, todayKey, addDays };
})();

// ---------- 笔记 ----------
function listNotes() {
  return DB.load().notes;
}

function getNote(id) {
  return DB.load().notes.find(function (n) {
    return isPlainObject(n) && n.id === id;
  }) || null;
}

// ---------- 知识关联（与云端 relations 语义兼容的本地边存储）----------
function relationPairKey(idA, idB) {
  return [String(idA || ''), String(idB || '')].sort().join('__');
}

function listRelations() {
  return DB.load().relations;
}

function effectiveRelationStatus(relation) {
  if (!relation) return 'confirmed';
  if (relation.status === undefined || relation.status === null || relation.status === '') return 'confirmed';
  return String(relation.status);
}

function findRelation(noteId, otherNoteId) {
  const key = relationPairKey(noteId, otherNoteId);
  return DB.load().relations.find(function (rel) {
    return rel && relationPairKey(rel.fromId, rel.toId) === key;
  }) || null;
}

function setNoteRelationId(db, noteId, otherNoteId, shouldAdd) {
  const note = db.notes.find(function (item) { return item.id === noteId; });
  if (!note) return;
  const current = Array.isArray(note.relatedIds) ? note.relatedIds.slice() : [];
  const exists = current.indexOf(otherNoteId) > -1;
  if (shouldAdd && !exists) current.push(otherNoteId);
  if (!shouldAdd && exists) current.splice(current.indexOf(otherNoteId), 1);
  note.relatedIds = current.slice(0, 20);
}

function applyRelationToNotes(db, relation) {
  const confirmed = effectiveRelationStatus(relation) === 'confirmed';
  setNoteRelationId(db, relation.fromId, relation.toId, confirmed);
  setNoteRelationId(db, relation.toId, relation.fromId, confirmed);
}

function relationTypeApi() {
  if (typeof PKMRelationTypes === 'undefined') throw new Error('关系类型定义未加载');
  return PKMRelationTypes;
}

// 本地手动关系/metadata 保存：默认 manual+confirmed；显式 source=ai 必须走 proposeRelation。
function saveRelationMeta(noteId, otherNoteId, patch, options) {
  const db = DB.load();
  const defs = relationTypeApi();
  const opts = options || {};
  if (!noteId || !otherNoteId || noteId === otherNoteId) throw new Error('关联知识 ID 无效');
  const from = db.notes.find(function (n) { return n.id === noteId; });
  const to = db.notes.find(function (n) { return n.id === otherNoteId; });
  if (!from || !to) throw new Error('关联的知识不存在');
  const input = patch && typeof patch === 'object' ? patch : {};
  const key = relationPairKey(noteId, otherNoteId);
  const existing = db.relations.find(function (rel) {
    return rel && relationPairKey(rel.fromId, rel.toId) === key;
  }) || null;
  let relationType = existing && defs.isValidRelationType(existing.relationType)
    ? existing.relationType
    : defs.DEFAULT_RELATION_TYPE;
  if (input.relationType !== undefined) {
    if (!defs.isValidRelationType(input.relationType)) throw new Error('不支持的知识关系类型');
    relationType = input.relationType;
  }
  let source = existing && defs.isValidRelationSource(existing.source) ? existing.source : 'manual';
  if (input.source !== undefined) {
    if (!defs.isValidRelationSource(input.source)) throw new Error('不支持的关系来源');
    source = input.source;
  }
  let status = existing && defs.isValidRelationStatus(existing.status)
    ? existing.status
    : (existing && !existing.status ? 'confirmed' : (source === 'ai' ? 'pending' : 'confirmed'));
  if (input.status !== undefined) {
    if (!defs.isValidRelationStatus(input.status)) throw new Error('不支持的关系确认状态');
    status = input.status;
  }
  const existingConfirmed = existing && effectiveRelationStatus(existing) === 'confirmed';
  const aiConfirmedAllowed = opts.allowAiConfirmed ||
    (existing && existing.source === 'ai' && existingConfirmed && input.source === undefined);
  if (source === 'ai' && status === 'confirmed' && !aiConfirmedAllowed) {
    throw new Error('AI 不能直接将关系设置为已确认');
  }
  let description = existing ? String(existing.description || '') : '';
  if (input.description !== undefined) {
    if (typeof input.description !== 'string') throw new Error('关系说明必须是文本');
    description = input.description.replace(/\u0000/g, '').replace(/\r\n/g, '\n').trim().slice(0, defs.RELATION_DESCRIPTION_MAX);
  }
  const now = Date.now();
  let confirmedAt = existing && typeof existing.confirmedAt === 'number' ? existing.confirmedAt : null;
  if (status === 'confirmed') {
    if (confirmedAt === null) {
      const alreadyConfirmedLegacy = existing && existingConfirmed && input.status === undefined;
      if (!alreadyConfirmedLegacy) confirmedAt = now;
    }
  } else {
    confirmedAt = null;
  }
  const record = Object.assign({}, existing || {}, {
    id: existing && existing.id ? existing.id : 'rel_' + key,
    fromId: existing && existing.fromId ? existing.fromId : noteId,
    toId: existing && existing.toId ? existing.toId : otherNoteId,
    pairKey: key,
    createdAt: existing && existing.createdAt ? existing.createdAt : new Date().toISOString(),
    relationType: relationType,
    description: description,
    source: source,
    status: status,
    updatedAt: now,
    confirmedAt: confirmedAt
  });
  if (existing) {
    const index = db.relations.indexOf(existing);
    db.relations.splice(index, 1, record);
  } else {
    db.relations.push(record);
  }
  applyRelationToNotes(db, record);
  DB.save(db);
  return record;
}

function proposeRelation(noteId, otherNoteId, patch) {
  const existing = findRelation(noteId, otherNoteId);
  if (existing) {
    const status = effectiveRelationStatus(existing);
    if (status === 'confirmed' || status === 'rejected') return existing;
  }
  const input = Object.assign({}, patch || {}, { source: 'ai', status: 'pending' });
  return saveRelationMeta(noteId, otherNoteId, input);
}

function confirmRelation(noteId, otherNoteId) {
  const existing = findRelation(noteId, otherNoteId);
  if (!existing) throw new Error('关系不存在');
  return saveRelationMeta(noteId, otherNoteId, { status: 'confirmed' }, { allowAiConfirmed: true });
}

function rejectRelation(noteId, otherNoteId) {
  const existing = findRelation(noteId, otherNoteId);
  if (!existing) throw new Error('关系不存在');
  return saveRelationMeta(noteId, otherNoteId, { status: 'rejected' }, { allowAiConfirmed: true });
}

function deleteRelation(noteId, otherNoteId) {
  const db = DB.load();
  const key = relationPairKey(noteId, otherNoteId);
  const existing = db.relations.find(function (rel) {
    return rel && relationPairKey(rel.fromId, rel.toId) === key;
  }) || null;
  if (existing) {
    const index = db.relations.indexOf(existing);
    if (index > -1) db.relations.splice(index, 1);
  }
  setNoteRelationId(db, noteId, otherNoteId, false);
  setNoteRelationId(db, otherNoteId, noteId, false);
  DB.save(db);
  return Boolean(existing);
}

function updateRelationMeta(noteId, otherNoteId, patch) {
  const existing = findRelation(noteId, otherNoteId);
  if (!existing) throw new Error('关系不存在');
  const input = patch && typeof patch === 'object' ? patch : {};
  return saveRelationMeta(noteId, otherNoteId, {
    relationType: input.relationType,
    description: input.description
  });
}

// 从 notes.relatedIds 派生关系边，供旧数据/旧备份兼容使用。
function relationsFromNotes(notes) {
  const result = [];
  const seen = {};
  (notes || []).forEach(function (note) {
    const ids = Array.isArray(note.relatedIds) ? note.relatedIds : [];
    ids.forEach(function (other) {
      if (!other || other === note.id) return;
      const key = relationPairKey(note.id, other);
      if (seen[key]) return;
      seen[key] = true;
      result.push({
        id: 'rel_' + key,
        fromId: note.id,
        toId: other,
        pairKey: key,
        createdAt: ''
      });
    });
  });
  return result;
}

// 导出时合并 relations 与 notes.relatedIds，保证旧数据也能带出关系边且不重复。
function collectRelationsForExport(db) {
  const map = {};
  (db.relations || []).forEach(function (rel) {
    if (!rel || !rel.fromId || !rel.toId || rel.fromId === rel.toId) return;
    const key = relationPairKey(rel.fromId, rel.toId);
    map[key] = Object.assign({}, rel, { pairKey: key });
  });
  relationsFromNotes(db.notes).forEach(function (rel) {
    if (!map[rel.pairKey]) map[rel.pairKey] = rel;
  });
  return Object.keys(map).map(function (key) { return map[key]; });
}

// 精简知识（brief）子字段，与云端 lib/validation.js 保持一致。
const BRIEF_KEYS = ['what', 'why', 'principle', 'relation', 'reflection', 'application', 'thought', 'summary'];
const QA_DIMENSION_KEYS = ['what', 'why', 'principle', 'relation', 'reflection', 'application', 'thought'];

// 精简知识：可选对象，本阶段不限制长度、不截断，仅清洗空值与换行。
// 返回 undefined 表示「未提供」（调用方据此保留旧值或不写字段）。
function normalizeBrief(value) {
  if (value === null || value === undefined) return undefined;
  if (typeof value !== 'object' || Array.isArray(value)) return undefined;
  const brief = {};
  BRIEF_KEYS.forEach(function (key) {
    brief[key] = String(value[key] === undefined || value[key] === null ? '' : value[key])
      .replace(/\u0000/g, '')
      .replace(/\r\n/g, '\n')
      .trim();
  });
  return brief;
}

function saveNote(input) {
  const db = DB.load();
  const now = new Date().toISOString();
  const existing = input.id ? db.notes.find(n => n.id === input.id) : null;
  const note = Object.assign({}, existing || {}, {
    title: String(input.title || '').trim(),
    categoryId: String(input.categoryId || ''),
    subCategoryId: String(input.subCategoryId || ''),
    thirdCategoryId: String(input.thirdCategoryId || ''),
    tags: normalizeTags(input.tags),
    importance: Number(input.importance || 3),
    status: input.status === 'draft' ? 'draft' : 'published',
    sourceText: String(input.sourceText || ''),
    what: String(input.what || ''),
    why: String(input.why || ''),
    principle: String(input.principle || ''),
    relation: String(input.relation || ''),
    reflection: String(input.reflection || ''),
    application: String(input.application || ''),
    thought: String(input.thought || ''),
    updatedAt: now
  });
  // 精简知识：仅当显式提供时才写入/覆盖；未提供时保留旧 brief（上面的 existing 展开已兜底）。
  const brief = normalizeBrief(input.brief);
  if (brief !== undefined) {
    note.brief = brief;
  }
  if (!note.id) {
    note.id = DB.uid('n');
    note.createdAt = now;
    note.reviewStatus = 'unmastered';
    note.reviewCount = 0;
    note.lastReviewedAt = null;
    note.reviewDate = input.reviewDate || DB.addDays(DB.todayKey(), 3);
    db.notes.unshift(note);
  } else if (existing) {
    if (input.reviewDate) {
      const reviewed = toDateKey(input.reviewDate);
      if (reviewed) note.reviewDate = reviewed;
    }
    Object.assign(existing, note);
  }
  DB.save(db);
  return note.id;
}

function updateNoteFields(id, patch) {
  const db = DB.load();
  const note = db.notes.find(n => n.id === id);
  if (!note) return null;
  Object.assign(note, patch || {});
  DB.save(db);
  return note;
}

// 精简知识独立保存：只更新 brief + updatedAt，不触碰七维/分类/标签/关联/复习字段。
function saveBrief(id, brief) {
  const db = DB.load();
  const note = db.notes.find(n => n.id === id);
  if (!note) return null;
  const normalized = normalizeBrief(brief);
  if (normalized === undefined) return note;
  note.brief = normalized;
  note.updatedAt = new Date().toISOString();
  DB.save(db);
  return note;
}

function deleteNote(id) {
  const db = DB.load();
  db.notes = db.notes.filter(n => n.id !== id);
  db.records = db.records.filter(r => r.noteId !== id);
  db.briefRecords = db.briefRecords.filter(r => r.noteId !== id);
  db.qaRecords = db.qaRecords.filter(r => r.noteId !== id);
  db.relations = db.relations.filter(r => r.fromId !== id && r.toId !== id);
  db.notes.forEach(function (note) {
    if (Array.isArray(note.relatedIds)) {
      note.relatedIds = note.relatedIds.filter(function (relatedId) { return relatedId !== id; });
    }
  });
  DB.save(db);
}

function normalizeTags(value) {
  let source = value;
  if (typeof source === 'string') source = source.split(/[,，;；#\s]+/);
  if (!Array.isArray(source)) source = [];
  const seen = {};
  const tags = [];
  source.forEach(function (item) {
    const tag = String(item || '').replace(/[#,，;；\s]+/g, ' ').trim().slice(0, 16);
    if (!tag) return;
    const key = tag.toLowerCase();
    if (seen[key]) return;
    seen[key] = true;
    tags.push(tag);
  });
  return tags.slice(0, 10);
}

// ---------- 答题记录（quiz_answer）----------
function listRecords() {
  return DB.load().records;
}

function addRecord(rec) {
  const db = DB.load();
  db.records.push(Object.assign({ id: DB.uid('qr'), type: 'quiz_answer', createdAt: new Date().toISOString() }, rec));
  DB.save(db);
}

// ---------- 精简知识复习记录（独立数组，type=brief_review，不影响正式复习）----------
function listBriefRecords() {
  return DB.load().briefRecords;
}

function addBriefRecord(rec) {
  const db = DB.load();
  db.briefRecords.push(Object.assign({
    id: DB.uid('br'),
    type: 'brief_review',
    createdAt: new Date().toISOString()
  }, rec));
  DB.save(db);
}

// ---------- 主观问答训练记录（独立于正式复习与精简复习）----------
function listQaRecords() {
  return DB.load().qaRecords;
}

function getQaRecord(id) {
  return DB.load().qaRecords.find(r => r.id === id) || null;
}

function addQaRecord(rec) {
  const db = DB.load();
  const now = new Date().toISOString();
  const record = Object.assign({
    id: DB.uid('qa'),
    type: 'qa_training',
    createdAt: now,
    updatedAt: now
  }, rec);
  db.qaRecords.push(record);
  DB.save(db);
  return record;
}

function updateQaRecord(id, patch) {
  const db = DB.load();
  const record = db.qaRecords.find(r => r.id === id);
  if (!record) return null;
  Object.assign(record, patch || {}, { id: record.id, type: 'qa_training', updatedAt: new Date().toISOString() });
  DB.save(db);
  return record;
}

function deleteQaRecord(id) {
  const db = DB.load();
  db.qaRecords = db.qaRecords.filter(r => r.id !== id);
  DB.save(db);
}

// ---------- 学习时长记录（learning_records）----------
function listLearning() {
  return DB.load().learning;
}

function addLearning(rec) {
  const db = DB.load();
  db.learning.push(Object.assign({
    id: DB.uid('lr'),
    type: 'learning',
    date: DB.todayKey(),
    createdAt: new Date().toISOString()
  }, rec));
  DB.save(db);
}

// ---------- 每日任务 ----------
function getDailyTask() {
  return DB.load().dailyTask;
}

function saveDailyTask(task) {
  const db = DB.load();
  db.dailyTask = task;
  DB.save(db);
}

// ---------- 今日选择题练习（独立命名空间，不覆盖 pkm_web_v1）----------
const DAILY_QUIZ_STORAGE_KEY = 'dailyQuizRecords';

function loadDailyQuizRecords() {
  try {
    const raw = localStorage.getItem(DAILY_QUIZ_STORAGE_KEY);
    if (!raw) return {};
    const parsed = JSON.parse(raw);
    if (!parsed || typeof parsed !== 'object' || Array.isArray(parsed)) return {};
    const records = {};
    Object.keys(parsed).forEach(function (key) {
      if (parsed[key] && typeof parsed[key] === 'object') records[key] = parsed[key];
    });
    return records;
  } catch (e) {
    console.error('[pkm-web] daily quiz load failed', e);
    return {};
  }
}

function listDailyQuizRecords() {
  return loadDailyQuizRecords();
}

function getDailyQuizRecord(date) {
  const key = String(date || '');
  if (!key) return null;
  const records = loadDailyQuizRecords();
  return records[key] || null;
}

function saveDailyQuizRecord(record) {
  if (!record || !record.date) return null;
  const records = loadDailyQuizRecords();
  records[record.date] = record;
  try {
    localStorage.setItem(DAILY_QUIZ_STORAGE_KEY, JSON.stringify(records));
  } catch (e) {
    console.error('[pkm-web] daily quiz save failed', e);
  }
  return record;
}

function saveDailyQuizRecords(records) {
  const clean = {};
  Object.keys(records || {}).forEach(function (date) {
    const record = records[date];
    if (record && typeof record === 'object' && !Array.isArray(record)) clean[date] = record;
  });
  try {
    localStorage.setItem(DAILY_QUIZ_STORAGE_KEY, JSON.stringify(clean));
  } catch (e) {
    console.error('[pkm-web] daily quiz save failed', e);
  }
  return clean;
}

function isValidDailyQuizDateKey(key) {
  if (typeof key !== 'string' || !/^\d{4}-\d{2}-\d{2}$/.test(key)) return false;
  const date = new Date(key + 'T00:00:00');
  if (isNaN(date.getTime())) return false;
  return date.getFullYear() === Number(key.slice(0, 4)) &&
    date.getMonth() + 1 === Number(key.slice(5, 7)) &&
    date.getDate() === Number(key.slice(8, 10));
}

function isStringArray(value) {
  return Array.isArray(value) && value.every(function (item) { return typeof item === 'string'; });
}

function validateDailyQuizRecord(date, record) {
  const prefix = 'dailyQuizRecords[' + date + ']';
  if (!isPlainObject(record)) throw new Error(prefix + ' 必须是对象');
  if (record.date !== date) throw new Error(prefix + '.date 必须与日期键一致');
  if (!Array.isArray(record.questionIds) || !Array.isArray(record.questions)) {
    throw new Error(prefix + ' 缺少 questionIds/questions 数组');
  }
  if (record.questionIds.length !== record.questions.length) {
    throw new Error(prefix + ' 的 questionIds 与 questions 数量不一致');
  }
  const seenIds = {};
  record.questions.forEach(function (question, index) {
    const qPrefix = prefix + '.questions[' + index + ']';
    if (!isPlainObject(question)) throw new Error(qPrefix + ' 必须是对象');
    if (typeof question.id !== 'string' || !question.id) throw new Error(qPrefix + '.id 无效');
    if (question.id !== record.questionIds[index]) {
      throw new Error(prefix + ' 的 questionIds 与 questions 顺序不一致');
    }
    if (seenIds[question.id]) throw new Error(prefix + ' 存在重复题目 ID: ' + question.id);
    seenIds[question.id] = true;
    if (typeof question.noteId !== 'string' || !question.noteId) throw new Error(qPrefix + '.noteId 无效');
    if (typeof question.field !== 'string' || !question.field) throw new Error(qPrefix + '.field 无效');
    if (typeof question.stem !== 'string') throw new Error(qPrefix + '.stem 无效');
    if (!Array.isArray(question.options) || !question.options.length) {
      throw new Error(qPrefix + '.options 无效');
    }
    question.options.forEach(function (option, optionIndex) {
      if (!isPlainObject(option) || typeof option.key !== 'string' || typeof option.text !== 'string') {
        throw new Error(qPrefix + '.options[' + optionIndex + '] 无效');
      }
    });
    if (typeof question.answerKey !== 'string' || typeof question.answerText !== 'string') {
      throw new Error(qPrefix + ' 缺少有效答案字段');
    }
  });
  if (!isPlainObject(record.answers)) throw new Error(prefix + '.answers 必须是对象');
  const answerIds = Object.keys(record.answers);
  answerIds.forEach(function (questionId) {
    if (!seenIds[questionId]) throw new Error(prefix + ' 的 answers 引用了不存在的题目: ' + questionId);
    const answer = record.answers[questionId];
    const aPrefix = prefix + '.answers.' + questionId;
    if (!isPlainObject(answer)) throw new Error(aPrefix + ' 必须是对象');
    if (typeof answer.questionId !== 'string' || answer.questionId !== questionId) {
      throw new Error(aPrefix + '.questionId 无效');
    }
    if (typeof answer.correct !== 'boolean') throw new Error(aPrefix + '.correct 必须是布尔值');
    ['selectedKey', 'selectedText', 'answerKey', 'answerText'].forEach(function (key) {
      if (typeof answer[key] !== 'string') throw new Error(aPrefix + '.' + key + ' 无效');
    });
    if (answer.explanation !== undefined && typeof answer.explanation !== 'string') {
      throw new Error(aPrefix + '.explanation 无效');
    }
    if (answer.answeredAt !== undefined && typeof answer.answeredAt !== 'string') {
      throw new Error(aPrefix + '.answeredAt 无效');
    }
  });
  const expectedCompletedCount = answerIds.length;
  const expectedCorrectCount = answerIds.filter(function (questionId) {
    return record.answers[questionId].correct === true;
  }).length;
  const expectedWrongCount = answerIds.filter(function (questionId) {
    return record.answers[questionId].correct === false;
  }).length;
  const expectedAccuracy = expectedCompletedCount
    ? Math.round(expectedCorrectCount * 100 / expectedCompletedCount)
    : 0;
  const expectedStatus = record.questions.length === 0
    ? 'empty'
    : (expectedCompletedCount >= record.questions.length ? 'completed' : 'in_progress');
  if (record.completedCount !== expectedCompletedCount) {
    throw new Error(prefix + '.completedCount 与已回答题目数量不一致');
  }
  if (record.correctCount !== expectedCorrectCount) {
    throw new Error(prefix + '.correctCount 与答对数量不一致');
  }
  if (record.wrongCount !== expectedWrongCount) {
    throw new Error(prefix + '.wrongCount 与答错数量不一致');
  }
  if (record.accuracy !== expectedAccuracy) {
    throw new Error(prefix + '.accuracy 与正确率不一致');
  }
  if (record.status !== expectedStatus) {
    throw new Error(prefix + '.status 与题目数量/完成数量不一致');
  }
  if (record.answerIds !== undefined) {
    if (!isStringArray(record.answerIds)) throw new Error(prefix + '.answerIds 无效');
    const expected = answerIds.slice().sort();
    const actual = record.answerIds.slice().sort();
    if (JSON.stringify(expected) !== JSON.stringify(actual)) {
      throw new Error(prefix + '.answerIds 与 answers 不一致');
    }
  }
  if (record.completedIds !== undefined) {
    if (!isStringArray(record.completedIds)) throw new Error(prefix + '.completedIds 无效');
    const expected = answerIds.slice().sort();
    const actual = record.completedIds.slice().sort();
    if (JSON.stringify(expected) !== JSON.stringify(actual)) {
      throw new Error(prefix + '.completedIds 与 answers 不一致');
    }
  }
  ['completedCount', 'correctCount', 'wrongCount'].forEach(function (key) {
    if (record[key] !== undefined && (!Number.isFinite(record[key]) || record[key] < 0)) {
      throw new Error(prefix + '.' + key + ' 无效');
    }
  });
  if (record.accuracy !== undefined &&
    (!Number.isFinite(record.accuracy) || record.accuracy < 0 || record.accuracy > 100)) {
    throw new Error(prefix + '.accuracy 无效');
  }
  if (record.status !== undefined && ['empty', 'in_progress', 'completed'].indexOf(record.status) < 0) {
    throw new Error(prefix + '.status 无效');
  }
  if (record.createdAt !== undefined && typeof record.createdAt !== 'string') {
    throw new Error(prefix + '.createdAt 无效');
  }
  if (record.updatedAt !== undefined && typeof record.updatedAt !== 'string') {
    throw new Error(prefix + '.updatedAt 无效');
  }
}

function validateDailyQuizRecords(records) {
  if (!isPlainObject(records)) throw new Error('dailyQuizRecords 必须是对象');
  Object.keys(records).forEach(function (date) {
    if (!isValidDailyQuizDateKey(date)) throw new Error('dailyQuizRecords 日期键无效: ' + date);
    validateDailyQuizRecord(date, records[date]);
  });
  return records;
}

function restoreStorageValue(key, raw) {
  if (raw === null) {
    if (typeof localStorage.removeItem === 'function') localStorage.removeItem(key);
    else localStorage.setItem(key, '');
  } else {
    localStorage.setItem(key, raw);
  }
}

// ---------- 错题重练（独立命名空间，不写入正式 records / dailyQuizRecords）----------
const WRONG_RETRY_STORAGE_KEY = 'wrongBookRetrySessions';

const WrongRetry = (function () {
  const VERSION = 1;
  const STATUS = {
    IN_PROGRESS: 'in_progress',
    COMPLETED: 'completed',
    ABANDONED: 'abandoned'
  };

  function blankStore() {
    return { version: VERSION, sessions: {} };
  }

  function isPlainObject(value) {
    return Boolean(value) && typeof value === 'object' && !Array.isArray(value);
  }

  function text(value) {
    return value === undefined || value === null ? '' : String(value);
  }

  function clone(value) {
    if (value === undefined) return undefined;
    return JSON.parse(JSON.stringify(value));
  }

  function nowIso(options) {
    if (options && options.now) {
      const value = text(options.now);
      if (value) return value;
    }
    return new Date().toISOString();
  }

  function validQuestionSnapshot(snapshot, questionId) {
    if (!isPlainObject(snapshot)) return false;
    if (text(snapshot.id) !== text(questionId)) return false;
    if (typeof snapshot.stem !== 'string' || !snapshot.stem) return false;
    if (!Array.isArray(snapshot.options) || !snapshot.options.length) return false;
    if (!text(snapshot.answerKey) && !text(snapshot.answerText)) return false;
    return true;
  }

  function validateAnswer(answer) {
    if (!isPlainObject(answer)) throw new Error('重练答案必须是对象');
    if (!text(answer.eventId)) throw new Error('重练答案缺少 eventId');
    if (typeof answer.correct !== 'boolean') throw new Error('重练答案 correct 无效');
    if (typeof answer.selectedKey !== 'string' || typeof answer.selectedText !== 'string') {
      throw new Error('重练答案选择内容无效');
    }
    if (typeof answer.answerKey !== 'string' || typeof answer.answerText !== 'string') {
      throw new Error('重练答案标准答案无效');
    }
    if (typeof answer.explanation !== 'string') throw new Error('重练答案解析无效');
    if (!text(answer.answeredAt) || !Number.isFinite(Date.parse(answer.answeredAt))) {
      throw new Error('重练答案答题时间无效');
    }
  }

  function validateStoreData(store) {
    if (!isPlainObject(store)) throw new Error('重练记录根对象无效');
    if (store.version !== VERSION) throw new Error('重练记录版本不兼容');
    if (!isPlainObject(store.sessions)) throw new Error('重练会话集合无效');
    Object.keys(store.sessions).forEach(function (sessionId) {
      const session = store.sessions[sessionId];
      if (!isPlainObject(session)) throw new Error('重练会话无效: ' + sessionId);
      if (text(session.id) !== sessionId) throw new Error('重练会话 ID 不一致: ' + sessionId);
      if ([STATUS.IN_PROGRESS, STATUS.COMPLETED, STATUS.ABANDONED].indexOf(session.status) < 0) {
        throw new Error('重练会话状态无效: ' + sessionId);
      }
      if (typeof session.startedAt !== 'string' || !session.startedAt) {
        throw new Error('重练会话开始时间无效: ' + sessionId);
      }
      if (typeof session.completedAt !== 'string') throw new Error('重练会话完成时间无效');
      if (typeof session.abandonedAt !== 'string') throw new Error('重练会话放弃时间无效');
      if (typeof session.updatedAt !== 'string') throw new Error('重练会话更新时间无效');
      if (!Array.isArray(session.items) || !session.items.length) {
        throw new Error('重练会话题目列表无效: ' + sessionId);
      }
      if (!Number.isInteger(session.currentIndex) ||
        session.currentIndex < 0 || session.currentIndex >= session.items.length) {
        throw new Error('重练会话当前题目索引无效: ' + sessionId);
      }
      const seenItems = {};
      let allAnswered = true;
      session.items.forEach(function (item, index) {
        if (!isPlainObject(item)) throw new Error('重练题目项无效: ' + sessionId + '#' + index);
        if (!text(item.itemId)) throw new Error('重练题目项缺少 itemId');
        if (seenItems[item.itemId]) throw new Error('重练题目项 itemId 重复: ' + item.itemId);
        seenItems[item.itemId] = true;
        if (!text(item.questionId)) throw new Error('重练题目项缺少 questionId');
        if (!validQuestionSnapshot(item.questionSnapshot, item.questionId)) {
          throw new Error('重练题目快照无效: ' + item.questionId);
        }
        if (item.answer === null || item.answer === undefined) {
          allAnswered = false;
        } else {
          validateAnswer(item.answer);
        }
      });
      if (session.status === STATUS.COMPLETED) {
        if (!allAnswered) throw new Error('已完成重练会话仍有未答题');
        if (!session.completedAt) throw new Error('已完成重练会话缺少完成时间');
      }
      if (session.status === STATUS.ABANDONED && !session.abandonedAt) {
        throw new Error('已放弃重练会话缺少放弃时间');
      }
      if (session.status === STATUS.IN_PROGRESS && (session.completedAt || session.abandonedAt)) {
        throw new Error('进行中重练会话状态时间不一致');
      }
    });
    return store;
  }

  function readStore() {
    const raw = localStorage.getItem(WRONG_RETRY_STORAGE_KEY);
    if (raw === null) return { ok: true, store: blankStore() };
    try {
      const parsed = JSON.parse(raw);
      validateStoreData(parsed);
      return { ok: true, store: parsed };
    } catch (error) {
      return {
        ok: false,
        error: error && error.message ? error.message : '重练记录解析失败',
        store: blankStore()
      };
    }
  }

  function requireStore() {
    const result = readStore();
    if (!result.ok) {
      throw new Error('重练记录数据不可用，原始数据未被覆盖：' + (result.error || ''));
    }
    return result.store;
  }

  function saveStore(store) {
    validateStoreData(store);
    localStorage.setItem(WRONG_RETRY_STORAGE_KEY, JSON.stringify(store));
    return store;
  }

  function sortedSessions(store) {
    return Object.keys(store.sessions).map(function (id) { return store.sessions[id]; })
      .sort(function (a, b) {
        const at = text(a.startedAt);
        const bt = text(b.startedAt);
        if (at !== bt) return at < bt ? 1 : -1;
        return text(a.id).localeCompare(text(b.id));
      });
  }

  function listSessions() {
    const result = readStore();
    if (!result.ok) return [];
    return sortedSessions(result.store).map(clone);
  }

  function getSession(sessionId) {
    const result = readStore();
    if (!result.ok) return null;
    const session = result.store.sessions[text(sessionId)];
    return session ? clone(session) : null;
  }

  function activeSessionFromStore(store) {
    const list = sortedSessions(store).filter(function (session) {
      return session.status === STATUS.IN_PROGRESS;
    });
    return list.length ? list[0] : null;
  }

  function getActiveSession() {
    const result = readStore();
    if (!result.ok) return null;
    const session = activeSessionFromStore(result.store);
    return session ? clone(session) : null;
  }

  function startSession(entries, options) {
    const store = requireStore();
    const active = activeSessionFromStore(store);
    if (active) return { session: clone(active), resumed: true, skipped: 0 };
    const list = Array.isArray(entries) ? entries : [];
    const seen = {};
    const items = [];
    let skipped = 0;
    list.forEach(function (entry) {
      const questionId = text(entry && (entry.questionId || entry.id));
      const snapshotSource = entry && (entry.question || entry.questionSnapshot);
      const snapshot = isPlainObject(snapshotSource) ? clone(snapshotSource) : null;
      if (!questionId || seen[questionId] || !validQuestionSnapshot(snapshot, questionId)) {
        skipped += 1;
        return;
      }
      seen[questionId] = true;
      items.push({
        itemId: DB.uid('wri'),
        questionId: questionId,
        noteId: text(entry.noteId) || text(snapshot.noteId),
        field: text(entry.field) || text(snapshot.field),
        questionSource: text(entry.questionSource || entry.source),
        questionSnapshot: snapshot,
        answer: null
      });
    });
    if (!items.length) throw new Error('没有可重练的题目快照');
    const startedAt = nowIso(options);
    let currentIndex = Number(options && options.startIndex);
    if (!Number.isInteger(currentIndex) || currentIndex < 0 || currentIndex >= items.length) currentIndex = 0;
    const session = {
      id: DB.uid('wrs'),
      type: 'wrong_retry',
      status: STATUS.IN_PROGRESS,
      startedAt: startedAt,
      completedAt: '',
      abandonedAt: '',
      updatedAt: startedAt,
      currentIndex: currentIndex,
      items: items
    };
    store.sessions[session.id] = session;
    saveStore(store);
    return { session: clone(session), resumed: false, skipped: skipped };
  }

  function answerItem(sessionId, itemId, selectedKey, selectedText, options) {
    const store = requireStore();
    const session = store.sessions[text(sessionId)];
    if (!session) throw new Error('重练会话不存在');
    const item = session.items.find(function (entry) { return entry.itemId === text(itemId); });
    if (!item) throw new Error('重练题目不存在');
    if (item.answer) return { session: clone(session), duplicate: true };
    if (session.status !== STATUS.IN_PROGRESS) throw new Error('重练会话当前不可答题');
    if (typeof Questions === 'undefined' || !Questions || typeof Questions.gradeQuestion !== 'function') {
      throw new Error('判题模块不可用');
    }
    const graded = Questions.gradeQuestion(item.questionSnapshot, selectedKey, selectedText);
    if (!graded) throw new Error('答案无效，请重新选择');
    const answeredAt = nowIso(options);
    item.answer = {
      eventId: DB.uid('wre'),
      answeredAt: answeredAt,
      selectedKey: graded.selectedKey,
      selectedText: graded.selectedText,
      correct: graded.correct === true,
      answerKey: text(item.questionSnapshot.answerKey),
      answerText: text(item.questionSnapshot.answerText),
      explanation: text(item.questionSnapshot.explanation)
    };
    session.updatedAt = answeredAt;
    if (session.items.every(function (entry) { return Boolean(entry.answer); })) {
      session.status = STATUS.COMPLETED;
      session.completedAt = answeredAt;
    }
    saveStore(store);
    return { session: clone(session), duplicate: false };
  }

  function advanceSession(sessionId, options) {
    const store = requireStore();
    const session = store.sessions[text(sessionId)];
    if (!session) throw new Error('重练会话不存在');
    if (session.status !== STATUS.IN_PROGRESS) return { session: clone(session), hasNext: false };
    const current = session.items[session.currentIndex];
    if (!current || !current.answer) throw new Error('当前题目尚未作答');
    let nextIndex = -1;
    for (let i = session.currentIndex + 1; i < session.items.length; i += 1) {
      if (!session.items[i].answer) { nextIndex = i; break; }
    }
    if (nextIndex < 0) {
      for (let i = 0; i < session.currentIndex; i += 1) {
        if (!session.items[i].answer) { nextIndex = i; break; }
      }
    }
    if (nextIndex < 0) return { session: clone(session), hasNext: false };
    session.currentIndex = nextIndex;
    session.updatedAt = nowIso(options);
    saveStore(store);
    return { session: clone(session), hasNext: true };
  }

  function completeSession(sessionId, options) {
    const store = requireStore();
    const session = store.sessions[text(sessionId)];
    if (!session) throw new Error('重练会话不存在');
    if (session.status === STATUS.COMPLETED) return clone(session);
    if (session.status !== STATUS.IN_PROGRESS) throw new Error('当前重练会话不可完成');
    if (session.items.some(function (item) { return !item.answer; })) {
      throw new Error('仍有未完成的重练题目');
    }
    const completedAt = nowIso(options);
    session.status = STATUS.COMPLETED;
    session.completedAt = completedAt;
    session.updatedAt = completedAt;
    saveStore(store);
    return clone(session);
  }

  function abandonSession(sessionId, options) {
    const store = requireStore();
    const session = store.sessions[text(sessionId)];
    if (!session) throw new Error('重练会话不存在');
    if (session.status === STATUS.ABANDONED) return clone(session);
    if (session.status !== STATUS.IN_PROGRESS) throw new Error('当前重练会话不可放弃');
    const abandonedAt = nowIso(options);
    session.status = STATUS.ABANDONED;
    session.abandonedAt = abandonedAt;
    session.updatedAt = abandonedAt;
    saveStore(store);
    return clone(session);
  }

  function stats() {
    const result = readStore();
    const empty = {
      sessionCount: 0,
      questionCount: 0,
      correctCount: 0,
      wrongCount: 0,
      accuracy: 0,
      lastRetryAt: ''
    };
    if (!result.ok) return empty;
    const completed = Object.keys(result.store.sessions).map(function (id) {
      return result.store.sessions[id];
    }).filter(function (session) { return session.status === STATUS.COMPLETED; });
    let questionCount = 0;
    let correctCount = 0;
    let wrongCount = 0;
    let lastRetryAt = '';
    completed.forEach(function (session) {
      if (session.completedAt && (!lastRetryAt || session.completedAt > lastRetryAt)) {
        lastRetryAt = session.completedAt;
      }
      session.items.forEach(function (item) {
        if (!item.answer) return;
        questionCount += 1;
        if (item.answer.correct === true) correctCount += 1;
        else wrongCount += 1;
      });
    });
    return {
      sessionCount: completed.length,
      questionCount: questionCount,
      correctCount: correctCount,
      wrongCount: wrongCount,
      accuracy: questionCount ? Math.round(correctCount * 100 / questionCount) : 0,
      lastRetryAt: lastRetryAt
    };
  }

  function getStoreStatus() {
    const result = readStore();
    return { ok: result.ok, error: result.error || '', version: VERSION };
  }

  function getExportState() {
    const result = readStore();
    return { ok: result.ok, error: result.error || '', store: result.ok ? clone(result.store) : null };
  }

  function validateImport(raw) {
    validateStoreData(raw);
    return clone(raw);
  }

  function remapImportNoteIds(store, noteIdMap, ambiguousNoteIds) {
    validateStoreData(store);
    const output = clone(store);
    Object.keys(output.sessions).forEach(function (sessionId) {
      output.sessions[sessionId].items.forEach(function (item) {
        const snapshot = item.questionSnapshot;
        const sourceNoteId = text(item.noteId) || text(snapshot && snapshot.noteId);
        if (!sourceNoteId) return;
        if (ambiguousNoteIds && ambiguousNoteIds[sourceNoteId]) {
          item.noteIdRemapPending = true;
          return;
        }
        const mapped = noteIdMap && noteIdMap[sourceNoteId];
        if (!mapped || mapped === sourceNoteId) return;
        if (!item.noteIdOriginal) item.noteIdOriginal = sourceNoteId;
        item.noteId = mapped;
        if (snapshot && text(snapshot.noteId)) {
          if (!snapshot.noteIdOriginal) snapshot.noteIdOriginal = sourceNoteId;
          snapshot.noteId = mapped;
        }
      });
    });
    validateStoreData(output);
    return output;
  }

  return {
    VERSION: VERSION,
    STATUS: STATUS,
    blankStore: blankStore,
    getStoreStatus: getStoreStatus,
    getActiveSession: getActiveSession,
    getSession: getSession,
    listSessions: listSessions,
    startSession: startSession,
    answerItem: answerItem,
    advanceSession: advanceSession,
    completeSession: completeSession,
    abandonSession: abandonSession,
    stats: stats,
    getExportState: getExportState,
    validateImport: validateImport,
    remapImportNoteIds: remapImportNoteIds
  };
})();

function writeImportStorage(mainJson, dailyJson, wrongRetryJson) {
  const entries = [];
  if (mainJson !== null) entries.push({ key: STORAGE_KEY, value: mainJson });
  if (dailyJson !== null) entries.push({ key: DAILY_QUIZ_STORAGE_KEY, value: dailyJson });
  if (wrongRetryJson !== null && wrongRetryJson !== undefined) {
    entries.push({ key: WRONG_RETRY_STORAGE_KEY, value: wrongRetryJson });
  }
  if (!entries.length) return;
  const previous = entries.map(function (entry) {
    return { key: entry.key, value: localStorage.getItem(entry.key) };
  });
  try {
    entries.forEach(function (entry) { localStorage.setItem(entry.key, entry.value); });
  } catch (error) {
    let rollbackError = null;
    previous.forEach(function (entry) {
      try { restoreStorageValue(entry.key, entry.value); }
      catch (rollbackFailure) { rollbackError = rollbackFailure; }
    });
    const message = '导入保存失败，原数据已尽量恢复：' + (error && error.message ? error.message : String(error));
    throw new Error(message + (rollbackError ? '（恢复失败：' + rollbackError.message + '）' : ''));
  }
}

// ---------- 设置 ----------
function getSettings() {
  return DB.load().settings;
}

function saveSettings(patch) {
  const db = DB.load();
  db.settings = Object.assign({}, db.settings, patch);
  DB.save(db);
}

// ---------- 导出 / 导入 ----------
function exportJSON() {
  const db = DB.load();
  const relations = collectRelationsForExport(db);
  const dailyQuizRecords = loadDailyQuizRecords();
  const wrongRetryState = WrongRetry.getExportState();
  return JSON.stringify({
    format: 'pkm-backup',
    version: 1,
    exportedAt: new Date().toISOString(),
    app: { name: '李鹏飞知识管理 PKM（网页版）', version: '1.0.0' },
    summary: {
      notes: db.notes.length,
      reviewRecords: db.records.length,
      briefReviewRecords: db.briefRecords.length,
      qaRecords: db.qaRecords.length,
      relations: relations.length,
      learningRecords: db.learning.length,
      dailyQuizDays: Object.keys(dailyQuizRecords).length,
      wrongRetrySessions: wrongRetryState.ok ? Object.keys(wrongRetryState.store.sessions).length : 0
    },
    data: {
      notes: db.notes.map(cleanForExport),
      review_records: db.records.map(cleanForExport),
      brief_review_records: db.briefRecords.map(cleanForExport),
      qa_records: db.qaRecords.map(cleanForExport),
      relations: relations.map(cleanForExport),
      learning_records: db.learning.map(cleanForExport)
    },
    web: {
      settings: db.settings,
      dailyTask: db.dailyTask,
      dailyQuizRecords: dailyQuizRecords,
      wrongRetrySessions: wrongRetryState.ok ? wrongRetryState.store : undefined
    }
  }, null, 2);
}

function cleanForExport(doc) {
  const out = {};
  Object.keys(doc || {}).forEach(function (k) {
    if (k === '_openid' || k === '_id') return;
    out[k] = doc[k];
  });
  return out;
}

// ---------- 导入解析（兼容标准 JSON / JSON 数组 / NDJSON / 多个拼接 JSON）----------
function parseImportText(text) {
  let raw = String(text === undefined || text === null ? '' : text);
  if (raw.charCodeAt(0) === 0xFEFF) raw = raw.slice(1); // 去 BOM
  raw = raw.trim();
  if (!raw) throw new Error('文件内容为空');
  try {
    return JSON.parse(raw);
  } catch (firstError) {
    // NDJSON：每行一个 JSON 对象（数据库控制台/逐行导出常见）
    const lines = raw.split(/\r?\n/).map(function (s) { return s.trim(); }).filter(Boolean);
    if (lines.length > 1) {
      const items = [];
      let ok = true;
      for (let i = 0; i < lines.length; i++) {
        try { items.push(JSON.parse(lines[i])); }
        catch (e) { ok = false; break; }
      }
      if (ok && items.length) return items.length === 1 ? items[0] : items;
    }
    // 多个 JSON 值直接拼接（无换行或跨行）
    const values = scanJsonValues(raw);
    if (values.length > 1) return values;
    throw new Error('不是有效的 JSON：' + firstError.message);
  }
}

// 扫描字符串中的多个顶层 JSON 值（支持对象/数组/基本值）
function scanJsonValues(text) {
  const values = [];
  const n = text.length;
  let i = 0;
  while (i < n) {
    while (i < n && /[\s,]/.test(text[i])) i++;
    if (i >= n) break;
    const start = i;
    const ch = text[i];
    if (ch === '{' || ch === '[') {
      let depth = 0;
      let inString = false;
      let escaped = false;
      let end = -1;
      for (; i < n; i++) {
        const c = text[i];
        if (inString) {
          if (escaped) escaped = false;
          else if (c === '\\') escaped = true;
          else if (c === '"') inString = false;
        } else if (c === '"') {
          inString = true;
        } else if (c === '{' || c === '[') {
          depth++;
        } else if (c === '}' || c === ']') {
          depth--;
          if (depth === 0) { end = i + 1; break; }
        }
      }
      if (end < 0) return [];
      try { values.push(JSON.parse(text.slice(start, end))); }
      catch (e) { return []; }
      i = end;
    } else {
      while (i < n && !/[\s,]/.test(text[i])) i++;
      try { values.push(JSON.parse(text.slice(start, i))); }
      catch (e) { return []; }
    }
  }
  return values;
}

function isPlainObject(v) {
  return v !== null && typeof v === 'object' && !Array.isArray(v);
}

// 把各种日期值规范成 YYYY-MM-DD（兼容旧备份里的 ISO 时间 / 时间戳）
function toDateKey(value) {
  if (value === undefined || value === null || value === '') return '';
  if (typeof value === 'string') {
    const m = value.match(/^(\d{4})-(\d{2})-(\d{2})$/);
    if (m) return value;
    const d = new Date(value);
    if (!isNaN(d.getTime())) {
      const p = function (n) { return n < 10 ? '0' + n : String(n); };
      return d.getFullYear() + '-' + p(d.getMonth() + 1) + '-' + p(d.getDate());
    }
    const head = value.match(/^(\d{4}-\d{2}-\d{2})/);
    return head ? head[1] : '';
  }
  if (typeof value === 'number') {
    const d = new Date(value);
    if (!isNaN(d.getTime())) {
      const p = function (n) { return n < 10 ? '0' + n : String(n); };
      return d.getFullYear() + '-' + p(d.getMonth() + 1) + '-' + p(d.getDate());
    }
    return '';
  }
  if (isPlainObject(value) && value.$date !== undefined) return toDateKey(value.$date);
  return '';
}

// 把各种日期时间值规范成 ISO 字符串（用于训练时间）
function toDateTimeISO(value) {
  if (value === undefined || value === null || value === '') return '';
  if (isPlainObject(value) && value.$date !== undefined) value = value.$date;
  const d = new Date(value);
  return isNaN(d.getTime()) ? '' : d.toISOString();
}

// 旧备份记录（答题记录）：有 noteId / correct / type=quiz_answer
function looksLikeRecord(obj) {
  return isPlainObject(obj) && obj.type !== 'brief_review' && obj.type !== 'qa_training' &&
    (typeof obj.noteId === 'string' || typeof obj.correct === 'boolean' || obj.type === 'quiz_answer');
}

// 精简复习记录：独立类型，不能混入正式答题记录
function looksLikeBriefRecord(obj) {
  return isPlainObject(obj) && (obj.type === 'brief_review' || obj.briefRating !== undefined);
}

// 主观问答训练记录：独立类型，不能混入正式答题或精简复习记录
function looksLikeQaRecord(obj) {
  return isPlainObject(obj) && (obj.type === 'qa_training' || obj.trainedAt !== undefined ||
    obj.mastered !== undefined || obj.weak !== undefined || obj.nextSteps !== undefined);
}

// 知识关联边：有 fromId/toId 或 pairKey，不能误当知识卡片
function looksLikeRelation(obj) {
  return isPlainObject(obj) && (
    (obj.fromId !== undefined && obj.toId !== undefined) ||
    obj.pairKey !== undefined
  );
}

function looksLikeLearning(obj) {
  return isPlainObject(obj) && obj.type !== 'quiz_answer' && obj.noteId === undefined &&
    (obj.type === 'learning' || typeof obj.minutes === 'number');
}

// 知识卡片：有标题/正文/七维等字段且不是答题记录
function looksLikeNote(obj) {
  if (!isPlainObject(obj) || looksLikeRecord(obj) || looksLikeQaRecord(obj) || looksLikeRelation(obj)) return false;
  return obj.title !== undefined || obj.sourceText !== undefined || obj.what !== undefined ||
    obj.principle !== undefined || obj.reviewDate !== undefined || obj.categoryId !== undefined;
}

// 从任意结构（备份 wrapper / 数组 / NDJSON 数组 / 单条文档）收集 notes 与 records
function collectImportPayload(parsed) {
  const notes = [];
  const records = [];
  const briefRecords = [];
  const qaRecords = [];
  const relations = [];
  const learning = [];
  let settings = null;
  let dailyTask = null;
  let dailyQuizRecords;
  let wrongRetrySessions;
  let hasMainPayload = false;

  function addNote(raw) { if (isPlainObject(raw)) notes.push(raw); }
  function addBrief(raw) { if (isPlainObject(raw)) briefRecords.push(raw); }
  function addQa(raw) { if (isPlainObject(raw)) qaRecords.push(raw); }
  function addRelation(raw) { if (isPlainObject(raw)) relations.push(raw); }
  function addRecord(raw) {
    if (!isPlainObject(raw)) return;
    if (raw.type === 'brief_review') addBrief(raw);
    else if (raw.type === 'qa_training') addQa(raw);
    else records.push(raw);
  }
  function addLearning(raw) { if (isPlainObject(raw)) learning.push(raw); }

  function addContainer(obj) {
    if (!isPlainObject(obj)) return;
    if (isPlainObject(obj.web)) {
      if (obj.web.settings) settings = obj.web.settings;
      if (obj.web.dailyTask) dailyTask = obj.web.dailyTask;
      if (Object.prototype.hasOwnProperty.call(obj.web, 'settings')) hasMainPayload = true;
      if (Object.prototype.hasOwnProperty.call(obj.web, 'dailyTask')) hasMainPayload = true;
      if (Object.prototype.hasOwnProperty.call(obj.web, 'dailyQuizRecords')) {
        dailyQuizRecords = obj.web.dailyQuizRecords;
      }
      if (Object.prototype.hasOwnProperty.call(obj.web, 'wrongRetrySessions')) {
        wrongRetrySessions = obj.web.wrongRetrySessions;
      }
    }
    if (Object.prototype.hasOwnProperty.call(obj, 'dailyQuizRecords')) {
      dailyQuizRecords = obj.dailyQuizRecords;
    }
    if (Object.prototype.hasOwnProperty.call(obj, 'daily_quiz_records')) {
      dailyQuizRecords = obj.daily_quiz_records;
    }
    if (Object.prototype.hasOwnProperty.call(obj, 'wrongRetrySessions')) {
      wrongRetrySessions = obj.wrongRetrySessions;
    }
    if (Object.prototype.hasOwnProperty.call(obj, 'wrong_retry_sessions')) {
      wrongRetrySessions = obj.wrong_retry_sessions;
    }
    if (Array.isArray(obj.notes)) { hasMainPayload = true; obj.notes.forEach(addNote); }
    if (Array.isArray(obj.review_records)) { hasMainPayload = true; obj.review_records.forEach(addRecord); }
    if (Array.isArray(obj.reviewRecords)) { hasMainPayload = true; obj.reviewRecords.forEach(addRecord); }
    if (Array.isArray(obj.records)) { hasMainPayload = true; obj.records.forEach(addRecord); }
    if (Array.isArray(obj.brief_review_records)) { hasMainPayload = true; obj.brief_review_records.forEach(addBrief); }
    if (Array.isArray(obj.briefReviewRecords)) { hasMainPayload = true; obj.briefReviewRecords.forEach(addBrief); }
    if (Array.isArray(obj.briefRecords)) { hasMainPayload = true; obj.briefRecords.forEach(addBrief); }
    if (Array.isArray(obj.qa_records)) { hasMainPayload = true; obj.qa_records.forEach(addQa); }
    if (Array.isArray(obj.qaRecords)) { hasMainPayload = true; obj.qaRecords.forEach(addQa); }
    if (Array.isArray(obj.relations)) { hasMainPayload = true; obj.relations.forEach(addRelation); }
    if (Array.isArray(obj.relationRecords)) { hasMainPayload = true; obj.relationRecords.forEach(addRelation); }
    if (Array.isArray(obj.learning_records)) { hasMainPayload = true; obj.learning_records.forEach(addLearning); }
    if (Array.isArray(obj.learningRecords)) { hasMainPayload = true; obj.learningRecords.forEach(addLearning); }
    if (isPlainObject(obj.data)) addContainer(obj.data);
  }

  if (Array.isArray(parsed)) {
    parsed.forEach(function (item) {
      if (isPlainObject(item) && (item.format === 'pkm-backup' || item.data)) addContainer(item);
      else if (looksLikeBriefRecord(item)) addBrief(item);
      else if (looksLikeQaRecord(item)) addQa(item);
      else if (looksLikeRelation(item)) addRelation(item);
      else if (looksLikeRecord(item)) addRecord(item);
      else if (looksLikeLearning(item)) addLearning(item);
      else if (looksLikeNote(item)) addNote(item);
      else addContainer(item);
    });
  } else if (isPlainObject(parsed)) {
    addContainer(parsed);
    if (dailyQuizRecords === undefined && Object.keys(parsed).length &&
      Object.keys(parsed).every(function (key) {
        return /^\d{4}[-/]\d{1,2}[-/]\d{1,2}$/.test(key) && isPlainObject(parsed[key]);
      })) {
      dailyQuizRecords = parsed;
    }
    if (!notes.length && !records.length && !briefRecords.length && !qaRecords.length && !relations.length && !learning.length) {
      if (looksLikeBriefRecord(parsed)) addBrief(parsed);
      else if (looksLikeQaRecord(parsed)) addQa(parsed);
      else if (looksLikeRelation(parsed)) addRelation(parsed);
      else if (looksLikeRecord(parsed)) addRecord(parsed);
      else if (looksLikeLearning(parsed)) addLearning(parsed);
      else if (looksLikeNote(parsed)) addNote(parsed);
    }
  }
  return {
    notes, records, briefRecords, qaRecords, relations, learning, settings, dailyTask,
    dailyQuizRecords, wrongRetrySessions, hasMainPayload
  };
}

// 导入：兼容「网页版导出」与「微信小程序备份」（data.notes / data.review_records）
// 同时兼容：JSON 数组、NDJSON（每行一个 JSON）、多个拼接 JSON、单条知识/记录。
function importJSON(text) {
  const parsed = typeof text === 'string' ? parseImportText(text) : text;
  const collected = collectImportPayload(parsed);
  const hasDailyQuizRecords = collected.dailyQuizRecords !== undefined;
  if (hasDailyQuizRecords) validateDailyQuizRecords(collected.dailyQuizRecords);
  const hasWrongRetrySessions = collected.wrongRetrySessions !== undefined;
  const importedWrongRetry = hasWrongRetrySessions
    ? WrongRetry.validateImport(collected.wrongRetrySessions)
    : null;
  const hasMainPayload = collected.hasMainPayload || Boolean(
    collected.notes.length || collected.records.length || collected.briefRecords.length ||
    collected.qaRecords.length || collected.relations.length || collected.learning.length ||
    collected.settings || collected.dailyTask
  );
  const db = DB.blank();
  const seenNoteIds = {};
  const seenRecordIds = {};
  const seenBriefIds = {};
  const seenQaIds = {};
  const seenLearningIds = {};
  const noteIdMap = {};
  const ambiguousNoteIds = {};
  let ambiguousRecordRefs = 0;
  const ambiguousDailyRecordRefs = [];
  const ambiguousDailyQuestionRefs = [];
  db.notes = collected.notes.map(function (raw) {
    const note = Object.assign({}, raw);
    if (!note.id && raw._id) note.id = String(raw._id);
    if (!note.id) note.id = DB.uid('n');
    note.id = String(note.id);
    if (seenNoteIds[note.id]) note.id = DB.uid('n');
    seenNoteIds[note.id] = true;
    [raw._id, raw.id].forEach(function (sourceId) {
      if (sourceId === undefined || sourceId === null || sourceId === '') return;
      const key = String(sourceId);
      if (!noteIdMap[key]) noteIdMap[key] = note.id;
      else if (noteIdMap[key] !== note.id) ambiguousNoteIds[key] = true;
    });
    if (!note.tags) note.tags = [];
    note.tags = normalizeTags(note.tags);
    if (!note.reviewStatus) note.reviewStatus = 'unmastered';
    const reviewKey = toDateKey(note.reviewDate);
    note.reviewDate = reviewKey || DB.addDays(DB.todayKey(), 3);
    if (!note.createdAt) note.createdAt = new Date().toISOString();
    if (!note.updatedAt) note.updatedAt = note.createdAt;
    note.status = note.status === 'draft' ? 'draft' : 'published';
    return note;
  });
  db.records = collected.records.map(function (raw) {
    const rec = Object.assign({}, raw);
    if (!rec.id && raw._id) rec.id = String(raw._id);
    if (!rec.id) rec.id = DB.uid('qr');
    rec.id = String(rec.id);
    if (seenRecordIds[rec.id]) rec.id = DB.uid('qr');
    seenRecordIds[rec.id] = true;
    rec.type = 'quiz_answer';
    if (rec.noteId !== undefined && rec.noteId !== null && rec.noteId !== '') {
      const sourceNoteId = String(rec.noteId);
      if (ambiguousNoteIds[sourceNoteId]) {
        rec.noteIdOriginal = sourceNoteId;
        rec.noteId = '';
        rec.noteIdRemapPending = true;
        ambiguousRecordRefs += 1;
      } else if (noteIdMap[sourceNoteId]) {
        if (noteIdMap[sourceNoteId] !== sourceNoteId && !rec.noteIdOriginal) {
          rec.noteIdOriginal = sourceNoteId;
        }
        rec.noteId = noteIdMap[sourceNoteId];
      }
    }
    return rec;
  });
  if (hasDailyQuizRecords) {
    Object.keys(collected.dailyQuizRecords).forEach(function (date) {
      const dayRecord = collected.dailyQuizRecords[date];
      if (!dayRecord || typeof dayRecord !== 'object') return;
      if (dayRecord.noteId !== undefined && dayRecord.noteId !== null && dayRecord.noteId !== '') {
        const recordNoteId = String(dayRecord.noteId);
        if (ambiguousNoteIds[recordNoteId]) {
          dayRecord.noteIdRemapPending = true;
          ambiguousDailyRecordRefs.push({ date: date, noteId: recordNoteId });
        } else if (noteIdMap[recordNoteId]) {
          if (noteIdMap[recordNoteId] !== recordNoteId && !dayRecord.noteIdOriginal) {
            dayRecord.noteIdOriginal = recordNoteId;
          }
          dayRecord.noteId = noteIdMap[recordNoteId];
        }
      }
      const questions = Array.isArray(dayRecord.questions) ? dayRecord.questions : [];
      questions.forEach(function (question) {
        if (!question || typeof question !== 'object') return;
        if (question.noteId === undefined || question.noteId === null || question.noteId === '') return;
        const sourceNoteId = String(question.noteId);
        if (!sourceNoteId) return;
        if (ambiguousNoteIds[sourceNoteId]) {
          question.noteIdRemapPending = true;
          ambiguousDailyQuestionRefs.push({
            date: date,
            questionId: question.id === undefined || question.id === null ? '' : String(question.id),
            noteId: sourceNoteId
          });
          return;
        }
        const mappedNoteId = noteIdMap[sourceNoteId];
        if (mappedNoteId && mappedNoteId !== sourceNoteId) {
          if (!question.noteIdOriginal) question.noteIdOriginal = sourceNoteId;
          question.noteId = mappedNoteId;
        }
      });
    });
  }
  db.briefRecords = collected.briefRecords.map(function (raw) {
    const rec = Object.assign({}, raw);
    if (!rec.id && raw._id) rec.id = String(raw._id);
    if (!rec.id) rec.id = DB.uid('br');
    rec.id = String(rec.id);
    if (seenBriefIds[rec.id]) rec.id = DB.uid('br');
    seenBriefIds[rec.id] = true;
    rec.type = 'brief_review';
    rec.noteId = String(rec.noteId || '');
    rec.rating = ['understood', 'reinforce', 'not_understood'].indexOf(rec.rating) > -1 ? rec.rating : 'understood';
    if (!rec.createdAt) rec.createdAt = new Date().toISOString();
    return rec;
  });
  db.qaRecords = collected.qaRecords.map(function (raw) {
    const rec = Object.assign({}, raw);
    if (!rec.id && raw._id) rec.id = String(raw._id);
    if (!rec.id) rec.id = DB.uid('qa');
    rec.id = String(rec.id);
    if (seenQaIds[rec.id]) rec.id = DB.uid('qa');
    seenQaIds[rec.id] = true;
    rec.type = 'qa_training';
    rec.noteId = String(rec.noteId || '');
    rec.mode = rec.mode === 'quick' ? 'quick' : 'deep';
    rec.title = String(rec.title || '');
    rec.dimensions = Array.isArray(rec.dimensions) ? rec.dimensions.filter(function (key) {
      return QA_DIMENSION_KEYS.indexOf(key) > -1;
    }) : [];
    rec.mastered = String(rec.mastered || '');
    rec.weak = String(rec.weak || '');
    rec.summary = String(rec.summary || '');
    rec.nextSteps = String(rec.nextSteps || '');
    rec.reflection = String(rec.reflection || '');
    rec.trainedAt = toDateTimeISO(rec.trainedAt) || new Date().toISOString();
    rec.createdAt = toDateTimeISO(rec.createdAt) || new Date().toISOString();
    rec.updatedAt = toDateTimeISO(rec.updatedAt) || rec.createdAt;
    return rec;
  });
  const relationMap = {};
  const usedRelationIds = {};
  function addImportedRelation(fromId, toId, raw) {
    if (!fromId || !toId || fromId === toId) return;
    const key = relationPairKey(fromId, toId);
    if (relationMap[key]) return;
    const rec = Object.assign({}, raw || {});
    if (!rec.id && raw && raw._id) rec.id = String(raw._id);
    if (!rec.id) rec.id = 'rel_' + key;
    if (usedRelationIds[rec.id]) rec.id = 'rel_' + key;
    let suffix = 2;
    while (usedRelationIds[rec.id]) {
      rec.id = 'rel_' + key + '__' + suffix;
      suffix += 1;
    }
    usedRelationIds[rec.id] = true;
    rec.fromId = fromId;
    rec.toId = toId;
    rec.pairKey = key;
    rec.createdAt = toDateTimeISO(rec.createdAt) || '';
    relationMap[key] = rec;
  }
  collected.relations.forEach(function (raw) {
    if (!raw || typeof raw !== 'object') return;
    addImportedRelation(
      noteIdMap[String(raw.fromId || '')],
      noteIdMap[String(raw.toId || '')],
      raw
    );
  });
  // 旧备份只有 notes.relatedIds 时，按现有字段兼容派生关系边。
  db.notes.forEach(function (note) {
    const ids = Array.isArray(note.relatedIds) ? note.relatedIds : [];
    ids.forEach(function (rawId) {
      addImportedRelation(note.id, noteIdMap[String(rawId || '')], null);
    });
  });
  const relationAdjacency = {};
  const relationBlocked = {};
  Object.keys(relationMap).forEach(function (key) {
    const rel = relationMap[key];
    if (effectiveRelationStatus(rel) !== 'confirmed') {
      relationBlocked[rel.fromId] = relationBlocked[rel.fromId] || {};
      relationBlocked[rel.toId] = relationBlocked[rel.toId] || {};
      relationBlocked[rel.fromId][rel.toId] = true;
      relationBlocked[rel.toId][rel.fromId] = true;
      return;
    }
    relationAdjacency[rel.fromId] = relationAdjacency[rel.fromId] || {};
    relationAdjacency[rel.toId] = relationAdjacency[rel.toId] || {};
    relationAdjacency[rel.fromId][rel.toId] = true;
    relationAdjacency[rel.toId][rel.fromId] = true;
  });
  db.notes.forEach(function (note) {
    const ids = {};
    (Array.isArray(note.relatedIds) ? note.relatedIds : []).forEach(function (rawId) {
      const mapped = noteIdMap[String(rawId || '')];
      if (mapped && mapped !== note.id && !(relationBlocked[note.id] && relationBlocked[note.id][mapped])) ids[mapped] = true;
    });
    Object.keys(relationAdjacency[note.id] || {}).forEach(function (id) {
      if (id !== note.id) ids[id] = true;
    });
    note.relatedIds = Object.keys(ids).slice(0, 20);
  });
  db.relations = Object.keys(relationMap).map(function (key) { return relationMap[key]; });
  db.learning = collected.learning.map(function (raw) {
    const rec = Object.assign({}, raw);
    if (!rec.id && raw._id) rec.id = String(raw._id);
    if (!rec.id) rec.id = DB.uid('lr');
    rec.id = String(rec.id);
    if (seenLearningIds[rec.id]) rec.id = DB.uid('lr');
    seenLearningIds[rec.id] = true;
    rec.type = 'learning';
    rec.minutes = Math.max(0, Math.round(Number(rec.minutes || 0)));
    rec.date = toDateKey(rec.date || rec.createdAt) || DB.todayKey();
    return rec;
  });
  if (collected.settings) db.settings = Object.assign({}, db.settings, collected.settings);
  if (collected.dailyTask) db.dailyTask = collected.dailyTask;
  db.seeded = true;
  let importedWrongRetryJson = null;
  let importedWrongRetryCount = 0;
  if (hasWrongRetrySessions) {
    const mappedWrongRetry = WrongRetry.remapImportNoteIds(importedWrongRetry, noteIdMap, ambiguousNoteIds);
    importedWrongRetryJson = JSON.stringify(mappedWrongRetry);
    importedWrongRetryCount = Object.keys(mappedWrongRetry.sessions).length;
  }
  writeImportStorage(
    hasMainPayload ? JSON.stringify(db) : null,
    hasDailyQuizRecords ? JSON.stringify(collected.dailyQuizRecords) : null,
    importedWrongRetryJson
  );
  const dailyQuizDays = hasDailyQuizRecords ? Object.keys(collected.dailyQuizRecords).length : 0;
  return {
    notes: db.notes.length,
    records: db.records.length,
    briefRecords: db.briefRecords.length,
    qaRecords: db.qaRecords.length,
    relations: db.relations.length,
    learning: db.learning.length,
    dailyQuizRecords: dailyQuizDays,
    wrongRetrySessions: importedWrongRetryCount,
    ambiguousNoteIds: Object.keys(ambiguousNoteIds),
    ambiguousRecordRefs: ambiguousRecordRefs,
    ambiguousDailyRecordRefs: ambiguousDailyRecordRefs.length,
    ambiguousDailyRecords: ambiguousDailyRecordRefs,
    ambiguousDailyQuestionRefs: ambiguousDailyQuestionRefs.length,
    ambiguousDailyQuestions: ambiguousDailyQuestionRefs
  };
}

// ---------- 统一错题数据层（4A） ----------
const WrongBook = (function () {
  const VERSION = 1;
  const SOURCES = {
    PRACTICE: 'practice',
    TODAY: 'today',
    WRONG: 'wrong',
    OVERDUE: 'overdue',
    MASTERED: 'mastered',
    DAILY_QUIZ: 'daily_quiz',
    WRONG_RETRY: 'wrong_retry',
    UNKNOWN: 'unknown'
  };
  const SOURCE_VALUES = Object.keys(SOURCES).map(function (key) { return SOURCES[key]; });
  const STATUS = {
    UNRESOLVED: 'unresolved',
    RESOLVED: 'resolved'
  };

  function sourceForMode(mode) {
    return SOURCE_VALUES.indexOf(mode) > -1 ? mode : SOURCES.UNKNOWN;
  }

  function normalizeSource(source) {
    return SOURCE_VALUES.indexOf(source) > -1 ? source : SOURCES.UNKNOWN;
  }

  function text(value) {
    return value === undefined || value === null ? '' : String(value);
  }

  function parseDateOnly(value) {
    const raw = text(value);
    const m = raw.match(/^(\d{4})-(\d{2})-(\d{2})$/);
    if (!m) return null;
    const year = Number(m[1]);
    const month = Number(m[2]);
    const day = Number(m[3]);
    const start = new Date(year, month - 1, day);
    if (start.getFullYear() !== year || start.getMonth() !== month - 1 || start.getDate() !== day) return null;
    return {
      kind: 'date',
      raw: raw,
      date: raw,
      startMs: start.getTime(),
      endMs: new Date(year, month - 1, day + 1).getTime()
    };
  }

  function parseTimeEvidence(value) {
    const raw = text(value);
    if (!raw) return null;
    const dateOnly = parseDateOnly(raw);
    if (dateOnly) return dateOnly;
    if (!/\d{1,2}:\d{2}/.test(raw)) return null;
    const ms = Date.parse(raw);
    if (!Number.isFinite(ms)) return null;
    return { kind: 'exact', raw: raw, startMs: ms, endMs: ms };
  }

  function noTimeEvidence() {
    return { kind: 'none', raw: '', startMs: -Infinity, endMs: Infinity };
  }

  function trustedTime(value) {
    const evidence = parseTimeEvidence(value);
    return evidence && evidence.kind === 'exact' ? evidence.raw : '';
  }

  function eventTimeValue(event) {
    return event && event.timeKind === 'exact' ? event.timeStartMs : NaN;
  }

  function possibleLatest(events) {
    if (!events.length) return [];
    let maxLower = -Infinity;
    events.forEach(function (event) {
      if (event.timeStartMs > maxLower) maxLower = event.timeStartMs;
    });
    return events.filter(function (event) {
      if (event.timeKind === 'none') return true;
      if (event.timeKind === 'date') return event.timeEndMs > maxLower;
      return event.timeStartMs >= maxLower;
    });
  }

  function strictlyAfterEvent(after, before) {
    if (!after || !before) return false;
    if (after.timeKind === 'none' || before.timeKind === 'none') return false;
    if (before.timeKind === 'date') return after.timeStartMs >= before.timeEndMs;
    return after.timeStartMs > before.timeEndMs;
  }

  function applyEventTime(target, evidence) {
    target.timeKind = evidence.kind;
    target.timeStartMs = evidence.startMs;
    target.timeEndMs = evidence.endMs;
    target.occurredAt = evidence.kind === 'exact' ? evidence.raw : '';
    target.eventDate = evidence.kind === 'date' ? evidence.date : '';
  }

  function mergeEventTime(target, incoming) {
    const left = target.timeKind;
    const right = incoming.timeKind;
    if (right === 'none') return;
    if (left === 'none') {
      applyEventTime(target, {
        kind: incoming.timeKind,
        raw: incoming.occurredAt || incoming.eventDate,
        date: incoming.eventDate,
        startMs: incoming.timeStartMs,
        endMs: incoming.timeEndMs
      });
      return;
    }
    if (left === 'exact' && right === 'date') return;
    if (left === 'date' && right === 'exact') {
      applyEventTime(target, {
        kind: 'exact', raw: incoming.occurredAt, date: '', startMs: incoming.timeStartMs, endMs: incoming.timeEndMs
      });
      return;
    }
    if (left === 'exact' && right === 'exact') {
      if (incoming.timeStartMs > target.timeStartMs) {
        applyEventTime(target, {
          kind: 'exact', raw: incoming.occurredAt, date: '', startMs: incoming.timeStartMs, endMs: incoming.timeEndMs
        });
      }
      return;
    }
    if (left === 'date' && right === 'date') {
      target.timeStartMs = Math.min(target.timeStartMs, incoming.timeStartMs);
      target.timeEndMs = Math.max(target.timeEndMs, incoming.timeEndMs);
      if (target.eventDate !== incoming.eventDate) target.eventDate = '';
    }
  }

  function validQuestionSnapshot(snapshot, questionId) {
    if (!snapshot || typeof snapshot !== 'object') return null;
    if (snapshot.id !== questionId) return null;
    if (typeof snapshot.stem !== 'string') return null;
    if (!Array.isArray(snapshot.options) || !snapshot.options.length) return null;
    return snapshot;
  }

  function currentQuestionFor(questionId, noteId) {
    if (!questionId || !noteId) return null;
    if (typeof Questions === 'undefined' || !Questions || typeof Questions.buildQuestionSetForNote !== 'function') return null;
    const note = getNote(noteId);
    if (!note) return null;
    const set = Questions.buildQuestionSetForNote(note, listNotes());
    return set.find(function (q) { return q && q.id === questionId; }) || null;
  }

  function eventFromRecord(record, index, order) {
    const questionId = text(record && record.questionId);
    if (!questionId) {
      return { unidentified: { kind: 'record', reason: 'missing-questionId', raw: record } };
    }
    if (typeof record.correct !== 'boolean') {
      return { unidentified: { kind: 'record', reason: 'invalid-correct', raw: record } };
    }
    const snapshot = validQuestionSnapshot(record.questionSnapshot, questionId);
    const eventId = text(record.eventId) || ('legacy-record:' + (text(record.id) || String(index)));
    const noteId = text(record.noteId) || (snapshot ? text(snapshot.noteId) : '');
    const time = parseTimeEvidence(record.createdAt) || noTimeEvidence();
    return {
      event: {
        eventId: eventId,
        order: order,
        source: normalizeSource(record.source),
        fromRecord: true,
        fromDaily: false,
        legacyRecord: !text(record.eventId),
        legacyDaily: false,
        reliable: Boolean(text(record.eventId)),
        correct: record.correct,
        occurredAt: time.kind === 'exact' ? time.raw : '',
        eventDate: time.kind === 'date' ? time.date : '',
        timeKind: time.kind,
        timeStartMs: time.startMs,
        timeEndMs: time.endMs,
        questionId: questionId,
        noteId: noteId,
        noteIdOriginal: text(record.noteIdOriginal),
        noteIdRemapped: Boolean(noteId && text(record.noteIdOriginal) && text(record.noteIdOriginal) !== noteId),
        field: text(record.field) || (snapshot ? text(snapshot.field) : ''),
        selectedKey: text(record.selectedKey),
        selectedText: text(record.selectedText),
        answerKey: text(record.answerKey),
        answerText: text(record.answerText),
        explanation: text(record.explanation),
        snapshot: snapshot,
        snapshotSource: snapshot ? 'record' : '',
        sourceConflict: false,
        correctConflict: false,
        noteIdRemapPending: record.noteIdRemapPending === true
      }
    };
  }

  function eventFromDailyAnswer(date, dailyRecord, answerKey, answer, order) {
    const questionId = text(answer && answer.questionId) || text(answerKey);
    if (!questionId) {
      return { unidentified: { kind: 'daily', reason: 'missing-questionId', date: date, raw: answer } };
    }
    if (!answer || typeof answer.correct !== 'boolean') {
      return { unidentified: { kind: 'daily', reason: 'invalid-correct', date: date, raw: answer } };
    }
    const questions = dailyRecord && Array.isArray(dailyRecord.questions) ? dailyRecord.questions : [];
    const question = questions.find(function (q) { return q && q.id === questionId; }) || null;
    const snapshot = validQuestionSnapshot(question, questionId);
    const eventId = text(answer.eventId) || ('legacy-daily:' + date + ':' + questionId);
    const answeredRaw = text(answer.answeredAt);
    const answeredTime = answeredRaw ? parseTimeEvidence(answeredRaw) : null;
    const time = answeredTime && answeredTime.kind === 'exact' ? answeredTime : noTimeEvidence();
    return {
      event: {
        eventId: eventId,
        order: order,
        source: SOURCES.DAILY_QUIZ,
        fromRecord: false,
        fromDaily: true,
        legacyRecord: false,
        legacyDaily: !text(answer.eventId),
        reliable: Boolean(text(answer.eventId)),
        correct: answer.correct,
        occurredAt: time.kind === 'exact' ? time.raw : '',
        eventDate: time.kind === 'date' ? time.date : '',
        timeKind: time.kind,
        timeStartMs: time.startMs,
        timeEndMs: time.endMs,
        questionId: questionId,
        noteId: text(answer.noteId) || (snapshot ? text(snapshot.noteId) : '') || text(dailyRecord.noteId),
        noteIdOriginal: (snapshot && text(snapshot.noteIdOriginal)) ||
          (snapshot && snapshot.noteIdRemapPending === true ? text(snapshot.noteId) : '') ||
          text(answer.noteIdOriginal) || text(dailyRecord.noteIdOriginal),
        noteIdRemapped: Boolean(
          (snapshot && text(snapshot.noteIdOriginal) && text(snapshot.noteIdOriginal) !== text(snapshot.noteId)) ||
          (text(dailyRecord.noteIdOriginal) && text(dailyRecord.noteIdOriginal) !== text(dailyRecord.noteId))
        ),
        field: text(answer.field) || (snapshot ? text(snapshot.field) : ''),
        selectedKey: text(answer.selectedKey),
        selectedText: text(answer.selectedText),
        answerKey: text(answer.answerKey),
        answerText: text(answer.answerText),
        explanation: text(answer.explanation),
        snapshot: snapshot,
        snapshotSource: snapshot ? 'daily_quiz' : '',
        sourceConflict: false,
        correctConflict: false,
        noteIdRemapPending: Boolean((snapshot && snapshot.noteIdRemapPending === true) || dailyRecord.noteIdRemapPending === true)
      }
    };
  }

  function eventFromWrongRetryAnswer(session, item, order) {
    const answer = item && item.answer;
    if (!answer || typeof answer.correct !== 'boolean') {
      return { unidentified: { kind: 'wrong_retry', reason: 'invalid-answer', raw: item } };
    }
    const questionId = text(item.questionId);
    const snapshot = validQuestionSnapshot(item.questionSnapshot, questionId);
    const time = parseTimeEvidence(answer.answeredAt) || noTimeEvidence();
    return {
      event: {
        eventId: text(answer.eventId) || ('legacy-wrong-retry:' + text(session && session.id) + ':' + text(item.itemId)),
        order: order,
        source: SOURCES.WRONG_RETRY,
        fromRecord: false,
        fromDaily: false,
        fromWrongRetry: true,
        legacyRecord: false,
        legacyDaily: false,
        reliable: Boolean(text(answer.eventId)),
        correct: answer.correct,
        occurredAt: time.kind === 'exact' ? time.raw : '',
        eventDate: time.kind === 'date' ? time.date : '',
        timeKind: time.kind,
        timeStartMs: time.startMs,
        timeEndMs: time.endMs,
        questionId: questionId,
        noteId: text(item.noteId) || (snapshot ? text(snapshot.noteId) : ''),
        noteIdOriginal: text(item.noteIdOriginal),
        noteIdRemapped: Boolean(text(item.noteIdOriginal) && text(item.noteId) && text(item.noteIdOriginal) !== text(item.noteId)),
        field: text(item.field) || (snapshot ? text(snapshot.field) : ''),
        selectedKey: text(answer.selectedKey),
        selectedText: text(answer.selectedText),
        answerKey: text(answer.answerKey),
        answerText: text(answer.answerText),
        explanation: text(answer.explanation),
        snapshot: snapshot,
        snapshotSource: snapshot ? (text(item.questionSource) || SOURCES.WRONG_RETRY) : '',
        sourceConflict: false,
        correctConflict: false,
        noteIdRemapPending: item.noteIdRemapPending === true
      }
    };
  }

  function mergeEvent(target, incoming) {
    if (target.correct !== incoming.correct) target.correctConflict = true;
    if (target.source === SOURCES.UNKNOWN && incoming.source !== SOURCES.UNKNOWN) {
      target.source = incoming.source;
    } else if (incoming.source !== SOURCES.UNKNOWN && target.source !== incoming.source) {
      target.sourceConflict = true;
    }
    if (incoming.fromDaily) {
      target.fromDaily = true;
      if (incoming.source !== SOURCES.UNKNOWN) target.source = incoming.source;
      if (incoming.snapshot) {
        target.snapshot = incoming.snapshot;
        target.snapshotSource = incoming.snapshotSource;
      }
    }
    if (incoming.fromRecord) target.fromRecord = true;
    target.legacyRecord = target.legacyRecord || incoming.legacyRecord;
    target.legacyDaily = target.legacyDaily || incoming.legacyDaily;
    target.reliable = target.reliable || incoming.reliable;
    target.noteIdRemapped = target.noteIdRemapped || incoming.noteIdRemapped;
    target.noteIdRemapPending = target.noteIdRemapPending || incoming.noteIdRemapPending;
    if (!target.noteId && incoming.noteId) target.noteId = incoming.noteId;
    if (!target.noteIdOriginal && incoming.noteIdOriginal) target.noteIdOriginal = incoming.noteIdOriginal;
    if (!target.field && incoming.field) target.field = incoming.field;
    if (!target.selectedKey && incoming.selectedKey) target.selectedKey = incoming.selectedKey;
    if (!target.selectedText && incoming.selectedText) target.selectedText = incoming.selectedText;
    if (!target.answerKey && incoming.answerKey) target.answerKey = incoming.answerKey;
    if (!target.answerText && incoming.answerText) target.answerText = incoming.answerText;
    if (!target.explanation && incoming.explanation) target.explanation = incoming.explanation;
    mergeEventTime(target, incoming);
    if (!target.snapshot && incoming.snapshot) {
      target.snapshot = incoming.snapshot;
      target.snapshotSource = incoming.snapshotSource;
    }
  }

  function compareEvents(a, b) {
    if (strictlyAfterEvent(a, b)) return 1;
    if (strictlyAfterEvent(b, a)) return -1;
    return String(a.eventId).localeCompare(String(b.eventId));
  }

  function eventSummary(event) {
    if (!event) return null;
    return {
      eventId: event.eventId,
      source: event.source,
      correct: event.correct,
      timeKind: event.timeKind || 'none',
      occurredAt: event.occurredAt,
      eventDate: event.eventDate || '',
      questionId: event.questionId,
      noteId: event.noteId,
      field: event.field,
      selectedKey: event.selectedKey,
      selectedText: event.selectedText,
      answerKey: event.answerKey,
      answerText: event.answerText,
      explanation: event.explanation
    };
  }

  function addSource(entry, source) {
    if (source && entry.sources.indexOf(source) < 0) entry.sources.push(source);
  }

  function addPendingReason(entry, reason) {
    if (reason && entry.pendingReasons.indexOf(reason) < 0) entry.pendingReasons.push(reason);
  }

  function isReliableEvent(event) {
    return event.reliable === true;
  }

  /*
   * lastWrongAt / lastCorrectAt 字段语义：
   * - lastWrongAt：答错事件集合中，能够确定为最新答错事件的精确时间。
   * - lastCorrectAt：答对事件集合中，能够确定为最新答对事件的精确时间。
   * 两个字段分别在各自结果类别内部计算，不代表整条错题记录的最终答题时间，
   * 也不代表当前最终答题状态的确定时间。若可能最新的同类事件无法确定为同一精确时间，
   * 对应字段必须为空字符串。错题状态及核验情况由 status、statusCertain、
   * pendingVerification、pendingReasons 表达。
   */
  function latestForResult(entryEvents, correct) {
    const resultEvents = entryEvents.filter(function (event) { return event.correct === correct; });
    if (!resultEvents.length) return { at: '', event: null };
    const candidates = possibleLatest(resultEvents);
    if (candidates.length && candidates.every(function (event) {
      return event.timeKind === 'exact' && event.timeStartMs === candidates[0].timeStartMs;
    })) {
      return { at: candidates[0].occurredAt, event: candidates[0] };
    }
    return { at: '', event: resultEvents.length === 1 ? resultEvents[0] : null };
  }

  function evaluateState(entryEvents) {
    const candidates = possibleLatest(entryEvents);
    const results = [];
    candidates.forEach(function (event) {
      if (results.indexOf(event.correct) < 0) results.push(event.correct);
    });
    const overlapGroup = entryEvents.filter(function (event) {
      return event.fromDaily || (event.fromRecord && (event.legacyRecord || event.source === SOURCES.UNKNOWN));
    });
    const hasDaily = entryEvents.some(function (event) { return event.fromDaily; });
    const hasLegacyRecord = entryEvents.some(function (event) {
      return event.fromRecord && (event.legacyRecord || event.source === SOURCES.UNKNOWN);
    });
    const overlapHasConflict = hasDaily && hasLegacyRecord &&
      overlapGroup.some(function (event) { return event.correct === false; }) &&
      overlapGroup.some(function (event) { return event.correct === true; });
    const overlapResolvedByReliable = !overlapHasConflict || entryEvents.some(function (event) {
      if (!isReliableEvent(event) || event.timeKind === 'none') return false;
      return overlapGroup.every(function (other) {
        return other === event || strictlyAfterEvent(event, other);
      });
    });
    const overlapAffectsState = overlapHasConflict && !overlapResolvedByReliable;
    const stateCertain = results.length === 1 && !overlapAffectsState && !entryEvents.some(function (event) {
      return event.correctConflict === true;
    });
    return {
      certain: stateCertain,
      result: stateCertain ? results[0] : null,
      candidates: candidates,
      overlapAffectsState: overlapAffectsState
    };
  }

  function build() {
    const events = {};
    const unidentified = [];
    let order = 0;

    function addEvent(event) {
      let key = event.eventId;
      const existing = events[key];
      if (existing && existing.questionId !== event.questionId) {
        let suffix = 2;
        while (events[key + '#conflict' + suffix]) suffix += 1;
        event.eventId = key + '#conflict' + suffix;
        event.correctConflict = true;
        key = event.eventId;
      }
      if (!events[key]) events[key] = event;
      else mergeEvent(events[key], event);
    }

    listRecords().forEach(function (record, index) {
      order += 1;
      if (!record || typeof record !== 'object') return;
      const built = eventFromRecord(record, index, order);
      if (built.unidentified) unidentified.push(built.unidentified);
      else addEvent(built.event);
    });

    const dailyRecords = listDailyQuizRecords();
    Object.keys(dailyRecords).sort().forEach(function (date) {
      const dailyRecord = dailyRecords[date];
      if (!dailyRecord || typeof dailyRecord !== 'object') return;
      const answers = dailyRecord.answers && typeof dailyRecord.answers === 'object' ? dailyRecord.answers : {};
      Object.keys(answers).forEach(function (answerKey) {
        order += 1;
        const built = eventFromDailyAnswer(date, dailyRecord, answerKey, answers[answerKey], order);
        if (built.unidentified) unidentified.push(built.unidentified);
        else addEvent(built.event);
      });
    });

    const retrySessions = WrongRetry.listSessions().slice().sort(function (a, b) {
      const at = text(a.startedAt);
      const bt = text(b.startedAt);
      if (at !== bt) return at < bt ? -1 : 1;
      return text(a.id).localeCompare(text(b.id));
    });
    retrySessions.forEach(function (session) {
      (session.items || []).forEach(function (item) {
        if (!item || !item.answer) return;
        order += 1;
        const built = eventFromWrongRetryAnswer(session, item, order);
        if (built.unidentified) unidentified.push(built.unidentified);
        else addEvent(built.event);
      });
    });

    const grouped = {};
    Object.keys(events).forEach(function (key) {
      const event = events[key];
      if (!grouped[event.questionId]) grouped[event.questionId] = [];
      grouped[event.questionId].push(event);
    });

    const entries = {};
    Object.keys(grouped).forEach(function (questionId) {
      const entryEvents = grouped[questionId].slice().sort(compareEvents);
      const hasWrong = entryEvents.some(function (event) { return event.correct === false; });
      if (!hasWrong) return;
      const entry = {
        questionId: questionId,
        noteId: '',
        noteIdOriginal: '',
        field: '',
        sources: [],
        wrongCount: 0,
        lastWrongAt: '',
        lastCorrectAt: '',
        status: STATUS.UNRESOLVED,
        statusCertain: true,
        pendingVerification: false,
        pendingReasons: [],
        eventIds: [],
        eventCount: entryEvents.length,
        lastWrong: null,
        lastCorrect: null,
        question: null,
        questionSource: ''
      };
      const noteIds = {};
      const fields = {};
      let lastWrongEvent = null;
      let lastCorrectEvent = null;
      let latestSnapshot = null;
      let latestSnapshotSource = '';
      let resolvedNoteId = '';
      let resolvedNoteIdOriginal = '';
      let resolvedField = '';
      let hasLegacyRecord = false;
      let hasUnknownSource = false;
      let hasDaily = false;
      let hasNoteIdRemapPending = false;
      let hasMappedNoteId = false;
      let hasConflict = false;

      entryEvents.forEach(function (event) {
        addSource(entry, event.source);
        if (event.correct === false) entry.wrongCount += 1;
        if (event.snapshot) {
          latestSnapshot = event.snapshot;
          latestSnapshotSource = event.snapshotSource;
        }
        if (event.noteId) {
          noteIds[event.noteId] = true;
          resolvedNoteId = event.noteId;
        }
        if (event.noteIdOriginal) resolvedNoteIdOriginal = event.noteIdOriginal;
        if (event.field) {
          fields[event.field] = true;
          resolvedField = event.field;
        }
        if (event.fromDaily) hasDaily = true;
        if (event.legacyRecord) hasLegacyRecord = true;
        if (event.source === SOURCES.UNKNOWN) hasUnknownSource = true;
        if (event.noteIdRemapPending) hasNoteIdRemapPending = true;
        if (event.noteIdRemapped) hasMappedNoteId = true;
        if (event.correctConflict || event.sourceConflict) hasConflict = true;
      });

      const state = evaluateState(entryEvents);
      const latestWrong = latestForResult(entryEvents, false);
      const latestCorrect = latestForResult(entryEvents, true);
      lastWrongEvent = latestWrong.event;
      lastCorrectEvent = latestCorrect.event;
      // 仅写入各自结果类别内可确定的最新精确事件时间，不表示最终答题状态。
      entry.lastWrongAt = lastWrongEvent ? lastWrongEvent.occurredAt || '' : '';
      entry.lastCorrectAt = lastCorrectEvent ? lastCorrectEvent.occurredAt || '' : '';
      entry.statusCertain = state.certain === true;
      entry.status = state.certain && state.result === true ? STATUS.RESOLVED : STATUS.UNRESOLVED;
      entry.lastWrong = eventSummary(lastWrongEvent);
      entry.lastCorrect = eventSummary(lastCorrectEvent);
      entry.eventIds = entryEvents.map(function (event) { return event.eventId; });

      const noteIdKeys = Object.keys(noteIds);
      const fieldKeys = Object.keys(fields);
      entry.noteId = resolvedNoteId;
      entry.noteIdOriginal = resolvedNoteIdOriginal;
      entry.field = resolvedField;
      if (noteIdKeys.length > 1) entry.pendingReasons.push('noteId-conflict');
      if (fieldKeys.length > 1) entry.pendingReasons.push('field-conflict');
      if (hasDaily && (hasLegacyRecord || hasUnknownSource)) entry.pendingReasons.push('legacy-record-daily-overlap');
      if (hasNoteIdRemapPending) entry.pendingReasons.push('noteId-remap-pending');
      if (hasConflict) entry.pendingReasons.push('event-conflict');
      entryEvents.forEach(function (event) {
        if (event.timeKind === 'none') addPendingReason(entry, 'answer-time-missing');
        if (event.timeKind === 'date') addPendingReason(entry, 'answer-time-date-only');
      });
      if (!state.certain) {
        const candidateResults = [];
        state.candidates.forEach(function (event) {
          if (candidateResults.indexOf(event.correct) < 0) candidateResults.push(event.correct);
        });
        const missingCandidates = state.candidates.filter(function (event) { return event.timeKind === 'none'; });
        const dateCandidates = state.candidates.filter(function (event) { return event.timeKind === 'date'; });
        if (candidateResults.length > 1 && missingCandidates.length) addPendingReason(entry, 'answer-time-missing');
        if (candidateResults.length > 1 && dateCandidates.length) addPendingReason(entry, 'answer-time-date-only');
        if (candidateResults.length > 1 && state.candidates.length &&
          state.candidates.every(function (event) { return event.timeKind === 'exact'; })) {
          addPendingReason(entry, 'answer-time-tied');
        }
        if (state.overlapAffectsState) addPendingReason(entry, 'legacy-record-daily-answer-conflict');
        if (!entry.pendingReasons.some(function (reason) {
          return reason === 'answer-time-missing' || reason === 'answer-time-date-only' || reason === 'answer-time-tied' ||
            reason === 'legacy-record-daily-answer-conflict' || reason === 'event-conflict';
        })) {
          addPendingReason(entry, 'answer-state-uncertain');
        }
      }

      entry.question = latestSnapshot;
      entry.questionSource = latestSnapshot ? latestSnapshotSource : '';
      if (!entry.question) {
        const current = currentQuestionFor(questionId, entry.noteId);
        if (current) {
          entry.question = current;
          entry.questionSource = 'current';
        }
      }
      if (hasMappedNoteId && !latestSnapshot && entry.questionSource !== 'current') {
        addPendingReason(entry, 'questionId-noteId-mismatch');
      }
      entry.pendingVerification = entry.pendingReasons.length > 0 || !state.certain;
      entries[questionId] = entry;
    });

    return {
      version: VERSION,
      entries: entries,
      unidentified: unidentified
    };
  }

  function compareEntries(a, b) {
    const aw = trustedTime(a.lastWrongAt);
    const bw = trustedTime(b.lastWrongAt);
    const at = aw ? Date.parse(aw) : NaN;
    const bt = bw ? Date.parse(bw) : NaN;
    if (Number.isFinite(at) && Number.isFinite(bt) && at !== bt) return at < bt ? 1 : -1;
    if (Number.isFinite(at) !== Number.isFinite(bt)) return Number.isFinite(at) ? -1 : 1;
    return a.questionId.localeCompare(b.questionId);
  }

  function listEntries() {
    const built = build();
    return Object.keys(built.entries).map(function (key) { return built.entries[key]; }).sort(compareEntries);
  }

  function unresolvedEntries() {
    return listEntries().filter(function (entry) { return entry.status === STATUS.UNRESOLVED; });
  }

  function getEntry(questionId) {
    const built = build();
    return built.entries[text(questionId)] || null;
  }

  return {
    VERSION: VERSION,
    SOURCES: SOURCES,
    STATUS: STATUS,
    sourceForMode: sourceForMode,
    build: build,
    listEntries: listEntries,
    unresolvedEntries: unresolvedEntries,
    getEntry: getEntry
  };
})();

// ---------- 第五期 5A：只读学习证据索引 ----------
// 本模块只读取 localStorage，不调用任何写入接口。它统一规范化：
// pkm_web_v1.records、dailyQuizRecords、wrongBookRetrySessions。
const LearningEvidence = (function () {
  const SOURCE = Object.freeze({
    FORMAL_REVIEW: 'formal_review',
    DAILY_QUIZ: 'daily_quiz',
    WRONG_RETRY: 'wrong_retry',
    UNKNOWN: 'unknown'
  });
  const VERIFICATION = Object.freeze({
    OK: 'ok',
    PENDING: 'pending_verification',
    LEGACY: 'legacy',
    ORPHANED: 'orphaned',
    INVALID: 'invalid',
    UNIDENTIFIED: 'unidentified'
  });
  const RELIABILITY = Object.freeze({
    HIGH: 'high',
    MEDIUM: 'medium',
    LOW: 'low'
  });
  const DATA_SOURCE = Object.freeze({
    RECORDS: 'records',
    DAILY_QUIZ: 'dailyQuizRecords',
    WRONG_RETRY: 'wrongBookRetrySessions'
  });
  const FORMAL_RAW_SOURCES = Object.freeze({
    practice: true,
    today: true,
    overdue: true,
    mastered: true,
    wrong: true,
    formal_review: true
  });
  const FATAL_ISSUES = Object.freeze({
    'raw-not-object': true,
    'invalid-correct': true
  });

  function text(value) {
    return value === undefined || value === null ? '' : String(value);
  }

  function trimmed(value) {
    return text(value).trim();
  }

  function isObject(value) {
    return Boolean(value) && typeof value === 'object' && !Array.isArray(value);
  }

  function validSnapshotForQuestion(snapshot, questionId) {
    if (!isObject(snapshot) || !questionId) return null;
    return trimmed(snapshot.id) === questionId ? snapshot : null;
  }

  function addUnique(list, value) {
    if (value === undefined || value === null || value === '') return;
    if (list.indexOf(value) < 0) list.push(value);
  }

  function uniqueText(values) {
    const result = [];
    (Array.isArray(values) ? values : []).forEach(function (value) {
      const item = trimmed(value);
      if (item) addUnique(result, item);
    });
    return result;
  }

  function uniqueBooleans(values) {
    const result = [];
    (Array.isArray(values) ? values : []).forEach(function (value) {
      if (typeof value === 'boolean' && result.indexOf(value) < 0) result.push(value);
    });
    return result;
  }

  function normalizeSource(rawSource) {
    const value = trimmed(rawSource);
    if (value === 'daily_quiz') return SOURCE.DAILY_QUIZ;
    if (value === 'wrong_retry') return SOURCE.WRONG_RETRY;
    if (FORMAL_RAW_SOURCES[value]) return SOURCE.FORMAL_REVIEW;
    return SOURCE.UNKNOWN;
  }

  // 返回可规范化为 UTC ISO 的完整时间；日期-only、缺失、无时区或非法时间均返回 null。
  function parseReliableTimestamp(value) {
    const raw = trimmed(value);
    if (!raw) return null;
    const match = raw.match(/^(\d{4})-(\d{2})-(\d{2})[T ](\d{2}):(\d{2})(?::(\d{2})(?:\.(\d{1,3}))?)?(Z|z|([+-])(\d{2}):?(\d{2}))$/);
    if (!match) return null;
    const year = Number(match[1]);
    const month = Number(match[2]);
    const day = Number(match[3]);
    const hour = Number(match[4]);
    const minute = Number(match[5]);
    const second = Number(match[6] || 0);
    const millisText = match[7] || '';
    const millis = Number((millisText + '000').slice(0, 3));
    if (year < 1000 || month < 1 || month > 12 || hour > 23 || minute > 59 || second > 59) return null;
    const maxDay = new Date(Date.UTC(year, month, 0)).getUTCDate();
    if (day < 1 || day > maxDay) return null;
    let offsetMinutes = 0;
    if (match[8] !== 'Z' && match[8] !== 'z') {
      const offsetHour = Number(match[10]);
      const offsetMinute = Number(match[11]);
      if (offsetHour > 23 || offsetMinute > 59) return null;
      offsetMinutes = (match[9] === '-' ? -1 : 1) * (offsetHour * 60 + offsetMinute);
    }
    const utcMs = Date.UTC(year, month - 1, day, hour, minute, second, millis) - offsetMinutes * 60000;
    if (!Number.isFinite(utcMs)) return null;
    return new Date(utcMs).toISOString();
  }

  function addTimeCandidate(candidate, rawValue, priority, dataSource) {
    if (rawValue === undefined || rawValue === null) return;
    const rawTimestamp = text(rawValue);
    if (!rawTimestamp) return;
    const timestamp = parseReliableTimestamp(rawTimestamp);
    candidate.timeCandidates.push({
      timestamp: timestamp,
      rawTimestamp: rawTimestamp,
      timeReliable: Boolean(timestamp),
      priority: priority,
      dataSource: dataSource
    });
  }

  function createCandidate(eventId, hasEventId) {
    return {
      eventId: eventId,
      hasEventId: hasEventId === true,
      legacy: hasEventId !== true,
      noteIdCandidates: [],
      noteIdOriginalCandidates: [],
      noteIdRemapPending: false,
      questionIdCandidates: [],
      fieldCandidates: [],
      sourceCandidates: [],
      correctCandidates: [],
      timeCandidates: [],
      originalSources: [],
      contextIssues: [],
      sessionStatus: '',
      dateKey: '',
      recordType: ''
    };
  }

  function addTrace(candidate, descriptor) {
    candidate.originalSources.push(descriptor);
  }

  function resolveEvent(event, options) {
    const opts = options || {};
    const noteValidation = opts.noteValidation || 'skip';
    const noteIds = uniqueText(event.noteIdCandidates);
    const noteIdOriginals = uniqueText(event.noteIdOriginalCandidates);
    const noteIdRemapPending = event.noteIdRemapPending === true;
    const questionIds = uniqueText(event.questionIdCandidates);
    const fields = uniqueText(event.fieldCandidates);
    const sources = uniqueText(event.sourceCandidates);
    const corrects = uniqueBooleans(event.correctCandidates);
    const knownSources = sources.filter(function (source) { return source !== SOURCE.UNKNOWN; });
    const conflicts = [];
    const issues = uniqueText(event.contextIssues);
    const conflictDetails = {};

    if (noteIds.length > 1) {
      conflicts.push('note-id-conflict');
      conflictDetails.noteId = noteIds.slice();
    }
    if (questionIds.length > 1) {
      conflicts.push('question-id-conflict');
      conflictDetails.questionId = questionIds.slice();
    }
    if (fields.length > 1) {
      conflicts.push('field-conflict');
      conflictDetails.field = fields.slice();
    }
    if (corrects.length > 1) {
      conflicts.push('correct-conflict');
      conflictDetails.correct = corrects.slice();
    }
    if (knownSources.length > 1) {
      conflicts.push('source-conflict');
      conflictDetails.source = knownSources.slice();
    }
    if (noteIdRemapPending) addUnique(issues, 'note-id-remap-pending');
    if (noteIds.length === 0) addUnique(issues, 'missing-note-id');
    if (questionIds.length === 0) addUnique(issues, 'missing-question-id');
    if (corrects.length === 0) addUnique(issues, 'invalid-correct');
    if (fields.length === 0) addUnique(issues, 'missing-field');
    if (!knownSources.length && sources.indexOf(SOURCE.UNKNOWN) >= 0) addUnique(issues, 'source-unknown');
    if (!event.hasEventId) addUnique(issues, 'legacy-event-id');

    let timestamp = null;
    let timeReliable = false;
    let rawTimestamp = '';
    let timePriority = 0;
    const timeCandidates = Array.isArray(event.timeCandidates) ? event.timeCandidates : [];
    const validTimes = timeCandidates.filter(function (item) { return Boolean(item.timestamp); });
    if (validTimes.length) {
      const maxPriority = Math.max.apply(null, validTimes.map(function (item) { return Number(item.priority) || 0; }));
      const top = validTimes.filter(function (item) { return (Number(item.priority) || 0) === maxPriority; });
      const uniqueTimes = uniqueText(top.map(function (item) { return item.timestamp; }));
      if (uniqueTimes.length > 1) {
        conflicts.push('time-conflict');
        conflictDetails.time = top.map(function (item) {
          return { timestamp: item.timestamp, rawTimestamp: item.rawTimestamp, dataSource: item.dataSource || '' };
        });
      } else {
        timestamp = uniqueTimes[0];
        timeReliable = true;
        timePriority = maxPriority;
        rawTimestamp = top[0].rawTimestamp || '';
      }
    } else if (timeCandidates.length) {
      addUnique(issues, 'time-invalid');
      rawTimestamp = timeCandidates[0].rawTimestamp || '';
    } else {
      addUnique(issues, 'time-missing');
    }

    let noteState = 'unknown';
    let noteExists = null;
    let orphaned = false;
    if (noteIds.length === 0) {
      noteState = 'missing';
    } else if (noteIds.length > 1) {
      noteState = 'conflict';
    } else if (noteValidation === 'available') {
      noteExists = Boolean(opts.noteIds && opts.noteIds[noteIds[0]]);
      noteState = noteExists ? 'exists' : 'missing';
      orphaned = !noteExists;
      if (orphaned) addUnique(issues, 'note-orphaned');
    } else if (noteValidation === 'unavailable') {
      noteState = 'unknown';
      addUnique(issues, 'notes-unavailable');
    }

    const source = knownSources.length === 1 ? knownSources[0] : SOURCE.UNKNOWN;
    const fatal = issues.some(function (issue) { return FATAL_ISSUES[issue] === true; });
    let verificationStatus = VERIFICATION.OK;
    if (fatal) verificationStatus = VERIFICATION.INVALID;
    else if (issues.indexOf('missing-note-id') >= 0 || issues.indexOf('missing-question-id') >= 0) verificationStatus = VERIFICATION.UNIDENTIFIED;
    else if (
      conflicts.length || source === SOURCE.UNKNOWN || noteIdRemapPending ||
      (noteState === 'unknown' && noteValidation !== 'skip') || noteState === 'conflict'
    ) {
      verificationStatus = VERIFICATION.PENDING;
    } else if (orphaned) verificationStatus = VERIFICATION.ORPHANED;
    else if (!event.hasEventId) verificationStatus = VERIFICATION.LEGACY;

    let reliability = RELIABILITY.HIGH;
    if (verificationStatus !== VERIFICATION.OK) reliability = RELIABILITY.LOW;
    else if (!timeReliable || fields.length === 0) reliability = RELIABILITY.MEDIUM;

    const dataSources = uniqueText(event.originalSources.map(function (item) { return item.dataSource; }));
    const rawSources = uniqueText(event.originalSources.map(function (item) { return item.rawSource; }));
    const noteIdOriginal = noteIdOriginals.join('|');
    const final = {
      eventId: event.eventId,
      hasEventId: Boolean(event.hasEventId),
      legacy: !event.hasEventId,
      noteId: noteIds.length === 1 ? noteIds[0] : '',
      questionId: questionIds.length === 1 ? questionIds[0] : '',
      field: fields.length === 1 ? fields[0] : '',
      source: source,
      correct: corrects.length === 1 ? corrects[0] : null,
      timestamp: timestamp,
      timeReliable: timeReliable,
      rawTimestamp: rawTimestamp,
      timePriority: timePriority,
      reliability: reliability,
      verificationStatus: verificationStatus,
      lowConfidence: reliability === RELIABILITY.LOW,
      orphaned: orphaned,
      noteExists: noteExists,
      noteState: noteState,
      noteIdOriginal: noteIdOriginal,
      noteIdRemapped: Boolean(
        noteIds.length === 1 &&
        noteIdOriginals.some(function (id) { return id !== noteIds[0]; })
      ),
      noteIdRemapPending: noteIdRemapPending,
      originalSource: rawSources.join('|'),
      originalSourceContainer: dataSources.join('+'),
      originalSources: event.originalSources.slice(),
      conflicts: conflicts,
      conflictDetails: conflictDetails,
      issues: issues,
      contextIssues: uniqueText(event.contextIssues),
      noteIdCandidates: noteIds.slice(),
      noteIdOriginalCandidates: noteIdOriginals.slice(),
      questionIdCandidates: questionIds.slice(),
      fieldCandidates: fields.slice(),
      sourceCandidates: sources.slice(),
      correctCandidates: corrects.slice(),
      timeCandidates: timeCandidates.slice(),
      sessionStatus: event.sessionStatus || '',
      dateKey: event.dateKey || '',
      recordType: event.recordType || ''
    };
    return final;
  }

  function collectFormalReviewEvents(records) {
    if (!Array.isArray(records)) return [];
    return records.map(function (raw, index) {
      if (!isObject(raw)) {
        const invalid = createCandidate('legacy:invalid:records:' + index, false);
        invalid.sourceCandidates = [SOURCE.UNKNOWN];
        invalid.contextIssues = ['raw-not-object'];
        invalid.recordType = 'invalid-record';
        addTrace(invalid, { dataSource: DATA_SOURCE.RECORDS, rawSource: '', index: index });
        return resolveEvent(invalid, { noteValidation: 'skip' });
      }
      const rawSource = trimmed(raw.source);
      const source = normalizeSource(rawSource);
      const rawEventId = trimmed(raw.eventId);
      const recordId = trimmed(raw.id);
      const eventId = rawEventId || ('legacy:records:' + (recordId || 'no-id') + ':' + index);
      const candidate = createCandidate(eventId, Boolean(rawEventId));
      const questionId = trimmed(raw.questionId);
      const snapshot = validSnapshotForQuestion(raw.questionSnapshot, questionId);
      if (raw.questionSnapshot !== undefined && raw.questionSnapshot !== null && !snapshot) {
        candidate.contextIssues.push('question-snapshot-mismatch');
      }
      addUnique(candidate.noteIdCandidates, trimmed(raw.noteId));
      if (snapshot) addUnique(candidate.noteIdCandidates, trimmed(snapshot.noteId));
      addUnique(candidate.noteIdOriginalCandidates, trimmed(raw.noteIdOriginal));
      if (snapshot) {
        addUnique(candidate.noteIdOriginalCandidates, trimmed(snapshot.noteIdOriginal));
        if (snapshot.noteIdRemapPending === true) addUnique(candidate.noteIdOriginalCandidates, trimmed(snapshot.noteId));
      }
      candidate.noteIdRemapPending =
        raw.noteIdRemapPending === true || Boolean(snapshot && snapshot.noteIdRemapPending === true);
      addUnique(candidate.questionIdCandidates, questionId);
      addUnique(candidate.fieldCandidates, trimmed(raw.field));
      if (snapshot) addUnique(candidate.fieldCandidates, trimmed(snapshot.field));
      candidate.sourceCandidates = [source];
      if (typeof raw.correct === 'boolean') candidate.correctCandidates = [raw.correct];
      candidate.recordType = trimmed(raw.type);
      addTrace(candidate, {
        dataSource: DATA_SOURCE.RECORDS,
        rawSource: rawSource,
        recordId: recordId,
        index: index,
        rawTimestamp: trimmed(raw.createdAt) || trimmed(raw.answeredAt)
      });
      if (source === SOURCE.FORMAL_REVIEW) addTimeCandidate(candidate, raw.createdAt, 2, DATA_SOURCE.RECORDS);
      else if (source === SOURCE.DAILY_QUIZ) addTimeCandidate(candidate, raw.answeredAt, 3, DATA_SOURCE.RECORDS);
      else if (source === SOURCE.WRONG_RETRY) addTimeCandidate(candidate, raw.answeredAt, 1, DATA_SOURCE.RECORDS);
      return resolveEvent(candidate, { noteValidation: 'skip' });
    });
  }

  function collectDailyQuizEvents(dailyRecords) {
    if (!isObject(dailyRecords)) return [];
    const events = [];
    Object.keys(dailyRecords).sort().forEach(function (date) {
      const day = dailyRecords[date];
      if (!isObject(day)) return;
      const questions = Array.isArray(day.questions) ? day.questions : [];
      const questionMap = {};
      questions.forEach(function (question) {
        if (!isObject(question)) return;
        const questionId = trimmed(question.id);
        if (questionId) questionMap[questionId] = question;
      });
      const answers = isObject(day.answers) ? day.answers : {};
      Object.keys(answers).sort().forEach(function (answerKey, index) {
        const answer = answers[answerKey];
        const rawEventId = isObject(answer) ? trimmed(answer.eventId) : '';
        const fallback = 'legacy:daily:' + date + ':' + answerKey;
        const candidate = createCandidate(rawEventId || fallback, Boolean(rawEventId));
        candidate.dateKey = date;
        candidate.sourceCandidates = [SOURCE.DAILY_QUIZ];
        if (!isObject(answer)) {
          candidate.contextIssues = ['raw-not-object'];
          candidate.recordType = 'invalid-daily-answer';
          addTrace(candidate, {
            dataSource: DATA_SOURCE.DAILY_QUIZ,
            rawSource: 'daily_quiz',
            date: date,
            answerKey: answerKey,
            index: index
          });
          events.push(resolveEvent(candidate, { noteValidation: 'skip' }));
          return;
        }
        const answerQuestionId = trimmed(answer.questionId);
        addUnique(candidate.questionIdCandidates, answerQuestionId);
        addUnique(candidate.questionIdCandidates, trimmed(answerKey));
        const question = questionMap[answerQuestionId] || questionMap[answerKey] || null;
        if (answerQuestionId && answerKey && answerQuestionId !== answerKey) {
          candidate.contextIssues.push('question-id-map-conflict');
        }
        if (!question) candidate.contextIssues.push('question-snapshot-missing');
        addUnique(candidate.noteIdCandidates, trimmed(answer.noteId));
        if (question) addUnique(candidate.noteIdCandidates, trimmed(question.noteId));
        addUnique(candidate.noteIdCandidates, trimmed(day.noteId));
        addUnique(candidate.noteIdOriginalCandidates, trimmed(answer.noteIdOriginal));
        addUnique(candidate.noteIdOriginalCandidates, trimmed(day.noteIdOriginal));
        if (question) {
          addUnique(candidate.noteIdOriginalCandidates, trimmed(question.noteIdOriginal));
          if (question.noteIdRemapPending === true) addUnique(candidate.noteIdOriginalCandidates, trimmed(question.noteId));
        }
        if (day.noteIdRemapPending === true) addUnique(candidate.noteIdOriginalCandidates, trimmed(day.noteId));
        candidate.noteIdRemapPending = Boolean(
          answer.noteIdRemapPending === true ||
          day.noteIdRemapPending === true ||
          (question && question.noteIdRemapPending === true)
        );
        addUnique(candidate.fieldCandidates, trimmed(answer.field));
        if (question) addUnique(candidate.fieldCandidates, trimmed(question.field));
        if (typeof answer.correct === 'boolean') candidate.correctCandidates = [answer.correct];
        candidate.recordType = 'daily_quiz_answer';
        addTrace(candidate, {
          dataSource: DATA_SOURCE.DAILY_QUIZ,
          rawSource: trimmed(answer.source) || 'daily_quiz',
          date: date,
          answerKey: answerKey,
          questionId: answerQuestionId || trimmed(answerKey),
          index: index,
          rawTimestamp: trimmed(answer.answeredAt)
        });
        addTimeCandidate(candidate, answer.answeredAt, 3, DATA_SOURCE.DAILY_QUIZ);
        events.push(resolveEvent(candidate, { noteValidation: 'skip' }));
      });
    });
    return events;
  }

  function collectWrongRetryEvents(retryStore) {
    if (!isObject(retryStore) || !isObject(retryStore.sessions)) return [];
    const events = [];
    Object.keys(retryStore.sessions).sort(function (a, b) {
      const left = retryStore.sessions[a];
      const right = retryStore.sessions[b];
      const leftAt = isObject(left) ? trimmed(left.startedAt) : '';
      const rightAt = isObject(right) ? trimmed(right.startedAt) : '';
      if (leftAt !== rightAt) return leftAt < rightAt ? -1 : 1;
      return a < b ? -1 : (a > b ? 1 : 0);
    }).forEach(function (sessionId) {
      const session = retryStore.sessions[sessionId];
      if (!isObject(session) || !Array.isArray(session.items)) return;
      session.items.forEach(function (item) {
        if (!isObject(item) || !item.answer) return;
        const answer = item.answer;
        const questionId = trimmed(item.questionId);
        const snapshot = validSnapshotForQuestion(item.questionSnapshot, questionId);
        const rawEventId = isObject(answer) ? trimmed(answer.eventId) : '';
        const itemId = trimmed(item.itemId);
        const fallback = 'legacy:retry:' + sessionId + ':' + (itemId || 'no-item');
        const candidate = createCandidate(rawEventId || fallback, Boolean(rawEventId));
        if (item.questionSnapshot !== undefined && item.questionSnapshot !== null && !snapshot) {
          candidate.contextIssues.push('question-snapshot-mismatch');
        }
        candidate.sessionStatus = trimmed(session.status);
        candidate.sourceCandidates = [SOURCE.WRONG_RETRY];
        addUnique(candidate.questionIdCandidates, questionId);
        addUnique(candidate.noteIdCandidates, trimmed(item.noteId));
        if (snapshot) addUnique(candidate.noteIdCandidates, trimmed(snapshot.noteId));
        addUnique(candidate.noteIdOriginalCandidates, trimmed(item.noteIdOriginal));
        if (snapshot) {
          addUnique(candidate.noteIdOriginalCandidates, trimmed(snapshot.noteIdOriginal));
          if (snapshot.noteIdRemapPending === true) addUnique(candidate.noteIdOriginalCandidates, trimmed(snapshot.noteId));
        }
        candidate.noteIdRemapPending =
          item.noteIdRemapPending === true || Boolean(snapshot && snapshot.noteIdRemapPending === true);
        addUnique(candidate.fieldCandidates, trimmed(item.field));
        if (snapshot) addUnique(candidate.fieldCandidates, trimmed(snapshot.field));
        candidate.recordType = 'wrong_retry_answer';
        if (!isObject(answer)) {
          candidate.contextIssues = ['raw-not-object'];
          addTrace(candidate, {
            dataSource: DATA_SOURCE.WRONG_RETRY,
            rawSource: 'wrong_retry',
            sessionId: sessionId,
            itemId: itemId,
            sessionStatus: trimmed(session.status)
          });
          events.push(resolveEvent(candidate, { noteValidation: 'skip' }));
          return;
        }
        if (typeof answer.correct === 'boolean') candidate.correctCandidates = [answer.correct];
        addTrace(candidate, {
          dataSource: DATA_SOURCE.WRONG_RETRY,
          rawSource: 'wrong_retry',
          sessionId: sessionId,
          itemId: itemId,
          sessionStatus: trimmed(session.status),
          rawTimestamp: trimmed(answer.answeredAt)
        });
        addTimeCandidate(candidate, answer.answeredAt, 1, DATA_SOURCE.WRONG_RETRY);
        events.push(resolveEvent(candidate, { noteValidation: 'skip' }));
      });
    });
    return events;
  }

  function mergeCandidateArrays(target, source) {
    [
      'noteIdCandidates', 'noteIdOriginalCandidates', 'questionIdCandidates', 'fieldCandidates', 'sourceCandidates',
      'correctCandidates', 'contextIssues'
    ].forEach(function (key) {
      (source[key] || []).forEach(function (value) { addUnique(target[key], value); });
    });
    const timeSeen = {};
    (source.timeCandidates || []).forEach(function (item) {
      const key = JSON.stringify(item);
      if (!timeSeen[key]) {
        timeSeen[key] = true;
        target.timeCandidates.push(item);
      }
    });
    (source.originalSources || []).forEach(function (item) {
      const key = JSON.stringify(item);
      if (!target._traceSeen[key]) {
        target._traceSeen[key] = true;
        target.originalSources.push(item);
      }
    });
  }

  function mergeGroup(group) {
    if (group.length === 1) {
      const single = group[0];
      return resolveEvent({
        eventId: single.eventId,
        hasEventId: single.hasEventId,
        noteIdCandidates: single.noteIdCandidates || [],
        noteIdOriginalCandidates: single.noteIdOriginalCandidates || [],
        noteIdRemapPending: single.noteIdRemapPending === true,
        questionIdCandidates: single.questionIdCandidates || [],
        fieldCandidates: single.fieldCandidates || [],
        sourceCandidates: single.sourceCandidates || [],
        correctCandidates: single.correctCandidates || [],
        timeCandidates: single.timeCandidates || [],
        originalSources: single.originalSources || [],
        contextIssues: single.contextIssues || [],
        sessionStatus: single.sessionStatus || '',
        dateKey: single.dateKey || '',
        recordType: single.recordType || ''
      }, { noteValidation: 'skip' });
    }
    const base = createCandidate(group[0].eventId, group.some(function (item) { return item.hasEventId === true; }));
    base._traceSeen = {};
    group.forEach(function (item) {
      mergeCandidateArrays(base, item);
      if (item.noteIdRemapPending === true) base.noteIdRemapPending = true;
      if (!base.sessionStatus && item.sessionStatus) base.sessionStatus = item.sessionStatus;
      if (!base.dateKey && item.dateKey) base.dateKey = item.dateKey;
      if (!base.recordType && item.recordType) base.recordType = item.recordType;
    });
    delete base._traceSeen;
    return resolveEvent(base, { noteValidation: 'skip' });
  }

  function deduplicateLearningEvents(events) {
    if (!Array.isArray(events)) return [];
    const groups = {};
    const order = [];
    events.forEach(function (event) {
      const key = (event.hasEventId ? 'id:' : 'legacy:') + text(event.eventId);
      if (!groups[key]) {
        groups[key] = [];
        order.push(key);
      }
      groups[key].push(event);
    });
    return order.map(function (key) { return mergeGroup(groups[key]); });
  }

  function validateLearningEvents(events, options) {
    const opts = options || {};
    const noteIds = {};
    if (Array.isArray(opts.notes)) {
      opts.notes.forEach(function (note) {
        if (isObject(note) && trimmed(note.id)) noteIds[trimmed(note.id)] = true;
      });
    }
    return (Array.isArray(events) ? events : []).map(function (event) {
      return resolveEvent(event, {
        noteValidation: opts.notesAvailable ? 'available' : 'unavailable',
        noteIds: noteIds
      });
    });
  }

  function readJsonSource(key) {
    if (typeof localStorage === 'undefined' || !localStorage || typeof localStorage.getItem !== 'function') {
      return { key: key, present: false, ok: false, value: null, error: 'localStorage 不可用' };
    }
    let raw;
    try {
      raw = localStorage.getItem(key);
    } catch (error) {
      return { key: key, present: false, ok: false, value: null, error: error && error.message ? error.message : '读取失败' };
    }
    if (raw === null) return { key: key, present: false, ok: true, value: null, error: '' };
    try {
      return { key: key, present: true, ok: true, value: JSON.parse(raw), error: '' };
    } catch (error) {
      return {
        key: key,
        present: true,
        ok: false,
        value: null,
        error: error && error.message ? error.message : 'JSON 解析失败'
      };
    }
  }

  function readSources() {
    const mainRead = readJsonSource(STORAGE_KEY);
    const dailyRead = readJsonSource(DAILY_QUIZ_STORAGE_KEY);
    const retryRead = readJsonSource(WRONG_RETRY_STORAGE_KEY);
    const state = {
      main: {
        key: STORAGE_KEY,
        present: mainRead.present,
        ok: mainRead.ok,
        value: { notes: [], records: [] },
        notesAvailable: true,
        recordsAvailable: true,
        error: mainRead.error,
        warnings: []
      },
      dailyQuiz: {
        key: DAILY_QUIZ_STORAGE_KEY,
        present: dailyRead.present,
        ok: dailyRead.ok,
        value: {},
        error: dailyRead.error,
        warnings: []
      },
      wrongRetry: {
        key: WRONG_RETRY_STORAGE_KEY,
        present: retryRead.present,
        ok: retryRead.ok,
        value: { version: 1, sessions: {} },
        version: 1,
        compatible: true,
        error: retryRead.error,
        warnings: []
      }
    };

    if (state.main.present) {
      if (!state.main.ok) {
        state.main.notesAvailable = false;
        state.main.recordsAvailable = false;
      } else if (!isObject(mainRead.value)) {
        state.main.ok = false;
        state.main.notesAvailable = false;
        state.main.recordsAvailable = false;
        state.main.error = '主数据根节点不是对象';
      } else {
        state.main.notesAvailable = Array.isArray(mainRead.value.notes);
        state.main.recordsAvailable = Array.isArray(mainRead.value.records);
        state.main.value = {
          notes: state.main.notesAvailable ? mainRead.value.notes : [],
          records: state.main.recordsAvailable ? mainRead.value.records : []
        };
        if (!state.main.notesAvailable) state.main.warnings.push('notes 字段缺失或不是数组');
        if (!state.main.recordsAvailable) state.main.warnings.push('records 字段缺失或不是数组');
      }
    }

    if (state.dailyQuiz.present) {
      if (!state.dailyQuiz.ok) {
        state.dailyQuiz.value = {};
      } else if (!isObject(dailyRead.value)) {
        state.dailyQuiz.ok = false;
        state.dailyQuiz.error = '每日选择题数据根节点不是对象';
        state.dailyQuiz.value = {};
      } else {
        state.dailyQuiz.value = dailyRead.value;
      }
    }

    if (state.wrongRetry.present) {
      if (!state.wrongRetry.ok) {
        state.wrongRetry.value = { version: 1, sessions: {} };
      } else if (!isObject(retryRead.value)) {
        state.wrongRetry.ok = false;
        state.wrongRetry.error = '错题重练数据根节点不是对象';
        state.wrongRetry.value = { version: 1, sessions: {} };
      } else {
        state.wrongRetry.version = typeof retryRead.value.version === 'number' ? retryRead.value.version : 0;
        state.wrongRetry.compatible = state.wrongRetry.version === 1;
        if (!isObject(retryRead.value.sessions)) {
          state.wrongRetry.ok = false;
          state.wrongRetry.error = '错题重练 sessions 字段缺失或不是对象';
          state.wrongRetry.value = { version: 1, sessions: {} };
        } else {
          state.wrongRetry.value = retryRead.value;
          if (!state.wrongRetry.compatible) state.wrongRetry.warnings.push('错题重练数据版本不是 1，已只读保留原始结构');
        }
      }
    }

    return state;
  }

  function sourceDiagnostics(state) {
    return {
      main: {
        key: state.main.key,
        present: state.main.present,
        ok: state.main.ok,
        notesAvailable: state.main.notesAvailable,
        recordsAvailable: state.main.recordsAvailable,
        error: state.main.error || '',
        warnings: state.main.warnings.slice()
      },
      dailyQuiz: {
        key: state.dailyQuiz.key,
        present: state.dailyQuiz.present,
        ok: state.dailyQuiz.ok,
        error: state.dailyQuiz.error || '',
        warnings: state.dailyQuiz.warnings.slice()
      },
      wrongRetry: {
        key: state.wrongRetry.key,
        present: state.wrongRetry.present,
        ok: state.wrongRetry.ok,
        version: state.wrongRetry.version,
        compatible: state.wrongRetry.compatible,
        error: state.wrongRetry.error || '',
        warnings: state.wrongRetry.warnings.slice()
      }
    };
  }

  function readErrorList(state) {
    const errors = [];
    ['main', 'dailyQuiz', 'wrongRetry'].forEach(function (name) {
      const source = state[name];
      if (!source.ok && source.error) errors.push({ source: name, message: source.error });
      (source.warnings || []).forEach(function (message) {
        errors.push({ source: name, message: message });
      });
    });
    return errors;
  }

  function emptyCounts() {
    const counts = {};
    counts[SOURCE.FORMAL_REVIEW] = 0;
    counts[SOURCE.DAILY_QUIZ] = 0;
    counts[SOURCE.WRONG_RETRY] = 0;
    counts[SOURCE.UNKNOWN] = 0;
    return counts;
  }

  function buildFromSources(sourceState) {
    const state = sourceState || readSources();
    const notesAvailable = Boolean(state.main && state.main.ok && state.main.notesAvailable);
    const records = state.main && state.main.ok && state.main.recordsAvailable ? state.main.value.records : [];
    const notes = state.main && state.main.ok && state.main.notesAvailable ? state.main.value.notes : [];
    const dailyRecords = state.dailyQuiz && state.dailyQuiz.ok ? state.dailyQuiz.value : {};
    const retryStore = state.wrongRetry && state.wrongRetry.ok ? state.wrongRetry.value : {};
    const rawCandidates = [];

    collectFormalReviewEvents(records).forEach(function (event) { rawCandidates.push(event); });
    collectDailyQuizEvents(dailyRecords).forEach(function (event) { rawCandidates.push(event); });
    collectWrongRetryEvents(retryStore).forEach(function (event) { rawCandidates.push(event); });

    const deduplicated = deduplicateLearningEvents(rawCandidates);
    const events = validateLearningEvents(deduplicated, { notes: notes, notesAvailable: notesAvailable });
    const byNoteId = {};
    events.forEach(function (event) {
      if (!event.noteId) return;
      if (!byNoteId[event.noteId]) byNoteId[event.noteId] = [];
      byNoteId[event.noteId].push(event);
    });

    const sourceCounts = emptyCounts();
    const rawSourceCounts = emptyCounts();
    rawCandidates.forEach(function (event) {
      if (rawSourceCounts[event.source] === undefined) rawSourceCounts[event.source] = 0;
      rawSourceCounts[event.source] += 1;
    });
    events.forEach(function (event) {
      if (sourceCounts[event.source] === undefined) sourceCounts[event.source] = 0;
      sourceCounts[event.source] += 1;
    });

    const diagnostics = {
      totalEvents: events.length,
      rawEvents: rawCandidates.length,
      deduplicatedEvents: rawCandidates.length - events.length,
      legacyEvents: events.filter(function (event) { return event.legacy; }).length,
      unreliableTimeEvents: events.filter(function (event) { return !event.timeReliable; }).length,
      conflictedEvents: events.filter(function (event) { return event.conflicts.length > 0; }).length,
      orphanedEvents: events.filter(function (event) { return event.orphaned; }).length,
      invalidEvents: events.filter(function (event) {
        return event.verificationStatus === VERIFICATION.INVALID || event.verificationStatus === VERIFICATION.UNIDENTIFIED;
      }).length,
      malformedEvents: events.filter(function (event) { return event.verificationStatus === VERIFICATION.INVALID; }).length,
      unidentifiedEvents: events.filter(function (event) { return event.verificationStatus === VERIFICATION.UNIDENTIFIED; }).length,
      sourceCounts: sourceCounts,
      rawSourceCounts: rawSourceCounts,
      sourceStatus: sourceDiagnostics(state),
      readErrors: readErrorList(state),
      notesAvailable: notesAvailable,
      complete: Boolean(
        state.main && state.main.ok && state.main.notesAvailable && state.main.recordsAvailable &&
        state.dailyQuiz && state.dailyQuiz.ok &&
        state.wrongRetry && state.wrongRetry.ok && state.wrongRetry.compatible
      )
    };
    return { events: events, byNoteId: byNoteId, diagnostics: diagnostics };
  }

  function build(options) {
    const opts = options || {};
    return buildFromSources(opts.sourceState || readSources());
  }

  const api = {
    SOURCES: SOURCE,
    VERIFICATION_STATUSES: VERIFICATION,
    RELIABILITY_LEVELS: RELIABILITY,
    DATA_SOURCES: DATA_SOURCE,
    collectFormalReviewEvents: collectFormalReviewEvents,
    collectDailyQuizEvents: collectDailyQuizEvents,
    collectWrongRetryEvents: collectWrongRetryEvents,
    deduplicateLearningEvents: deduplicateLearningEvents,
    validateLearningEvents: validateLearningEvents,
    readSources: readSources,
    buildFromSources: buildFromSources,
    build: build
  };
  if (typeof globalThis !== 'undefined') globalThis.PKMLearningEvidence = api;
  return api;
})();

function buildLearningEvidenceIndex(options) {
  return LearningEvidence.build(options);
}

// ---------- 第五期 5B：薄弱知识评分与优先级排序 ----------
// 本模块只在 5A 证据索引和当前知识数据上计算，不读写 localStorage。
// 默认参数是项目内的规则参数，并未由真实用户数据校准。
const LearningPriority = (function () {
  const TIER = Object.freeze({ WEAK_EVIDENCE: 1, REVIEW_DUE: 2, BASELINE_PENDING: 3 });
  const TIER_META = Object.freeze({
    1: { key: 'weak_evidence', label: '有薄弱证据' },
    2: { key: 'review_due', label: '正式复习到期' },
    3: { key: 'baseline_pending', label: '待建立基线' }
  });
  const SOURCE_KEYS = ['formal_review', 'daily_quiz', 'wrong_retry', 'unknown'];
  const DAY_MS = 86400000;

  function isObject(value) {
    return Boolean(value) && typeof value === 'object' && !Array.isArray(value);
  }

  function text(value) {
    return value === undefined || value === null ? '' : String(value);
  }

  function trimmed(value) {
    return text(value).trim();
  }

  function clamp(value) {
    return Math.max(0, Math.min(1, value));
  }

  function round6(value) {
    return Math.round(Number(value) * 1000000) / 1000000;
  }

  function numberValue(value, fallback) {
    const number = Number(value);
    return Number.isFinite(number) ? number : fallback;
  }

  function addUnique(list, value) {
    if (value === undefined || value === null || value === '') return;
    if (list.indexOf(value) < 0) list.push(value);
  }

  function lexicalCompare(left, right) {
    const a = text(left);
    const b = text(right);
    return a < b ? -1 : (a > b ? 1 : 0);
  }

  function deepFreeze(value) {
    if (!value || typeof value !== 'object' || Object.isFrozen(value)) return value;
    Object.keys(value).forEach(function (key) { deepFreeze(value[key]); });
    return Object.freeze(value);
  }

  function copyConfigValue(value) {
    if (Array.isArray(value)) return value.map(copyConfigValue);
    if (isObject(value)) {
      const copy = {};
      Object.keys(value).forEach(function (key) { copy[key] = copyConfigValue(value[key]); });
      return copy;
    }
    return value;
  }

  function mergeConfig(base, override) {
    const result = copyConfigValue(base);
    if (!isObject(override)) return result;
    Object.keys(override).forEach(function (key) {
      if (override[key] === undefined) return;
      if (isObject(result[key]) && isObject(override[key])) {
        result[key] = mergeConfig(result[key], override[key]);
      } else {
        result[key] = copyConfigValue(override[key]);
      }
    });
    return result;
  }

  const DEFAULT_CONFIG = deepFreeze({
    evidence: {
      // 错误权重：正式复习最高，重练次之，每日选择题为辅助，unknown 不归入正式复习。
      sourceWeights: { formal_review: 1.0, daily_quiz: 0.3, wrong_retry: 0.4, unknown: 0.15 },
      // 正确权重只抵消同来源的错误，避免用辅助来源或重练正确抹平正式复习错误。
      correctWeights: { formal_review: 0.55, daily_quiz: 0.12, wrong_retry: 0.2, unknown: 0.05 },
      // 各来源的时间半衰期；这些是规则默认值，不是真实用户数据校准结果。
      halfLifeDays: { formal_review: 45, daily_quiz: 30, wrong_retry: 35, unknown: 60 },
      // 时间不可靠时不能假设发生在今天，只保留较低的静态历史权重。
      unreliableTimeFactor: 0.35,
      // 没有原始 eventId 的 legacy 事件继续保留，但降低权重。
      legacyFactor: 0.55,
      // reviewStatus 只作状态辅助，不能直接覆盖答题事件证据。
      statusAdjustment: { unmastered: 0.08, needs_review: 0.05, mastered: -0.08, unknown: 0 },
      // 连续错误只加有限增量，不无限累计。
      consecutiveWrongBonus: { formal_review: 0.1, daily_quiz: 0.03, wrong_retry: 0.04, unknown: 0 },
      consecutiveWrongMaxExtra: 2,
      saturationConstant: 1.0,
      tier1MinimumWeakness: 0.02,
      recentWindowDays: 30,
      baselineMinimumEvents: 1
    },
    urgency: {
      // 到期/逾期区间只决定紧迫度，不参与薄弱度计算。
      overdueBase: 0.55,
      overdueStep: 0.15,
      dueToday: 0.45,
      futureBase: 0.18,
      futureHalfLifeDays: 14,
      // mastered 降低日期带来的紧迫度；没有错误证据时不会单凭旧日期进入到期层。
      statusFactor: { unmastered: 1.0, needs_review: 1.05, mastered: 0.15, unknown: 0.7 }
    },
    confidence: {
      targetEventCount: 6,
      // 置信度只看证据数量、字段完整性和来源完整性，不看作答对错或薄弱度。
      weights: {
        sourceCoverage: 0.25,
        eventVolume: 0.2,
        eventIdReliability: 0.15,
        timeReliability: 0.15,
        sourceClarity: 0.1,
        usableShare: 0.1,
        structuralCompleteness: 0.05
      },
      volumeFactorFloor: 0.55,
      incompleteSourceCoverage: 0.25,
      conflictPenaltyPerEvent: 0.15,
      maxConflictPenalty: 0.45,
      orphanPenaltyPerEvent: 0.03,
      maxOrphanPenalty: 0.15
    },
    ranking: {
      // 置信度只作为排序修正，不解释为答题正确概率。
      confidenceScaleBase: 0.75,
      // 分层优先：第一层优先薄弱证据，第二层优先到期，第三层优先待建立基线。
      tier1: { weakness: 0.65, urgency: 0.25, confidence: 0.1 },
      tier2: { urgency: 0.8, confidence: 0.2 },
      tier3: { urgency: 0.45, confidence: 0.25, baselineNeed: 0.3 }
    }
  });

  function normalizeDateKey(value) {
    if (typeof value !== 'string') return '';
    const match = value.trim().match(/^(\d{4})-(\d{2})-(\d{2})(?:[T ].*)?$/);
    if (!match) return '';
    const year = Number(match[1]);
    const month = Number(match[2]);
    const day = Number(match[3]);
    if (year < 1000 || month < 1 || month > 12 || day < 1) return '';
    const maxDay = new Date(Date.UTC(year, month, 0)).getUTCDate();
    if (day > maxDay) return '';
    return match[1] + '-' + match[2] + '-' + match[3];
  }

  function dateKeyMs(value) {
    const key = normalizeDateKey(value);
    if (!key) return null;
    const parts = key.split('-');
    return Date.UTC(Number(parts[0]), Number(parts[1]) - 1, Number(parts[2]));
  }

  function parseAsOf(value) {
    if (value === undefined || value === null || value === '') return null;
    if (typeof value === 'number' && Number.isFinite(value)) {
      const dateKey = new Date(value).toISOString().slice(0, 10);
      return { ms: value, dateKey: dateKey, raw: value };
    }
    if (Object.prototype.toString.call(value) === '[object Date]') {
      const ms = value.getTime();
      if (!Number.isFinite(ms)) return null;
      return { ms: ms, dateKey: new Date(ms).toISOString().slice(0, 10), raw: value };
    }
    if (typeof value !== 'string') return null;
    const raw = value.trim();
    const dateOnly = normalizeDateKey(raw);
    if (dateOnly && /^\d{4}-\d{2}-\d{2}$/.test(raw)) {
      return { ms: dateKeyMs(dateOnly), dateKey: dateOnly, raw: value };
    }
    const match = raw.match(/^(\d{4})-(\d{2})-(\d{2})[T ](\d{2}):(\d{2})(?::(\d{2})(?:\.(\d{1,3}))?)?(Z|z|([+-])(\d{2}):?(\d{2}))$/);
    if (!match) return null;
    const year = Number(match[1]);
    const month = Number(match[2]);
    const day = Number(match[3]);
    const hour = Number(match[4]);
    const minute = Number(match[5]);
    const second = Number(match[6] || 0);
    const millis = Number(((match[7] || '') + '000').slice(0, 3));
    if (year < 1000 || month < 1 || month > 12 || hour > 23 || minute > 59 || second > 59) return null;
    const maxDay = new Date(Date.UTC(year, month, 0)).getUTCDate();
    if (day < 1 || day > maxDay) return null;
    let offsetMinutes = 0;
    if (match[8] !== 'Z' && match[8] !== 'z') {
      const offsetHour = Number(match[10]);
      const offsetMinute = Number(match[11]);
      if (offsetHour > 23 || offsetMinute > 59) return null;
      offsetMinutes = (match[9] === '-' ? -1 : 1) * (offsetHour * 60 + offsetMinute);
    }
    const ms = Date.UTC(year, month - 1, day, hour, minute, second, millis) - offsetMinutes * 60000;
    if (!Number.isFinite(ms)) return null;
    return { ms: ms, dateKey: new Date(ms).toISOString().slice(0, 10), raw: value };
  }

  function dayDifference(fromKey, toKey) {
    const from = dateKeyMs(fromKey);
    const to = dateKeyMs(toKey);
    if (from === null || to === null) return null;
    return Math.round((to - from) / DAY_MS);
  }

  function normalizeReviewStatus(value) {
    const status = trimmed(value);
    if (status === 'unmastered' || status === 'needs_review' || status === 'mastered') return status;
    return 'unknown';
  }

  function normalizeSessionStatus(value) {
    const status = trimmed(value);
    if (status === 'in_progress' || status === 'completed' || status === 'abandoned') return status;
    return 'unknown';
  }

  function eventTimeMs(event) {
    if (!event || event.timeReliable !== true || !event.timestamp) return null;
    const ms = Date.parse(event.timestamp);
    return Number.isFinite(ms) ? ms : null;
  }

  function usableEvent(event) {
    if (!isObject(event) || event.orphaned === true) return false;
    if (typeof event.correct !== 'boolean') return false;
    if (!text(event.questionId)) return false;
    if (Array.isArray(event.conflicts) && event.conflicts.length) return false;
    if (event.verificationStatus === 'invalid' || event.verificationStatus === 'unidentified' || event.verificationStatus === 'orphaned') return false;
    return true;
  }

  function eventSource(event) {
    const source = text(event && event.source);
    return SOURCE_KEYS.indexOf(source) >= 0 ? source : 'unknown';
  }

  function emptySourceStats() {
    return {
      eventCount: 0,
      usableCount: 0,
      wrongCount: 0,
      correctCount: 0,
      errorScore: 0,
      correctScore: 0,
      reliableTimeCount: 0,
      unreliableTimeCount: 0,
      recentWrongCount: 0,
      recentCorrectCount: 0,
      lastResult: null,
      lastTimestamp: '',
      consecutiveWrong: 0
    };
  }

  function createSummary() {
    const summary = {
      eventCount: 0,
      usableEventCount: 0,
      skippedEventCount: 0,
      conflictEventCount: 0,
      invalidEventCount: 0,
      sourceUnknownEventCount: 0,
      legacyEventCount: 0,
      unreliableTimeEventCount: 0,
      futureTimestampEventCount: 0,
      fieldMissingEventCount: 0,
      noteIdRemapPendingEventCount: 0,
      snapshotMismatchEventCount: 0,
      usableReliableIdCount: 0,
      usableReliableTimeCount: 0,
      usableKnownSourceCount: 0,
      structuralIssueEventCount: 0,
      recentCorrectCount: 0,
      recentWrongCount: 0,
      hasErrorEvidence: false,
      sources: {},
      retrySessionStatusCounts: { in_progress: 0, completed: 0, abandoned: 0, unknown: 0 }
    };
    SOURCE_KEYS.forEach(function (key) { summary.sources[key] = emptySourceStats(); });
    return summary;
  }

  function summarizeNoteEvents(noteId, events, asOfInfo, config) {
    const summary = createSummary();
    const orderedBySource = {};
    SOURCE_KEYS.forEach(function (key) { orderedBySource[key] = []; });
    const recentWindowDays = Math.max(0, numberValue(config.evidence.recentWindowDays, 30));

    (Array.isArray(events) ? events : []).forEach(function (event, index) {
      if (!isObject(event)) return;
      if (event.noteId && event.noteId !== noteId) return;
      summary.eventCount += 1;
      const sourceKey = eventSource(event);
      const source = summary.sources[sourceKey];
      source.eventCount += 1;
      if (Array.isArray(event.conflicts) && event.conflicts.length) summary.conflictEventCount += 1;
      if (
        event.verificationStatus === 'invalid' ||
        event.verificationStatus === 'unidentified' ||
        event.verificationStatus === 'orphaned'
      ) {
        summary.invalidEventCount += 1;
      }
      if (!usableEvent(event)) {
        summary.skippedEventCount += 1;
        return;
      }

      summary.usableEventCount += 1;
      source.usableCount += 1;
      if (event.correct === false) {
        source.wrongCount += 1;
        summary.hasErrorEvidence = true;
      } else {
        source.correctCount += 1;
      }
      if (event.hasEventId === true) summary.usableReliableIdCount += 1;
      else summary.legacyEventCount += 1;
      if (sourceKey !== 'unknown') summary.usableKnownSourceCount += 1;
      else summary.sourceUnknownEventCount += 1;
      if (event.noteIdRemapPending === true) summary.noteIdRemapPendingEventCount += 1;
      if (!text(event.field)) summary.fieldMissingEventCount += 1;
      if (
        event.contextIssues &&
        (event.contextIssues.indexOf('question-snapshot-mismatch') >= 0 ||
         event.contextIssues.indexOf('question-snapshot-id-mismatch') >= 0)
      ) {
        summary.snapshotMismatchEventCount += 1;
      }
      if (
        !text(event.field) ||
        event.noteIdRemapPending === true ||
        (event.contextIssues && event.contextIssues.indexOf('question-snapshot-mismatch') >= 0)
      ) {
        summary.structuralIssueEventCount += 1;
      }
      if (sourceKey === 'wrong_retry') {
        const sessionStatus = normalizeSessionStatus(event.sessionStatus);
        summary.retrySessionStatusCounts[sessionStatus] += 1;
      }

      const timeMs = eventTimeMs(event);
      let factor = 1;
      let isRecent = false;
      if (timeMs !== null) {
        const ageDaysRaw = (asOfInfo.ms - timeMs) / DAY_MS;
        const ageDays = Math.max(0, ageDaysRaw);
        const halfLife = Math.max(0.0001, numberValue(config.evidence.halfLifeDays[sourceKey], 45));
        factor *= Math.pow(0.5, ageDays / halfLife);
        summary.usableReliableTimeCount += 1;
        source.reliableTimeCount += 1;
        if (ageDaysRaw < 0) {
          summary.futureTimestampEventCount += 1;
        } else {
          orderedBySource[sourceKey].push({
            ms: timeMs,
            correct: event.correct,
            eventId: event.eventId,
            index: index,
            timestamp: event.timestamp
          });
          if (ageDaysRaw <= recentWindowDays) isRecent = true;
        }
      } else {
        factor *= Math.max(0, numberValue(config.evidence.unreliableTimeFactor, 0.35));
        summary.unreliableTimeEventCount += 1;
        source.unreliableTimeCount += 1;
      }
      if (event.hasEventId !== true) {
        factor *= Math.max(0, numberValue(config.evidence.legacyFactor, 0.55));
      }
      if (isRecent) {
        if (event.correct === false) {
          summary.recentWrongCount += 1;
          source.recentWrongCount += 1;
        } else {
          summary.recentCorrectCount += 1;
          source.recentCorrectCount += 1;
        }
      }
      const baseWeight = event.correct === false
        ? numberValue(config.evidence.sourceWeights[sourceKey], 0)
        : numberValue(config.evidence.correctWeights[sourceKey], 0);
      if (event.correct === false) source.errorScore += baseWeight * factor;
      else source.correctScore += baseWeight * factor;
    });

    SOURCE_KEYS.forEach(function (sourceKey) {
      const ordered = orderedBySource[sourceKey].sort(function (left, right) {
        if (left.ms !== right.ms) return left.ms < right.ms ? -1 : 1;
        const byEventId = lexicalCompare(left.eventId, right.eventId);
        if (byEventId !== 0) return byEventId;
        return left.index - right.index;
      });
      if (!ordered.length) return;
      const stats = summary.sources[sourceKey];
      const last = ordered[ordered.length - 1];
      stats.lastResult = last.correct;
      stats.lastTimestamp = last.timestamp;
      let streak = 0;
      for (let i = ordered.length - 1; i >= 0; i -= 1) {
        if (ordered[i].correct === false) streak += 1;
        else break;
      }
      stats.consecutiveWrong = streak;
    });
    return summary;
  }

  function calculateWeakness(summary, note, config) {
    const cfg = config || DEFAULT_CONFIG;
    const perSourceNet = {};
    let totalErrorScore = 0;
    let totalCorrectScore = 0;
    SOURCE_KEYS.forEach(function (sourceKey) {
      const source = summary.sources[sourceKey];
      const net = Math.max(0, source.errorScore - source.correctScore);
      perSourceNet[sourceKey] = round6(net);
      totalErrorScore += source.errorScore;
      totalCorrectScore += source.correctScore;
    });
    // 正确回答可以抵消整体错误证据，但不同来源使用不同权重；
    // 辅助来源的正确回答不能单独把正式复习错误清零。
    const grossNet = Math.max(0, totalErrorScore - totalCorrectScore);
    let streakBonus = 0;
    const maxExtra = Math.max(0, numberValue(cfg.evidence.consecutiveWrongMaxExtra, 2));
    SOURCE_KEYS.forEach(function (sourceKey) {
      const source = summary.sources[sourceKey];
      const extra = Math.max(0, source.consecutiveWrong - 1);
      if (extra > 0 && source.lastResult === false) {
        streakBonus += Math.max(0, numberValue(cfg.evidence.consecutiveWrongBonus[sourceKey], 0)) *
          Math.min(extra, maxExtra);
      }
    });
    const reviewStatus = normalizeReviewStatus(note && note.reviewStatus);
    const statusAdjustment = numberValue(cfg.evidence.statusAdjustment[reviewStatus], 0);
    const net = Math.max(0, grossNet + streakBonus + statusAdjustment);
    const saturation = Math.max(0.0001, numberValue(cfg.evidence.saturationConstant, 1));
    return {
      weakness: round6(net / (net + saturation)),
      net: round6(net),
      grossNet: round6(grossNet),
      totalErrorScore: round6(totalErrorScore),
      totalCorrectScore: round6(totalCorrectScore),
      perSourceNet: perSourceNet,
      streakBonus: round6(streakBonus),
      statusAdjustment: round6(statusAdjustment),
      reviewStatus: reviewStatus
    };
  }

  function calculateUrgency(note, asOf, config) {
    const cfg = config || DEFAULT_CONFIG;
    const asOfInfo = isObject(asOf) && typeof asOf.dateKey === 'string' ? asOf : parseAsOf(asOf);
    if (!asOfInfo) throw new Error('asOf 必须是有效日期或带时区的 ISO 时间');
    const reviewStatus = normalizeReviewStatus(note && note.reviewStatus);
    const rawReviewDate = trimmed(note && note.reviewDate);
    const reviewDate = normalizeDateKey(rawReviewDate);
    const result = {
      urgency: 0,
      due: false,
      overdueDays: 0,
      daysUntilDue: null,
      urgencyStatus: reviewDate ? 'invalid' : 'missing',
      reviewStatus: reviewStatus,
      reviewStatusKnown: reviewStatus !== 'unknown',
      reviewDate: reviewDate,
      reviewDateRaw: rawReviewDate,
      reviewDateValid: Boolean(reviewDate),
      mastered: reviewStatus === 'mastered',
      statusFactor: 0
    };
    if (!reviewDate) return result;
    const daysUntilDue = dayDifference(asOfInfo.dateKey, reviewDate);
    result.daysUntilDue = daysUntilDue;
    result.due = daysUntilDue <= 0;
    result.overdueDays = Math.max(0, -daysUntilDue);
    let base;
    if (daysUntilDue > 0) {
      result.urgencyStatus = 'future';
      base = numberValue(cfg.urgency.futureBase, 0.18) *
        Math.exp(-daysUntilDue / Math.max(0.0001, numberValue(cfg.urgency.futureHalfLifeDays, 14)));
    } else if (daysUntilDue === 0) {
      result.urgencyStatus = 'due_today';
      base = numberValue(cfg.urgency.dueToday, 0.45);
    } else {
      result.urgencyStatus = 'overdue';
      base = Math.min(1, numberValue(cfg.urgency.overdueBase, 0.55) +
        numberValue(cfg.urgency.overdueStep, 0.15) * Math.log1p(result.overdueDays));
    }
    const statusFactor = numberValue(cfg.urgency.statusFactor[reviewStatus], 0.7);
    result.statusFactor = statusFactor;
    result.urgency = round6(clamp(base * statusFactor));
    return result;
  }

  function calculateConfidence(summary, evidenceComplete, config, globalOrphanEventCount) {
    const cfg = config || DEFAULT_CONFIG;
    const eventCount = Math.max(0, summary.eventCount);
    const usableEventCount = Math.max(0, summary.usableEventCount);
    const target = Math.max(1, numberValue(cfg.confidence.targetEventCount, 6));
    const component = {
      sourceCoverage: evidenceComplete ? 1 : numberValue(cfg.confidence.incompleteSourceCoverage, 0.25),
      eventVolume: usableEventCount > 0 ? clamp(usableEventCount / target) : 0,
      eventIdReliability: usableEventCount > 0 ? clamp(summary.usableReliableIdCount / usableEventCount) : 0,
      timeReliability: usableEventCount > 0 ? clamp(summary.usableReliableTimeCount / usableEventCount) : 0,
      sourceClarity: usableEventCount > 0 ? clamp(summary.usableKnownSourceCount / usableEventCount) : 0,
      usableShare: eventCount > 0 ? clamp(usableEventCount / eventCount) : 0,
      structuralCompleteness: usableEventCount > 0
        ? clamp(1 - summary.structuralIssueEventCount / usableEventCount)
        : 0
    };
    const weights = cfg.confidence.weights;
    const base = clamp(
      component.sourceCoverage * numberValue(weights.sourceCoverage, 0.25) +
      component.eventVolume * numberValue(weights.eventVolume, 0.2) +
      component.eventIdReliability * numberValue(weights.eventIdReliability, 0.15) +
      component.timeReliability * numberValue(weights.timeReliability, 0.15) +
      component.sourceClarity * numberValue(weights.sourceClarity, 0.1) +
      component.usableShare * numberValue(weights.usableShare, 0.1) +
      component.structuralCompleteness * numberValue(weights.structuralCompleteness, 0.05)
    );
    const volumeFactor = numberValue(cfg.confidence.volumeFactorFloor, 0.55) +
      (1 - numberValue(cfg.confidence.volumeFactorFloor, 0.55)) * component.eventVolume;
    const conflictPenalty = Math.min(
      numberValue(cfg.confidence.maxConflictPenalty, 0.45),
      Math.max(0, summary.conflictEventCount) * numberValue(cfg.confidence.conflictPenaltyPerEvent, 0.15)
    );
    const orphanPenalty = Math.min(
      numberValue(cfg.confidence.maxOrphanPenalty, 0.15),
      Math.max(0, numberValue(globalOrphanEventCount, 0)) *
        numberValue(cfg.confidence.orphanPenaltyPerEvent, 0.03)
    );
    const confidence = clamp(base * volumeFactor * (1 - conflictPenalty) * (1 - orphanPenalty));
    return {
      confidence: round6(confidence),
      components: {
        sourceCoverage: round6(component.sourceCoverage),
        eventVolume: round6(component.eventVolume),
        eventIdReliability: round6(component.eventIdReliability),
        timeReliability: round6(component.timeReliability),
        sourceClarity: round6(component.sourceClarity),
        usableShare: round6(component.usableShare),
        structuralCompleteness: round6(component.structuralCompleteness),
        base: round6(base),
        volumeFactor: round6(volumeFactor),
        conflictPenalty: round6(conflictPenalty),
        orphanPenalty: round6(orphanPenalty)
      }
    };
  }

  function buildEvidenceFlags(summary, evidenceComplete) {
    const flags = [];
    if (!evidenceComplete) addUnique(flags, 'source_incomplete');
    if (summary.conflictEventCount > 0) addUnique(flags, 'conflict_events');
    if (summary.invalidEventCount > 0) addUnique(flags, 'invalid_events');
    if (summary.usableEventCount === 0) addUnique(flags, 'no_valid_answer_evidence');
    if (summary.sourceUnknownEventCount > 0) addUnique(flags, 'unknown_source_events');
    if (summary.legacyEventCount > 0) addUnique(flags, 'legacy_events');
    if (summary.unreliableTimeEventCount > 0) addUnique(flags, 'unreliable_time_events');
    if (summary.fieldMissingEventCount > 0) addUnique(flags, 'missing_field_events');
    if (summary.noteIdRemapPendingEventCount > 0) addUnique(flags, 'note_id_remap_pending');
    if (summary.snapshotMismatchEventCount > 0) addUnique(flags, 'snapshot_mismatch_events');
    if (summary.futureTimestampEventCount > 0) addUnique(flags, 'future_timestamp_events');
    return flags;
  }

  function evidenceStatusFromSummary(summary, evidenceComplete, flags) {
    if (!evidenceComplete) return 'incomplete';
    if (summary.conflictEventCount > 0) return 'conflict';
    if (summary.usableEventCount === 0 && summary.eventCount > 0) return 'incomplete';
    if (summary.usableEventCount === 0) return 'baseline';
    if (flags.length > 0) return 'partial';
    return 'complete';
  }

  function buildReasons(summary, weaknessInfo, urgencyInfo, evidenceComplete, tier, baseline, config) {
    const reasons = [];
    const cfg = config || DEFAULT_CONFIG;
    const recentDays = numberValue(cfg.evidence.recentWindowDays, 30);
    const formal = summary.sources.formal_review;
    const daily = summary.sources.daily_quiz;
    const retry = summary.sources.wrong_retry;
    const add = function (value) { addUnique(reasons, value); };

    if (formal.wrongCount > 0) {
      if (formal.recentWrongCount >= 2) {
        add('近 ' + recentDays + ' 天内有 ' + formal.recentWrongCount + ' 次正式复习答错');
      } else if (formal.lastResult === false) {
        add('最近一次正式复习答错');
      } else if (formal.recentWrongCount === 1) {
        add('近 ' + recentDays + ' 天内有 1 次正式复习答错');
      } else if (formal.reliableTimeCount === 0) {
        add('存在时间不可靠的正式复习错误记录');
      } else {
        add('存在历史正式复习错误，影响已随时间衰减');
      }
    }
    if (daily.wrongCount > 0) {
      if (daily.recentWrongCount >= 2) {
        add('近期每日选择题答错 ' + daily.recentWrongCount + ' 次');
      } else if (daily.lastResult === false) {
        add('最近一次每日选择题答错');
      } else if (daily.recentWrongCount === 1) {
        add('近 ' + recentDays + ' 天内有 1 次每日选择题答错');
      } else if (daily.reliableTimeCount === 0) {
        add('存在时间不可靠的每日选择题错误记录');
      } else {
        add('存在历史每日选择题错误，影响已随时间衰减');
      }
    }
    if (retry.wrongCount > 0) add('独立错题重练中仍出现错误');
    if (summary.hasErrorEvidence && summary.recentCorrectCount > 0) {
      add('已有错误历史，但近期正确表现正在改善');
    }

    if (urgencyInfo.reviewDateValid) {
      if (urgencyInfo.mastered) {
        if (urgencyInfo.due) add('知识状态为已掌握，旧复习日期不用于提高紧迫度');
      } else if (urgencyInfo.overdueDays > 0) {
        add('正式复习已逾期 ' + urgencyInfo.overdueDays + ' 天');
      } else if (urgencyInfo.due) {
        add('正式复习今天到期');
      }
    } else {
      add('复习日期缺失或无法识别，未计算到期紧迫度');
    }

    if (urgencyInfo.reviewStatus === 'mastered') {
      if (summary.hasErrorEvidence) add('知识状态为已掌握，但仍有可计入的错误答题证据');
    } else if (urgencyInfo.reviewStatus === 'unmastered') {
      add('知识状态为未掌握');
    } else if (urgencyInfo.reviewStatus === 'needs_review') {
      add('知识状态为需要巩固');
    } else {
      add('复习状态缺失或无法识别');
    }

    if (baseline) add('缺少足够答题记录，待建立基线');
    if (!summary.hasErrorEvidence && evidenceComplete && summary.conflictEventCount === 0 && tier === 2) {
      add('未检测到已计入的错误答题证据');
    }
    if (!evidenceComplete) add('部分答题来源暂时无法读取，证据不完整');
    if (summary.conflictEventCount > 0) add('存在冲突答题事件，未作为确定结果计入');
    if (summary.invalidEventCount > 0) add('存在无法识别或缺少关键字段的答题事件，未计入');
    if (summary.sourceUnknownEventCount > 0) {
      if (summary.sources.unknown.wrongCount > 0) add('存在来源无法识别的错误答题事件，未归入正式复习');
      else add('存在来源无法识别的答题事件，未归入正式复习');
    }
    if (summary.legacyEventCount > 0) add('存在缺少 eventId 的答题事件，按低置信度历史证据处理');
    if (summary.unreliableTimeEventCount > 0) add('存在时间不可靠的答题事件，未用于时间先后判断');
    if (summary.fieldMissingEventCount > 0) add('存在缺少知识维度的答题事件，置信度降低');
    if (summary.noteIdRemapPendingEventCount > 0) add('存在 noteId 重映射待确认的答题事件');
    if (summary.snapshotMismatchEventCount > 0) add('存在题目快照与题目不匹配的答题事件，已忽略快照关联');
    if (summary.futureTimestampEventCount > 0) add('存在晚于计算基准时间的答题事件，未用于时间顺序判断');
    if (summary.usableEventCount > 0 && weaknessInfo.weakness < 0.000001 && tier !== 1 && tier !== 2) {
      add('存在答题记录，但当前没有达到阈值的薄弱证据');
    }
    return reasons;
  }

  function buildNotRecommendedReasons(summary, weaknessInfo, urgencyInfo, evidenceComplete) {
    const reasons = [];
    const add = function (value) { addUnique(reasons, value); };
    if (urgencyInfo.mastered) add('知识状态为已掌握，且未检测到达到阈值的薄弱证据');
    else add('正式复习未到期，且未检测到达到阈值的薄弱证据');
    if (summary.hasErrorEvidence) add('存在历史错误记录，但当前薄弱度低于推荐阈值');
    if (!evidenceComplete) add('部分答题来源暂时无法读取，证据不完整');
    if (summary.conflictEventCount > 0) add('存在冲突答题事件，未作为确定结果计入');
    if (summary.usableEventCount === 0) add('缺少足够答题记录，待建立基线');
    if (urgencyInfo.urgencyStatus === 'invalid' || urgencyInfo.urgencyStatus === 'missing') {
      add('复习日期缺失或无法识别，未计算到期紧迫度');
    }
    return reasons;
  }

  function rankingScore(tier, weakness, urgency, confidence, baseline, config) {
    const cfg = config || DEFAULT_CONFIG;
    const baseScale = Math.max(0, numberValue(cfg.ranking.confidenceScaleBase, 0.75));
    const confidenceScale = baseScale + (1 - baseScale) * confidence;
    let base;
    if (tier === TIER.WEAK_EVIDENCE) {
      const w = cfg.ranking.tier1;
      base = numberValue(w.weakness, 0.65) * weakness +
        numberValue(w.urgency, 0.25) * urgency +
        numberValue(w.confidence, 0.1) * confidence;
    } else if (tier === TIER.REVIEW_DUE) {
      const w = cfg.ranking.tier2;
      base = numberValue(w.urgency, 0.8) * urgency + numberValue(w.confidence, 0.2) * confidence;
    } else {
      const w = cfg.ranking.tier3;
      base = numberValue(w.urgency, 0.45) * urgency +
        numberValue(w.confidence, 0.25) * confidence +
        numberValue(w.baselineNeed, 0.3) * (baseline ? 1 : 0);
    }
    return round6(clamp(base * confidenceScale));
  }

  function rankLearningPriorities(candidates) {
    return (Array.isArray(candidates) ? candidates : []).slice().sort(function (left, right) {
      if (left.tier !== right.tier) return left.tier - right.tier;
      if (left.rankingScore !== right.rankingScore) return right.rankingScore - left.rankingScore;
      if (left.urgency !== right.urgency) return right.urgency - left.urgency;
      if (left.weakness !== right.weakness) return right.weakness - left.weakness;
      if (left.confidence !== right.confidence) return right.confidence - left.confidence;
      return lexicalCompare(left.noteId, right.noteId);
    });
  }

  function evidenceDiagnosticsSummary(evidence) {
    const diagnostics = evidence.diagnostics || {};
    return {
      totalEvents: numberValue(diagnostics.totalEvents, 0),
      rawEvents: numberValue(diagnostics.rawEvents, 0),
      deduplicatedEvents: numberValue(diagnostics.deduplicatedEvents, 0),
      legacyEvents: numberValue(diagnostics.legacyEvents, 0),
      unreliableTimeEvents: numberValue(diagnostics.unreliableTimeEvents, 0),
      conflictedEvents: numberValue(diagnostics.conflictedEvents, 0),
      orphanedEvents: numberValue(diagnostics.orphanedEvents, 0),
      invalidEvents: numberValue(diagnostics.invalidEvents, 0),
      sourceCounts: copyConfigValue(diagnostics.sourceCounts || {}),
      sourceStatus: copyConfigValue(diagnostics.sourceStatus || {}),
      readErrors: copyConfigValue(diagnostics.readErrors || []),
      notesAvailable: diagnostics.notesAvailable === true,
      complete: diagnostics.complete === true
    };
  }

  function createResultDiagnostics(evidence, asOfInfo, asOfSource, notesAvailable) {
    return {
      asOf: asOfInfo.dateKey,
      asOfTimestamp: new Date(asOfInfo.ms).toISOString(),
      asOfSource: asOfSource || 'provided',
      notesAvailable: notesAvailable !== false,
      evidenceComplete: Boolean(evidence.diagnostics && evidence.diagnostics.complete),
      complete: notesAvailable !== false && Boolean(evidence.diagnostics && evidence.diagnostics.complete),
      evidence: evidenceDiagnosticsSummary(evidence)
    };
  }

  function buildLearningPriority(input) {
    const options = input || {};
    if (!options.evidenceIndex || !Array.isArray(options.evidenceIndex.events)) {
      throw new Error('buildLearningPriority 需要 5A evidenceIndex');
    }
    const evidence = options.evidenceIndex;
    const asOfInfo = parseAsOf(options.asOf);
    if (!asOfInfo) throw new Error('buildLearningPriority 需要有效的 asOf');
    const config = mergeConfig(DEFAULT_CONFIG, options.config);
    const notes = Array.isArray(options.notes) ? options.notes : [];
    const notesAvailable = options.notesAvailable !== false;
    const evidenceComplete = Boolean(evidence.diagnostics && evidence.diagnostics.complete);
    const diagnostics = createResultDiagnostics(evidence, asOfInfo, options.asOfSource, notesAvailable);
    diagnostics.totalNotes = notes.length;
    diagnostics.evaluatedNoteCount = 0;
    diagnostics.candidateCount = 0;
    diagnostics.excludedCount = 0;
    diagnostics.notRecommendedCount = 0;
    diagnostics.tierCounts = { 1: 0, 2: 0, 3: 0 };
    diagnostics.orphanEventCount = 0;
    diagnostics.missingNoteIdEventCount = 0;

    if (!notesAvailable) {
      diagnostics.complete = false;
      diagnostics.unavailableReason = '知识主数据不可用，无法生成候选知识列表';
      return { candidates: [], excluded: [], notRecommended: [], diagnostics: diagnostics };
    }

    const noteIdCounts = {};
    notes.forEach(function (note) {
      if (!isObject(note)) return;
      const noteId = trimmed(note.id);
      if (!noteId) return;
      noteIdCounts[noteId] = (noteIdCounts[noteId] || 0) + 1;
    });
    const allNoteIds = {};
    Object.keys(noteIdCounts).forEach(function (noteId) { allNoteIds[noteId] = true; });

    const excluded = [];
    const activeNotes = [];
    notes.forEach(function (note, index) {
      if (!isObject(note)) {
        excluded.push({ noteId: '', noteIndex: index, reasons: ['知识对象无效，无法参与推荐'] });
        return;
      }
      const noteId = trimmed(note.id);
      if (!noteId) {
        excluded.push({ noteId: '', noteIndex: index, reasons: ['缺少有效知识 ID，无法参与推荐'] });
        return;
      }
      if (noteIdCounts[noteId] > 1) {
        excluded.push({ noteId: noteId, noteIndex: index, reasons: ['知识 ID 重复，无法确定唯一知识'] });
        return;
      }
      if (note.status === 'draft') {
        excluded.push({ noteId: noteId, noteIndex: index, reasons: ['草稿知识不参与复习推荐'] });
        return;
      }
      activeNotes.push(note);
    });

    const orphanCounts = {};
    evidence.events.forEach(function (event) {
      if (!isObject(event)) return;
      const noteId = trimmed(event.noteId);
      if (!noteId) {
        diagnostics.missingNoteIdEventCount += 1;
        return;
      }
      if (!allNoteIds[noteId]) orphanCounts[noteId] = (orphanCounts[noteId] || 0) + 1;
    });
    Object.keys(orphanCounts).sort(lexicalCompare).forEach(function (noteId) {
      diagnostics.orphanEventCount += orphanCounts[noteId];
      excluded.push({
        noteId: noteId,
        reasons: ['知识已删除，仅保留历史答题事件'],
        eventCount: orphanCounts[noteId]
      });
    });
    if (diagnostics.missingNoteIdEventCount > 0) {
      excluded.push({
        noteId: '',
        reasons: ['答题事件缺少有效 noteId，无法归入知识'],
        eventCount: diagnostics.missingNoteIdEventCount
      });
    }

    const candidates = [];
    const notRecommended = [];
    activeNotes.forEach(function (note) {
      diagnostics.evaluatedNoteCount += 1;
      const noteId = trimmed(note.id);
      const events = Array.isArray(evidence.byNoteId && evidence.byNoteId[noteId])
        ? evidence.byNoteId[noteId]
        : [];
      const summary = summarizeNoteEvents(noteId, events, asOfInfo, config);
      const weaknessInfo = calculateWeakness(summary, note, config);
      const urgencyInfo = calculateUrgency(note, asOfInfo, config);
      const confidenceInfo = calculateConfidence(summary, evidenceComplete, config, diagnostics.orphanEventCount);
      const baseline = summary.usableEventCount < Math.max(0, numberValue(config.evidence.baselineMinimumEvents, 1));
      const weakEvidence = summary.hasErrorEvidence &&
        weaknessInfo.weakness >= Math.max(0, numberValue(config.evidence.tier1MinimumWeakness, 0.02));
      const mastered = urgencyInfo.reviewStatus === 'mastered';
      let tier = null;
      if (weakEvidence) tier = TIER.WEAK_EVIDENCE;
      else if (!mastered && baseline) tier = TIER.BASELINE_PENDING;
      else if (!mastered && urgencyInfo.due) tier = TIER.REVIEW_DUE;

      const evidenceFlags = buildEvidenceFlags(summary, evidenceComplete);
      const evidenceStatus = evidenceStatusFromSummary(summary, evidenceComplete, evidenceFlags);
      const reviewInfo = {
        reviewStatus: urgencyInfo.reviewStatus,
        reviewStatusKnown: urgencyInfo.reviewStatusKnown,
        reviewDate: urgencyInfo.reviewDate,
        reviewDateValid: urgencyInfo.reviewDateValid,
        due: urgencyInfo.due,
        overdueDays: urgencyInfo.overdueDays,
        daysUntilDue: urgencyInfo.daysUntilDue,
        urgencyStatus: urgencyInfo.urgencyStatus,
        mastered: urgencyInfo.mastered
      };
      const evidenceSummary = {
        eventCount: summary.eventCount,
        usableEventCount: summary.usableEventCount,
        skippedEventCount: summary.skippedEventCount,
        conflictEventCount: summary.conflictEventCount,
        invalidEventCount: summary.invalidEventCount,
        sourceUnknownEventCount: summary.sourceUnknownEventCount,
        legacyEventCount: summary.legacyEventCount,
        unreliableTimeEventCount: summary.unreliableTimeEventCount,
        futureTimestampEventCount: summary.futureTimestampEventCount,
        fieldMissingEventCount: summary.fieldMissingEventCount,
        noteIdRemapPendingEventCount: summary.noteIdRemapPendingEventCount,
        snapshotMismatchEventCount: summary.snapshotMismatchEventCount,
        usableReliableIdCount: summary.usableReliableIdCount,
        usableReliableTimeCount: summary.usableReliableTimeCount,
        usableKnownSourceCount: summary.usableKnownSourceCount,
        structuralIssueEventCount: summary.structuralIssueEventCount,
        recentCorrectCount: summary.recentCorrectCount,
        recentWrongCount: summary.recentWrongCount,
        hasErrorEvidence: summary.hasErrorEvidence,
        sources: summary.sources,
        retrySessionStatusCounts: summary.retrySessionStatusCounts,
        weighted: weaknessInfo,
        globalOrphanEventCount: diagnostics.orphanEventCount,
        confidenceComponents: confidenceInfo.components,
        review: reviewInfo
      };

      if (tier === null) {
        notRecommended.push({
          noteId: noteId,
          tier: null,
          reasons: buildNotRecommendedReasons(summary, weaknessInfo, urgencyInfo, evidenceComplete),
          evidenceStatus: evidenceStatus,
          evidenceFlags: evidenceFlags,
          baseline: baseline,
          reviewStatus: urgencyInfo.reviewStatus,
          reviewDate: urgencyInfo.reviewDate,
          due: urgencyInfo.due,
          overdueDays: urgencyInfo.overdueDays
        });
        return;
      }

      const meta = TIER_META[tier];
      const candidate = {
        noteId: noteId,
        tier: tier,
        tierKey: meta.key,
        tierLabel: meta.label,
        weakness: weaknessInfo.weakness,
        urgency: urgencyInfo.urgency,
        confidence: confidenceInfo.confidence,
        rankingScore: rankingScore(tier, weaknessInfo.weakness, urgencyInfo.urgency, confidenceInfo.confidence, baseline, config),
        reasons: buildReasons(summary, weaknessInfo, urgencyInfo, evidenceComplete, tier, baseline, config),
        evidenceSummary: evidenceSummary,
        evidenceStatus: evidenceStatus,
        evidenceFlags: evidenceFlags,
        baseline: baseline,
        reviewStatus: urgencyInfo.reviewStatus,
        reviewDate: urgencyInfo.reviewDate,
        due: urgencyInfo.due,
        overdueDays: urgencyInfo.overdueDays
      };
      candidates.push(candidate);
    });

    const rankedCandidates = rankLearningPriorities(candidates);
    excluded.sort(function (left, right) {
      const byNoteId = lexicalCompare(left.noteId, right.noteId);
      if (byNoteId !== 0) return byNoteId;
      return numberValue(left.noteIndex, -1) - numberValue(right.noteIndex, -1);
    });
    notRecommended.sort(function (left, right) {
      return lexicalCompare(left.noteId, right.noteId);
    });

    diagnostics.candidateCount = rankedCandidates.length;
    diagnostics.excludedCount = excluded.length;
    diagnostics.notRecommendedCount = notRecommended.length;
    diagnostics.tierCounts = { 1: 0, 2: 0, 3: 0 };
    rankedCandidates.forEach(function (candidate) {
      diagnostics.tierCounts[candidate.tier] += 1;
    });
    return { candidates: rankedCandidates, excluded: excluded, notRecommended: notRecommended, diagnostics: diagnostics };
  }

  function buildFromSourceState(sourceState, options) {
    const opts = options || {};
    const state = sourceState || LearningEvidence.readSources();
    const evidenceIndex = LearningEvidence.buildFromSources(state);
    const notesAvailable = Boolean(state.main && state.main.ok && state.main.notesAvailable);
    const notes = notesAvailable ? state.main.value.notes : [];
    const result = buildLearningPriority({
      notes: notes,
      notesAvailable: notesAvailable,
      evidenceIndex: evidenceIndex,
      asOf: opts.asOf,
      asOfSource: opts.asOfSource,
      config: opts.config
    });
    return result;
  }

  const api = {
    TIER: TIER,
    TIER_META: TIER_META,
    DEFAULT_CONFIG: DEFAULT_CONFIG,
    parseAsOf: parseAsOf,
    summarizeNoteEvents: summarizeNoteEvents,
    calculateWeakness: calculateWeakness,
    calculateUrgency: calculateUrgency,
    calculateConfidence: calculateConfidence,
    rankLearningPriorities: rankLearningPriorities,
    buildLearningPriority: buildLearningPriority,
    buildFromSourceState: buildFromSourceState
  };
  if (typeof globalThis !== 'undefined') globalThis.PKMLearningPriority = api;
  return api;
})();

function buildLearningPriorityRecommendations(options) {
  const opts = options || {};
  const asOfProvided = opts.asOf !== undefined && opts.asOf !== null && opts.asOf !== '';
  const asOf = asOfProvided ? opts.asOf : DB.todayKey();
  const asOfSource = asOfProvided ? 'provided' : 'current-local-date';

  if (opts.evidenceIndex) {
    const notesAvailable = opts.notesAvailable !== undefined
      ? opts.notesAvailable !== false
      : Boolean(opts.evidenceIndex.diagnostics && opts.evidenceIndex.diagnostics.notesAvailable);
    return LearningPriority.buildLearningPriority({
      notes: Array.isArray(opts.notes) ? opts.notes : [],
      notesAvailable: notesAvailable,
      evidenceIndex: opts.evidenceIndex,
      asOf: asOf,
      asOfSource: asOfSource,
      config: opts.config
    });
  }

  const result = LearningPriority.buildFromSourceState(opts.sourceState || null, {
    asOf: asOf,
    asOfSource: asOfSource,
    config: opts.config
  });
  return result;
}

// 清空本地数据
function resetAll() {
  DB.save(DB.blank());
  try { localStorage.setItem(DAILY_QUIZ_STORAGE_KEY, '{}'); } catch (e) {}
  try { localStorage.setItem(WRONG_RETRY_STORAGE_KEY, JSON.stringify(WrongRetry.blankStore())); } catch (e) {}
}
