# Site assistant

A voice/text assistant you can add to any website. It finds content, navigates between pages and fills in forms.

## Run the demo
```
ANTHROPIC_API_KEY=sk-... node server.js   # http://localhost:3000
```
Without a key it runs in a basic keyword "offline" mode. Set `ASSISTANT_MODEL` to change the model.

## Add to your site
`<script src="/assistant/assistant.js" defer></script>` on every page, and serve `POST /api/assistant` (see `server.js`).

## How it works
- **Voice**: browser Web Speech API (mic in, spoken replies out; Chrome/Edge/Safari). Text input works everywhere.
- **Brain**: `server.js` runs a Claude tool-use loop with `search_site`, `navigate`, `fill_form`, `submit_form`. The API key never reaches the browser.
- **Forms**: the widget sends the current page's form schema (not values) as context and applies `fill_form` results to the DOM.
- **Safety**: submission always needs a click on Confirm; password/card-like fields are never sent to or filled by the bot; navigation is limited to known same-site pages.
- **Multi-page**: chat history persists in `sessionStorage`; after a navigation the bot is told the page loaded and continues.

## Next steps
Real sitemap/CMS indexing or embeddings instead of keyword search, rate limiting and auth on `/api/assistant`, streaming replies, a server-side speech option for browsers without Web Speech.
