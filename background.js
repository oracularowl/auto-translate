// Service worker: performs the cross-origin fetch to Google's free translate
// endpoint. Doing it here avoids page Content-Security-Policy restrictions.

const ENDPOINT = "https://translate.googleapis.com/translate_a/single";

async function translateText(text, targetLang) {
  const url =
    ENDPOINT +
    "?client=gtx&sl=auto&tl=" +
    encodeURIComponent(targetLang) +
    "&dt=t&q=" +
    encodeURIComponent(text);

  const res = await fetch(url);
  if (!res.ok) {
    throw new Error("Translate request failed: " + res.status);
  }
  const data = await res.json();
  // data[0] is an array of [translatedChunk, originalChunk, ...] segments.
  const segments = data[0] || [];
  const translated = segments.map((s) => (s && s[0] ? s[0] : "")).join("");
  return translated;
}

chrome.runtime.onMessage.addListener((msg, sender, sendResponse) => {
  if (msg && msg.action === "translateBatch") {
    const target = msg.targetLang || "en";
    Promise.all(
      msg.texts.map((t) =>
        translateText(t, target).catch(() => null) // null = keep original
      )
    )
      .then((results) => sendResponse({ ok: true, results }))
      .catch((err) => sendResponse({ ok: false, error: String(err) }));
    return true; // keep the message channel open for the async response
  }
});
