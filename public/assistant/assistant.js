// Drop-in site assistant widget: <script src="/assistant/assistant.js" defer></script>
(() => {
  const API = '/api/assistant';
  const store = {
    get: (k, d) => { try { return JSON.parse(sessionStorage.getItem(k)) ?? d; } catch { return d; } },
    set: (k, v) => { try { sessionStorage.setItem(k, JSON.stringify(v)); } catch {} },
  };
  let history = store.get('bot.history', []);
  let speakOn = store.get('bot.speak', true);
  let busy = false;

  // ---------- UI ----------
  const css = `
  .sb-root{position:fixed;right:16px;bottom:16px;z-index:2147483000;font:15px/1.4 system-ui,sans-serif}
  .sb-fab{width:56px;height:56px;border-radius:50%;border:0;background:#1d4ed8;color:#fff;font-size:24px;cursor:pointer;box-shadow:0 4px 14px #0004}
  .sb-panel{display:none;flex-direction:column;width:min(360px,calc(100vw - 32px));height:min(480px,70vh);background:#fff;color:#111;border-radius:14px;box-shadow:0 8px 30px #0005;overflow:hidden}
  .sb-open .sb-panel{display:flex}.sb-open .sb-fab{display:none}
  .sb-head{display:flex;justify-content:space-between;align-items:center;padding:10px 14px;background:#1d4ed8;color:#fff;font-weight:600}
  .sb-head button{background:none;border:0;color:#fff;cursor:pointer;font-size:16px}
  .sb-log{flex:1;overflow:auto;padding:12px;display:flex;flex-direction:column;gap:8px}
  .sb-msg{max-width:85%;padding:8px 12px;border-radius:12px;white-space:pre-wrap}
  .sb-user{align-self:flex-end;background:#dbeafe}.sb-bot{align-self:flex-start;background:#f1f5f9}
  .sb-note{align-self:center;font-size:12px;color:#555}
  .sb-confirm{align-self:flex-start;display:flex;gap:8px}
  .sb-confirm button{padding:6px 12px;border-radius:8px;border:1px solid #1d4ed8;cursor:pointer;background:#1d4ed8;color:#fff}
  .sb-confirm button.sb-no{background:#fff;color:#1d4ed8}
  .sb-form{display:flex;gap:6px;padding:10px;border-top:1px solid #e5e7eb}
  .sb-form input{flex:1;padding:8px 10px;border:1px solid #cbd5e1;border-radius:8px;font:inherit}
  .sb-form button{border:0;border-radius:8px;padding:0 12px;cursor:pointer;background:#e2e8f0;font-size:18px}
  .sb-form button.sb-rec{background:#dc2626;color:#fff}
  .sb-filled{outline:3px solid #facc15 !important;transition:outline .3s}`;
  const style = document.createElement('style'); style.textContent = css; document.head.appendChild(style);

  const root = document.createElement('div');
  root.className = 'sb-root';
  root.innerHTML = `
    <button class="sb-fab" aria-label="Open assistant">🎙️</button>
    <section class="sb-panel" role="dialog" aria-label="Site assistant">
      <div class="sb-head"><span>Assistant</span><span><button class="sb-mute" aria-label="Toggle voice replies"></button><button class="sb-close" aria-label="Close">✕</button></span></div>
      <div class="sb-log" aria-live="polite"></div>
      <form class="sb-form"><input placeholder="Type or press the mic…" aria-label="Message"><button type="button" class="sb-mic" aria-label="Speak">🎤</button><button type="submit" aria-label="Send">➤</button></form>
    </section>`;
  document.body.appendChild(root);
  const $ = (s) => root.querySelector(s);
  const log = $('.sb-log'), input = $('.sb-form input'), micBtn = $('.sb-mic'), muteBtn = $('.sb-mute');

  const add = (cls, text) => {
    const d = document.createElement('div'); d.className = 'sb-msg ' + cls; d.textContent = text;
    log.appendChild(d); log.scrollTop = log.scrollHeight; return d;
  };
  const renderMute = () => { muteBtn.textContent = speakOn ? '🔊' : '🔇'; };
  renderMute();
  const setOpen = (o) => { root.classList.toggle('sb-open', o); store.set('bot.open', o); if (o) input.focus(); };
  $('.sb-fab').onclick = () => setOpen(true);
  $('.sb-close').onclick = () => { setOpen(false); speechSynthesis?.cancel(); };
  muteBtn.onclick = () => { speakOn = !speakOn; store.set('bot.speak', speakOn); renderMute(); if (!speakOn) speechSynthesis?.cancel(); };

  // ---------- Speech ----------
  const SR = window.SpeechRecognition || window.webkitSpeechRecognition;
  let rec = null, listening = false;
  if (!SR) micBtn.style.display = 'none';
  else micBtn.onclick = () => {
    if (listening) return rec.stop();
    speechSynthesis?.cancel();
    rec = new SR(); rec.lang = document.documentElement.lang || navigator.language || 'en-US';
    rec.interimResults = true; rec.continuous = false;
    rec.onstart = () => { listening = true; micBtn.classList.add('sb-rec'); };
    rec.onend = () => { listening = false; micBtn.classList.remove('sb-rec'); };
    rec.onerror = (e) => { if (e.error === 'not-allowed') add('sb-note', 'Microphone blocked. You can type instead.'); };
    rec.onresult = (e) => {
      const r = e.results[e.results.length - 1];
      input.value = r[0].transcript;
      if (r.isFinal) { input.value = ''; send(r[0].transcript); }
    };
    rec.start();
  };
  const speak = (t) => {
    if (!speakOn || !window.speechSynthesis || !t) return;
    speechSynthesis.cancel(); speechSynthesis.speak(new SpeechSynthesisUtterance(t));
  };

  // ---------- Page context (forms the bot may fill) ----------
  const SENSITIVE = /password|passwd|card|cc-|cvv|cvc|iban|ssn|social/i;
  const labelFor = (el) =>
    (el.labels && el.labels[0]?.textContent.trim()) || el.getAttribute('aria-label') || el.placeholder || el.name || el.id;
  function scanForms() {
    return [...document.forms].map((f, i) => {
      f.dataset.botId = f.id || f.dataset.botId || 'form' + i;
      const fields = [], seen = new Set();
      for (const el of f.elements) {
        const name = el.name || el.id;
        if (!name || seen.has(name) || el.disabled || ['submit', 'button', 'hidden', 'file', 'reset', 'password'].includes(el.type)) continue;
        if (SENSITIVE.test(name + ' ' + (el.autocomplete || ''))) continue;
        seen.add(name);
        const info = { name, label: labelFor(el), type: el.type, required: el.required };
        if (el.tagName === 'SELECT') info.options = [...el.options].map((o) => o.value || o.text);
        if (el.type === 'radio') info.options = [...f.querySelectorAll(`input[type=radio][name="${CSS.escape(name)}"]`)].map((r) => r.value);
        fields.push(info);
      }
      return { id: f.dataset.botId, fields };
    });
  }
  const context = () => ({ url: location.pathname, title: document.title, forms: scanForms() });
  const findForm = (id) => [...document.forms].find((f) => f.dataset.botId === id || f.id === id);

  // ---------- Actions ----------
  function fillForm(id, values) {
    const f = findForm(id); if (!f) return add('sb-note', `Couldn't find form "${id}".`);
    for (const [name, val] of Object.entries(values || {})) {
      if (SENSITIVE.test(name)) continue;
      const els = f.querySelectorAll(`[name="${CSS.escape(name)}"],#${CSS.escape(name)}`);
      const el = els[0]; if (!el) continue;
      if (el.type === 'radio') els.forEach((r) => { r.checked = r.value === String(val); r.dispatchEvent(new Event('change', { bubbles: true })); });
      else if (el.type === 'checkbox') { el.checked = !!val; el.dispatchEvent(new Event('change', { bubbles: true })); }
      else {
        if (el.tagName === 'SELECT') {
          const o = [...el.options].find((o) => o.value === String(val) || o.text.toLowerCase() === String(val).toLowerCase());
          if (o) el.value = o.value; else continue;
        } else el.value = val;
        el.dispatchEvent(new Event('input', { bubbles: true })); el.dispatchEvent(new Event('change', { bubbles: true }));
      }
      el.classList.add('sb-filled'); setTimeout(() => el.classList.remove('sb-filled'), 2500);
    }
    f.scrollIntoView({ behavior: 'smooth', block: 'center' });
  }
  function confirmSubmit(id) {
    const f = findForm(id); if (!f) return;
    if (!f.reportValidity()) return add('sb-note', 'Some required fields are still missing or invalid.');
    const box = document.createElement('div'); box.className = 'sb-confirm';
    box.innerHTML = '<button class="sb-yes">Confirm & submit</button><button class="sb-no">Cancel</button>';
    box.querySelector('.sb-yes').onclick = () => { box.remove(); f.requestSubmit(); };
    box.querySelector('.sb-no').onclick = () => { box.remove(); add('sb-note', 'Submission cancelled.'); };
    log.appendChild(box); log.scrollTop = log.scrollHeight;
  }
  function run(actions) {
    for (const a of actions) {
      if (a.type === 'fill_form') fillForm(a.form_id, a.values);
      else if (a.type === 'submit_form') confirmSubmit(a.form_id);
      else if (a.type === 'navigate' && /^\/(?!\/)/.test(a.url)) {
        store.set('bot.resume', true);
        setTimeout(() => (location.href = a.url), 1200); // let the reply be heard first
      }
    }
  }

  // ---------- Chat ----------
  async function send(text, hidden) {
    if (busy || !text.trim()) return;
    busy = true;
    history.push({ role: 'user', text });
    if (!hidden) add('sb-user', text);
    const pending = add('sb-bot sb-note', '…');
    try {
      const res = await fetch(API, { method: 'POST', headers: { 'content-type': 'application/json' }, body: JSON.stringify({ history, context: context() }) });
      const { reply, actions } = await res.json();
      pending.className = 'sb-msg sb-bot'; pending.textContent = reply || '(done)';
      history.push({ role: 'assistant', text: reply || '(done)' });
      speak(reply); run(actions || []);
    } catch {
      pending.className = 'sb-msg sb-bot'; pending.textContent = "Sorry, I can't reach the server right now.";
      history.pop();
    }
    store.set('bot.history', history.slice(-20)); busy = false;
  }
  $('.sb-form').onsubmit = (e) => { e.preventDefault(); const t = input.value; input.value = ''; send(t); };

  // ---------- Restore after page load ----------
  for (const m of history) if (!m.text.startsWith('(Navigation complete')) add(m.role === 'user' ? 'sb-user' : 'sb-bot', m.text);
  if (store.get('bot.open', false)) setOpen(true);
  if (store.get('bot.resume', false)) {
    store.set('bot.resume', false); setOpen(true);
    send('(Navigation complete. Continue with my original request.)', true);
  }
  if (!history.length) add('sb-bot', 'Hi! Ask me to find something or fill in a form. You can tap the mic and just talk.');
})();
