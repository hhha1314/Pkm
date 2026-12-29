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
  return DB.load().notes.find(n => n.id === id) || null;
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

function writeImportStorage(mainJson, dailyJson) {
  const entries = [];
  if (mainJson !== null) entries.push({ key: STORAGE_KEY, value: mainJson });
  if (dailyJson !== null) entries.push({ key: DAILY_QUIZ_STORAGE_KEY, value: dailyJson });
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
      dailyQuizDays: Object.keys(dailyQuizRecords).length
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
      dailyQuizRecords: dailyQuizRecords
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
    }
    if (Object.prototype.hasOwnProperty.call(obj, 'dailyQuizRecords')) {
      dailyQuizRecords = obj.dailyQuizRecords;
    }
    if (Object.prototype.hasOwnProperty.call(obj, 'daily_quiz_records')) {
      dailyQuizRecords = obj.daily_quiz_records;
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
    dailyQuizRecords, hasMainPayload
  };
}

// 导入：兼容「网页版导出」与「微信小程序备份」（data.notes / data.review_records）
// 同时兼容：JSON 数组、NDJSON（每行一个 JSON）、多个拼接 JSON、单条知识/记录。
function importJSON(text) {
  const parsed = typeof text === 'string' ? parseImportText(text) : text;
  const collected = collectImportPayload(parsed);
  const hasDailyQuizRecords = collected.dailyQuizRecords !== undefined;
  if (hasDailyQuizRecords) validateDailyQuizRecords(collected.dailyQuizRecords);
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
    return rec;
  });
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
  writeImportStorage(
    hasMainPayload ? JSON.stringify(db) : null,
    hasDailyQuizRecords ? JSON.stringify(collected.dailyQuizRecords) : null
  );
  const dailyQuizDays = hasDailyQuizRecords ? Object.keys(collected.dailyQuizRecords).length : 0;
  return {
    notes: db.notes.length,
    records: db.records.length,
    briefRecords: db.briefRecords.length,
    qaRecords: db.qaRecords.length,
    relations: db.relations.length,
    learning: db.learning.length,
    dailyQuizRecords: dailyQuizDays
  };
}

// 清空本地数据
function resetAll() {
  DB.save(DB.blank());
  try { localStorage.setItem(DAILY_QUIZ_STORAGE_KEY, '{}'); } catch (e) {}
}
