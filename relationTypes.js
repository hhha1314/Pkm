// 知识关系类型/来源/确认状态的统一代码定义（与云端 lib/relationTypes.js 保持一致）。
(function (global) {
  const RELATION_TYPES = [
    { value: 'causal', label: '因果关系' },
    { value: 'similarity', label: '相似关系' },
    { value: 'contrast', label: '对比关系' },
    { value: 'common_principle', label: '共同原理' },
    { value: 'composition', label: '组成与整体关系' },
    { value: 'application', label: '应用关系' },
    { value: 'dependency', label: '前置或依赖关系' },
    { value: 'other', label: '其他关系' }
  ];

  const RELATION_SOURCES = [
    { value: 'manual', label: '手动建立' },
    { value: 'ai', label: 'AI 提出' }
  ];

  const RELATION_STATUSES = [
    { value: 'confirmed', label: '已确认' },
    { value: 'pending', label: '待确认' },
    { value: 'rejected', label: '已拒绝' }
  ];

  const RELATION_TYPE_VALUES = RELATION_TYPES.map(function (item) { return item.value; });
  const RELATION_SOURCE_VALUES = RELATION_SOURCES.map(function (item) { return item.value; });
  const RELATION_STATUS_VALUES = RELATION_STATUSES.map(function (item) { return item.value; });
  const RELATION_TYPE_LABELS = RELATION_TYPES.reduce(function (map, item) {
    map[item.value] = item.label;
    return map;
  }, {});
  const RELATION_SOURCE_LABELS = RELATION_SOURCES.reduce(function (map, item) {
    map[item.value] = item.label;
    return map;
  }, {});
  const RELATION_STATUS_LABELS = RELATION_STATUSES.reduce(function (map, item) {
    map[item.value] = item.label;
    return map;
  }, {});

  const DEFAULT_RELATION_TYPE = 'other';
  const RELATION_DESCRIPTION_MAX = 1000;

  function isValidRelationType(value) {
    return RELATION_TYPE_VALUES.indexOf(value) > -1;
  }

  function isValidRelationSource(value) {
    return RELATION_SOURCE_VALUES.indexOf(value) > -1;
  }

  function isValidRelationStatus(value) {
    return RELATION_STATUS_VALUES.indexOf(value) > -1;
  }

  function relationTypeLabel(value) {
    return RELATION_TYPE_LABELS[value] || RELATION_TYPE_LABELS.other;
  }

  function relationSourceLabel(value) {
    return RELATION_SOURCE_LABELS[value] || RELATION_SOURCE_LABELS.manual;
  }

  function relationStatusLabel(value) {
    return RELATION_STATUS_LABELS[value] || RELATION_STATUS_LABELS.confirmed;
  }

  const api = {
    RELATION_TYPES: RELATION_TYPES,
    RELATION_SOURCES: RELATION_SOURCES,
    RELATION_STATUSES: RELATION_STATUSES,
    RELATION_TYPE_VALUES: RELATION_TYPE_VALUES,
    RELATION_SOURCE_VALUES: RELATION_SOURCE_VALUES,
    RELATION_STATUS_VALUES: RELATION_STATUS_VALUES,
    RELATION_TYPE_LABELS: RELATION_TYPE_LABELS,
    RELATION_SOURCE_LABELS: RELATION_SOURCE_LABELS,
    RELATION_STATUS_LABELS: RELATION_STATUS_LABELS,
    DEFAULT_RELATION_TYPE: DEFAULT_RELATION_TYPE,
    RELATION_DESCRIPTION_MAX: RELATION_DESCRIPTION_MAX,
    isValidRelationType: isValidRelationType,
    isValidRelationSource: isValidRelationSource,
    isValidRelationStatus: isValidRelationStatus,
    relationTypeLabel: relationTypeLabel,
    relationSourceLabel: relationSourceLabel,
    relationStatusLabel: relationStatusLabel
  };
  global.PKMRelationTypes = api;
  if (typeof globalThis !== 'undefined') globalThis.PKMRelationTypes = api;
  if (typeof module !== 'undefined' && module.exports) module.exports = api;
})(typeof window !== 'undefined' ? window : (typeof globalThis !== 'undefined' ? globalThis : this));
