/**
 * Orbit Agent Embed Widget — Full Right Panel Edition
 * <script src="YOUR_APP_URL/orbit-embed.js" data-agent-id="xxx" data-api-key="orbit_xxx" data-api-url="https://api.your-domain.com"></script>
 */
(function () {
  const script = document.currentScript;
  if (!script) return;

  const agentId  = script.getAttribute('data-agent-id');
  const apiKey   = script.getAttribute('data-api-key');
  const apiUrl   = (script.getAttribute('data-api-url') || '').replace(/\/$/, '');
  const title    = script.getAttribute('data-title')    || 'AI Assistant';
  const subtitle = script.getAttribute('data-subtitle') || 'Powered by Orbit';

  if (!agentId || !apiKey || !apiUrl) {
    console.warn('[Orbit Embed] Missing data-agent-id, data-api-key, or data-api-url');
    return;
  }

  const chatUrl       = apiUrl + '/api/public/orbit/chat';
  const chatStreamUrl = apiUrl + '/api/public/orbit/chat/stream';
  let isOpen  = false;
  let loading = false;
  let history = [];

  /* ── Markdown → HTML renderer ── */
  function renderMarkdown(text) {
    if (!text) return '';
    let html = text
      // Escape HTML first
      .replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;')
      // Code blocks ```...```
      .replace(/```([\s\S]*?)```/g, '<pre class="ob-pre"><code>$1</code></pre>')
      // Inline code
      .replace(/`([^`]+)`/g, '<code class="ob-code">$1</code>')
      // Bold **text** or __text__
      .replace(/\*\*([^*]+)\*\*/g, '<strong>$1</strong>')
      .replace(/__([^_]+)__/g, '<strong>$1</strong>')
      // Italic *text* or _text_
      .replace(/\*([^*]+)\*/g, '<em>$1</em>')
      .replace(/_([^_]+)_/g, '<em>$1</em>')
      // Headers ### ## #
      .replace(/^### (.+)$/gm, '<p class="ob-h3">$1</p>')
      .replace(/^## (.+)$/gm,  '<p class="ob-h2">$1</p>')
      .replace(/^# (.+)$/gm,   '<p class="ob-h1">$1</p>')
      // Horizontal rule
      .replace(/^---+$/gm, '<hr class="ob-hr">')
      // Numbered list items
      .replace(/^\d+\.\s+(.+)$/gm, '<li class="ob-oli">$1</li>')
      // Bullet list items - * •
      .replace(/^[-*•]\s+(.+)$/gm, '<li class="ob-uli">$1</li>')
      // Wrap consecutive <li> in <ul>/<ol> — simple approach: wrap all li together
      // Line breaks
      .replace(/\n\n/g, '</p><p class="ob-p">')
      .replace(/\n/g, '<br>');

    // Wrap loose li items
    html = html.replace(/(<li class="ob-uli">[\s\S]*?<\/li>(\s*<li class="ob-uli">[\s\S]*?<\/li>)*)/g,
      '<ul class="ob-ul">$1</ul>');
    html = html.replace(/(<li class="ob-oli">[\s\S]*?<\/li>(\s*<li class="ob-oli">[\s\S]*?<\/li>)*)/g,
      '<ol class="ob-ol">$1</ol>');

    return '<p class="ob-p">' + html + '</p>';
  }

  /* ── Styles ── */
  const css = `
    #ob-toggle {
      position: fixed; bottom: 24px; right: 24px;
      width: 52px; height: 52px; border-radius: 50%;
      background: linear-gradient(135deg, #0f766e 0%, #0d9488 100%);
      color: #fff; border: none; cursor: pointer;
      box-shadow: 0 4px 16px rgba(15,118,110,.45);
      display: flex; align-items: center; justify-content: center;
      z-index: 999997; transition: transform .2s, box-shadow .2s;
    }
    #ob-toggle:hover { transform: scale(1.08); box-shadow: 0 6px 20px rgba(15,118,110,.55); }
    #ob-toggle svg { pointer-events: none; }

    #ob-panel {
      position: fixed; top: 0; right: 0; bottom: 0;
      width: 420px; max-width: 100vw;
      background: #fff; display: flex; flex-direction: column;
      box-shadow: -4px 0 32px rgba(0,0,0,.14);
      z-index: 999998; font-family: system-ui, -apple-system, sans-serif;
      transform: translateX(100%); transition: transform .28s cubic-bezier(.4,0,.2,1);
    }
    #ob-panel.ob-open { transform: translateX(0); }

    /* Header */
    .ob-header {
      display: flex; align-items: center; gap: 12px;
      padding: 16px 18px; background: linear-gradient(135deg, #0f766e 0%, #0d9488 100%);
      color: #fff; flex-shrink: 0;
    }
    .ob-header-icon {
      width: 36px; height: 36px; border-radius: 50%;
      background: rgba(255,255,255,.2); display: flex; align-items: center; justify-content: center;
      flex-shrink: 0;
    }
    .ob-header-text { flex: 1; min-width: 0; }
    .ob-header-title { font-size: 15px; font-weight: 700; letter-spacing: -.01em; }
    .ob-header-sub { font-size: 11px; opacity: .8; margin-top: 1px; }
    .ob-close {
      background: rgba(255,255,255,.15); border: none; color: #fff;
      width: 30px; height: 30px; border-radius: 50%; cursor: pointer;
      display: flex; align-items: center; justify-content: center;
      transition: background .15s; flex-shrink: 0;
    }
    .ob-close:hover { background: rgba(255,255,255,.28); }

    /* Messages */
    .ob-messages {
      flex: 1; overflow-y: auto; padding: 16px;
      display: flex; flex-direction: column; gap: 14px;
      scroll-behavior: smooth;
    }
    .ob-msg { display: flex; gap: 10px; align-items: flex-start; max-width: 100%; }
    .ob-msg.ob-user { flex-direction: row-reverse; }

    .ob-avatar {
      width: 30px; height: 30px; border-radius: 50%; flex-shrink: 0;
      display: flex; align-items: center; justify-content: center;
      font-size: 13px; font-weight: 700;
    }
    .ob-msg.ob-user .ob-avatar  { background: #0f766e; color: #fff; }
    .ob-msg.ob-asst .ob-avatar  { background: #f1f5f9; color: #475569; }

    .ob-bubble {
      border-radius: 14px; padding: 10px 14px;
      font-size: 13.5px; line-height: 1.6; max-width: calc(100% - 46px);
    }
    .ob-msg.ob-user .ob-bubble  {
      background: linear-gradient(135deg, #0f766e 0%, #0d9488 100%);
      color: #fff; border-bottom-right-radius: 4px;
    }
    .ob-msg.ob-asst .ob-bubble  {
      background: #f8fafc; color: #1e293b;
      border: 1px solid #e2e8f0; border-bottom-left-radius: 4px;
    }

    /* Markdown elements inside bubble */
    .ob-bubble .ob-p  { margin: 0 0 6px; }
    .ob-bubble .ob-p:last-child { margin-bottom: 0; }
    .ob-bubble .ob-h1 { font-size: 16px; font-weight: 700; margin: 8px 0 4px; }
    .ob-bubble .ob-h2 { font-size: 14px; font-weight: 700; margin: 6px 0 3px; }
    .ob-bubble .ob-h3 { font-size: 13px; font-weight: 600; margin: 5px 0 3px; }
    .ob-bubble .ob-ul, .ob-bubble .ob-ol { margin: 4px 0 6px 18px; padding: 0; }
    .ob-bubble .ob-ul { list-style: disc; }
    .ob-bubble .ob-ol { list-style: decimal; }
    .ob-bubble li    { margin: 2px 0; }
    .ob-bubble .ob-hr { border: none; border-top: 1px solid #e2e8f0; margin: 8px 0; }
    .ob-bubble .ob-pre {
      background: #1e293b; color: #e2e8f0; border-radius: 8px;
      padding: 10px 12px; margin: 6px 0; overflow-x: auto; font-size: 12px;
    }
    .ob-bubble .ob-code {
      background: rgba(0,0,0,.08); border-radius: 4px;
      padding: 1px 5px; font-family: monospace; font-size: 12px;
    }
    .ob-msg.ob-user .ob-bubble .ob-code { background: rgba(255,255,255,.2); }
    .ob-bubble strong { font-weight: 700; }

    /* Typing indicator */
    .ob-typing {
      display: flex; gap: 6px; align-items: center;
      padding: 10px 14px; background: #f8fafc;
      border: 1px solid #e2e8f0; border-radius: 14px; border-bottom-left-radius: 4px;
      width: fit-content; max-width: calc(100% - 46px);
    }
    .ob-dot {
      width: 7px; height: 7px; border-radius: 50%; background: #94a3b8;
      animation: ob-bounce .9s infinite; flex-shrink: 0;
    }
    .ob-dot:nth-child(2) { animation-delay: .15s; }
    .ob-dot:nth-child(3) { animation-delay: .3s; }
    @keyframes ob-bounce {
      0%, 60%, 100% { transform: translateY(0); }
      30%           { transform: translateY(-5px); }
    }
    .ob-typing-status {
      font-size: 12px; color: #64748b; animation: ob-pulse 1.4s ease-in-out infinite;
      white-space: nowrap; overflow: hidden; text-overflow: ellipsis; max-width: 200px;
    }
    @keyframes ob-pulse {
      0%, 100% { opacity: 1; } 50% { opacity: 0.5; }
    }

    /* Empty state */
    .ob-empty {
      flex: 1; display: flex; flex-direction: column;
      align-items: center; justify-content: center; gap: 10px;
      color: #94a3b8; text-align: center; padding: 24px;
    }
    .ob-empty-icon {
      width: 52px; height: 52px; background: #f1f5f9; border-radius: 50%;
      display: flex; align-items: center; justify-content: center; margin-bottom: 4px;
    }
    .ob-empty p { font-size: 14px; color: #64748b; font-weight: 500; margin: 0; }
    .ob-empty span { font-size: 12px; color: #94a3b8; }

    /* Suggested prompts */
    .ob-suggestions { display: flex; flex-wrap: wrap; gap: 6px; padding: 0 16px 12px; }
    .ob-suggestion {
      font-size: 12px; padding: 5px 11px; border-radius: 20px;
      border: 1px solid #e2e8f0; background: #f8fafc; color: #475569;
      cursor: pointer; transition: all .15s; white-space: nowrap;
    }
    .ob-suggestion:hover { border-color: #0f766e; color: #0f766e; background: #f0fdfa; }

    /* Input area */
    .ob-input-area {
      padding: 12px 14px; border-top: 1px solid #e2e8f0;
      display: flex; gap: 8px; align-items: flex-end;
      background: #fff; flex-shrink: 0;
    }
    .ob-textarea {
      flex: 1; resize: none; border: 1.5px solid #e2e8f0;
      border-radius: 12px; padding: 9px 13px; font-size: 13.5px;
      font-family: inherit; outline: none; line-height: 1.5;
      max-height: 100px; overflow-y: auto; color: #1e293b;
      transition: border-color .15s;
    }
    .ob-textarea:focus { border-color: #0f766e; }
    .ob-textarea::placeholder { color: #94a3b8; }
    .ob-send {
      width: 38px; height: 38px; border-radius: 10px;
      background: linear-gradient(135deg, #0f766e 0%, #0d9488 100%);
      color: #fff; border: none; cursor: pointer; flex-shrink: 0;
      display: flex; align-items: center; justify-content: center;
      transition: opacity .15s, transform .15s; align-self: flex-end;
    }
    .ob-send:hover:not(:disabled) { opacity: .88; transform: scale(1.05); }
    .ob-send:disabled { opacity: .45; cursor: not-allowed; transform: none; }

    /* Backdrop on mobile */
    #ob-backdrop {
      display: none; position: fixed; inset: 0;
      background: rgba(0,0,0,.35); z-index: 999996;
    }
    @media (max-width: 480px) {
      #ob-panel { width: 100vw; }
      #ob-backdrop.ob-open { display: block; }
    }
  `;

  /* ── Build DOM ── */
  const styleEl = document.createElement('style');
  styleEl.textContent = css;
  document.head.appendChild(styleEl);

  // Backdrop
  const backdrop = document.createElement('div');
  backdrop.id = 'ob-backdrop';

  // Toggle button
  const toggle = document.createElement('button');
  toggle.id = 'ob-toggle';
  toggle.setAttribute('aria-label', 'Open chat');
  toggle.innerHTML = `<svg width="22" height="22" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2.2" stroke-linecap="round" stroke-linejoin="round"><path d="M21 15a2 2 0 0 1-2 2H7l-4 4V5a2 2 0 0 1 2-2h14a2 2 0 0 1 2 2z"/></svg>`;

  // Panel
  const panel = document.createElement('div');
  panel.id = 'ob-panel';
  panel.setAttribute('role', 'dialog');
  panel.setAttribute('aria-label', title);

  panel.innerHTML = `
    <div class="ob-header">
      <div class="ob-header-icon">
        <svg width="18" height="18" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2.2" stroke-linecap="round" stroke-linejoin="round"><circle cx="12" cy="12" r="3"/><path d="M12 1v4M12 19v4M4.22 4.22l2.83 2.83M16.95 16.95l2.83 2.83M1 12h4M19 12h4M4.22 19.78l2.83-2.83M16.95 7.05l2.83-2.83"/></svg>
      </div>
      <div class="ob-header-text">
        <div class="ob-header-title">${title}</div>
        <div class="ob-header-sub">${subtitle}</div>
      </div>
      <button class="ob-close" aria-label="Close chat">
        <svg width="14" height="14" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2.5" stroke-linecap="round"><line x1="18" y1="6" x2="6" y2="18"/><line x1="6" y1="6" x2="18" y2="18"/></svg>
      </button>
    </div>
    <div class="ob-messages" id="ob-messages">
      <div class="ob-empty" id="ob-empty">
        <div class="ob-empty-icon">
          <svg width="22" height="22" viewBox="0 0 24 24" fill="none" stroke="#94a3b8" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"><path d="M21 15a2 2 0 0 1-2 2H7l-4 4V5a2 2 0 0 1 2-2h14a2 2 0 0 1 2 2z"/></svg>
        </div>
        <p>How can I help you?</p>
        <span>Ask me anything about your data</span>
      </div>
    </div>
    <div class="ob-suggestions" id="ob-suggestions">
      <button class="ob-suggestion">Show all leads</button>
      <button class="ob-suggestion">Hot leads only</button>
      <button class="ob-suggestion">Qualify top leads</button>
    </div>
    <div class="ob-input-area">
      <textarea class="ob-textarea" id="ob-input" placeholder="Type your message…" rows="1"></textarea>
      <button class="ob-send" id="ob-send" disabled aria-label="Send">
        <svg width="16" height="16" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2.5" stroke-linecap="round" stroke-linejoin="round"><line x1="22" y1="2" x2="11" y2="13"/><polygon points="22 2 15 22 11 13 2 9 22 2"/></svg>
      </button>
    </div>
  `;

  document.body.appendChild(backdrop);
  document.body.appendChild(toggle);
  document.body.appendChild(panel);

  const messagesEl   = document.getElementById('ob-messages');
  const inputEl      = document.getElementById('ob-input');
  const sendBtn      = document.getElementById('ob-send');
  const suggestionsEl = document.getElementById('ob-suggestions');
  const emptyEl      = document.getElementById('ob-empty');

  /* ── Helpers ── */
  function openPanel() {
    isOpen = true;
    panel.classList.add('ob-open');
    backdrop.classList.add('ob-open');
    toggle.innerHTML = `<svg width="20" height="20" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2.5" stroke-linecap="round"><line x1="18" y1="6" x2="6" y2="18"/><line x1="6" y1="6" x2="18" y2="18"/></svg>`;
    setTimeout(() => inputEl.focus(), 280);
  }

  function closePanel() {
    isOpen = false;
    panel.classList.remove('ob-open');
    backdrop.classList.remove('ob-open');
    toggle.innerHTML = `<svg width="22" height="22" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2.2" stroke-linecap="round" stroke-linejoin="round"><path d="M21 15a2 2 0 0 1-2 2H7l-4 4V5a2 2 0 0 1 2-2h14a2 2 0 0 1 2 2z"/></svg>`;
  }

  function appendMessage(role, htmlContent) {
    if (emptyEl) emptyEl.style.display = 'none';
    const wrapper = document.createElement('div');
    wrapper.className = 'ob-msg ob-' + (role === 'user' ? 'user' : 'asst');
    const avatar = document.createElement('div');
    avatar.className = 'ob-avatar';
    avatar.textContent = role === 'user' ? 'U' : 'AI';
    const bubble = document.createElement('div');
    bubble.className = 'ob-bubble';
    if (role === 'user') {
      bubble.textContent = htmlContent; // plain text for user
    } else {
      bubble.innerHTML = htmlContent; // rendered markdown for assistant
    }
    wrapper.appendChild(avatar);
    wrapper.appendChild(bubble);
    messagesEl.appendChild(wrapper);
    messagesEl.scrollTop = messagesEl.scrollHeight;
    return bubble;
  }

  function showTyping(statusText) {
    const wrapper = document.createElement('div');
    wrapper.className = 'ob-msg ob-asst';
    wrapper.id = 'ob-typing-row';
    const avatar = document.createElement('div');
    avatar.className = 'ob-avatar';
    avatar.textContent = 'AI';
    const inner = document.createElement('div');
    inner.className = 'ob-typing';
    inner.innerHTML = '<div class="ob-dot"></div><div class="ob-dot"></div><div class="ob-dot"></div>';
    const statusEl = document.createElement('span');
    statusEl.id = 'ob-typing-status';
    statusEl.className = 'ob-typing-status';
    statusEl.textContent = statusText || 'Thinking\u2026';
    inner.appendChild(statusEl);
    wrapper.appendChild(avatar);
    wrapper.appendChild(inner);
    messagesEl.appendChild(wrapper);
    messagesEl.scrollTop = messagesEl.scrollHeight;
  }

  function updateTypingStatus(text) {
    const el = document.getElementById('ob-typing-status');
    if (el) el.textContent = text;
  }

  function removeTyping() {
    const el = document.getElementById('ob-typing-row');
    if (el) el.remove();
  }

  function autoResize() {
    inputEl.style.height = 'auto';
    inputEl.style.height = Math.min(inputEl.scrollHeight, 100) + 'px';
    sendBtn.disabled = !inputEl.value.trim();
  }

  /* ── Send message ── */
  async function send(text) {
    text = (text || inputEl.value).trim();
    if (!text || loading) return;
    inputEl.value = '';
    autoResize();
    sendBtn.disabled = true;
    suggestionsEl.style.display = 'none';

    appendMessage('user', text);
    history.push({ role: 'user', content: text });
    loading = true;
    showTyping('Thinking\u2026');

    var streamedText = '';
    var streamBubble = null;

    try {
      var res = await fetch(chatStreamUrl, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json', 'X-Api-Key': apiKey },
        body: JSON.stringify({
          message: text,
          history: history.slice(-12).map(function (h) { return { role: h.role, content: h.content }; })
        })
      });

      if (!res.ok || !res.body) throw new Error('stream_unavailable');

      var reader = res.body.getReader();
      var decoder = new TextDecoder();
      var buffer = '';

      while (true) {
        var chunk = await reader.read();
        if (chunk.done) break;
        buffer += decoder.decode(chunk.value, { stream: true });
        var parts = buffer.split('\n\n');
        buffer = parts.pop() || '';
        for (var i = 0; i < parts.length; i++) {
          var line = parts[i].trim();
          if (!line.startsWith('data: ')) continue;
          var evt;
          try { evt = JSON.parse(line.slice(6)); } catch (e) { continue; }

          if (evt.type === 'status' && evt.message) {
            updateTypingStatus(evt.message);
          } else if (evt.type === 'chunk' && evt.content) {
            if (!streamBubble) {
              removeTyping();
              streamBubble = appendMessage('assistant', '');
            }
            streamedText += evt.content;
            streamBubble.innerHTML = renderMarkdown(streamedText);
            messagesEl.scrollTop = messagesEl.scrollHeight;
          } else if (evt.type === 'done') {
            var finalAnswer = evt.answer || streamedText;
            if (!streamBubble) {
              removeTyping();
              streamBubble = appendMessage('assistant', '');
            }
            streamBubble.innerHTML = renderMarkdown(finalAnswer);
            history.push({ role: 'assistant', content: finalAnswer });
            streamedText = '';
            streamBubble = null;
            messagesEl.scrollTop = messagesEl.scrollHeight;
          } else if (evt.type === 'error') {
            throw new Error(evt.message || 'Agent error');
          }
        }
      }

      // Handle any remaining buffer
      if (buffer.trim().startsWith('data: ')) {
        try {
          var last = JSON.parse(buffer.trim().slice(6));
          if (last.type === 'done' && last.answer) {
            if (!streamBubble) { removeTyping(); streamBubble = appendMessage('assistant', ''); }
            streamBubble.innerHTML = renderMarkdown(last.answer);
            history.push({ role: 'assistant', content: last.answer });
          }
        } catch (e) {}
      }

      // If stream completed but no done event received yet
      if (streamedText && !history[history.length - 1]?.content?.length) {
        history.push({ role: 'assistant', content: streamedText });
      }

    } catch (err) {
      // Fallback to non-streaming
      try {
        removeTyping();
        showTyping('Thinking\u2026');
        var fb = await fetch(chatUrl, {
          method: 'POST',
          headers: { 'Content-Type': 'application/json', 'X-Api-Key': apiKey },
          body: JSON.stringify({
            message: text,
            history: history.slice(-12).map(function (h) { return { role: h.role, content: h.content }; })
          })
        });
        var data = await fb.json().catch(function () { return {}; });
        removeTyping();
        var answer = (fb.ok && data.answer) ? data.answer : (data.error || 'Sorry, something went wrong.');
        appendMessage('assistant', renderMarkdown(answer));
        history.push({ role: 'assistant', content: answer });
      } catch (e) {
        removeTyping();
        appendMessage('assistant', renderMarkdown('Unable to connect. Please check your connection and try again.'));
      }
    }

    loading = false;
    sendBtn.disabled = !inputEl.value.trim();
    inputEl.focus();
  }

  /* ── Events ── */
  toggle.addEventListener('click', function () { isOpen ? closePanel() : openPanel(); });
  backdrop.addEventListener('click', closePanel);
  panel.querySelector('.ob-close').addEventListener('click', closePanel);
  sendBtn.addEventListener('click', function () { send(); });
  inputEl.addEventListener('input', autoResize);
  inputEl.addEventListener('keydown', function (e) {
    if (e.key === 'Enter' && !e.shiftKey) { e.preventDefault(); send(); }
  });
  suggestionsEl.querySelectorAll('.ob-suggestion').forEach(function (btn) {
    btn.addEventListener('click', function () { send(btn.textContent); });
  });
})();
