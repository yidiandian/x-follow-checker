import { normalizeUsername, setInputValue, updateInputClearState } from './input-utils.js';
import { escapeHtml } from './formatters.js';

export function createHistoryController(context = {}) {
  let recentUsernames = [];
  let selectedIndex = -1;

  const getElements = () => context.elements || {};
  const getStorage = () => context.storage;
  const t = (...args) => context.t ? context.t(...args) : String(args[0] || '');

  function getRecentUsernames() {
    return context.getRecentUsernames?.() || recentUsernames;
  }

  function setRecentUsernames(usernames) {
    recentUsernames = Array.isArray(usernames) ? usernames.slice() : [];
    context.setRecentUsernames?.(recentUsernames);
  }

  function getSelectedIndex() {
    return context.getSelectedIndex?.() ?? selectedIndex;
  }

  function setSelectedIndex(index) {
    selectedIndex = Number.isInteger(index) ? index : -1;
    context.setSelectedIndex?.(selectedIndex);
  }

  function setScreenNameValue(value, options = {}) {
    const elements = getElements();
    if (!elements.screenNameInput) return;
    setInputValue(elements.screenNameInput, value, options);
    updateInputClearState(elements.inputGroup, elements.screenNameInput);
  }

  function resetViewForUsernameChange() {
    context.setCurrentResults?.(null);
    context.clearResultSearchValues?.();
    context.syncResultsSearchState?.();

    if (context.getCurrentFilter?.() !== 'all') {
      context.setFilter?.('all');
    }

    const scrollHost = context.getScrollHost?.();
    if (scrollHost) {
      scrollHost.scrollTop = 0;
    }
  }

  function handleUsernameInputChange(normalizedUsername) {
    if (normalizedUsername === context.getLastInputUsername?.()) {
      return;
    }

    context.setLastInputUsername?.(normalizedUsername);
    resetViewForUsernameChange();
  }

  async function loadRecentUsernames() {
    const storage = getStorage();
    if (!storage) return [];

    const elements = getElements();
    setRecentUsernames(await storage.getRecentUsernames());

    if (!elements.screenNameInput?.value) {
      const lastSelected = await storage.getLastSelectedUsername();

      if (lastSelected) {
        setScreenNameValue(lastSelected);
      } else if (getRecentUsernames().length > 0) {
        setScreenNameValue(getRecentUsernames()[0]);
      }
    }

    if (elements.inputGroup && elements.screenNameInput) {
      updateInputClearState(elements.inputGroup, elements.screenNameInput);
    }

    return getRecentUsernames();
  }

  function filterRecentUsernames(filterText = '') {
    if (!filterText) return getRecentUsernames();

    const query = String(filterText).toLowerCase().replace('@', '');
    return getRecentUsernames().filter((username) => String(username).toLowerCase().startsWith(query));
  }

  function hideRecentDropdown() {
    const elements = getElements();
    elements.recentDropdown?.classList.add('hidden');
    setSelectedIndex(-1);
  }

  function renderRecentList(usernames) {
    const elements = getElements();
    if (!elements.recentList) return;

    elements.recentList.innerHTML = usernames.map((username) => `
      <div class="recent-item" data-username="${escapeHtml(username)}">
        <span class="recent-item-text">${escapeHtml(username)}</span>
        <button class="recent-item-delete" data-username="${escapeHtml(username)}" title="Delete">×</button>
      </div>
    `).join('');

    elements.recentList.querySelectorAll('.recent-item').forEach((item) => {
      item.addEventListener('click', (event) => {
        if (event.target?.classList?.contains('recent-item-delete')) return;

        const selectedUsername = item.dataset.username;
        setScreenNameValue(selectedUsername);
        hideRecentDropdown();
        handleUsernameInputChange(normalizeUsername(selectedUsername));
        getStorage()?.setLastSelectedUsername?.(selectedUsername);
        context.showResultsIfCached?.(selectedUsername);
        context.schedulePopupStateSave?.();
      });
    });

    elements.recentList.querySelectorAll('.recent-item-delete').forEach((button) => {
      button.addEventListener('click', async (event) => {
        event.stopPropagation();

        const usernameToDelete = button.dataset.username;
        const confirmed = globalThis.confirm?.(t('confirmDeleteUsername', { username: usernameToDelete })) ?? true;
        if (!confirmed) return;

        const updatedList = await getStorage()?.deleteUsername?.(usernameToDelete);
        setRecentUsernames(Array.isArray(updatedList) ? updatedList : []);

        const currentInput = String(elements.screenNameInput?.value || '').trim().toLowerCase();
        if (currentInput === String(usernameToDelete).toLowerCase()) {
          setScreenNameValue('');
          context.setCurrentResults?.(null);
          context.hideAllSections?.();
          context.showSection?.(elements.emptyState);
        }

        if (getRecentUsernames().length === 0) {
          hideRecentDropdown();
        } else {
          renderRecentList(filterRecentUsernames(elements.screenNameInput?.value || ''));
        }
      });
    });
  }

  function showRecentDropdown(filterText = '') {
    const elements = getElements();
    if (!elements.recentDropdown || !elements.recentList || getRecentUsernames().length === 0) {
      return;
    }

    const filtered = filterRecentUsernames(filterText);
    if (filtered.length === 0) {
      hideRecentDropdown();
      return;
    }

    setSelectedIndex(-1);
    renderRecentList(filtered);
    elements.recentDropdown.classList.remove('hidden');
  }

  function navigateRecentList(direction) {
    const elements = getElements();
    const items = elements.recentList?.querySelectorAll('.recent-item') || [];
    if (items.length === 0) return;

    items.forEach((item) => item.classList.remove('selected'));

    let nextIndex = getSelectedIndex() + direction;
    if (nextIndex < 0) nextIndex = items.length - 1;
    if (nextIndex >= items.length) nextIndex = 0;
    setSelectedIndex(nextIndex);

    items[getSelectedIndex()].classList.add('selected');
    items[getSelectedIndex()].scrollIntoView({ block: 'nearest' });
  }

  function selectCurrentItem() {
    const elements = getElements();
    const items = elements.recentList?.querySelectorAll('.recent-item') || [];

    if (getSelectedIndex() >= 0 && getSelectedIndex() < items.length) {
      const username = items[getSelectedIndex()].dataset.username;
      setScreenNameValue(username);
      hideRecentDropdown();
      handleUsernameInputChange(normalizeUsername(username));
      getStorage()?.setLastSelectedUsername?.(username);
      context.showResultsIfCached?.(username);
      context.schedulePopupStateSave?.();
    }
  }

  return {
    getRecentUsernames,
    setRecentUsernames,
    getSelectedIndex,
    setSelectedIndex,
    loadRecentUsernames,
    showRecentDropdown,
    hideRecentDropdown,
    navigateRecentList,
    selectCurrentItem,
    filterRecentUsernames,
    renderRecentList,
    setScreenNameValue,
    handleUsernameInputChange,
    resetViewForUsernameChange
  };
}
