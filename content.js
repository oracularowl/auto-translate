// Content script: collects visible text, sends it to the service worker for
// translation, and swaps it in place. Keeps originals so it can restore.

(() => {
  // Guard against double-injection.
  if (window.__autoTranslateLoaded) {
    return;
  }
  window.__autoTranslateLoaded = true;

  const SKIP_TAGS = new Set([
    "SCRIPT",
    "STYLE",
    "NOSCRIPT",
    "TEXTAREA",
    "CODE",
    "PRE",
    "KBD",
    "SAMP",
  ]);

  // Holds { node, original } so we can undo. WeakRef not needed; page lifetime.
  let originals = [];
  let translated = false;

  function collectTextNodes() {
    const walker = document.createTreeWalker(
      document.body,
      NodeFilter.SHOW_TEXT,
      {
        acceptNode(node) {
          const text = node.nodeValue;
          if (!text || !text.trim()) return NodeFilter.FILTER_REJECT;
          const parent = node.parentElement;
          if (!parent) return NodeFilter.FILTER_REJECT;
          if (SKIP_TAGS.has(parent.tagName)) return NodeFilter.FILTER_REJECT;
          if (parent.isContentEditable) return NodeFilter.FILTER_REJECT;
          // Skip strings that are purely numbers/symbols.
          if (!/[A-Za-zÀ-ɏЀ-ӿ一-鿿぀-ヿ가-힯]/.test(text)) {
            return NodeFilter.FILTER_REJECT;
          }
          return NodeFilter.FILTER_ACCEPT;
        },
      }
    );

    const nodes = [];
    let n;
    while ((n = walker.nextNode())) {
      nodes.push(n);
    }
    return nodes;
  }

  function sendBatch(texts, targetLang) {
    return new Promise((resolve) => {
      chrome.runtime.sendMessage(
        { action: "translateBatch", texts, targetLang },
        (resp) => {
          if (chrome.runtime.lastError || !resp || !resp.ok) {
            resolve(texts.map(() => null));
          } else {
            resolve(resp.results);
          }
        }
      );
    });
  }

  async function translatePage(targetLang) {
    if (translated) {
      return { status: "already" };
    }
    const nodes = collectTextNodes();
    if (nodes.length === 0) {
      return { status: "empty" };
    }

    // Build batches: join several node texts with newlines into one request.
    const MAX_CHARS = 1500;
    const MAX_NODES = 40;
    const batches = []; // each: { nodes: [], joined: "" }
    let current = { nodes: [], texts: [] };
    let curLen = 0;

    for (const node of nodes) {
      const t = node.nodeValue;
      if (
        current.nodes.length >= MAX_NODES ||
        curLen + t.length > MAX_CHARS
      ) {
        if (current.nodes.length) batches.push(current);
        current = { nodes: [], texts: [] };
        curLen = 0;
      }
      current.nodes.push(node);
      current.texts.push(t);
      curLen += t.length;
    }
    if (current.nodes.length) batches.push(current);

    // First pass: one joined request per batch (limit concurrency).
    const CONCURRENCY = 5;
    for (let i = 0; i < batches.length; i += CONCURRENCY) {
      const slice = batches.slice(i, i + CONCURRENCY);
      await Promise.all(
        slice.map(async (batch) => {
          const joined = batch.texts.join("\n");
          const [result] = await sendBatch([joined], targetLang);
          if (result) {
            const parts = result.split("\n");
            if (parts.length === batch.nodes.length) {
              batch.nodes.forEach((node, idx) => {
                originals.push({ node, original: node.nodeValue });
                node.nodeValue = parts[idx];
              });
              batch.done = true;
            }
          }
        })
      );
    }

    // Second pass: any batch whose split didn't line up gets node-by-node.
    const leftover = batches.filter((b) => !b.done);
    for (let i = 0; i < leftover.length; i += CONCURRENCY) {
      const slice = leftover.slice(i, i + CONCURRENCY);
      await Promise.all(
        slice.map(async (batch) => {
          const results = await sendBatch(batch.texts, targetLang);
          batch.nodes.forEach((node, idx) => {
            if (results[idx]) {
              originals.push({ node, original: node.nodeValue });
              node.nodeValue = results[idx];
            }
          });
        })
      );
    }

    translated = true;
    return { status: "done", count: originals.length };
  }

  function restorePage() {
    for (const { node, original } of originals) {
      try {
        node.nodeValue = original;
      } catch (e) {
        /* node detached; ignore */
      }
    }
    originals = [];
    translated = false;
    return { status: "restored" };
  }

  chrome.runtime.onMessage.addListener((msg, sender, sendResponse) => {
    if (!msg) return;
    if (msg.action === "translatePage") {
      translatePage(msg.targetLang || "en").then(sendResponse);
      return true;
    }
    if (msg.action === "restorePage") {
      sendResponse(restorePage());
    }
    if (msg.action === "getState") {
      sendResponse({ translated });
    }
  });

  // Auto-translate on load if this site is on the allowlist.
  async function maybeAutoTranslate() {
    try {
      const data = await chrome.storage.local.get("allowlist");
      const allow = data.allowlist || {};
      if (allow[location.host]) {
        translatePage("en");
      }
    } catch (e) {
      /* storage unavailable; ignore */
    }
  }
  maybeAutoTranslate();
})();
