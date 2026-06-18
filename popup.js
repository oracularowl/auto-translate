const TARGET_LANG = "en";

const statusEl = document.getElementById("status");
const translateBtn = document.getElementById("translate");
const restoreBtn = document.getElementById("restore");
const autoBox = document.getElementById("auto");
const hostEl = document.getElementById("host");

function setStatus(text) {
  statusEl.textContent = text;
}

async function getActiveTab() {
  const [tab] = await chrome.tabs.query({
    active: true,
    currentWindow: true,
  });
  return tab;
}

function hostOf(url) {
  try {
    return new URL(url).host;
  } catch (e) {
    return "";
  }
}

// Reflect the current site's auto-translate state on open.
(async () => {
  const tab = await getActiveTab();
  const host = hostOf(tab && tab.url);
  if (!host) {
    autoBox.disabled = true;
    return;
  }
  hostEl.textContent = host;
  const data = await chrome.storage.local.get("allowlist");
  const allow = data.allowlist || {};
  autoBox.checked = !!allow[host];
})();

autoBox.addEventListener("change", async () => {
  const tab = await getActiveTab();
  const host = hostOf(tab && tab.url);
  if (!host) return;
  const data = await chrome.storage.local.get("allowlist");
  const allow = data.allowlist || {};
  if (autoBox.checked) {
    allow[host] = true;
    setStatus("Auto-translate on for " + host);
  } else {
    delete allow[host];
    setStatus("Auto-translate off for " + host);
  }
  await chrome.storage.local.set({ allowlist: allow });
  // If turning on, translate the current page right away.
  if (autoBox.checked && /^https?:/.test(tab.url || "")) {
    await ensureContentScript(tab.id);
    sendToTab(tab.id, { action: "translatePage", targetLang: TARGET_LANG });
  }
});

// content.js is not auto-injected, so inject on demand. The guard inside
// content.js makes repeated injection a no-op.
async function ensureContentScript(tabId) {
  await chrome.scripting.executeScript({
    target: { tabId },
    files: ["content.js"],
  });
}

function sendToTab(tabId, message) {
  return new Promise((resolve) => {
    chrome.tabs.sendMessage(tabId, message, (resp) => {
      if (chrome.runtime.lastError) {
        resolve(null);
      } else {
        resolve(resp);
      }
    });
  });
}

translateBtn.addEventListener("click", async () => {
  const tab = await getActiveTab();
  if (!tab || !/^https?:/.test(tab.url || "")) {
    setStatus("Can't translate this page.");
    return;
  }
  translateBtn.disabled = true;
  setStatus("Translating…");
  try {
    await ensureContentScript(tab.id);
    const resp = await sendToTab(tab.id, {
      action: "translatePage",
      targetLang: TARGET_LANG,
    });
    if (!resp) {
      setStatus("No response — try reloading the page.");
    } else if (resp.status === "done") {
      setStatus("Translated " + resp.count + " text blocks.");
    } else if (resp.status === "already") {
      setStatus("Already translated.");
    } else if (resp.status === "empty") {
      setStatus("No translatable text found.");
    } else {
      setStatus("Done.");
    }
  } catch (e) {
    setStatus("Error: " + e.message);
  } finally {
    translateBtn.disabled = false;
  }
});

restoreBtn.addEventListener("click", async () => {
  const tab = await getActiveTab();
  if (!tab) return;
  const resp = await sendToTab(tab.id, { action: "restorePage" });
  setStatus(resp ? "Original restored." : "Nothing to restore.");
});
