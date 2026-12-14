# @privacy-agent/extension

## What is here

- Manifest V3 Chrome extension skeleton built with WXT.
- Four entrypoints: background service worker, side panel (`"Agent ready"`), options page placeholder, and offscreen page placeholder.
- Minimal install permissions: `sidePanel`, `storage`, `scripting`, `activeTab`, `offscreen`. No host permissions.

## What is NOT here

- **No content script injection, page capture, privacy redaction, LLM calls, or ML models yet** (Phases 1–9).
- **No `chrome.debugger` or host permissions.**
