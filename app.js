import { createStore } from './store.js';
import { progress, leaderboard, unlockAudio, playNewMission, playComplete } from './rewards.js';

const $ = s => document.querySelector(s);
const esc = s => String(s ?? '').replace(/[&<>"']/g, c => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));
const PROFILE_KEY = 'sidemissions.profile';
const DEFAULT_CENTER = [51.5074, -0.1278]; // London until we know where you are

const ICONS = {
  coffee: '<path d="M5 8h11v6a5 5 0 0 1-5 5h-1a5 5 0 0 1-5-5z"/><path d="M16 10h2a2.5 2.5 0 0 1 0 5h-2"/><path d="M8 3v2.5M12 3v2.5"/>',
  shirt: '<path d="M8 3 3 6l2 4 2-1v11h10V9l2 1 2-4-5-3a4 4 0 0 1-8 0z"/>',
  home: '<path d="M3 11 12 3l9 8"/><path d="M5 10v10h14V10"/><path d="M10 20v-6h4v6"/>',
  cart: '<path d="M3 4h2l2.5 11h10L20 8H6.5"/><circle cx="9" cy="20" r="1"/><circle cx="17" cy="20" r="1"/>',
  flower: '<circle cx="12" cy="5.5" r="2.5"/><circle cx="8.5" cy="9" r="2.5"/><circle cx="15.5" cy="9" r="2.5"/><path d="M12 12v9M12 17c-2-2-4-2-5-1M12 16c2-2 4-2 5-1"/>',
  food: '<path d="M7 2v8M5 2v5a2 2 0 0 0 4 0V2M7 10v12M17 2c-2 2-2 7 0 9v11"/>',
  gift: '<path d="M4 10h16v4H4zM5 14h14v7H5zM12 10v11"/><path d="M12 10C10 6 7 6 7 8s3 2 5 2M12 10c2-4 5-4 5-2s-3 2-5 2"/>',
  car: '<path d="M3 16v-4l2-5h14l2 5v4z"/><path d="M4 16v3h3v-3M17 16v3h3v-3"/><path d="M7 12.5h.01M17 12.5h.01"/>',
  star: '<path d="m12 3 2.7 5.6 6.1.8-4.5 4.2 1.1 6.1L12 16.8 6.6 19.7l1.1-6.1-4.5-4.2 6.1-.8z"/>',
};
const HEART = '<path d="M12 21s-7.5-4.6-9.6-9.2A5.2 5.2 0 0 1 12 6.2a5.2 5.2 0 0 1 9.6 5.6C19.5 16.4 12 21 12 21z"/>';
const PINI = '<svg viewBox="0 0 24 24"><path d="M12 21s-7-6.5-7-12a7 7 0 0 1 14 0c0 5.5-7 12-7 12z"/><circle cx="12" cy="9" r="2.5"/></svg>';

const SKIN_KEY = 'sidemissions.skin';
function applySkin(id) {
  if (!id || id === 'dusk') delete document.documentElement.dataset.skin; else document.documentElement.dataset.skin = id;
  try { localStorage.setItem(SKIN_KEY, id || 'dusk'); } catch {}
}
try { applySkin(localStorage.getItem(SKIN_KEY)); } catch {}
document.addEventListener('pointerdown', unlockAudio, { capture: true });

let profile = loadProfile();
let places = [];
let store, missions = [], seen = null, tab = 'open', selected = null;
let map, markers = new Map(), meMarker = null, myPos = null;

/* ---------- profile / setup ---------- */
function loadProfile() { try { return JSON.parse(localStorage.getItem(PROFILE_KEY)); } catch { return null; } }
function saveProfile(p) { profile = p; try { localStorage.setItem(PROFILE_KEY, JSON.stringify(p)); } catch {} }
function newCode() {
  const a = 'ABCDEFGHJKLMNPQRSTUVWXYZ23456789', r = crypto.getRandomValues(new Uint8Array(8));
  return Array.from(r, n => a[n % a.length]).join('');
}
const cleanCode = s => String(s || '').toUpperCase().replace(/[^A-Z0-9]/g, '');

function showSetup() {
  $('#setup').hidden = false; $('#app').hidden = true;
  const inviteCrew = cleanCode(new URLSearchParams(location.search).get('crew'));
  if (inviteCrew) $('#setupCrew').value = inviteCrew;
  $('#setupForm').onsubmit = e => {
    e.preventDefault();
    const name = $('#setupName').value.trim();
    const crew = cleanCode($('#setupCrew').value) || newCode();
    if (!name) return;
    if (crew.length < 6) { $('#setupCrew').setCustomValidity('Crew codes are at least 6 letters'); $('#setupCrew').reportValidity(); return; }
    saveProfile({ name, crew });
    history.replaceState(null, '', location.pathname);
    start();
  };
  $('#setupCrew').oninput = () => $('#setupCrew').setCustomValidity('');
}

/* ---------- start ---------- */
async function start() {
  $('#setup').hidden = true; $('#app').hidden = false;
  $('#meBtn').textContent = initial(profile.name);
  initMap();
  try {
    store = await createStore(profile.crew);
  } catch (err) {
    console.error(err);
    $('#list').innerHTML = `<p class="empty">Couldn't connect to Firebase: ${esc(err.message)}</p>`;
    return;
  }
  if (store.mode === 'local') {
    $('#demoBanner').hidden = false;
    if (store.isEmpty()) await seedDemo();
  }
  store.subscribe(onMissions, err => {
    $('#list').innerHTML = `<p class="empty">Couldn't load missions: ${esc(err.message)}</p>`;
  });
  store.subscribePlaces(list => { places = list; renderPlaces(); });
  watchLocation();
  bindUI();
  initPush();
}

const initial = n => (String(n || '?').trim()[0] || '?').toUpperCase();

async function seedDemo() {
  const [la, ln] = myPos || DEFAULT_CENTER;
  const items = [
    { title: 'Bring her coffee', note: "Iced americano please. I'm so sleepy", icon: 'coffee', hearts: 3, lat: la + 0.004, lng: ln + 0.006, place: 'Corner café', from: 'Sam' },
    { title: 'Pick up the dry cleaning', note: 'Pleaseeeeeee', icon: 'shirt', hearts: 5, lat: la - 0.006, lng: ln - 0.004, place: 'High Street', from: 'Sam' },
    { title: 'Build the furniture', note: "This flat isn't going to furnish itself", icon: 'home', hearts: 10, lat: la + 0.001, lng: ln - 0.009, place: 'Home', from: 'Sam' },
  ];
  for (const m of items) await store.add({ ...m, status: 'open' });
}

/* ---------- map ---------- */
function tileLayer() {
  return L.tileLayer('https://tile.openstreetmap.org/{z}/{x}/{y}.png', {
    maxZoom: 19,
    attribution: '&copy; <a href="https://www.openstreetmap.org/copyright">OpenStreetMap</a>',
  });
}
function initMap() {
  if (map) return;
  map = L.map('map', { zoomControl: false }).setView(DEFAULT_CENTER, 14);
  tileLayer().addTo(map);
}
function pinIcon(m, sel) {
  const d = distance(m);
  return L.divIcon({
    className: '', iconSize: [52, 64], iconAnchor: [26, 56],
    html: `<div class="mpin${sel ? ' sel' : ''}">
      <svg class="ring" viewBox="0 0 60 60"><circle cx="30" cy="30" r="26"/></svg>
      <svg class="body" viewBox="0 0 40 50"><path class="b" d="M20 48S4 30 4 18a16 16 0 0 1 32 0c0 12-16 30-16 30z"/><g class="ic" transform="translate(10 8) scale(.83)">${ICONS[m.icon] || ICONS.star}</g></svg>
      <svg class="hb" viewBox="0 0 24 24">${HEART}</svg>
      ${d ? `<b class="md">${d}</b>` : ''}</div>`,
  });
}
function drawMarkers() {
  const open = missions.filter(m => m.status !== 'done' && Number.isFinite(m.lat) && Number.isFinite(m.lng));
  const ids = new Set(open.map(m => m.id));
  for (const [id, mk] of markers) if (!ids.has(id)) { mk.remove(); markers.delete(id); }
  for (const m of open) {
    let mk = markers.get(m.id);
    if (!mk) { mk = L.marker([m.lat, m.lng]).addTo(map).on('click', () => select(m.id, true)); markers.set(m.id, mk); }
    mk.setLatLng([m.lat, m.lng]);
    mk.setIcon(pinIcon(m, m.id === selected));
  }
}
function fitAll() {
  const pts = missions.filter(m => m.status !== 'done' && Number.isFinite(m.lat)).map(m => [m.lat, m.lng]);
  if (myPos) pts.push(myPos);
  const wide = window.innerWidth >= 900;
  if (pts.length > 1) map.fitBounds(pts, { paddingTopLeft: [wide ? 440 : 40, 90], paddingBottomRight: [40, wide ? 40 : window.innerHeight * 0.48], maxZoom: 16 });
  else if (pts.length === 1) map.setView(pts[0], 15);
}

/* ---------- location ---------- */
function watchLocation() {
  if (!navigator.geolocation) return;
  let first = true;
  navigator.geolocation.watchPosition(p => {
    myPos = [p.coords.latitude, p.coords.longitude];
    if (!meMarker) meMarker = L.marker(myPos, { icon: L.divIcon({ className: '', html: '<div class="me-dot"></div>', iconSize: [18, 18] }), zIndexOffset: -100 }).addTo(map);
    else meMarker.setLatLng(myPos);
    if (first) { first = false; fitAll(); }
    render();
  }, () => {}, { enableHighAccuracy: true, maximumAge: 15000 });
}
function distance(m) {
  if (!myPos || !Number.isFinite(m.lat)) return '';
  return fmtMi(distMi(myPos, [m.lat, m.lng]));
}

/* ---------- missions ---------- */
function onMissions(list) {
  const first = seen === null;
  if (!first) {
    const fresh = list.filter(m => !seen.has(m.id) && m.from !== profile.name && m.status !== 'done');
    if (fresh.length) showToast(fresh[0]);
  }
  seen = new Set(list.map(m => m.id));
  missions = list;
  render();
  if (first) fitAll();
}

function cardHTML(m, opts = {}) {
  const mine = m.from === profile.name;
  const isNew = !mine && m.status !== 'done' && Date.now() - m.createdAt < 864e5;
  const d = distance(m);
  const acts = opts.toast ? '' : `<div class="acts">${actions(m, mine)}</div>`;
  return `<article class="card${m.status === 'done' ? ' done' : ''}${m.id === selected ? ' sel' : ''}" data-id="${esc(m.id)}">
    ${isNew || opts.toast ? '<span class="tag">New mission</span>' : ''}
    <header><span class="sq">${esc(initial(m.from))}</span><h3>${esc(m.title)}</h3></header>
    <p class="reward"><span class="plus">+</span><svg viewBox="0 0 24 24">${HEART}</svg><b>${Number(m.hearts) || 1}</b>&nbsp;·&nbsp;${m.status === 'done'
      ? `Completed by ${esc(m.doneBy || 'someone')}`
      : `${esc(mine ? 'You' : m.from)} will appreciate this`}</p>
    ${m.note ? `<p class="note">${esc(m.note)}</p>` : ''}
    ${m.place || d ? `<footer><span class="place">${m.place ? PINI + esc(m.place) : ''}</span>${d && m.status !== 'done' ? `<span class="dist">${d}</span>` : ''}</footer>` : ''}
    ${acts}
  </article>`;
}
function actions(m, mine) {
  if (m.id !== selected) return '';
  const nav = Number.isFinite(m.lat) && m.status !== 'done'
    ? `<a class="btn" target="_blank" rel="noopener" href="https://www.google.com/maps/dir/?api=1&destination=${m.lat},${m.lng}">Directions</a>` : '';
  if (m.status === 'done') return mine ? `<button class="btn" data-act="reopen">Reopen</button><button class="btn ghost" data-act="del">Delete</button>` : '';
  return `${nav}${!mine ? '<button class="btn primary" data-act="done">Mission complete</button>' : ''}${mine ? '<button class="btn" data-act="edit">Edit</button><button class="btn ghost" data-act="del">Cancel mission</button>' : ''}`;
}

function render() {
  const open = missions.filter(m => m.status !== 'done');
  const done = missions.filter(m => m.status === 'done');
  $('#cntOpen').textContent = open.length;
  $('#cntDone').textContent = done.length;
  $('#heartCount').textContent = progress(missions, profile.name).hearts;
  if (!$('#rewardsModal').hidden) renderRewards();
  const show = tab === 'open' ? open : done;
  $('#list').innerHTML = show.length ? show.map(m => cardHTML(m)).join('')
    : `<p class="empty">${tab === 'open' ? 'No active missions. Tap “New mission” to send one.' : 'Nothing completed yet.'}</p>`;
  drawMarkers();
}

function select(id, fromMap) {
  selected = selected === id && !fromMap ? null : id;
  const m = missions.find(x => x.id === id);
  if (m && m.status === 'done' && tab !== 'done') tab = 'done';
  render();
  if (m && selected && Number.isFinite(m.lat)) map.flyTo([m.lat, m.lng], Math.max(map.getZoom(), 15), { duration: .6 });
  const el = document.querySelector(`.card[data-id="${CSS.escape(id)}"]`);
  if (el && fromMap) el.scrollIntoView({ behavior: 'smooth', block: 'nearest' });
}

async function act(id, what, btn) {
  const m = missions.find(x => x.id === id);
  if (!m) return;
  try {
    if (what === 'done') {
      await store.update(id, { status: 'done', doneAt: Date.now(), doneBy: profile.name });
      celebrate(m);
    } else if (what === 'reopen') {
      await store.update(id, { status: 'open', doneAt: null, doneBy: null });
    } else if (what === 'edit') {
      openNew(m);
    } else if (what === 'del') {
      if (btn.dataset.armed !== '1') { btn.dataset.armed = '1'; btn.textContent = 'Tap again to confirm'; return; }
      await store.remove(id); selected = null;
    }
  } catch (err) { alertInline(err); }
}
function alertInline(err) { console.error(err); showToastText(`Something went wrong: ${err.message}`); }

function celebrate(m) {
  const before = progress(missions, profile.name).rank;
  const after = progress(missions.map(x => x.id === m.id ? { ...x, status: 'done', doneBy: profile.name, doneAt: Date.now() } : x), profile.name).rank;
  $('#winRank').hidden = before.name === after.name;
  $('#winRank').textContent = `Rank up: ${after.name}`;
  playComplete();
  $('#winSub').textContent = m.title;
  $('#winHearts').innerHTML = `+${Number(m.hearts) || 1} <svg viewBox="0 0 24 24" style="width:30px;height:30px;fill:currentColor;vertical-align:-3px">${HEART}</svg>`;
  $('#win').hidden = false;
  navigator.vibrate?.([60, 40, 120]);
  setTimeout(() => $('#win').hidden = true, 2600);
}

let toastTimer;
function showToast(m) {
  const t = $('#toast');
  t.innerHTML = cardHTML(m, { toast: true });
  t.hidden = false;
  playNewMission();
  navigator.vibrate?.([80, 60, 80]);
  clearTimeout(toastTimer);
  toastTimer = setTimeout(() => t.hidden = true, 7000);
  t.onclick = () => { t.hidden = true; tab = 'open'; setTab(); select(m.id, true); };
}
function showToastText(s) {
  const t = $('#toast');
  t.innerHTML = `<div class="card"><p class="note">${esc(s)}</p></div>`;
  t.hidden = false; clearTimeout(toastTimer); toastTimer = setTimeout(() => t.hidden = true, 5000);
}

/* ---------- new mission form ---------- */
let pickMap, pickMarker, pick = null, hearts = 3, icon = 'coffee', editing = null;

function openNew(m) {
  m = m && m.id ? m : null;
  editing = m ? m.id : null;
  $('#newForm').reset(); hearts = m ? Number(m.hearts) || 3 : 3; icon = m ? m.icon || 'star' : 'coffee'; pick = null;
  chosenPlace = null; renderPlaces(); updateSaveRow();
  $('#newModal h2').textContent = m ? 'Edit mission' : 'New mission';
  $('#fSend').textContent = m ? 'Save changes' : 'Send mission';
  if (m) { $('#fTitle').value = m.title || ''; $('#fNote').value = m.note || ''; $('#fPlace').value = m.place || ''; }
  $('#hVal').textContent = hearts; $('#fErr').hidden = true; $('#fResults').hidden = true;
  $('#iconPick').innerHTML = Object.entries(ICONS).map(([k, p]) =>
    `<button type="button" data-icon="${k}" aria-label="${k}" class="${k === icon ? 'on' : ''}"><svg viewBox="0 0 24 24">${p}</svg></button>`).join('');
  $('#newModal').hidden = false;
  const c = myPos || map.getCenter();
  if (!pickMap) {
    pickMap = L.map('pickMap', { zoomControl: false, attributionControl: false }).setView(c, 15);
    tileLayer().addTo(pickMap);
    pickMap.on('click', e => { if (chosenPlace) $('#fPlace').value = ''; setPick(e.latlng.lat, e.latlng.lng, null); });
  } else pickMap.setView(c, 15);
  if (pickMarker) { pickMarker.remove(); pickMarker = null; }
  setTimeout(() => {
    pickMap.invalidateSize();
    if (m && Number.isFinite(m.lat) && m.lat !== null) { setPick(m.lat, m.lng, m.place || ' '); $('#fPlace').value = m.place || ''; }
  }, 50);
  $('#fTitle').focus();
}
function setPick(lat, lng, label, placeId) {
  pick = { lat, lng };
  chosenPlace = placeId || null;
  renderPlaces(); updateSaveRow();
  const icn = pickIcon();
  if (!pickMarker) pickMarker = L.marker([lat, lng], { icon: icn }).addTo(pickMap); else pickMarker.setLatLng([lat, lng]).setIcon(icn);
  pickMap.panTo([lat, lng]);
  if (label) $('#fPlace').value = label;
  else if (!$('#fPlace').value) reverseGeocode(lat, lng);
}
function pickIcon() { return pinIcon({ icon, lat: NaN }, true); }
function shortName(r) {
  const a = r.address || {};
  const first = r.name || a.road || a.pedestrian || a.neighbourhood || '';
  const road = a.road && a.road !== first ? a.road : '';
  return [first, road].filter(Boolean).join(', ') || String(r.display_name || '').split(',').slice(0, 2).join(',');
}
async function geocode(q) {
  const c = myPos || (map && [map.getCenter().lat, map.getCenter().lng]);
  const base = `https://nominatim.openstreetmap.org/search?format=jsonv2&addressdetails=1&limit=6&q=${encodeURIComponent(q)}`;
  const get = async u => {
    const r = await fetch(u, { headers: { 'Accept-Language': navigator.language || 'en' } });
    if (!r.ok) throw new Error('Search is busy, try again in a moment');
    return r.json();
  };
  // Look near you first (about 20 miles around), and only search everywhere if nothing is close.
  let res = c ? await get(`${base}&bounded=1&viewbox=${c[1] - .35},${c[0] + .25},${c[1] + .35},${c[0] - .25}`) : [];
  if (!res.length) res = await get(base);
  if (c) res.sort((a, b) => distMi(c, [+a.lat, +a.lon]) - distMi(c, [+b.lat, +b.lon]));
  return res;
}
function distMi(a, b) {
  const R = 3958.8, rad = x => x * Math.PI / 180;
  const dLa = rad(b[0] - a[0]), dLn = rad(b[1] - a[1]);
  const h = Math.sin(dLa / 2) ** 2 + Math.cos(rad(a[0])) * Math.cos(rad(b[0])) * Math.sin(dLn / 2) ** 2;
  return 2 * R * Math.asin(Math.sqrt(h));
}
const fmtMi = mi => mi < 10 ? mi.toFixed(2) + ' mi' : Math.round(mi).toLocaleString() + ' mi';
async function reverseGeocode(lat, lng) {
  try {
    const r = await fetch(`https://nominatim.openstreetmap.org/reverse?format=jsonv2&addressdetails=1&zoom=18&lat=${lat}&lon=${lng}`);
    if (r.ok && !$('#fPlace').value) $('#fPlace').value = shortName(await r.json());
  } catch {}
}
async function runSearch() {
  const q = $('#fSearch').value.trim();
  if (!q) return;
  const ul = $('#fResults');
  ul.hidden = false; ul.innerHTML = '<li>Searching…</li>';
  try {
    const res = await geocode(q);
    if (!res.length) { ul.innerHTML = '<li>No places found. Try another name, or tap the map.</li>'; return; }
    const c = myPos || [map.getCenter().lat, map.getCenter().lng];
    ul.innerHTML = res.map((r, i) => `<li data-i="${i}"><b>${esc(fmtMi(distMi(c, [+r.lat, +r.lon])))}</b> · ${esc(r.display_name)}</li>`).join('');
    ul.onclick = e => {
      const li = e.target.closest('li[data-i]'); if (!li) return;
      const r = res[+li.dataset.i];
      $('#fPlace').value = '';
      setPick(+r.lat, +r.lon, shortName(r));
      pickMap.setView([+r.lat, +r.lon], 16);
      ul.hidden = true;
    };
  } catch (err) { ul.innerHTML = `<li>${esc(err.message)}</li>`; }
}
async function sendMission(e) {
  e.preventDefault();
  const title = $('#fTitle').value.trim();
  if (!title) return;
  const m = {
    title, note: $('#fNote').value.trim(), icon, hearts, from: profile.name, status: 'open',
    place: $('#fPlace').value.trim(),
    lat: pick ? pick.lat : null, lng: pick ? pick.lng : null,
  };
  $('#fSend').disabled = true;
  try {
    if (editing) { const { from, status, ...patch } = m; await store.update(editing, patch); }
    else notifyCrew(await store.add(m));
    $('#newModal').hidden = true;
    tab = 'open'; setTab();
  } catch (err) {
    $('#fErr').textContent = `Couldn't send: ${err.message}`; $('#fErr').hidden = false;
  } finally { $('#fSend').disabled = false; }
}

/* ---------- saved places ---------- */
const HOME_SVG = '<svg viewBox="0 0 24 24">' + ICONS.home + '</svg>';
const PIN_SVG = '<svg viewBox="0 0 24 24"><path d="M12 21s-7-6.5-7-12a7 7 0 0 1 14 0c0 5.5-7 12-7 12z"/><circle cx="12" cy="9" r="2.5"/></svg>';
const isHome = p => /^home$/i.test(String(p.name || '').trim());
const sortedPlaces = () => places.slice().sort((a, b) => (isHome(b) - isHome(a)) || String(a.name).localeCompare(String(b.name)));
let chosenPlace = null;

function renderPlaces() {
  const chips = $('#placeChips');
  if (chips) {
    const list = sortedPlaces();
    chips.innerHTML = list.map(p => `<button type="button" class="chip${isHome(p) ? ' home' : ''}${p.id === chosenPlace ? ' on' : ''}" data-place="${esc(p.id)}">${isHome(p) ? HOME_SVG : PIN_SVG}${esc(p.name)}</button>`).join('') +
      (list.some(isHome) ? '' : '<button type="button" class="chip add" data-sethome="1">+ Set Home</button>');
  }
  const ul = $('#placeList');
  if (ul) ul.innerHTML = places.length ? sortedPlaces().map(p => `<li data-id="${esc(p.id)}"><input value="${esc(p.name)}" maxlength="30" aria-label="Place name"><button class="btn small" data-pact="rename">Save</button><button class="btn small ghost" data-pact="del">Delete</button></li>`).join('')
    : '<li class="empty">No saved places yet.</li>';
  if (!store?.placesShared && ul) ul.insertAdjacentHTML('beforeend', '<li class="empty">Saved on this phone only for now.</li>');
}
function updateSaveRow() {
  $('#savePlaceRow').hidden = !pick;
  $('#savePlaceForm').hidden = true;
  $('#savePlaceBtn').hidden = false;
}

/* ---------- rewards ---------- */
function renderRewards() {
  const p = progress(missions, profile.name);
  $('#rkName').textContent = p.rank.name;
  $('#rkHearts').textContent = p.hearts;
  const lo = p.rank.at, hi = p.next ? p.next.at : p.hearts || 1;
  $('#rkBar').style.width = (p.next ? Math.min(100, (p.hearts - lo) / (hi - lo) * 100) : 100) + '%';
  $('#rkNext').textContent = p.next ? `${p.next.at - p.hearts} more hearts to reach ${p.next.name}` : 'Top rank reached. Legendary.';
  $('#badges').innerHTML = p.badges.map(b => `<div class="badge${b.got ? '' : ' locked'}"><span class="medal">${b.got ? '★' : '?'}</span><span><b>${esc(b.name)}</b><small>${esc(b.how)}</small></span></div>`).join('');
  const cur = document.documentElement.dataset.skin || 'dusk';
  $('#themes').innerHTML = p.themes.map(t => `<button type="button" data-skin="${t.id}" class="${t.id === cur ? 'on' : ''}" ${t.open ? '' : 'disabled'}>
    <span class="sw" style="background:linear-gradient(135deg,${t.sw[0]} 50%,${t.sw[1]} 50%)"></span>${esc(t.name)}${t.open ? '' : ` · ${t.at} ♥`}</button>`).join('');
  const lb = leaderboard(missions);
  $('#board').innerHTML = lb.length ? lb.map(([n, h]) => `<li>${esc(n)}: <b>${h} ♥</b></li>`).join('') : '<li>No missions completed yet.</li>';
}
/* ---------- push notifications ---------- */
const pushUrl = () => window.PUSH_URL || 'https://side-missions-push.elsrharris.workers.dev';
const isIOS = /iP(hone|ad|od)/.test(navigator.userAgent) || (navigator.platform === 'MacIntel' && navigator.maxTouchPoints > 1);
const standalone = () => matchMedia('(display-mode: standalone)').matches || navigator.standalone === true;
let swReg = null;
const unb64u = s => Uint8Array.from(atob(s.replace(/-/g, '+').replace(/_/g, '/') + '==='.slice((s.length + 3) % 4)), c => c.charCodeAt(0));
const post = (path, body) => fetch(pushUrl() + path, { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify(body) });

async function initPush() {
  if ('serviceWorker' in navigator) {
    try { swReg = await navigator.serviceWorker.register('sw.js'); } catch (e) { console.warn('service worker', e); }
  }
  const st = await pushState();
  if (st === 'on') { // keep the server's copy fresh (name changes, new crew)
    const sub = await swReg.pushManager.getSubscription();
    post('/subscribe', { crew: profile.crew, name: profile.name, sub: sub.toJSON() }).catch(() => {});
  }
  $('#alertPill').hidden = !(st === 'off' || st === 'ios-install');
}
async function pushState() {
  if (!pushUrl()) return 'not-ready';
  if (isIOS && !standalone()) return 'ios-install';
  if (!swReg || !('PushManager' in window) || !('Notification' in window)) return 'unsupported';
  if (Notification.permission === 'denied') return 'denied';
  return (await swReg.pushManager.getSubscription()) ? 'on' : 'off';
}
async function renderPushBox() {
  const box = $('#pushBox'), st = await pushState();
  const msg = {
    'not-ready': 'Phone alerts are being set up. Until then, new missions pop up with a sound while the app is open.',
    'ios-install': 'On iPhone, add the app to your Home Screen first: tap the Share button, then “Add to Home Screen”. Open Side Missions from the new icon and come back here.',
    unsupported: "This browser can't show alerts. Try Chrome on Android, or Safari on iPhone after adding the app to your Home Screen.",
    denied: 'Alerts are blocked for this app. Allow notifications for it in your phone’s settings, then come back here.',
    off: 'Get a buzz on this phone whenever a new mission is sent to you.',
    on: 'Alerts are on for this phone.',
  }[st];
  box.innerHTML = `<p class="push-state">${esc(msg)}</p>` +
    (st === 'off' ? '<button class="btn primary wide" id="pushOn">Turn on mission alerts</button>' : '') +
    (st === 'on' ? '<button class="btn ghost wide" id="pushOff">Turn off alerts on this phone</button>' : '');
  $('#alertPill').hidden = !(st === 'off' || st === 'ios-install');
  const on = $('#pushOn'), off = $('#pushOff');
  if (on) on.onclick = async () => {
    on.disabled = true; on.textContent = 'Turning on…';
    try { await enablePush(); } catch (e) { console.error(e); box.insertAdjacentHTML('beforeend', `<p class="err">Couldn't turn on alerts: ${esc(e.message)}</p>`); return; }
    renderPushBox();
  };
  if (off) off.onclick = async () => { off.disabled = true; await disablePush().catch(() => {}); renderPushBox(); };
}
async function enablePush() {
  const perm = await Notification.requestPermission();
  if (perm !== 'granted') return;
  const { publicKey } = await (await fetch(pushUrl() + '/vapid')).json();
  const sub = await swReg.pushManager.subscribe({ userVisibleOnly: true, applicationServerKey: unb64u(publicKey) });
  const r = await post('/subscribe', { crew: profile.crew, name: profile.name, sub: sub.toJSON() });
  if (!r.ok) throw new Error('the alert server said no');
}
async function disablePush() {
  const sub = swReg && await swReg.pushManager.getSubscription();
  if (!sub) return;
  await post('/unsubscribe', { crew: profile.crew, endpoint: sub.endpoint }).catch(() => {});
  await sub.unsubscribe();
}
function notifyCrew(missionId) {
  if (store.mode !== 'firebase' || !pushUrl() || !missionId) return;
  post('/notify', { crew: profile.crew, missionId }).catch(() => {});
}

/* ---------- UI wiring ---------- */
function setTab() { document.querySelectorAll('.tab').forEach(b => b.classList.toggle('on', b.dataset.tab === tab)); render(); }

function bindUI() {
  document.querySelectorAll('.tab').forEach(b => b.onclick = () => { tab = b.dataset.tab; selected = null; setTab(); });
  $('#list').onclick = e => {
    const btn = e.target.closest('[data-act]');
    const card = e.target.closest('.card');
    if (btn) { e.stopPropagation(); act(card.dataset.id, btn.dataset.act, btn); return; }
    if (e.target.closest('a')) return;
    if (card) select(card.dataset.id);
  };
  $('#newBtn').onclick = openNew;
  $('#alertPill').onclick = () => $('#meBtn').click();
  $('#heartsBtn').onclick = () => { renderRewards(); $('#rewardsModal').hidden = false; };
  $('#themes').onclick = e => {
    const b = e.target.closest('[data-skin]'); if (!b || b.disabled) return;
    applySkin(b.dataset.skin); renderRewards();
  };
  $('#locBtn').onclick = () => myPos ? map.flyTo(myPos, 16, { duration: .6 }) : fitAll();
  document.querySelectorAll('[data-close]').forEach(b => b.onclick = () => b.closest('.modal').hidden = true);
  document.querySelectorAll('.modal').forEach(md => md.addEventListener('click', e => { if (e.target === md) md.hidden = true; }));
  $('#win').onclick = () => $('#win').hidden = true;

  $('#iconPick').onclick = e => {
    const b = e.target.closest('[data-icon]'); if (!b) return;
    icon = b.dataset.icon;
    document.querySelectorAll('#iconPick button').forEach(x => x.classList.toggle('on', x === b));
    if (pickMarker) pickMarker.setIcon(pickIcon());
  };
  $('#hMinus').onclick = () => { hearts = Math.max(1, hearts - 1); $('#hVal').textContent = hearts; };
  $('#hPlus').onclick = () => { hearts = Math.min(99, hearts + 1); $('#hVal').textContent = hearts; };
  $('#fFind').onclick = runSearch;
  $('#fSearch').onkeydown = e => { if (e.key === 'Enter') { e.preventDefault(); runSearch(); } };
  $('#fClear').onclick = () => { pick = null; chosenPlace = null; $('#fPlace').value = ''; if (pickMarker) { pickMarker.remove(); pickMarker = null; } renderPlaces(); updateSaveRow(); };
  $('#placeChips').onclick = e => {
    const c = e.target.closest('[data-place]');
    if (c) {
      const p = places.find(x => x.id === c.dataset.place); if (!p) return;
      $('#fPlace').value = p.name;
      setPick(p.lat, p.lng, p.name, p.id);
      pickMap.setView([p.lat, p.lng], 16);
      return;
    }
    if (e.target.closest('[data-sethome]')) {
      if (pick) { $('#savePlaceBtn').click(); $('#spName').value = 'Home'; }
      else { $('#fErr').textContent = 'Search for your home or tap it on the map first, then tap “Set Home” again.'; $('#fErr').hidden = false; $('#fSearch').focus(); }
    }
  };
  $('#savePlaceBtn').onclick = () => {
    $('#savePlaceBtn').hidden = true; $('#savePlaceForm').hidden = false;
    $('#spName').value = $('#fPlace').value.trim().slice(0, 30); $('#spName').focus();
  };
  $('#spName').onkeydown = e => { if (e.key === 'Enter') { e.preventDefault(); $('#spSave').click(); } };
  $('#spSave').onclick = async () => {
    const name = $('#spName').value.trim();
    if (!name || !pick) return;
    $('#fErr').hidden = true;
    try {
      const existing = places.find(p => p.name.trim().toLowerCase() === name.toLowerCase());
      let id;
      if (existing) { await store.updatePlace(existing.id, { lat: pick.lat, lng: pick.lng }); id = existing.id; }
      else id = await store.addPlace({ name, lat: pick.lat, lng: pick.lng, by: profile.name });
      chosenPlace = id;
      if (!$('#fPlace').value.trim()) $('#fPlace').value = name;
      updateSaveRow(); $('#savePlaceBtn').textContent = '✓ Saved'; setTimeout(() => $('#savePlaceBtn').textContent = '☆ Save this place', 2000);
      renderPlaces();
    } catch (err) { $('#fErr').textContent = `Couldn't save the place: ${err.message}`; $('#fErr').hidden = false; }
  };
  $('#placeList').onclick = async e => {
    const b = e.target.closest('[data-pact]'); if (!b) return;
    const li = b.closest('li'), id = li.dataset.id;
    if (b.dataset.pact === 'rename') {
      const n = li.querySelector('input').value.trim(); if (!n) return;
      await store.updatePlace(id, { name: n.slice(0, 30) }); b.textContent = '✓';
    } else {
      if (b.dataset.armed !== '1') { b.dataset.armed = '1'; b.textContent = 'Sure?'; return; }
      await store.removePlace(id);
    }
  };
  $('#newForm').onsubmit = sendMission;

  $('#meBtn').onclick = () => {
    $('#crewCode').textContent = profile.crew;
    $('#meName').value = profile.name;
    renderPushBox();
    $('#meModal').hidden = false;
  };
  $('#copyInvite').onclick = async () => {
    const url = `${location.origin}${location.pathname}?crew=${profile.crew}`;
    try { await navigator.clipboard.writeText(url); $('#copyInvite').textContent = 'Copied!'; }
    catch { $('#copyInvite').textContent = url; }
    setTimeout(() => $('#copyInvite').textContent = 'Copy invite link', 2500);
  };
  $('#saveName').onclick = () => {
    const n = $('#meName').value.trim(); if (!n) return;
    saveProfile({ ...profile, name: n }); $('#meBtn').textContent = initial(n); $('#meModal').hidden = true; render(); initPush();
  };
  $('#leaveCrew').onclick = e => {
    const b = e.currentTarget;
    if (b.dataset.armed !== '1') { b.dataset.armed = '1'; b.textContent = 'Tap again to leave (missions stay in the crew)'; return; }
    disablePush().catch(() => {}).finally(() => { localStorage.removeItem(PROFILE_KEY); location.reload(); });
  };
}

/* ---------- stay up to date ----------
   A Home Screen app can stay open in the background for days, running old code.
   When it comes back to the front, check whether the app has changed and reload if so. */
const appHash = async () => {
  try { const t = await (await fetch('app.js', { cache: 'no-store' })).text(); return t.length + ':' + t.slice(-200); } catch { return null; }
};
let loadedHash = null, hiddenAt = 0;
appHash().then(h => loadedHash = h);
document.addEventListener('visibilitychange', async () => {
  if (document.hidden) { hiddenAt = Date.now(); return; }
  if (Date.now() - hiddenAt < 30e3 || !loadedHash) return;
  const h = await appHash();
  if (h && h !== loadedHash && $('#newModal').hidden) location.reload();
});

if (profile && profile.name && profile.crew) start(); else showSetup();
