'use strict';

// ─── State ────────────────────────────────────────────────────────────────────
let switchTimer    = null;
let keepAliveTimer = null;
let currentTabIds  = [];
let currentAutoRefresh = false;

// ─── Keep-alive ───────────────────────────────────────────────────────────────
// Prevents Chrome MV3 from terminating the Service Worker between tab switches.
// A Storage API call every 20 s is enough to keep it alive for sub-30s intervals.

function startKeepAlive() {
  keepAliveTimer = setInterval(() => {
    chrome.storage.session.get(['_ping']).catch(() => {});
  }, 20_000);
}

function stopKeepAlive() {
  if (keepAliveTimer !== null) {
    clearInterval(keepAliveTimer);
    keepAliveTimer = null;
  }
}

// ─── Alarm-based wake-up (safety net) ────────────────────────────────────────
// If the SW is killed despite keep-alive, this alarm will wake it within 1 min
// and restoreState() will restart the cycle.

chrome.alarms.create('mudaba-keepalive', { periodInMinutes: 1 });

chrome.alarms.onAlarm.addListener((alarm) => {
  if (alarm.name === 'mudaba-keepalive' && switchTimer === null) {
    restoreState();
  }
});

// ─── Tab switching logic ──────────────────────────────────────────────────────

async function switchToNextTab() {
  if (currentTabIds.length < 2) return;

  try {
    const [activeTab] = await chrome.tabs.query({ active: true, currentWindow: true });
    if (!activeTab) return;

    const previousTabId = activeTab.id;
    const currentIdx    = currentTabIds.indexOf(activeTab.id);
    const nextIdx       = currentIdx === -1 ? 0 : (currentIdx + 1) % currentTabIds.length;

    await chrome.tabs.update(currentTabIds[nextIdx], { active: true });

    // Auto-refresh: reload the tab we just left (only if it is part of the rotation)
    if (currentAutoRefresh && currentTabIds.includes(previousTabId)) {
      chrome.tabs.reload(previousTabId).catch(() => {});
    }
  } catch (err) {
    // The tab was likely closed; remove it from the rotation.
    console.warn('[Mudaba] Tab not found, removing from list:', err.message);
    const [activeTab] = await chrome.tabs.query({ active: true, currentWindow: true }).catch(() => [null]);
    if (activeTab) {
      currentTabIds = currentTabIds.filter(id => id !== activeTab.id);
    }
  }
}

// Single-tab mode: nothing to switch to, just reload the tab in place.
async function refreshSingleTab() {
  if (currentTabIds.length !== 1) return;
  chrome.tabs.reload(currentTabIds[0]).catch((err) => {
    console.warn('[Mudaba] Could not refresh tab:', err.message);
  });
}

function tick() {
  if (currentTabIds.length >= 2) {
    switchToNextTab();
  } else if (currentTabIds.length === 1 && currentAutoRefresh) {
    refreshSingleTab();
  }
}

// ─── Start / Stop ─────────────────────────────────────────────────────────────

function startSwitching(tabIds, intervalMs, autoRefresh = false) {
  stopSwitching();
  currentTabIds      = [...tabIds];
  currentAutoRefresh = autoRefresh;
  switchTimer        = setInterval(tick, intervalMs);
  startKeepAlive();
}

function stopSwitching() {
  if (switchTimer !== null) {
    clearInterval(switchTimer);
    switchTimer = null;
  }
  stopKeepAlive();
  currentTabIds = [];
}

// ─── Message handler (from popup) ────────────────────────────────────────────

chrome.runtime.onMessage.addListener((message, _sender, sendResponse) => {
  (async () => {
    switch (message.action) {

      case 'start': {
        const { tabIds, intervalMs, autoRefresh = false } = message;
        startSwitching(tabIds, intervalMs, autoRefresh);
        await chrome.storage.local.set({ isRunning: true, tabIds, intervalMs, autoRefresh });
        sendResponse({ ok: true, isRunning: true });
        break;
      }

      case 'stop': {
        stopSwitching();
        await chrome.storage.local.set({ isRunning: false });
        sendResponse({ ok: true, isRunning: false });
        break;
      }

      case 'getStatus': {
        sendResponse({ ok: true, isRunning: switchTimer !== null });
        break;
      }

      default:
        sendResponse({ ok: false, error: 'Unknown action' });
    }
  })();

  return true; // keep message channel open for async response
});

// ─── State restore ────────────────────────────────────────────────────────────
// Called on SW startup and on every alarm wake-up so the cycle is never lost.

async function restoreState() {
  try {
    const data = await chrome.storage.local.get(['isRunning', 'tabIds', 'intervalMs', 'autoRefresh']);
    const autoRefresh = data.autoRefresh ?? false;
    const validTabCount = Array.isArray(data.tabIds) &&
      (data.tabIds.length >= 2 || (data.tabIds.length === 1 && autoRefresh));
    if (data.isRunning && validTabCount && data.intervalMs > 0) {
      startSwitching(data.tabIds, data.intervalMs, autoRefresh);
    }
  } catch (err) {
    console.warn('[Mudaba] Could not restore state:', err.message);
  }
}

restoreState();
