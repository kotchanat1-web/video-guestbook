// ที่เก็บข้อมูลในเครื่อง (IndexedDB)
// คลิปถูกเขียนลงเครื่องเป็นก้อนระหว่างอัด ถ้าแอปปิดกลางคันจะเสียแค่ไม่กี่วินาทีท้าย

const DB_NAME = 'wedding-guestbook';
export const EMPTY_CLIP = 20_000; // เล็กกว่านี้มีแค่หัวไฟล์ ไม่มีภาพ เปิดไม่ได้
const OPEN_TIMEOUT = 8_000;
const TX_TIMEOUT = 20_000;
let dbPromise;
let current = null;

// ทิ้งการเชื่อมต่อที่เสีย ครั้งถัดไปจะเปิดใหม่ (Safari ทำการเชื่อมต่อหลุดหรือค้างได้)
function forget(db) {
  if (current !== db) return;
  current = null;
  dbPromise = undefined;
  try { db.close(); } catch { /* ปิดไปแล้ว */ }
}

function open() {
  if (dbPromise) return dbPromise;
  const attempt = new Promise((resolve, reject) => {
    let settled = false;
    const drop = () => { if (dbPromise === attempt) dbPromise = undefined; };
    // Safari บางรุ่นเปิดฐานข้อมูลแล้วค้างไม่ตอบ ให้เลิกรอแล้วลองใหม่ครั้งหน้า
    const timer = setTimeout(() => {
      settled = true;
      drop();
      reject(new Error('ที่เก็บข้อมูลในเครื่องไม่ตอบ'));
    }, OPEN_TIMEOUT);
    const req = indexedDB.open(DB_NAME, 1);
    req.onupgradeneeded = () => {
      const db = req.result;
      db.createObjectStore('kv');
      db.createObjectStore('clips', { keyPath: 'id', autoIncrement: true });
      db.createObjectStore('chunks', { keyPath: ['clipId', 'seq'] });
    };
    req.onsuccess = () => {
      const db = req.result;
      if (settled) { db.close(); return; }
      settled = true;
      clearTimeout(timer);
      current = db;
      // iPadOS อาจปิดการเชื่อมต่อเองเมื่อแอปอยู่เบื้องหลัง ให้เปิดใหม่ครั้งถัดไป
      db.onclose = () => forget(db);
      resolve(db);
    };
    req.onerror = () => {
      if (settled) return;
      settled = true;
      clearTimeout(timer);
      drop();
      reject(req.error);
    };
  });
  dbPromise = attempt;
  return attempt;
}

const BROKEN = ['InvalidStateError', 'UnknownError'];

async function run(stores, mode, work, again = true) {
  const db = await open();
  let tx;
  try {
    tx = db.transaction(stores, mode);
  } catch (error) {
    forget(db);
    if (again && BROKEN.includes(error.name)) return run(stores, mode, work, false); // เปิดใหม่แล้วลองอีกครั้ง
    throw error;
  }
  return new Promise((resolve, reject) => {
    const timer = setTimeout(() => {
      try { tx.abort(); } catch { /* จบไปแล้ว */ }
      forget(db);
      reject(new Error('ที่เก็บข้อมูลในเครื่องไม่ตอบ'));
    }, TX_TIMEOUT);
    const finish = (settle, value) => { clearTimeout(timer); settle(value); };
    let req;
    try {
      req = work(tx);
    } catch (error) {
      forget(db);
      finish(reject, error);
      return;
    }
    tx.oncomplete = () => finish(resolve, req?.result);
    tx.onerror = () => {
      if (BROKEN.includes(tx.error?.name)) forget(db);
      finish(reject, tx.error);
    };
    tx.onabort = () => finish(reject, tx.error ?? new Error('บันทึกข้อมูลไม่สำเร็จ'));
  });
}

// รหัสสุ่มของคลิป ใช้เป็นชื่อในการส่งขึ้น Drive และในลิงก์ QR (96 บิต เดาไม่ได้ และสั้นพอให้ QR ไม่แน่น)
export function newUid() {
  const bytes = crypto.getRandomValues(new Uint8Array(12));
  return btoa(String.fromCharCode(...bytes)).replace(/\+/g, '-').replace(/\//g, '_');
}

const chunkRange =(clipId) => IDBKeyRange.bound([clipId, 0], [clipId, Infinity]);

export const getValue = (key) => run('kv', 'readonly', (tx) => tx.objectStore('kv').get(key));
export const setValue = (key, value) => run('kv', 'readwrite', (tx) => tx.objectStore('kv').put(value, key));
export const deleteValue = (key) => run('kv', 'readwrite', (tx) => tx.objectStore('kv').delete(key));

export const createClip = (clip) => run('clips', 'readwrite', (tx) => tx.objectStore('clips').add(clip));
export const listClips = () => run('clips', 'readonly', (tx) => tx.objectStore('clips').getAll());

export const updateClip = (id, changes) => run('clips', 'readwrite', (tx) => {
  const store = tx.objectStore('clips');
  const req = store.get(id);
  req.onsuccess = () => { if (req.result) store.put({ ...req.result, ...changes }); };
});

export const addChunk = (clipId, seq, data) =>
  run('chunks', 'readwrite', (tx) => tx.objectStore('chunks').put({ clipId, seq, data }));

export const deleteClip = (id) => run(['clips', 'chunks'], 'readwrite', (tx) => {
  tx.objectStore('clips').delete(id);
  tx.objectStore('chunks').delete(chunkRange(id));
});

export async function readClip(clip) {
  const chunks = await run('chunks', 'readonly', (tx) => tx.objectStore('chunks').getAll(chunkRange(clip.id)));
  return new Blob(chunks.map((c) => c.data), { type: clip.type });
}

// เก็บกวาดคลิปที่ค้างสถานะ "กำลังอัด" จากการที่แอปปิดกลางคัน
export async function recoverClips() {
  let recovered = 0;
  for (const clip of await listClips()) {
    if (clip.status !== 'recording') continue;
    const blob = await readClip(clip);
    // ไฟล์จากกล้องมือถือที่คัดลอกมาไม่ครบ เปิดไม่ได้ ต้นฉบับยังอยู่ในมือถือ
    if (clip.imported || blob.size < EMPTY_CLIP) {
      await deleteClip(clip.id);
    } else {
      await updateClip(clip.id, { status: 'recovered', size: blob.size });
      recovered += 1;
    }
  }
  return recovered;
}
