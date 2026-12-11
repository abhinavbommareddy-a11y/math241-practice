/* UMD Testbank Practice — vanilla JS, data from data/data.js (window.DATA) */
(() => {
const D = window.DATA;
const $ = s => document.querySelector(s);
const esc = s => String(s ?? '').replace(/[&<>"]/g, c => ({'&':'&amp;','<':'&lt;','>':'&gt;','"':'&quot;'}[c]));
const IMG = 'data/img/';
const QBY = new Map(D.q.map(q => [q.id, q]));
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
  return {n, acc: n ? sum / n : null, mastery: sig(theta(c, t))};
};

/* ---------- UI state ---------- */
const U = Object.assign({course: Object.keys(D.courses)[0], mode:'standard', order:'random', topics:null,
  types:['Midterm','Final'], y0:null, y1:null, cats:['hh','ch','cc','ha','none'], textOnly:false}, S.ui);
const CATS = {hh:'Human work · human answer', ch:'Claude work · human answer', cc:'Claude work · Claude answer*', ha:'Human answer only', none:'No solution yet'};
const catOf = q => q.cat || 'none';
let reviewing = false, pool = [], idx = 0, cur = null, showSol = false, why = '', listLimit = 120, showScan = false;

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

function persistUI(){ S.ui = {course:U.course, mode:U.mode, order:U.order, topics:U.topics, types:U.types, y0:U.y0, y1:U.y1, cats:U.cats, textOnly:U.textOnly, known:U.known}; save(); }

/* ---------- filters ---------- */
function courseQs(){ return D.q.filter(q => q.c === U.course); }
function filtered(){
  const tps = new Set(U.topics);
  return courseQs().filter(q => {
    const e = D.exams[q.e];
    if (!U.types.includes(e.t === 'Final' ? 'Final' : 'Midterm')) return false;
    if (U.y0 && e.y < U.y0) return false;
    if (U.y1 && e.y > U.y1) return false;
    if (!U.cats.includes(catOf(q))) return false;
    if (U.textOnly && !q.qt) return false;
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
  if (U.order === 'newest') return list.slice().sort((a,b) => (k(b).y - k(a).y) || a.e - b.e || a.n - b.n);
  if (U.order === 'oldest') return list.slice().sort((a,b) => (k(a).y - k(b).y) || a.e - b.e || a.n - b.n);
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
    return `<label class="topic"><input type="checkbox" value="${esc(t)}" ${U.topics.includes(t)?'checked':''}><span>${esc(t)}</span><span class="n">${cnt(t)}</span>${bar}</label>`;
  }).join('');
  const ys = qs.map(q => D.exams[q.e].y).filter(Boolean);
  $('#f-y0').min = $('#f-y1').min = Math.min(...ys); $('#f-y0').max = $('#f-y1').max = Math.max(...ys);
  $('#f-y0').placeholder = Math.min(...ys); $('#f-y1').placeholder = Math.max(...ys);
  $('#f-y0').value = U.y0 || ''; $('#f-y1').value = U.y1 || '';
  document.querySelectorAll('#f-type input').forEach(i => i.checked = U.types.includes(i.value));
  document.querySelectorAll('#f-cat input').forEach(i => i.checked = U.cats.includes(i.value));
  const cc = {}; for (const q of qs) cc[catOf(q)] = (cc[catOf(q)] || 0) + 1;
  document.querySelectorAll('#f-cat label').forEach(l => { const v = l.querySelector('input').value; let n = l.querySelector('.n'); if (!n) { n = document.createElement('span'); n.className = 'n'; l.append(n); } n.textContent = cc[v] || 0; });
  $('#f-text').checked = !!U.textOnly; $('#f-order').value = U.order;
  document.querySelectorAll('#f-mode button').forEach(b => b.classList.toggle('on', b.dataset.mode === U.mode));
  $('#std-opts').hidden = U.mode !== 'standard';
  $('#list-wrap').hidden = U.mode !== 'standard';
  $('#mode-hint').textContent = U.mode === 'adaptive'
    ? 'Picks questions from your weakest topics at a difficulty just above your level, and brings back ones you missed.'
    : 'Work through every question that matches your filters, in the order you choose.';
}
const mcol = m => m < .4 ? 'var(--bad)' : m < .65 ? 'var(--mid)' : 'var(--good)';

function rebuild(keepCur){
  reviewing = false;
  persistUI();
  const list = filtered();
  $('#pool-count').textContent = `${list.length} question${list.length===1?'':'s'} match`;
  if (U.mode === 'standard') {
    pool = ordered(list);
    idx = keepCur && cur ? Math.max(0, pool.findIndex(q => q.id === cur.id)) : 0;
    cur = pool[idx] || null; why = '';
  } else {
    pool = list;
    if (!(keepCur && cur && pool.includes(cur))) pickAdaptive();
  }
  showSol = false; listLimit = 120;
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
  (S.grades[cur.id] ||= []).push({s, t: Date.now(), m: U.mode});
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
  if (U.mode === 'adaptive') { renderFilters(); next(); } else { renderCard(); renderList(); setTimeout(next, 250); }
}

function next(){
  showSol = false;
  if (U.mode === 'adaptive') pickAdaptive();
  else if (pool.length) { idx = (idx + 1) % pool.length; cur = pool[idx]; }
  renderCard(); renderList(); window.scrollTo({top: 0, behavior: 'smooth'});
}
function prev(){
  if (U.mode !== 'standard' || !pool.length) return;
  showSol = false; idx = (idx - 1 + pool.length) % pool.length; cur = pool[idx]; renderCard(); renderList();
}

/* ---------- rendering ---------- */
function renderCard(){
  const el = $('#card');
  if (!cur) { el.innerHTML = `<div class="empty">No questions match these filters. Try selecting more topics or widening the year range.</div>`; return; }
  const e = D.exams[cur.e], g = lastGrade(cur.id);
  const pdfLink = e.sol ? ` <a href="${esc(e.sol)}" target="_blank" rel="noopener">Official solution PDF ↗</a>` : '';
  const offImgs = () => cur.an.map(i => `<img class="qimg" loading="lazy" src="${IMG+i}" alt="Official answer to question ${cur.n}">`).join('');
  const cat = catOf(cur);
  const head = `<h4><span class="badge ${cat}">${CATS[cat]}</span></h4>`;
  const solBlock = !showSol ? ''
    : cat === 'hh' ? `<div class="sol">${head}<p class="warn">Official UMD solution.</p>${offImgs()}</div>`
    : cat === 'ch' ? `<div class="sol claude">${head}<p class="warn">The steps below were written by Claude. The final answer is the official UMD answer, shown underneath.</p><div class="qtext">${md(cur.cs)}</div><h4 style="margin-top:12px"><span class="badge hh">Official answer</span></h4>${offImgs()}</div>`
    : cat === 'ha' ? `<div class="sol">${head}<p class="warn">Official UMD final answer. Worked steps haven't been written yet.</p>${offImgs()}</div>`
    : cat === 'cc' ? `<div class="sol claude">${head}<p class="warn"><b>*</b> No official answer exists for this problem. Both the work and the answer were written by Claude and may contain mistakes.${pdfLink}</p><div class="qtext">${md(cur.cs)}</div></div>`
    : `<div class="sol">${head}<p>No solution has been written for this problem yet. ${e.sol ? `<a href="${esc(e.sol)}" target="_blank" rel="noopener">Open the solution PDF ↗</a> and find problem ${cur.n} (page ${cur.pg ?? '?'} of the exam).` : 'No solution file was posted for this exam.'}</p></div>`;
  const pos = U.mode === 'standard' ? `<span class="grade-lbl">${idx+1} / ${pool.length}</span>` : `<span class="grade-lbl">${S.step} answered overall</span>`;
  el.innerHTML = `
    ${why ? `<div class="why">${why}</div>` : ''}
    <div class="meta">
      <span class="pill red">${esc(cur.c)}</span>
      <span class="pill">${esc(examLabel(e))}</span>
      ${e.ins ? `<span class="pill">${esc(e.ins)}</span>` : ''}
      <span class="pill">${cur.whole ? 'Page ' + cur.n : 'Problem ' + cur.n}</span>
      ${cur.pts ? `<span class="pill">${cur.pts} pts</span>` : ''}
      ${cur.tp.map(t => `<span class="pill t">${esc(t)}</span>`).join('')}
      <span class="badge ${catOf(cur)}">${CATS[catOf(cur)]}</span>
      ${cur.qflag ? `<span class="badge qflag" title="${esc(cur.qflag)}">* Questionable</span>` : ''}
    </div>
    ${cur.qt && !showScan ? `<div class="src">${cur.qsrc === 'claude' ? '<span class="badge claude">Transcribed by Claude from the scan</span>' : cur.qsrc === 'p2tc' ? '<span class="badge ocr">Pix2Text OCR, cleaned up by Claude</span>' : '<span class="badge ocr">Transcribed by Pix2Text (OCR), may have errors. Check the scan</span>'}<button class="link" id="b-scan">Show original scan</button></div><div class="qtext">${md(cur.qt)}</div>` : ''}
    ${!cur.qt || showScan ? `${cur.qt ? `<div class="src"><button class="link" id="b-scan">Show formatted text</button></div>` : ''}${cur.im.map(i => `<img class="qimg" src="${IMG+i}" alt="Question ${cur.n} from ${esc(cur.c)} ${esc(examLabel(e))}">`).join('')}` : ''}
    ${showSol && cur.qflag ? `<div class="qwarn"><b>* Questionable:</b> ${esc(cur.qflag)}</div>` : ''}${solBlock}
    <div class="actions">
      ${U.mode === 'standard' ? `<button class="btn" id="b-prev" title="Previous (←)">←</button>` : ''}
      <button class="btn" id="b-sol">${showSol ? 'Hide' : 'Show'} solution <span class="kbd">S</span></button>
      <a class="btn ghost" href="${esc(e.url)}" target="_blank" rel="noopener">Original PDF ↗</a>
      <span class="spacer"></span>
      <span class="grade-lbl">How did it go?</span>
      <button class="btn b ${g===0?'on':''}" data-s="0">Missed <span class="kbd">1</span></button>
      <button class="btn m ${g===0.5?'on':''}" data-s="0.5">Partly <span class="kbd">2</span></button>
      <button class="btn g ${g===1?'on':''}" data-s="1">Got it <span class="kbd">3</span></button>
      <button class="btn primary" id="b-next" title="Next (→)">Next →</button>
    </div>
    <div class="actions">${pos}</div>`;
  el.querySelectorAll('[data-s]').forEach(b => b.onclick = () => grade(+b.dataset.s));
  $('#b-next').onclick = next;
  $('#b-sol').onclick = () => { showSol = !showSol; renderCard(); };
  if ($('#b-scan')) $('#b-scan').onclick = () => { showScan = !showScan; renderCard(); };
  if ($('#b-prev')) $('#b-prev').onclick = prev;
  el.querySelectorAll('.qimg').forEach(i => i.onclick = () => { $('#zoom img').src = i.src; $('#zoom').hidden = false; });
}

function renderList(){
  if (U.mode !== 'standard') return;
  $('#list-count').textContent = `${pool.length} total`;
  const html = pool.slice(0, listLimit).map((q, i) => {
    const e = D.exams[q.e], g = lastGrade(q.id);
    const st = g === null ? '' : `<span class="st ${g===1?'g':g===0?'b':'m'}"></span>`;
    return `<div class="qi ${cur && q.id===cur.id?'cur':''}" data-i="${i}">${st}<b>${esc(examLabel(e))} · ${q.whole?'Page':'Problem'} ${q.n}</b>${esc(q.tp.join(', '))}<span class="badge sm ${catOf(q)}">${CATS[catOf(q)]}</span>${q.qflag ? '<span class="badge sm qflag">* Questionable</span>' : ''}</div>`;
  }).join('') + (pool.length > listLimit ? `<button class="btn ghost" id="q-more">Show ${Math.min(120, pool.length-listLimit)} more</button>` : '');
  $('#qlist').innerHTML = html;
  $('#qlist').querySelectorAll('.qi').forEach(d => d.onclick = () => { idx = +d.dataset.i; cur = pool[idx]; showSol = false; renderCard(); renderList(); window.scrollTo({top:0,behavior:'smooth'}); });
  if ($('#q-more')) $('#q-more').onclick = () => { listLimit += 120; renderList(); };
}

/* ---------- library ---------- */
let libLimit = 100;
const PAIRED = new Set(D.exams.map(e => e.sol).filter(Boolean));
function renderLibrary(){
  const q = $('#l-q').value.toLowerCase().replace(/\s+/g, ''), dept = $('#l-dept').value, c = $('#l-course').value, t = $('#l-type').value, so = $('#l-sol').checked;
  const rows = D.exams.filter(e => (!e.isSol || !PAIRED.has(e.url)) &&
    (!dept || e.c.startsWith(dept)) && (!c || e.c === c) && (!t || e.t === t) && (!so || e.sol || e.wa || e.isSol) &&
    (!q || `${e.c}${e.sem}${e.y}${e.ins}${e.t}${e.name}`.toLowerCase().replace(/\s+/g, '').includes(q)))
    .sort((a,b) => a.c.localeCompare(b.c) || (b.y - a.y) || examLabel(a).localeCompare(examLabel(b)));
  $('#l-count').textContent = `${rows.length} exams`;
  $('#l-body').innerHTML = rows.slice(0, libLimit).map(e => `<tr>
    <td><b>${esc(e.c)}</b>${D.courses[e.c] ? ` <span class="pill t" style="font-size:11px">practice</span>` : ''}</td>
    <td>${esc(e.sem||'')} ${e.y||''}</td><td>${esc(e.t)}${e.num?' '+e.num:''}</td><td>${esc(e.ins||'')}</td>
    <td><a href="${esc(e.url)}" target="_blank" rel="noopener">${e.isSol ? 'Solutions' : e.wa ? 'Exam + answers' : 'Exam'} ↗</a>${e.sol ? ` · <a href="${esc(e.sol)}" target="_blank" rel="noopener">Solutions ↗</a>` : ''}</td></tr>`).join('');
  $('#l-more').hidden = rows.length <= libLimit;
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
    if (!att.length) return '';
    const all = att.flatMap(q => S.grades[q.id]);
    const acc = all.reduce((a, g) => a + g.s, 0) / all.length;
    return `<div class="pc"><h3>${c}</h3><div class="sub">${esc(v.name)} · ${att.length} questions tried · ${Math.round(acc*100)}% score</div>
      ${v.topics.map(t => { const st = topicStats(c, t); return `<div class="prow"><span>${esc(t)}</span>
        <span class="pbar"><i style="width:${Math.round(st.mastery*100)}%;background:${mcol(st.mastery)}"></i></span>
        <span style="color:var(--mute)">${st.n ? Math.round(st.mastery*100) + '%' : '—'}</span></div>`; }).join('')}</div>`;
  }).join('');
  $('#prog').innerHTML = (cards ? `<div class="pgrid">${cards}</div>` : `<div class="empty">No questions graded yet. Mark questions “Got it / Partly / Missed” in Practice and your topic mastery shows up here.</div>`)
    + `<p style="text-align:center;margin-top:20px"><button class="btn ghost" id="reset">Reset all progress</button></p>
       <p class="hint" style="text-align:center">Mastery is an Elo-style estimate per topic: it rises more when you get hard questions right and falls more when you miss easy ones.</p>`;
  $('#reset').onclick = () => { if (confirm('Erase all grades and mastery for every course?')) { S.grades = {}; S.theta = {}; S.qd = {}; S.srs = {}; S.step = 0; save(); renderProgress(); renderFilters(); rebuild(); } };
}

/* ---------- missed questions, grouped by topic section ---------- */
let mPartly = true;
function missedQs(){
  return courseQs().filter(q => { const g = lastGrade(q.id); return g === 0 || (mPartly && g === 0.5); });
}
function practiceSet(list, i, label){
  if (focusSaved) exitFocus();
  U.mode = 'standard'; renderFilters();
  pool = list.slice(); idx = i; reviewing = true; cur = pool[idx]; showSol = false;
  document.querySelectorAll('.tab').forEach(x => x.classList.toggle('active', x.dataset.view === 'practice'));
  document.querySelectorAll('.view').forEach(v => v.classList.toggle('active', v.id === 'view-practice'));
  $('#pool-count').textContent = `Reviewing ${pool.length} missed question${pool.length===1?'':'s'}${label ? ' in ' + label : ''} (change a filter to go back)`;
  renderCard(); renderList(); window.scrollTo({top: 0});
}
function renderMissed(){
  const qs = missedQs(), topics = D.courses[U.course].topics.concat(['Other']);
  const by = new Map(topics.map(t => [t, []]));
  for (const q of qs) (by.get(q.tp[0]) || by.get('Other')).push(q);
  const nMiss = qs.filter(q => lastGrade(q.id) === 0).length;
  $('#m-sum').textContent = qs.length ? `${qs.length} question${qs.length===1?'':'s'}: ${nMiss} missed${mPartly ? `, ${qs.length - nMiss} partly` : ''}. Grouped by each question's main topic; your latest grade counts.` : '';
  const secs = topics.filter(t => by.get(t).length).sort((a, b) => by.get(b).length - by.get(a).length);
  $('#missed').innerHTML = secs.length ? secs.map(t => {
    const L = by.get(t);
    return `<div class="miss-sec"><h3><span>${esc(t)} <span class="n">${L.length} question${L.length===1?'':'s'}</span></span>
      <button class="btn primary" data-t="${esc(t)}">Practice this section</button></h3>
      <div class="qlist">${L.map((q, i) => { const e = D.exams[q.e], g = lastGrade(q.id);
        return `<div class="qi" data-t="${esc(t)}" data-i="${i}"><span class="st ${g===0?'b':'m'}"></span><b>${esc(examLabel(e))} · ${q.whole?'Page':'Problem'} ${q.n}</b>${esc(q.tp.join(', '))}<span class="badge sm ${catOf(q)}">${CATS[catOf(q)]}</span></div>`; }).join('')}</div></div>`;
  }).join('') : `<div class="empty">Nothing missed yet. Questions you mark “Missed”${mPartly ? ' or “Partly”' : ''} in Practice show up here, grouped by topic. A question leaves this list once you grade it “Got it”.</div>`;
  $('#missed').querySelectorAll('button[data-t]').forEach(b => b.onclick = () => practiceSet(by.get(b.dataset.t), 0, b.dataset.t));
  $('#missed').querySelectorAll('.qi').forEach(d => d.onclick = () => practiceSet(by.get(d.dataset.t), +d.dataset.i, d.dataset.t));
}
$('#m-partly').onchange = e => { mPartly = e.target.checked; renderMissed(); };

/* ---------- wiring ---------- */
document.querySelectorAll('.tab').forEach(b => b.onclick = () => {
  document.querySelectorAll('.tab').forEach(x => x.classList.toggle('active', x === b));
  document.querySelectorAll('.view').forEach(v => v.classList.toggle('active', v.id === 'view-' + b.dataset.view));
  if (b.dataset.view === 'progress') renderProgress();
  if (b.dataset.view === 'missed') renderMissed();
});
$('#f-course').onchange = e => { U.course = e.target.value; U.topics = null; U.y0 = U.y1 = null; renderFilters(); rebuild(); };
$('#f-mode').onclick = e => { const m = e.target.closest('button')?.dataset.mode; if (!m) return; U.mode = m; renderFilters(); rebuild(m === 'standard'); };
$('#f-order').onchange = e => { U.order = e.target.value; rebuild(); };
$('#f-topics').onchange = () => { U.topics = [...document.querySelectorAll('#f-topics input:checked')].map(i => i.value); rebuild(true); };
$('#t-all').onclick = () => { U.topics = D.courses[U.course].topics.slice(); renderFilters(); rebuild(true); };
$('#t-none').onclick = () => { U.topics = []; renderFilters(); rebuild(); };
$('#f-type').onchange = () => { U.types = [...document.querySelectorAll('#f-type input:checked')].map(i => i.value); rebuild(true); };
$('#f-y0').onchange = e => { U.y0 = +e.target.value || null; rebuild(true); };
$('#f-y1').onchange = e => { U.y1 = +e.target.value || null; rebuild(true); };
$('#f-cat').onchange = () => { U.cats = [...document.querySelectorAll('#f-cat input:checked')].map(i => i.value); rebuild(true); };
$('#f-text').onchange = e => { U.textOnly = e.target.checked; rebuild(true); };
$('#zoom').onclick = () => $('#zoom').hidden = true;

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
  if (!$('#view-practice').classList.contains('active') || e.target.matches('input,select,textarea')) return;
  if (e.key === 'ArrowRight' || (focusSaved && e.key === ' ')) { e.preventDefault(); next(); }
  else if (e.key === 'ArrowLeft') prev();
  else if (e.key.toLowerCase() === 's') { showSol = !showSol; renderCard(); }
  else if (e.key.toLowerCase() === 'f') { focusSaved ? exitFocus() : enterFocus(); }
  else if (e.key === '1') grade(0); else if (e.key === '2') grade(0.5); else if (e.key === '3') grade(1);
  else if (e.key === 'Escape') { if (!$('#zoom').hidden) $('#zoom').hidden = true; else exitFocus(); }
});

if (!D.courses[U.course]) U.course = Object.keys(D.courses)[0];
renderFilters(); rebuild(); initLibrary();
})();
