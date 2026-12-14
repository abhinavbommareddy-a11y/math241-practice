/* UMD Testbank Practice — vanilla JS, data from data/data.js (window.DATA) */
(() => {
const D = window.DATA;
const $ = s => document.querySelector(s);
const esc = s => String(s ?? '').replace(/[&<>"]/g, c => ({'&':'&amp;','<':'&lt;','>':'&gt;','"':'&quot;'}[c]));
const IMG = 'data/img/';
const QBY = new Map(D.q.map(q => [q.id, q]));
const SEMR = {'Winter':0, 'Spring':1, 'Summer I':2, 'Summer II':3, 'Fall':4};
const recency = (a, b) => { const A = D.exams[a.e], B = D.exams[b.e];      // newest first
  return ((B.y||0) - (A.y||0)) || ((SEMR[B.sem] ?? 0) - (SEMR[A.sem] ?? 0)) || ((B.t === 'Final') - (A.t === 'Final')) || ((B.num||0) - (A.num||0)) || (a.e - b.e) || (a.n - b.n); };
const UNIT = new Map();   // id -> {u, k}
for (const [c, info] of Object.entries(D.courses)) {
  const by = new Map();
  for (const q of D.q) if (q.c === c) { let u = info.topics.indexOf(q.tp[0]) + 1; if (u < 1) u = info.topics.length + 1; (by.get(u) || by.set(u, []).get(u)).push(q); }
  for (const [u, L] of by) L.sort(recency).forEach((q, i) => UNIT.set(q.id, {u, k: i + 1}));
}
const num = q => { const x = UNIT.get(q.id); return x ? `${x.u}.${x.k}` : ''; };
const examLabel = e => `${e.sem || ''} ${e.y || ''} ${e.t}${e.num ? ' ' + e.num : ''}`.trim();

/* ---------- persistent state ---------- */
const KEY = 'math241-practice-v1';
const S = Object.assign({grades:{}, theta:{}, qd:{}, srs:{}, step:0, ui:{}}, JSON.parse(localStorage.getItem(KEY) || '{}'));
const save = () => localStorage.setItem(KEY, JSON.stringify(S));
const sig = x => 1 / (1 + Math.exp(-x));
const tkey = (c, t) => c + '|' + t;
const theta = (c, t) => S.theta[tkey(c, t)] ?? 0;
const diff = q => q.d0 + (S.qd[q.id] || 0);
const lastGrade = id => { const g = S.grades[id]; return g && g.length ? g[g.length - 1].s : null; };
const topicStats = (c, t) => {
  let n = 0, sum = 0;
  for (const q of D.q) if (q.c === c && q.tp.includes(t) && S.grades[q.id]) for (const g of S.grades[q.id]) { n++; sum += g.s; }
  // shown mastery starts at 0% and grows with evidence; theta (the Elo skill) still drives adaptive picking
  return {n, acc: n ? sum / n : null, mastery: n ? sig(theta(c, t)) * n / (n + 4) : 0};
};

/* ---------- UI state ---------- */
if (S.ui && !S.ui.unitOrder) { S.ui.order = 'unit'; S.ui.unitOrder = 1; }   // one-time switch to the new default order
const U = Object.assign({course: Object.keys(D.courses)[0], mode:'standard', order:'unit', topics:null,
  types:['Midterm','Final'], y0:null, y1:null, cats:['hh','ch','cc','ha','none'], textOnly:false}, S.ui);
if (!U.diff) U.diff = ['1','2','3','4'];
const CATS = {hh:'Human work · human answer', ch:'Claude work · human answer', cc:'Claude work · Claude answer*', ha:'Human answer only', none:'No solution yet'};
const catOf = q => q.cat || 'none';
let askGrade = false, showList = !!S.ui.showList, showViz = true, reviewing = false, pool = [], idx = 0, cur = null, showSol = false, why = '', listLimit = 120, showScan = false;

/* ---------- Markdown + LaTeX rendering ---------- */
function tex(src, display){
  if (!window.katex) return esc(display ? `$$${src}$$` : `$${src}$`);
  try { return katex.renderToString(src, {displayMode: display, throwOnError: false, strict: 'ignore'}); }
  catch { return `<span class="mathfail">${esc(src)}</span>`; }
}
function inlineMd(t){
  return esc(t).replace(/\*\*(.+?)\*\*/g, '<b>$1</b>').replace(/(^|[^*])\*([^*\n]+)\*/g, '$1<i>$2</i>');
}
function md(src){
  // pull math out first so markdown never touches it
  const math = [];
  const hold = (m, d) => { math.push([m, d]); return `\u0000${math.length-1}\u0000`; };
  let t = String(src)
    .replace(/\\\$/g, '\u0001')   // escaped dollar sign (money), not a math delimiter
    .replace(/\$\$([\s\S]+?)\$\$|\\\[([\s\S]+?)\\\]/g, (_, a, b) => hold(a ?? b, true))
    .replace(/\$([^$\n]+?)\$|\\\(([\s\S]+?)\\\)/g, (_, a, b) => hold(a ?? b, false));
  const html = t.split(/\n{2,}/).map(par => {
    const lines = par.split('\n');
    if (lines.every(l => /^\s*[-*]\s+/.test(l))) return '<ul>' + lines.map(l => `<li>${inlineMd(l.replace(/^\s*[-*]\s+/, ''))}</li>`).join('') + '</ul>';
    return `<p>${lines.map(inlineMd).join('<br>')}</p>`;
  }).join('');
  return html.replace(/\u0000(\d+)\u0000/g, (_, i) => tex(math[+i][0].replace(/\u0001/g, '\\$'), math[+i][1])).replace(/\u0001/g, '$');
}

function persistUI(){ S.ui = {course:U.course, mode:U.mode, order:U.order, topics:U.topics, types:U.types, y0:U.y0, y1:U.y1, cats:U.cats, textOnly:U.textOnly, known:U.known, showList, unitOrder:1}; save(); }

/* ---------- filters ---------- */
function courseQs(){ return D.q.filter(q => q.c === U.course); }
const DBAND = d => d == null ? null : d <= 3 ? '1' : d <= 5 ? '2' : d <= 7 ? '3' : '4';
const DNAME = {1:'Easy', 2:'Medium', 3:'Hard', 4:'Hardest'};
function diffPill(q, sm){
  if (q.df == null) return '';
  const b = DBAND(q.df);
  return `<span class="dpill d${b}${sm ? ' sm' : ''}" title="${esc(DNAME[b] + ' · ' + q.df + '/10' + (q.dr ? ': ' + q.dr : ''))}">${sm ? q.df : DNAME[b] + ' ' + q.df + '/10'}</span>`;
}
function filtered(){
  const tps = new Set(U.topics);
  return courseQs().filter(q => {
    const e = D.exams[q.e];
    if (!U.types.includes(e.t === 'Final' ? 'Final' : 'Midterm')) return false;
    if (U.y0 && e.y < U.y0) return false;
    if (U.y1 && e.y > U.y1) return false;
    if (!U.cats.includes(catOf(q))) return false;
    if (U.textOnly && !q.qt) return false;
    if (q.df != null && U.diff.length < 4 && !U.diff.includes(DBAND(q.df))) return false;
    return q.tp.some(t => tps.has(t));
  });
}
function seeded(arr, seed){ // stable shuffle per session
  const a = arr.slice(); let s = seed;
  for (let i = a.length - 1; i > 0; i--) { s = (s * 9301 + 49297) % 233280; const j = Math.floor(s / 233280 * (i + 1)); [a[i], a[j]] = [a[j], a[i]]; }
  return a;
}
let SEED = Math.floor(Math.random() * 1e5);
function ordered(list){
  const k = q => D.exams[q.e];
  if (U.order === 'unit') return list.slice().sort((a,b) => (UNIT.get(a.id).u - UNIT.get(b.id).u) || (UNIT.get(a.id).k - UNIT.get(b.id).k));
  if (U.order === 'hard') return list.slice().sort((a,b) => ((b.df ?? 0) - (a.df ?? 0)) || recency(a, b));
  if (U.order === 'easy') return list.slice().sort((a,b) => ((a.df ?? 99) - (b.df ?? 99)) || recency(a, b));
  if (U.order === 'newest') return list.slice().sort(recency);
  if (U.order === 'oldest') return list.slice().sort((a,b) => recency(b, a));
  if (U.order === 'exam') return list.slice().sort((a,b) => (k(b).y - k(a).y) || a.e - b.e || a.n - b.n);
  return seeded(list, SEED);
}

function renderFilters(){
  const sel = $('#f-course');
  sel.innerHTML = Object.entries(D.courses).map(([c, v]) =>
    `<option value="${c}" ${c===U.course?'selected':''}>${c.replace(/(\D+)(\d+)/,'$1 $2')} — ${esc(v.name)} (${v.count})</option>`).join('');
  const C = D.courses[U.course];
  if (!U.topics || !U.topics.every(t => C.topics.includes(t))) U.topics = C.topics.slice();
  // topics added since the selection was saved start out selected
  const known = U.known || U.topics;   // older saves have no list of known topics: treat the saved selection as known (one-time reset)
  for (const t of C.topics) if (!known.includes(t) && !U.topics.includes(t)) U.topics.push(t);
  U.known = C.topics.slice();
  const qs = courseQs();
  const cnt = t => qs.filter(q => q.tp.includes(t)).length;
  $('#f-topics').innerHTML = C.topics.map(t => {
    const st = topicStats(U.course, t);
    const bar = U.mode === 'adaptive' ? `<span class="bar" title="Mastery ${Math.round(st.mastery*100)}%"><i style="width:${Math.round(st.mastery*100)}%;background:${mcol(st.mastery)}"></i></span>` : '';
    return `<label class="topic"><input type="checkbox" value="${esc(t)}" ${U.topics.includes(t)?'checked':''}><span><span class="unum sm">${C.topics.indexOf(t) + 1}</span>${esc(t)}</span><span class="n">${cnt(t)}</span>${bar}</label>`;
  }).join('');
  const ys = qs.map(q => D.exams[q.e].y).filter(Boolean);
  $('#f-y0').min = $('#f-y1').min = Math.min(...ys); $('#f-y0').max = $('#f-y1').max = Math.max(...ys);
  $('#f-y0').placeholder = Math.min(...ys); $('#f-y1').placeholder = Math.max(...ys);
  $('#f-y0').value = U.y0 || ''; $('#f-y1').value = U.y1 || '';
  document.querySelectorAll('#f-type input').forEach(i => i.checked = U.types.includes(i.value));
  document.querySelectorAll('#f-diff input').forEach(i => i.checked = U.diff.includes(i.value));
  document.querySelectorAll('#f-cat input').forEach(i => i.checked = U.cats.includes(i.value));
  const cc = {}; for (const q of qs) cc[catOf(q)] = (cc[catOf(q)] || 0) + 1;
  document.querySelectorAll('#f-cat label').forEach(l => { const v = l.querySelector('input').value; let n = l.querySelector('.n'); if (!n) { n = document.createElement('span'); n.className = 'n'; l.append(n); } n.textContent = cc[v] || 0; });
  $('#f-text').checked = !!U.textOnly; $('#f-order').value = U.order;
  document.querySelectorAll('#f-mode button').forEach(b => b.classList.toggle('on', b.dataset.mode === U.mode));
  $('#std-opts').hidden = U.mode !== 'standard';
  $('#list-wrap').hidden = U.mode !== 'standard' || !showList;
  $('#b-list').classList.toggle('on', showList); $('#b-list').hidden = U.mode !== 'standard';
  const nt = U.topics.length, NT = C.topics.length;
  $('#c-topics').textContent = nt === NT ? 'All topics' : nt === 0 ? 'No topics' : nt === 1 ? U.topics[0] : `${nt} of ${NT} topics`;
  $('#c-topics').parentElement.classList.toggle('on', nt !== NT);
  const nc = U.cats.length;
  $('#c-cats').textContent = nc === 5 ? 'All answer types' : nc === 0 ? 'No answer types' : nc === 1 ? CATS[U.cats[0]].replace('*','') : `${nc} answer types`;
  $('#c-cats').parentElement.classList.toggle('on', nc !== 5 || U.textOnly);
  const ord = {unit:'By unit', random:'Shuffled', newest:'Newest first', oldest:'Oldest first', exam:'By exam', hard:'Hardest first', easy:'Easiest first'}[U.order];
  $('#c-more').textContent = U.mode === 'adaptive' ? 'Adaptive' : ord + (U.types.length < 2 ? ' · ' + U.types[0] + 's' : '') + (U.diff.length < 4 ? ' · ' + U.diff.map(b => DNAME[b]).join('/') : '') + (U.y0 || U.y1 ? ` · ${U.y0 || '…'}–${U.y1 || '…'}` : '');
  $('#c-more').parentElement.classList.toggle('on', U.mode === 'adaptive' || U.order !== 'unit' || U.types.length < 2 || U.diff.length < 4 || !!(U.y0 || U.y1));
  $('#mode-hint').textContent = U.mode === 'adaptive'
    ? 'Picks questions from your weakest topics at a difficulty just above your level, and brings back ones you missed.'
    : 'Work through every question that matches your filters, in the order you choose.';
  document.querySelectorAll('#f-cat label').forEach(l => l.querySelector('.n') && l.append(l.querySelector('.n')));
}
const mcol = m => m < .4 ? 'var(--bad)' : m < .65 ? 'var(--mid)' : 'var(--good)';

function rebuild(keepCur){
  reviewing = false;
  persistUI();
  const list = filtered();
  $('#pool-count').textContent = `${list.length} question${list.length===1?'':'s'}`;
  if (U.mode === 'standard') {
    pool = ordered(list);
    idx = keepCur && cur ? Math.max(0, pool.findIndex(q => q.id === cur.id)) : 0;
    cur = pool[idx] || null; why = '';
  } else {
    pool = list;
    if (!(keepCur && cur && pool.includes(cur))) pickAdaptive();
  }
  showSol = false; askGrade = false; listLimit = 120;
  renderCard(); renderList();
}

/* ---------- adaptive engine ---------- */
function pickAdaptive(){
  if (!pool.length) { cur = null; return; }
  const inPool = new Set(pool.map(q => q.id));
  // 1) spaced repetition: missed questions come back after a few steps
  const due = Object.entries(S.srs).filter(([id, at]) => at <= S.step && inPool.has(id) && (!cur || id !== cur.id)).sort((a,b) => a[1]-b[1]);
  if (due.length) {
    cur = QBY.get(due[0][0]);
    const g = lastGrade(cur.id);
    why = `Review: you marked this “${g === 0 ? 'missed' : 'partly right'}” earlier — trying it again.`;
    return;
  }
  // 2) weakest topic, weighted
  const topics = [...new Set(pool.flatMap(q => q.tp))].filter(t => U.topics.includes(t));
  if (topics.length > 1 && topics.includes('Other')) topics.splice(topics.indexOf('Other'), 1);
  const w = topics.map(t => { const st = topicStats(U.course, t); return (1 - st.mastery) + 0.15 + (st.n === 0 ? 0.35 : 0); });
  let r = Math.random() * w.reduce((a,b) => a+b, 0), ti = 0;
  while (ti < w.length - 1 && (r -= w[ti]) > 0) ti++;
  const t = topics[ti];
  const th = theta(U.course, t), target = th + 0.4;
  let cands = pool.filter(q => q.tp.includes(t) && !S.grades[q.id] && (!cur || q.id !== cur.id));
  if (!cands.length) cands = pool.filter(q => q.tp.includes(t) && (!cur || q.id !== cur.id))
                                 .sort((a,b) => lastT(a) - lastT(b)).slice(0, 25);
  if (!cands.length) cands = pool;
  cands = cands.map(q => [q, Math.abs(diff(q) - target) + Math.random() * 0.35]).sort((a,b) => a[1]-b[1]);
  cur = cands[0][0];
  const st = topicStats(U.course, t);
  const lvl = diff(cur) > th + 0.25 ? 'a step above your current level' : diff(cur) < th - 0.25 ? 'a bit easier, to build confidence' : 'right around your current level';
  why = st.n === 0
    ? `New topic: <b>${esc(t)}</b> — you haven't tried any of these yet.`
    : `Focus topic: <b>${esc(t)}</b> (mastery ${Math.round(st.mastery*100)}%, ${st.n} attempt${st.n===1?'':'s'}). This one is ${lvl}.`;
}
const lastT = q => { const g = S.grades[q.id]; return g ? g[g.length-1].t : 0; };

function grade(s){
  if (!cur) return;
  recordGrade(cur, s, U.mode);
  if (U.mode === 'adaptive') renderFilters();
  advance();
}
function recordGrade(cur, s, mode){
  (S.grades[cur.id] ||= []).push({s, t: Date.now(), m: mode});
  S.step++;
  // Elo-style update of topic skill and question difficulty
  const tps = cur.tp.filter(t => t !== 'Other'), K = 0.55 / Math.max(1, Math.sqrt(tps.length));
  for (const t of (tps.length ? tps : cur.tp)) {
    const p = sig(theta(cur.c, t) - diff(cur));
    S.theta[tkey(cur.c, t)] = theta(cur.c, t) + K * (s - p);
  }
  const p0 = sig(theta(cur.c, cur.tp[0]) - diff(cur));
  S.qd[cur.id] = (S.qd[cur.id] || 0) - 0.25 * (s - p0);
  if (s === 0) S.srs[cur.id] = S.step + 4;
  else if (s === 0.5) S.srs[cur.id] = S.step + 9;
  else delete S.srs[cur.id];
  save();
}

// Next asks how it went first; Skip (or grading) then moves on
function next(){
  if (!cur) return;
  if (!askGrade) { askGrade = true; renderCard(); const gp = $('#gp'); if (gp) gp.querySelector('button').focus({preventScroll: true}); return; }
  advance();
}
function advance(){
  askGrade = false; showSol = false;
  if (U.mode === 'adaptive') pickAdaptive();
  else if (pool.length) { idx = (idx + 1) % pool.length; cur = pool[idx]; }
  renderCard(); renderList(); window.scrollTo({top: 0, behavior: 'smooth'});
}
function prev(){
  if (U.mode !== 'standard' || !pool.length) return;
  showSol = false; askGrade = false; idx = (idx - 1 + pool.length) % pool.length; cur = pool[idx]; renderCard(); renderList();
}

/* ---------- rendering ---------- */
const ICON = {
  bulb: '<svg viewBox="0 0 24 24"><path d="M9 18h6M10 21h4M12 3a6 6 0 0 0-3.5 10.9c.6.5 1 1.2 1 2.1h5c0-.9.4-1.6 1-2.1A6 6 0 0 0 12 3z"/></svg>',
  cube: '<svg viewBox="0 0 24 24"><path d="M12 3l8 4.5v9L12 21l-8-4.5v-9z"/><path d="M12 12l8-4.5M12 12v9M12 12L4 7.5"/></svg>',
  dots: '<svg viewBox="0 0 24 24"><circle cx="5" cy="12" r="1"/><circle cx="12" cy="12" r="1"/><circle cx="19" cy="12" r="1"/></svg>',
  left: '<svg viewBox="0 0 24 24"><path d="M19 12H5M11 6l-6 6 6 6"/></svg>',
  right: '<svg viewBox="0 0 24 24"><path d="M5 12h14M13 6l6 6-6 6"/></svg>',
  x: '<svg viewBox="0 0 24 24"><path d="M6 6l12 12M18 6L6 18"/></svg>',
};
const SRC = {claude: 'Transcribed by Claude from the scan', p2tc: 'Pix2Text OCR, cleaned up by Claude', p2t: 'Pix2Text OCR (may have errors)'};
function renderCard(){
  const el = $('#card');
  if (!cur) { el.innerHTML = `<div class="empty">No questions match these filters. Try selecting more topics or answer types.</div>`; $('#solbox').innerHTML = ''; $('#progress').innerHTML = ''; renderSide(); return; }
  const e = D.exams[cur.e], g = lastGrade(cur.id), cat = catOf(cur);
  const scanToggle = cur.qt ? `<button id="m-scan">${showScan ? 'Show formatted text' : 'Show original scan'}</button>` : '';
  el.innerHTML = `
    ${why ? `<div class="why">${why}</div>` : ''}
    <div class="qhead">
      <span class="unum" title="Unit ${UNIT.get(cur.id).u}, question ${UNIT.get(cur.id).k} (newest first)">${num(cur)}</span>${diffPill(cur)}
      <span class="where">${esc(examLabel(e))} · ${cur.whole ? 'Page ' + cur.n : 'Problem ' + cur.n}</span>
      <span class="tchip">${esc(cur.tp[0])}</span>
      ${cur.qflag ? `<span class="qflag" title="${esc(cur.qflag)}">* Questionable</span>` : ''}
      <span class="grow"></span>
      <span class="cat" title="Answer source"><span class="dot ${cat}"></span>${CATS[cat]}</span>
    </div>
    ${cur.qt && !showScan ? `<div class="qtext">${md(cur.qt)}</div>`
      : cur.im.map(i => `<img class="qimg" src="${IMG+i}" alt="Question ${cur.n} from ${esc(examLabel(e))}">`).join('')}
    <div class="actions">
      <button class="btn sol ${showSol?'on':''}" id="b-sol" title="Solution (S)">${ICON.bulb}${showSol ? 'Hide solution' : 'Solution'}</button>
      ${cur.vz ? `<button class="btn vizb ${showViz?'on':''}" id="b-viz" title="Visualize (V)">${ICON.cube}Visualize</button>` : ''}
      <div class="more"><button class="btn" id="b-more" aria-label="More options">${ICON.dots}</button>
        <div class="menu" id="menu">
          <a href="${esc(e.url)}" target="_blank" rel="noopener">Original exam PDF ↗</a>
          ${e.sol ? `<a href="${esc(e.sol)}" target="_blank" rel="noopener">Official solution PDF ↗</a>` : ''}
          ${scanToggle}
          <div class="info">${[cur.pts ? cur.pts + ' pts' : '', e.ins, cur.tp.join(', '), cur.qt ? SRC[cur.qsrc] || '' : 'Shown as the original scan'].filter(Boolean).map(esc).join('<br>')}</div>
        </div>
      </div>
      <span class="grow"></span>
      ${U.mode === 'standard' ? `<button class="btn" id="b-prev" title="Previous (←)" aria-label="Previous">${ICON.left}</button>` : ''}
      <button class="btn primary" id="b-next" title="Next (→)">Next ${ICON.right}</button>
    </div>
    ${askGrade ? `<div class="gp" id="gp"><b>How did it go?</b>
      <button class="btn b" data-s="0">Missed <span class="kbd">1</span></button>
      <button class="btn m" data-s="0.5">Partly <span class="kbd">2</span></button>
      <button class="btn g" data-s="1">Got it <span class="kbd">3</span></button>
      <button class="btn skip" id="b-skip">Skip <span class="kbd">0</span></button>
      ${g !== null ? `<span class="last">Last time: ${g === 1 ? 'got it' : g === 0 ? 'missed' : 'partly'}</span>` : ''}</div>` : ''}`;
  el.querySelectorAll('[data-s]').forEach(b => b.onclick = () => grade(+b.dataset.s));
  if ($('#b-skip')) $('#b-skip').onclick = advance;
  $('#b-next').onclick = next;
  $('#b-sol').onclick = () => { showSol = !showSol; renderCard(); if (showSol) $('#solbox').scrollIntoView({behavior: 'smooth', block: 'nearest'}); };
  if ($('#b-prev')) $('#b-prev').onclick = prev;
  if ($('#b-viz')) $('#b-viz').onclick = () => { showViz = !showViz; renderCard(); };
  $('#b-more').onclick = ev => { ev.stopPropagation(); $('#menu').classList.toggle('open'); };
  if ($('#m-scan')) $('#m-scan').onclick = () => { showScan = !showScan; renderCard(); };
  el.querySelectorAll('.qimg').forEach(i => i.onclick = () => { $('#zoom img').src = i.src; $('#zoom').hidden = false; });
  renderSolution(); renderSide();
  $('#progress').innerHTML = U.mode === 'standard' && pool.length
    ? `<span class="pb"><i style="width:${(idx+1)/pool.length*100}%"></i></span><span>${idx+1} / ${pool.length}</span>`
    : `<span>${S.step} answered overall</span>`;
}
function renderSolution(){
  const box = $('#solbox');
  if (!showSol || !cur) { box.innerHTML = ''; return; }
  box.innerHTML = solHTML(cur);
  box.querySelectorAll('.qimg').forEach(i => i.onclick = () => { $('#zoom img').src = i.src; $('#zoom').hidden = false; });
}
function solHTML(cur){
  const e = D.exams[cur.e], cat = catOf(cur);
  const offImgs = () => cur.an.map(i => `<img class="qimg" loading="lazy" src="${IMG+i}" alt="Official answer to question ${cur.n}">`).join('');
  const head = `<div class="sh"><span class="dot ${cat}"></span>Solution · ${CATS[cat]}</div>`;
  return `<div class="solcard">${head}
    ${cur.qflag ? `<div class="qwarn"><b>* Questionable:</b> ${esc(cur.qflag)}</div>` : ''}
    ${cat === 'hh' ? `<p class="warn">Official UMD solution.</p>${offImgs()}`
    : cat === 'ch' ? `<p class="warn">Steps written by Claude. The official UMD answer is underneath.</p><div class="qtext">${md(cur.cs)}</div><div class="sh" style="margin-top:12px"><span class="dot hh"></span>Official answer</div>${offImgs()}`
    : cat === 'ha' ? `<p class="warn">Official UMD final answer. Worked steps haven't been written yet.</p>${offImgs()}`
    : cat === 'cc' ? `<p class="warn">* No official answer exists. Both the work and the answer were written by Claude and may contain mistakes.</p><div class="qtext">${md(cur.cs)}</div>`
    : `<p>No solution has been written yet. ${e.sol ? `<a href="${esc(e.sol)}" target="_blank" rel="noopener">Open the solution PDF ↗</a> and find problem ${cur.n}.` : 'No solution file was posted for this exam.'}</p>`}
  </div>`;
}
let sideFor = null;
function renderSide(){
  const on = !!(cur && cur.vz && showViz);
  $('#work').classList.toggle('with-viz', on);
  if (!on) { $('#side').innerHTML = ''; sideFor = null; return; }
  if (sideFor === cur.id && $('#viz')) return;     // already showing this one
  sideFor = cur.id;
  $('#side').innerHTML = `<div class="viz" id="viz"><div class="viz-top"><b>Visualization</b><button class="ib" id="viz-x" aria-label="Close visualization">${ICON.x}</button></div><p class="hint">Loading…</p></div>`;
  renderViz(cur.id);
}

function renderList(){
  if (U.mode !== 'standard') return;
  $('#list-count').textContent = `${pool.length} total`;
  const html = pool.slice(0, listLimit).map((q, i) => {
    const e = D.exams[q.e], g = lastGrade(q.id);
    const st = g === null ? '' : `<span class="st ${g===1?'g':g===0?'b':'m'}"></span>`;
    return `<div class="qi ${cur && q.id===cur.id?'cur':''}" data-i="${i}"><b><span class="dot ${catOf(q)}"></span><span class="unum sm">${num(q)}</span>${diffPill(q, true)}${esc(examLabel(e))} · ${q.whole?'Page':'Problem'} ${q.n}${st}</b>${esc(q.tp.join(', '))}${q.qflag ? ' · <span class="qflag">* Questionable</span>' : ''}</div>`;
  }).join('') + (pool.length > listLimit ? `<button class="btn ghost" id="q-more">Show ${Math.min(120, pool.length-listLimit)} more</button>` : '');
  $('#qlist').innerHTML = html;
  $('#qlist').querySelectorAll('.qi').forEach(d => d.onclick = () => { idx = +d.dataset.i; cur = pool[idx]; showSol = false; askGrade = false; renderCard(); renderList(); window.scrollTo({top:0,behavior:'smooth'}); });
  if ($('#q-more')) $('#q-more').onclick = () => { listLimit += 120; renderList(); };
}

/* ---------- library ---------- */
let libLimit = 100;
const PASTSET = new Set(D.q.map(q => q.e));
const PAIRED = new Set(D.exams.map(e => e.sol).filter(Boolean));
function takePast(e){
  if (EX && EX.phase === 'taking' && !confirm('You have a practice exam in progress. Replace it?')) return;
  if (EX && EX.phase === 'taking') EX = null;
  EC.type = 'past'; EC.past = e; EC.min = D.exams[e].t === 'Final' ? 120 : 50; exDraft = null; if (EX && EX.phase !== 'taking') EX = null; exSave();
  document.querySelector('.tab[data-view="exam"]').click(); window.scrollTo(0, 0);
}
function renderLibrary(){
  const q = $('#l-q').value.toLowerCase().replace(/\s+/g, ''), dept = $('#l-dept').value, c = $('#l-course').value, t = $('#l-type').value, so = $('#l-sol').checked;
  const rows = D.exams.filter(e => (!e.isSol || !PAIRED.has(e.url)) &&
    (!dept || e.c.startsWith(dept)) && (!c || e.c === c) && (!t || e.t === t) && (!so || e.sol || e.wa || e.isSol) &&
    (!q || `${e.c}${e.sem}${e.y}${e.ins}${e.t}${e.name}`.toLowerCase().replace(/\s+/g, '').includes(q)))
    .sort((a,b) => a.c.localeCompare(b.c) || (b.y - a.y) || examLabel(a).localeCompare(examLabel(b)));
  $('#l-count').textContent = `${rows.length} exams`;
  $('#l-body').innerHTML = rows.slice(0, libLimit).map(e => `<tr>
    <td>${PASTSET.has(D.exams.indexOf(e)) ? `<button class="btn take" data-e="${D.exams.indexOf(e)}">Take exam</button>` : '<span class="hint">—</span>'}</td>
    <td>${esc(e.sem||'')} ${e.y||''}</td><td>${esc(e.t)}${e.num?' '+e.num:''}</td><td>${esc(e.ins||'')}</td>
    <td><a href="${esc(e.url)}" target="_blank" rel="noopener">${e.isSol ? 'Solutions' : e.wa ? 'Exam + answers' : 'Exam'} ↗</a>${e.sol ? ` · <a href="${esc(e.sol)}" target="_blank" rel="noopener">Solutions ↗</a>` : ''}</td></tr>`).join('');
  $('#l-more').hidden = rows.length <= libLimit;
  $('#l-body').querySelectorAll('.take').forEach(b => b.onclick = () => takePast(+b.dataset.e));
}
function initLibrary(){
  const depts = [...new Set(D.exams.map(e => e.c.match(/^[A-Z]+/)[0]))].sort();
  $('#l-dept').innerHTML += depts.map(d => `<option>${d}</option>`).join('');
  const fillCourses = () => {
    const d = $('#l-dept').value;
    const cs = [...new Set(D.exams.map(e => e.c))].filter(c => !d || c.startsWith(d)).sort();
    $('#l-course').innerHTML = `<option value="">All courses</option>` + cs.map(c => `<option>${c}</option>`).join('');
  };
  fillCourses();
  $('#l-dept').onchange = () => { fillCourses(); libLimit = 100; renderLibrary(); };
  ['#l-q','#l-course','#l-type','#l-sol'].forEach(s => $(s).addEventListener('input', () => { libLimit = 100; renderLibrary(); }));
  $('#l-more').onclick = () => { libLimit += 100; renderLibrary(); };
  renderLibrary();
}

/* ---------- progress ---------- */
function renderProgress(){
  const cards = Object.entries(D.courses).map(([c, v]) => {
    const att = D.q.filter(q => q.c === c && S.grades[q.id]);
    if (!att.length) return '';   // nothing graded yet
    const all = att.flatMap(q => S.grades[q.id]);
    const acc = all.reduce((a, g) => a + g.s, 0) / all.length;
    return `<div class="pc"><h3>${c}</h3><div class="sub">${esc(v.name)} · ${att.length} questions tried · ${Math.round(acc*100)}% score</div>
      ${v.topics.map(t => { const st = topicStats(c, t); return `<div class="prow"><span>${esc(t)}</span>
        <span class="pbar"><i style="width:${Math.round(st.mastery*100)}%;background:${mcol(st.mastery)}"></i></span>
        <span style="color:var(--mute)">${Math.round(st.mastery*100)}%</span></div>`; }).join('')}</div>`;
  }).join('');
  $('#prog').innerHTML = (cards ? `<div class="pgrid">${cards}</div>` : `<div class="empty">No questions graded yet. Mark questions “Got it / Partly / Missed” in Practice and your topic mastery shows up here.</div>`)
    + `<p style="text-align:center;margin-top:20px"><button class="btn ghost" id="reset">Reset all progress</button></p>
       <p class="hint" style="text-align:center">Mastery starts at 0% and grows as you grade questions. It rises more when you get hard questions right and falls when you miss easy ones.</p>`;
  $('#reset').onclick = () => { if (confirm('Erase all grades and mastery for every course?')) { S.grades = {}; S.theta = {}; S.qd = {}; S.srs = {}; S.step = 0; save(); renderProgress(); renderFilters(); rebuild(); } };
}

/* ---------- MATLAB visualizations ---------- */
const VZC = new Map();
let plotlyP = null;
function loadPlotly(){
  if (window.Plotly) return Promise.resolve();
  return plotlyP ||= new Promise((ok, bad) => { const s = document.createElement('script'); s.src = 'https://cdn.plot.ly/plotly-2.35.2.min.js'; s.onload = ok; s.onerror = bad; document.head.appendChild(s); });
}
async function renderViz(id){
  const box = $('#viz'); if (!box) return;
  try {
    if (!VZC.has(id)) VZC.set(id, await fetch(`data/viz/${encodeURIComponent(id)}.json`).then(r => { if (!r.ok) throw new Error(r.status); return r.json(); }));
    const v = VZC.get(id);
    if (!$('#viz') || !cur || cur.id !== id) return;          // moved on while loading
    box.innerHTML = `<div class="viz-top"><b>Visualization</b><button class="ib" id="viz-x" aria-label="Close visualization">${ICON.x}</button></div>
      ${v.plot ? `<div class="viz-plot" id="viz-plot"></div>${v.scale === false ? '<p class="viz-star">* Arrows show direction only, not true length.</p>' : ''}<p class="hint">Drag to rotate, scroll to zoom, double-click to reset.</p>`
               : `<p class="warn">This one couldn't be drawn in the browser. Copy the code into MATLAB to see it.</p>`}
      ${v.explain ? `<div class="viz-why"><b>How this connects to the problem:</b> ${md(v.explain).replace(/^<p>|<\/p>$/g, '')}</div>` : ''}
      <div class="viz-actions"><button class="btn" id="viz-copy">Copy MATLAB code</button><button class="btn" id="viz-show">Show code</button>
        <a class="btn" href="https://matlab.mathworks.com" target="_blank" rel="noopener">MATLAB Online ↗</a></div>
      <pre class="viz-code" id="viz-code" hidden></pre>`;
    $('#viz-code').textContent = v.code;
    $('#viz-x').onclick = () => { showViz = false; renderCard(); };
    $('#viz-copy').onclick = async () => { try { await navigator.clipboard.writeText(v.code); $('#viz-copy').textContent = 'Copied ✓'; } catch { $('#viz-code').hidden = false; $('#viz-show').textContent = 'Hide code'; } setTimeout(() => $('#viz-copy') && ($('#viz-copy').textContent = 'Copy MATLAB code'), 1600); };
    $('#viz-show').onclick = () => { const c = $('#viz-code'); c.hidden = !c.hidden; $('#viz-show').textContent = c.hidden ? 'Show code' : 'Hide code'; };
    if (v.plot) {
      await loadPlotly();
      if (!$('#viz-plot')) return;
      const [data, lay] = themedPlot(v.plot);
      Plotly.newPlot('viz-plot', data, lay, {responsive: true, displaylogo: false, modeBarButtonsToRemove: ['toImage', 'sendDataToCloud']});
    }
  } catch (err) {
    if ($('#viz')) $('#viz').innerHTML = `<div class="viz-top"><b>Visualization</b></div><p class="warn">Couldn't load the visualization (${esc(String(err.message || err))}).</p>`;
  }
}
// adapt a stored plot to the current light/dark theme
function themedPlot(p){
  const dark = document.documentElement.dataset.theme === 'dark';
  const ink = dark ? '#e6e6e3' : '#1d1d1b', grid = dark ? '#3a3a38' : '#e3e3df';
  const fix = c => dark && typeof c === 'string' && /^rgb\(0, ?0, ?0\)$|^black$|^#000(000)?$/.test(c) ? ink : c;
  const data = JSON.parse(JSON.stringify(p.data));
  for (const t of data) {
    if (t.line) t.line.color = fix(t.line.color);
    if (t.marker) { t.marker.color = fix(t.marker.color); if (t.marker.line) t.marker.line.color = fix(t.marker.line.color); }
    if (t.color) t.color = fix(t.color);
  }
  const lay = JSON.parse(JSON.stringify(p.layout));
  Object.assign(lay, {autosize: true, paper_bgcolor: 'rgba(0,0,0,0)', plot_bgcolor: 'rgba(0,0,0,0)', font: {family: 'Inter, sans-serif', size: 12, color: ink}});
  lay.legend = Object.assign({}, lay.legend, {font: {size: 11, color: ink}});
  for (const k of Object.keys(lay)) {
    if (/^scene\d*$/.test(k)) for (const ax of ['xaxis', 'yaxis', 'zaxis']) lay[k][ax] = Object.assign({}, lay[k][ax], {color: ink, gridcolor: grid, zerolinecolor: grid, backgroundcolor: 'rgba(0,0,0,0)'});
    if (/^[xy]axis\d*$/.test(k)) Object.assign(lay[k], {color: ink, gridcolor: grid, zerolinecolor: dark ? '#666' : '#999'});
    if (/^scene\d*$/.test(k) && lay[k].annotations) lay[k].annotations.forEach(a => a.font && (a.font.color = fix(a.font.color)));
  }
  (lay.annotations || []).forEach(a => { a.font = Object.assign({}, a.font, {color: fix(a.font && a.font.color) || ink}); });
  if (lay.title && lay.title.font) lay.title.font.color = ink;
  return [data, lay];
}
function renderVizTab(){
  const qs = courseQs().filter(q => q.vz), topics = D.courses[U.course].topics.concat(['Other']);
  const by = new Map(topics.map(t => [t, []]));
  for (const q of qs.slice().sort((a,b) => UNIT.get(a.id).k - UNIT.get(b.id).k)) (by.get(q.tp[0]) || by.get('Other')).push(q);
  const secs = topics.filter(t => by.get(t).length);
  $('#vz-sum').textContent = `${qs.length} problem${qs.length===1?'':'s'} have a MATLAB visualization: an interactive 3D view here, plus code you can paste into MATLAB.`;
  $('#vzlist').innerHTML = secs.map(t => { const L = by.get(t);
    return `<div class="miss-sec"><h3><span><span class="unum">${topics.indexOf(t) + 1}</span>${esc(t)} <span class="n">${L.length}</span></span><button class="btn primary" data-t="${esc(t)}">Practice with visualizations</button></h3>
      <div class="qlist">${L.map((q, i) => { const e = D.exams[q.e]; return `<div class="qi" data-t="${esc(t)}" data-i="${i}"><b><span class="dot ${catOf(q)}"></span><span class="unum sm">${num(q)}</span>${esc(examLabel(e))} · ${q.whole?'Page':'Problem'} ${q.n}</b>${esc(q.tp.join(', '))}</div>`; }).join('')}</div></div>`; }).join('')
    || '<div class="empty">No visualizations yet.</div>';
  const open = (t, i) => { showViz = true; practiceSet(by.get(t), i, t, 'visualization'); };
  $('#vzlist').querySelectorAll('button[data-t]').forEach(b => b.onclick = () => open(b.dataset.t, 0));
  $('#vzlist').querySelectorAll('.qi').forEach(d => d.onclick = () => open(d.dataset.t, +d.dataset.i));
}

/* ---------- missed questions, grouped by topic section ---------- */
let mPartly = true;
function missedQs(){
  return courseQs().filter(q => { const g = lastGrade(q.id); return g === 0 || (mPartly && g === 0.5); });
}
function practiceSet(list, i, label, kind = 'missed'){
  if (focusSaved) exitFocus();
  U.mode = 'standard'; renderFilters();
  pool = list.slice(); idx = i; reviewing = true; cur = pool[idx]; showSol = false; askGrade = false;
  document.querySelectorAll('.tab').forEach(x => x.classList.toggle('active', x.dataset.view === 'practice'));
  document.querySelectorAll('.view').forEach(v => v.classList.toggle('active', v.id === 'view-practice'));
  $('#pool-count').textContent = `Reviewing ${pool.length} ${({missed: 'missed', visualization: 'visualized', unit: ''})[kind] ?? ''} question${pool.length===1?'':'s'}${label ? ' · ' + label : ''} (change a filter to go back)`;
  renderCard(); renderList(); window.scrollTo({top: 0});
}
function renderMissed(){
  const qs = missedQs(), topics = D.courses[U.course].topics.concat(['Other']);
  const by = new Map(topics.map(t => [t, []]));
  for (const q of qs.slice().sort((a,b) => UNIT.get(a.id).k - UNIT.get(b.id).k)) (by.get(q.tp[0]) || by.get('Other')).push(q);
  const nMiss = qs.filter(q => lastGrade(q.id) === 0).length;
  $('#m-sum').textContent = qs.length ? `${qs.length} question${qs.length===1?'':'s'}: ${nMiss} missed${mPartly ? `, ${qs.length - nMiss} partly` : ''}. Grouped by each question's main topic; your latest grade counts.` : '';
  const secs = topics.filter(t => by.get(t).length).sort((a, b) => by.get(b).length - by.get(a).length);
  $('#missed').innerHTML = secs.length ? secs.map(t => {
    const L = by.get(t);
    return `<div class="miss-sec"><h3><span><span class="unum">${topics.indexOf(t) + 1}</span>${esc(t)} <span class="n">${L.length} question${L.length===1?'':'s'}</span></span>
      <button class="btn primary" data-t="${esc(t)}">Practice this section</button></h3>
      <div class="qlist">${L.map((q, i) => { const e = D.exams[q.e], g = lastGrade(q.id);
        return `<div class="qi" data-t="${esc(t)}" data-i="${i}"><b><span class="dot ${catOf(q)}"></span><span class="unum sm">${num(q)}</span>${esc(examLabel(e))} · ${q.whole?'Page':'Problem'} ${q.n}<span class="st ${g===0?'b':'m'}"></span></b>${esc(q.tp.join(', '))}</div>`; }).join('')}</div></div>`;
  }).join('') : `<div class="empty">Nothing missed yet. Questions you mark “Missed”${mPartly ? ' or “Partly”' : ''} in Practice show up here, grouped by topic. A question leaves this list once you grade it “Got it”.</div>`;
  $('#missed').querySelectorAll('button[data-t]').forEach(b => b.onclick = () => practiceSet(by.get(b.dataset.t), 0, b.dataset.t));
  $('#missed').querySelectorAll('.qi').forEach(d => d.onclick = () => practiceSet(by.get(d.dataset.t), +d.dataset.i, d.dataset.t));
}
$('#m-partly').onchange = e => { mPartly = e.target.checked; renderMissed(); };

/* ---------- practice exam mode ---------- */
// unit shares measured from past finals (main topic of each problem); recomputed from the data
const EX_SKIP = new Set(['Other']);
function unitShares(){
  const T = D.courses[U.course].topics, c = {}; let n = 0;
  for (const q of courseQs()) if (D.exams[q.e].t === 'Final' && !q.whole && !EX_SKIP.has(q.tp[0])) { const u = UNIT.get(q.id).u; c[u] = (c[u] || 0) + 1; n++; }
  const out = {}; T.forEach((t, i) => { if (!EX_SKIP.has(t)) out[i + 1] = (c[i + 1] || 0) / (n || 1); });
  return out;
}
const EXD = {final: {n: 8, min: 120}, midterm: {n: 4, min: 50}};
const EC = Object.assign({type: 'final', n: 8, min: 120, timer: true, unseen: true, units: null, past: null}, S.examCfg || {});
// real past exams: every exam that has question cards, newest first
const PAST = (() => { const by = new Map(); for (const q of D.q) (by.get(q.e) || by.set(q.e, []).get(q.e)).push(q);
  return [...by].map(([e, qs]) => ({e, qs: qs.sort((a, b) => (a.pg ?? 0) - (b.pg ?? 0) || a.n - b.n)}))
    .sort((a, b) => recency(a.qs[0], b.qs[0])); })();
const pastOf = e => PAST.find(p => p.e === e);
const exTitle = X => X.type === 'past' ? examLabel(D.exams[X.e]) : X.type === 'final' ? 'Practice final' : 'Practice midterm';
let EX = S.exam || null, exTick = null, exDraft = null;
const exSave = () => { S.exam = EX; S.examCfg = EC; save(); };
function exCandidates(){
  const T = D.courses[U.course].topics;
  return courseQs().filter(q => !q.whole && !EX_SKIP.has(q.tp[0]) && (EC.type === 'final' || (EC.units || []).includes(T.indexOf(q.tp[0]) + 1)));
}
function pickExam(){
  if (EC.type === 'past') { const p = pastOf(EC.past) || PAST[0]; EC.past = p.e; return p.qs.map(q => q.id); }
  const sh = unitShares(), cand = exCandidates();
  const byU = new Map(); for (const q of cand) { const u = UNIT.get(q.id).u; (byU.get(u) || byU.set(u, []).get(u)).push(q); }
  const units = [...byU.keys()];
  // midterms: shares limited to the chosen units, with a floor so small units still come up
  const w0 = Object.fromEntries(units.map(u => [u, EC.type === 'final' ? sh[u] || 0 : Math.max(sh[u] || 0, 0.04)]));
  const maxPer = Math.max(2, Math.ceil(EC.n / Math.max(1, units.length)));
  const taken = [], cnt = {}, usedExam = new Set();
  const newest = Math.max(...cand.map(q => D.exams[q.e].y || 0));
  for (let s = 0; s < EC.n; s++) {
    const w = units.map(u => (cnt[u] || 0) >= maxPer ? 0 : w0[u] * ((cnt[u] || 0) ? 0.45 : 1) * (byU.get(u).some(q => !taken.includes(q)) ? 1 : 0));
    const tot = w.reduce((a, b) => a + b, 0); if (!tot) break;
    let r = Math.random() * tot, i = 0; while (i < w.length - 1 && (r -= w[i]) > 0) i++;
    const u = units[i];
    let qs = byU.get(u).filter(q => !taken.includes(q));
    if (EC.unseen) { const fresh = qs.filter(q => !S.grades[q.id]); if (fresh.length) qs = fresh; }
    const other = qs.filter(q => !usedExam.has(q.e)); if (other.length) qs = other;       // spread across past exams
    const qw = qs.map(q => 1 + Math.max(0, 10 - (newest - (D.exams[q.e].y || 2000))) / 10); // newer exams a bit more likely
    let r2 = Math.random() * qw.reduce((a, b) => a + b, 0), j = 0; while (j < qw.length - 1 && (r2 -= qw[j]) > 0) j++;
    const q = qs[j]; taken.push(q); usedExam.add(q.e); cnt[u] = (cnt[u] || 0) + 1;
  }
  return taken.sort((a, b) => UNIT.get(a.id).u - UNIT.get(b.id).u).map(q => q.id);
}
const fmtT = s => { s = Math.max(0, Math.round(s)); const h = Math.floor(s / 3600), m = Math.floor(s % 3600 / 60), x = s % 60; return (h ? h + ':' + String(m).padStart(2, '0') : m) + ':' + String(x).padStart(2, '0'); };
const unitName = u => D.courses[U.course].topics[u - 1] || 'Other';

function renderExam(){
  clearInterval(exTick); exTick = null;
  document.body.classList.toggle('examing', !!(EX && EX.phase === 'taking'));
  if (!EX) return renderExamSetup();
  if (EX.phase === 'taking') return renderExamTaking();
  if (EX.phase === 'grading') return renderExamGrading();
  return renderExamResults();
}
function renderExamSetup(){
  const T = D.courses[U.course].topics, sh = unitShares();
  if (!EC.units) EC.units = [1, 2, 3, 5];
  if (!exDraft) exDraft = pickExam();
  const units = T.map((t, i) => i + 1).filter(u => !EX_SKIP.has(T[u - 1]));
  const HALL = S.examHist || [], hist = HALL.map((h, i) => [h, i]).reverse();
  const allMiss = exMissedAll();
  $('#exam').innerHTML = `<div class="ex-setup">
    <div class="ex-col">
      <h2>Practice exam</h2>
      <p class="hint">Problems are drawn to match how often each unit shows up on past MATH 241 finals. Solutions stay hidden until you submit.</p>
      <div class="pop-head">Type</div>
      <div class="seg" id="ex-type"><button data-t="final" class="${EC.type==='final'?'on':''}">Final</button><button data-t="midterm" class="${EC.type==='midterm'?'on':''}">Midterm</button><button data-t="past" class="${EC.type==='past'?'on':''}">Real past exam</button></div>
      ${EC.type === 'past' ? `<div class="pop-head">Which exam</div><select id="ex-past">${PAST.map(p => { const e = D.exams[p.e]; return `<option value="${p.e}" ${p.e === EC.past ? 'selected' : ''}>${esc(examLabel(e))} · ${p.qs.length} problem${p.qs.length===1?'':'s'}${e.sol || e.wa ? ' · official solutions' : ''}</option>`; }).join('')}</select>
        <p class="hint">The whole exam, in its original order.${(pastOf(EC.past)||{qs:[]}).qs.length < 4 ? ' Only part of this exam was captured from the scan.' : ''}</p>` : ''}
      ${EC.type === 'midterm' ? `<div class="pop-head">Units this midterm covers</div><div class="ex-units" id="ex-units">${units.map(u => `<label><input type="checkbox" value="${u}" ${EC.units.includes(u)?'checked':''}><span class="unum sm">${u}</span>${esc(T[u-1])}</label>`).join('')}</div>` : ''}
      <div class="ex-row">
        ${EC.type === 'past' ? '' : `<label>Problems <input type="number" id="ex-n" min="2" max="15" value="${EC.n}"></label>`}
        <label>Minutes <input type="number" id="ex-min" min="5" max="240" step="5" value="${EC.min}" ${EC.timer?'':'disabled'}></label>
      </div>
      <label class="checks one"><input type="checkbox" id="ex-timer" ${EC.timer?'checked':''}> Timed (submits automatically when time runs out)</label>
      ${EC.type === 'past' ? '' : `<label class="checks one"><input type="checkbox" id="ex-unseen" ${EC.unseen?'checked':''}> Prefer problems I haven't tried</label>`}
      <div class="ex-draw">
        <div class="pop-head">This exam ${EC.type === 'past' ? '' : '<button class="link" id="ex-regen">↻ Regenerate</button>'}</div>
        ${exDraft.length ? `<ol>${exDraft.map(id => { const q = QBY.get(id), u = UNIT.get(id).u; return `<li>${EC.type === 'past' ? `<b>${q.whole ? 'Page' : 'Problem'} ${q.n}</b> · ` : ''}<span class="unum sm">${u}</span>${esc(unitName(u))}</li>`; }).join('')}</ol>` : '<p class="hint">No problems match. Pick at least one unit.</p>'}
      </div>
      <button class="btn primary big" id="ex-start" ${exDraft.length?'':'disabled'}>Start exam</button>
    </div>
    <div class="ex-col">
      <div class="pop-head">How often each unit appears on past finals</div>
      <div class="ex-dist">${units.map(u => `<div class="prow"><span><span class="unum sm">${u}</span>${esc(T[u-1])}</span><span class="pbar"><i style="width:${Math.round((sh[u]||0)/0.18*100)}%;background:var(--red)"></i></span><span>${Math.round((sh[u]||0)*100)}%</span></div>`).join('')}</div>
      ${hist.length ? `<div class="pop-head" style="margin-top:18px">Your past exams <span class="hint">(click one to see what you missed)</span></div>
        ${allMiss.length ? `<button class="btn primary" id="ex-allmiss" style="margin:4px 0 10px">Practice every exam problem I missed (${allMiss.length})</button>` : ''}
        <div class="ex-hist">${hist.map(([h, i]) => `<div class="hrow ${histOpen === i ? 'open' : ''}" data-h="${i}" role="button" tabindex="0"><span>${new Date(h.at).toLocaleDateString(undefined,{month:'short',day:'numeric'})}</span><span>${esc(h.title || (h.type === 'final' ? 'Final' : 'Midterm'))} · ${h.n} problems${h.g ? exHistCount(h) : ''}</span><b>${Math.round(h.score*100)}%</b><span class="hint">${fmtT(h.used)}</span></div>${histOpen === i ? exHistDetail(h, i) : ''}`).join('')}</div>` : ''}
    </div></div>`;
  const redraw = () => { exDraft = pickExam(); exSave(); renderExamSetup(); };
  const pastMin = () => { const e = D.exams[EC.past]; EC.min = e && e.t === 'Final' ? 120 : 50; };
  $('#ex-type').onclick = e => { const t = e.target.closest('button')?.dataset.t; if (!t || t === EC.type) return; EC.type = t;
    if (t === 'past') { if (EC.past == null || !pastOf(EC.past)) EC.past = PAST[0].e; pastMin(); } else { EC.n = EXD[t].n; EC.min = EXD[t].min; } redraw(); };
  if ($('#ex-past')) $('#ex-past').onchange = e => { EC.past = +e.target.value; pastMin(); redraw(); };
  if ($('#ex-units')) $('#ex-units').onchange = () => { EC.units = [...document.querySelectorAll('#ex-units input:checked')].map(i => +i.value); redraw(); };
  if ($('#ex-n')) $('#ex-n').onchange = e => { EC.n = Math.min(15, Math.max(2, +e.target.value || EC.n)); redraw(); };
  $('#ex-min').onchange = e => { EC.min = Math.min(240, Math.max(5, +e.target.value || EC.min)); exSave(); };
  $('#ex-timer').onchange = e => { EC.timer = e.target.checked; exSave(); renderExamSetup(); };
  if ($('#ex-unseen')) $('#ex-unseen').onchange = e => { EC.unseen = e.target.checked; redraw(); };
  if ($('#ex-allmiss')) $('#ex-allmiss').onclick = () => practiceSet(allMiss.map(id => QBY.get(id)), 0, 'all past exams', 'missed');
  document.querySelectorAll('.ex-hist .hrow').forEach(r => { const go = () => { const i = +r.dataset.h; histOpen = histOpen === i ? null : i; renderExamSetup(); };
    r.onclick = go; r.onkeydown = e => { if (e.key === 'Enter' || e.key === ' ') { e.preventDefault(); go(); } }; });
  document.querySelectorAll('.hdet .qi').forEach(r => r.onclick = () => { const h = HALL[+r.dataset.h]; const L = exHistList(h, r.dataset.only === '1'); practiceSet(L.map(id => QBY.get(id)), +r.dataset.i, h.title || 'exam', 'missed'); });
  document.querySelectorAll('.hdet [data-act]').forEach(b => b.onclick = () => { const h = HALL[+b.dataset.h];
    if (b.dataset.act === 'miss') practiceSet(exHistList(h, true).map(id => QBY.get(id)), 0, h.title || 'exam', 'missed');
    if (b.dataset.act === 'all') practiceSet(exHistList(h, false).map(id => QBY.get(id)), 0, h.title || 'exam', 'missed'); });
  if ($('#ex-regen')) $('#ex-regen').onclick = redraw;
  $('#ex-start').onclick = () => {
    EX = {type: EC.type, e: EC.type === 'past' ? EC.past : null, ids: exDraft, i: 0, start: Date.now(), dur: EC.timer ? EC.min * 60 : 0, flags: [], seen: [0], phase: 'taking', grades: {}};
    exDraft = null; exSave(); renderExam(); window.scrollTo(0, 0);
  };
}
function exNav(kind){
  return `<div class="ex-nav">${EX.ids.map((id, i) => {
    const g = EX.grades[id], st = kind === 'grading' ? (g === undefined ? '' : g === 1 ? 'g' : g === 0 ? 'b' : 'm') : (EX.seen.includes(i) ? 'seen' : '');
    return `<button class="ex-dot ${i === EX.i ? 'cur' : ''} ${st} ${EX.flags.includes(i) ? 'flag' : ''}" data-i="${i}" title="Problem ${i+1}">${i + 1}</button>`; }).join('')}</div>`;
}
function exQuestion(q){
  return q.qt ? `<div class="qtext">${md(q.qt)}</div>` : q.im.map(i => `<img class="qimg" src="${IMG+i}" alt="Exam problem">`).join('');
}
function renderExamTaking(){
  const q = QBY.get(EX.ids[EX.i]), last = EX.i === EX.ids.length - 1, u = UNIT.get(q.id).u;
  $('#exam').innerHTML = `<div class="ex-bar">
      <b>${esc(exTitle(EX))}</b>${exNav('taking')}<span class="grow"></span>
      ${EX.dur ? `<span class="ex-timer" id="ex-timer">${fmtT(EX.dur - (Date.now() - EX.start) / 1000)}</span>` : `<span class="ex-timer up" id="ex-timer">${fmtT((Date.now() - EX.start) / 1000)}</span>`}
      <button class="btn" id="ex-pause" title="Leave and come back later">Save &amp; exit</button>
      <button class="btn primary" id="ex-submit">Submit</button>
    </div>
    <div class="card ex-card">
      <div class="qhead"><span class="unum">${EX.type === 'past' ? (q.whole ? 'Page ' : 'Problem ') + q.n : 'Problem ' + (EX.i + 1)}</span>${EX.type === 'past' ? '' : `<span class="tchip">Unit ${u}</span>`}<span class="grow"></span>
        <button class="btn ${EX.flags.includes(EX.i) ? 'flagged' : ''}" id="ex-flag">⚑ ${EX.flags.includes(EX.i) ? 'Flagged' : 'Flag for later'}</button></div>
      ${exQuestion(q)}
      <div class="actions"><button class="btn" id="ex-prev" ${EX.i ? '' : 'disabled'}>← Previous</button><span class="grow"></span>
        ${last ? '<button class="btn primary" id="ex-submit2">Submit exam</button>' : '<button class="btn primary" id="ex-next">Next →</button>'}</div>
    </div>
    <p class="hint ex-keys"><span class="kbd">←</span> <span class="kbd">→</span> move between problems · write your work on paper, then submit to grade yourself.</p>`;
  const go = i => { EX.i = i; if (!EX.seen.includes(i)) EX.seen.push(i); exSave(); renderExam(); window.scrollTo(0, 0); };
  document.querySelectorAll('.ex-dot').forEach(b => b.onclick = () => go(+b.dataset.i));
  $('#ex-prev').onclick = () => EX.i && go(EX.i - 1);
  if ($('#ex-next')) $('#ex-next').onclick = () => go(EX.i + 1);
  $('#ex-flag').onclick = () => { const k = EX.flags.indexOf(EX.i); k < 0 ? EX.flags.push(EX.i) : EX.flags.splice(k, 1); exSave(); renderExam(); };
  const submit = () => {
    const unseen = EX.ids.length - EX.seen.length, fl = EX.flags.length;
    if ((unseen || fl) && !confirm(`Submit now?${unseen ? ` You haven't opened ${unseen} problem${unseen===1?'':'s'}.` : ''}${fl ? ` ${fl} problem${fl===1?' is':'s are'} flagged.` : ''}`)) return;
    exFinish();
  };
  $('#ex-submit').onclick = submit; if ($('#ex-submit2')) $('#ex-submit2').onclick = submit;
  $('#ex-pause').onclick = () => { exSave(); document.body.classList.remove('examing'); clearInterval(exTick); EX.paused = true; $('#exam').innerHTML = `<div class="empty">Exam saved${EX.dur ? ' (the clock keeps running)' : ''}. <button class="btn primary" id="ex-resume">Resume exam</button></div>`; $('#ex-resume').onclick = () => { delete EX.paused; renderExam(); }; };
  exTick = setInterval(() => {
    const t = $('#ex-timer'); if (!t) return clearInterval(exTick);
    const el = (Date.now() - EX.start) / 1000;
    if (EX.dur) { const left = EX.dur - el; t.textContent = fmtT(left); t.classList.toggle('low', left < 300); if (left <= 0) { clearInterval(exTick); alert("Time's up. Your exam has been submitted."); exFinish(); } }
    else t.textContent = fmtT(el);
  }, 1000);
}
function exFinish(){
  EX.used = Math.min((Date.now() - EX.start) / 1000, EX.dur || Infinity);
  EX.phase = 'grading'; EX.i = 0; exSave(); renderExam(); window.scrollTo(0, 0);
}
function renderExamGrading(){
  const q = QBY.get(EX.ids[EX.i]), g = EX.grades[q.id], done = EX.ids.every(id => EX.grades[id] !== undefined);
  $('#exam').innerHTML = `<div class="ex-bar"><b>Grade yourself</b>${exNav('grading')}<span class="grow"></span>
      <span class="hint">${Object.keys(EX.grades).length} / ${EX.ids.length} graded</span>
      <button class="btn primary" id="ex-results" ${done ? '' : 'disabled'}>See results</button></div>
    <div class="card ex-card">
      <div class="qhead"><span class="unum">Problem ${EX.i + 1}</span><span class="unum sm">${num(q)}</span><span class="where">${esc(examLabel(D.exams[q.e]))} · Problem ${q.n}</span><span class="tchip">${esc(q.tp[0])}</span></div>
      ${exQuestion(q)}
      <div class="gp"><b>How did it go?</b>
        <button class="btn b ${g===0?'on':''}" data-s="0">Missed <span class="kbd">1</span></button>
        <button class="btn m ${g===0.5?'on':''}" data-s="0.5">Partly <span class="kbd">2</span></button>
        <button class="btn g ${g===1?'on':''}" data-s="1">Got it <span class="kbd">3</span></button></div>
    </div>
    ${solHTML(q)}`;
  document.querySelectorAll('.ex-dot').forEach(b => b.onclick = () => { EX.i = +b.dataset.i; exSave(); renderExam(); window.scrollTo(0, 0); });
  document.querySelectorAll('#exam [data-s]').forEach(b => b.onclick = () => exGrade(+b.dataset.s));
  $('#ex-results').onclick = () => { EX.phase = 'results'; exRecordHistory(); exSave(); renderExam(); window.scrollTo(0, 0); };
  document.querySelectorAll('#exam .qimg').forEach(i => i.onclick = () => { $('#zoom img').src = i.src; $('#zoom').hidden = false; });
}
function exGrade(s){
  const q = QBY.get(EX.ids[EX.i]);
  if (EX.grades[q.id] === undefined) recordGrade(q, s, 'exam'); else { const L = S.grades[q.id]; if (L && L.length) L[L.length - 1].s = s; }
  EX.grades[q.id] = s;
  const nextUngraded = EX.ids.findIndex(id => EX.grades[id] === undefined);
  if (nextUngraded >= 0) EX.i = nextUngraded;
  exSave(); renderExam(); window.scrollTo(0, 0);
}
let histOpen = null;
const GLAB = g => g >= 1 ? '<span class="gmark ok">✓ Got it</span>' : g > 0 ? '<span class="gmark part">½ Partly</span>' : '<span class="gmark bad">✗ Missed</span>';
function exHistList(h, onlyMissed){ return (h.ids || []).filter(id => QBY.has(id) && (!onlyMissed || h.g[id] < 1)); }
function exMissedAll(){ // every problem not fully right on its most recent exam attempt
  const last = new Map();
  for (const h of S.examHist || []) if (h.g) for (const id of h.ids) if (QBY.has(id)) last.set(id, h.g[id]);
  return [...last].filter(([, g]) => g < 1).map(([id]) => id);
}
function exHistCount(h){
  const m = h.ids.filter(id => h.g[id] === 0).length, p = h.ids.filter(id => h.g[id] > 0 && h.g[id] < 1).length;
  return m || p ? ' · <span class="hmiss">' + [m && m + ' missed', p && p + ' partly'].filter(Boolean).join(', ') + '</span>' : ' · <span class="hint">all right</span>';
}
function exHistDetail(h, i){
  if (!h.g) return `<div class="hdet"><p class="hint">Problem-by-problem results weren't saved for this exam (it was taken before this feature). Exams you take from now on will show them here.</p></div>`;
  const ids = exHistList(h, false), nm = ids.filter(id => h.g[id] < 1).length;
  const nameOf = (id, k) => { const q = QBY.get(id), e = D.exams[q.e]; return h.type === 'past' ? `${q.whole ? 'Page' : 'Problem'} ${q.n}` : `${k + 1}. ${esc(examLabel(e))} · ${q.whole ? 'Page' : 'Problem'} ${q.n}`; };
  return `<div class="hdet">
    <div class="qlist">${ids.map((id, k) => `<div class="qi" data-h="${i}" data-i="${k}" data-only="0"><b>${GLAB(h.g[id])}<span class="unum sm">${num(QBY.get(id))}</span>${nameOf(id, k)}</b>${esc(QBY.get(id).tp[0])}</div>`).join('')}</div>
    <div class="actions">${nm ? `<button class="btn primary" data-act="miss" data-h="${i}">Practice the ${nm} I missed</button>` : '<span class="hint">You got every problem on this exam.</span>'}<button class="btn" data-act="all" data-h="${i}">Redo all ${ids.length}</button>${h.type === 'past' && h.e != null && D.exams[h.e] ? `<span class="grow"></span><a class="btn" href="${esc(D.exams[h.e].url)}" target="_blank" rel="noopener">Exam PDF ↗</a>` : ''}</div>
  </div>`;
}
function exRecordHistory(){
  if (EX.logged) return; EX.logged = true;
  const score = EX.ids.reduce((a, id) => a + EX.grades[id], 0) / EX.ids.length;
  (S.examHist ||= []).push({at: Date.now(), type: EX.type, title: exTitle(EX), n: EX.ids.length, score, used: EX.used, e: EX.e, ids: EX.ids.slice(), g: Object.assign({}, EX.grades)});
  S.examHist = S.examHist.slice(-100);
}
function renderExamResults(){
  const score = EX.ids.reduce((a, id) => a + EX.grades[id], 0) / EX.ids.length;
  const byU = new Map(); for (const id of EX.ids) { const u = UNIT.get(id).u; (byU.get(u) || byU.set(u, []).get(u)).push(id); }
  const rows = [...byU].map(([u, ids]) => [u, ids, ids.reduce((a, id) => a + EX.grades[id], 0) / ids.length]).sort((a, b) => a[2] - b[2] || a[0] - b[0]);
  const weakest = rows[0], missed = EX.ids.filter(id => EX.grades[id] < 1);
  $('#exam').innerHTML = `<div class="ex-results card">
    <div class="ex-score"><b>${Math.round(score * 100)}%</b><span>${esc(exTitle(EX))} · ${EX.ids.length} problems · ${fmtT(EX.used)}${EX.dur ? ' of ' + fmtT(EX.dur) : ''}</span></div>
    <div class="pop-head">By unit</div>
    ${rows.map(([u, ids, s]) => `<div class="prow"><span><span class="unum sm">${u}</span>${esc(unitName(u))} <span class="hint">(${ids.length})</span></span><span class="pbar"><i style="width:${Math.round(s*100)}%;background:${mcol(s)}"></i></span><span>${Math.round(s*100)}%</span></div>`).join('')}
    <div class="actions">
      ${weakest && weakest[2] < 1 ? `<button class="btn primary" id="ex-weak">Practice unit ${weakest[0]}: ${esc(unitName(weakest[0]))}</button>` : ''}
      ${missed.length ? `<button class="btn" id="ex-miss">Review the ${missed.length} I didn't fully get</button>` : ''}
      <span class="grow"></span>${EX.type === 'past' ? `<a class="btn" href="${esc(D.exams[EX.e].url)}" target="_blank" rel="noopener">Original exam PDF ↗</a>${D.exams[EX.e].sol ? `<a class="btn" href="${esc(D.exams[EX.e].sol)}" target="_blank" rel="noopener">Official solutions ↗</a>` : ''}` : ''}<button class="btn" id="ex-new">New exam</button></div></div>`;
  if ($('#ex-weak')) $('#ex-weak').onclick = () => { const u = weakest[0]; const L = courseQs().filter(q => UNIT.get(q.id).u === u).sort((a, b) => UNIT.get(a.id).k - UNIT.get(b.id).k); practiceSet(L, 0, 'Unit ' + u, 'unit'); };
  if ($('#ex-miss')) $('#ex-miss').onclick = () => practiceSet(missed.map(id => QBY.get(id)), 0, 'practice exam', 'missed');
  $('#ex-new').onclick = () => { EX = null; exDraft = null; exSave(); renderExam(); };
}
document.addEventListener('keydown', e => {
  if (!$('#view-exam').classList.contains('active') || !EX || (e.target.matches && e.target.matches('input,select,textarea')) || e.metaKey || e.ctrlKey || e.altKey) return;
  if (EX.paused) return;
  if (EX.phase === 'taking' || EX.phase === 'grading') {
    if (e.key === 'ArrowRight' && EX.i < EX.ids.length - 1) { EX.i++; if (!EX.seen.includes(EX.i)) EX.seen.push(EX.i); exSave(); renderExam(); }
    else if (e.key === 'ArrowLeft' && EX.i > 0) { EX.i--; exSave(); renderExam(); }
  }
  if (EX.phase === 'grading') { if (e.key === '1') exGrade(0); else if (e.key === '2') exGrade(0.5); else if (e.key === '3') exGrade(1); }
});

/* ---------- wiring ---------- */
document.querySelectorAll('.tab').forEach(b => b.onclick = () => {
  document.querySelectorAll('.tab').forEach(x => x.classList.toggle('active', x === b));
  document.querySelectorAll('.view').forEach(v => v.classList.toggle('active', v.id === 'view-' + b.dataset.view));
  if (b.dataset.view === 'progress') renderProgress();
  if (b.dataset.view === 'missed') renderMissed();
  if (b.dataset.view === 'viz') renderVizTab();
  if (b.dataset.view === 'exam') renderExam(); else { document.body.classList.remove('examing'); clearInterval(exTick); }
});
$('#f-course').onchange = e => { U.course = e.target.value; U.topics = null; U.y0 = U.y1 = null; renderFilters(); rebuild(); };
$('#f-mode').onclick = e => { const m = e.target.closest('button')?.dataset.mode; if (!m) return; U.mode = m; renderFilters(); rebuild(m === 'standard'); };
$('#f-order').onchange = e => { U.order = e.target.value; rebuild(); };
$('#f-topics').onchange = () => { U.topics = [...document.querySelectorAll('#f-topics input:checked')].map(i => i.value); rebuild(true); };
$('#t-all').onclick = () => { U.topics = D.courses[U.course].topics.slice(); renderFilters(); rebuild(true); };
$('#t-none').onclick = () => { U.topics = []; renderFilters(); rebuild(); };
$('#f-diff').onchange = () => { U.diff = [...document.querySelectorAll('#f-diff input:checked')].map(i => i.value); rebuild(true); };
$('#f-type').onchange = () => { U.types = [...document.querySelectorAll('#f-type input:checked')].map(i => i.value); rebuild(true); };
$('#f-y0').onchange = e => { U.y0 = +e.target.value || null; rebuild(true); };
$('#f-y1').onchange = e => { U.y1 = +e.target.value || null; rebuild(true); };
$('#f-cat').onchange = () => { U.cats = [...document.querySelectorAll('#f-cat input:checked')].map(i => i.value); rebuild(true); };
$('#f-text').onchange = e => { U.textOnly = e.target.checked; rebuild(true); };
$('#zoom').onclick = () => $('#zoom').hidden = true;
document.querySelectorAll('[data-dd]').forEach(b => b.onclick = ev => {
  ev.stopPropagation();
  const p = $('#' + b.dataset.dd), open = !p.classList.contains('open');
  document.querySelectorAll('.pop.open').forEach(x => x.classList.remove('open'));
  document.querySelectorAll('.chip.open').forEach(x => x.classList.remove('open'));
  if (open) { p.classList.add('open'); b.classList.add('open'); }
});
document.querySelectorAll('.pop').forEach(p => p.addEventListener('click', ev => ev.stopPropagation()));
document.addEventListener('click', () => {
  document.querySelectorAll('.pop.open,.menu.open').forEach(x => x.classList.remove('open'));
  document.querySelectorAll('.chip.open').forEach(x => x.classList.remove('open'));
});
$('#b-list').onclick = () => { showList = !showList; persistUI(); renderFilters(); renderList(); };
$('#b-theme').onclick = () => {
  const t = document.documentElement.dataset.theme === 'dark' ? 'light' : 'dark';
  document.documentElement.dataset.theme = t; localStorage.setItem('math241-theme', t);
  if (window.Plotly && $('#viz-plot') && cur && VZC.has(cur.id)) { const [d, l] = themedPlot(VZC.get(cur.id).plot); Plotly.react('viz-plot', d, l); }
};

/* ---------- full-screen shuffle (focus) mode ---------- */
let focusSaved = null;
function enterFocus(){
  if (focusSaved) return;
  focusSaved = {order: U.order, mode: U.mode};
  SEED = Math.floor(Math.random() * 1e5);
  document.body.classList.add('focus');
  if (reviewing && U.mode === 'standard') {   // reviewing a missed section: shuffle just those questions
    pool = seeded(pool, SEED); idx = 0; cur = pool[0]; showSol = false; renderCard(); renderList();
  } else { U.mode = 'standard'; U.order = 'random'; renderFilters(); rebuild(); }   // fresh shuffle of the current filters
  const el = document.documentElement;
  if (el.requestFullscreen) el.requestFullscreen().catch(() => {});   // still works as a full-window view if full screen is refused
  window.scrollTo(0, 0);
}
function exitFocus(){
  if (!focusSaved) return;
  U.order = focusSaved.order; U.mode = focusSaved.mode; focusSaved = null;
  document.body.classList.remove('focus');
  if (document.fullscreenElement && document.exitFullscreen) document.exitFullscreen().catch(() => {});
  renderFilters(); if (reviewing) { renderCard(); renderList(); } else rebuild(true);
}
$('#b-focus').onclick = enterFocus;
$('#b-focus-exit').onclick = exitFocus;
document.addEventListener('fullscreenchange', () => { if (!document.fullscreenElement && focusSaved) exitFocus(); });

document.addEventListener('keydown', e => {
  if (!$('#view-practice').classList.contains('active') || (e.target.matches && e.target.matches('input,select,textarea')) || e.metaKey || e.ctrlKey || e.altKey) return;
  if (e.key === 'ArrowRight' || (focusSaved && e.key === ' ')) { e.preventDefault(); next(); }
  else if (e.key === '0' && askGrade) advance();
  else if (e.key === 'ArrowLeft') prev();
  else if (e.key.toLowerCase() === 's' && !e.metaKey && !e.ctrlKey) { showSol = !showSol; renderCard(); }
  else if (e.key.toLowerCase() === 'v') { if (cur && cur.vz) { showViz = !showViz; renderCard(); } }
  else if (e.key.toLowerCase() === 'f') { focusSaved ? exitFocus() : enterFocus(); }
  else if (e.key === '1') grade(0); else if (e.key === '2') grade(0.5); else if (e.key === '3') grade(1);
  else if (e.key === 'Escape') { if (!$('#zoom').hidden) $('#zoom').hidden = true; else if (askGrade) { askGrade = false; renderCard(); } else if (showViz) { showViz = false; renderCard(); } else exitFocus(); }
});

if (!D.courses[U.course]) U.course = Object.keys(D.courses)[0];
renderFilters(); rebuild(); initLibrary();
})();
