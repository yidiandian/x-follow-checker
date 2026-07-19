// Result list search / filter dataset helpers

export const RESULT_SEARCH_COPY = {
  en: {
    placeholder: 'Search by name or @handle',
    empty: 'No matching users found.',
    emptyList: 'No users in this list.',
    clear: 'Clear search'
  },
  zh: {
    placeholder: '搜索用户名或账号',
    empty: '没有找到匹配的用户。',
    emptyList: '当前列表暂无用户。',
    clear: '清空搜索'
  },
  'zh-TW': {
    placeholder: '搜尋用戶名稱或帳號',
    empty: '沒有找到相符的使用者。',
    emptyList: '目前清單中沒有使用者。',
    clear: '清除搜尋'
  }
};

export const SEARCHABLE_FILTERS = new Set([
  'notFollowing',
  'trackedTargets',
  'pendingTargets',
  'cancelledTargets'
]);

export function isSearchableFilter(filter) {
  return SEARCHABLE_FILTERS.has(filter);
}

export function normalizeSearchText(value) {
  return String(value || '')
    .trim()
    .replace(/^[@\uFF20]+/, '')
    .toLowerCase();
}

export function getResultSearchCopy(lang) {
  return RESULT_SEARCH_COPY[lang] || RESULT_SEARCH_COPY.en;
}

export function getFilteredDatasetItems(currentDataset, searchValue) {
  const items = Array.isArray(currentDataset?.items) ? currentDataset.items : [];
  const query = normalizeSearchText(searchValue);
  if (!query) return items;

  return items.filter((item) => {
    const searchTerms = currentDataset.type === 'tracking'
      ? [
          item.displayName, item.name, item.screenName, item.username, item.handle,
          item.targetScreenName, item.targetUsername, item.note,
          item.targetKey ? String(item.targetKey).replace(/^screen:/i, '') : '',
          item.profileUrl, item.url
        ]
      : [
          item.name, item.displayName, item.screenName, item.username,
          item.handle, item.profileUrl, item.url
        ];
    return searchTerms.some((term) => normalizeSearchText(term).includes(query));
  });
}
