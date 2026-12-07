(() => {
'use strict';
const KEY = { bank: 'afq03_bank', sess: 'afq03_session', hist: 'afq03_history' };
const $ = s => document.querySelector(s);
const store = {
  get(k, d) { try { const v = localStorage.getItem(k); return v ? JSON.parse(v) : d; } catch { return d; } },
  set(k, v) { try { localStorage.setItem(k, JSON.stringify(v)); } catch (e) { console.warn('localStorage gagal', e); } },
  del(k) { try { localStorage.removeItem(k); } catch {} }
};

let bank = [], byId = {}, sess = null, size = 16, shown = null, filter = 'all', competencyFilter = 'all';
let selectedCompetencies = new Set();
let selectedCompetenciesInitialized = false;

/* ---------- Bank soal ---------- */
function loadBank() {
  const saved = store.get(KEY.bank, null);
  if (saved && saved.version === QUESTIONS_VERSION && saved.items && saved.items.length === QUESTIONS.length) bank = saved.items;
  else { bank = QUESTIONS; store.set(KEY.bank, { version: QUESTIONS_VERSION, items: QUESTIONS }); }
  byId = Object.fromEntries(bank.map(q => [q.id, q]));
}

/* ---------- Util ---------- */
const shuffle = a => { a = [...a]; for (let i = a.length - 1; i > 0; i--) { const j = Math.floor(Math.random() * (i + 1)); [a[i], a[j]] = [a[j], a[i]]; } return a; };
const fmtNum = n => String(Math.round(n * 10) / 10).replace('.', ',');
const fmtDur = ms => { const s = Math.round(ms / 1000), h = Math.floor(s / 3600), m = Math.floor(s % 3600 / 60), d = s % 60; return h ? `${h} j ${m} m ${d} d` : `${m} m ${d} d`; };
const fmtDate = t => new Date(t).toLocaleString('id-ID', { day: 'numeric', month: 'short', year: 'numeric', hour: '2-digit', minute: '2-digit' });
const LABEL = { correct: 'Benar', wrong: 'Salah', blank: 'Tidak dijawab' };
function show(id) { document.querySelectorAll('.view').forEach(v => v.hidden = v.id !== id); window.scrollTo(0, 0); }
function ask(title, msg, ok = 'Ya') {
  return new Promise(res => {
    $('#dlgTitle').textContent = title; $('#dlgMsg').textContent = msg; $('#dlgOk').textContent = ok;
    const d = $('#dlg'); d.returnValue = 'no';
    d.addEventListener('close', () => res(d.returnValue === 'yes'), { once: true });
    d.showModal();
  });
}
const saveSess = () => store.set(KEY.sess, sess);

/* ---------- Penilaian ---------- */
function grade(s) {
  let c = 0, w = 0, b = 0;
  const competencies = {};
  const rows = s.order.map(o => {
    const q = byId[o.qid], a = s.answers[o.qid];
    const st = !a ? 'blank' : a === q.answer ? 'correct' : 'wrong';
    if (st === 'correct') c++; else if (st === 'wrong') w++; else b++;
    if (!competencies[q.kompetensi]) competencies[q.kompetensi] = { name: q.competency, c: 0, w: 0, b: 0, total: 0 };
    const comp = competencies[q.kompetensi];
    comp.total++;
    if (st === 'correct') comp.c++;
    else if (st === 'wrong') comp.w++;
    else comp.b++;
    return { ...o, st, user: a || null };
  });
  return { c, w, b, rows, competencies, score: c / s.size * 100 };
}

/* ---------- Dashboard ---------- */
function renderHome() {
  const competencies = [...new Map(bank.map(q => [q.kompetensi, q])).values()]
    .sort((a, b) => Number(a.kompetensi) - Number(b.kompetensi));
  if (!selectedCompetenciesInitialized) {
    selectedCompetencies = new Set(competencies.map(q => q.kompetensi));
    selectedCompetenciesInitialized = true;
  }
  const compBox = $('#competencies'); compBox.innerHTML = '';
  competencies.forEach(q => {
    const label = document.createElement('label');
    label.className = 'competency-option';
    const input = document.createElement('input');
    input.type = 'checkbox';
    input.checked = selectedCompetencies.has(q.kompetensi);
    input.onchange = () => {
      if (input.checked) selectedCompetencies.add(q.kompetensi);
      else selectedCompetencies.delete(q.kompetensi);
      renderHome();
    };
    const text = document.createElement('span');
    text.textContent = q.competency;
    label.append(input, text); compBox.append(label);
  });

  const available = bank.filter(q => selectedCompetencies.has(q.kompetensi)).length;
  const box = $('#sizes'); box.innerHTML = '';
  const availableSizes = [10, 16, 20, 40, 80].filter(n => n <= available);
  if (availableSizes.length && !availableSizes.includes(size)) size = availableSizes[0];
  availableSizes.forEach(n => {
    const b = document.createElement('button'); b.className = 'size'; b.type = 'button'; b.textContent = n;
    b.setAttribute('aria-pressed', n === size); b.onclick = () => { size = n; renderHome(); };
    box.append(b);
  });
  if (!available) {
    box.innerHTML = '<p class="empty">Pilih minimal satu kompetensi.</p>';
    $('#btnStart').disabled = true;
  } else {
    $('#btnStart').disabled = false;
    if (size > available) size = available;
  }
  const hist = store.get(KEY.hist, []), h = $('#history'); h.innerHTML = '';
  $('#btnClear').hidden = !hist.length;
  if (!hist.length) { h.innerHTML = '<p class="empty">Belum ada riwayat. Selesaikan satu sesi untuk melihat nilai di sini.</p>'; return; }
  hist.forEach(e => {
    const b = document.createElement('button'); b.className = 'hist'; b.type = 'button';
    b.innerHTML = '<span><span class="d"></span><small></small></span><b></b>';
    b.querySelector('.d').textContent = fmtDate(e.finished);
    b.querySelector('small').textContent = `${e.size} soal · ${e.c} benar · ${fmtDur(e.duration)}`;
    b.querySelector('b').textContent = fmtNum(e.score);
    b.onclick = () => openResult(e); h.append(b);
  });
}
function startSession() {
  const pool = bank.filter(q => selectedCompetencies.has(q.kompetensi));
  if (!pool.length) return;
  const picked = shuffle(pool).slice(0, Math.min(size, pool.length));
  sess = {
    id: Date.now().toString(36), size: picked.length, start: Date.now(), idx: 0, answers: {},
    order: picked.map(q => ({ qid: q.id, opts: shuffle(q.options.map(o => o.id)) }))
  };
  saveSess(); showQuiz();
}

/* ---------- Kuis ---------- */
function showQuiz() { show('v-quiz'); renderQuiz(); }
function renderQuiz() {
  const o = sess.order[sess.idx], q = byId[o.qid], n = Object.keys(sess.answers).length;
  $('#qprog').textContent = `Soal ${sess.idx + 1} dari ${sess.size}`;
  $('#qans').textContent = `· ${n} terjawab`;
  $('#bar').style.width = (n / sess.size * 100) + '%';
  $('#qcomp').textContent = q.competency;
  $('#qtext').textContent = q.question;
  const ol = $('#opts'); ol.innerHTML = '';
  o.opts.forEach((id, i) => {
    const op = q.options.find(x => x.id === id), b = document.createElement('button');
    b.type = 'button'; b.className = 'opt' + (sess.answers[q.id] === id ? ' sel' : '');
    b.innerHTML = `<span class="ltr">${'ABCD'[i]}</span><span></span>`; b.lastChild.textContent = op.text;
    b.onclick = () => { if (sess.answers[q.id] === id) delete sess.answers[q.id]; else sess.answers[q.id] = id; saveSess(); renderQuiz(); };
    ol.append(b);
  });
  $('#btnPrev').disabled = sess.idx === 0;
  $('#btnNext').disabled = sess.idx === sess.size - 1;
  const g = $('#grid'); g.innerHTML = '';
  sess.order.forEach((x, i) => {
    const b = document.createElement('button'); b.type = 'button'; b.textContent = i + 1;
    b.className = 'gn' + (sess.answers[x.qid] ? ' done' : '') + (i === sess.idx ? ' cur' : '');
    b.setAttribute('aria-label', `Soal ${i + 1}${sess.answers[x.qid] ? ', terjawab' : ''}`);
    b.onclick = () => go(i); g.append(b);
  });
}
function go(i) { sess.idx = Math.max(0, Math.min(sess.size - 1, i)); saveSess(); renderQuiz(); window.scrollTo(0, 0); }
async function endQuiz() {
  const left = sess.size - Object.keys(sess.answers).length;
  const msg = left ? `Masih ada ${left} soal belum dijawab. Soal tersebut dihitung tidak dijawab.` : 'Semua soal sudah dijawab.';
  if (!(await ask('Akhiri kuis?', msg, 'Akhiri kuis'))) return;
  const g = grade(sess);
  const entry = {
    id: sess.id, size: sess.size, c: g.c, w: g.w, b: g.b, score: g.score,
    start: sess.start, finished: Date.now(), duration: Date.now() - sess.start,
    order: sess.order, answers: sess.answers
  };
  const hist = store.get(KEY.hist, []); hist.unshift(entry); store.set(KEY.hist, hist);
  store.del(KEY.sess); sess = null; openResult(entry);
}

/* ---------- Hasil & review ---------- */
function openResult(e) {
  shown = e; show('v-result');
  $('#rScore').textContent = fmtNum(e.score);
  $('#rC').textContent = e.c; $('#rW').textContent = e.w; $('#rB').textContent = e.b;
  $('#rT').textContent = fmtDur(e.duration);
  $('#rDate').textContent = `${e.size} soal · ${fmtDate(e.finished)}`;
  $('#rFormula').textContent = `Nilai = (${e.c} ÷ ${e.size}) × 100 = ${fmtNum(e.score)}%`;
  const box = $('#rCompetencies'); box.innerHTML = '';
  const g = grade(shown);
  Object.values(g.competencies).sort((a, b) => a.name.localeCompare(b.name, 'id')).forEach(comp => {
    const score = comp.total ? comp.c / comp.total * 100 : 0;
    const row = document.createElement('div');
    row.className = 'competency-score';
    row.innerHTML = '<div class="row"><b></b><strong></strong></div><div class="competency-detail"></div><div class="progress"><i></i></div>';
    row.querySelector('b').textContent = comp.name;
    row.querySelector('strong').textContent = `${fmtNum(score)}%`;
    row.querySelector('.competency-detail').textContent = `${comp.c} benar · ${comp.w} salah · ${comp.b} tidak dijawab dari ${comp.total} soal`;
    row.querySelector('.progress i').style.width = `${score}%`;
    box.append(row);
  });
}
function openReview() { filter = 'all'; competencyFilter = 'all'; show('v-review'); renderReview(); }
function renderReview() {
  const g = grade(shown), cnt = { all: g.rows.length, correct: g.c, wrong: g.w, blank: g.b };
  const f = $('#filters'); f.innerHTML = '';
  [['all', 'Semua soal'], ['correct', 'Benar'], ['wrong', 'Salah'], ['blank', 'Tidak dijawab']].forEach(([k, t]) => {
    const b = document.createElement('button'); b.type = 'button'; b.className = 'chip'; b.textContent = `${t} (${cnt[k]})`;
    b.setAttribute('aria-pressed', k === filter); b.onclick = () => { filter = k; renderReview(); }; f.append(b);
  });
  const competencyNames = { all: 'Semua kompetensi' };
  g.rows.forEach(r => { competencyNames[byId[r.qid].kompetensi] = byId[r.qid].competency; });
  Object.entries(competencyNames).forEach(([k, name]) => {
    const count = k === 'all' ? g.rows.length : g.rows.filter(r => byId[r.qid].kompetensi === k).length;
    const b = document.createElement('button'); b.type = 'button'; b.className = 'chip competency-chip';
    b.textContent = `${name} (${count})`;
    b.setAttribute('aria-pressed', k === competencyFilter);
    b.onclick = () => { competencyFilter = k; renderReview(); }; f.append(b);
  });
  const list = $('#reviewList'); list.innerHTML = '';
  const rows = g.rows.map((r, i) => ({ ...r, no: i + 1 })).filter(r =>
    (filter === 'all' || r.st === filter) &&
    (competencyFilter === 'all' || byId[r.qid].kompetensi === competencyFilter)
  );
  if (!rows.length) { list.innerHTML = '<p class="empty">Tidak ada soal pada filter ini.</p>'; return; }
  rows.forEach(r => {
    const q = byId[r.qid], card = document.createElement('article'); card.className = 'card';
    card.innerHTML = '<div class="row"><b class="no"></b><span class="badge"></span></div><p class="muted small comp"></p><h3 class="qt"></h3><div class="ro"></div><div class="explain"></div>';
    card.querySelector('.no').textContent = `Soal ${r.no}`;
    const bd = card.querySelector('.badge'); bd.textContent = LABEL[r.st]; bd.classList.add(r.st);
    card.querySelector('.comp').textContent = q.competency;
    card.querySelector('.qt').textContent = q.question;
    r.opts.forEach((id, i) => {
      const op = q.options.find(x => x.id === id), d = document.createElement('div');
      const isKey = id === q.answer, isUser = id === r.user;
      d.className = 'ropt' + (isKey ? ' key' : isUser ? ' bad' : '');
      const tag = isKey && isUser ? 'Jawaban Anda · kunci' : isKey ? 'Kunci jawaban' : isUser ? 'Jawaban Anda' : '';
      d.innerHTML = `<b>${'ABCD'[i]}.</b><span></span>`; d.lastChild.textContent = op.text;
      if (tag) { const em = document.createElement('em'); em.textContent = tag; d.lastChild.append(em); }
      card.querySelector('.ro').append(d);
    });
    card.querySelector('.explain').textContent = q.explanation + (q.verify ? ' (Perlu verifikasi)' : '');
    list.append(card);
  });
}

/* ---------- Init ---------- */
async function clearHistory() {
  if (await ask('Hapus riwayat?', 'Semua riwayat nilai akan dihapus permanen. Sesi yang sedang berjalan tidak terpengaruh.', 'Hapus')) { store.del(KEY.hist); renderHome(); }
}
function init() {
  loadBank();
  $('#btnStart').onclick = startSession;
  $('#btnPrev').onclick = () => go(sess.idx - 1);
  $('#btnNext').onclick = () => go(sess.idx + 1);
  $('#btnEnd').onclick = endQuiz;
  $('#btnHome').onclick = () => { renderHome(); show('v-home'); };
  $('#btnReview').onclick = openReview;
  $('#btnBackResult').onclick = () => openResult(shown);
  $('#btnClear').onclick = clearHistory;
  const s = store.get(KEY.sess, null);
  if (s && s.order && s.order.every(o => byId[o.qid])) { sess = s; showQuiz(); }
  else { store.del(KEY.sess); renderHome(); show('v-home'); }
}
init();
})();
