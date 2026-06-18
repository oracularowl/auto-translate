# Auto Translate to English

A minimal Chrome extension that translates the current page into English when you click the toolbar button. Uses Google Translate's free endpoint — no API key, no setup.

## Install (load unpacked)

1. Open `chrome://extensions` in Chrome.
2. Turn on **Developer mode** (top-right toggle).
3. Click **Load unpacked**.
4. Select this `auto-translate` folder.
5. Pin the extension (puzzle-piece icon → pin) so the button is visible.

## Use

- Click the toolbar icon, then **Translate this page**.
- Click **Show original** to revert.
- Tick **Auto-translate this site** to translate every page on that domain automatically on load. The setting is per-domain and remembered across sessions; untick to turn it off.

It detects the source language automatically and translates into English.

## How it works

- `popup.js` injects `content.js` into the active tab on demand (so nothing runs until you click).
- `content.js` walks the page's text nodes, batches them, and asks the service worker to translate.
- `background.js` calls `translate.googleapis.com` and returns the results.
- Originals are kept in memory so **Show original** can restore them.

## Notes / limits

- The free endpoint is unofficial and may rate-limit very large pages; the extension batches and limits concurrency to stay polite.
- Dynamically loaded content (infinite scroll, etc.) added *after* you translate won't be translated — click again.
- It won't run on `chrome://` pages or the Web Store (Chrome blocks extensions there).
- Skips `code`, `pre`, and editable fields to avoid mangling them.

## Why not the built-in translate?

Chrome's built-in translate only offers languages it detects and sometimes won't trigger on mixed-language or dynamically-rendered pages. This forces a translate-to-English pass on demand regardless of detection.
