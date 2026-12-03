/* Puestas en marcha · SAT Vicente García — app para iPad (PWA) */
(() => {
'use strict';
const $ = id => document.getElementById(id);
const app = $('app'), topx = $('topx'), ttl = $('ttl');
const esc = v => String(v ?? '').replace(/[&<>"']/g, c => ({'&':'&amp;','<':'&lt;','>':'&gt;','"':'&quot;',"'":'&#39;'}[c]));
const safe = u => typeof u === 'string' && /^https:\/\//.test(u) ? u : null;
const arr = v => Array.isArray(v) ? v : [];
const PDFJS = 'https://cdn.jsdelivr.net/npm/pdfjs-dist@4.4.168/build/pdf.min.mjs';
const PDFJS_W = 'https://cdn.jsdelivr.net/npm/pdfjs-dist@4.4.168/build/pdf.worker.min.mjs';
const ASK = 'Prepara las puestas en marcha pendientes';
const BOOK = '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="M2 5.5C2 4.7 2.7 4 3.5 4H9a3 3 0 0 1 3 3v13a2.5 2.5 0 0 0-2.5-2.5h-6A1.5 1.5 0 0 1 2 16z"/><path d="M22 5.5c0-.8-.7-1.5-1.5-1.5H15a3 3 0 0 0-3 3v13a2.5 2.5 0 0 1 2.5-2.5h6c.8 0 1.5-.7 1.5-1.5z"/></svg>';

/* ---------- almacenamiento local ---------- */
const ls = {
  get(k, d) { try { const v = localStorage.getItem('pm.' + k); return v ? JSON.parse(v) : d; } catch (e) { return d; } },
  set(k, v) { try { localStorage.setItem('pm.' + k, JSON.stringify(v)); } catch (e) {} }
};
let cfg = ls.get('cfg', { url: '', clave: '' });
let S = ls.get('estado', { visitas: {}, aparatos: {}, indice: [], raiz: '' });
let cola = ls.get('cola', []);
let fichas = ls.get('fichas', {});          // guías de la biblioteca abiertas sin visita
let ui = { seg: 'ficha', tab: {}, q: '' };
let online = navigator.onLine, syncing = false, synced = new Set();

function toast(t) { const e = $('toast'); e.textContent = t; e.classList.add('on'); clearTimeout(toast.t); toast.t = setTimeout(() => e.classList.remove('on'), 2200); }
function busy(t) { $('busytxt').textContent = t || ''; $('busy').classList.toggle('on', !!t); }
function setNet() { const n = $('net'); n.classList.toggle('off', !online); n.lastElementChild.textContent = online ? (cola.length ? 'Sincronizando…' : 'En línea') : 'Sin conexión' + (cola.length ? ' · ' + cola.length + ' cambio(s) por subir' : ''); }

/* ---------- servidor ---------- */
async function api(a, datos) {
  if (!cfg.url) throw new Error('Falta configurar el servidor');
  const r = await fetch(cfg.url, { method: 'POST', body: JSON.stringify(Object.assign({ k: cfg.clave, a }, datos || {})), redirect: 'follow' });
  const j = await r.json();
  if (!j.ok) throw new Error(j.error || 'Error del servidor');
  return j;
}
function encolar(op) {
  if (op.a === 'marcar') { const prev = cola.find(o => o.a === 'marcar' && o.id === op.id); if (prev) { Object.assign(prev.cambios, op.cambios); ls.set('cola', cola); vaciar(); return; } }
  if (op.a === 'editar') { const prev = cola.find(o => o.a === 'editar' && o.id === op.id); if (prev) { Object.assign(prev, op); ls.set('cola', cola); vaciar(); return; } }
  cola.push(op); ls.set('cola', cola); setNet(); vaciar();
}
let vaciando = false;
async function vaciar() {
  if (vaciando || !cola.length || !cfg.url) return;
  vaciando = true; setNet();
  try {
    while (cola.length) {
      const op = cola[0];
      await api(op.a, op);
      cola.shift(); ls.set('cola', cola);
    }
    online = true;
  } catch (e) { if (/Failed to fetch|NetworkError|Load failed/i.test(e.message)) online = false; else { console.warn(e); cola.shift(); ls.set('cola', cola); } }
  vaciando = false; setNet();
}
async function refrescar(silencioso) {
  if (!cfg.url) return;
  try {
    await vaciar();
    if (cola.length) return;
    const j = await api('estado');
    S = { visitas: j.visitas || {}, aparatos: j.aparatos || {}, indice: j.indice || [], raiz: j.raiz || '' };
    ls.set('estado', S); online = true; setNet();
    if (!document.activeElement || !/INPUT|TEXTAREA/.test(document.activeElement.tagName)) render();
    autoSincronizar();
  } catch (e) {
    if (/Failed to fetch|NetworkError|Load failed/i.test(e.message)) { online = false; setNet(); if (!silencioso) toast('Sin conexión: trabajando con los datos guardados'); }
    else if (!silencioso) toast(e.message);
  }
}
// Si una guía ya está lista pero sus manuales aún no están en la carpeta, se descargan solos
async function autoSincronizar() {
  for (const [id, v] of Object.entries(S.visitas)) {
    if (v.estado === 'hecha' || synced.has(id)) continue;
    const falta = arr(v.modelos).some(s => { const m = norm(s); if (!m) return false; const a = v.archivos && v.archivos[m.id]; return !a || (!a.guia && findAp(m)) || !arr(a.docs).some(d => d.tipo === 'IU' || d.tipo === 'IM'); });
    if (!falta) continue;
    synced.add(id);
    try { const j = await api('sincronizar', { id }); if (j.visita) { S.visitas[id] = j.visita; ls.set('estado', S); render(); } } catch (e) {}
  }
}

/* ---------- modelos y guías ---------- */
function norm(s) {
  const m = String(s || '').trim().toUpperCase().match(/^([A-Z0-9]{4,})(?:\s*[\/\s-]\s*([0-9]{1,3}))?/);
  if (!m) return null; const v = m[2] || '';
  return { enr: m[1], v, id: m[1] + (v ? '-' + v : ''), label: m[1] + (v ? '/' + v : '') };
}
function findAp(m) { const all = Object.assign({}, fichas, S.aparatos); if (all[m.id]) return all[m.id]; return Object.values(all).find(a => a.enr === m.enr) || null; }
function items(a) { return arr(a && a.checklist).flatMap(s => arr(s.items).map(i => i && i.id)); }
function prog(v, m) { const a = findAp(m); if (!a) return { d: 0, t: 0 }; const h = v.hecho || {}; const ids = items(a); return { d: ids.filter(i => h[m.id + '__' + i]).length, t: ids.length }; }
function vprog(v) { let d = 0, t = 0; arr(v.modelos).forEach(s => { const m = norm(s); if (m) { const p = prog(v, m); d += p.d; t += p.t; } }); return { d, t }; }
function manualDe(a) { if (!a) return null; if (a.manual && safe(a.manual.u) && a.manual.tipo !== 'IM' && /\.pdf($|\?)/i.test(a.manual.u)) return a.manual; const d = arr(a.docs).find(x => x.tipo === 'IU' && safe(x.u)); return d ? { u: d.u, t: d.t } : null; }
function fdate(s) { if (!s) return 'Sin fecha'; const d = new Date(s + 'T12:00'); return isNaN(d) ? esc(s) : d.toLocaleDateString('es-ES', { weekday: 'short', day: 'numeric', month: 'short' }); }
function pendientes() { const set = new Set(); Object.values(S.visitas).filter(v => v.estado !== 'hecha').forEach(v => arr(v.modelos).forEach(s => { const m = norm(s); if (m && !findAp(m)) set.add(m.label); })); return [...set]; }
async function copiar(t) { try { await navigator.clipboard.writeText(t); toast('Copiado'); } catch (e) { toast('Mantén pulsado el texto para copiarlo'); } }

/* ---------- vistas ---------- */
function setNav(r) { document.querySelectorAll('#nav a').forEach(a => a.classList.toggle('on', a.dataset.r === r)); }
function render() {
  const h = (location.hash || '#inicio').slice(1); topx.innerHTML = ''; ttl.textContent = 'Puestas en marcha';
  if (!cfg.url && h !== 'ajustes') return vAjustes(true);
  if (h.startsWith('v-')) return vVisita(h.slice(2));
  if (h.startsWith('a-')) return vAparato(h.slice(2));
  if (h.startsWith('e-')) return vForm(h.slice(2));
  if (h === 'nueva') return vForm(null);
  if (h === 'biblioteca') return vBiblio();
  if (h === 'ajustes') return vAjustes(false);
  return vInicio();
}

function vInicio() {
  setNav('inicio');
  const all = Object.entries(S.visitas).map(([id, v]) => Object.assign({ id }, v));
  const pend = all.filter(v => v.estado !== 'hecha').sort((a, b) => (a.fecha || '9').localeCompare(b.fecha || '9'));
  const done = all.filter(v => v.estado === 'hecha').sort((a, b) => (b.fecha || '').localeCompare(a.fecha || '')).slice(0, 25);
  const pc = pendientes();
  const ios = /iPad|iPhone|Macintosh/.test(navigator.userAgent) && 'ontouchend' in document;
  const standalone = matchMedia('(display-mode: standalone)').matches || navigator.standalone;
  const row = v => { const p = vprog(v), n = arr(v.modelos).length, falt = arr(v.modelos).filter(s => { const m = norm(s); return m && !findAp(m); }).length;
    return `<a class="item" href="#v-${esc(v.id)}"><span><b>${esc(v.aviso ? 'Aviso ' + v.aviso : 'Visita sin nº')}</b><br><span class="muted small">${fdate(v.fecha)}${v.lugar ? ' · ' + esc(v.lugar) : ''} · ${n} aparato${n === 1 ? '' : 's'}</span></span>
    <span>${falt ? `<span class="pill w">${falt} sin guía</span>` : `<span class="pill">${p.d}/${p.t}</span>`}</span></a>`; };
  app.innerHTML = `${ios && !standalone && !ls.get('sinAviso') ? `<div class="note ok">Para instalarla en el iPad: botón <b>Compartir</b> de Safari → <b>Añadir a pantalla de inicio</b>. <button class="lk" id="noav">Entendido</button></div>` : ''}
  ${pc.length ? `<div class="note"><b>${pc.length} modelo${pc.length > 1 ? 's' : ''} sin guía:</b> ${pc.map(esc).join(', ')}. Los manuales oficiales ya están en la carpeta de la visita. Para el checklist, dile a Claude: <b>«${ASK}»</b> <button class="btn ghost sm" id="cp">Copiar frase</button></div>` : ''}
  <div class="sec"><h2>Próximas</h2><span>${S.raiz ? `<a class="btn ghost sm" href="${esc(safe(S.raiz))}" target="_blank" rel="noopener">Carpeta en Drive</a> ` : ''}<a class="btn sm" href="#nueva">+ Nueva puesta en marcha</a></span></div>
  <div class="list">${pend.length ? pend.map(row).join('') : '<div class="empty"><p>No hay puestas en marcha pendientes.</p><a class="btn" href="#nueva">Crear la primera</a></div>'}</div>
  ${done.length ? `<div class="sec"><h2>Hechas</h2></div><div class="list">${done.map(row).join('')}</div>` : ''}`;
  const c = $('cp'); if (c) c.onclick = () => copiar(ASK);
  const na = $('noav'); if (na) na.onclick = () => { ls.set('sinAviso', true); render(); };
}

function vForm(id) {
  setNav(id ? '' : 'nueva'); const v = id ? S.visitas[id] : null;
  if (id && !v) { app.innerHTML = '<p>Visita no encontrada.</p>'; return; }
  ttl.textContent = id ? 'Editar visita' : 'Nueva puesta en marcha';
  const hoy = new Date(Date.now() - new Date().getTimezoneOffset() * 6e4).toISOString().slice(0, 10);
  app.innerHTML = `<form id="f" class="card" style="max-width:720px">
  <div class="row2"><div><label for="aviso">Nº de aviso</label><input id="aviso" inputmode="numeric" value="${esc(v?.aviso || '')}" autocomplete="off"></div>
  <div><label for="fecha">Fecha</label><input id="fecha" type="date" value="${esc(v?.fecha || hoy)}"></div></div>
  <label for="lugar">Población</label><input id="lugar" value="${esc(v?.lugar || '')}" placeholder="Requena">
  <label for="mods">Modelos (E-Nr), uno por línea</label>
  <textarea id="mods" placeholder="HB578G0S00/38&#10;EX677LYV1E/01" autocapitalize="characters" autocorrect="off" spellcheck="false">${esc(arr(v?.modelos).join('\n'))}</textarea>
  <p class="muted small">Con la variante tras la barra (/38) los manuales se descargan solos en la carpeta de Drive de la visita. Sin nombres ni direcciones del cliente: basta el nº de aviso.</p>
  <div class="actions"><button class="btn" type="submit">${id ? 'Guardar cambios' : 'Crear visita y carpeta'}</button>${id ? `<a class="btn ghost" href="#v-${esc(id)}">Cancelar</a><button type="button" class="btn warn" id="del">Quitar visita</button>` : ''}</div></form>`;
  $('f').onsubmit = async e => {
    e.preventDefault();
    const modelos = [...new Set($('mods').value.split(/[\n,;]+/).map(norm).filter(Boolean).map(m => m.label))];
    if (!modelos.length) { toast('Añade al menos un modelo'); return; }
    busy(id ? 'Guardando y revisando la carpeta…' : 'Creando la carpeta en Drive y descargando los manuales…');
    try {
      const j = await api('guardarVisita', { visita: { id, aviso: $('aviso').value.trim(), fecha: $('fecha').value, lugar: $('lugar').value.trim(), modelos } });
      if (j.visita) S.visitas[j.id] = j.visita; ls.set('estado', S); busy(); location.hash = 'v-' + j.id; refrescar(true);
    } catch (err) { busy(); toast(/fetch|Load failed/i.test(err.message) ? 'Hace falta conexión para crear la visita' : err.message); }
  };
  const d = $('del'); if (d) { let armed = false; d.onclick = async () => {
    if (!armed) { armed = true; d.textContent = 'Pulsa otra vez (la carpeta de Drive se conserva)'; return; }
    try { await api('borrarVisita', { id }); delete S.visitas[id]; ls.set('estado', S); location.hash = 'inicio'; } catch (e) { toast(e.message); }
  }; }
}

function refBtn(a, ref) {
  if (!ref) return '<span></span>';
  const man = manualDe(a);
  if (ref.u && safe(ref.u)) return `<a class="ref ext" href="${esc(safe(ref.u))}" target="_blank" rel="noopener">${BOOK}<span>Manual</span></a>`;
  if (!man || !ref.p) return '<span></span>';
  return `<button class="ref" data-pdf="${esc(man.u)}" data-p="${esc(ref.p)}" data-s="${esc(ref.s || '')}" aria-label="Abrir el manual en la página ${esc(ref.p)}">${BOOK}<span>Pág. ${esc(ref.p)}</span></button>`;
}
function pTag(a, p) { const man = manualDe(a); return man && p ? ` <button class="lk" data-pdf="${esc(man.u)}" data-p="${esc(p)}">pág. ${esc(p)}</button>` : ''; }

function docsHtml(a, m, v) {
  const arch = v && v.archivos && v.archivos[m.id];
  let docs = a ? arr(a.docs).filter(d => safe(d.u)) : arr(arch && arch.oficiales).filter(d => safe(d.u));
  const man = manualDe(a) || (docs.find(d => d.tipo === 'IU') ? { u: docs.find(d => d.tipo === 'IU').u } : null);
  let h = '';
  if (man) h += `<button class="main" data-pdf="${esc(man.u)}" data-p="1">Manual del usuario<small>Abrir aquí · funciona sin cobertura</small></button>`;
  else { const im = (a && a.manual && a.manual.tipo === 'IM' && safe(a.manual.u)) ? a.manual : docs.find(d => d.tipo === 'IM'); if (im) h += `<a class="main" href="${esc(safe(im.u))}" target="_blank" rel="noopener">Manual interactivo<small>Web oficial · necesita conexión</small></a>`; }
  docs.filter(d => d.tipo !== 'IU' && !(d.tipo === 'IM' && !man)).slice(0, 6).forEach(d => { h += `<a href="${esc(safe(d.u))}" target="_blank" rel="noopener">${esc(d.t || 'Documento')}${d.s ? `<small>${esc(d.s)}</small>` : ''}</a>`; });
  if (!docs.length && m.v) h += `<a href="https://www.siemens-home.bsh-group.com/es/es/productservice/${esc(m.enr)}-${esc(m.v)}" target="_blank" rel="noopener">Página oficial Siemens<small>Manuales y ficha</small></a>`;
  if (v && v.carpeta && safe(v.carpeta.url)) h += `<a class="drive" href="${esc(safe(v.carpeta.url))}" target="_blank" rel="noopener">Carpeta de la visita<small>${arr(arch && arch.docs).length} archivo(s) en Drive</small></a>`;
  return `<div class="docs">${h}</div>`;
}

function checklistHtml(a, m, v) {
  const h = v ? (v.hecho || {}) : {};
  return arr(a.checklist).map(s => { const its = arr(s.items); const dn = its.filter(i => h[m.id + '__' + i.id]).length;
    return `<div class="sec"><h3>${esc(s.titulo)}</h3>${v ? `<span class="pill">${dn}/${its.length}</span>` : ''}</div>` + its.map(i => { const k = m.id + '__' + i.id, on = !!h[k];
      return `<div class="ln ${on ? 'done' : ''} ${v ? '' : 'ro'}">${v ? `<button class="ck" data-k="${esc(k)}" aria-pressed="${on}" aria-label="Marcar ${esc(i.t)}"><span class="box"></span></button>` : '<span class="ck"></span>'}
      <div><span class="t" ${v ? `data-k="${esc(k)}"` : ''}>${esc(i.t)}</span>${i.d ? `<span class="d">${esc(i.d)}</span>` : ''}${i.ref && i.ref.u && i.ref.s ? `<span class="d">Manual › ${esc(i.ref.s)}</span>` : ''}</div>${refBtn(a, i.ref)}</div>`; }).join(''); }).join('') || '<p class="muted">Sin checklist.</p>';
}

function asideHtml(a) {
  const seg = ui.seg; let b = '';
  if (seg === 'ficha') b = `${a.resumen ? `<p>${esc(a.resumen)}</p>` : ''}<dl class="spec">${arr(a.specs).map(s => `<dt>${esc(s.k)}</dt><dd>${esc(s.v)}</dd>`).join('')}</dl>
    ${arr(a.notas_tecnicas).length ? `<h3 style="margin-top:16px">Notas para el técnico</h3><ul class="notas">${arr(a.notas_tecnicas).map(n => typeof n === 'string' ? `<li>${esc(n)}</li>` : `<li>${esc(n.t)}${pTag(a, n.p)}</li>`).join('')}</ul>` : ''}`;
  else if (seg === 'faq') b = arr(a.preguntas).map(q => `<details><summary>${esc(q.q)}</summary><div>${esc(q.a)}${pTag(a, q.p)}</div></details>`).join('') || '<p class="muted">Sin preguntas.</p>';
  else b = arr(a.averias).map(x => `<details><summary>${esc(x.s)}</summary><div>${esc(x.r)}${pTag(a, x.p)}</div></details>`).join('') + (arr(a.fuentes).length ? `<h3 style="margin-top:16px">Fuentes</h3><ul class="small notas">${arr(a.fuentes).filter(f => safe(f.u)).map(f => `<li><a href="${esc(safe(f.u))}" target="_blank" rel="noopener">${esc(f.t)}</a></li>`).join('')}</ul>` : '');
  return `<div class="seg" role="tablist">${[['ficha', 'Ficha técnica'], ['faq', 'Preguntas'], ['av', 'Averías']].map(([k, t]) => `<button data-seg="${k}" class="${seg === k ? 'on' : ''}" role="tab" aria-selected="${seg === k}">${t}</button>`).join('')}</div>${b}`;
}

function panel(a, m, v) {
  if (!a) return `<div class="card"><h2>${esc(m.label)}</h2><p><span class="pill w">Sin guía todavía</span></p>${docsHtml(null, m, v)}
    <p class="muted small">Dile a Claude <b>«${ASK}»</b>: preparará el checklist con cada punto enlazado a su página del manual.</p><button class="btn ghost sm" id="cp2">Copiar frase</button></div>`;
  const otra = a.variante && m.v && a.variante !== m.v ? `<div class="note">Guía preparada con la variante /${esc(a.variante)}; el aviso indica /${esc(m.v)}. Comprueba que el manual coincide.</div>` : '';
  const p = v ? prog(v, m) : null;
  return `<div class="card"><p class="muted small" style="margin:0">${esc(a.tipo || '')}${a.gama ? ' · ' + esc(a.gama) : ''} · ${esc(m.label)}</p><h2 style="margin-top:2px">${esc(a.nombre || m.label)}</h2>
    ${p ? `<div class="bar"><i style="width:${p.t ? Math.round(p.d / p.t * 100) : 0}%"></i></div><span class="muted small">${p.d} de ${p.t} puntos explicados</span>` : ''}
    ${otra}${docsHtml(a, m, v)}</div>
    <div class="grid"><section>${checklistHtml(a, m, v)}${a.actualizado ? `<p class="muted small">Guía preparada el ${esc(a.actualizado)}.</p>` : ''}</section><aside class="card">${asideHtml(a)}</aside></div>`;
}

function enlazar(v, vid) {
  app.querySelectorAll('[data-seg]').forEach(b => b.onclick = () => { ui.seg = b.dataset.seg; render(); });
  app.querySelectorAll('[data-pdf]').forEach(b => b.onclick = () => abrirManual(b.dataset.pdf, +b.dataset.p || 1, b.dataset.s || ''));
  const c2 = $('cp2'); if (c2) c2.onclick = () => copiar(ASK);
  if (v) app.querySelectorAll('[data-k]').forEach(b => b.onclick = () => {
    const k = b.dataset.k, on = !(v.hecho || {})[k];
    v.hecho = Object.assign({}, v.hecho, { [k]: on }); ls.set('estado', S); render();
    encolar({ a: 'marcar', id: vid, cambios: { [k]: on } });
  });
}

function vVisita(id) {
  setNav(''); const v = S.visitas[id];
  if (!v) { app.innerHTML = '<div class="empty"><p>Visita no encontrada.</p><a class="btn" href="#inicio">Volver</a></div>'; return; }
  const ms = arr(v.modelos).map(norm).filter(Boolean); const cur = ms.find(m => m.id === ui.tab[id]) || ms[0]; if (cur) ui.tab[id] = cur.id;
  const p = vprog(v); ttl.textContent = v.aviso ? 'Aviso ' + v.aviso : 'Puesta en marcha';
  topx.innerHTML = `<div style="width:100%"><small>${fdate(v.fecha)}${v.lugar ? ' · ' + esc(v.lugar) : ''} · ${v.estado === 'hecha' ? 'Hecha' : 'Pendiente'}</small><div class="bar"><i style="width:${p.t ? Math.round(p.d / p.t * 100) : 0}%"></i></div><small>${p.d} de ${p.t} puntos en total</small></div>`;
  app.innerHTML = `<div class="chips" role="tablist">${ms.map(m => { const a = findAp(m), pp = prog(v, m); return `<button class="chip ${m.id === cur.id ? 'on' : ''}" data-tab="${esc(m.id)}"><b>${esc(a ? (a.tipo || m.label) : m.label)}</b><span>${esc(m.label)} · ${a ? pp.d + '/' + pp.t : 'sin guía'}</span></button>`; }).join('')}</div>
  ${cur ? panel(findAp(cur), cur, v) : ''}
  <div class="card"><label for="notas"><b>Notas de la visita</b></label><textarea id="notas" placeholder="Incidencias, piezas, lo que pidió el cliente…">${esc(v.notas || '')}</textarea></div>
  <div class="actions"><button class="btn ${v.estado === 'hecha' ? 'ghost' : ''}" id="st">${v.estado === 'hecha' ? 'Reabrir visita' : 'Marcar visita como hecha'}</button><button class="btn ghost" id="sync">Revisar carpeta de Drive</button><a class="btn ghost" href="#e-${esc(id)}">Editar modelos</a><a class="btn ghost" href="#inicio">Volver</a></div>`;
  app.querySelectorAll('[data-tab]').forEach(b => b.onclick = () => { ui.tab[id] = b.dataset.tab; render(); });
  enlazar(v, id);
  const n = $('notas'); n.onchange = () => { v.notas = n.value; ls.set('estado', S); encolar({ a: 'editar', id, notas: n.value }); toast('Notas guardadas'); };
  $('st').onclick = () => { v.estado = v.estado === 'hecha' ? 'pendiente' : 'hecha'; ls.set('estado', S); encolar({ a: 'editar', id, estado: v.estado }); render(); };
  $('sync').onclick = async () => { busy('Revisando la carpeta y descargando lo que falte…'); try { const j = await api('sincronizar', { id }); if (j.visita) { S.visitas[id] = j.visita; ls.set('estado', S); } busy(); render(); toast('Carpeta al día'); } catch (e) { busy(); toast(e.message); } };
  guardarManualesOffline(ms.map(findAp).filter(Boolean));
}

function vBiblio() {
  setNav('biblioteca'); ttl.textContent = 'Aparatos preparados'; const q = ui.q.toUpperCase();
  const list = arr(S.indice).filter(a => !q || (a.id + ' ' + (a.nombre || '') + ' ' + (a.tipo || '')).toUpperCase().includes(q)).sort((a, b) => (a.tipo || '').localeCompare(b.tipo || '') || a.id.localeCompare(b.id));
  app.innerHTML = `<label for="q" class="muted small">Buscar por modelo o tipo</label><input id="q" value="${esc(ui.q)}" placeholder="HB578, horno, lavavajillas…">
  <div class="list" style="margin-top:10px">${list.length ? list.map(a => `<a class="item" href="#a-${esc(a.id)}"><span><b>${esc(a.tipo || 'Aparato')}</b> <span class="muted">${esc(a.enr || a.id)}${a.variante ? '/' + esc(a.variante) : ''}</span><br><span class="small muted">${esc(a.nombre || '')}</span></span><span class="pill">${esc(a.actualizado || '')}</span></a>`).join('') : '<div class="empty"><p>Aún no hay aparatos preparados.</p></div>'}</div>`;
  const i = $('q'); i.oninput = () => { ui.q = i.value; const pos = i.selectionStart; vBiblio(); const n = $('q'); n.focus(); n.setSelectionRange(pos, pos); };
}

async function vAparato(id) {
  setNav('biblioteca');
  let a = S.aparatos[id] || fichas[id];
  if (!a) { app.innerHTML = '<p class="muted">Cargando la guía…</p>'; try { const j = await api('aparato', { id }); a = j.aparato; if (a) { fichas[id] = a; ls.set('fichas', fichas); } } catch (e) { app.innerHTML = '<p>No se pudo cargar (¿sin conexión?).</p>'; return; } }
  if (!a) { app.innerHTML = '<p>Aparato no encontrado.</p>'; return; }
  const m = norm((a.enr || id) + (a.variante ? '/' + a.variante : '')); ttl.textContent = a.tipo || 'Aparato';
  app.innerHTML = panel(a, m, null) + '<div class="actions"><a class="btn ghost" href="#biblioteca">Volver</a></div>'; enlazar(null, null);
}

function vAjustes(primera) {
  setNav('ajustes'); ttl.textContent = 'Ajustes';
  app.innerHTML = `<form id="cf" class="card" style="max-width:720px">${primera ? '<p>Primera vez: pega la dirección del servidor (Apps Script) y la clave.</p>' : ''}
  <label for="u">Dirección del servidor</label><input id="u" value="${esc(cfg.url)}" placeholder="https://script.google.com/macros/s/…/exec" autocapitalize="off" autocorrect="off" spellcheck="false">
  <label for="k">Clave</label><input id="k" value="${esc(cfg.clave)}" autocapitalize="off" autocorrect="off" spellcheck="false">
  <div class="actions"><button class="btn" type="submit">Guardar y conectar</button></div></form>
  <div class="card" style="max-width:720px"><h3>Manuales guardados sin conexión</h3><p class="muted small" id="cachinfo">Calculando…</p><button class="btn ghost sm" id="limpiar">Borrar manuales guardados</button></div>`;
  $('cf').onsubmit = async e => { e.preventDefault(); cfg = { url: $('u').value.trim(), clave: $('k').value.trim() }; ls.set('cfg', cfg); busy('Conectando…');
    try { await api('estado'); busy(); toast('Conectado'); location.hash = 'inicio'; refrescar(true); } catch (err) { busy(); toast('No conecta: ' + err.message); } };
  infoCache(); $('limpiar').onclick = async () => { try { await caches.delete('pm-pdf'); } catch (e) {} infoCache(); toast('Manuales borrados'); };
}
async function infoCache() { const el = $('cachinfo'); if (!el) return; try { const c = await caches.open('pm-pdf'); const k = await c.keys(); el.textContent = k.length + ' manual(es) guardados en el iPad.'; } catch (e) { el.textContent = 'No disponible en este navegador.'; } }

/* ---------- manuales: caché y visor ---------- */
async function obtenerPdf(url) {
  let c = null; try { c = await caches.open('pm-pdf'); } catch (e) {}
  let r = c ? await c.match(url) : null;
  if (!r) { r = await fetch(url, { mode: 'cors' }); if (!r.ok) throw new Error('No se pudo descargar el manual'); if (c) { try { await c.put(url, r.clone()); } catch (e) {} } }
  return new Uint8Array(await r.arrayBuffer());
}
async function guardarManualesOffline(aps) {
  if (!navigator.onLine) return;
  let c; try { c = await caches.open('pm-pdf'); } catch (e) { return; }
  for (const a of aps) { const man = manualDe(a); if (!man) continue; try { if (!(await c.match(man.u))) { const r = await fetch(man.u, { mode: 'cors' }); if (r.ok) await c.put(man.u, r); } } catch (e) {} }
}
let lib = null, vdoc = { url: null, doc: null, obs: null, actual: 1 };
async function pdfjs() { if (!lib) { lib = await import(PDFJS); lib.GlobalWorkerOptions.workerSrc = PDFJS_W; } return lib; }
async function abrirManual(url, pagina, seccion) {
  const V = $('viewer'), B = $('vbody');
  V.classList.add('on'); document.body.style.overflow = 'hidden';
  $('vtitle').textContent = seccion || 'Manual del usuario'; $('vsub').textContent = 'Página ' + pagina;
  try {
    if (vdoc.url !== url) {
      B.innerHTML = '<div class="vmsg">Abriendo el manual…</div>';
      const L = await pdfjs(); const data = await obtenerPdf(url);
      const doc = await L.getDocument({ data }).promise;
      vdoc = { url, doc, obs: null, actual: pagina, render: {} };
      const p1 = await doc.getPage(1); vdoc.ratio = p1.getViewport({ scale: 1 }).height / p1.getViewport({ scale: 1 }).width;
      maquetar();
      B.onscroll = () => { if (!vdoc.doc) return; const els = B.querySelectorAll('.pg'); const y = B.scrollTop + B.clientHeight / 3; for (const el of els) { if (el.offsetTop + el.offsetHeight > y) { vdoc.actual = +el.dataset.n; $('vsub').textContent = 'Página ' + vdoc.actual + ' de ' + doc.numPages; break; } } };
    }
    ir(pagina);
  } catch (e) {
    B.innerHTML = `<div class="vmsg">No se pudo abrir aquí (${esc(e.message)}).<br><br><a class="btn" href="${esc(url)}#page=${pagina}" target="_blank" rel="noopener">Abrir el PDF fuera de la app</a></div>`;
  }
}
let ajuste = ls.get('ajuste', 'ancho');
function maquetar() {
  const B = $('vbody'), doc = vdoc.doc; if (!doc) return;
  if (vdoc.obs) vdoc.obs.disconnect();
  let w = Math.min(B.clientWidth - 24, 1000);
  if (ajuste === 'pagina') w = Math.min(w, Math.round((B.clientHeight - 24) / vdoc.ratio));
  const h = Math.round(w * vdoc.ratio);
  B.innerHTML = Array.from({ length: doc.numPages }, (_, i) => `<div class="pg" data-n="${i + 1}" style="width:${w}px;height:${h}px"><span class="n">${i + 1}</span></div>`).join('');
  vdoc.obs = new IntersectionObserver(es => es.forEach(e => { if (e.isIntersecting) pintar(+e.target.dataset.n, e.target); }), { root: B, rootMargin: '600px 0px' });
  B.querySelectorAll('.pg').forEach(el => vdoc.obs.observe(el));
  $('vfit').textContent = ajuste === 'pagina' ? 'Ancho' : 'Página entera';
}
$('vfit').onclick = () => { ajuste = ajuste === 'pagina' ? 'ancho' : 'pagina'; ls.set('ajuste', ajuste); const n = vdoc.actual; maquetar(); ir(n); };
window.addEventListener('resize', () => { if ($('viewer').classList.contains('on') && vdoc.doc) { const n = vdoc.actual; clearTimeout(maquetar.t); maquetar.t = setTimeout(() => { maquetar(); ir(n); }, 250); } });
function ir(n) {
  const B = $('vbody'); const el = B.querySelector(`.pg[data-n="${n}"]`); if (!el) return;
  B.querySelectorAll('.pg.target').forEach(x => x.classList.remove('target')); el.classList.add('target');
  B.scrollTop = el.offsetTop - 12; vdoc.actual = n;
  $('vsub').textContent = 'Página ' + n + (vdoc.doc ? ' de ' + vdoc.doc.numPages : '');
}
async function pintar(n, el) {
  if (!vdoc.doc || el.dataset.ok) return; el.dataset.ok = '1';
  try {
    const page = await vdoc.doc.getPage(n); const vp1 = page.getViewport({ scale: 1 });
    const dpr = Math.min(window.devicePixelRatio || 1, 2.5); const scale = el.clientWidth / vp1.width * dpr;
    const vp = page.getViewport({ scale }); const cv = document.createElement('canvas'); cv.width = Math.floor(vp.width); cv.height = Math.floor(vp.height);
    await page.render({ canvasContext: cv.getContext('2d'), viewport: vp }).promise; el.prepend(cv);
  } catch (e) { delete el.dataset.ok; }
}
function cerrarVisor() { $('viewer').classList.remove('on'); document.body.style.overflow = ''; }
$('vclose').onclick = cerrarVisor;
$('vprev').onclick = () => ir(Math.max(1, vdoc.actual - 1));
$('vnext').onclick = () => ir(Math.min(vdoc.doc ? vdoc.doc.numPages : 1, vdoc.actual + 1));
document.addEventListener('keydown', e => { if (!$('viewer').classList.contains('on')) return; if (e.key === 'Escape') cerrarVisor(); if (e.key === 'ArrowRight') $('vnext').click(); if (e.key === 'ArrowLeft') $('vprev').click(); });

/* ---------- arranque ---------- */
window.addEventListener('hashchange', () => { ui.seg = 'ficha'; render(); scrollTo(0, 0); });
window.addEventListener('online', () => { online = true; setNet(); refrescar(true); });
window.addEventListener('offline', () => { online = false; setNet(); });
document.addEventListener('visibilitychange', () => { if (!document.hidden) refrescar(true); });
if ('serviceWorker' in navigator) navigator.serviceWorker.register('sw.js').catch(() => {});
setNet(); render(); refrescar(true);
})();
