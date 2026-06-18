'use strict';

// ─── State ────────────────────────────────────────────────────────────────────
let switchTimer   = null;
let keepAliveTimer = null;
let currentTabIds  = [];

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

chrome.alarms.create('hitabs-keepalive', { periodInMinutes: 1 });

chrome.alarms.onAlarm.addListener((alarm) => {
  if (alarm.name === 'hitabs-keepalive' && switchTimer === null) {
    restoreState();
  }
});

// ─── Tab switching logic ──────────────────────────────────────────────────────

async function switchToNextTab() {
  if (currentTabIds.length < 2) return;

  try {
    const [activeTab] = await chrome.tabs.query({ active: true, currentWindow: true });
    if (!activeTab) return;

    const currentIdx = currentTabIds.indexOf(activeTab.id);
    const nextIdx    = currentIdx === -1 ? 0 : (currentIdx + 1) % currentTabIds.length;

    await chrome.tabs.update(currentTabIds[nextIdx], { active: true });
  } catch (err) {
    // The tab was likely closed; remove it from the rotation.
    console.warn('[HiTabs] Tab not found, removing from list:', err.message);
    const [activeTab] = await chrome.tabs.query({ active: true, currentWindow: true }).catch(() => [null]);
    if (activeTab) {
      currentTabIds = currentTabIds.filter(id => id !== activeTab.id);
    }
  }
}

// ─── Start / Stop ─────────────────────────────────────────────────────────────

function startSwitching(tabIds, intervalMs) {
  stopSwitching();
  currentTabIds = [...tabIds];
  switchTimer   = setInterval(switchToNextTab, intervalMs);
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
        const { tabIds, intervalMs } = message;
        startSwitching(tabIds, intervalMs);
        await chrome.storage.local.set({ isRunning: true, tabIds, intervalMs });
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
    const data = await chrome.storage.local.get(['isRunning', 'tabIds', 'intervalMs']);
    if (data.isRunning && Array.isArray(data.tabIds) && data.tabIds.length >= 2 && data.intervalMs > 0) {
      startSwitching(data.tabIds, data.intervalMs);
    }
  } catch (err) {
    console.warn('[HiTabs] Could not restore state:', err.message);
  }
}

restoreState();
