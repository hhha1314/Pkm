// PKM 网页版 · 豆包主观问答训练文本生成（纯本地，不接 API、不唤起 App）
(function (global) {
  const DIMENSIONS = [
    { key: 'what', fullName: '知 · 是什么' },
    { key: 'why', fullName: '因 · 为什么' },
    { key: 'principle', fullName: '理 · 如何运行' },
    { key: 'relation', fullName: '联 · 与哪些知识有关' },
    { key: 'reflection', fullName: '证 · 局限与反例' },
    { key: 'application', fullName: '用 · 如何应用' },
    { key: 'thought', fullName: '思 · 我的总结' }
  ];

  const DOUBAO_RULES = [
    '你是一位私人知识教练。',
    '',
    '训练规则：',
    '1. 以提供的知识内容为主要考核依据。',
    '2. 以主观问答为主，不出选择题和判断题。',
    '3. 一次只问一个问题。',
    '4. 等待用户回答后再评价。',
    '5. 指出理解正确的部分和不足之处。',
    '6. 不要直接要求用户背诵整篇知识。',
    '7. 通过追问引导用户独立思考。',
    '8. 根据回答逐步深入。',
    '9. 训练结束后总结已掌握内容、薄弱环节及复习建议。',
    '',
    '按照七个维度训练：知、因、理、联、证、用、思。',
    '每个问题单独考核，不要求用户一次性完整复述七个维度。'
  ].join('\n');

  function hasBriefContent(brief) {
    if (!brief || typeof brief !== 'object') return false;
    const keys = DIMENSIONS.map(function (d) { return d.key; }).concat(['summary']);
    return keys.some(function (key) { return String(brief[key] || '').trim(); });
  }

  function buildDoubaoPrompt(mode, note) {
    const item = note || {};
    const lines = [DOUBAO_RULES, ''];
    if (mode === 'quick') {
      const brief = item.brief || {};
      lines.push('【精简知识】' + (item.title || '未命名知识'));
      DIMENSIONS.forEach(function (dimension) {
        lines.push(dimension.fullName + '：' + (String(brief[dimension.key] || '').trim() || '（未填写）'));
      });
      lines.push('一句话总结：' + (String(brief.summary || '').trim() || '（未填写）'));
    } else {
      lines.push('【知识】' + (item.title || '未命名知识'));
      const domain = typeof getDomain === 'function' ? getDomain(item.categoryId) : null;
      const domainName = item.domainName || (domain && domain.name) || '';
      lines.push('领域：' + domainName);
      const subName = item.subCategoryName || (typeof getCategoryLabel === 'function' && item.subCategoryId ? getCategoryLabel(item.subCategoryId) : '');
      const thirdName = item.thirdCategoryName || (typeof getCategoryLabel === 'function' && item.thirdCategoryId ? getCategoryLabel(item.thirdCategoryId) : '');
      if (subName) lines.push('分类：' + subName + (thirdName ? ' / ' + thirdName : ''));
      DIMENSIONS.forEach(function (dimension) {
        lines.push(dimension.fullName + '：' + (String(item[dimension.key] || '').trim() || '（未填写）'));
      });
      if (item.sourceText) {
        lines.push('');
        lines.push('【原文】');
        lines.push(item.sourceText);
      }
    }
    return lines.join('\n');
  }

  const api = { DIMENSIONS: DIMENSIONS, DOUBAO_RULES: DOUBAO_RULES, hasBriefContent: hasBriefContent, buildDoubaoPrompt: buildDoubaoPrompt };
  global.PKMDoubao = api;
  if (typeof globalThis !== 'undefined') globalThis.PKMDoubao = api;
  if (typeof window !== 'undefined' && window && window !== globalThis) window.PKMDoubao = api;
  if (typeof module !== 'undefined' && module.exports) module.exports = api;
})(typeof window !== 'undefined' ? window : (typeof globalThis !== 'undefined' ? globalThis : this));
