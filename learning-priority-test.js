// learning-priority-test.js —— 第五期 5B 薄弱知识评分与排序测试
const fs = require('fs');
const path = require('path');
const vm = require('vm');
const assert = require('assert');

const AS_OF = '2026-12-30';
const FUTURE_REVIEW = '2027-01-10';
const OVERDUE_REVIEW = '2026-12-20';
const RECENT_WRONG_AT = '2026-12-29T12:00:00.000Z';
const OLD_WRONG_AT = '2026-09-01T12:00:00.000Z';

const store = {};
const writes = { setItem: 0, removeItem: 0 };
const reads = { getItem: 0 };
const localStorage = {
  getItem: function (key) {
    reads.getItem += 1;
    return Object.prototype.hasOwnProperty.call(store, key) ? store[key] : null;
  },
  setItem: function (key, value) {
    writes.setItem += 1;
    store[key] = String(value);
  },
  removeItem: function (key) {
    writes.removeItem += 1;
    delete store[key];
  }
};
const document = {
  getElementById: function () { return null; },
  createElement: function () {
    return { className: '', textContent: '', style: {}, setAttribute: function () {}, select: function () {} };
  },
  body: { appendChild: function () {}, removeChild: function () {} }
};
const window = { scrollTo: function () {}, scrollY: 0, confirm: function () { return true; } };
const ctx = {
  document: document,
  window: window,
  localStorage: localStorage,
  console: console,
  navigator: { clipboard: { writeText: function () { return Promise.resolve(); } } }
};
ctx.globalThis = ctx;

const bundle = [
  fs.readFileSync(path.join(__dirname, 'taxonomy.js'), 'utf8'),
  fs.readFileSync(path.join(__dirname, 'relationTypes.js'), 'utf8'),
  fs.readFileSync(path.join(__dirname, 'storage.js'), 'utf8'),
  'globalThis.__TestLearningEvidence = LearningEvidence;',
  'globalThis.__TestLearningPriority = LearningPriority;',
  'globalThis.__TestBuildLearningPriorityRecommendations = buildLearningPriorityRecommendations;',
  'globalThis.__TestDB = DB;',
  'globalThis.__TestWrongRetry = WrongRetry;'
].join('\n;\n');
vm.runInNewContext(bundle, ctx, { filename: 'pkm-web-learning-priority-bundle.js' });

const LE = ctx.__TestLearningEvidence;
const LP = ctx.__TestLearningPriority;
const DB = ctx.__TestDB;
const WrongRetry = ctx.__TestWrongRetry;

function resetStore() {
  Object.keys(store).forEach(function (key) { delete store[key]; });
  writes.setItem = 0;
  writes.removeItem = 0;
  reads.getItem = 0;
}

function note(id, overrides) {
  return Object.assign({
    id: id,
    title: '知识 ' + id,
    categoryId: 'cognition',
    status: 'published',
    reviewStatus: 'unmastered',
    reviewDate: FUTURE_REVIEW,
    reviewCount: 0,
    createdAt: '2026-12-01T00:00:00.000Z',
    updatedAt: '2026-12-02T00:00:00.000Z',
    lastReviewedAt: null,
    tags: [],
    sourceText: '',
    relatedIds: [],
    what: '知识内容',
    why: '',
    principle: '',
    relation: '',
    reflection: '',
    application: '',
    thought: ''
  }, overrides || {});
}

function formal(overrides) {
  return Object.assign({
    id: 'qr_1',
    type: 'quiz_answer',
    eventId: 'ev_f1',
    noteId: 'n1',
    questionId: 'q1',
    field: 'what',
    correct: false,
    selectedKey: 'B',
    selectedText: '错误选项',
    answerKey: 'A',
    answerText: '正确选项',
    explanation: '',
    rating: 'unmastered',
    nextReviewDate: '2026-12-30',
    wrongCount: 1,
    source: 'practice',
    createdAt: RECENT_WRONG_AT
  }, overrides || {});
}

function dayQuestion(overrides) {
  return Object.assign({
    id: 'q1',
    noteId: 'n1',
    field: 'what',
    type: 'single',
    stem: '题干',
    options: [
      { key: 'A', text: '正确选项' },
      { key: 'B', text: '错误选项' }
    ],
    answerKey: 'A',
    answerText: '正确选项',
    explanation: ''
  }, overrides || {});
}

function dayAnswer(overrides) {
  return Object.assign({
    questionId: 'q1',
    selectedKey: 'B',
    selectedText: '错误选项',
    correct: false,
    answerKey: 'A',
    answerText: '正确选项',
    explanation: '',
    eventId: 'ev_d1',
    source: 'daily_quiz',
    answeredAt: RECENT_WRONG_AT
  }, overrides || {});
}

function dayRecord(questions, answers, overrides) {
  return Object.assign({
    date: '2026-12-29',
    questionIds: questions.map(function (question) { return question.id; }),
    questions: questions,
    answers: answers,
    answerIds: Object.keys(answers),
    completedIds: [],
    completedCount: 0,
    correctCount: 0,
    wrongCount: 0,
    accuracy: 0,
    status: 'in_progress',
    createdAt: '2026-12-29T08:00:00.000Z',
    updatedAt: '2026-12-29T12:00:00.000Z'
  }, overrides || {});
}

function retryAnswer(overrides) {
  return Object.assign({
    eventId: 'ev_r1',
    answeredAt: RECENT_WRONG_AT,
    selectedKey: 'B',
    selectedText: '错误选项',
    correct: false,
    answerKey: 'A',
    answerText: '正确选项',
    explanation: ''
  }, overrides || {});
}

function retryItem(overrides) {
  return Object.assign({
    itemId: 'item_1',
    questionId: 'q1',
    noteId: 'n1',
    field: 'what',
    questionSource: 'wrong_book',
    questionSnapshot: {
      id: 'q1',
      noteId: 'n1',
      field: 'what',
      stem: '题干',
      options: [
        { key: 'A', text: '正确选项' },
        { key: 'B', text: '错误选项' }
      ],
      answerKey: 'A',
      answerText: '正确选项',
      explanation: ''
    },
    answer: retryAnswer()
  }, overrides || {});
}

function retrySession(id, status, items, startedAt) {
  return {
    id: id,
    type: 'wrong_retry',
    status: status,
    startedAt: startedAt || '2026-12-29T12:00:00.000Z',
    completedAt: status === 'completed' ? '2026-12-29T12:10:00.000Z' : null,
    abandonedAt: status === 'abandoned' ? '2026-12-29T12:09:00.000Z' : null,
    updatedAt: '2026-12-29T12:10:00.000Z',
    currentIndex: 0,
    items: items
  };
}

function seed(data) {
  const main = {
    version: 1,
    notes: data.notes || [],
    records: data.records || [],
    briefRecords: [],
    qaRecords: [],
    relations: [],
    learning: [],
    settings: { dailyCount: 20 },
    dailyTask: null,
    seeded: false
  };
  Object.assign(main, data.mainExtra || {});
  store['pkm_web_v1'] = JSON.stringify(main);
  if (data.daily === undefined) delete store['dailyQuizRecords'];
  else store['dailyQuizRecords'] = JSON.stringify(data.daily);
  if (data.retry === undefined) delete store['wrongBookRetrySessions'];
  else store['wrongBookRetrySessions'] = JSON.stringify(data.retry);
}

function buildPriority(options) {
  const opts = Object.assign({ asOf: AS_OF }, options || {});
  return ctx.__TestBuildLearningPriorityRecommendations(opts);
}

function findCandidate(result, noteId) {
  return result.candidates.find(function (candidate) { return candidate.noteId === noteId; });
}

function findNotRecommended(result, noteId) {
  return result.notRecommended.find(function (entry) { return entry.noteId === noteId; });
}

function hasReason(candidate, fragment) {
  return candidate.reasons.some(function (reason) { return reason.indexOf(fragment) >= 0; });
}

function noteIds(candidates) {
  return candidates.map(function (candidate) { return candidate.noteId; });
}

let total = 0;
let failed = 0;
function test(name, fn) {
  resetStore();
  total += 1;
  try {
    fn();
    console.log('  ✓ ' + total + ' - ' + name);
  } catch (error) {
    failed += 1;
    console.error('  ✗ ' + total + ' - ' + name);
    console.error(error && error.stack ? error.stack : error);
  }
}

test('正式复习错误的薄弱度高于每日选择题错误', function () {
  seed({
    notes: [note('n_formal'), note('n_daily')],
    records: [formal({ noteId: 'n_formal', eventId: 'ev_formal', questionId: 'q_formal' })],
    daily: {
      '2026-12-29': dayRecord(
        [dayQuestion({ id: 'q_daily', noteId: 'n_daily' })],
        { q_daily: dayAnswer({ questionId: 'q_daily', eventId: 'ev_daily' }) }
      )
    }
  });
  const result = buildPriority();
  const formalCandidate = findCandidate(result, 'n_formal');
  const dailyCandidate = findCandidate(result, 'n_daily');
  assert.ok(formalCandidate && dailyCandidate);
  assert.strictEqual(formalCandidate.tier, 1);
  assert.strictEqual(dailyCandidate.tier, 1);
  assert.ok(formalCandidate.weakness > dailyCandidate.weakness);
});

test('正式复习错误的薄弱度高于独立错题重练错误', function () {
  seed({
    notes: [note('n_formal'), note('n_retry')],
    records: [formal({ noteId: 'n_formal', eventId: 'ev_formal', questionId: 'q_formal' })],
    retry: {
      version: 1,
      sessions: {
        s1: retrySession('s1', 'completed', [
          retryItem({
            questionId: 'q_retry', noteId: 'n_retry',
            questionSnapshot: { id: 'q_retry', noteId: 'n_retry', field: 'what' },
            answer: retryAnswer({ eventId: 'ev_retry' })
          })
        ])
      }
    }
  });
  const result = buildPriority();
  const formalCandidate = findCandidate(result, 'n_formal');
  const retryCandidate = findCandidate(result, 'n_retry');
  assert.ok(formalCandidate && retryCandidate);
  assert.ok(formalCandidate.weakness > retryCandidate.weakness);
});

test('每日选择题与重练证据可以作为辅助薄弱证据进入候选', function () {
  seed({
    notes: [note('n_daily'), note('n_retry')],
    daily: {
      '2026-12-29': dayRecord(
        [dayQuestion({ id: 'q_daily', noteId: 'n_daily' })],
        { q_daily: dayAnswer({ questionId: 'q_daily', eventId: 'ev_daily' }) }
      )
    },
    retry: {
      version: 1,
      sessions: {
        s1: retrySession('s1', 'in_progress', [
          retryItem({
            questionId: 'q_retry', noteId: 'n_retry',
            questionSnapshot: { id: 'q_retry', noteId: 'n_retry', field: 'what' },
            answer: retryAnswer({ eventId: 'ev_retry' })
          })
        ])
      }
    }
  });
  const result = buildPriority();
  const dailyCandidate = findCandidate(result, 'n_daily');
  const retryCandidate = findCandidate(result, 'n_retry');
  assert.ok(dailyCandidate && retryCandidate);
  assert.strictEqual(dailyCandidate.tier, 1);
  assert.strictEqual(retryCandidate.tier, 1);
  assert.ok(dailyCandidate.weakness > 0);
  assert.ok(retryCandidate.weakness > 0);
});

test('同一 eventId 的重复记录不会重复计分', function () {
  seed({
    notes: [note('n_dup'), note('n_one')],
    records: [
      formal({ id: 'qr_a', noteId: 'n_dup', eventId: 'ev_dup', questionId: 'q_dup' }),
      formal({ id: 'qr_b', noteId: 'n_dup', eventId: 'ev_dup', questionId: 'q_dup' }),
      formal({ id: 'qr_c', noteId: 'n_one', eventId: 'ev_one', questionId: 'q_one' })
    ]
  });
  const result = buildPriority();
  const duplicate = findCandidate(result, 'n_dup');
  const single = findCandidate(result, 'n_one');
  assert.ok(duplicate && single);
  assert.strictEqual(duplicate.evidenceSummary.sources.formal_review.wrongCount, 1);
  assert.strictEqual(single.evidenceSummary.sources.formal_review.wrongCount, 1);
  assert.strictEqual(duplicate.weakness, single.weakness);
});

test('每日选择题在 records 与 dailyQuizRecords 中的同一事件只计一次', function () {
  seed({
    notes: [note('n1')],
    records: [formal({
      id: 'qr_daily_dup', eventId: 'ev_daily_dup', noteId: 'n1', questionId: 'q1',
      correct: false, source: 'daily_quiz', createdAt: '2026-12-29T12:00:05.000Z'
    })],
    daily: {
      '2026-12-29': dayRecord([dayQuestion()], {
        q1: dayAnswer({ eventId: 'ev_daily_dup' })
      })
    }
  });
  const result = buildPriority();
  const candidate = findCandidate(result, 'n1');
  assert.ok(candidate);
  assert.strictEqual(candidate.evidenceSummary.usableEventCount, 1);
  assert.strictEqual(candidate.evidenceSummary.sources.daily_quiz.wrongCount, 1);
  assert.strictEqual(candidate.evidenceSummary.sources.formal_review.wrongCount, 0);
});

test('不同 eventId 的答题行为分别计分', function () {
  seed({
    notes: [note('n_one'), note('n_two')],
    records: [
      formal({ id: 'qr_a', noteId: 'n_one', eventId: 'ev_one', questionId: 'q_one' }),
      formal({ id: 'qr_b', noteId: 'n_two', eventId: 'ev_two_a', questionId: 'q_two' }),
      formal({ id: 'qr_c', noteId: 'n_two', eventId: 'ev_two_b', questionId: 'q_two' })
    ]
  });
  const result = buildPriority();
  const one = findCandidate(result, 'n_one');
  const two = findCandidate(result, 'n_two');
  assert.strictEqual(one.evidenceSummary.sources.formal_review.wrongCount, 1);
  assert.strictEqual(two.evidenceSummary.sources.formal_review.wrongCount, 2);
  assert.ok(two.weakness > one.weakness);
});

test('历史错误随时间衰减', function () {
  seed({
    notes: [note('n_recent'), note('n_old')],
    records: [
      formal({ noteId: 'n_recent', eventId: 'ev_recent', questionId: 'q_recent', createdAt: RECENT_WRONG_AT }),
      formal({ noteId: 'n_old', eventId: 'ev_old', questionId: 'q_old', createdAt: OLD_WRONG_AT })
    ]
  });
  const result = buildPriority();
  const recent = findCandidate(result, 'n_recent');
  const old = findCandidate(result, 'n_old');
  assert.ok(recent && old);
  assert.ok(recent.weakness > old.weakness);
  assert.ok(old.weakness > 0);
});

test('后续正式复习答对可以降低薄弱度', function () {
  seed({
    notes: [note('n_wrong'), note('n_corrected')],
    records: [
      formal({ noteId: 'n_wrong', eventId: 'ev_w', questionId: 'q_w' }),
      formal({ noteId: 'n_corrected', eventId: 'ev_w2', questionId: 'q_c2', correct: false }),
      formal({
        noteId: 'n_corrected', eventId: 'ev_c2', questionId: 'q_c2', correct: true,
        createdAt: '2026-12-30T00:00:00.000Z'
      })
    ]
  });
  const result = buildPriority();
  const wrong = findCandidate(result, 'n_wrong');
  const corrected = findCandidate(result, 'n_corrected');
  assert.ok(wrong && corrected);
  assert.ok(corrected.weakness < wrong.weakness);
});

test('辅助来源答对可降低薄弱度，但不会被当成正式复习完成', function () {
  seed({
    notes: [note('n_wrong'), note('n_retry_correct')],
    records: [
      formal({ noteId: 'n_wrong', eventId: 'ev_w', questionId: 'q_w' }),
      formal({ noteId: 'n_retry_correct', eventId: 'ev_w_retry', questionId: 'q_w_retry' })
    ],
    retry: {
      version: 1,
      sessions: {
        s1: retrySession('s1', 'completed', [
          retryItem({
            questionId: 'q_w_retry', noteId: 'n_retry_correct',
            questionSnapshot: { id: 'q_w_retry', noteId: 'n_retry_correct', field: 'what' },
            answer: retryAnswer({ eventId: 'ev_r_correct', correct: true, answeredAt: '2026-12-30T00:00:00.000Z' })
          })
        ])
      }
    }
  });
  const result = buildPriority();
  const wrong = findCandidate(result, 'n_wrong');
  const improved = findCandidate(result, 'n_retry_correct');
  assert.ok(wrong && improved);
  assert.ok(improved.weakness < wrong.weakness);
  assert.strictEqual(improved.evidenceSummary.sources.formal_review.correctCount, 0);
  assert.strictEqual(improved.evidenceSummary.sources.wrong_retry.correctCount, 1);
});

test('已解决错误仍保留历史影响', function () {
  seed({
    notes: [note('n_resolved')],
    records: [
      formal({ noteId: 'n_resolved', eventId: 'ev_w', questionId: 'q_resolved' }),
      formal({
        noteId: 'n_resolved', eventId: 'ev_c', questionId: 'q_resolved', correct: true,
        createdAt: '2026-12-30T00:00:00.000Z'
      })
    ]
  });
  const result = buildPriority();
  const candidate = findCandidate(result, 'n_resolved');
  assert.ok(candidate);
  assert.strictEqual(candidate.tier, 1);
  assert.ok(candidate.weakness > 0);
  assert.strictEqual(candidate.evidenceSummary.sources.formal_review.wrongCount, 1);
  assert.strictEqual(candidate.evidenceSummary.sources.formal_review.correctCount, 1);
  assert.ok(hasReason(candidate, '已有错误历史，但近期正确表现正在改善'));
});

test('新知识进入待建立基线层，即使复习日期已经到期', function () {
  seed({ notes: [note('n_new', { reviewDate: OVERDUE_REVIEW })] });
  const result = buildPriority();
  const candidate = findCandidate(result, 'n_new');
  assert.ok(candidate);
  assert.strictEqual(candidate.tier, 3);
  assert.strictEqual(candidate.tierKey, 'baseline_pending');
  assert.strictEqual(candidate.tierLabel, '待建立基线');
  assert.strictEqual(candidate.baseline, true);
  assert.strictEqual(candidate.evidenceStatus, 'baseline');
  assert.ok(hasReason(candidate, '缺少足够答题记录，待建立基线'));
  assert.ok(hasReason(candidate, '正式复习已逾期'));
});

test('没有错误证据但到期的知识可以进入候选列表', function () {
  seed({
    notes: [note('n_due', { reviewDate: OVERDUE_REVIEW })],
    records: [formal({ noteId: 'n_due', eventId: 'ev_due', questionId: 'q_due', correct: true })]
  });
  const result = buildPriority();
  const candidate = findCandidate(result, 'n_due');
  assert.ok(candidate);
  assert.strictEqual(candidate.tier, 2);
  assert.strictEqual(candidate.tierKey, 'review_due');
  assert.strictEqual(candidate.evidenceSummary.hasErrorEvidence, false);
  assert.ok(hasReason(candidate, '正式复习已逾期'));
});

test('未到期知识紧迫度低于已逾期知识', function () {
  seed({
    notes: [note('n_future'), note('n_overdue', { reviewDate: OVERDUE_REVIEW })],
    records: [
      formal({ noteId: 'n_future', eventId: 'ev_future', questionId: 'q_future' }),
      formal({ noteId: 'n_overdue', eventId: 'ev_overdue', questionId: 'q_overdue' })
    ]
  });
  const result = buildPriority();
  const future = findCandidate(result, 'n_future');
  const overdue = findCandidate(result, 'n_overdue');
  assert.ok(future && overdue);
  assert.ok(future.urgency < overdue.urgency);
  assert.ok(overdue.overdueDays > 0);
});

test('mastered 状态不会抹去近期正式复习错误', function () {
  seed({
    notes: [note('n_mastered', { reviewStatus: 'mastered' }), note('n_open')],
    records: [
      formal({ noteId: 'n_mastered', eventId: 'ev_mastered', questionId: 'q_mastered' }),
      formal({ noteId: 'n_open', eventId: 'ev_open', questionId: 'q_open' })
    ]
  });
  const result = buildPriority();
  const mastered = findCandidate(result, 'n_mastered');
  const open = findCandidate(result, 'n_open');
  assert.ok(mastered && open);
  assert.strictEqual(mastered.tier, 1);
  assert.ok(mastered.weakness > 0);
  assert.ok(mastered.weakness < open.weakness);
  assert.ok(hasReason(mastered, '知识状态为已掌握'));
});

test('reviewCount 不被误认为有效答题次数', function () {
  seed({
    notes: [
      note('n_zero', { reviewCount: 0 }),
      note('n_many', { reviewCount: 99 })
    ]
  });
  const result = buildPriority();
  const zero = findCandidate(result, 'n_zero');
  const many = findCandidate(result, 'n_many');
  assert.ok(zero && many);
  assert.strictEqual(zero.evidenceSummary.usableEventCount, 0);
  assert.strictEqual(many.evidenceSummary.usableEventCount, 0);
  assert.strictEqual(zero.weakness, many.weakness);
  assert.strictEqual(zero.confidence, many.confidence);
});

test('lastReviewedAt 不被误认为可靠答题时间', function () {
  seed({
    notes: [
      note('n_recent_meta', { lastReviewedAt: '2026-12-29T23:00:00.000Z' }),
      note('n_empty_meta', { lastReviewedAt: null })
    ],
    records: [
      formal({ noteId: 'n_recent_meta', eventId: 'ev_meta_a', questionId: 'q_meta_a', createdAt: undefined }),
      formal({ noteId: 'n_empty_meta', eventId: 'ev_meta_b', questionId: 'q_meta_b', createdAt: undefined })
    ]
  });
  const result = buildPriority();
  const recent = findCandidate(result, 'n_recent_meta');
  const empty = findCandidate(result, 'n_empty_meta');
  assert.ok(recent && empty);
  assert.strictEqual(recent.evidenceSummary.sources.formal_review.lastResult, null);
  assert.strictEqual(recent.evidenceSummary.recentWrongCount, 0);
  assert.strictEqual(recent.evidenceSummary.unreliableTimeEventCount, 1);
  assert.strictEqual(recent.weakness, empty.weakness);
  assert.strictEqual(hasReason(recent, '最近一次正式复习答错'), false);
});

test('时间不可靠事件不参与时间先后计算', function () {
  seed({
    notes: [note('n_untimed')],
    records: [
      formal({ noteId: 'n_untimed', eventId: 'ev_u1', questionId: 'q_u', createdAt: undefined }),
      formal({ noteId: 'n_untimed', eventId: 'ev_u2', questionId: 'q_u', createdAt: undefined })
    ]
  });
  const result = buildPriority();
  const candidate = findCandidate(result, 'n_untimed');
  assert.ok(candidate);
  assert.strictEqual(candidate.evidenceSummary.sources.formal_review.wrongCount, 2);
  assert.strictEqual(candidate.evidenceSummary.sources.formal_review.lastResult, null);
  assert.strictEqual(candidate.evidenceSummary.recentWrongCount, 0);
  assert.strictEqual(candidate.evidenceSummary.unreliableTimeEventCount, 2);
  assert.strictEqual(candidate.evidenceSummary.sources.formal_review.consecutiveWrong, 0);
  assert.strictEqual(hasReason(candidate, '最近一次正式复习答错'), false);
});

test('5A 来源不完整会降低置信度并保留不完整状态', function () {
  seed({
    notes: [note('n1')],
    records: [formal()]
  });
  const complete = buildPriority();
  const completeCandidate = findCandidate(complete, 'n1');
  assert.ok(completeCandidate);
  assert.strictEqual(complete.diagnostics.evidenceComplete, true);

  store['wrongBookRetrySessions'] = '{bad retry json';
  const incomplete = buildPriority();
  const incompleteCandidate = findCandidate(incomplete, 'n1');
  assert.ok(incompleteCandidate);
  assert.strictEqual(incomplete.diagnostics.evidenceComplete, false);
  assert.strictEqual(incomplete.diagnostics.complete, false);
  assert.strictEqual(incompleteCandidate.evidenceStatus, 'incomplete');
  assert.ok(incompleteCandidate.confidence < completeCandidate.confidence);
  assert.ok(hasReason(incompleteCandidate, '部分答题来源暂时无法读取'));
});

test('5A 某一来源损坏时不误判为没有错误历史', function () {
  seed({
    notes: [note('n1')],
    records: [formal()]
  });
  store['dailyQuizRecords'] = '{bad daily json';
  const result = buildPriority();
  const candidate = findCandidate(result, 'n1');
  assert.ok(candidate);
  assert.strictEqual(result.diagnostics.evidenceComplete, false);
  assert.strictEqual(candidate.tier, 1);
  assert.strictEqual(candidate.evidenceSummary.sources.formal_review.wrongCount, 1);
  assert.strictEqual(candidate.baseline, false);
});

test('unknown 来源不会被强行归入正式复习', function () {
  seed({
    notes: [note('n_formal'), note('n_unknown')],
    records: [
      formal({ noteId: 'n_formal', eventId: 'ev_formal', questionId: 'q_formal' }),
      formal({ noteId: 'n_unknown', eventId: 'ev_unknown', questionId: 'q_unknown', source: undefined })
    ]
  });
  const result = buildPriority();
  const formalCandidate = findCandidate(result, 'n_formal');
  const unknownCandidate = findCandidate(result, 'n_unknown');
  assert.ok(formalCandidate && unknownCandidate);
  assert.strictEqual(unknownCandidate.evidenceSummary.sources.formal_review.wrongCount, 0);
  assert.strictEqual(unknownCandidate.evidenceSummary.sources.unknown.wrongCount, 1);
  assert.strictEqual(unknownCandidate.evidenceSummary.sourceUnknownEventCount, 1);
  assert.ok(unknownCandidate.weakness < formalCandidate.weakness);
  assert.ok(hasReason(unknownCandidate, '来源无法识别'));
});

test('孤立事件不会计入其他知识', function () {
  seed({ notes: [note('n1')] });
  const baselineCandidate = findCandidate(buildPriority(), 'n1');
  seed({
    notes: [note('n1')],
    records: [formal({ noteId: 'n_deleted', eventId: 'ev_orphan', questionId: 'q_orphan' })]
  });
  const result = buildPriority();
  const n1 = findCandidate(result, 'n1');
  assert.ok(n1);
  assert.strictEqual(n1.tier, 3);
  assert.strictEqual(n1.evidenceSummary.usableEventCount, 0);
  assert.strictEqual(result.diagnostics.orphanEventCount, 1);
  assert.ok(result.excluded.some(function (entry) {
    return entry.noteId === 'n_deleted' && entry.eventCount === 1;
  }));
  assert.ok(n1.confidence < baselineCandidate.confidence);
});

test('缺少 noteId 的事件不进入知识评分', function () {
  seed({
    notes: [note('n1')],
    records: [formal({ noteId: undefined, eventId: 'ev_no_note', questionId: 'q_no_note' })]
  });
  const result = buildPriority();
  const n1 = findCandidate(result, 'n1');
  assert.ok(n1);
  assert.strictEqual(n1.evidenceSummary.usableEventCount, 0);
  assert.strictEqual(result.diagnostics.missingNoteIdEventCount, 1);
  assert.ok(result.excluded.some(function (entry) {
    return entry.noteId === '' && entry.eventCount === 1;
  }));
});

test('冲突事件不会被当成确定答题结果', function () {
  seed({
    notes: [note('n1')],
    records: [
      formal({ id: 'qr_a', eventId: 'ev_conflict', correct: true }),
      formal({ id: 'qr_b', eventId: 'ev_conflict', correct: false })
    ]
  });
  const result = buildPriority();
  const candidate = findCandidate(result, 'n1');
  assert.ok(candidate);
  assert.strictEqual(candidate.evidenceSummary.eventCount, 1);
  assert.strictEqual(candidate.evidenceSummary.conflictEventCount, 1);
  assert.strictEqual(candidate.evidenceSummary.usableEventCount, 0);
  assert.strictEqual(candidate.evidenceSummary.sources.formal_review.wrongCount, 0);
  assert.strictEqual(candidate.evidenceSummary.sources.formal_review.correctCount, 0);
  assert.strictEqual(candidate.evidenceStatus, 'conflict');
  assert.ok(hasReason(candidate, '存在冲突答题事件'));
});

test('相同输入和相同 asOf 得到相同结果', function () {
  seed({
    notes: [note('n1')],
    records: [formal()],
    retry: {
      version: 1,
      sessions: {
        s1: retrySession('s1', 'completed', [
          retryItem({ answer: retryAnswer({ eventId: 'ev_r2' }) })
        ])
      }
    }
  });
  const first = buildPriority();
  const second = buildPriority();
  assert.strictEqual(JSON.stringify(first), JSON.stringify(second));
});

test('同分排序稳定，不依赖知识数组顺序', function () {
  seed({ notes: [note('n_b'), note('n_a')] });
  const result = buildPriority();
  assert.strictEqual(JSON.stringify(noteIds(result.candidates)), JSON.stringify(['n_a', 'n_b']));

  seed({ notes: [note('n_a'), note('n_b')] });
  const reversed = buildPriority();
  assert.strictEqual(JSON.stringify(noteIds(reversed.candidates)), JSON.stringify(['n_a', 'n_b']));
});

test('不修改输入知识对象', function () {
  seed({ notes: [note('n1')], records: [formal()] });
  const evidence = LE.build();
  const notes = JSON.parse(store['pkm_web_v1']).notes;
  const before = JSON.stringify(notes);
  LP.buildLearningPriority({
    notes: notes,
    notesAvailable: true,
    evidenceIndex: evidence,
    asOf: AS_OF
  });
  assert.strictEqual(JSON.stringify(notes), before);
});

test('不修改 5A 返回的事件对象', function () {
  seed({ notes: [note('n1')], records: [formal()] });
  const evidence = LE.build();
  const before = JSON.stringify(evidence);
  LP.buildLearningPriority({
    notes: JSON.parse(store['pkm_web_v1']).notes,
    notesAvailable: true,
    evidenceIndex: evidence,
    asOf: AS_OF
  });
  assert.strictEqual(JSON.stringify(evidence), before);
});

test('localStorage 前后完全一致', function () {
  seed({
    notes: [note('n1')],
    records: [formal()],
    daily: { '2026-12-29': dayRecord([dayQuestion()], { q1: dayAnswer() }) },
    retry: { version: 1, sessions: { s1: retrySession('s1', 'in_progress', [retryItem()]) } }
  });
  const before = JSON.stringify(store);
  buildPriority();
  assert.strictEqual(JSON.stringify(store), before);
});

test('setItem 与 removeItem 调用次数为零', function () {
  seed({ notes: [note('n1')], records: [formal()] });
  writes.setItem = 0;
  writes.removeItem = 0;
  buildPriority();
  assert.strictEqual(writes.setItem, 0);
  assert.strictEqual(writes.removeItem, 0);
});

test('不调用任何存储写接口', function () {
  seed({ notes: [note('n1')], records: [formal()] });
  const patches = [];
  function patch(owner, key, label) {
    if (!owner || typeof owner[key] !== 'function') return;
    const original = owner[key];
    owner[key] = function () { throw new Error('unexpected write api: ' + label); };
    patches.push({ owner: owner, key: key, original: original });
  }
  try {
    patch(DB, 'save', 'DB.save');
    patch(ctx, 'saveNote', 'saveNote');
    patch(ctx, 'updateNoteFields', 'updateNoteFields');
    patch(ctx, 'addRecord', 'addRecord');
    patch(ctx, 'saveDailyQuizRecord', 'saveDailyQuizRecord');
    patch(ctx, 'saveDailyTask', 'saveDailyTask');
    if (WrongRetry) {
      patch(WrongRetry, 'startSession', 'WrongRetry.startSession');
      patch(WrongRetry, 'answerItem', 'WrongRetry.answerItem');
      patch(WrongRetry, 'abandonSession', 'WrongRetry.abandonSession');
      patch(WrongRetry, 'completeSession', 'WrongRetry.completeSession');
    }
    buildPriority();
  } finally {
    patches.forEach(function (item) { item.owner[item.key] = item.original; });
  }
});

test('正式复习业务字段保持不变', function () {
  seed({ notes: [note('n1')], records: [formal()] });
  const before = JSON.stringify(JSON.parse(store['pkm_web_v1']).notes);
  buildPriority();
  const after = JSON.stringify(JSON.parse(store['pkm_web_v1']).notes);
  assert.strictEqual(after, before);
});

test('每日选择题业务字段保持不变', function () {
  seed({
    notes: [note('n1')],
    daily: { '2026-12-29': dayRecord([dayQuestion()], { q1: dayAnswer() }) }
  });
  const before = store['dailyQuizRecords'];
  buildPriority();
  assert.strictEqual(store['dailyQuizRecords'], before);
});

test('独立错题重练业务字段保持不变', function () {
  seed({
    notes: [note('n1')],
    retry: { version: 1, sessions: { s1: retrySession('s1', 'in_progress', [retryItem()]) } }
  });
  const before = store['wrongBookRetrySessions'];
  buildPriority();
  assert.strictEqual(store['wrongBookRetrySessions'], before);
});

test('推荐理由由实际证据支撑', function () {
  seed({
    notes: [note('n1', { reviewDate: OVERDUE_REVIEW })],
    records: [formal({ eventId: 'ev_f_reason', questionId: 'q_f_reason' })],
    daily: { '2026-12-29': dayRecord([dayQuestion()], { q1: dayAnswer() }) },
    retry: { version: 1, sessions: { s1: retrySession('s1', 'abandoned', [retryItem()]) } }
  });
  const result = buildPriority();
  const candidate = findCandidate(result, 'n1');
  assert.ok(candidate);
  assert.ok(hasReason(candidate, '最近一次正式复习答错'));
  assert.ok(hasReason(candidate, '最近一次每日选择题答错'));
  assert.ok(hasReason(candidate, '独立错题重练中仍出现错误'));
  assert.ok(hasReason(candidate, '正式复习已逾期'));
  candidate.reasons.forEach(function (reason) {
    assert.strictEqual(reason.indexOf('%'), -1);
    assert.strictEqual(reason.indexOf('概率'), -1);
    assert.strictEqual(reason.indexOf('正确率'), -1);
  });
});

test('知识主数据不可用时不会伪装成正常低优先级', function () {
  store['pkm_web_v1'] = '{bad main json';
  store['dailyQuizRecords'] = JSON.stringify({
    '2026-12-29': dayRecord([dayQuestion()], { q1: dayAnswer() })
  });
  const result = buildPriority();
  assert.strictEqual(result.candidates.length, 0);
  assert.strictEqual(result.diagnostics.notesAvailable, false);
  assert.strictEqual(result.diagnostics.complete, false);
  assert.ok(result.diagnostics.unavailableReason);
  assert.ok(result.diagnostics.evidence.totalEvents >= 1);
});

test('配置中的半衰期参数可调整', function () {
  seed({
    notes: [note('n_old')],
    records: [formal({ noteId: 'n_old', eventId: 'ev_old', questionId: 'q_old', createdAt: OLD_WRONG_AT })]
  });
  const defaultResult = buildPriority();
  const defaultCandidate = findCandidate(defaultResult, 'n_old');
  const configured = buildPriority({
    config: { evidence: { halfLifeDays: { formal_review: 1 } } }
  });
  const configuredCandidate = findCandidate(configured, 'n_old');
  assert.ok(defaultCandidate && configuredCandidate);
  assert.ok(configuredCandidate.weakness < defaultCandidate.weakness);
});

test('草稿知识不参与推荐', function () {
  seed({ notes: [note('n_draft', { status: 'draft' })] });
  const result = buildPriority();
  assert.strictEqual(result.candidates.length, 0);
  assert.ok(result.excluded.some(function (entry) { return entry.noteId === 'n_draft'; }));
});

test('缺少有效知识 ID 的知识不参与推荐', function () {
  seed({ notes: [note(undefined)] });
  const result = buildPriority();
  assert.strictEqual(result.candidates.length, 0);
  assert.ok(result.excluded.some(function (entry) { return entry.noteId === ''; }));
});

test('mastered 状态不能仅凭旧复习日期进入到期候选', function () {
  seed({ notes: [note('n_mastered_due', { reviewStatus: 'mastered', reviewDate: OVERDUE_REVIEW })] });
  const result = buildPriority();
  assert.strictEqual(findCandidate(result, 'n_mastered_due'), undefined);
  assert.ok(findNotRecommended(result, 'n_mastered_due'));
});

test('复习日期非法时不伪造到期时间', function () {
  seed({ notes: [note('n_bad_date', { reviewDate: 'not-a-date' })] });
  const result = buildPriority();
  const candidate = findCandidate(result, 'n_bad_date');
  assert.ok(candidate);
  assert.strictEqual(candidate.tier, 3);
  assert.strictEqual(candidate.evidenceSummary.review.reviewDateValid, false);
  assert.strictEqual(candidate.urgency, 0);
  assert.ok(hasReason(candidate, '复习日期缺失或无法识别'));
});

test('重练会话状态被区分，未回答 item 不计入', function () {
  seed({
    notes: [note('n1')],
    retry: {
      version: 1,
      sessions: {
        s1: retrySession('s1', 'in_progress', [retryItem({ itemId: 'i1', answer: retryAnswer({ eventId: 'ev_i' }) })]),
        s2: retrySession('s2', 'completed', [retryItem({ itemId: 'i2', answer: retryAnswer({ eventId: 'ev_c' }) })]),
        s3: retrySession('s3', 'abandoned', [retryItem({ itemId: 'i3', answer: retryAnswer({ eventId: 'ev_a' }) })]),
        s4: retrySession('s4', 'completed', [retryItem({ itemId: 'i4', answer: null })])
      }
    }
  });
  const result = buildPriority();
  const candidate = findCandidate(result, 'n1');
  assert.ok(candidate);
  assert.strictEqual(candidate.evidenceSummary.retrySessionStatusCounts.in_progress, 1);
  assert.strictEqual(candidate.evidenceSummary.retrySessionStatusCounts.completed, 1);
  assert.strictEqual(candidate.evidenceSummary.retrySessionStatusCounts.abandoned, 1);
  assert.strictEqual(candidate.evidenceSummary.retrySessionStatusCounts.unknown, 0);
  assert.strictEqual(candidate.evidenceSummary.sources.wrong_retry.wrongCount, 3);
});

test('置信度独立于作答正确与否', function () {
  seed({
    notes: [
      note('n_wrong', { reviewDate: OVERDUE_REVIEW }),
      note('n_correct', { reviewDate: OVERDUE_REVIEW })
    ],
    records: [
      formal({ noteId: 'n_wrong', eventId: 'ev_wrong', questionId: 'q_wrong', correct: false }),
      formal({ noteId: 'n_correct', eventId: 'ev_correct', questionId: 'q_correct', correct: true })
    ]
  });
  const result = buildPriority();
  const wrong = findCandidate(result, 'n_wrong');
  const correct = findCandidate(result, 'n_correct');
  assert.ok(wrong && correct);
  assert.ok(wrong.weakness > correct.weakness);
  assert.strictEqual(wrong.confidence, correct.confidence);
});

test('一次计算只构建一次 5A 索引且不逐知识读取存储', function () {
  seed({
    notes: [note('n_a'), note('n_b')],
    records: [formal({ noteId: 'n_a', eventId: 'ev_a', questionId: 'q_a' })]
  });
  const originalBuild = LE.buildFromSources;
  let buildCount = 0;
  reads.getItem = 0;
  LE.buildFromSources = function () {
    buildCount += 1;
    return originalBuild.apply(LE, arguments);
  };
  try {
    const result = buildPriority();
    assert.ok(result.candidates.length >= 1);
    assert.strictEqual(buildCount, 1);
    assert.strictEqual(reads.getItem, 3);
  } finally {
    LE.buildFromSources = originalBuild;
  }
});

console.log('\nLearning priority tests: ' + (total - failed) + ' passed, ' + failed + ' failed, ' + total + ' total');
process.exitCode = failed ? 1 : 0;
