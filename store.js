// Data layer. Uses Firebase (Firestore + anonymous sign-in) when firebase-config.js
// has a config, otherwise a local demo store in this browser's localStorage.
//
// Firestore layout:  crews/{crewCode}/missions/{missionId}
//   { title, note, icon, hearts, lat, lng, place, from, status: 'open'|'done',
//     createdAt (ms), doneAt (ms), doneBy }

const FB_VERSION = '13.4.0';

export async function createStore(crew) {
  const cfg = window.FIREBASE_CONFIG;
  if (cfg && cfg.apiKey) return firebaseStore(cfg, crew);
  return localStore(crew);
}

async function firebaseStore(cfg, crew) {
  const base = `https://www.gstatic.com/firebasejs/${FB_VERSION}/`;
  const [{ initializeApp }, { getAuth, signInAnonymously }, fs] = await Promise.all([
    import(base + 'firebase-app.js'),
    import(base + 'firebase-auth.js'),
    import(base + 'firebase-firestore.js'),
  ]);
  const app = initializeApp(cfg);
  await signInAnonymously(getAuth(app));
  const db = fs.getFirestore(app);
  const col = fs.collection(db, 'crews', crew, 'missions');
  const pcol = fs.collection(db, 'crews', crew, 'places');
  const local = localPlaces(crew);
  return {
    mode: 'firebase',
    subscribe(cb, onErr) {
      return fs.onSnapshot(
        fs.query(col, fs.orderBy('createdAt', 'desc')),
        snap => cb(snap.docs.map(d => ({ id: d.id, ...d.data() }))),
        onErr
      );
    },
    add: async m => (await fs.addDoc(col, { ...m, createdAt: Date.now() })).id,
    update: (id, patch) => fs.updateDoc(fs.doc(col, id), patch),
    remove: id => fs.deleteDoc(fs.doc(col, id)),
    // Saved places are shared by the crew. If the Firestore rules don't allow
    // them yet, fall back to keeping them on this phone only.
    placesShared: true,
    subscribePlaces(cb) {
      const api = this;
      return fs.onSnapshot(pcol,
        snap => cb(snap.docs.map(d => ({ id: d.id, ...d.data() }))),
        () => { api.placesShared = false; api.addPlace = local.addPlace; api.updatePlace = local.updatePlace; api.removePlace = local.removePlace; local.subscribePlaces(cb); });
    },
    addPlace: async p => (await fs.addDoc(pcol, { ...p, createdAt: Date.now() })).id,
    updatePlace: (id, patch) => fs.updateDoc(fs.doc(pcol, id), patch),
    removePlace: id => fs.deleteDoc(fs.doc(pcol, id)),
  };
}

function localPlaces(crew) {
  const key = 'sidemissions.places.' + crew, subs = new Set();
  const read = () => { try { return JSON.parse(localStorage.getItem(key)) || []; } catch { return []; } };
  const write = l => { try { localStorage.setItem(key, JSON.stringify(l)); } catch {} subs.forEach(cb => cb(l)); };
  return {
    subscribePlaces(cb) { subs.add(cb); setTimeout(() => cb(read())); },
    async addPlace(p) { const id = Math.random().toString(36).slice(2, 10); write(read().concat({ ...p, id, createdAt: Date.now() })); return id; },
    async updatePlace(id, patch) { write(read().map(p => p.id === id ? { ...p, ...patch } : p)); },
    async removePlace(id) { write(read().filter(p => p.id !== id)); },
  };
}

function localStore(crew) {
  const key = 'sidemissions.local.' + crew;
  const subs = new Set();
  const read = () => { try { return JSON.parse(localStorage.getItem(key)) || []; } catch { return []; } };
  const write = list => {
    try { localStorage.setItem(key, JSON.stringify(list)); } catch {}
    emit();
  };
  const emit = () => {
    const list = read().sort((a, b) => b.createdAt - a.createdAt);
    subs.forEach(cb => cb(list));
  };
  window.addEventListener('storage', e => { if (e.key === key) emit(); });
  return {
    ...localPlaces(crew),
    placesShared: false,
    mode: 'local',
    subscribe(cb) { subs.add(cb); setTimeout(() => cb(read().sort((a, b) => b.createdAt - a.createdAt))); return () => subs.delete(cb); },
    async add(m) { const list = read(), id = Math.random().toString(36).slice(2, 10); list.push({ ...m, id, createdAt: Date.now() }); write(list); return id; },
    async update(id, patch) { write(read().map(m => m.id === id ? { ...m, ...patch } : m)); },
    async remove(id) { write(read().filter(m => m.id !== id)); },
    isEmpty: () => read().length === 0,
  };
}
