const $ = (sel) => document.querySelector(sel);

const grid = $('#grid');
const statusEl = $('#status');
const tpl = $('#jobCardTpl');

const container = $('#container');
const ptr = $('#ptr');
const ptrIcon = $('#ptrIcon');
const ptrGlyph = $('#ptrGlyph');
const ptrText = $('#ptrText');

const askDlg = $('#askDlg');
const askForm = $('#askForm');
const askText = $('#askText');
const askJobTitle = $('#askJobTitle');
const askSendBtn = $('#askSendBtn');
const askCancelBtn = $('#askCancelBtn');
const toastEl = $('#toast');

let currentAskJob = null;

const BUILD = 'nl-v16';

const fmt = new Intl.DateTimeFormat(undefined, {
  weekday: 'short',
  year: 'numeric',
  month: '2-digit',
  day: '2-digit',
  hour: '2-digit',
  minute: '2-digit',
});

function fmtMs(ms) {
  if (!ms) return '—';
  try {
    return fmt.format(new Date(ms));
  } catch {
    return String(ms);
  }
}

function pillClass(enabled) {
  return enabled ? 'ok' : 'off';
}

function pillText(enabled) {
  return enabled ? 'Aan' : 'Uit';
}

function closeAsk(){
  if (!askDlg) return;
  if (askDlg.close) askDlg.close();
  else askDlg.removeAttribute?.('open');
}

function openAsk(job){
  currentAskJob = job;
  askJobTitle.textContent = job?.name ? `Job: ${job.name}` : '';
  askText.value = '';
  if (askDlg?.showModal) askDlg.showModal();
  else askDlg?.setAttribute?.('open','');
  setTimeout(() => askText?.focus?.(), 50);
}

let toastTimer = null;
function toast(msg){
  if (!toastEl) return;
  toastEl.textContent = msg;
  toastEl.classList.add('show');
  if (toastTimer) clearTimeout(toastTimer);
  toastTimer = setTimeout(()=>toastEl.classList.remove('show'), 2000);
}

async function sendAsk(){
  if (!currentAskJob) return;
  const question = (askText?.value || '').trim();
  if (!question) return;

  // Immediately close the popup to keep UX snappy.
  // Disable controls to prevent double-sends while the request is in flight.
  askSendBtn.disabled = true;
  askCancelBtn.disabled = true;
  askText.disabled = true;
  closeAsk();
  toast('Verzonden');

  try{
    const res = await fetch('/api/ask', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ jobId: currentAskJob.id, question })
    });
    const data = await res.json();
    if (!data.ok) throw new Error(data.error || 'Unknown error');
  } catch(err){
    // Re-open dialog so the user can retry if needed.
    openAsk(currentAskJob);
    alert(`Kon niet versturen: ${String(err?.message || err)}`);
  } finally {
    askSendBtn.disabled = false;
    askCancelBtn.disabled = false;
    askText.disabled = false;
    askSendBtn.textContent = 'Verstuur';
  }
}

if (askCancelBtn){
  askCancelBtn.addEventListener('click', closeAsk);
}

// Close on ESC (dialog cancel event)
if (askDlg){
  askDlg.addEventListener('cancel', (e)=>{
    e.preventDefault();
    closeAsk();
  });
  // Close when clicking backdrop (native <dialog> only)
  askDlg.addEventListener('click', (e)=>{
    if (e.target === askDlg) closeAsk();
  });
}

if (askForm){
  askForm.addEventListener('submit', (e)=>{
    e.preventDefault();
    sendAsk();
  });
}

function render(jobs, meta = {}) {
  grid.innerHTML = '';

  const last = meta.fetchedAt ? fmt.format(new Date(meta.fetchedAt)) : '—';
  statusEl.innerHTML = `
    <div><strong>${jobs.length}</strong> jobs</div>
    <div>Laatst ververst: <strong>${last}</strong></div>
    <div class="muted">Auto refresh: 60s · build: ${BUILD}</div>
  `;

  for (const job of jobs) {
    const node = tpl.content.cloneNode(true);
    node.querySelector('.cardTitle').textContent = job.name || 'Unnamed job';

    const askBtn = node.querySelector('.askBtn');
    if (askBtn) askBtn.addEventListener('click', () => openAsk(job));

    const pill = node.querySelector('.pill');
    pill.textContent = pillText(job.enabled);
    pill.classList.add(pillClass(job.enabled));

    node.querySelector('.schedule').textContent = job.scheduleLabel || '—';
    node.querySelector('.nextRun').textContent = fmtMs(job.nextRunAtMs);
    node.querySelector('.target').textContent = job.sessionTargetLabel || job.sessionTarget || '—';

    node.querySelector('.json').textContent = JSON.stringify(job, null, 2);

    grid.appendChild(node);
  }
}

function renderSkeleton(n = 6){
  grid.innerHTML = '';
  // ensure no leftover status text like "Loading…" remains
  statusEl.textContent = '';
  for (let i=0;i<n;i++){
    const card = document.createElement('article');
    card.className = 'card skeleton';
    card.innerHTML = `
      <div class="cardHeader">
        <div style="flex:1">
          <div class="skelLine skelTitle"></div>
          <div class="skelLine skelTitle" style="width:62%"></div>
        </div>
        <div class="skelHeaderRight">
          <div class="skelCircle"></div>
          <div class="skelPill"></div>
        </div>
      </div>

      <div class="skelRow">
        <div class="skelLine skelLabel"></div>
        <div class="skelLine skelValue"></div>
      </div>
      <div class="skelRow">
        <div class="skelLine skelLabel"></div>
        <div class="skelLine skelValue" style="width:48%"></div>
      </div>
      <div class="skelRow">
        <div class="skelLine skelLabel"></div>
        <div class="skelLine skelValue" style="width:52%"></div>
      </div>
      <div class="skelRow">
        <div class="skelLine skelDetail"></div>
      </div>
    `;
    grid.appendChild(card);
  }
}

async function refresh({ showIndicator = true } = {}) {
  // Clear any leftover status text
  statusEl.textContent = '';

  // Show refreshing indicator at top (also used for first load)
  if (showIndicator && ptr) {
    pulled = THRESH + 1;
    ptrSet('spin');
  }

  renderSkeleton();

  try {
    const res = await fetch('/api/jobs', { cache: 'no-store' });
    const data = await res.json();
    if (!data.ok) throw new Error(data.error || 'Unknown error');
    render(data.jobs || [], { fetchedAt: Date.now() });
  } catch (err) {
    statusEl.innerHTML = `<div style="color: var(--err)">Error: ${String(err?.message || err)}` + `</div>`;
  } finally {
    // Let caller hide the indicator, but default to hiding after a short beat
    if (showIndicator && ptr) setTimeout(() => ptrSet('hide'), 180);
  }
}

// Pull-to-refresh (simple iOS-friendly implementation)
let ptrActive = false;
let startY = 0;
let pulled = 0;
let ready = false;
const THRESH = 70;
// Align arrow rotation with the release threshold.
// When pulled reaches THRESH, arrow should be at ~180°.
const MAX_PULL = THRESH;

function hapticTick(){
  // iOS Safari/PWA generally does NOT support vibration; this will work on some Android browsers.
  if (navigator.vibrate) navigator.vibrate(12);
  // visual fallback
  if (ptr){
    ptr.classList.remove('pulse');
    // force reflow
    void ptr.offsetWidth;
    ptr.classList.add('pulse');
    setTimeout(()=>ptr.classList.remove('pulse'), 220);
  }
}

function setArrowRotation(){
  if (!ptrGlyph) return;
  const p = Math.max(0, Math.min(pulled, MAX_PULL));
  const deg = Math.round((p / MAX_PULL) * 180); // rotate up to 180°
  ptrGlyph.style.transform = `rotate(${deg}deg)`;
}

function ptrSet(state){
  if (!ptr) return;

  if (state === 'hide'){
    pulled = 0;
    ready = false;
    ptr.classList.remove('show');
    ptrIcon?.classList.remove('spin');
    if (ptrGlyph) {
      ptrGlyph.textContent = '↓';
      ptrGlyph.style.transform = 'rotate(0deg)';
    }
    if (ptrText) ptrText.textContent = 'Trek om te verversen';
    return;
  }

  ptr.classList.add('show');

  if (state === 'pull'){
    ptrIcon?.classList.remove('spin');

    const nowReady = pulled > THRESH;
    if (nowReady !== ready){
      ready = nowReady;
      hapticTick();
    }

    if (ptrGlyph) ptrGlyph.textContent = '↓';
    setArrowRotation();
    if (ptrText) ptrText.textContent = nowReady ? 'Laat los om te verversen' : 'Trek om te verversen';
  }

  if (state === 'spin'){
    ptrIcon?.classList.add('spin');
    if (ptrText) ptrText.textContent = 'Bezig met verversen…';
  }
}

// (ptr transitionend hard-hide removed)

if (container){
  container.addEventListener('touchstart', (e)=>{
    if (container.scrollTop > 0) return;
    ptrActive = true;
    startY = e.touches[0].clientY;
    pulled = 0;
  }, { passive: true });

  container.addEventListener('touchmove', (e)=>{
    if (!ptrActive) return;
    if (container.scrollTop > 0) return;
    const y = e.touches[0].clientY;
    pulled = Math.max(0, y - startY);
    if (pulled > 10) ptrSet('pull');
  }, { passive: true });

  container.addEventListener('touchend', async ()=>{
    if (!ptrActive) return;
    ptrActive = false;
    if (pulled > THRESH){
      ptrSet('spin');
      await refresh({ showIndicator: false });
    }
    ptrSet('hide');
  }, { passive: true });
}

document.title = 'Clawdy Jobs';

// Theme-color is declared in HTML with media queries; keep JS free of it.

// PWA
if ('serviceWorker' in navigator) {
  window.addEventListener('load', async () => {
    try {
      await navigator.serviceWorker.register('/sw.js');
    } catch {
      // ignore
    }
  });
}

await refresh({ showIndicator: true });
setInterval(() => refresh({ showIndicator: true }), 60_000);
