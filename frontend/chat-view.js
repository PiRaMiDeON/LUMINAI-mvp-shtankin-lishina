/* Replacement chat renderer. app.js remains the owner of state and network actions. */
(function () {
  'use strict';

  const get = (name, fallback) => (typeof window[name] === 'function' ? window[name] : fallback);
  const escHtml = typeof esc === 'function' ? esc : (value = '') => String(value).replace(/[&<>"']/g, c => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));
  const time = typeof dt === 'function' ? dt : (value => value ? new Date(value).toLocaleTimeString([], { hour: '2-digit', minute: '2-digit' }) : '');
  const statusLabels = typeof STATUS === 'object' ? STATUS : (window.STATUS || {});
  const stateRef = () => typeof state === 'object' ? state : (window.state || {});

  function safeArray(value) { return Array.isArray(value) ? value : []; }
  function statusText(value) { return statusLabels[value] || value || 'Request'; }
  function statusTag(value) { return value ? `<span class="pill status-${escHtml(value)}">${escHtml(statusText(value))}</span>` : ''; }
  function currentTitle(state) {
    return state.detail?.title || state.chatOrder?.title || state.chatData?.order?.title || 'Client chat';
  }
  function orderData(state) {
    return state.chatData?.order || state.chatOrder || state.detail || {};
  }
  function briefData(state) {
    const order = orderData(state);
    return order.brief || state.chatBrief || {};
  }
  function checklistMarkup(brief) {
    const items = safeArray(brief.checklist);
    if (!items.length) return '<div class="chat-context-empty">Brief checklist will appear when the request has been reviewed.</div>';
    return items.map(item => {
      const value = typeof item === 'string' ? { label: item } : item;
      const state = value.state || (value.done ? 'done' : 'pending');
      return `<div class="chat-check ${escHtml(state)}"><span class="chat-check-mark">${state === 'done' ? '✓' : state === 'active' ? '…' : ''}</span><span>${escHtml(value.label || value.text || '')}</span></div>`;
    }).join('');
  }
  function teamMarkup(order) {
    const team = safeArray(order.team || order.agents);
    if (!team.length) team.push(...['Intake','Manager','Executor','Controller'].map(name=>({name})));
    return `<div class="chat-agents"><span class="chat-agent-stack">${team.slice(0, 4).map(member => `<span class="avatar">${escHtml(String(member.initials || member.name || '?').slice(0, 1).toUpperCase())}</span>`).join('')}</span><span>${team.length} agent${team.length === 1 ? '' : 's'}</span></div>`;
  }
  function workflow(status) {
    const stages = [
      ['new', 'Request'], ['waiting_client', 'Clarify'], ['in_work', 'Work and check'], ['delivered', 'Deliver']
    ];
    const rank = status === 'new' ? 0 : status === 'waiting_client' || status === 'negotiating' ? 1 : status === 'delivered' ? 3 : 2;
    return stages.map(([key, label], index) => `${index ? `<span class="workflow-line ${index <= rank ? 'is-complete' : ''}"></span>` : ''}<span class="workflow-step ${index < rank ? 'done' : ''} ${index === rank ? 'current' : ''}"><i class="workflow-dot"></i><span>${label}</span></span>`).join('');
  }
  function messageMarkup(message) {
    const client = message.role === 'client';
    const label = client ? 'You' : (message.author_name || message.agent_name || 'Manager');
    const meta = `<div class="chat-meta"><strong>${escHtml(label)}</strong><span>${escHtml(message.label || (client ? '' : 'Brief'))}</span>${message.created_at ? `<span>${escHtml(time(message.created_at))}</span>` : ''}</div>`;
    return `<div class="chat-message ${client ? 'client' : 'agent'}">${client ? '' : '<span class="avatar">M</span>'}<div class="chat-message-body">${meta}<div class="chat-bubble">${escHtml(message.text || '')}</div>${message.chip ? `<div class="chat-chip">${escHtml(message.chip)}</div>` : ''}</div></div>`;
  }
  function contextMarkup(state) {
    const order = orderData(state);
    const brief = briefData(state);
    const checklist = safeArray(brief.checklist);
    const done = checklist.filter(item => typeof item === 'object' ? item.done || item.state === 'done' : false).length;
    const progress = brief.progress == null ? (checklist.length ? Math.round(done / checklist.length * 100) : 0) : Number(brief.progress);
    const hasAny = brief.title || brief.summary || brief.description || order.category || order.expected || order.files || checklist.length;
    if (!hasAny) return `<aside class="chat-context"><div class="context-heading"><span>Brief</span><span>${escHtml(order.id ? String(order.id).slice(0, 8).toUpperCase() : '')}</span></div><p class="chat-context-empty">Brief details will appear here when available.</p></aside>`;
    return `<aside class="chat-context"><div class="context-heading"><span>Brief</span><span>${escHtml(order.id ? String(order.id).slice(0, 8).toUpperCase() : '')}</span></div><section class="brief-card"><h2>${escHtml(brief.title || order.title || 'Brief')}</h2><p>${escHtml(brief.summary || brief.description || '')}</p>${brief.progress != null || checklist.length ? `<div class="brief-progress"><span style="width:${Math.max(0, Math.min(100, progress))}%"></span></div><div class="brief-foot">${escHtml(brief.progress_label || `Checking the brief${checklist.length ? `, ${done} of ${checklist.length} items` : ''}`)}</div>` : ''}</section><div class="context-rows">${order.category ? `<div class="context-row"><span>Category</span><strong>${escHtml(statusLabels[order.category] || order.category)}</strong></div>` : ''}${order.expected ? `<div class="context-row"><span>Expected</span><strong>${escHtml(order.expected)}</strong></div>` : ''}${order.files ? `<div class="context-row"><span>Files</span><strong>${escHtml(String(order.files))}</strong></div>` : ''}</div>${checklist.length ? `<div class="check-heading">Brief checklist</div>${checklistMarkup(brief)}` : ''}</aside>`;
  }

  function renderChatVisual() {
    const state = stateRef();
    document.body.classList.toggle('theme-light', state.theme === 'light');
    const id = state.chatId;
    const status = state.chatStatus;
    const order = orderData(state);
    const messages = safeArray(state.chatMessages);
    const title = currentTitle(state);
    const transcript = messages.length ? messages.map(messageMarkup).join('')+(status==='qa'?'<div class="chat-message agent"><span class="avatar">C</span><div class="chat-processing"><i></i><i></i><i></i> Controller is checking the draft against your brief…</div></div>':'') : '<div class="chat-context-empty">Your messages will appear here.</div>';
    const prefix = 'luminai-chat:';
    const storedRequests = Object.keys(localStorage).filter(key => key.startsWith(prefix)).map(key => {
      const requestId = key.slice(prefix.length);
      return { id: requestId, title: localStorage.getItem('luminai-title:' + requestId) || 'Request ' + requestId.slice(0,8), created: localStorage.getItem('luminai-created:' + requestId) };
    });
    const today = new Date();
    const start = new Date(today.getFullYear(), today.getMonth(), today.getDate());
    const week = new Date(start);
    week.setDate(start.getDate() - (start.getDay() + 6) % 7);
    const group = date => { const stamp = Date.parse(date); return stamp >= start ? 'Today' : stamp >= week ? 'This week' : 'Earlier'; };
    const requestItem = id ? `<button class="request-link active" type="button">${escHtml(title)}</button>` : '<div class="chat-context-empty">Your requests appear here.</div>';
    const formDisabled = state.chatBusy || !id || !state.chatSecret;
    const app = document.querySelector('#app');
    if (!app) return;
    app.innerHTML = `<div class="chat-view"><div class="chat-layout"><aside class="chat-sidebar"><div class="brand"><div class="brand-name">luminai</div></div><button class="primary chat-new" type="button" data-chat-action="new">New request</button><input class="chat-search" placeholder="Search requests" disabled><div class="group-label">This browser</div><div class="request-list">${requestItem}${['Today','This week','Earlier'].map(bucket=>{const rows=storedRequests.filter(r=>r.id!==id&&group(r.created)===bucket);return rows.length?`<div class="chat-group-label">${bucket}</div>${rows.map(r=>`<button class="request-link" data-local-chat="${escHtml(r.id)}">${escHtml(r.title)}</button>`).join('')}`:''}).join('')}</div><div class="team-list"><div class="group-label">Your team</div>${['Intake','Manager','Executor','Controller','Dispatcher'].map(name=>`<div class="team-row"><span class="avatar">${name[0]}</span><span>${name}</span><small>${({new: name==='Intake'?'reviewing…':'queued',negotiating:name==='Manager'?'clarifying…':'queued',waiting_client:name==='Manager'?'waiting':'queued',in_work:name==='Executor'?'working…':'queued',qa:name==='Controller'?'checking…':'done',delivered:'done'})[status]||'queued'}</small></div>`).join('')}</div><div class="side-bottom"><div class="local-pill"><span class="avatar">G</span><span class="user-meta">Guest<small>Saved in this browser.</small></span></div></div></aside><main class="chat-main"><div class="mobile-head"><span class="brand-name">luminai</span><button class="text-button" type="button" data-chat-action="new">New request</button></div><header class="chat-top"><div class="chat-order-name">${escHtml(title)} ${statusTag(status)}</div>${teamMarkup(order)}</header><div class="chat-workflow">${workflow(status)}</div><section class="chat-transcript">${transcript}</section><div class="chat-composer-wrap"><form class="chat-composer" data-chat-form><textarea name="text" rows="1" placeholder="Reply to the Manager..." ${formDisabled ? 'disabled' : ''}></textarea><div class="chat-composer-actions"><div class="chat-composer-left"><button class="chat-tool" type="button" disabled title="File attachments are not available yet">⌕&nbsp; Attach</button><button class="chat-tool chat-mic" type="button" disabled aria-label="Voice input" title="Voice input is not available"><svg viewBox="0 0 24 24" width="20" height="20" fill="none" stroke="currentColor" stroke-width="1.7" aria-hidden="true"><rect x="9" y="2" width="6" height="13" rx="3"/><path d="M6 10v2a6 6 0 0 0 12 0v-2M12 18v4m-4 0h8"/></svg></button></div><button class="chat-send" type="submit" aria-label="Send message" ${formDisabled ? 'disabled' : ''}>↑</button></div></form><div class="chat-footnote">Agents can make mistakes. The Controller checks every result against your brief before you get it.</div></div></main>${contextMarkup(state)}</div></div>`;
    const form = app.querySelector('[data-chat-form]');
    if (form) form.addEventListener('submit', sendChatMessage);
    app.querySelectorAll('[data-local-chat]').forEach(button=>button.addEventListener('click',()=>{location.href='/chat?id='+encodeURIComponent(button.dataset.localChat)}));
    app.querySelectorAll('[data-chat-action="new"]').forEach(button => button.addEventListener('click', showNewRequest));
    const toolbar = document.createElement('div');
    toolbar.className = 'chat-tools';
    toolbar.innerHTML = `<button class="icon-btn" type="button" aria-label="Toggle theme" title="Toggle theme">${state.theme === 'dark' ? '☼' : '◐'}</button>${order.artifact_available ? '<button type="button" class="secondary" data-result>Download result</button>' : ''}`;
    toolbar.firstElementChild.addEventListener('click', () => { setTheme(state.theme === 'dark' ? 'light' : 'dark'); renderChatVisual(); });
    toolbar.querySelector('[data-result]')?.addEventListener('click', downloadChatArtifact);
    const top = app.querySelector('.chat-top');
    top.append(toolbar);
    const menu = document.createElement('button');
    menu.className = 'chat-mobile-menu';
    menu.type = 'button';
    menu.setAttribute('aria-label', 'Requests');
    menu.setAttribute('aria-expanded', 'false');
    menu.innerHTML = '<span aria-hidden="true"></span>';
    const rail = app.querySelector('.chat-sidebar');
    rail.id = 'chat-requests';
    menu.setAttribute('aria-controls', rail.id);
    menu.addEventListener('click', () => {
      menu.setAttribute('aria-expanded', String(rail.classList.toggle('is-open')));
    });
    top.prepend(menu);
  }

  window.renderChatVisual = renderChatVisual;
})();
