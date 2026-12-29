// wrong-book-test.js —— 第四期 4A 统一错题数据层测试
const fs = require('fs');
const path = require('path');
const vm = require('vm');
const assert = require('assert');

const store = {};
const listeners = {};
const appEl = {
  _html: '',
  set innerHTML(v) { this._html = v; },
  get innerHTML() { return this._html; },
  addEventListener: function (type, fn) { (listeners[type] = listeners[type] || []).push(fn); },
  querySelectorAll: function () { return []; }
};
const document = {
  getElementById: function (id) { return id === 'app' ? appEl : null; },
  createElement: function () {
    return { className: '', textContent: '', style: {}, setAttribute: function () {}, select: function () {} };
  },
  body: { appendChild: function () {}, removeChild: function () {} }
};
const window = { scrollTo: function () {}, scrollY: 0, confirm: function () { return true; } };
const localStorage = {
  getItem: function (key) { return Object.prototype.hasOwnProperty.call(store, key) ? store[key] : null; },
  setItem: function (key, value) { store[key] = String(value); },
  removeItem: function (key) { delete store[key]; }
};
const navigator = { clipboard: { writeText: function () { return Promise.resolve(); } } };

function pad(n) { return n < 10 ? '0' + n : String(n); }
function todayKey() {
  const d = new Date();
  return d.getFullYear() + '-' + pad(d.getMonth() + 1) + '-' + pad(d.getDate());
}
function addDaysKey(dateStr, days) {
  const d = new Date(dateStr + 'T00:00:00');
  d.setDate(d.getDate() + days);
  return d.getFullYear() + '-' + pad(d.getMonth() + 1) + '-' + pad(d.getDate());
}
function shortNote(id, title) {
  return {
    id: id, title: title, categoryId: 'cognition', status: 'published',
    reviewStatus: 'unmastered', reviewDate: todayKey(), reviewCount: 0,
    createdAt: '2026-12-01T00:00:00.000Z', updatedAt: '2026-12-02T00:00:00.000Z',
    tags: [], sourceText: '', relatedIds: [],
    what: '短知识-' + id, why: '', principle: '', relation: '', reflection: '', application: '', thought: ''
  };
}
function seed(notes, records) {
  store['pkm_web_v1'] = JSON.stringify({
    version: 1,
    notes: notes,
    records: records || [],
    briefRecords: [], qaRecords: [], relations: [], learning: [],
    settings: { dailyCount: 20 }, dailyTask: null, seeded: false
  });
  delete store['dailyQuizRecords'];
}
function db() { return JSON.parse(store['pkm_web_v1']); }
function dailyRecords() { return store['dailyQuizRecords'] ? JSON.parse(store['dailyQuizRecords']) : {}; }
function todayRecord() { return dailyRecords()[todayKey()] || null; }

const ctx = {
  document, window, localStorage, navigator, console,
  setTimeout: function () { return 0; }, clearTimeout: function () {},
  setInterval: function () { return 0; }, clearInterval: function () {},
  alert: function () {}, confirm: function () { return true; },
  Blob: function () {}, FileReader: function () {},
  URL: { createObjectURL: function () { return ''; }, revokeObjectURL: function () {} }
};
ctx.globalThis = ctx;

const bundle = [
  fs.readFileSync(path.join(__dirname, 'taxonomy.js'), 'utf8'),
  fs.readFileSync(path.join(__dirname, 'relationTypes.js'), 'utf8'),
  fs.readFileSync(path.join(__dirname, 'storage.js'), 'utf8'),
  fs.readFileSync(path.join(__dirname, 'questions.js'), 'utf8'),
  fs.readFileSync(path.join(__dirname, 'doubao.js'), 'utf8'),
  fs.readFileSync(path.join(__dirname, 'app.js'), 'utf8'),
  'globalThis.__TestQuestions = Questions;',
  'globalThis.__TestWrongBook = WrongBook;',
  'globalThis.__TestDB = DB;',
  'globalThis.__TestImportJSON = importJSON;',
  'globalThis.__TestExportJSON = exportJSON;'
].join('\n;\n');
vm.runInNewContext(bundle, ctx, { filename: 'pkm-web-wrong-book-bundle.js' });

function html() { return appEl.innerHTML; }
function click(action, dataset) {
  const el = { dataset: Object.assign({ action: action }, dataset || {}) };
  const target = {
    closest: function (sel) { return sel === '[data-action]' ? el : null; },
    classList: { contains: function () { return false; } }
  };
  (listeners.click || []).forEach(function (fn) { fn({ target: target }); });
}
function openReview() {
  click('go-tab', { tab: 'home' });
  click('open-review');
}
function openPractice() {
  click('review-tab', { tab: 'practice' });
  click('start-practice');
}
function withFakeToday(date, fn) {
  const original = ctx.__TestDB.todayKey;
  ctx.__TestDB.todayKey = function () { return date; };
  try { return fn(); }
  finally { ctx.__TestDB.todayKey = original; }
}
function wrongOption(q) {
  return q.options.find(function (option) { return option.key !== q.answerKey; });
}
function correctOption(q) {
  return q.options.find(function (option) { return option.key === q.answerKey; });
}
function choosePractice(q, correct) {
  const option = correct ? correctOption(q) : wrongOption(q);
  click('choose-option', { key: option.key, text: option.text });
}
function chooseDaily(q, correct) {
  const option = correct ? correctOption(q) : wrongOption(q);
  click('daily-quiz-option', { key: option.key, text: option.text });
  click('daily-quiz-submit');
}
function wrongRecord(question, extra) {
  return Object.assign({
    id: 'qr_' + question.id,
    type: 'quiz_answer',
    noteId: question.noteId,
    field: question.field,
    questionId: question.id,
    correct: false,
    selectedKey: wrongOption(question).key,
    selectedText: wrongOption(question).text,
    answerKey: question.answerKey,
    answerText: question.answerText,
    explanation: question.explanation || '',
    wrongCount: 1,
    createdAt: '2026-12-27T10:00:00.000Z'
  }, extra || {});
}
function correctRecord(question, extra) {
  const option = correctOption(question);
  return Object.assign(wrongRecord(question, extra), {
    correct: true,
    selectedKey: option.key,
    selectedText: option.text
  });
}
function dailyRecord(date, question, answer) {
  return {
    date: date,
    questionIds: [question.id],
    questions: [JSON.parse(JSON.stringify(question))],
    answers: answer ? (function () { const obj = {}; obj[question.id] = answer; return obj; })() : {},
    answerIds: answer ? [question.id] : [],
    completedIds: answer ? [question.id] : [],
    completedCount: answer ? 1 : 0,
    correctCount: answer && answer.correct ? 1 : 0,
    wrongCount: answer && answer.correct === false ? 1 : 0,
    accuracy: answer && answer.correct ? 100 : 0,
    status: answer ? 'completed' : 'in_progress',
    createdAt: date + 'T00:00:00.000Z',
    updatedAt: date + 'T00:00:00.000Z'
  };
}
function answerFor(question, correct, extra) {
  const option = correct ? correctOption(question) : wrongOption(question);
  return Object.assign({
    questionId: question.id,
    selectedKey: option.key,
    selectedText: option.text,
    correct: correct === true,
    answerKey: question.answerKey,
    answerText: question.answerText,
    explanation: question.explanation || ''
  }, extra || {});
}

let passed = 0;
let failed = 0;
function test(name, fn) {
  try { fn(); passed += 1; console.log('PASS ' + name); }
  catch (e) { failed += 1; console.log('FAIL ' + name + ': ' + (e && e.message)); }
}

test('每日选择题答错使用同一事件标识，统一错题只累计一次且不修改正式复习状态', function () {
  seed([shortNote('s1', '短知识')]);
  const before = db().notes[0];
  openReview();
  const q = todayRecord().questions[0];
  click('start-daily-quiz');
  chooseDaily(q, false);
  const answer = todayRecord().answers[q.id];
  const records = db().records.filter(function (r) { return r.questionId === q.id; });
  assert.ok(answer.eventId);
  assert.strictEqual(answer.source, 'daily_quiz');
  assert.strictEqual(records.length, 1);
  assert.strictEqual(records[0].eventId, answer.eventId);
  assert.strictEqual(records[0].source, 'daily_quiz');
  const entry = ctx.__TestWrongBook.getEntry(q.id);
  assert.strictEqual(ctx.__TestWrongBook.VERSION, 1);
  assert.ok(entry);
  assert.strictEqual(entry.wrongCount, 1);
  assert.strictEqual(entry.eventCount, 1);
  assert.strictEqual(entry.status, 'unresolved');
  assert.deepStrictEqual(Array.from(entry.sources), ['daily_quiz']);
  assert.strictEqual(entry.pendingVerification, false);
  assert.strictEqual(entry.questionSource, 'daily_quiz');
  assert.strictEqual(entry.questionId, q.id);
  const after = db().notes[0];
  assert.strictEqual(after.reviewStatus, before.reviewStatus);
  assert.strictEqual(after.reviewDate, before.reviewDate);
  assert.strictEqual(after.reviewCount, before.reviewCount);
});

test('正式答题写入来源和事件标识，连续答错累计次数并保持正式复习语义', function () {
  seed([shortNote('s1', '短知识')]);
  openReview();
  const q = ctx.__TestQuestions.buildPracticePool(db().notes)[0];
  const before = db().notes[0];
  openPractice();
  choosePractice(q, false);
  click('back');
  openPractice();
  choosePractice(q, false);
  const records = db().records.filter(function (r) { return r.questionId === q.id; });
  assert.strictEqual(records.length, 2);
  assert.strictEqual(records[0].source, 'practice');
  assert.strictEqual(records[1].source, 'practice');
  assert.ok(records[0].eventId);
  assert.ok(records[1].eventId);
  assert.notStrictEqual(records[0].eventId, records[1].eventId);
  const entry = ctx.__TestWrongBook.getEntry(q.id);
  assert.strictEqual(entry.wrongCount, 2);
  assert.strictEqual(entry.eventCount, 2);
  assert.strictEqual(entry.status, 'unresolved');
  assert.deepStrictEqual(Array.from(entry.sources), ['practice']);
  const after = db().notes[0];
  assert.strictEqual(after.reviewStatus, 'unmastered');
  assert.strictEqual(after.reviewCount, Number(before.reviewCount || 0) + 2);
  assert.strictEqual(after.reviewDate, addDaysKey(todayKey(), 1));
});

test('每日选择题答对后统一错题变为已解决，历史错误保留且正式复习状态不变', function () {
  seed([shortNote('s1', '短知识')]);
  const before = db().notes[0];
  openReview();
  const oldRecord = todayRecord();
  const q = oldRecord.questions[0];
  click('start-daily-quiz');
  chooseDaily(q, false);
  const tomorrow = addDaysKey(todayKey(), 1);
  const nextRecord = JSON.parse(JSON.stringify(oldRecord));
  nextRecord.date = tomorrow;
  nextRecord.answers = {};
  nextRecord.answerIds = [];
  nextRecord.completedIds = [];
  nextRecord.completedCount = 0;
  nextRecord.correctCount = 0;
  nextRecord.wrongCount = 0;
  nextRecord.accuracy = 0;
  nextRecord.status = 'in_progress';
  const all = dailyRecords();
  all[tomorrow] = nextRecord;
  store['dailyQuizRecords'] = JSON.stringify(all);
  withFakeToday(tomorrow, function () {
    openReview();
    click('start-daily-quiz');
    chooseDaily(q, true);
    const answer = dailyRecords()[tomorrow].answers[q.id];
    assert.ok(answer.eventId);
    assert.strictEqual(answer.correct, true);
    assert.strictEqual(answer.source, 'daily_quiz');
    assert.strictEqual(db().records.length, 1, '每日选择题答对不得追加正式答题记录');
    assert.strictEqual(dailyRecords()[tomorrow].completedCount, 1);
  });
  const entry = ctx.__TestWrongBook.getEntry(q.id);
  assert.strictEqual(entry.status, 'resolved');
  assert.strictEqual(entry.wrongCount, 1);
  assert.strictEqual(entry.eventCount, 2);
  assert.ok(entry.lastCorrectAt);
  assert.strictEqual(entry.lastCorrect.source, 'daily_quiz');
  assert.strictEqual(ctx.__TestWrongBook.unresolvedEntries().some(function (item) { return item.questionId === q.id; }), false);
  const after = db().notes[0];
  assert.strictEqual(after.reviewStatus, before.reviewStatus);
  assert.strictEqual(after.reviewDate, before.reviewDate);
  assert.strictEqual(after.reviewCount, before.reviewCount);
});

test('随时练与每日选择题来源合并，但同一次每日答题不被重复累计', function () {
  seed([shortNote('s1', '短知识')]);
  openReview();
  const q = ctx.__TestQuestions.buildPracticePool(db().notes)[0];
  openPractice();
  choosePractice(q, false);
  click('back');
  click('start-daily-quiz');
  chooseDaily(q, false);
  const entry = ctx.__TestWrongBook.getEntry(q.id);
  assert.strictEqual(entry.wrongCount, 2);
  assert.strictEqual(entry.eventCount, 2);
  assert.strictEqual(entry.status, 'unresolved');
  assert.deepStrictEqual(Array.from(entry.sources).sort(), ['daily_quiz', 'practice']);
  assert.strictEqual(db().records.filter(function (r) { return r.questionId === q.id; }).length, 1);
});

test('历史记录与历史每日答案缺少事件标识时不自动合并并标记待核验', function () {
  seed([shortNote('s1', '短知识')]);
  const q = ctx.__TestQuestions.buildPracticePool(db().notes)[0];
  const oldDate = '2026-12-27';
  const main = db();
  main.records.push(wrongRecord(q, { id: 'legacy_record', createdAt: oldDate + 'T09:00:00.000Z' }));
  store['pkm_web_v1'] = JSON.stringify(main);
  const daily = dailyRecord(oldDate, q, {
    questionId: q.id,
    selectedKey: wrongOption(q).key,
    selectedText: wrongOption(q).text,
    correct: false,
    answerKey: q.answerKey,
    answerText: q.answerText,
    explanation: q.explanation || '',
    answeredAt: oldDate + 'T10:00:00.000Z'
  });
  store['dailyQuizRecords'] = JSON.stringify((function () { const all = {}; all[oldDate] = daily; return all; })());
  const entry = ctx.__TestWrongBook.getEntry(q.id);
  assert.strictEqual(entry.wrongCount, 2);
  assert.strictEqual(entry.eventCount, 2);
  assert.strictEqual(entry.pendingVerification, true);
  assert.ok(entry.pendingReasons.indexOf('legacy-record-daily-overlap') > -1);
  assert.deepStrictEqual(Array.from(entry.sources).sort(), ['daily_quiz', 'unknown']);
  assert.strictEqual(db().records.length, 1);
  assert.strictEqual(dailyRecords()[oldDate].questions.length, 1);
});

test('优先使用历史题目快照，当前题目只有在 questionId 完全一致时才可补位', function () {
  seed([shortNote('s1', '知识 1'), shortNote('s2', '知识 2')]);
  const pool = Array.from(ctx.__TestQuestions.buildPracticePool(db().notes));
  const q1 = pool.find(function (q) { return q.noteId === 's1'; });
  const q2 = pool.find(function (q) { return q.noteId === 's2'; });
  const oldSnapshot = JSON.parse(JSON.stringify(q1));
  const oldDate = '2026-12-27';
  const main = db();
  main.records.push(wrongRecord(q2, {
    id: 'record_q2', eventId: 'ev_q2', source: 'practice', createdAt: oldDate + 'T09:00:00.000Z'
  }));
  main.records.push(wrongRecord(q1, {
    id: 'record_missing', questionId: 'q_missing', eventId: 'ev_missing', source: 'practice',
    createdAt: oldDate + 'T11:00:00.000Z'
  }));
  const note1 = main.notes.find(function (note) { return note.id === 's1'; });
  note1.what = '更新后的知识内容';
  store['pkm_web_v1'] = JSON.stringify(main);
  const daily = dailyRecord(oldDate, q1, {
    questionId: q1.id,
    selectedKey: wrongOption(q1).key,
    selectedText: wrongOption(q1).text,
    correct: false,
    answerKey: q1.answerKey,
    answerText: q1.answerText,
    explanation: '',
    eventId: 'ev_snapshot',
    answeredAt: oldDate + 'T10:00:00.000Z'
  });
  store['dailyQuizRecords'] = JSON.stringify((function () { const all = {}; all[oldDate] = daily; return all; })());
  const entry1 = ctx.__TestWrongBook.getEntry(q1.id);
  const entry2 = ctx.__TestWrongBook.getEntry(q2.id);
  const missing = ctx.__TestWrongBook.getEntry('q_missing');
  assert.strictEqual(entry1.questionSource, 'daily_quiz');
  assert.deepStrictEqual(JSON.parse(JSON.stringify(entry1.question)), oldSnapshot);
  assert.strictEqual(entry2.questionSource, 'current');
  assert.strictEqual(entry2.question.id, q2.id);
  assert.strictEqual(missing.question, null);
  assert.strictEqual(missing.questionSource, '');
  assert.strictEqual(db().records.length, 2);
});

test('备份导入将唯一 noteId 映射同步到 records', function () {
  const backup = {
    format: 'pkm-backup',
    data: {
      notes: [{
        _id: 'old_note', id: 'new_note', title: '导入知识', categoryId: 'cognition',
        what: '导入内容', status: 'published'
      }],
      review_records: [{
        _id: 'old_record', noteId: 'old_note', field: 'what', questionId: 'q_old',
        correct: false, createdAt: '2026-12-27T10:00:00.000Z'
      }]
    }
  };
  const res = ctx.__TestImportJSON(JSON.stringify(backup));
  assert.strictEqual(res.records, 1);
  const main = db();
  assert.strictEqual(main.notes[0].id, 'new_note');
  assert.strictEqual(main.records[0].noteId, 'new_note');
});

test('备份导入遇到重复 noteId 时保留原始引用信息并报告待核验记录', function () {
  const backup = {
    format: 'pkm-backup',
    data: {
      notes: [
        { _id: 'dup_note', title: '知识 A', categoryId: 'cognition', what: '内容 A', status: 'published' },
        { _id: 'dup_note', title: '知识 B', categoryId: 'cognition', what: '内容 B', status: 'published' }
      ],
      review_records: [{
        _id: 'dup_record', noteId: 'dup_note', field: 'what', questionId: 'q_dup',
        correct: false, createdAt: '2026-12-27T10:00:00.000Z'
      }]
    }
  };
  const res = ctx.__TestImportJSON(JSON.stringify(backup));
  assert.strictEqual(res.records, 1);
  assert.strictEqual(res.ambiguousRecordRefs, 1);
  assert.deepStrictEqual(Array.from(res.ambiguousNoteIds), ['dup_note']);
  const main = db();
  assert.strictEqual(main.notes.length, 2);
  assert.strictEqual(main.records[0].noteId, '');
  assert.strictEqual(main.records[0].noteIdOriginal, 'dup_note');
  assert.strictEqual(main.records[0].noteIdRemapPending, true);
});

test('备份导出导入保留事件标识与来源，重复导入不重复累计', function () {
  seed([shortNote('s1', '短知识')]);
  openReview();
  const q = todayRecord().questions[0];
  click('start-daily-quiz');
  chooseDaily(q, false);
  const answer = todayRecord().answers[q.id];
  const backup = JSON.parse(ctx.__TestExportJSON());
  const exportedRecord = backup.data.review_records.find(function (r) { return r.questionId === q.id; });
  assert.strictEqual(exportedRecord.eventId, answer.eventId);
  assert.strictEqual(exportedRecord.source, 'daily_quiz');
  const exportedDailyAnswer = backup.web.dailyQuizRecords[todayKey()].answers[q.id];
  assert.strictEqual(exportedDailyAnswer.eventId, answer.eventId);
  ctx.__TestImportJSON(JSON.stringify(backup));
  assert.strictEqual(ctx.__TestWrongBook.getEntry(q.id).wrongCount, 1);
  assert.strictEqual(ctx.__TestWrongBook.getEntry(q.id).eventCount, 1);
  ctx.__TestImportJSON(JSON.stringify(backup));
  assert.strictEqual(ctx.__TestWrongBook.getEntry(q.id).wrongCount, 1);
  assert.strictEqual(ctx.__TestWrongBook.getEntry(q.id).eventCount, 1);
  assert.strictEqual(db().records.filter(function (r) { return r.questionId === q.id; }).length, 1);
});

test('缺少 questionId 的历史记录不进入错题主条目但保留在 unidentified 中', function () {
  seed([shortNote('s1', '短知识')]);
  const main = db();
  main.records.push({
    id: 'legacy_no_question', type: 'quiz_answer', noteId: 's1', field: 'what',
    correct: false, createdAt: '2026-12-27T10:00:00.000Z'
  });
  store['pkm_web_v1'] = JSON.stringify(main);
  const built = ctx.__TestWrongBook.build();
  assert.strictEqual(built.version, 1);
  assert.strictEqual(Object.keys(built.entries).length, 0);
  assert.strictEqual(built.unidentified.length, 1);
  assert.strictEqual(built.unidentified[0].reason, 'missing-questionId');
  assert.strictEqual(db().records.length, 1);
});

test('答对后再次答错会重新进入待解决状态，错误次数继续累计', function () {
  seed([shortNote('s1', '短知识')]);
  const q = ctx.__TestQuestions.buildPracticePool(db().notes)[0];
  const main = db();
  main.records.push(wrongRecord(q, { id: 'r_wrong_1', eventId: 'ev_wrong_1', source: 'practice', createdAt: '2026-12-27T09:00:00.000Z' }));
  main.records.push(Object.assign(wrongRecord(q, {
    id: 'r_correct_1', eventId: 'ev_correct_1', source: 'practice', createdAt: '2026-12-27T10:00:00.000Z'
  }), { correct: true, selectedKey: q.answerKey, selectedText: q.answerText }));
  main.records.push(wrongRecord(q, { id: 'r_wrong_2', eventId: 'ev_wrong_2', source: 'today', createdAt: '2026-12-27T11:00:00.000Z' }));
  store['pkm_web_v1'] = JSON.stringify(main);
  const entry = ctx.__TestWrongBook.getEntry(q.id);
  assert.strictEqual(entry.status, 'unresolved');
  assert.strictEqual(entry.wrongCount, 2);
  assert.strictEqual(entry.eventCount, 3);
  assert.ok(entry.lastCorrectAt);
  assert.ok(entry.lastWrongAt);
  assert.deepStrictEqual(Array.from(entry.sources).sort(), ['practice', 'today']);
});

test('唯一 noteId 映射保留旧 questionId，缺失快照时标记题目不可恢复且不替代', function () {
  seed([shortNote('s1', '保留')]);
  const oldNote = shortNote('old_note', '旧知识');
  const qOld = ctx.__TestQuestions.buildQuestionSetForNote(oldNote, [oldNote])[0];
  const backup = {
    format: 'pkm-backup',
    data: {
      notes: [{
        _id: 'old_note', id: 'new_note', title: '导入后的知识', categoryId: 'cognition',
        what: '导入内容', status: 'published'
      }],
      review_records: [{
        _id: 'r_old', noteId: 'old_note', field: 'what', questionId: qOld.id,
        correct: false, createdAt: '2026-12-27T10:00:00.000Z'
      }]
    }
  };
  const res = ctx.__TestImportJSON(JSON.stringify(backup));
  assert.strictEqual(res.records, 1);
  const record = db().records[0];
  assert.strictEqual(record.noteId, 'new_note');
  assert.strictEqual(record.noteIdOriginal, 'old_note');
  assert.strictEqual(record.questionId, qOld.id);
  const entry = ctx.__TestWrongBook.getEntry(qOld.id);
  assert.strictEqual(entry.noteId, 'new_note');
  assert.strictEqual(entry.noteIdOriginal, 'old_note');
  assert.strictEqual(entry.question, null);
  assert.strictEqual(entry.questionSource, '');
  assert.strictEqual(entry.status, 'unresolved');
  assert.strictEqual(entry.statusCertain, true);
  assert.strictEqual(entry.pendingVerification, true);
  assert.ok(entry.pendingReasons.indexOf('questionId-noteId-mismatch') > -1);
  assert.strictEqual(entry.pendingReasons.indexOf('noteId-remap-pending'), -1);
  const imported = db().notes[0];
  const qNew = ctx.__TestQuestions.buildQuestionSetForNote(imported, [imported])[0];
  assert.notStrictEqual(qNew.id, qOld.id);
  click('go-tab', { tab: 'home' });
  click('open-review');
  click('review-tab', { tab: 'wrong' });
  assert.ok(html().indexOf(qNew.stem) < 0, '不得用相同 field 的新题目替代历史题目');
});

test('dailyQuizRecords 主记录和题目快照同步 noteId 映射，同 eventId 与 records 一致', function () {
  const oldNote = shortNote('old_note', '旧知识');
  const qOld = ctx.__TestQuestions.buildQuestionSetForNote(oldNote, [oldNote])[0];
  const date = '2026-12-28';
  const option = wrongOption(qOld);
  const answer = {
    questionId: qOld.id, selectedKey: option.key, selectedText: option.text, correct: false,
    answerKey: qOld.answerKey, answerText: qOld.answerText, explanation: '', eventId: 'ev_daily',
    source: 'daily_quiz', answeredAt: date + 'T10:00:00.000Z'
  };
  const day = dailyRecord(date, qOld, answer);
  day.noteId = 'old_note';
  const dailyMap = {};
  dailyMap[date] = day;
  const backup = {
    format: 'pkm-backup',
    data: {
      notes: [{
        _id: 'old_note', id: 'new_note', title: '导入后的知识', categoryId: 'cognition',
        what: '导入内容', status: 'published'
      }],
      review_records: [{
        _id: 'r_daily', noteId: 'old_note', field: 'what', questionId: qOld.id, correct: false,
        eventId: 'ev_daily', source: 'daily_quiz', createdAt: date + 'T10:00:00.000Z'
      }]
    },
    web: { dailyQuizRecords: dailyMap }
  };
  const res = ctx.__TestImportJSON(JSON.stringify(backup));
  assert.strictEqual(res.ambiguousDailyRecordRefs, 0);
  assert.strictEqual(res.ambiguousDailyQuestionRefs, 0);
  const record = db().records[0];
  const importedDay = dailyRecords()[date];
  assert.strictEqual(record.noteId, 'new_note');
  assert.strictEqual(record.noteIdOriginal, 'old_note');
  assert.strictEqual(record.eventId, 'ev_daily');
  assert.strictEqual(importedDay.noteId, 'new_note');
  assert.strictEqual(importedDay.noteIdOriginal, 'old_note');
  assert.strictEqual(importedDay.questions[0].id, qOld.id);
  assert.strictEqual(importedDay.questions[0].noteId, 'new_note');
  assert.strictEqual(importedDay.questions[0].noteIdOriginal, 'old_note');
  assert.strictEqual(JSON.stringify(importedDay.questions[0].options), JSON.stringify(qOld.options));
  assert.strictEqual(importedDay.answers[qOld.id].eventId, 'ev_daily');
  const entry = ctx.__TestWrongBook.getEntry(qOld.id);
  assert.strictEqual(entry.eventCount, 1);
  assert.strictEqual(entry.wrongCount, 1);
  assert.strictEqual(entry.noteId, 'new_note');
  assert.strictEqual(entry.question.noteId, 'new_note');
  assert.strictEqual(entry.questionSource, 'daily_quiz');
  assert.strictEqual(entry.statusCertain, true);
  assert.strictEqual(entry.pendingVerification, false);
});

test('重复 noteId 导入歧义：records 和每日主记录/快照均保留原始引用并报告', function () {
  const oldNote = shortNote('old_note', '旧知识');
  const qOld = ctx.__TestQuestions.buildQuestionSetForNote(oldNote, [oldNote])[0];
  const date = '2026-12-28';
  const option = wrongOption(qOld);
  const answer = {
    questionId: qOld.id, selectedKey: option.key, selectedText: option.text, correct: false,
    answerKey: qOld.answerKey, answerText: qOld.answerText, explanation: '', eventId: 'ev_dup',
    source: 'daily_quiz', answeredAt: date + 'T10:00:00.000Z'
  };
  const day = dailyRecord(date, qOld, answer);
  day.noteId = 'dup_note';
  day.questions[0].noteId = 'dup_note';
  const dailyMap = {};
  dailyMap[date] = day;
  const backup = {
    format: 'pkm-backup',
    data: {
      notes: [
        { _id: 'dup_note', title: '知识 A', categoryId: 'cognition', what: '内容 A', status: 'published' },
        { _id: 'dup_note', title: '知识 B', categoryId: 'cognition', what: '内容 B', status: 'published' }
      ],
      review_records: [{
        _id: 'r_dup', noteId: 'dup_note', field: 'what', questionId: qOld.id, correct: false,
        eventId: 'ev_dup', source: 'daily_quiz', createdAt: date + 'T10:00:00.000Z'
      }]
    },
    web: { dailyQuizRecords: dailyMap }
  };
  const res = ctx.__TestImportJSON(JSON.stringify(backup));
  assert.deepStrictEqual(Array.from(res.ambiguousNoteIds), ['dup_note']);
  assert.strictEqual(res.ambiguousRecordRefs, 1);
  assert.strictEqual(res.ambiguousDailyRecordRefs, 1);
  assert.strictEqual(res.ambiguousDailyQuestionRefs, 1);
  assert.strictEqual(res.ambiguousDailyRecords[0].date, date);
  assert.strictEqual(res.ambiguousDailyQuestions[0].questionId, qOld.id);
  const record = db().records[0];
  const importedDay = dailyRecords()[date];
  assert.strictEqual(record.noteId, '');
  assert.strictEqual(record.noteIdOriginal, 'dup_note');
  assert.strictEqual(record.noteIdRemapPending, true);
  assert.strictEqual(importedDay.noteId, 'dup_note');
  assert.strictEqual(importedDay.noteIdRemapPending, true);
  assert.strictEqual(importedDay.questions[0].noteId, 'dup_note');
  assert.strictEqual(importedDay.questions[0].noteIdRemapPending, true);
  assert.strictEqual(importedDay.questions[0].id, qOld.id);
  const entry = ctx.__TestWrongBook.getEntry(qOld.id);
  assert.strictEqual(entry.pendingVerification, true);
  assert.ok(entry.pendingReasons.indexOf('noteId-remap-pending') > -1);
  click('go-tab', { tab: 'home' });
  click('open-review');
  click('review-tab', { tab: 'wrong' });
  assert.ok(html().indexOf(qOld.stem) < 0, '知识关联歧义时不得静默展示到某个重复知识下');
});

test('历史重叠事件导致状态待核验，后续可靠错误和正确事件可恢复确定状态', function () {
  seed([shortNote('s1', '短知识')]);
  const q = ctx.__TestQuestions.buildPracticePool(db().notes)[0];
  const oldDate = '2026-12-27';
  const main = db();
  main.records.push(wrongRecord(q, { id: 'legacy_wrong', createdAt: oldDate + 'T09:00:00.000Z' }));
  store['pkm_web_v1'] = JSON.stringify(main);
  const daily = dailyRecord(oldDate, q, {
    questionId: q.id, selectedKey: q.answerKey, selectedText: q.answerText, correct: true,
    answerKey: q.answerKey, answerText: q.answerText, explanation: '',
    answeredAt: oldDate + 'T10:00:00.000Z'
  });
  store['dailyQuizRecords'] = JSON.stringify((function () { const all = {}; all[oldDate] = daily; return all; })());
  let entry = ctx.__TestWrongBook.getEntry(q.id);
  assert.strictEqual(entry.status, 'unresolved');
  assert.strictEqual(entry.statusCertain, false);
  assert.strictEqual(entry.pendingVerification, true);
  assert.ok(entry.pendingReasons.indexOf('legacy-record-daily-overlap') > -1);
  assert.ok(entry.pendingReasons.indexOf('legacy-record-daily-answer-conflict') > -1);
  assert.strictEqual(entry.wrongCount, 1);
  assert.strictEqual(entry.eventCount, 2);
  const withReliableWrong = db();
  withReliableWrong.records.push(wrongRecord(q, {
    id: 'reliable_wrong', eventId: 'ev_reliable_wrong', source: 'practice',
    createdAt: '2026-12-28T09:00:00.000Z'
  }));
  store['pkm_web_v1'] = JSON.stringify(withReliableWrong);
  entry = ctx.__TestWrongBook.getEntry(q.id);
  assert.strictEqual(entry.status, 'unresolved');
  assert.strictEqual(entry.statusCertain, true);
  assert.strictEqual(entry.pendingVerification, true);
  assert.strictEqual(entry.wrongCount, 2);
  assert.ok(entry.pendingReasons.indexOf('legacy-record-daily-answer-conflict') < 0);
  const withReliableCorrect = db();
  withReliableCorrect.records.push(correctRecord(q, {
    id: 'reliable_correct', eventId: 'ev_reliable_correct', source: 'practice',
    createdAt: '2026-12-28T10:00:00.000Z'
  }));
  store['pkm_web_v1'] = JSON.stringify(withReliableCorrect);
  entry = ctx.__TestWrongBook.getEntry(q.id);
  assert.strictEqual(entry.status, 'resolved');
  assert.strictEqual(entry.statusCertain, true);
  assert.strictEqual(entry.pendingVerification, true);
  assert.strictEqual(entry.wrongCount, 2);
  assert.strictEqual(entry.eventCount, 4);
  assert.ok(entry.pendingReasons.indexOf('legacy-record-daily-answer-conflict') < 0);
});

test('两条记录都有可靠时间时按时间确定最新状态', function () {
  seed([shortNote('s1', '短知识')]);
  const q = ctx.__TestQuestions.buildPracticePool(db().notes)[0];
  const main = db();
  main.records.push(wrongRecord(q, { id: 'timed_wrong', createdAt: '2026-12-28T09:00:00.000Z' }));
  main.records.push(correctRecord(q, { id: 'timed_correct', createdAt: '2026-12-28T10:00:00.000Z' }));
  store['pkm_web_v1'] = JSON.stringify(main);
  const entry = ctx.__TestWrongBook.getEntry(q.id);
  assert.strictEqual(entry.status, 'resolved');
  assert.strictEqual(entry.statusCertain, true);
  assert.strictEqual(entry.pendingVerification, false);
  assert.strictEqual(entry.lastWrongAt, '2026-12-28T09:00:00.000Z');
  assert.strictEqual(entry.lastCorrectAt, '2026-12-28T10:00:00.000Z');
});

test('两条记录时间相同且结果冲突时不得用数组顺序决定状态', function () {
  seed([shortNote('s1', '短知识')]);
  const q = ctx.__TestQuestions.buildPracticePool(db().notes)[0];
  const sameTime = '2026-12-28T10:00:00.000Z';
  const main = db();
  main.records.push(wrongRecord(q, { id: 'same_time_wrong', createdAt: sameTime }));
  main.records.push(correctRecord(q, { id: 'same_time_correct', createdAt: sameTime }));
  store['pkm_web_v1'] = JSON.stringify(main);
  const entry = ctx.__TestWrongBook.getEntry(q.id);
  assert.strictEqual(entry.status, 'unresolved');
  assert.strictEqual(entry.statusCertain, false);
  assert.strictEqual(entry.pendingVerification, true);
  assert.ok(entry.pendingReasons.indexOf('answer-time-tied') > -1);
  assert.strictEqual(entry.lastWrongAt, sameTime);
  assert.strictEqual(entry.lastCorrectAt, sameTime);
});

test('一条记录缺少时间时不得把数组顺序当作最新答题结果', function () {
  seed([shortNote('s1', '短知识')]);
  const q = ctx.__TestQuestions.buildPracticePool(db().notes)[0];
  const main = db();
  main.records.push(wrongRecord(q, { id: 'one_timed_wrong', createdAt: '2026-12-28T09:00:00.000Z' }));
  main.records.push(correctRecord(q, { id: 'one_untimed_correct', createdAt: '' }));
  store['pkm_web_v1'] = JSON.stringify(main);
  const entry = ctx.__TestWrongBook.getEntry(q.id);
  assert.strictEqual(entry.status, 'unresolved');
  assert.strictEqual(entry.statusCertain, false);
  assert.strictEqual(entry.pendingVerification, true);
  assert.ok(entry.pendingReasons.indexOf('answer-time-missing') > -1);
  assert.strictEqual(entry.lastWrongAt, '2026-12-28T09:00:00.000Z');
  assert.strictEqual(entry.lastCorrectAt, '');
});

test('两条记录均缺少时间时不得伪造最近答错或答对时间', function () {
  seed([shortNote('s1', '短知识')]);
  const q = ctx.__TestQuestions.buildPracticePool(db().notes)[0];
  const main = db();
  main.records.push(wrongRecord(q, { id: 'both_untimed_wrong', createdAt: '' }));
  main.records.push(correctRecord(q, { id: 'both_untimed_correct', createdAt: '' }));
  store['pkm_web_v1'] = JSON.stringify(main);
  const entry = ctx.__TestWrongBook.getEntry(q.id);
  assert.strictEqual(entry.status, 'unresolved');
  assert.strictEqual(entry.statusCertain, false);
  assert.strictEqual(entry.pendingVerification, true);
  assert.ok(entry.pendingReasons.indexOf('answer-time-missing') > -1);
  assert.strictEqual(entry.lastWrongAt, '');
  assert.strictEqual(entry.lastCorrectAt, '');
});

test('后续新增可靠事件只有在能够证明晚于全部相关历史事件时才能解除状态不确定', function () {
  seed([shortNote('s1', '短知识')]);
  const q = ctx.__TestQuestions.buildPracticePool(db().notes)[0];
  const main = db();
  main.records.push(wrongRecord(q, { id: 'untimed_wrong', createdAt: '' }));
  main.records.push(correctRecord(q, {
    id: 'later_reliable_correct', eventId: 'ev_later_reliable', source: 'practice',
    createdAt: '2026-12-29T10:00:00.000Z'
  }));
  store['pkm_web_v1'] = JSON.stringify(main);
  let entry = ctx.__TestWrongBook.getEntry(q.id);
  assert.strictEqual(entry.status, 'unresolved');
  assert.strictEqual(entry.statusCertain, false);
  assert.strictEqual(entry.pendingVerification, true);
  assert.strictEqual(entry.wrongCount, 1);
  assert.ok(entry.pendingReasons.indexOf('answer-time-missing') > -1);
  assert.strictEqual(entry.lastWrongAt, '');
  assert.strictEqual(entry.lastCorrectAt, '2026-12-29T10:00:00.000Z');

  seed([shortNote('s1', '短知识')]);
  const q2 = ctx.__TestQuestions.buildPracticePool(db().notes)[0];
  const proofMain = db();
  proofMain.records.push(wrongRecord(q2, {
    id: 'date_only_wrong', createdAt: '2026-12-27'
  }));
  proofMain.records.push(correctRecord(q2, {
    id: 'proven_later_correct', eventId: 'ev_proven_later', source: 'practice',
    createdAt: '2026-12-28T09:00:00.000Z'
  }));
  store['pkm_web_v1'] = JSON.stringify(proofMain);
  entry = ctx.__TestWrongBook.getEntry(q2.id);
  assert.strictEqual(entry.status, 'resolved');
  assert.strictEqual(entry.statusCertain, true);
  assert.strictEqual(entry.pendingVerification, true);
  assert.strictEqual(entry.wrongCount, 1);
  assert.ok(entry.pendingReasons.indexOf('answer-time-date-only') > -1);
  assert.strictEqual(entry.lastWrongAt, '');
  assert.strictEqual(entry.lastCorrectAt, '2026-12-28T09:00:00.000Z');
});

test('正式随时练答错仍更新原复习字段和 lastReviewedAt，且不修改 dailyTask', function () {
  seed([shortNote('s1', '短知识')]);
  openReview();
  const before = db().notes[0];
  const taskBefore = JSON.stringify(db().dailyTask);
  openPractice();
  const q = ctx.__TestQuestions.buildPracticePool(db().notes)[0];
  choosePractice(q, false);
  const after = db().notes[0];
  assert.strictEqual(after.reviewStatus, 'unmastered');
  assert.strictEqual(after.reviewDate, addDaysKey(todayKey(), 1));
  assert.strictEqual(after.reviewCount, Number(before.reviewCount || 0) + 1);
  assert.ok(after.lastReviewedAt);
  assert.notStrictEqual(after.updatedAt, before.updatedAt);
  assert.strictEqual(JSON.stringify(db().dailyTask), taskBefore);
});

test('正式随时练答对仍按原算法更新复习状态，且不修改 dailyTask', function () {
  seed([shortNote('s1', '短知识')]);
  openReview();
  const before = db().notes[0];
  const taskBefore = JSON.stringify(db().dailyTask);
  openPractice();
  const q = ctx.__TestQuestions.buildPracticePool(db().notes)[0];
  choosePractice(q, true);
  const after = db().notes[0];
  assert.strictEqual(after.reviewStatus, 'needs_review');
  assert.strictEqual(after.reviewDate, addDaysKey(todayKey(), 7));
  assert.strictEqual(after.reviewCount, Number(before.reviewCount || 0) + 1);
  assert.ok(after.lastReviewedAt);
  assert.notStrictEqual(after.updatedAt, before.updatedAt);
  assert.strictEqual(JSON.stringify(db().dailyTask), taskBefore);
});

test('正式今日任务答题仍按原逻辑更新 dailyTask', function () {
  seed([shortNote('s1', '短知识')]);
  openReview();
  const beforeTask = db().dailyTask;
  assert.ok(beforeTask && beforeTask.noteIds.indexOf('s1') > -1);
  assert.notStrictEqual(beforeTask.status, 'completed');
  click('review-tab', { tab: 'today' });
  const q = ctx.__TestQuestions.buildPracticePool(db().notes)[0];
  click('open-quiz', { index: 0 });
  choosePractice(q, true);
  const afterTask = db().dailyTask;
  assert.ok(afterTask.answers['s1']);
  assert.strictEqual(afterTask.answers['s1'].correct, true);
  assert.ok(afterTask.completedIds.indexOf('s1') > -1);
  assert.strictEqual(afterTask.stats.correct, 1);
  assert.strictEqual(afterTask.status, 'completed');
});

test('每日选择题答错不修改正式复习字段和 dailyTask', function () {
  seed([shortNote('s1', '短知识')]);
  openReview();
  const before = db().notes[0];
  const taskBefore = JSON.stringify(db().dailyTask);
  const q = todayRecord().questions[0];
  click('start-daily-quiz');
  chooseDaily(q, false);
  const after = db().notes[0];
  assert.strictEqual(after.reviewStatus, before.reviewStatus);
  assert.strictEqual(after.reviewDate, before.reviewDate);
  assert.strictEqual(after.reviewCount, before.reviewCount);
  assert.strictEqual(after.lastReviewedAt, before.lastReviewedAt);
  assert.strictEqual(after.updatedAt, before.updatedAt);
  assert.strictEqual(JSON.stringify(db().dailyTask), taskBefore);
});

test('每日选择题答对不修改正式复习字段和 dailyTask', function () {
  seed([shortNote('s1', '短知识')]);
  openReview();
  const before = db().notes[0];
  const taskBefore = JSON.stringify(db().dailyTask);
  const q = todayRecord().questions[0];
  click('start-daily-quiz');
  chooseDaily(q, true);
  const after = db().notes[0];
  assert.strictEqual(after.reviewStatus, before.reviewStatus);
  assert.strictEqual(after.reviewDate, before.reviewDate);
  assert.strictEqual(after.reviewCount, before.reviewCount);
  assert.strictEqual(after.lastReviewedAt, before.lastReviewedAt);
  assert.strictEqual(after.updatedAt, before.updatedAt);
  assert.strictEqual(JSON.stringify(db().dailyTask), taskBefore);
});

test('单独调用 WrongBook.build 不改变任何存储数据', function () {
  seed([shortNote('s1', '短知识')]);
  openReview();
  const q = todayRecord().questions[0];
  click('start-daily-quiz');
  chooseDaily(q, false);
  const beforeMain = store['pkm_web_v1'];
  const beforeDaily = store['dailyQuizRecords'];
  ctx.__TestWrongBook.build();
  assert.strictEqual(store['pkm_web_v1'], beforeMain);
  assert.strictEqual(store['dailyQuizRecords'], beforeDaily);
});

test('每日答案 answeredAt 精确时间优先于记录级 updatedAt、createdAt 和 date', function () {
  seed([shortNote('s1', '短知识')]);
  const q = ctx.__TestQuestions.buildPracticePool(db().notes)[0];
  const day = dailyRecord('2026-12-28', q, answerFor(q, true, {
    eventId: 'ev_daily', answeredAt: '2026-12-28T10:00:00.000Z'
  }));
  day.createdAt = '2026-12-28T00:00:00.000Z';
  day.updatedAt = '2026-12-28T23:00:00.000Z';
  const main = db();
  main.records.push(wrongRecord(q, {
    id: 'formal_wrong', eventId: 'ev_formal', source: 'practice',
    createdAt: '2026-12-28T09:00:00.000Z'
  }));
  store['pkm_web_v1'] = JSON.stringify(main);
  store['dailyQuizRecords'] = JSON.stringify({ '2026-12-28': day });
  const entry = ctx.__TestWrongBook.getEntry(q.id);
  assert.strictEqual(entry.status, 'resolved');
  assert.strictEqual(entry.statusCertain, true);
  assert.strictEqual(entry.lastWrongAt, '2026-12-28T09:00:00.000Z');
  assert.strictEqual(entry.lastCorrectAt, '2026-12-28T10:00:00.000Z');
  assert.strictEqual(entry.pendingVerification, false);
});

test('每日答案缺少 answeredAt 时不使用整份记录的 updatedAt、createdAt 和 date', function () {
  seed([shortNote('s1', '短知识')]);
  const q = ctx.__TestQuestions.buildPracticePool(db().notes)[0];
  const day = dailyRecord('2026-12-28', q, answerFor(q, true, {}));
  day.createdAt = '2026-12-28T00:00:00.000Z';
  day.updatedAt = '2026-12-28T23:00:00.000Z';
  const main = db();
  main.records.push(wrongRecord(q, {
    id: 'formal_wrong', eventId: 'ev_formal', source: 'practice',
    createdAt: '2026-12-28T09:00:00.000Z'
  }));
  store['pkm_web_v1'] = JSON.stringify(main);
  store['dailyQuizRecords'] = JSON.stringify({ '2026-12-28': day });
  const entry = ctx.__TestWrongBook.getEntry(q.id);
  assert.strictEqual(entry.status, 'unresolved');
  assert.strictEqual(entry.statusCertain, false);
  assert.strictEqual(entry.lastCorrectAt, '');
  assert.strictEqual(entry.pendingVerification, true);
  assert.ok(entry.pendingReasons.indexOf('answer-time-missing') > -1);
  assert.strictEqual(entry.pendingReasons.indexOf('answer-time-date-only'), -1);
  assert.strictEqual(entry.lastCorrect.timeKind, 'none');
  assert.strictEqual(entry.lastCorrect.occurredAt, '');
  assert.strictEqual(entry.lastCorrect.eventDate, '');
});

test('每日答案缺少 answeredAt 时不使用整份记录的 createdAt', function () {
  seed([shortNote('s1', '短知识')]);
  const q = ctx.__TestQuestions.buildPracticePool(db().notes)[0];
  const day = dailyRecord('2026-12-28', q, answerFor(q, true, {}));
  day.createdAt = '2026-12-28T08:00:00.000Z';
  day.updatedAt = '';
  const main = db();
  main.records.push(wrongRecord(q, {
    id: 'formal_wrong', eventId: 'ev_formal', source: 'practice',
    createdAt: '2026-12-28T00:30:00.000Z'
  }));
  store['pkm_web_v1'] = JSON.stringify(main);
  store['dailyQuizRecords'] = JSON.stringify({ '2026-12-28': day });
  const entry = ctx.__TestWrongBook.getEntry(q.id);
  assert.strictEqual(entry.status, 'unresolved');
  assert.strictEqual(entry.statusCertain, false);
  assert.strictEqual(entry.lastCorrectAt, '');
  assert.ok(entry.pendingReasons.indexOf('answer-time-missing') > -1);
  assert.strictEqual(entry.pendingReasons.indexOf('answer-time-date-only'), -1);
  assert.strictEqual(entry.lastCorrect.timeKind, 'none');
  assert.strictEqual(entry.lastCorrect.occurredAt, '');
  assert.strictEqual(entry.lastCorrect.eventDate, '');
});

test('每日答案缺少 answeredAt 且只有 date 时仍为无时间事件', function () {
  seed([shortNote('s1', '短知识')]);
  const q = ctx.__TestQuestions.buildPracticePool(db().notes)[0];
  const day = dailyRecord('2026-12-28', q, answerFor(q, true, {}));
  day.createdAt = '';
  day.updatedAt = '';
  const main = db();
  main.records.push(wrongRecord(q, {
    id: 'formal_wrong', eventId: 'ev_formal', source: 'practice',
    createdAt: '2026-12-28T00:30:00.000Z'
  }));
  store['pkm_web_v1'] = JSON.stringify(main);
  store['dailyQuizRecords'] = JSON.stringify({ '2026-12-28': day });
  const entry = ctx.__TestWrongBook.getEntry(q.id);
  assert.strictEqual(entry.status, 'unresolved');
  assert.strictEqual(entry.statusCertain, false);
  assert.strictEqual(entry.lastCorrectAt, '');
  assert.ok(entry.pendingReasons.indexOf('answer-time-missing') > -1);
  assert.strictEqual(entry.pendingReasons.indexOf('answer-time-date-only'), -1);
  assert.strictEqual(entry.lastCorrect.timeKind, 'none');
  assert.strictEqual(entry.lastCorrect.occurredAt, '');
  assert.strictEqual(entry.lastCorrect.eventDate, '');
});

test('每日答案 answeredAt 无效时不回退到 updatedAt、createdAt 或 date', function () {
  seed([shortNote('s1', '短知识')]);
  const q = ctx.__TestQuestions.buildPracticePool(db().notes)[0];
  const day = dailyRecord('2026-12-28', q, answerFor(q, true, {
    answeredAt: 'not-a-time'
  }));
  day.createdAt = '2026-12-28T08:00:00.000Z';
  day.updatedAt = '2026-12-28T23:00:00.000Z';
  const main = db();
  main.records.push(wrongRecord(q, {
    id: 'formal_wrong', eventId: 'ev_formal', source: 'practice',
    createdAt: '2026-12-28T00:30:00.000Z'
  }));
  store['pkm_web_v1'] = JSON.stringify(main);
  store['dailyQuizRecords'] = JSON.stringify({ '2026-12-28': day });
  const entry = ctx.__TestWrongBook.getEntry(q.id);
  assert.strictEqual(entry.status, 'unresolved');
  assert.strictEqual(entry.statusCertain, false);
  assert.strictEqual(entry.lastCorrectAt, '');
  assert.ok(entry.pendingReasons.indexOf('answer-time-missing') > -1);
  assert.strictEqual(entry.pendingReasons.indexOf('answer-time-date-only'), -1);
  assert.strictEqual(entry.lastCorrect.timeKind, 'none');
  assert.strictEqual(entry.lastCorrect.occurredAt, '');
  assert.strictEqual(entry.lastCorrect.eventDate, '');
});

test('每日答案 answeredAt 只有日期时不生成日期级答题事件', function () {
  seed([shortNote('s1', '短知识')]);
  const q = ctx.__TestQuestions.buildPracticePool(db().notes)[0];
  const day = dailyRecord('2026-12-28', q, answerFor(q, true, {
    answeredAt: '2026-12-28'
  }));
  day.createdAt = '2026-12-28T00:00:00.000Z';
  day.updatedAt = '2026-12-28T23:00:00.000Z';
  const main = db();
  main.records.push(wrongRecord(q, {
    id: 'formal_wrong', eventId: 'ev_formal', source: 'practice',
    createdAt: '2026-12-28T00:30:00.000Z'
  }));
  store['pkm_web_v1'] = JSON.stringify(main);
  store['dailyQuizRecords'] = JSON.stringify({ '2026-12-28': day });
  const entry = ctx.__TestWrongBook.getEntry(q.id);
  assert.strictEqual(entry.status, 'unresolved');
  assert.strictEqual(entry.statusCertain, false);
  assert.strictEqual(entry.lastCorrectAt, '');
  assert.ok(entry.pendingReasons.indexOf('answer-time-missing') > -1);
  assert.strictEqual(entry.pendingReasons.indexOf('answer-time-date-only'), -1);
  assert.strictEqual(entry.lastCorrect.timeKind, 'none');
  assert.strictEqual(entry.lastCorrect.occurredAt, '');
  assert.strictEqual(entry.lastCorrect.eventDate, '');
});

test('每日无时间事件与后续精确答题事件冲突时保持状态不确定', function () {
  seed([shortNote('s1', '短知识')]);
  const q = ctx.__TestQuestions.buildPracticePool(db().notes)[0];
  const oldDay = dailyRecord('2026-12-27', q, answerFor(q, false, {}));
  oldDay.createdAt = '2026-12-27T00:00:00.000Z';
  oldDay.updatedAt = '2026-12-27T23:00:00.000Z';
  const main = db();
  main.records.push(correctRecord(q, {
    id: 'later_exact_correct', eventId: 'ev_later_exact_correct', source: 'practice',
    createdAt: '2026-12-28T09:00:00.000Z'
  }));
  store['pkm_web_v1'] = JSON.stringify(main);
  store['dailyQuizRecords'] = JSON.stringify({ '2026-12-27': oldDay });
  const entry = ctx.__TestWrongBook.getEntry(q.id);
  assert.strictEqual(entry.status, 'unresolved');
  assert.strictEqual(entry.statusCertain, false);
  assert.strictEqual(entry.pendingVerification, true);
  assert.strictEqual(entry.wrongCount, 1);
  assert.strictEqual(entry.lastWrongAt, '');
  assert.strictEqual(entry.lastCorrectAt, '2026-12-28T09:00:00.000Z');
  assert.ok(entry.pendingReasons.indexOf('answer-time-missing') > -1);
  assert.strictEqual(entry.pendingReasons.indexOf('answer-time-date-only'), -1);
  assert.strictEqual(entry.lastWrong.timeKind, 'none');
  assert.strictEqual(entry.lastWrong.occurredAt, '');
  assert.strictEqual(entry.lastWrong.eventDate, '');
});

test('两条事件都只有日期时不转换为 UTC 零点伪造精确顺序', function () {
  seed([shortNote('s1', '短知识')]);
  const q = ctx.__TestQuestions.buildPracticePool(db().notes)[0];
  const main = db();
  main.records.push(wrongRecord(q, { id: 'date_only_wrong', createdAt: '2026-12-28' }));
  main.records.push(correctRecord(q, { id: 'date_only_correct', createdAt: '2026-12-28' }));
  store['pkm_web_v1'] = JSON.stringify(main);
  const entry = ctx.__TestWrongBook.getEntry(q.id);
  assert.strictEqual(entry.status, 'unresolved');
  assert.strictEqual(entry.statusCertain, false);
  assert.strictEqual(entry.lastWrongAt, '');
  assert.strictEqual(entry.lastCorrectAt, '');
  assert.strictEqual(entry.pendingVerification, true);
  assert.ok(entry.pendingReasons.indexOf('answer-time-date-only') > -1);
});

test('历史无时间答对，新增可靠答错仍不能无证据解除不确定', function () {
  seed([shortNote('s1', '短知识')]);
  const q = ctx.__TestQuestions.buildPracticePool(db().notes)[0];
  const main = db();
  main.records.push(correctRecord(q, { id: 'untimed_correct', createdAt: '' }));
  main.records.push(wrongRecord(q, {
    id: 'new_reliable_wrong', eventId: 'ev_new_wrong', source: 'practice',
    createdAt: '2026-12-29T10:00:00.000Z'
  }));
  store['pkm_web_v1'] = JSON.stringify(main);
  const entry = ctx.__TestWrongBook.getEntry(q.id);
  assert.strictEqual(entry.status, 'unresolved');
  assert.strictEqual(entry.statusCertain, false);
  assert.strictEqual(entry.pendingVerification, true);
  assert.strictEqual(entry.wrongCount, 1);
  assert.ok(entry.pendingReasons.indexOf('answer-time-missing') > -1);
  assert.strictEqual(entry.lastWrongAt, '2026-12-29T10:00:00.000Z');
  assert.strictEqual(entry.lastCorrectAt, '');
});

test('历史只有日期，新增同一天精确时间事件仍不能证明先后', function () {
  seed([shortNote('s1', '短知识')]);
  const q = ctx.__TestQuestions.buildPracticePool(db().notes)[0];
  const main = db();
  main.records.push(wrongRecord(q, {
    id: 'date_only_wrong', createdAt: '2026-12-28'
  }));
  main.records.push(correctRecord(q, {
    id: 'same_day_exact_correct', eventId: 'ev_same_day', source: 'practice',
    createdAt: '2026-12-28T00:30:00.000Z'
  }));
  store['pkm_web_v1'] = JSON.stringify(main);
  const entry = ctx.__TestWrongBook.getEntry(q.id);
  assert.strictEqual(entry.status, 'unresolved');
  assert.strictEqual(entry.statusCertain, false);
  assert.strictEqual(entry.lastWrongAt, '');
  assert.strictEqual(entry.lastCorrectAt, '2026-12-28T00:30:00.000Z');
  assert.ok(entry.pendingReasons.indexOf('answer-time-date-only') > -1);
});

test('答对类别含精确与日期级事件且最终状态确定答对时，lastCorrectAt 必须为空', function () {
  seed([shortNote('s1', '短知识')]);
  const q = ctx.__TestQuestions.buildPracticePool(db().notes)[0];
  const main = db();
  main.records.push(wrongRecord(q, {
    id: 'earlier_wrong', createdAt: '2026-12-27T09:00:00.000Z'
  }));
  main.records.push(correctRecord(q, {
    id: 'exact_correct', eventId: 'ev_exact_correct', source: 'practice',
    createdAt: '2026-12-28T10:00:00.000Z'
  }));
  main.records.push(correctRecord(q, {
    id: 'date_only_correct', createdAt: '2026-12-28'
  }));
  store['pkm_web_v1'] = JSON.stringify(main);
  const entry = ctx.__TestWrongBook.getEntry(q.id);
  assert.strictEqual(entry.status, 'resolved');
  assert.strictEqual(entry.statusCertain, true);
  assert.strictEqual(entry.pendingVerification, true);
  assert.ok(entry.pendingReasons.indexOf('answer-time-date-only') > -1);
  assert.strictEqual(entry.wrongCount, 1);
  assert.strictEqual(entry.lastWrongAt, '2026-12-27T09:00:00.000Z');
  assert.strictEqual(entry.lastCorrectAt, '');
  assert.strictEqual(entry.lastCorrect, null);
});

test('答错类别含精确与日期级事件且最终状态确定答错时，lastWrongAt 必须为空', function () {
  seed([shortNote('s1', '短知识')]);
  const q = ctx.__TestQuestions.buildPracticePool(db().notes)[0];
  const main = db();
  main.records.push(correctRecord(q, {
    id: 'earlier_correct', createdAt: '2026-12-27T09:00:00.000Z'
  }));
  main.records.push(wrongRecord(q, {
    id: 'exact_wrong', eventId: 'ev_exact_wrong', source: 'practice',
    createdAt: '2026-12-28T10:00:00.000Z'
  }));
  main.records.push(wrongRecord(q, {
    id: 'date_only_wrong', createdAt: '2026-12-28'
  }));
  store['pkm_web_v1'] = JSON.stringify(main);
  const entry = ctx.__TestWrongBook.getEntry(q.id);
  assert.strictEqual(entry.status, 'unresolved');
  assert.strictEqual(entry.statusCertain, true);
  assert.strictEqual(entry.pendingVerification, true);
  assert.ok(entry.pendingReasons.indexOf('answer-time-date-only') > -1);
  assert.strictEqual(entry.wrongCount, 2);
  assert.strictEqual(entry.lastWrongAt, '');
  assert.strictEqual(entry.lastWrong, null);
  assert.strictEqual(entry.lastCorrectAt, '2026-12-27T09:00:00.000Z');
});

test('历史重叠含无时间记录时，新增可靠事件仍不能解除历史不确定性', function () {
  seed([shortNote('s1', '短知识')]);
  const q = ctx.__TestQuestions.buildPracticePool(db().notes)[0];
  const oldDay = dailyRecord('2026-12-27', q, answerFor(q, true, {}));
  oldDay.createdAt = '';
  oldDay.updatedAt = '';
  const main = db();
  main.records.push(wrongRecord(q, { id: 'untimed_overlap_wrong', createdAt: '' }));
  main.records.push(correctRecord(q, {
    id: 'later_reliable_correct', eventId: 'ev_later_reliable', source: 'practice',
    createdAt: '2026-12-28T09:00:00.000Z'
  }));
  store['pkm_web_v1'] = JSON.stringify(main);
  store['dailyQuizRecords'] = JSON.stringify({ '2026-12-27': oldDay });
  const entry = ctx.__TestWrongBook.getEntry(q.id);
  assert.strictEqual(entry.status, 'unresolved');
  assert.strictEqual(entry.statusCertain, false);
  assert.strictEqual(entry.pendingVerification, true);
  assert.ok(entry.pendingReasons.indexOf('legacy-record-daily-answer-conflict') > -1);
});

test('pendingVerification 可因数据缺失为 true，而当前状态仍为确定', function () {
  seed([shortNote('s1', '短知识')]);
  const q = ctx.__TestQuestions.buildPracticePool(db().notes)[0];
  const main = db();
  main.records.push(wrongRecord(q, { id: 'single_untimed_wrong', createdAt: '' }));
  store['pkm_web_v1'] = JSON.stringify(main);
  const entry = ctx.__TestWrongBook.getEntry(q.id);
  assert.strictEqual(entry.status, 'unresolved');
  assert.strictEqual(entry.statusCertain, true);
  assert.strictEqual(entry.pendingVerification, true);
  assert.strictEqual(entry.lastWrongAt, '');
  assert.ok(entry.pendingReasons.indexOf('answer-time-missing') > -1);
});

test('compareEntries 不使用日期字符串与 ISO 时间字符串的错误字典序', function () {
  seed([shortNote('s1', '短知识')]);
  const main = db();
  main.records.push({
    id: 'r_date', type: 'quiz_answer', noteId: 's1', field: 'what', questionId: 'q_date',
    correct: false, createdAt: '2026-12-29'
  });
  main.records.push({
    id: 'r_exact', type: 'quiz_answer', noteId: 's1', field: 'what', questionId: 'q_exact',
    correct: false, createdAt: '2026-12-28T10:00:00.000Z'
  });
  store['pkm_web_v1'] = JSON.stringify(main);
  const entries = ctx.__TestWrongBook.listEntries();
  assert.strictEqual(entries.length, 2);
  assert.strictEqual(entries[0].questionId, 'q_exact');
  assert.strictEqual(entries[0].lastWrongAt, '2026-12-28T10:00:00.000Z');
  assert.strictEqual(entries[1].questionId, 'q_date');
  assert.strictEqual(entries[1].lastWrongAt, '');
});

console.log('\nwrong-book-test.js 结果: ' + passed + ' passed, ' + failed + ' failed');
process.exit(failed ? 1 : 0);
