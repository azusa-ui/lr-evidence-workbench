// Local persistence in IndexedDB, with a localStorage fallback. Nothing leaves the browser.
const DB = 'lr-evidence-workbench';
const STORE = 'state';
const KEY = 'main';
const LS_KEY = 'lr-evidence-workbench-state';

export const emptyState = () => ({ version: 1, lang: 'en', papers: [], claims: [], searches: [], selectedPaperId: null });

function openDb() {
  return new Promise((resolve, reject) => {
    if (!('indexedDB' in globalThis)) return reject(new Error('no indexedDB'));
    const req = indexedDB.open(DB, 1);
    req.onupgradeneeded = () => req.result.createObjectStore(STORE);
    req.onsuccess = () => resolve(req.result);
    req.onerror = () => reject(req.error);
  });
}

export async function loadState() {
  try {
    const db = await openDb();
    const v = await new Promise((resolve, reject) => {
      const r = db.transaction(STORE).objectStore(STORE).get(KEY);
      r.onsuccess = () => resolve(r.result);
      r.onerror = () => reject(r.error);
    });
    if (v) return { ...emptyState(), ...v };
  } catch (e) {
    try {
      const raw = localStorage.getItem(LS_KEY);
      if (raw) return { ...emptyState(), ...JSON.parse(raw) };
    } catch (_) { /* ignore */ }
  }
  return emptyState();
}

export async function saveState(state) {
  const plain = JSON.parse(JSON.stringify(state));
  try {
    const db = await openDb();
    await new Promise((resolve, reject) => {
      const tx = db.transaction(STORE, 'readwrite');
      tx.objectStore(STORE).put(plain, KEY);
      tx.oncomplete = resolve;
      tx.onerror = () => reject(tx.error);
    });
  } catch (e) {
    try { localStorage.setItem(LS_KEY, JSON.stringify(plain)); } catch (_) { /* ignore */ }
  }
}
