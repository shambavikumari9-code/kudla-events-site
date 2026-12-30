(function () {
'use strict';

/* ---------- reference data (filled from /api/config) ---------- */
var CFG = { cats: [], langs: [], areas: {}, scanEnabled: false, devOtp: false, publicUrl: '' };
var CAT_BY = {}, AREA_GEO = {};
var NOTES = {
  kola: 'Kola and Nema are sacred rituals held at daivasthanas. Dress modestly, stay behind the marked area and ask the organisers before photographing or filming.',
  yakshagana: 'Many shows run late into the night, sometimes until dawn. Check with the organiser when the main story begins and whether seating is provided.',
  temple: 'Dress modestly. Customs on footwear and clothing differ from temple to temple, so ask the temple office if you are unsure.',
  kambala: 'Stay behind the barricades near the track and keep children close. Bring sun protection and shoes you do not mind muddying.'
};
var WHEN = [{ id: 'all', t: 'All upcoming' }, { id: 'today', t: 'Today' }, { id: 'weekend', t: 'This weekend' }, { id: 'week', t: 'Next 7 days' }];
var DOW = ['Sun', 'Mon', 'Tue', 'Wed', 'Thu', 'Fri', 'Sat'];
var DOWL = ['Sunday', 'Monday', 'Tuesday', 'Wednesday', 'Thursday', 'Friday', 'Saturday'];
var MON = ['Jan', 'Feb', 'Mar', 'Apr', 'May', 'Jun', 'Jul', 'Aug', 'Sep', 'Oct', 'Nov', 'Dec'];
var MONL = ['January', 'February', 'March', 'April', 'May', 'June', 'July', 'August', 'September', 'October', 'November', 'December'];
var DEFAULT_TITLE = 'Kudla Events | Mangaluru events';

/* ---------- state ---------- */
var state = {
  status: 'loading',            // loading | ready | stale | error
  events: [], cache: {}, missing: {}, fetching: '',
  me: null,
  filters: { q: '', when: 'all', cat: 'all', free: false },
  near: '', nearPos: null, nearSort: true, gpsBusy: false,
  route: null, editId: null, editOrig: null, pendingEdit: null, postView: 'form',
  confirmDelete: null, fallback: '', busy: false, toastTimer: 0,
  scanBusy: false, scanCtl: null, scanUrl: '', touched: {}, scanFilled: {},
  otp: { step: 'phone', phone: '', dev: '' }, resendTimer: 0
};

/* ---------- small helpers ---------- */
function $(id) { return document.getElementById(id); }
function esc(s) { return String(s == null ? '' : s).replace(/[&<>"']/g, function (c) { return ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' })[c]; }); }
function pad(n) { return (n < 10 ? '0' : '') + n; }
function ymd(d) { return d.getFullYear() + '-' + pad(d.getMonth() + 1) + '-' + pad(d.getDate()); }
function parseYmd(s) { var p = s.split('-').map(Number); return new Date(p[0], p[1] - 1, p[2]); }
function nowIST() { var n = new Date(); return new Date(n.getTime() + (330 + n.getTimezoneOffset()) * 60000); }
function todayIST() { var n = nowIST(); return new Date(n.getFullYear(), n.getMonth(), n.getDate()); }
function startDate(e) { var p = e.start.split(':').map(Number); var d = parseYmd(e.date); d.setHours(p[0], p[1], 0, 0); return d; }
function endDate(e) {
  var s = startDate(e);
  if (e.end) { var p = e.end.split(':').map(Number); var d = parseYmd(e.date); d.setHours(p[0], p[1], 0, 0); if (d <= s) d.setDate(d.getDate() + 1); return d; }
  return new Date(s.getTime() + 4 * 3600000);
}
function isOvernight(e) { return !!e.end && ymd(endDate(e)) !== ymd(startDate(e)); }
function upcoming(e) { return endDate(e) >= nowIST(); }
function isOn(e) { var n = nowIST(); return startDate(e) <= n && endDate(e) >= n; }
function sameDay(a, b) { return ymd(a) === ymd(b); }
function fmtTime(t) { var p = t.split(':').map(Number); var h = p[0], m = p[1]; return (h % 12 || 12) + ':' + pad(m) + ' ' + (h >= 12 ? 'PM' : 'AM'); }
function fmtShort(d) { return DOW[d.getDay()] + ', ' + d.getDate() + ' ' + MON[d.getMonth()]; }
function fmtLong(d) { return DOWL[d.getDay()] + ', ' + d.getDate() + ' ' + MONL[d.getMonth()] + ' ' + d.getFullYear(); }
function timeLine(e) { return fmtTime(e.start) + (e.end ? ' to ' + fmtTime(e.end) + (isOvernight(e) ? ' next morning' : '') : ''); }
function fmtPhone(p) { return p && p.length === 10 ? p.slice(0, 5) + ' ' + p.slice(5) : (p || ''); }
function slug(s) { return (String(s).toLowerCase().replace(/[^a-z0-9]+/g, '-').replace(/^-+|-+$/g, '') || 'event').slice(0, 40); }
function normPhone(raw) {
  var p = String(raw || '').replace(/[\s\-()]/g, '');
  if (p.indexOf('+91') === 0) p = p.slice(3);
  else if (p.length === 12 && p.indexOf('91') === 0) p = p.slice(2);
  else if (p.length === 11 && p.charAt(0) === '0') p = p.slice(1);
  return p;
}
function toast(msg) {
  var t = $('toast'); t.textContent = msg; t.hidden = false;
  clearTimeout(state.toastTimer); state.toastTimer = setTimeout(function () { t.hidden = true; }, 3600);
}
function siteUrl() { return (CFG.publicUrl || location.origin).replace(/\/+$/, ''); }
function shareUrl(id) { return siteUrl() + '/e/' + id; }
function setErr(id, msg) { var p = $(id); if (p) { p.textContent = msg || ''; p.className = 'err'; } }
function api(method, url, body, signal) {
  var opt = { method: method, credentials: 'same-origin', headers: {}, signal: signal };
  if (method !== 'GET' && method !== 'DELETE') { opt.headers['content-type'] = 'application/json'; opt.body = JSON.stringify(body === undefined ? {} : body); }
  return fetch(url, opt).then(function (r) {
    return r.text().then(function (t) {
      var j = null; try { j = JSON.parse(t); } catch (e) { /* not JSON */ }
      if (!r.ok) {
        var err = new Error((j && j.message) || 'Something went wrong. Please try again.');
        err.status = r.status; err.code = (j && j.error) || 'error'; err.fields = j && j.fields; throw err;
      }
      return j || {};
    });
  }, function (e) {
    if (e && e.name === 'AbortError') throw e;
    var err = new Error('You seem to be offline. Check your connection and try again.'); err.code = 'network'; throw err;
  });
}
function copyText(text) {
  try { if (navigator.clipboard && navigator.clipboard.writeText) return navigator.clipboard.writeText(text).then(function () { return true; }, function () { return false; }); } catch (err) { /* fall through */ }
  return Promise.resolve(false);
}

/* ---------- distance ---------- */
function geoOf(area) {
  var k = String(area || '').trim().toLowerCase(); if (!k) return null;
  var n;
  for (n in AREA_GEO) { if (n.toLowerCase() === k) return AREA_GEO[n]; }
  for (n in AREA_GEO) { if (k.indexOf(n.toLowerCase()) > -1) return AREA_GEO[n]; }
  return null;
}
function nearGeo() { return state.nearPos || (state.near && AREA_GEO[state.near] ? AREA_GEO[state.near] : null); }
function distKm(a, b) {
  var R = 6371, rad = Math.PI / 180, dLat = (b[0] - a[0]) * rad, dLon = (b[1] - a[1]) * rad;
  var x = Math.sin(dLat / 2) * Math.sin(dLat / 2) + Math.cos(a[0] * rad) * Math.cos(b[0] * rad) * Math.sin(dLon / 2) * Math.sin(dLon / 2);
  return 2 * R * Math.asin(Math.sqrt(x));
}
function distOf(e) { var o = nearGeo(); if (!o) return null; var g = geoOf(e.area); return g ? distKm(o, g) : null; }
function distLabel(km) {
  if (km == null) return '';
  if (km < 0.5) return state.nearPos ? 'Very close to you' : 'In your area';
  if (km < 1) return 'Under 1 km away';
  return 'About ' + (Math.round(km * 2) / 2) + ' km away';
}
function distLine(e) {
  var k = distOf(e); if (k == null) return '';
  if (k < 0.5) return state.nearPos ? 'Very close to you' : 'In your area, ' + state.near;
  return distLabel(k).replace(' away', state.nearPos ? ' from you' : ' from ' + state.near);
}
function sortEvents(list) {
  var byDate = function (a, b) { return startDate(a) - startDate(b); };
  if (!(nearGeo() && state.nearSort)) return list.sort(byDate);
  var rows = list.map(function (e) { return { e: e, d: distOf(e) }; });
  rows.sort(function (a, b) {
    if (a.d == null && b.d == null) return byDate(a.e, b.e);
    if (a.d == null) return 1;
    if (b.d == null) return -1;
    return (Math.round(a.d * 2) - Math.round(b.d * 2)) || byDate(a.e, b.e);
  });
  return rows.map(function (r) { return r.e; });
}
function buildNear() {
  var s = $('near-sel'), h = '<option value="">Or choose your area</option>';
  Object.keys(AREA_GEO).sort().forEach(function (a) { h += '<option value="' + esc(a) + '">' + esc(a) + '</option>'; });
  s.innerHTML = h;
  try { var v = localStorage.getItem('kudla-near'); if (v && AREA_GEO[v]) state.near = v; } catch (err) { /* storage blocked */ }
  s.value = state.near;
  syncNear();
}
function syncNear() {
  var on = !!nearGeo();
  $('near-sort').hidden = !on;
  $('near-sort').setAttribute('aria-pressed', String(on && state.nearSort));
  var g = $('gps-btn');
  g.setAttribute('aria-pressed', String(!!state.nearPos));
  g.textContent = state.gpsBusy ? 'Finding you' : (state.nearPos ? 'Using your location' : 'Use my location');
  g.disabled = state.gpsBusy;
  $('near-hint').textContent = state.nearPos
    ? 'Distances are straight-line from where you are to the middle of each event\'s area, so treat them as a guide. Your location stays on your device.'
    : on ? 'Distances are straight-line from the middle of ' + state.near + ', rounded to the nearest half kilometre. Treat them as a guide.'
    : 'Share your location or pick your area to see the nearest events first.';
}
function useGps() {
  if (state.nearPos) { state.nearPos = null; syncNear(); refresh(); return; }
  if (!navigator.geolocation) { toast('This browser cannot share your location. Choose your area instead.'); return; }
  state.gpsBusy = true; syncNear();
  navigator.geolocation.getCurrentPosition(function (p) {
    state.gpsBusy = false; state.nearPos = [p.coords.latitude, p.coords.longitude]; state.near = ''; $('near-sel').value = '';
    state.nearSort = true; syncNear(); refresh(); toast('Showing the nearest events first');
  }, function (err) {
    state.gpsBusy = false; syncNear();
    toast(err && err.code === 1 ? 'Location is blocked. Allow it in your browser settings, or choose your area.' : 'Could not find your location. Choose your area instead.');
  }, { enableHighAccuracy: false, timeout: 12000, maximumAge: 600000 });
}

/* ---------- finding events ---------- */
function findEvent(id) {
  for (var i = 0; i < state.events.length; i++) if (state.events[i].id === id) return state.events[i];
  return state.cache[id] || null;
}
function upsert(e) {
  var i, found = false;
  for (i = 0; i < state.events.length; i++) if (state.events[i].id === e.id) { state.events[i] = e; found = true; }
  if (!found) state.events.push(e);
  state.cache[e.id] = e;
}
function patchEvent(id, p) {
  var e = findEvent(id); if (!e) return;
  Object.keys(p).forEach(function (k) { e[k] = p[k]; });
}
function weekendRange() {
  var t = todayIST(), dow = t.getDay(), sat = new Date(t);
  if (dow === 0) sat.setDate(t.getDate() - 1); else sat.setDate(t.getDate() + (6 - dow));
  var end = new Date(sat); end.setDate(sat.getDate() + 2);
  return [sat, end];
}
function matchWhen(e, w) {
  if (w === 'all') return true;
  var s = startDate(e), t = todayIST();
  if (w === 'today') return sameDay(s, t) || isOn(e);
  if (w === 'week') { var lim = new Date(t); lim.setDate(t.getDate() + 7); return s >= t && s < lim; }
  if (w === 'weekend') { var r = weekendRange(); return s >= r[0] && s < r[1]; }
  return true;
}
function matches(e) {
  var f = state.filters;
  if (!matchWhen(e, f.when)) return false;
  if (f.cat !== 'all' && e.cat !== f.cat) return false;
  if (f.free && !e.free) return false;
  if (f.q) {
    var hay = (e.title + ' ' + e.venue + ' ' + e.area + ' ' + e.org + ' ' + (CAT_BY[e.cat] || {}).en + ' ' + e.desc).toLowerCase();
    var parts = f.q.toLowerCase().split(/\s+/).filter(Boolean);
    for (var i = 0; i < parts.length; i++) if (hay.indexOf(parts[i]) < 0) return false;
  }
  return true;
}
function filtersActive() { var f = state.filters; return !!(f.q || f.when !== 'all' || f.cat !== 'all' || f.free); }

/* ---------- home ---------- */
function buildControls() {
  var w = $('when-chips'), html = '';
  WHEN.forEach(function (o) { html += '<button type="button" class="chip" data-action="set-when" data-v="' + o.id + '" aria-pressed="false">' + esc(o.t) + '</button>'; });
  html += '<button type="button" class="chip" data-action="toggle-free" aria-pressed="false">Free entry only</button>';
  w.innerHTML = html;
  var c = $('cat-chips'); html = '<button type="button" class="chip" data-action="set-cat" data-v="all" aria-pressed="true">All types</button>';
  CFG.cats.forEach(function (k) { html += '<button type="button" class="chip" data-action="set-cat" data-v="' + k.id + '" aria-pressed="false">' + esc(k.en) + ' <span class="kn">' + esc(k.kn) + '</span></button>'; });
  c.innerHTML = html;
  syncChips();
}
function syncChips() {
  var f = state.filters;
  document.querySelectorAll('[data-action="set-when"]').forEach(function (b) { b.setAttribute('aria-pressed', String(b.getAttribute('data-v') === f.when)); });
  document.querySelectorAll('[data-action="set-cat"]').forEach(function (b) { b.setAttribute('aria-pressed', String(b.getAttribute('data-v') === f.cat)); });
  var fr = document.querySelector('[data-action="toggle-free"]'); if (fr) fr.setAttribute('aria-pressed', String(f.free));
}
function cardHTML(e) {
  var d = startDate(e), cat = CAT_BY[e.cat] || CAT_BY.other || { en: 'Event', kn: '' }, t = todayIST();
  var today = sameDay(d, t), tm = new Date(t); tm.setDate(t.getDate() + 1);
  var pill = isOn(e) ? '<span class="pill pill-today">On now</span>' : today ? '<span class="pill pill-today">Today</span>' : sameDay(d, tm) ? '<span class="pill pill-soft">Tomorrow</span>' : '';
  var tags = e.free ? '<span class="tag tag-free">Free entry</span>' : '<span class="tag">' + esc(e.price || 'Tickets') + '</span>';
  e.langs.slice(0, 3).forEach(function (l) { tags += '<span class="tag">' + esc(l) + '</span>'; });
  if (e.interest > 0) tags += '<span class="tag">' + e.interest + ' interested</span>';
  var dl = distLabel(distOf(e));
  var place = esc(e.venue) + (e.area ? ', ' + esc(e.area) : '') + (dl ? ' · <span class="dist">' + esc(dl) + '</span>' : '');
  return '<a class="card" href="/e/' + esc(e.id) + '">' +
    '<div class="datebox' + (today ? ' today' : '') + '"><span class="dow">' + DOW[d.getDay()] + '</span><span class="dnum">' + d.getDate() + '</span><span class="mon">' + MON[d.getMonth()] + '</span></div>' +
    '<div class="cbody"><div class="ctop"><span class="cat">' + esc(cat.en) + ' <span class="kn">' + esc(cat.kn) + '</span></span>' + pill + '</div>' +
    '<h3 class="ctitle">' + esc(e.title) + '</h3>' +
    '<p class="meta"><svg class="ico" aria-hidden="true"><use href="#i-clock"/></svg><span>' + esc(timeLine(e)) + '</span></p>' +
    '<p class="meta"><svg class="ico" aria-hidden="true"><use href="#i-pin"/></svg><span>' + place + '</span></p>' +
    '<div class="tags">' + tags + '</div></div></a>';
}
function renderList() {
  var res = $('results'), notice = $('notice'), count = $('count');
  if (state.status === 'loading') {
    res.innerHTML = '<div class="skel"></div><div class="skel"></div><div class="skel"></div>';
    notice.innerHTML = ''; count.textContent = 'Loading events'; return;
  }
  var all = state.events.filter(upcoming);
  var list = sortEvents(all.filter(matches));
  notice.innerHTML = state.status === 'stale'
    ? '<div class="notice"><p>Showing the events we loaded earlier. We could not refresh them just now.</p><button class="btn btn-ghost btn-sm" type="button" data-action="retry">Try again</button></div>' : '';
  if (state.status === 'error' && !all.length) {
    count.textContent = '';
    res.innerHTML = '<div class="empty"><h3>Events could not be loaded</h3><p>Check your internet connection and try again.</p><button class="btn btn-primary" type="button" data-action="retry">Try again</button></div>';
    return;
  }
  count.textContent = list.length + (list.length === 1 ? ' event' : ' events') + (filtersActive() ? ' match your filters' : '') + (nearGeo() && state.nearSort ? ', nearest first' : '');
  if (!list.length) {
    var none = !all.length;
    res.innerHTML = '<div class="empty"><h3>' + (none ? 'No events are listed yet' : 'No events match these filters') + '</h3><p>' +
      (none ? 'Be the first to post an event for Mangaluru.' : 'Try another date or type, or clear the filters to see everything coming up.') + '</p>' +
      (none ? '<a class="btn btn-primary" href="/post">Post an event</a>' : '<button class="btn btn-ghost" type="button" data-action="clear-filters">Clear filters</button>') + '</div>';
    return;
  }
  res.innerHTML = list.map(cardHTML).join('');
}

/* ---------- event page ---------- */
function inviteText(e) {
  var d = startDate(e), l = [];
  l.push('*' + e.title + '*');
  l.push(fmtShort(d) + ', ' + timeLine(e));
  l.push(e.venue + (e.area ? ', ' + e.area : '') + ', Mangaluru');
  l.push(e.free ? 'Free entry' : 'Entry: ' + (e.price || 'tickets at the venue'));
  if (e.org) l.push('By ' + e.org);
  l.push('Details and directions: ' + shareUrl(e.id));
  return l.join('\n');
}
function mapsUrl(e) { return 'https://www.google.com/maps/search/?api=1&query=' + encodeURIComponent([e.venue, e.area, 'Mangaluru'].filter(Boolean).join(', ')); }
function fetchOne(id) {
  if (state.fetching === id) return;
  state.fetching = id;
  api('GET', '/api/events/' + id).then(function (j) { state.cache[id] = j.event; },
    function (err) { state.missing[id] = err.status === 404 ? 'gone' : 'error'; })
    .then(function () { state.fetching = ''; refresh(); });
}
function renderEvent() {
  var id = state.route.id, e = findEvent(id), root = $('event-root');
  if (!e) {
    if (state.status === 'loading' || state.fetching === id) { root.innerHTML = '<div class="skel" style="height:280px"></div>'; return; }
    if (!state.missing[id]) { root.innerHTML = '<div class="skel" style="height:280px"></div>'; fetchOne(id); return; }
    root.innerHTML = state.missing[id] === 'error'
      ? '<div class="empty"><h3>This event could not be loaded</h3><p>Check your internet connection and try again.</p><button class="btn btn-primary" type="button" data-action="retry-event">Try again</button></div>'
      : '<div class="empty"><h3>This event is not listed</h3><p>The organiser may have removed it, or the link is incomplete.</p><a class="btn btn-primary" href="/">See all events</a></div>';
    return;
  }
  setTitle();
  var d = startDate(e), cat = CAT_BY[e.cat] || CAT_BY.other || { en: 'Event', kn: '' }, ended = !upcoming(e);
  var h = '<article class="detail">';
  if (ended) h += '<div class="callout"><b>This event has ended</b>Look at the home page for what is coming up.</div>';
  h += '<div class="dhead"><span class="cat">' + esc(cat.en) + ' <span class="kn">' + esc(cat.kn) + '</span></span><h1>' + esc(e.title) + '</h1></div>';
  h += '<div class="facts">';
  h += '<div class="fact"><svg class="ico" aria-hidden="true"><use href="#i-clock"/></svg><div><b>' + esc(fmtLong(d)) + '</b><span class="sub">' + esc(timeLine(e)) + (e.end ? '' : ', end time not announced') + '</span></div></div>';
  var dline = distLine(e);
  h += '<div class="fact"><svg class="ico" aria-hidden="true"><use href="#i-pin"/></svg><div><b>' + esc(e.venue) + '</b><span class="sub">' + esc((e.area ? e.area + ', ' : '') + 'Mangaluru') + '</span>' +
    (dline ? '<span class="sub dist">' + esc(dline) + '</span>' : '') + (e.landmark ? '<span class="sub">' + esc(e.landmark) + '</span>' : '') +
    '<div class="row"><a class="btn btn-ghost btn-sm" href="' + esc(mapsUrl(e)) + '" target="_blank" rel="noopener noreferrer">Open in Maps</a></div></div></div>';
  h += '<div class="fact"><svg class="ico" aria-hidden="true"><use href="#i-ticket"/></svg><div><b>' + (e.free ? 'Free entry' : esc(e.price || 'Tickets or donation')) + '</b>' +
    (e.langs.length ? '<span class="sub">Programme in ' + esc(e.langs.join(', ')) + '</span>' : '') + '</div></div>';
  var contact = '';
  if (e.phone) {
    contact = '<span class="sub">' + esc(fmtPhone(e.phone)) + '</span><div class="row"><button class="btn btn-ghost btn-sm" type="button" data-action="copy-phone">Copy number</button>' +
      '<a class="btn btn-ghost btn-sm" href="https://wa.me/91' + esc(e.phone) + '" target="_blank" rel="noopener noreferrer">Message on WhatsApp</a></div>';
  }
  h += '<div class="fact"><svg class="ico" aria-hidden="true"><use href="#i-user"/></svg><div><b>' + esc(e.org || 'Organiser') + '</b>' + (contact || '<span class="sub">No contact number given</span>') + '</div></div>';
  h += '</div>';
  if (e.desc) h += '<p class="about">' + esc(e.desc) + '</p>';
  if (NOTES[e.cat]) h += '<div class="callout"><b>Before you go</b>' + esc(NOTES[e.cat]) + '</div>';
  if (!ended) {
    var n = e.interest;
    h += '<div class="interest"><button class="btn ' + (e.interested ? 'btn-accent' : 'btn-ghost') + '" type="button" data-action="interest" aria-pressed="' + e.interested + '">' +
      (e.interested ? '<svg class="ico" aria-hidden="true"><use href="#i-check"/></svg>You are interested' : 'I am interested') + '</button>' +
      '<span class="count">' + (n === 1 ? '1 person is interested' : n + ' people are interested') + '</span></div>';
    h += '<div class="actions"><a class="btn btn-primary" href="https://wa.me/?text=' + encodeURIComponent(inviteText(e)) + '" target="_blank" rel="noopener noreferrer">Share on WhatsApp</a>' +
      '<button class="btn btn-ghost" type="button" data-action="copy-invite">Copy invite text</button>' +
      '<button class="btn btn-ghost" type="button" data-action="add-cal">Add to calendar</button></div>';
    if (state.fallback) h += '<div class="fallback field"><label for="fb">Copying is blocked here. Select this text and copy it.</label><textarea id="fb" readonly rows="6">' + esc(state.fallback) + '</textarea></div>';
  }
  if (e.canManage) {
    h += '<div class="owner"><p>' + (e.mine ? 'You posted this event.' : 'You can remove this event as a site admin.') + '</p>';
    if (state.confirmDelete === e.id) {
      h += '<button class="btn btn-danger" type="button" data-action="delete-yes">Yes, remove it</button><button class="btn btn-ghost" type="button" data-action="delete-no">Keep it</button>';
    } else {
      if (e.mine) h += '<button class="btn btn-ghost" type="button" data-action="edit">Edit details</button>';
      h += '<button class="btn btn-ghost" type="button" data-action="delete">Remove event</button>';
    }
    h += '</div>';
  }
  h += '</article>';
  root.innerHTML = h;
}
function icsEscape(s) { return String(s).replace(/\\/g, '\\\\').replace(/;/g, '\\;').replace(/,/g, '\\,').replace(/\r?\n/g, '\\n'); }
function icsStamp(ms) { var d = new Date(ms); return d.getUTCFullYear() + pad(d.getUTCMonth() + 1) + pad(d.getUTCDate()) + 'T' + pad(d.getUTCHours()) + pad(d.getUTCMinutes()) + pad(d.getUTCSeconds()) + 'Z'; }
function icsFor(e) {
  var sp = e.start.split(':').map(Number), dp = e.date.split('-').map(Number);
  var s = Date.UTC(dp[0], dp[1] - 1, dp[2], sp[0], sp[1]) - 330 * 60000, en = s + 3 * 3600000;
  if (e.end) { var ep = e.end.split(':').map(Number); en = Date.UTC(dp[0], dp[1] - 1, dp[2], ep[0], ep[1]) - 330 * 60000; if (en <= s) en += 86400000; }
  return ['BEGIN:VCALENDAR', 'VERSION:2.0', 'PRODID:-//Kudla Events//EN', 'BEGIN:VEVENT', 'UID:' + e.id + '@kudla-events', 'DTSTAMP:' + icsStamp(Date.now()),
    'DTSTART:' + icsStamp(s), 'DTEND:' + icsStamp(en), 'SUMMARY:' + icsEscape(e.title),
    'LOCATION:' + icsEscape([e.venue, e.area, 'Mangaluru'].filter(Boolean).join(', ')),
    'DESCRIPTION:' + icsEscape((e.desc ? e.desc + '\n\n' : '') + (e.org ? 'Organiser: ' + e.org : '') + '\n' + shareUrl(e.id)), 'END:VEVENT', 'END:VCALENDAR'].join('\r\n');
}
function downloadIcs(e) {
  var blob = new Blob([icsFor(e)], { type: 'text/calendar;charset=utf-8' });
  var u = URL.createObjectURL(blob), a = document.createElement('a');
  a.href = u; a.download = slug(e.title) + '.ics'; document.body.appendChild(a); a.click(); a.remove();
  setTimeout(function () { URL.revokeObjectURL(u); }, 3000);
  toast('Calendar file downloaded');
}
function toggleInterest(id) {
  if (state.busy) return; state.busy = true;
  api('POST', '/api/events/' + id + '/interest', {}).then(function (j) { patchEvent(id, { interest: j.interest, interested: j.interested }); },
    function (err) { toast(err.message); }).then(function () { state.busy = false; refresh(); });
}
function removeEvent(e) {
  if (state.busy) return; state.busy = true;
  api('DELETE', '/api/events/' + e.id).then(function () {
    state.events = state.events.filter(function (x) { return x.id !== e.id; }); delete state.cache[e.id];
    state.confirmDelete = null; toast('Event removed'); go('/');
  }, function (err) { toast(err.message); }).then(function () { state.busy = false; });
}

/* ---------- login ---------- */
function renderLogin() {
  var step = state.otp.step;
  $('login-phone-form').hidden = step !== 'phone';
  $('login-code-form').hidden = step !== 'code';
  $('l-shown').textContent = state.otp.phone ? '+91 ' + fmtPhone(state.otp.phone) : '';
  var dev = $('l-dev');
  if (step === 'code' && state.otp.dev) { dev.hidden = false; dev.textContent = 'Test mode: no SMS is sent. Your code is ' + state.otp.dev + '.'; } else dev.hidden = true;
}
function startResendTimer() {
  clearInterval(state.resendTimer);
  var left = 30, b = $('l-resend'); b.disabled = true;
  function tick() { if (left <= 0) { clearInterval(state.resendTimer); b.disabled = false; b.textContent = 'Send a new code'; return; } b.textContent = 'Send a new code (' + left + 's)'; left--; }
  tick(); state.resendTimer = setInterval(tick, 1000);
}
function sendCode(phone, errId, btn) {
  setErr(errId, ''); if (btn) btn.disabled = true;
  return api('POST', '/api/auth/request-otp', { phone: phone }).then(function (j) {
    state.otp = { step: 'code', phone: phone, dev: j.devCode || '' };
    renderLogin(); $('l-code').value = ''; setErr('l-err-code', ''); startResendTimer(); $('l-code').focus();
  }, function (err) { setErr(errId, err.fields && err.fields.phone ? err.fields.phone : err.message); })
    .then(function () { if (btn) btn.disabled = false; });
}
function onSendCode(ev) {
  ev.preventDefault();
  var phone = normPhone($('l-phone').value);
  if (!/^[6-9]\d{9}$/.test(phone)) { setErr('l-err-phone', 'Enter a 10 digit mobile number.'); $('l-phone').focus(); return; }
  sendCode(phone, 'l-err-phone', $('l-send'));
}
function onVerify(ev) {
  ev.preventDefault();
  var code = $('l-code').value.replace(/\D/g, '');
  if (code.length !== 6) { setErr('l-err-code', 'Enter the 6 digit code from the SMS.'); $('l-code').focus(); return; }
  var btn = $('l-verify'); btn.disabled = true; setErr('l-err-code', '');
  api('POST', '/api/auth/verify', { phone: state.otp.phone, code: code }).then(function (j) {
    state.me = j.user; state.otp = { step: 'phone', phone: '', dev: '' }; clearInterval(state.resendTimer);
    $('l-phone').value = ''; $('l-code').value = '';
    toast('You are logged in'); loadEvents(true); renderPost();
  }, function (err) { setErr('l-err-code', err.message); $('l-code').focus(); }).then(function () { btn.disabled = false; });
}
function logout() {
  api('POST', '/api/auth/logout', {}).catch(function () { /* cookie may already be gone */ }).then(function () {
    state.me = null; state.otp = { step: 'phone', phone: '', dev: '' }; resetScanUI(); loadEvents(true); renderPost(); refresh();
  });
}

/* ---------- post form ---------- */
function buildForm() {
  var s = $('f-cat'), h = '';
  CFG.cats.forEach(function (c) { h += '<option value="' + c.id + '">' + esc(c.en) + ' (' + esc(c.kn) + ')</option>'; });
  s.innerHTML = h;
  var dl = ''; Object.keys(AREA_GEO).forEach(function (a) { dl += '<option value="' + esc(a) + '"></option>'; }); $('areas').innerHTML = dl;
  var lg = ''; CFG.langs.forEach(function (l) { lg += '<label class="pillcheck"><input type="checkbox" name="lang" value="' + esc(l) + '"> ' + esc(l) + '</label>'; }); $('langs').innerHTML = lg;
  $('f-date').min = ymd(todayIST());
}
function syncPrice() { $('price-field').hidden = !$('f-paid').checked; }
function clearErrors() {
  document.querySelectorAll('#post-form .err').forEach(function (p) { p.textContent = ''; p.className = 'err'; });
  document.querySelectorAll('#post-form [aria-invalid]').forEach(function (i) { i.removeAttribute('aria-invalid'); });
}
function fillForm(e) {
  clearErrors(); state.touched = {}; state.scanFilled = {}; resetScanUI();
  $('f-title').value = e ? e.title : '';
  $('f-cat').value = e ? e.cat : 'yakshagana';
  $('f-date').value = e ? e.date : '';
  $('f-start').value = e ? e.start : '';
  $('f-end').value = e ? e.end : '';
  $('f-venue').value = e ? e.venue : '';
  $('f-area').value = e ? e.area : '';
  $('f-landmark').value = e ? e.landmark : '';
  $('f-free').checked = e ? e.free : true; $('f-paid').checked = e ? !e.free : false;
  $('f-price').value = e ? e.price : '';
  document.querySelectorAll('input[name="lang"]').forEach(function (c) { c.checked = !!e && e.langs.indexOf(c.value) > -1; });
  $('f-desc').value = e ? e.desc : '';
  $('f-org').value = e ? e.org : '';
  $('f-phone').value = e ? e.phone : '';
  syncPrice();
}
function readForm() {
  var v = function (id) { return ($(id).value || '').trim(); };
  var langs = []; document.querySelectorAll('input[name="lang"]:checked').forEach(function (c) { langs.push(c.value); });
  return { title: v('f-title'), cat: $('f-cat').value, date: v('f-date'), start: v('f-start'), end: v('f-end'), venue: v('f-venue'), area: v('f-area'), landmark: v('f-landmark'),
    free: $('f-free').checked, price: v('f-price'), langs: langs, desc: v('f-desc'), org: v('f-org'), phone: normPhone(v('f-phone')) };
}
function validate(v) {
  var er = {};
  if (v.title.length < 4) er.title = 'Enter the event name, at least 4 letters.';
  if (!v.date) er.date = 'Choose the date.';
  else if (v.date < ymd(todayIST()) && !(state.editOrig && state.editOrig.date === v.date)) er.date = 'Choose today or a later date.';
  if (!v.start) er.start = 'Enter the start time.';
  if (v.venue.length < 2) er.venue = 'Enter the venue name.';
  if (v.area.length < 2) er.area = 'Enter the area, for example Kadri or Surathkal.';
  if (v.org.length < 2) er.org = 'Enter the organiser or group name.';
  if (v.phone && !/^[6-9]\d{9}$/.test(v.phone)) er.phone = 'Enter a 10 digit mobile number, or leave it blank.';
  return er;
}
function showErrors(er) {
  clearErrors(); var first = null;
  ['title', 'date', 'start', 'end', 'venue', 'area', 'org', 'phone', 'price', 'desc'].forEach(function (k) {
    if (er[k]) { setErr('err-' + k, er[k]); var i = $('f-' + k); if (i) { i.setAttribute('aria-invalid', 'true'); if (!first) first = i; } }
  });
  if (first && first.focus) first.focus();
}
function openPost() {
  state.postView = 'form';
  if (state.pendingEdit) { var e = findEvent(state.pendingEdit); state.editId = e ? e.id : null; state.editOrig = e || null; state.pendingEdit = null; }
  else { state.editId = null; state.editOrig = null; }
  fillForm(state.editOrig);
  renderPost();
}
function renderPost() {
  var me = state.me, done = state.postView === 'done';
  $('login-card').hidden = !!me;
  $('acct').hidden = !me;
  if (me) $('acct-phone').textContent = '+91 ' + fmtPhone(me.phone);
  $('post-form').hidden = !me || done;
  $('post-done').hidden = !me || !done;
  $('scan-card').hidden = !(me && !done && !state.editId && CFG.scanEnabled);
  $('post-h').textContent = state.editId ? 'Edit your event' : 'Post an event';
  $('post-submit').textContent = state.editId ? 'Save changes' : 'Publish event';
  $('post-lede').hidden = !!me && done;
  if (!me) renderLogin();
}
function showDone(e) {
  state.postView = 'done'; renderPost();
  $('share-text').value = inviteText(e);
  $('view-listing').setAttribute('href', '/e/' + e.id);
  syncShareLink(); window.scrollTo(0, 0);
}
function syncShareLink() { $('share-wa').setAttribute('href', 'https://wa.me/?text=' + encodeURIComponent($('share-text').value)); }
function onSubmit(ev) {
  ev.preventDefault();
  if (state.busy) return;
  if (!state.me) { renderPost(); return; }
  var v = readForm(), er = validate(v); showErrors(er);
  if (Object.keys(er).length) return;
  var btn = $('post-submit'), editing = state.editId;
  state.busy = true; btn.disabled = true; btn.textContent = editing ? 'Saving' : 'Publishing';
  var p = editing ? api('PUT', '/api/events/' + editing, v) : api('POST', '/api/events', v);
  p.then(function (j) { upsert(j.event); state.editId = null; state.editOrig = null; showDone(j.event); },
    function (err) {
      if (err.code === 'login_required') { state.me = null; renderPost(); toast('Please log in again.'); return; }
      if (err.fields) { showErrors(err.fields); return; }
      toast(err.message);
    }).then(function () { state.busy = false; btn.disabled = false; btn.textContent = state.editId ? 'Save changes' : 'Publish event'; });
}

/* ---------- photo scan ---------- */
var FIELDS = {
  title: { id: 'f-title', label: 'Event name', req: true }, cat: { id: 'f-cat', label: 'Type' },
  date: { id: 'f-date', label: 'Date', req: true }, start: { id: 'f-start', label: 'Start time', req: true }, end: { id: 'f-end', label: 'End time' },
  venue: { id: 'f-venue', label: 'Venue', req: true }, area: { id: 'f-area', label: 'Area', req: true }, landmark: { id: 'f-landmark', label: 'How to reach' },
  price: { id: 'f-price', label: 'Price' }, desc: { id: 'f-desc', label: 'Details' }, org: { id: 'f-org', label: 'Organiser', req: true }, phone: { id: 'f-phone', label: 'Contact number' }
};
function shrinkImage(file) {
  return new Promise(function (resolve, reject) {
    var url = URL.createObjectURL(file), img = new Image();
    img.onload = function () {
      var max = 1800, w = img.naturalWidth, h = img.naturalHeight, s = Math.min(1, max / Math.max(w, h));
      var c = document.createElement('canvas'); c.width = Math.max(1, Math.round(w * s)); c.height = Math.max(1, Math.round(h * s));
      c.getContext('2d').drawImage(img, 0, 0, c.width, c.height);
      URL.revokeObjectURL(url);
      c.toBlob(function (b) {
        if (!b) { reject(new Error('encode')); return; }
        var fr = new FileReader();
        fr.onload = function () { resolve({ data: String(fr.result).split(',')[1], type: 'image/jpeg' }); };
        fr.onerror = function () { reject(new Error('read')); };
        fr.readAsDataURL(b);
      }, 'image/jpeg', 0.85);
    };
    img.onerror = function () { URL.revokeObjectURL(url); var e = new Error('decode'); e.code = 'bad_image'; reject(e); };
    img.src = url;
  });
}
function clearScanUI() {
  if (state.scanUrl) { try { URL.revokeObjectURL(state.scanUrl); } catch (e) { /* ignore */ } state.scanUrl = ''; }
  $('scan-status').hidden = true; $('scan-status').innerHTML = ''; $('scan-result').innerHTML = '';
}
function resetScanUI() {
  var ctl = state.scanCtl; state.scanCtl = null; state.scanBusy = false;
  if (ctl) { try { ctl.abort(); } catch (e) { /* ignore */ } }
  clearScanUI();
  document.querySelectorAll('[data-scan]').forEach(function (i) { i.removeAttribute('data-scan'); });
}
function thumbHTML() { return state.scanUrl ? '<img src="' + esc(state.scanUrl) + '" alt="The photo you chose">' : ''; }
function scanPhoto(file) {
  if (state.scanBusy) { toast('Still reading the last photo'); return; }
  clearScanUI();
  var ctl = new AbortController(); state.scanCtl = ctl; state.scanBusy = true;
  try { state.scanUrl = URL.createObjectURL(file); } catch (e) { state.scanUrl = ''; }
  var st = $('scan-status'); st.hidden = false;
  st.innerHTML = thumbHTML() + '<div class="txt"><b>Reading the notice</b><p>This can take up to a minute.</p><div class="skel" style="height:8px"></div></div><button class="btn btn-ghost btn-sm" type="button" data-action="scan-stop">Stop</button>';
  shrinkImage(file).then(function (img) { return api('POST', '/api/scan', { image: img.data, mediaType: img.type }, ctl.signal); })
    .then(function (j) { if (state.scanCtl !== ctl) return; state.scanCtl = null; state.scanBusy = false; applyScan(j.fields); },
      function (err) { if (state.scanCtl !== ctl) return; state.scanCtl = null; state.scanBusy = false; scanFailed(err); });
}
function scanFailed(e) {
  var c = e && e.code, msg = '';
  clearScanUI();
  if (e && e.name === 'AbortError') return;
  if (c === 'login_required') { state.me = null; renderPost(); toast('Please log in again.'); return; }
  if (c === 'scan_unavailable') { CFG.scanEnabled = false; renderPost(); toast('Photo scanning is not available. Please type the details.'); return; }
  if (c === 'bad_image' || (e && e.message === 'decode')) msg = 'That file could not be read as a photo. Try a JPG or PNG.';
  else if (c === 'unreadable') msg = 'We could not read details from that photo. Try a clearer, straight-on photo, or type the details below.';
  else msg = (e && e.message) || 'The scan was interrupted. Try the photo again, or type the details below.';
  $('scan-result').innerHTML = '<div class="callout">' + esc(msg) + '</div>';
}
function applyScan(d) {
  var res = $('scan-result'), st = $('scan-status');
  if (!d || typeof d !== 'object' || d.is_notice === false) {
    st.hidden = true; st.innerHTML = '';
    res.innerHTML = '<div class="callout">We could not find event details in that photo. Try a clearer, straight-on photo, or type the details below.</div>';
    return;
  }
  Object.keys(state.scanFilled).forEach(function (k) {
    if (!state.touched[k] && FIELDS[k] && k !== 'cat') { var el = $(FIELDS[k].id); el.value = ''; el.removeAttribute('data-scan'); }
  });
  state.scanFilled = {};
  var vals = { title: d.title || '', cat: CAT_BY[d.cat] ? d.cat : '', date: d.date || '', start: d.start || '', end: d.end || '', venue: d.venue || '', area: d.area || '',
    landmark: d.landmark || '', price: d.price || '', desc: d.desc || '', org: d.org || '', phone: d.phone || '' };
  var got = [];
  Object.keys(vals).forEach(function (k) {
    if (!vals[k] || state.touched[k]) return;
    var el = $(FIELDS[k].id); el.value = vals[k]; el.setAttribute('data-scan', '1'); state.scanFilled[k] = 1; got.push(FIELDS[k].label);
  });
  var entryKnown = false, paid = d.free === false || (d.free == null && !!vals.price), free = d.free === true;
  if ((paid || free) && !state.touched.entry) { $('f-free').checked = free; $('f-paid').checked = paid; syncPrice(); entryKnown = true; got.push('Entry'); }
  var ls = Array.isArray(d.langs) ? d.langs : [];
  if (ls.length && !state.touched.langs) { document.querySelectorAll('input[name="lang"]').forEach(function (c) { c.checked = ls.indexOf(c.value) > -1; }); got.push('Language'); }
  var missing = [];
  Object.keys(FIELDS).forEach(function (k) {
    if (FIELDS[k].req && !$(FIELDS[k].id).value) { missing.push(k); var p = $('err-' + k); if (p) { p.textContent = 'Not on the notice. Please add it.'; p.className = 'err soft'; } }
  });
  var need = missing.map(function (k) { return FIELDS[k].label; });
  if (!entryKnown && !state.touched.entry) need.push('Entry (free or paid)');
  st.hidden = false;
  st.innerHTML = thumbHTML() + '<div class="txt"><b>Photo read</b><p>Check every field below, then publish.</p></div>';
  var h = '<div class="callout">';
  if (got.length) h += '<span><b>Filled in from your photo</b>' + esc(got.join(', ')) + '. Fields with a yellow edge came from the photo, so please check them.</span>';
  else h += '<span><b>Nothing readable found</b>We could not read details from that photo. Try a clearer, straight-on photo, or type the details below.</span>';
  if (need.length && got.length) h += '<span><b>Still needed</b>' + esc(need.join(', ')) + '. Add these below.</span>';
  if (vals.phone && !state.touched.phone) h += '<span><b>Contact number</b>It will be shown publicly on the event page. Clear the field if you would rather not share it.</span>';
  h += '</div>'; res.innerHTML = h;
  try {
    var calm = window.matchMedia && window.matchMedia('(prefers-reduced-motion: reduce)').matches;
    (missing.length ? $(FIELDS[missing[0]].id) : $('post-submit')).scrollIntoView({ block: 'center', behavior: calm ? 'auto' : 'smooth' });
  } catch (e) { /* ignore */ }
}
function onFieldInput(ev) {
  var t = ev.target, key = null;
  Object.keys(FIELDS).forEach(function (k) { if (FIELDS[k].id === t.id) key = k; });
  if (!key && t.name === 'entry') key = 'entry';
  if (!key && t.name === 'lang') key = 'langs';
  if (!key) return;
  state.touched[key] = true; delete state.scanFilled[key];
  if (t.removeAttribute) t.removeAttribute('data-scan');
  var p = $('err-' + key); if (p && p.className.indexOf('soft') > -1) { p.textContent = ''; p.className = 'err'; }
}

/* ---------- routing ---------- */
function currentRoute() {
  var p = location.pathname;
  if (p === '/post') return { n: 'post' };
  var m = p.match(/^\/e\/([A-Za-z0-9]{4,24})$/);
  if (m) return { n: 'event', id: m[1] };
  return { n: 'home' };
}
function setTitle() {
  var r = state.route, t = DEFAULT_TITLE;
  if (r && r.n === 'post') t = 'Post an event | Kudla Events';
  else if (r && r.n === 'event') { var e = findEvent(r.id); if (e) t = e.title + ' | Kudla Events'; }
  document.title = t;
}
function go(path) { if (location.pathname !== path) history.pushState({}, '', path); route(true); }
function route(scroll) {
  var r = state.route = currentRoute();
  $('view-home').hidden = r.n !== 'home';
  $('view-event').hidden = r.n !== 'event';
  $('view-post').hidden = r.n !== 'post';
  if (r.n !== 'event') { state.confirmDelete = null; state.fallback = ''; }
  if (r.n === 'home') renderList(); else if (r.n === 'event') renderEvent(); else openPost();
  setTitle();
  if (scroll !== false) { try { window.scrollTo(0, 0); } catch (e) { /* ignore */ } }
}
function refresh() {
  var r = state.route; if (!r) return;
  if (r.n === 'home') renderList(); else if (r.n === 'event') renderEvent();
}

/* ---------- loading ---------- */
function loadEvents(silent) {
  return api('GET', '/api/events').then(function (j) {
    state.events = (j.events || []).filter(function (e) { return !isNaN(startDate(e).getTime()); });
    state.events.forEach(function (e) { state.cache[e.id] = e; });
    state.status = 'ready';
  }, function () { state.status = state.events.length ? 'stale' : 'error'; }).then(function () { if (!(silent && state.route && state.route.n === 'post')) refresh(); });
}
function applyConfig(c) {
  CFG = c; CAT_BY = {}; (c.cats || []).forEach(function (k) { CAT_BY[k.id] = k; }); AREA_GEO = c.areas || {};
}
var built = false;
function init() {
  state.status = 'loading'; refresh();
  Promise.all([
    api('GET', '/api/config'),
    api('GET', '/api/me').catch(function () { return { user: null }; }),
    api('GET', '/api/events').catch(function () { return null; })
  ]).then(function (r) {
    applyConfig(r[0]); state.me = r[1].user;
    if (r[2]) { state.events = (r[2].events || []).filter(function (e) { return !isNaN(startDate(e).getTime()); }); state.events.forEach(function (e) { state.cache[e.id] = e; }); state.status = 'ready'; }
    else state.status = 'error';
    if (!built) { built = true; buildControls(); buildNear(); buildForm(); }
    route(false);
  }, function () {
    state.status = 'error'; route(false);
  });
}

/* ---------- events ---------- */
document.addEventListener('click', function (ev) {
  var a = ev.target.closest('a[href]');
  if (a && !ev.defaultPrevented && !ev.button && !ev.metaKey && !ev.ctrlKey && !ev.shiftKey && !a.target && !a.hasAttribute('download')) {
    var h = a.getAttribute('href');
    if (h === '/' || h === '/post' || /^\/e\/[A-Za-z0-9]+$/.test(h)) { ev.preventDefault(); go(h); return; }
  }
  var t = ev.target.closest('[data-action]'); if (!t) return;
  var act = t.getAttribute('data-action'), e = state.route && state.route.n === 'event' ? findEvent(state.route.id) : null;
  if (act === 'set-when') { state.filters.when = t.getAttribute('data-v'); syncChips(); renderList(); }
  else if (act === 'set-cat') { state.filters.cat = t.getAttribute('data-v'); syncChips(); renderList(); }
  else if (act === 'toggle-free') { state.filters.free = !state.filters.free; syncChips(); renderList(); }
  else if (act === 'clear-filters') { state.filters = { q: '', when: 'all', cat: 'all', free: false }; $('q').value = ''; syncChips(); renderList(); }
  else if (act === 'toggle-near-sort') { state.nearSort = !state.nearSort; syncNear(); renderList(); }
  else if (act === 'use-gps') useGps();
  else if (act === 'retry') { state.status = 'loading'; refresh(); if (!built) init(); else loadEvents(); }
  else if (act === 'retry-event' && state.route) { delete state.missing[state.route.id]; refresh(); }
  else if (act === 'interest' && e) toggleInterest(e.id);
  else if (act === 'copy-invite' && e) {
    copyText(inviteText(e)).then(function (ok) {
      if (ok) { state.fallback = ''; toast('Invite text copied'); } else { state.fallback = inviteText(e); renderEvent(); var f = $('fb'); if (f) { f.focus(); f.select(); } }
    });
  }
  else if (act === 'copy-phone' && e) copyText(e.phone).then(function (ok) { toast(ok ? 'Number copied' : 'Number: ' + fmtPhone(e.phone)); });
  else if (act === 'add-cal' && e) downloadIcs(e);
  else if (act === 'edit' && e) { state.pendingEdit = e.id; go('/post'); }
  else if (act === 'delete' && e) { state.confirmDelete = e.id; renderEvent(); }
  else if (act === 'delete-no') { state.confirmDelete = null; renderEvent(); }
  else if (act === 'delete-yes' && e) removeEvent(e);
  else if (act === 'copy-post') { var txt = $('share-text').value; copyText(txt).then(function (ok) { if (ok) toast('Message copied'); else { var s = $('share-text'); s.focus(); s.select(); toast('Select and copy the message'); } }); }
  else if (act === 'post-another') { state.pendingEdit = null; openPost(); window.scrollTo(0, 0); }
  else if (act === 'scan-stop') { if (state.scanCtl) state.scanCtl.abort(); }
  else if (act === 'otp-resend') sendCode(state.otp.phone, 'l-err-code', null);
  else if (act === 'otp-change') { state.otp = { step: 'phone', phone: '', dev: '' }; clearInterval(state.resendTimer); renderLogin(); $('l-phone').focus(); }
  else if (act === 'logout') logout();
});
$('q').addEventListener('input', function () { state.filters.q = this.value.trim(); renderList(); });
$('near-sel').addEventListener('change', function () {
  state.near = this.value; state.nearPos = null; state.nearSort = true;
  try { if (state.near) localStorage.setItem('kudla-near', state.near); else localStorage.removeItem('kudla-near'); } catch (err) { /* storage blocked */ }
  syncNear(); refresh();
});
$('share-text').addEventListener('input', syncShareLink);
$('post-form').addEventListener('submit', onSubmit);
$('post-form').addEventListener('input', onFieldInput);
$('post-form').addEventListener('change', onFieldInput);
document.querySelectorAll('input[name="entry"]').forEach(function (r) { r.addEventListener('change', syncPrice); });
$('login-phone-form').addEventListener('submit', onSendCode);
$('login-code-form').addEventListener('submit', onVerify);
['scan-cam', 'scan-pick'].forEach(function (id) {
  $(id).addEventListener('change', function () { var f = this.files && this.files[0]; this.value = ''; if (f) scanPhoto(f); });
});
window.addEventListener('popstate', function () { route(true); });
document.addEventListener('visibilitychange', function () { if (document.visibilityState === 'visible' && built && state.route && state.route.n !== 'post') loadEvents(true); });
setInterval(function () { if (document.visibilityState === 'visible' && built && state.route && state.route.n !== 'post') loadEvents(true); }, 60000);

state.route = currentRoute();
init();
})();
