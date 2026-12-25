// PKM 网页版 - 本地存储数据层（localStorage，单设备，无后端）
const STORAGE_KEY = 'pkm_web_v1';

const DB = (function () {
  function blank() {
    return {
      version: 1,
      notes: [],
      records: [],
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
  if (!note.id) {
    note.id = DB.uid('n');
    note.createdAt = now;
    note.reviewStatus = 'unmastered';
    note.reviewCount = 0;
    note.lastReviewedAt = null;
    note.reviewDate = input.reviewDate || DB.addDays(DB.todayKey(), 3);
    db.notes.unshift(note);
  } else if (existing) {
    Object.assign(existing, note);
  }
  DB.save(db);
  return note.id;
}

function deleteNote(id) {
  const db = DB.load();
  db.notes = db.notes.filter(n => n.id !== id);
  db.records = db.records.filter(r => r.noteId !== id);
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

// ---------- 每日任务 ----------
function getDailyTask() {
  return DB.load().dailyTask;
}

function saveDailyTask(task) {
  const db = DB.load();
  db.dailyTask = task;
  DB.save(db);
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
  return JSON.stringify({
    format: 'pkm-backup',
    version: 1,
    exportedAt: new Date().toISOString(),
    app: { name: '李鹏飞知识管理 PKM（网页版）', version: '1.0.0' },
    summary: {
      notes: db.notes.length,
      reviewRecords: db.records.length
    },
    data: {
      notes: db.notes.map(cleanForExport),
      review_records: db.records.map(cleanForExport)
    },
    web: {
      settings: db.settings,
      dailyTask: db.dailyTask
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

// 导入：兼容「网页版导出」与「微信小程序备份」（data.notes / data.review_records）
function importJSON(text) {
  const parsed = typeof text === 'string' ? JSON.parse(text) : text;
  const data = (parsed && parsed.data) || {};
  const notes = Array.isArray(data.notes) ? data.notes : [];
  const records = Array.isArray(data.review_records) ? data.review_records : [];
  const db = DB.blank();
  db.notes = notes.map(function (raw) {
    const note = Object.assign({}, raw);
    if (!note.id && raw._id) note.id = String(raw._id);
    if (!note.id) note.id = DB.uid('n');
    note.id = String(note.id);
    if (!note.tags) note.tags = [];
    if (!note.reviewStatus) note.reviewStatus = 'unmastered';
    if (!note.reviewDate) note.reviewDate = DB.addDays(DB.todayKey(), 3);
    if (!note.createdAt) note.createdAt = new Date().toISOString();
    if (!note.updatedAt) note.updatedAt = note.createdAt;
    note.status = note.status === 'draft' ? 'draft' : 'published';
    return note;
  });
  db.records = records.map(function (raw) {
    const rec = Object.assign({}, raw);
    if (!rec.id && raw._id) rec.id = String(raw._id);
    if (!rec.id) rec.id = DB.uid('qr');
    rec.id = String(rec.id);
    rec.type = 'quiz_answer';
    return rec;
  });
  if (parsed.web && parsed.web.settings) db.settings = parsed.web.settings;
  if (parsed.web && parsed.web.dailyTask) db.dailyTask = parsed.web.dailyTask;
  db.seeded = true;
  DB.save(db);
  return { notes: db.notes.length, records: db.records.length };
}

// 清空本地数据
function resetAll() {
  DB.save(DB.blank());
}
