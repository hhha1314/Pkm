// pkm-web/smoke-test.js —— 本地功能自测（node 运行，不依赖浏览器）
// 将 taxonomy.js + questions.js + 断言拼接为单个脚本，在同一词法环境里执行（模拟浏览器多 <script> 共享全局）。
const fs = require('fs');
const path = require('path');

const bundle = [
  fs.readFileSync(path.join(__dirname, 'taxonomy.js'), 'utf8'),
  fs.readFileSync(path.join(__dirname, 'questions.js'), 'utf8'),
  testCode()
].join('\n;\n');

require('vm').runInNewContext(bundle, { console }, { filename: 'bundle.js' });

function testCode() {
  return String.raw`
const notes = [
  { id: 'n1', title: '道德经：第二章', categoryId: 'cognition', status: 'published', reviewStatus: 'unmastered', tags: ['道德经', '辩证法'], sourceText: '天下皆知美之为美，斯恶已。', what: '美与丑、善与恶相对而生。', why: '对立面相互依存。', principle: '对立统一。', relation: '与第一章道可道相关。', reflection: '美的标准随时代变化。', application: '处世不执着。', thought: '美丑相对不绝对。' },
  { id: 'n2', title: '道德经：第一章', categoryId: 'cognition', status: 'published', reviewStatus: 'unmastered', tags: ['道德经'], sourceText: '道可道，非常道。', what: '道不可言说。', why: '道超乎名相。', principle: '常无欲观其妙。', relation: '与第二章相对。', reflection: '语言有局限。', application: '致虚守静。', thought: '道法自然。' },
  { id: 'n3', title: '毛利率', categoryId: 'economy', status: 'published', reviewStatus: 'unmastered', tags: ['财务'], sourceText: '毛利率是毛利与收入之比。', what: '毛利除以收入。', why: '衡量盈利能力。', principle: '收入减成本。', relation: '与净利率相关。', reflection: '毛利率高不代表净利高。', application: '经营分析。', thought: '看盈利看净利率。' }
];
let pass = 0, fail = 0;
function check(name, cond) { if (cond) { pass++; console.log('PASS ' + name); } else { fail++; console.log('FAIL ' + name); } }

const set = Questions.buildQuestionSetForNote(notes[0], notes);
check('单笔记多题（≥5）', set.length >= 5);
set.forEach(function (q) {
  check('题目四选项唯一 ' + q.field, new Set(q.options.map(o => o.text)).size === 4);
  check('answerIndex 一致 ' + q.field, q.options[q.answerIndex].text === q.answerText);
});
check('题库总数（3 笔记 × 7 字段 = 21）', Questions.buildPracticePool(notes).length === 21);

const q1 = Questions.buildQuestionSetForNote(notes[0], notes).find(q => q.field === 'what');
check('判分：选正确文本 → 对', Questions.gradeQuestion(q1, null, q1.answerText).correct === true);
const wrongOpt = q1.options.find(o => o.text !== q1.answerText);
check('判分：选错误文本 → 错', Questions.gradeQuestion(q1, null, wrongOpt.text).correct === false);
check('跨领域不串题（道德经题无「毛利/收入」）', !q1.options.some(o => o.text.indexOf('毛利') > -1 || o.text.indexOf('收入') > -1));

check('搜索「美」命中 n1', notes.filter(n => Questions.findMatch(n, '美')).map(n => n.id).join(',') === 'n1');
check('搜索「毛利率」命中 n3', notes.filter(n => Questions.findMatch(n, '毛利率')).map(n => n.id).join(',') === 'n3');
check('摘录含关键词', Questions.buildExcerpt(notes[0], '美').indexOf('美') >= 0);
check('高亮分段可还原', Questions.highlightSegments('天下皆知美之为美', '美').map(s => s.text).join('') === '天下皆知美之为美');

console.log('\nsmoke-test.js 结果: ' + pass + ' passed, ' + fail + ' failed');
if (fail) throw new Error(fail + ' failed');
`;
}
