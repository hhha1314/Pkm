// PKM 网页版 - 固定知识领域与七维模型（纯前端，无后端）
const DOMAINS = [
  { id: 'cosmos', name: '宇宙与世界', short: '宇', color: '#3B82F6', softColor: '#EAF2FF', desc: '理解世界如何运行' },
  { id: 'life', name: '生命与人类', short: '生', color: '#10B981', softColor: '#E8F8F1', desc: '认识身体、心智与演化' },
  { id: 'cognition', name: '认知与思维', short: '知', color: '#8B5CF6', softColor: '#F1EBFF', desc: '升级理解与思考方式' },
  { id: 'society', name: '社会与人性', short: '社', color: '#F59E0B', softColor: '#FFF5E5', desc: '理解人与人的关系' },
  { id: 'economy', name: '经济与资源', short: '经', color: '#06B6D4', softColor: '#E7F9FD', desc: '理解资源如何流动' },
  { id: 'decision', name: '决策与方法', short: '决', color: '#EF4444', softColor: '#FDECEC', desc: '做出更好选择' },
  { id: 'value', name: '价值与人生', short: '值', color: '#EC4899', softColor: '#FDEBF4', desc: '定义意义与方向' },
  { id: 'creation', name: '专业与创造', short: '创', color: '#6366F1', softColor: '#EEF0FE', desc: '产出作品与成果' }
];

// 七维分组：输入知识 / 沉淀认知 / 输出方法
const DIMENSION_GROUPS = [
  { key: 'input', label: '输入知识', desc: '先把事实和原理写清楚', keys: ['what', 'why', 'principle'] },
  { key: 'settle', label: '沉淀认知', desc: '把新知识放进自己的网络', keys: ['relation', 'reflection'] },
  { key: 'output', label: '输出方法', desc: '转成能执行、能复用的方法', keys: ['application', 'thought'] }
];

// 七维知识模型
const DIMENSIONS = [
  { key: 'what', label: '知', name: '是什么', full: '知 · 是什么', group: 'input', hint: '概念、定义与边界', color: '#2563EB', softColor: '#EAF2FF', placeholder: '用自己的话写清楚：它是什么？关键定义、范围、容易混淆的概念……' },
  { key: 'why', label: '因', name: '为什么', full: '因 · 为什么', group: 'input', hint: '背景、动机与起因', color: '#0EA5E9', softColor: '#E7F6FD', placeholder: '它为什么存在？由什么背景、需求或问题催生？……' },
  { key: 'principle', label: '理', name: '如何运行', full: '理 · 如何运行', group: 'input', hint: '机制、规律与推导', color: '#8B5CF6', softColor: '#F1EBFF', placeholder: '底层机制是什么？有哪些规律、模型或因果链？……' },
  { key: 'relation', label: '联', name: '与哪些知识有关', full: '联 · 与哪些知识有关', group: 'settle', hint: '相近、相反与跨域连接', color: '#F59E0B', softColor: '#FFF5E5', placeholder: '它和哪些知识相关、相似或相反？可以连接到哪些领域？……' },
  { key: 'reflection', label: '证', name: '局限与反例', full: '证 · 局限与反例', group: 'settle', hint: '证据、边界与反例', color: '#EF4444', softColor: '#FDECEC', placeholder: '有哪些证据？在什么条件下不成立？有什么反例和局限？……' },
  { key: 'application', label: '用', name: '如何应用', full: '用 · 如何应用', group: 'output', hint: '场景、步骤与行动', color: '#10B981', softColor: '#E8F8F1', placeholder: '在什么场景下使用？具体怎么做？有什么可执行的步骤？……' },
  { key: 'thought', label: '思', name: '我的总结', full: '思 · 我的总结', group: 'output', hint: '一句话总结与下一步', color: '#EC4899', softColor: '#FDEBF4', placeholder: '用一句话概括这条知识，写下它对你真正意味着什么，以及下一步要做什么……' }
];

const DIMENSION_KEYS = ['what', 'why', 'principle', 'relation', 'reflection', 'application', 'thought'];
const FIELD_PRIORITY = ['relation', 'reflection', 'application', 'thought', 'why', 'principle', 'what'];

const RATING_DAYS = { unmastered: 1, needs_review: 7, mastered: 30 };
const REVIEW_STATUS = {
  unmastered: { value: 'unmastered', label: '未掌握', color: '#EF4444', softColor: '#FDECEC' },
  needs_review: { value: 'needs_review', label: '需要巩固', color: '#F59E0B', softColor: '#FFF5E5' },
  mastered: { value: 'mastered', label: '已掌握', color: '#10B981', softColor: '#E8F8F1' }
};

const DEFAULT_DAILY_COUNT = 20;
const DAILY_COUNT_OPTIONS = [5, 10, 15, 20, 30, 50, 80, 100];
// 独立每日选择题上限；正式每日任务仍使用 DEFAULT_DAILY_COUNT。
const DAILY_QUIZ_LIMIT = 10;

const SORTS = [
  { value: 'newest', label: '最新添加' },
  { value: 'oldest', label: '最早添加' },
  { value: 'updated', label: '最近更新' }
];

function getDomain(id) {
  return DOMAINS.find(d => d.id === id) || { id: '', name: '未分类', short: '未', color: '#94A3B8', softColor: '#F1F5F9', desc: '' };
}

function getDomainLabel(id) {
  return getDomain(id).name;
}

function getReviewStatus(value) {
  return REVIEW_STATUS[value] || REVIEW_STATUS.unmastered;
}
