'use strict';

// ── DOM refs ──────────────────────────────────────────────────────────────────
const tabListEl      = document.getElementById('tab-list');
const tabHintEl      = document.getElementById('tab-hint');
const statusBadge    = document.getElementById('status-badge');
const toggleBtn      = document.getElementById('toggle-btn');
const btnIcon        = document.getElementById('btn-icon');
const btnText        = document.getElementById('btn-text');
const btnSelectAll   = document.getElementById('btn-select-all');
const hoursInput     = document.getElementById('inp-hours');
const minutesInput   = document.getElementById('inp-minutes');
const secondsInput   = document.getElementById('inp-seconds');
const intervalHint   = document.getElementById('interval-hint');
const chkAutoRefresh = document.getElementById('chk-auto-refresh');
const languageButtons = document.querySelectorAll('.language-btn');

const translations = {
  en: {
    subtitle: 'Tab Switcher', languageSelector: 'Language', tabsTitle: 'Tabs to switch',
    selectAllTitle: 'Select / deselect all', all: 'All', none: 'None', tabListLabel: 'Tab list',
    intervalTitle: 'Switch interval', hours: 'Hours', minutes: 'Minutes', seconds: 'Seconds',
    secondsShort: 'sec', intervalError: '⚠ The minimum interval is 1 second.', optionsTitle: 'Options',
    autoRefreshLabel: 'Auto-refresh after leaving a tab', autoRefreshDescription: 'Reloads the previous tab after each switch. With only 1 tab selected, reloads it at the chosen interval without switching.',
    autoRefreshTitle: 'Enable auto-refresh', stopped: 'Stopped', running: 'Running', start: 'Start', stop: 'Stop',
    noTabs: 'No tabs found.', untitled: '(untitled)', selectOne: '⚠ Select at least 1 tab to start.',
    oneTabRefresh: '1 tab selected (auto-refresh only).', oneTabNeedsRefresh: '⚠ With 1 tab selected, enable auto-refresh to start.',
    tabsSelected: count => `${count} tabs selected.`,
  },
  'pt-BR': {
    subtitle: 'Mudador de Aba', languageSelector: 'Idioma', tabsTitle: 'Guias para alternar',
    selectAllTitle: 'Selecionar / desmarcar todas', all: 'Todas', none: 'Nenhuma', tabListLabel: 'Lista de guias',
    intervalTitle: 'Intervalo de troca', hours: 'Horas', minutes: 'Minutos', seconds: 'Segundos',
    secondsShort: 'seg', intervalError: '⚠ O intervalo mínimo é 1 segundo.', optionsTitle: 'Opções',
    autoRefreshLabel: 'Auto-refresh ao sair da guia', autoRefreshDescription: 'Recarrega a guia anterior após cada troca. Com apenas 1 guia selecionada, recarrega essa guia no intervalo definido (sem alternar).',
    autoRefreshTitle: 'Ativar auto-refresh', stopped: 'Parado', running: 'Rodando', start: 'Iniciar', stop: 'Parar',
    noTabs: 'Nenhuma guia encontrada.', untitled: '(sem título)', selectOne: '⚠ Selecione ao menos 1 guia para iniciar.',
    oneTabRefresh: '1 guia selecionada (apenas atualização automática).', oneTabNeedsRefresh: '⚠ Com 1 guia selecionada, ative o auto-refresh para iniciar.',
    tabsSelected: count => `${count} guias selecionadas.`,
  },
};

let currentLanguage = 'en';
let isRunning = false;

function t(key, ...args) {
  const value = translations[currentLanguage][key];
  return typeof value === 'function' ? value(...args) : value;
}

function applyTranslations() {
  document.documentElement.lang = currentLanguage;
  document.querySelectorAll('[data-i18n]').forEach(element => {
    element.textContent = t(element.dataset.i18n);
  });
  document.querySelectorAll('[data-i18n-title]').forEach(element => {
    element.title = t(element.dataset.i18nTitle);
  });
  document.querySelectorAll('[data-i18n-aria-label]').forEach(element => {
    element.setAttribute('aria-label', t(element.dataset.i18nAriaLabel));
  });
  languageButtons.forEach(button => {
    button.setAttribute('aria-pressed', String(button.dataset.language === currentLanguage));
  });
  btnSelectAll.textContent = t(allSelected ? 'all' : 'none');
  setUIRunning(isRunning);
  updateTabHint();
}

// ── Helpers ───────────────────────────────────────────────────────────────────

/** Returns the IDs of all checked tabs in the list. */
function getSelectedTabIds() {
  return [...tabListEl.querySelectorAll('input[type="checkbox"]:checked')]
    .map(cb => Number(cb.dataset.tabId));
}

/** Converts the H/M/S inputs to milliseconds. Returns 0 if blank/invalid. */
function getIntervalMs() {
  const h = Math.max(0, parseInt(hoursInput.value,   10) || 0);
  const m = Math.max(0, parseInt(minutesInput.value, 10) || 0);
  const s = Math.max(0, parseInt(secondsInput.value, 10) || 0);
  return (h * 3_600 + m * 60 + s) * 1_000;
}

/** True when the current selection + auto-refresh combo is enough to start. */
function hasValidSelection() {
  const count = getSelectedTabIds().length;
  return count >= 2 || (count === 1 && chkAutoRefresh.checked);
}

/** Updates the tab count hint and the toggle button's disabled state. */
function updateTabHint() {
  const count = getSelectedTabIds().length;

  if (count === 0) {
    tabHintEl.textContent = t('selectOne');
  } else if (count === 1) {
    tabHintEl.textContent = chkAutoRefresh.checked
      ? t('oneTabRefresh')
      : t('oneTabNeedsRefresh');
  } else {
    tabHintEl.textContent = t('tabsSelected', count);
  }

  refreshToggleState();
}

/** Enables or disables the main button based on current selections. */
function refreshToggleState() {
  const hasInterval  = getIntervalMs() >= 1_000;
  toggleBtn.disabled = !hasValidSelection() || !hasInterval;
}

// ── UI state (running / stopped) ──────────────────────────────────────────────

function setUIRunning(running) {
  isRunning = running;
  if (running) {
    btnIcon.textContent = '⏹';
    btnText.textContent = t('stop');
    toggleBtn.classList.replace('btn--start', 'btn--stop');
    statusBadge.textContent = t('running');
    statusBadge.className   = 'badge badge--running';
    toggleBtn.disabled = false;
  } else {
    btnIcon.textContent = '▶';
    btnText.textContent = t('start');
    toggleBtn.classList.replace('btn--stop', 'btn--start');
    statusBadge.textContent = t('stopped');
    statusBadge.className   = 'badge badge--stopped';
    refreshToggleState();
  }
}

// ── Render tab list ───────────────────────────────────────────────────────────

const FALLBACK_FAVICON =
  "data:image/svg+xml,%3Csvg xmlns='http://www.w3.org/2000/svg' viewBox='0 0 16 16'%3E%3Crect width='16' height='16' fill='%23D1D5DB' rx='3'/%3E%3C/svg%3E";

async function loadTabs() {
  const [tabs, stored] = await Promise.all([
    chrome.tabs.query({ currentWindow: true }),
    chrome.storage.local.get(['selectedTabIds', 'hours', 'minutes', 'seconds', 'autoRefresh']),
  ]);

  // Restore timer inputs
  if (stored.hours        !== undefined) hoursInput.value        = stored.hours;
  if (stored.minutes      !== undefined) minutesInput.value      = stored.minutes;
  if (stored.seconds      !== undefined) secondsInput.value      = stored.seconds;
  if (stored.autoRefresh  !== undefined) chkAutoRefresh.checked  = stored.autoRefresh;

  // Render tabs
  tabListEl.innerHTML = '';

  if (tabs.length === 0) {
    const emptyMessage = document.createElement('p');
    emptyMessage.className = 'tab-list-empty';
    emptyMessage.textContent = t('noTabs');
    tabListEl.appendChild(emptyMessage);
    updateTabHint();
    return;
  }

  tabs.forEach(tab => {
    const isSelected = stored.selectedTabIds
      ? stored.selectedTabIds.includes(tab.id)
      : true; // default: all selected

    const label = document.createElement('label');
    label.className = 'tab-item';

    const checkbox = document.createElement('input');
    checkbox.type          = 'checkbox';
    checkbox.checked       = isSelected;
    checkbox.dataset.tabId = tab.id;
    checkbox.addEventListener('change', updateTabHint);

    const favicon = document.createElement('img');
    favicon.className = 'tab-favicon';
    favicon.alt       = '';
    favicon.src       = tab.favIconUrl || FALLBACK_FAVICON;
    favicon.onerror   = () => { favicon.src = FALLBACK_FAVICON; };

    const titleSpan = document.createElement('span');
    titleSpan.className   = 'tab-title';
    titleSpan.textContent = tab.title || tab.url || t('untitled');
    titleSpan.title       = tab.title || tab.url || '';

    label.appendChild(checkbox);
    label.appendChild(favicon);
    label.appendChild(titleSpan);
    tabListEl.appendChild(label);
  });

  allSelected = [...tabListEl.querySelectorAll('input[type="checkbox"]')].every(cb => cb.checked);
  btnSelectAll.textContent = t(allSelected ? 'all' : 'none');
  updateTabHint();
}

// ── Select all / none toggle ──────────────────────────────────────────────────

let allSelected = true;

btnSelectAll.addEventListener('click', () => {
  allSelected = !allSelected;
  tabListEl.querySelectorAll('input[type="checkbox"]').forEach(cb => {
    cb.checked = allSelected;
  });
  btnSelectAll.textContent = t(allSelected ? 'all' : 'none');
  updateTabHint();
});

chkAutoRefresh.addEventListener('change', updateTabHint);

languageButtons.forEach(button => {
  button.addEventListener('click', async () => {
    currentLanguage = button.dataset.language;
    await chrome.storage.local.set({ language: currentLanguage });
    applyTranslations();
  });
});

// ── Interval validation ───────────────────────────────────────────────────────

[hoursInput, minutesInput, secondsInput].forEach(input => {
  input.addEventListener('input', () => {
    const ms = getIntervalMs();
    intervalHint.hidden = ms >= 1_000 || ms === 0; // show only if > 0 but < 1 s
    refreshToggleState();
  });
});

// ── Toggle button ─────────────────────────────────────────────────────────────

toggleBtn.addEventListener('click', async () => {
  const currently = statusBadge.classList.contains('badge--running');

  if (currently) {
    // Stop
    await chrome.runtime.sendMessage({ action: 'stop' });
    setUIRunning(false);
  } else {
    // Validate
    const intervalMs      = getIntervalMs();
    const selectedTabIds  = getSelectedTabIds();

    if (intervalMs < 1_000) {
      intervalHint.hidden = false;
      return;
    }
    if (!hasValidSelection()) return;

    const autoRefresh = chkAutoRefresh.checked;

    // Persist settings so we can restore them next time
    await chrome.storage.local.set({
      selectedTabIds,
      hours:   hoursInput.value,
      minutes: minutesInput.value,
      seconds: secondsInput.value,
      autoRefresh,
    });

    await chrome.runtime.sendMessage({ action: 'start', tabIds: selectedTabIds, intervalMs, autoRefresh });
    setUIRunning(true);
  }
});

// ── Init ──────────────────────────────────────────────────────────────────────

async function init() {
  const { language } = await chrome.storage.local.get('language');
  currentLanguage = translations[language] ? language : 'en';
  applyTranslations();
  await loadTabs();

  try {
    const res = await chrome.runtime.sendMessage({ action: 'getStatus' });
    setUIRunning(res?.isRunning ?? false);
  } catch {
    setUIRunning(false);
  }
}

init();
