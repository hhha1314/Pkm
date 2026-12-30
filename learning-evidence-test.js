// learning-evidence-test.js —— 第五期 5A 只读学习证据索引测试
const fs = require('fs');
const path = require('path');
const vm = require('vm');
const assert = require('assert');

const store = {};
const writes = { setItem: 0, removeItem: 0 };
const localStorage = {
  getItem: function (key) {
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
  'globalThis.__TestBuildLearningEvidenceIndex = buildLearningEvidenceIndex;'
].join('\n;\n');
vm.runInNewContext(bundle, ctx, { filename: 'pkm-web-learning-evidence-bundle.js' });

const LE = ctx.__TestLearningEvidence;
const build = function (options) { return ctx.__TestBuildLearningEvidenceIndex(options); };

function resetStore() {
  Object.keys(store).forEach(function (key) { delete store[key]; });
  writes.setItem = 0;
  writes.removeItem = 0;
}

function note(id) {
  return {
    id: id,
    title: '知识 ' + id,
    categoryId: 'cognition',
    status: 'published',
    reviewStatus: 'unmastered',
    reviewDate: '2026-12-20',
    reviewCount: 1,
    createdAt: '2026-12-01T00:00:00.000Z',
    updatedAt: '2026-12-02T00:00:00.000Z',
    lastReviewedAt: '2026-12-20T00:00:00.000Z',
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
  };
}

function formal(overrides) {
  return Object.assign({
    id: 'qr_1',
    type: 'quiz_answer',
    eventId: 'ev_f1',
    noteId: 'n1',
    questionId: 'q1',
    field: 'what',
    correct: true,
    selectedKey: 'A',
    selectedText: '',
    answerKey: 'A',
    answerText: '',
    explanation: '',
    rating: 'good',
    nextReviewDate: '2026-12-30',
    wrongCount: 0,
    source: 'practice',
    createdAt: '2026-12-29T10:00:00.000Z'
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
    answeredAt: '2026-12-29T10:00:00.000Z'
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
    updatedAt: '2026-12-29T10:00:00.000Z'
  }, overrides || {});
}

function retryAnswer(overrides) {
  return Object.assign({
    eventId: 'ev_r1',
    answeredAt: '2026-12-29T10:05:00.000Z',
    selectedKey: 'A',
    selectedText: '正确选项',
    correct: true,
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
    startedAt: startedAt || '2026-12-29T10:02:00.000Z',
    completedAt: status === 'completed' ? '2026-12-29T10:10:00.000Z' : null,
    abandonedAt: status === 'abandoned' ? '2026-12-29T10:09:00.000Z' : null,
    updatedAt: '2026-12-29T10:10:00.000Z',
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

function mixedData() {
  return {
    notes: [note('n1')],
    records: [
      formal({ id: 'qr_f1', eventId: 'ev_f1', questionId: 'q1', correct: true }),
      formal({ id: 'qr_f2', eventId: 'ev_f2', questionId: 'q2', correct: false, createdAt: '2026-12-29T10:01:00.000Z' }),
      formal({
        id: 'qr_d_dup', eventId: 'ev_d1', questionId: 'q1', correct: false,
        source: 'daily_quiz', createdAt: '2026-12-29T10:00:05.000Z'
      })
    ],
    daily: {
      '2026-12-29': dayRecord([dayQuestion()], { q1: dayAnswer() })
    },
    retry: {
      version: 1,
      sessions: {
        s1: retrySession('s1', 'in_progress', [retryItem()])
      }
    }
  };
}

function indexOfEvent(result, eventId) {
  return result.events.find(function (event) { return event.eventId === eventId; });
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

test('仅正式记录：识别 formal_review，统一字段', function () {
  seed({ notes: [note('n1')], records: [formal()] });
  const result = build();
  assert.strictEqual(result.diagnostics.totalEvents, 1);
  const event = result.events[0];
  assert.strictEqual(event.eventId, 'ev_f1');
  assert.strictEqual(event.noteId, 'n1');
  assert.strictEqual(event.questionId, 'q1');
  assert.strictEqual(event.field, 'what');
  assert.strictEqual(event.source, 'formal_review');
  assert.strictEqual(event.correct, true);
  assert.strictEqual(event.timestamp, '2026-12-29T10:00:00.000Z');
  assert.strictEqual(event.timeReliable, true);
  assert.strictEqual(event.verificationStatus, 'ok');
  assert.strictEqual(event.reliability, 'high');
  assert.strictEqual(event.originalSource, 'practice');
  assert.strictEqual(event.originalSourceContainer, 'records');
  assert.strictEqual(result.byNoteId.n1.length, 1);
  assert.strictEqual(result.diagnostics.complete, true);
});

test('仅每日记录：识别 daily_quiz，按题目快照关联知识', function () {
  seed({
    notes: [note('n1')],
    daily: { '2026-12-29': dayRecord([dayQuestion()], { q1: dayAnswer() }) }
  });
  const result = build();
  assert.strictEqual(result.diagnostics.totalEvents, 1);
  const event = result.events[0];
  assert.strictEqual(event.source, 'daily_quiz');
  assert.strictEqual(event.noteId, 'n1');
  assert.strictEqual(event.questionId, 'q1');
  assert.strictEqual(event.correct, false);
  assert.strictEqual(event.timestamp, '2026-12-29T10:00:00.000Z');
  assert.strictEqual(event.timeReliable, true);
  assert.strictEqual(event.reliability, 'high');
  assert.strictEqual(event.originalSource, 'daily_quiz');
  assert.strictEqual(event.originalSourceContainer, 'dailyQuizRecords');
  assert.strictEqual(result.diagnostics.complete, true);
});

test('仅重练记录：识别 wrong_retry，并保留会话状态', function () {
  seed({
    notes: [note('n1')],
    retry: {
      version: 1,
      sessions: { s1: retrySession('s1', 'in_progress', [retryItem()]) }
    }
  });
  const result = build();
  assert.strictEqual(result.diagnostics.totalEvents, 1);
  const event = result.events[0];
  assert.strictEqual(event.source, 'wrong_retry');
  assert.strictEqual(event.sessionStatus, 'in_progress');
  assert.strictEqual(event.timestamp, '2026-12-29T10:05:00.000Z');
  assert.strictEqual(event.originalSource, 'wrong_retry');
  assert.strictEqual(event.originalSourceContainer, 'wrongBookRetrySessions');
  assert.strictEqual(event.verificationStatus, 'ok');
});

test('同一每日错误在 records 与 dailyQuizRecords 中按 eventId 合并', function () {
  seed({
    notes: [note('n1')],
    records: [formal({
      id: 'qr_d_dup', eventId: 'ev_d1', correct: false,
      source: 'daily_quiz', createdAt: '2026-12-29T10:00:05.000Z'
    })],
    daily: { '2026-12-29': dayRecord([dayQuestion()], { q1: dayAnswer() }) }
  });
  const result = build();
  assert.strictEqual(result.diagnostics.rawEvents, 2);
  assert.strictEqual(result.diagnostics.totalEvents, 1);
  assert.strictEqual(result.diagnostics.deduplicatedEvents, 1);
  const event = result.events[0];
  assert.strictEqual(event.source, 'daily_quiz');
  assert.strictEqual(event.correct, false);
  assert.strictEqual(event.timestamp, '2026-12-29T10:00:00.000Z');
  assert.strictEqual(event.originalSource, 'daily_quiz');
  assert.strictEqual(event.originalSourceContainer, 'records+dailyQuizRecords');
  assert.strictEqual(event.originalSources.length, 2);
  assert.strictEqual(result.diagnostics.sourceCounts.daily_quiz, 1);
  assert.strictEqual(result.diagnostics.rawSourceCounts.daily_quiz, 2);
});

test('同一 eventId 的重复正式记录合并，来源可追踪', function () {
  seed({
    notes: [note('n1')],
    records: [
      formal({ id: 'qr_a', eventId: 'ev_f1', correct: true }),
      formal({ id: 'qr_b', eventId: 'ev_f1', correct: true })
    ]
  });
  const result = build();
  assert.strictEqual(result.diagnostics.rawEvents, 2);
  assert.strictEqual(result.diagnostics.totalEvents, 1);
  assert.strictEqual(result.events[0].originalSources.length, 2);
  assert.strictEqual(result.events[0].correct, true);
  assert.strictEqual(result.events[0].verificationStatus, 'ok');
});

test('同一 eventId 结果冲突时标记待核验，不任选一份', function () {
  seed({
    notes: [note('n1')],
    records: [
      formal({ id: 'qr_a', eventId: 'ev_f1', correct: true }),
      formal({ id: 'qr_b', eventId: 'ev_f1', correct: false })
    ]
  });
  const result = build();
  const event = result.events[0];
  assert.strictEqual(result.diagnostics.totalEvents, 1);
  assert.strictEqual(event.correct, null);
  assert.ok(event.conflicts.indexOf('correct-conflict') >= 0);
  assert.strictEqual(event.verificationStatus, 'pending_verification');
  assert.strictEqual(event.reliability, 'low');
  assert.strictEqual(result.diagnostics.conflictedEvents, 1);
});

test('相同题目但不同 eventId 不合并', function () {
  seed({
    notes: [note('n1')],
    records: [
      formal({ id: 'qr_a', eventId: 'ev_f1' }),
      formal({ id: 'qr_b', eventId: 'ev_f2' })
    ]
  });
  const result = build();
  assert.strictEqual(result.diagnostics.totalEvents, 2);
  assert.strictEqual(
    JSON.stringify(result.events.map(function (event) { return event.eventId; }).sort()),
    JSON.stringify(['ev_f1', 'ev_f2'])
  );
  assert.strictEqual(result.diagnostics.deduplicatedEvents, 0);
});

test('无 eventId 的历史记录保留为独立 legacy 事件，不按题目和日期推断合并', function () {
  seed({
    notes: [note('n1')],
    records: [
      formal({ id: 'qr_l1', eventId: undefined, correct: true }),
      formal({ id: 'qr_l2', eventId: undefined, correct: false })
    ]
  });
  const result = build();
  assert.strictEqual(result.diagnostics.totalEvents, 2);
  assert.strictEqual(result.diagnostics.legacyEvents, 2);
  result.events.forEach(function (event) {
    assert.strictEqual(event.hasEventId, false);
    assert.strictEqual(event.legacy, true);
    assert.strictEqual(event.reliability, 'low');
    assert.strictEqual(event.verificationStatus, 'legacy');
  });
  assert.notStrictEqual(result.events[0].eventId, result.events[1].eventId);
});

test('正式记录缺 createdAt 时不用 note 的时间字段伪造时间', function () {
  seed({
    notes: [note('n1')],
    records: [formal({ createdAt: undefined })]
  });
  const result = build();
  const event = result.events[0];
  assert.strictEqual(event.timestamp, null);
  assert.strictEqual(event.timeReliable, false);
  assert.strictEqual(event.rawTimestamp, '');
  assert.ok(event.issues.indexOf('time-missing') >= 0);
  assert.strictEqual(event.reliability, 'medium');
  assert.strictEqual(result.diagnostics.unreliableTimeEvents, 1);
});

test('answeredAt 异常时保留事件但时间为 null', function () {
  seed({
    notes: [note('n1')],
    daily: { '2026-12-29': dayRecord([dayQuestion()], { q1: dayAnswer({ answeredAt: '2026-12-29' }) }) }
  });
  const result = build();
  const event = result.events[0];
  assert.strictEqual(result.diagnostics.totalEvents, 1);
  assert.strictEqual(event.timestamp, null);
  assert.strictEqual(event.timeReliable, false);
  assert.ok(event.issues.indexOf('time-invalid') >= 0);
  assert.strictEqual(event.reliability, 'medium');
  assert.strictEqual(result.diagnostics.unreliableTimeEvents, 1);
});

test('缺 noteId 时保留事件并标记无法识别，不猜测归属', function () {
  seed({ notes: [note('n1')], records: [formal({ noteId: undefined })] });
  const result = build();
  const event = result.events[0];
  assert.strictEqual(result.diagnostics.totalEvents, 1);
  assert.strictEqual(event.noteId, '');
  assert.strictEqual(event.verificationStatus, 'unidentified');
  assert.strictEqual(event.reliability, 'low');
  assert.ok(event.issues.indexOf('missing-note-id') >= 0);
  assert.strictEqual(result.byNoteId[''], undefined);
  assert.strictEqual(result.diagnostics.invalidEvents, 1);
  assert.strictEqual(result.diagnostics.unidentifiedEvents, 1);
});

test('缺 questionId 时保留事件并标记无法识别', function () {
  seed({ notes: [note('n1')], records: [formal({ questionId: undefined })] });
  const result = build();
  const event = result.events[0];
  assert.strictEqual(event.questionId, '');
  assert.strictEqual(event.verificationStatus, 'unidentified');
  assert.ok(event.issues.indexOf('missing-question-id') >= 0);
  assert.strictEqual(result.diagnostics.invalidEvents, 1);
  assert.strictEqual(result.diagnostics.unidentifiedEvents, 1);
});

test('知识已删除时保留为孤立事件，不改分配给其他知识', function () {
  seed({ notes: [note('n1')], records: [formal({ noteId: 'n_deleted' })] });
  const result = build();
  const event = result.events[0];
  assert.strictEqual(result.diagnostics.totalEvents, 1);
  assert.strictEqual(event.noteId, 'n_deleted');
  assert.strictEqual(event.noteExists, false);
  assert.strictEqual(event.orphaned, true);
  assert.strictEqual(event.verificationStatus, 'orphaned');
  assert.strictEqual(event.reliability, 'low');
  assert.strictEqual(result.byNoteId.n_deleted.length, 1);
  assert.strictEqual(result.byNoteId.n1, undefined);
  assert.strictEqual(result.diagnostics.orphanedEvents, 1);
});

test('noteId 重映射信息与待核验标记被保留', function () {
  seed({
    notes: [note('n_new')],
    records: [formal({
      noteId: 'n_new',
      noteIdOriginal: 'n_old',
      noteIdRemapPending: true
    })]
  });
  const result = build();
  const event = result.events[0];
  assert.strictEqual(event.noteId, 'n_new');
  assert.strictEqual(event.noteIdOriginal, 'n_old');
  assert.strictEqual(event.noteIdRemapped, true);
  assert.strictEqual(event.noteIdRemapPending, true);
  assert.ok(event.issues.indexOf('note-id-remap-pending') >= 0);
  assert.strictEqual(event.verificationStatus, 'pending_verification');
  assert.strictEqual(event.reliability, 'low');
  assert.strictEqual(event.orphaned, false);
});

test('题目快照 id 不匹配时不借用其 noteId 或 field', function () {
  seed({
    notes: [note('n1'), note('n_other')],
    records: [formal({
      noteId: undefined,
      questionId: 'q1',
      field: undefined,
      questionSnapshot: { id: 'q_other', noteId: 'n_other', field: 'what' }
    })]
  });
  const result = build();
  const event = result.events[0];
  assert.strictEqual(event.noteId, '');
  assert.strictEqual(event.field, '');
  assert.strictEqual(event.verificationStatus, 'unidentified');
  assert.ok(event.contextIssues.indexOf('question-snapshot-mismatch') >= 0);
  assert.strictEqual(result.byNoteId.n_other, undefined);
});

test('正式复习与错题重练来源明确区分', function () {
  seed({
    notes: [note('n1')],
    records: [formal()],
    retry: {
      version: 1,
      sessions: { s1: retrySession('s1', 'completed', [retryItem({ answer: retryAnswer({ eventId: 'ev_r2' }) })]) }
    }
  });
  const result = build();
  assert.strictEqual(result.diagnostics.totalEvents, 2);
  const formalEvent = indexOfEvent(result, 'ev_f1');
  const retryEvent = indexOfEvent(result, 'ev_r2');
  assert.strictEqual(formalEvent.source, 'formal_review');
  assert.strictEqual(retryEvent.source, 'wrong_retry');
  assert.strictEqual(result.diagnostics.sourceCounts.formal_review, 1);
  assert.strictEqual(result.diagnostics.sourceCounts.wrong_retry, 1);
});

test('in_progress 重练会话中已答项仍可读取', function () {
  seed({
    notes: [note('n1')],
    retry: {
      version: 1,
      sessions: { s1: retrySession('s1', 'in_progress', [retryItem()]) }
    }
  });
  const result = build();
  const event = result.events[0];
  assert.strictEqual(result.diagnostics.totalEvents, 1);
  assert.strictEqual(event.source, 'wrong_retry');
  assert.strictEqual(event.sessionStatus, 'in_progress');
  assert.strictEqual(event.eventId, 'ev_r1');
});

test('abandoned 重练会话中已答项仍可读取', function () {
  seed({
    notes: [note('n1')],
    retry: {
      version: 1,
      sessions: { s1: retrySession('s1', 'abandoned', [retryItem()]) }
    }
  });
  const result = build();
  const event = result.events[0];
  assert.strictEqual(result.diagnostics.totalEvents, 1);
  assert.strictEqual(event.sessionStatus, 'abandoned');
  assert.strictEqual(event.source, 'wrong_retry');
});

test('未回答的重练 item 不生成事件', function () {
  seed({
    notes: [note('n1')],
    retry: {
      version: 1,
      sessions: { s1: retrySession('s1', 'completed', [retryItem({ answer: null })]) }
    }
  });
  const result = build();
  assert.strictEqual(result.diagnostics.totalEvents, 0);
  assert.strictEqual(result.diagnostics.rawEvents, 0);
  assert.strictEqual(result.diagnostics.complete, true);
});

test('同一存储状态重复调用结果一致', function () {
  seed(mixedData());
  const first = build();
  const second = build();
  assert.strictEqual(JSON.stringify(first), JSON.stringify(second));
});

test('传入对象不被修改', function () {
  seed(mixedData());
  const main = JSON.parse(store['pkm_web_v1']);
  const daily = JSON.parse(store['dailyQuizRecords']);
  const retry = JSON.parse(store['wrongBookRetrySessions']);
  const beforeMain = JSON.stringify(main);
  const beforeDaily = JSON.stringify(daily);
  const beforeRetry = JSON.stringify(retry);

  LE.collectFormalReviewEvents(main.records);
  LE.collectDailyQuizEvents(daily);
  LE.collectWrongRetryEvents(retry);
  assert.strictEqual(JSON.stringify(main), beforeMain);
  assert.strictEqual(JSON.stringify(daily), beforeDaily);
  assert.strictEqual(JSON.stringify(retry), beforeRetry);

  const state = LE.readSources();
  const beforeState = JSON.stringify(state);
  LE.buildFromSources(state);
  assert.strictEqual(JSON.stringify(state), beforeState);
});

test('构建前后 localStorage 完全一致且不调用写入接口', function () {
  seed(mixedData());
  writes.setItem = 0;
  writes.removeItem = 0;
  const before = JSON.stringify(store);
  build();
  assert.strictEqual(JSON.stringify(store), before);
  assert.strictEqual(writes.setItem, 0);
  assert.strictEqual(writes.removeItem, 0);
});

test('主 JSON 损坏时不当作空历史，保留错误状态且不自动重置', function () {
  store['pkm_web_v1'] = '{bad main json';
  store['dailyQuizRecords'] = JSON.stringify({
    '2026-12-29': dayRecord([dayQuestion()], { q1: dayAnswer() })
  });
  writes.setItem = 0;
  writes.removeItem = 0;
  const before = JSON.stringify(store);
  const result = build();
  assert.strictEqual(result.diagnostics.sourceStatus.main.ok, false);
  assert.strictEqual(result.diagnostics.notesAvailable, false);
  assert.strictEqual(result.diagnostics.complete, false);
  assert.ok(result.diagnostics.readErrors.some(function (item) { return item.source === 'main'; }));
  assert.strictEqual(result.diagnostics.totalEvents, 1);
  const event = result.events[0];
  assert.strictEqual(event.source, 'daily_quiz');
  assert.strictEqual(event.noteState, 'unknown');
  assert.strictEqual(event.orphaned, false);
  assert.strictEqual(event.verificationStatus, 'pending_verification');
  assert.strictEqual(JSON.stringify(store), before);
  assert.strictEqual(writes.setItem, 0);
  assert.strictEqual(writes.removeItem, 0);
});

test('每日或重练 JSON 损坏时保留错误状态，并继续读取其他来源', function () {
  seed({ notes: [note('n1')], records: [formal()] });
  store['dailyQuizRecords'] = '{bad daily json';
  store['wrongBookRetrySessions'] = '{bad retry json';
  writes.setItem = 0;
  writes.removeItem = 0;
  const before = JSON.stringify(store);
  const result = build();
  assert.strictEqual(result.diagnostics.sourceStatus.dailyQuiz.ok, false);
  assert.strictEqual(result.diagnostics.sourceStatus.wrongRetry.ok, false);
  assert.strictEqual(result.diagnostics.totalEvents, 1);
  assert.strictEqual(result.events[0].eventId, 'ev_f1');
  assert.strictEqual(result.diagnostics.complete, false);
  assert.ok(result.diagnostics.readErrors.some(function (item) { return item.source === 'dailyQuiz'; }));
  assert.ok(result.diagnostics.readErrors.some(function (item) { return item.source === 'wrongRetry'; }));
  assert.strictEqual(JSON.stringify(store), before);
  assert.strictEqual(writes.setItem, 0);
  assert.strictEqual(writes.removeItem, 0);
});

test('旧字段缺失时不崩溃，保留可识别部分', function () {
  seed({
    notes: [note('n1')],
    records: [formal({
      questionId: undefined,
      noteId: undefined,
      field: undefined,
      createdAt: undefined
    })]
  });
  const result = build();
  assert.strictEqual(result.diagnostics.totalEvents, 1);
  const event = result.events[0];
  assert.strictEqual(event.verificationStatus, 'unidentified');
  assert.ok(event.issues.indexOf('missing-question-id') >= 0);
  assert.ok(event.issues.indexOf('missing-note-id') >= 0);
  assert.ok(event.issues.indexOf('missing-field') >= 0);
  assert.ok(event.issues.indexOf('time-missing') >= 0);
});

test('正确与错误答案被规范化为布尔值', function () {
  seed({
    notes: [note('n1')],
    records: [
      formal({ eventId: 'ev_true', correct: true }),
      formal({ eventId: 'ev_false', correct: false, createdAt: '2026-12-29T10:01:00.000Z' })
    ]
  });
  const result = build();
  assert.strictEqual(indexOfEvent(result, 'ev_true').correct, true);
  assert.strictEqual(indexOfEvent(result, 'ev_false').correct, false);
  assert.strictEqual(result.diagnostics.sourceCounts.formal_review, 2);
});

test('诊断统计与原始来源、去重数量一致', function () {
  seed(mixedData());
  const result = build();
  const d = result.diagnostics;
  assert.strictEqual(d.rawEvents, 5);
  assert.strictEqual(d.totalEvents, 4);
  assert.strictEqual(d.deduplicatedEvents, 1);
  assert.strictEqual(d.sourceCounts.formal_review, 2);
  assert.strictEqual(d.sourceCounts.daily_quiz, 1);
  assert.strictEqual(d.sourceCounts.wrong_retry, 1);
  assert.strictEqual(d.sourceCounts.unknown, 0);
  assert.strictEqual(d.rawSourceCounts.formal_review, 2);
  assert.strictEqual(d.rawSourceCounts.daily_quiz, 2);
  assert.strictEqual(d.rawSourceCounts.wrong_retry, 1);
  assert.strictEqual(d.rawSourceCounts.unknown, 0);
  assert.strictEqual(d.legacyEvents, 0);
  assert.strictEqual(d.unreliableTimeEvents, 0);
  assert.strictEqual(d.conflictedEvents, 0);
  assert.strictEqual(d.orphanedEvents, 0);
  assert.strictEqual(d.invalidEvents, 0);
  assert.strictEqual(d.unidentifiedEvents, 0);
  assert.strictEqual(Object.keys(result.byNoteId).length, 1);
  assert.strictEqual(result.byNoteId.n1.length, 4);
  assert.strictEqual(d.totalEvents + d.deduplicatedEvents, d.rawEvents);
  assert.strictEqual(
    d.sourceCounts.formal_review + d.sourceCounts.daily_quiz + d.sourceCounts.wrong_retry + d.sourceCounts.unknown,
    d.totalEvents
  );
  assert.strictEqual(
    d.rawSourceCounts.formal_review + d.rawSourceCounts.daily_quiz + d.rawSourceCounts.wrong_retry + d.rawSourceCounts.unknown,
    d.rawEvents
  );
  assert.strictEqual(d.complete, true);
});

test('同一 eventId 的可靠时间冲突时时间为空并标记待核验', function () {
  seed({
    notes: [note('n1')],
    records: [
      formal({ id: 'qr_a', eventId: 'ev_f1', createdAt: '2026-12-29T10:00:00.000Z' }),
      formal({ id: 'qr_b', eventId: 'ev_f1', createdAt: '2026-12-29T10:00:01.000Z' })
    ]
  });
  const result = build();
  const event = result.events[0];
  assert.strictEqual(result.diagnostics.totalEvents, 1);
  assert.strictEqual(event.timestamp, null);
  assert.strictEqual(event.timeReliable, false);
  assert.ok(event.conflicts.indexOf('time-conflict') >= 0);
  assert.strictEqual(event.verificationStatus, 'pending_verification');
  assert.strictEqual(result.diagnostics.conflictedEvents, 1);
  assert.strictEqual(result.diagnostics.unreliableTimeEvents, 1);
});

test('同一 eventId 跨来源冲突时源类型待核验', function () {
  seed({
    notes: [note('n1')],
    records: [formal({ eventId: 'ev_x', source: 'practice', correct: true })],
    daily: {
      '2026-12-29': dayRecord([dayQuestion()], {
        q1: dayAnswer({ eventId: 'ev_x', correct: true, answeredAt: '2026-12-29T10:00:00.000Z' })
      })
    }
  });
  const result = build();
  const event = result.events[0];
  assert.strictEqual(result.diagnostics.totalEvents, 1);
  assert.strictEqual(event.source, 'unknown');
  assert.strictEqual(event.verificationStatus, 'pending_verification');
  assert.ok(event.conflicts.indexOf('source-conflict') >= 0);
  assert.strictEqual(result.diagnostics.sourceCounts.unknown, 1);
  assert.strictEqual(event.originalSource, 'practice|daily_quiz');
  assert.strictEqual(event.originalSourceContainer, 'records+dailyQuizRecords');
});

test('无 eventId 的每日回答也作为 legacy 事件保留', function () {
  seed({
    notes: [note('n1')],
    daily: {
      '2026-12-29': dayRecord([dayQuestion()], { q1: dayAnswer({ eventId: undefined }) })
    }
  });
  const result = build();
  const event = result.events[0];
  assert.strictEqual(result.diagnostics.totalEvents, 1);
  assert.strictEqual(event.hasEventId, false);
  assert.strictEqual(event.legacy, true);
  assert.strictEqual(event.verificationStatus, 'legacy');
  assert.strictEqual(event.reliability, 'low');
  assert.ok(event.eventId.indexOf('legacy:daily:') === 0);
});

test('主数据缺 notes 字段时报告不完整，不把事件误判为孤立', function () {
  store['pkm_web_v1'] = JSON.stringify({
    version: 1,
    records: [formal()]
  });
  const result = build();
  const event = result.events[0];
  assert.strictEqual(result.diagnostics.notesAvailable, false);
  assert.strictEqual(result.diagnostics.complete, false);
  assert.strictEqual(event.noteState, 'unknown');
  assert.strictEqual(event.orphaned, false);
  assert.strictEqual(event.verificationStatus, 'pending_verification');
  assert.ok(event.issues.indexOf('notes-unavailable') >= 0);
});

test('缺失 source 的 records 事件归为 unknown，不猜成正式复习', function () {
  seed({
    notes: [note('n1')],
    records: [formal({ eventId: undefined, source: undefined })]
  });
  const result = build();
  const event = result.events[0];
  assert.strictEqual(event.source, 'unknown');
  assert.strictEqual(event.verificationStatus, 'pending_verification');
  assert.strictEqual(event.reliability, 'low');
  assert.strictEqual(result.diagnostics.sourceCounts.unknown, 1);
});

test('完全没有本地数据时返回空索引且不写入', function () {
  writes.setItem = 0;
  writes.removeItem = 0;
  const result = build();
  assert.strictEqual(result.diagnostics.totalEvents, 0);
  assert.strictEqual(result.diagnostics.rawEvents, 0);
  assert.strictEqual(result.diagnostics.complete, true);
  assert.strictEqual(result.diagnostics.sourceStatus.main.present, false);
  assert.strictEqual(writes.setItem, 0);
  assert.strictEqual(writes.removeItem, 0);
});

console.log('\nLearning evidence tests: ' + (total - failed) + ' passed, ' + failed + ' failed, ' + total + ' total');
process.exitCode = failed ? 1 : 0;
