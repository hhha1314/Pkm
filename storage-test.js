// pkm-web/storage-test.js —— 存储层导出/导入/旧备份兼容/NDJSON/多 JSON 自测（node 运行）
const fs = require('fs');
const path = require('path');
const vm = require('vm');

let store = {};
const localStorage = {
  getItem: function (k) { return Object.prototype.hasOwnProperty.call(store, k) ? store[k] : null; },
  setItem: function (k, v) { store[k] = String(v); }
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
saveDailyQuizRecord({
  date: '2026-12-29',
  questionIds: ['q_daily_demo'],
  questions: [{ id: 'q_daily_demo', noteId: id, stem: '每日练习测试题' }],
  answers: { q_daily_demo: { correct: false } },
  completedCount: 1,
  correctCount: 0,
  wrongCount: 1,
  accuracy: 0,
  status: 'in_progress'
});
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

// ---------- 旧微信小程序备份格式（_id） ----------
const legacy = JSON.stringify({ format: 'pkm-backup', data: { notes: [{ _id: 'legacy1', title: '旧数据', categoryId: 'economy', sourceText: '毛利率', reviewStatus: 'mastered', reviewDate: '2026-12-01' }], review_records: [{ _id: 'lr1', noteId: 'legacy1', field: 'what', correct: true }] } });
const r2 = importJSON(legacy);
ck('兼容旧备份导入（_id 转 id）', r2.notes === 1 && getNote('legacy1') !== null && getNote('legacy1').reviewStatus === 'mastered');
ck('旧备份不含每日记录时保留现有 dailyQuizRecords', getDailyQuizRecord('2026-12-29') !== null);
const emptyDaily = importJSON(JSON.stringify({
  format: 'pkm-backup',
  data: { notes: [], review_records: [] },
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
