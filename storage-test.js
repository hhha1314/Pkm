// pkm-web/storage-test.js —— 存储层导出/导入/旧备份兼容/NDJSON/多 JSON 自测（node 运行）
const fs = require('fs');
const path = require('path');
const vm = require('vm');

let store = {};
const localStorage = {
  getItem: function (k) { return Object.prototype.hasOwnProperty.call(store, k) ? store[k] : null; },
  setItem: function (k, v) { store[k] = String(v); },
  removeItem: function (k) { delete store[k]; }
};

const bundle = [
  fs.readFileSync(path.join(__dirname, 'taxonomy.js'), 'utf8'),
  fs.readFileSync(path.join(__dirname, 'storage.js'), 'utf8'),
  testCode()
].join('\n;\n');

vm.runInNewContext(bundle, { localStorage, console }, { filename: 'storage-test.js' });

function testCode() {
  return String.raw`
let pass = 0, fail = 0;
function ck(n, c) { if (c) { pass++; console.log('PASS ' + n); } else { fail++; console.log('FAIL ' + n); } }
function makeDailyRecord(date, noteId) {
  const qid = 'q_daily_demo';
  return {
    date: date,
    questionIds: [qid],
    questions: [{
      id: qid, noteId: noteId, noteTitle: '测试知识', field: 'what',
      fieldLabel: '知 · 是什么', type: 'dimension', stem: '每日练习测试题',
      domainId: 'cognition', domainName: '认知与思维', reviewStatus: 'unmastered',
      explanation: '解析', options: [
        { key: 'A', text: '正确' }, { key: 'B', text: '错误' },
        { key: 'C', text: '干扰项一' }, { key: 'D', text: '干扰项二' }
      ], answerKey: 'A', answerIndex: 0, answerText: '正确'
    }],
    answers: {
      q_daily_demo: {
        questionId: qid, selectedKey: 'B', selectedText: '错误', correct: false,
        answerKey: 'A', answerText: '正确', explanation: '解析',
        answeredAt: '2026-12-29T00:00:00.000Z'
      }
    },
    answerIds: [qid], completedIds: [qid], completedCount: 1,
    correctCount: 0, wrongCount: 1, accuracy: 0, status: 'completed',
    createdAt: '2026-12-29T00:00:00.000Z', updatedAt: '2026-12-29T00:00:00.000Z'
  };
}

// ---------- 网页版导出/导入 ----------
const id = saveNote({ title: '测试知识', categoryId: 'cognition', sourceText: '天下皆知美之为美', what: '美丑相对', tags: '道德经, 辩证法' });
ck('保存后列表=1', listNotes().length === 1);
const n = getNote(id);
ck('保存字段正确', n.title === '测试知识' && n.categoryId === 'cognition' && n.tags.join(',') === '道德经,辩证法' && n.sourceText.indexOf('美') > -1);
addRecord({ noteId: id, field: 'what', correct: false, wrongCount: 1, rating: 'unmastered' });
ck('记录=1', listRecords().length === 1);

const json = exportJSON();
const parsed = JSON.parse(json);
ck('导出格式 data.notes', Array.isArray(parsed.data.notes) && parsed.data.notes.length === 1);
resetAll();
ck('重置后为空', listNotes().length === 0);
const r = importJSON(json);
ck('导入恢复 1 笔记 1 记录', r.notes === 1 && r.records === 1);
ck('导入后 title 正确', getNote(id).title === '测试知识');

// ---------- dailyQuizRecords 导出/导入 ----------
saveDailyQuizRecord(makeDailyRecord('2026-12-29', id));
const dailyJson = exportJSON();
const dailyParsed = JSON.parse(dailyJson);
ck('导出包含 dailyQuizRecords', dailyParsed.web.dailyQuizRecords &&
  dailyParsed.web.dailyQuizRecords['2026-12-29'].questionIds[0] === 'q_daily_demo');
ck('导出摘要包含每日选择题天数', dailyParsed.summary.dailyQuizDays === 1);
resetAll();
ck('重置后 dailyQuizRecords 为空', Object.keys(listDailyQuizRecords()).length === 0);
const dailyRestored = importJSON(dailyJson);
ck('导入恢复 dailyQuizRecords', getDailyQuizRecord('2026-12-29') &&
  getDailyQuizRecord('2026-12-29').answers.q_daily_demo.correct === false &&
  dailyRestored.dailyQuizRecords === 1);
const restoredDaily = getDailyQuizRecord('2026-12-29');
ck('正常备份保留题目ID/知识ID/答案进度', restoredDaily.questions[0].id === 'q_daily_demo' &&
  restoredDaily.questions[0].noteId === id &&
  restoredDaily.answers.q_daily_demo.selectedKey === 'B' &&
  restoredDaily.completedCount === 1);

// ---------- 仅 dailyQuizRecords 备份：不覆盖主数据 ----------
const dailyOnly = importJSON(JSON.stringify({
  format: 'pkm-backup',
  web: { dailyQuizRecords: { '2026-12-28': makeDailyRecord('2026-12-28', id) } }
}));
ck('仅每日记录备份可导入', dailyOnly.dailyQuizRecords === 1 && dailyOnly.notes === 0);
ck('仅每日记录导入不覆盖现有知识', getNote(id) !== null && listNotes().length === 1);
ck('仅每日记录导入替换每日记录', getDailyQuizRecord('2026-12-28') !== null && getDailyQuizRecord('2026-12-29') === null);
const rawDailyOnly = importJSON(JSON.stringify({ '2026-12-27': makeDailyRecord('2026-12-27', id) }));
ck('原始 dailyQuizRecords 映射也可单独导入', rawDailyOnly.dailyQuizRecords === 1 && getDailyQuizRecord('2026-12-27') !== null);
ck('原始每日映射导入不覆盖现有知识', getNote(id) !== null && listNotes().length === 1);

// ---------- 非法每日记录保护原数据 ----------
const guardMain = localStorage.getItem('pkm_web_v1');
const guardDaily = localStorage.getItem('dailyQuizRecords');
function rejectsDaily(payload) {
  try { importJSON(payload); return false; }
  catch (e) { return true; }
}
ck('非法日期键被拒绝', rejectsDaily(JSON.stringify({
  format: 'pkm-backup',
  web: { dailyQuizRecords: { '2026-02-30': makeDailyRecord('2026-02-30', id) } }
})));
ck('原始每日映射的非法日期键被拒绝', rejectsDaily(JSON.stringify({
  '2026/02/30': makeDailyRecord('2026/02/30', id)
})));
ck('非法日期键未覆盖原数据', localStorage.getItem('pkm_web_v1') === guardMain &&
  localStorage.getItem('dailyQuizRecords') === guardDaily);
ck('dailyQuizRecords 数组类型被拒绝', rejectsDaily(JSON.stringify({
  format: 'pkm-backup',
  web: { dailyQuizRecords: [] }
})));
ck('每日记录为 null 被拒绝', rejectsDaily(JSON.stringify({
  format: 'pkm-backup',
  web: { dailyQuizRecords: { '2026-12-29': null } }
})));
const damagedDaily = makeDailyRecord('2026-12-29', id);
damagedDaily.questions[0].options = 'not-an-array';
ck('单日记录结构损坏被拒绝', rejectsDaily(JSON.stringify({
  format: 'pkm-backup',
  web: { dailyQuizRecords: { '2026-12-29': damagedDaily } }
})));
ck('异常每日记录均未覆盖原数据', localStorage.getItem('pkm_web_v1') === guardMain &&
  localStorage.getItem('dailyQuizRecords') === guardDaily);

// ---------- 进度字段一致性校验 ----------
function badDailyWith(mutator) {
  const record = makeDailyRecord('2026-12-29', id);
  mutator(record);
  return JSON.stringify({ format: 'pkm-backup', web: { dailyQuizRecords: { '2026-12-29': record } } });
}
ck('completedCount 不一致被拒绝', rejectsDaily(badDailyWith(function (r) { r.completedCount = 2; })));
ck('correctCount 不一致被拒绝', rejectsDaily(badDailyWith(function (r) { r.correctCount = 1; })));
ck('wrongCount 不一致被拒绝', rejectsDaily(badDailyWith(function (r) { r.wrongCount = 0; })));
ck('accuracy 不一致被拒绝', rejectsDaily(badDailyWith(function (r) { r.accuracy = 50; })));
ck('status 不一致被拒绝', rejectsDaily(badDailyWith(function (r) { r.status = 'in_progress'; })));
ck('进度字段异常未覆盖原每日记录', localStorage.getItem('dailyQuizRecords') === guardDaily);

// ---------- 合法的未开始 / 部分完成 / 全部完成 / 空题目状态 ----------
const emptyState = makeDailyRecord('2026-12-24', id);
emptyState.questionIds = [];
emptyState.questions = [];
emptyState.answers = {};
emptyState.answerIds = [];
emptyState.completedIds = [];
emptyState.completedCount = 0;
emptyState.correctCount = 0;
emptyState.wrongCount = 0;
emptyState.accuracy = 0;
emptyState.status = 'empty';

const notStartedState = makeDailyRecord('2026-12-25', id);
notStartedState.answers = {};
notStartedState.answerIds = [];
notStartedState.completedIds = [];
notStartedState.completedCount = 0;
notStartedState.correctCount = 0;
notStartedState.wrongCount = 0;
notStartedState.accuracy = 0;
notStartedState.status = 'in_progress';

const partialState = JSON.parse(JSON.stringify(makeDailyRecord('2026-12-26', id)));
const secondQuestion = JSON.parse(JSON.stringify(partialState.questions[0]));
secondQuestion.id = 'q_daily_second';
partialState.questions.push(secondQuestion);
partialState.questionIds.push(secondQuestion.id);
partialState.completedCount = 1;
partialState.correctCount = 0;
partialState.wrongCount = 1;
partialState.accuracy = 0;
partialState.status = 'in_progress';

const completedState = makeDailyRecord('2026-12-27', id);
const validStateImport = importJSON(JSON.stringify({
  format: 'pkm-backup',
  web: { dailyQuizRecords: {
    '2026-12-24': emptyState,
    '2026-12-25': notStartedState,
    '2026-12-26': partialState,
    '2026-12-27': completedState
  } }
}));
ck('合法空题目/未开始/部分完成/全部完成记录可恢复',
  validStateImport.dailyQuizRecords === 4 &&
  getDailyQuizRecord('2026-12-24').status === 'empty' &&
  getDailyQuizRecord('2026-12-25').status === 'in_progress' &&
  getDailyQuizRecord('2026-12-26').status === 'in_progress' &&
  getDailyQuizRecord('2026-12-27').status === 'completed');

// ---------- 存储写入失败：回滚主数据和每日记录 ----------
const failGuardMain = localStorage.getItem('pkm_web_v1');
const failGuardDaily = localStorage.getItem('dailyQuizRecords');
const realSetItem = localStorage.setItem;
let failDailyOnce = true;
localStorage.setItem = function (key, value) {
  if (key === 'dailyQuizRecords' && failDailyOnce) {
    failDailyOnce = false;
    throw new Error('模拟每日记录写入失败');
  }
  return realSetItem.call(localStorage, key, value);
};
let writeFailed = false;
try {
  importJSON(JSON.stringify({
    format: 'pkm-backup',
    data: { notes: [{ id: 'fail-note', title: '写入失败测试', categoryId: 'cosmos' }] },
    web: { settings: { dailyCount: 20 }, dailyQuizRecords: { '2026-12-30': makeDailyRecord('2026-12-30', 'fail-note') } }
  }));
} catch (e) {
  writeFailed = true;
}
localStorage.setItem = realSetItem;
ck('写入失败会抛出错误', writeFailed);
ck('写入失败后主数据回滚', localStorage.getItem('pkm_web_v1') === failGuardMain);
ck('写入失败后每日记录回滚', localStorage.getItem('dailyQuizRecords') === failGuardDaily);

// ---------- 旧微信小程序备份格式（_id） ----------
const legacy = JSON.stringify({ format: 'pkm-backup', data: { notes: [{ _id: 'legacy1', title: '旧数据', categoryId: 'economy', sourceText: '毛利率', reviewStatus: 'mastered', reviewDate: '2026-12-01' }], review_records: [{ _id: 'lr1', noteId: 'legacy1', field: 'what', correct: true }] } });
const r2 = importJSON(legacy);
ck('兼容旧备份导入（_id 转 id）', r2.notes === 1 && getNote('legacy1') !== null && getNote('legacy1').reviewStatus === 'mastered');
ck('旧备份不含每日记录时保留现有 dailyQuizRecords', getDailyQuizRecord('2026-12-27') !== null);
const emptyDaily = importJSON(JSON.stringify({
  format: 'pkm-backup',
  web: { dailyQuizRecords: {} }
}));
ck('显式空 dailyQuizRecords 会清空旧每日记录', Object.keys(listDailyQuizRecords()).length === 0 && emptyDaily.dailyQuizRecords === 0);

// ---------- NDJSON：每行一条笔记（数据库控制台/逐行导出） ----------
const ndjson = [
  JSON.stringify({ _id: 'nd1', title: 'NDJSON 第一条', categoryId: 'cosmos', sourceText: '内容一', reviewStatus: 'unmastered', reviewDate: '2026-12-25' }),
  JSON.stringify({ _id: 'nd2', title: 'NDJSON 第二条', categoryId: 'life', sourceText: '内容二', reviewStatus: 'mastered', reviewDate: '2026-12-20' })
].join('\n');
const r3 = importJSON(ndjson);
ck('NDJSON 两条笔记导入', r3.notes === 2 && r3.records === 0);
ck('NDJSON 字段正确', getNote('nd1').title === 'NDJSON 第一条' && getNote('nd2').reviewStatus === 'mastered');

// ---------- 直接拼接的多个 JSON（无换行） ----------
const concat = JSON.stringify({ _id: 'c1', title: '拼接一', categoryId: 'economy' }) + JSON.stringify({ _id: 'c2', title: '拼接二', categoryId: 'value' });
const r4 = importJSON(concat);
ck('多 JSON 拼接导入', r4.notes === 2 && getNote('c1') !== null && getNote('c2') !== null);

// ---------- 纯 JSON 数组（notes 数组） ----------
const arr = JSON.stringify([{ _id: 'a1', title: '数组一', categoryId: 'society' }, { _id: 'a2', title: '数组二', categoryId: 'decision' }]);
const r5 = importJSON(arr);
ck('JSON 数组导入', r5.notes === 2 && getNote('a1') !== null && getNote('a2') !== null);

// ---------- 单条知识对象 ----------
const single = JSON.stringify({ _id: 's1', title: '单条知识', categoryId: 'creation', sourceText: '单条内容' });
const r6 = importJSON(single);
ck('单条对象导入', r6.notes === 1 && getNote('s1') !== null);

// ---------- BOM 头 ----------
const bom = '\uFEFF' + JSON.stringify({ data: { notes: [{ _id: 'b1', title: 'BOM 知识', categoryId: 'cognition' }], review_records: [] } });
const r7 = importJSON(bom);
ck('BOM 头 JSON 导入', r7.notes === 1 && getNote('b1') !== null);

// ---------- 混合 NDJSON（笔记 + 答题记录） ----------
const mixed = [
  JSON.stringify({ _id: 'm1', title: '混合笔记', categoryId: 'cosmos' }),
  JSON.stringify({ _id: 'mr1', noteId: 'm1', field: 'what', correct: false, type: 'quiz_answer' })
].join('\n');
const r8 = importJSON(mixed);
ck('混合 NDJSON 识别笔记+记录', r8.notes === 1 && r8.records === 1);

// ---------- 旧备份 ISO 时间 reviewDate 规范化 ----------
const isoBackup = JSON.stringify({ format: 'pkm-backup', data: { notes: [{ _id: 'iso1', title: 'ISO 日期', categoryId: 'cosmos', reviewDate: new Date(2026, 11, 25).toISOString() }], review_records: [] } });
const r9 = importJSON(isoBackup);
ck('ISO 时间 reviewDate 转 YYYY-MM-DD', r9.notes === 1 && getNote('iso1').reviewDate === '2026-12-25');

// ---------- 无效内容报错 ----------
let badThrew = false;
try { importJSON('not json at all'); } catch (e) { badThrew = true; }
ck('无效内容抛出错误', badThrew);

console.log('\nstorage-test.js 结果: ' + pass + ' passed, ' + fail + ' failed');
if (fail) throw new Error(fail + ' failed');
`;
}
