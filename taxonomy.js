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

// 七维知识模型：输入知识(知/因/理) → 沉淀认知(联/证) → 输出方法(用/思)
const DIMENSIONS = [
  { key: 'what', label: '知', name: '是什么', full: '知 · 是什么', hint: '概念、定义与边界', color: '#2563EB' },
  { key: 'why', label: '因', name: '为什么', full: '因 · 为什么', hint: '背景、动机与起因', color: '#0EA5E9' },
  { key: 'principle', label: '理', name: '如何运行', full: '理 · 如何运行', hint: '机制、规律与推导', color: '#8B5CF6' },
  { key: 'relation', label: '联', name: '与哪些知识有关', full: '联 · 与哪些知识有关', hint: '相近、相反与跨域连接', color: '#F59E0B' },
  { key: 'reflection', label: '证', name: '局限与反例', full: '证 · 局限与反例', hint: '证据、边界与反例', color: '#EF4444' },
  { key: 'application', label: '用', name: '如何应用', full: '用 · 如何应用', hint: '场景、步骤与行动', color: '#10B981' },
  { key: 'thought', label: '思', name: '我的总结', full: '思 · 我的总结', hint: '一句话总结与下一步', color: '#EC4899' }
];

// 出题优先级：优先延伸题（关联/局限/应用/总结），其次是什么/为什么/如何运行
const FIELD_PRIORITY = ['relation', 'reflection', 'application', 'thought', 'why', 'principle', 'what'];
const DIMENSION_KEYS = ['what', 'why', 'principle', 'relation', 'reflection', 'application', 'thought'];

// 复习排期（与微信版一致）：未掌握 1 天 / 需要巩固 7 天 / 已掌握 30 天
const RATING_DAYS = { unmastered: 1, needs_review: 7, mastered: 30 };
const REVIEW_STATUS = {
  unmastered: { label: '未掌握', color: '#EF4444', soft: '#FDECEC' },
  needs_review: { label: '需要巩固', color: '#F59E0B', soft: '#FFF5E5' },
  mastered: { label: '已掌握', color: '#10B981', soft: '#E8F8F1' }
};

const DEFAULT_DAILY_COUNT = 20;
const DAILY_COUNT_OPTIONS = [5, 10, 15, 20, 30, 50, 80, 100];

function getDomain(id) {
  return DOMAINS.find(d => d.id === id) || { id: '', name: '未分类', short: '未', color: '#94A3B8', softColor: '#F1F5F9' };
}

function getDomainLabel(id) {
  return getDomain(id).name;
}

function getReviewStatus(value) {
  return REVIEW_STATUS[value] || REVIEW_STATUS.unmastered;
}
