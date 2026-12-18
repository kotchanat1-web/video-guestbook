// สำรองคลิปขึ้น Google Drive ผ่านสคริปต์ของเจ้าของงาน (cloud/Code.gs)
// ส่งทีละก้อนและต่อจากจุดเดิมได้ คลิปใน iPad ไม่ถูกแตะต้อง
import { listClips, readClip, updateClip, newUid } from './db.js';
import { wait } from './media.js';

const PART = 4 * 1024 * 1024; // Drive บังคับให้เป็นจำนวนเท่าของ 256 KB
const RETRY_MIN = 5_000;
const RETRY_MAX = 120_000;
const SCRIPT_URL = /^https:\/\/script\.google\.com\/(a\/macros\/[\w.-]+|macros)\/s\/[\w-]+\/exec$/;

// uid: คลิปที่กำลังส่ง, sent: คลิปที่ส่งครบในรอบนี้, share: ให้ Drive เปิดลิงก์ให้แขกโหลด
export const cloud = { state: 'off', progress: 0, error: '', uid: '', sent: new Set(), share: false };

let config = null;   // { url, key } เมื่อเชื่อมต่อแล้ว
let nameOf = null;
let notify = () => {};
let running = false;
let again = false;
let wake = () => {};
let mayRun = () => true;  // แอปบอกว่าตอนนี้ส่งได้ไหม (โหมดตู้: ส่งเฉพาะตอนว่าง)
let resume = () => {};

export function setupCloud(options) {
  nameOf = options.nameOf;
  notify = options.onChange;
  mayRun = options.mayRun ?? mayRun;
  window.addEventListener('online', syncNow);
}

export function connectCloud(next) {
  config = next;
  set('off', '');
  if (config) syncNow();
}

// ปลุกคิวที่พักรอช่วงว่างอยู่ ให้เช็กอีกรอบทันที
export function resumeCloud() {
  resume();
}

// พักไว้จนกว่าแอปจะว่าง ส่งต่อจากจุดเดิมได้ Drive จำส่วนที่รับแล้วไว้
async function waitTurn() {
  while (config && !mayRun()) {
    if (cloud.state !== 'paused') set('paused');
    await Promise.race([wait(30_000), new Promise((resolve) => { resume = resolve; })]);
  }
}

function set(state, error = cloud.error) {
  cloud.state = state;
  cloud.error = error;
  notify();
}

async function call(target, body) {
  let response;
  try {
    // text/plain ทำให้เบราว์เซอร์ส่งตรงได้โดยไม่ต้องถามสิทธิ์ก่อน ซึ่ง Apps Script ไม่รองรับ
    response = await fetch(target.url, {
      method: 'POST',
      headers: { 'Content-Type': 'text/plain;charset=utf-8' },
      body: JSON.stringify({ key: target.key, ...body }),
      credentials: 'omit',
      signal: AbortSignal.timeout(120_000),
    });
  } catch {
    throw new Error('ต่อ Google Drive ไม่ได้ เช็กเน็ต หรือการ Deploy ต้องเลือก Anyone');
  }
  const result = await response.json().catch(() => null);
  if (!result) throw new Error('ลิงก์ไม่ตอบแบบที่ควร เช็กว่า Deploy เป็น Web app และเลือก Anyone');
  if (result.ok) return result;
  if (result.error === 'bad-key') throw new Error('รหัสเชื่อมต่อไม่ถูกต้อง');
  if (result.error === 'restart') return { restart: true };
  throw new Error(`Google Drive แจ้งว่า ${result.error}`);
}

// ลิงก์ที่แขกเปิดจาก QR ใช้ได้ก่อนส่งเสร็จ หน้านั้นจะบอกให้รอ
export const shareLink = (uid) => (config ? `${config.url}?v=${encodeURIComponent(uid)}` : '');

export async function testCloud(url, key) {
  const local = location.hostname === 'localhost' && url.startsWith('http://localhost:');
  if (!SCRIPT_URL.test(url) && !local) throw new Error('ลิงก์ต้องขึ้นต้นด้วย https://script.google.com และลงท้ายด้วย /exec');
  if (!key) throw new Error('ยังไม่ได้ใส่รหัสเชื่อมต่อ');
  return call({ url, key }, { action: 'ping' });
}

const toBase64 = (blob) => new Promise((resolve, reject) => {
  const reader = new FileReader();
  reader.onload = () => resolve(reader.result.slice(reader.result.indexOf(',') + 1));
  reader.onerror = () => reject(reader.error);
  reader.readAsDataURL(blob);
});

async function upload(target, clip) {
  let { uid } = clip;
  if (!uid) {
    uid = newUid(); // คลิปรุ่นเก่าที่ยังไม่มีรหัส เก็บก่อนส่ง เพื่อให้เปิดแอปใหม่แล้วส่งต่อไฟล์เดิม ไม่เกิดไฟล์ซ้ำ
    await updateClip(clip.id, { uid });
  }
  const blob = await readClip(clip);
  if (blob.size === 0) throw new Error('อ่านคลิปจาก iPad ไม่ได้');
  const info = { uid, size: blob.size, share: cloud.share };
  cloud.uid = uid;
  cloud.size = blob.size;
  const start = () => call(target, { action: 'start', ...info, name: nameOf(clip), type: clip.type });

  let status = await start();
  while (!status.done) {
    if (!mayRun()) {
      await waitTurn();
      set('sending');
    }
    if (config !== target) return;
    cloud.progress = status.offset / blob.size;
    notify();
    const data = await toBase64(blob.slice(status.offset, status.offset + PART));
    const next = await call(target, { action: 'part', ...info, offset: status.offset, data });
    if (next.restart) throw new Error('Drive ให้เริ่มส่งคลิปนี้ใหม่');
    if (!next.done && next.offset <= status.offset) throw new Error('Drive ยังไม่รับข้อมูล');
    status = next;
  }
  await updateClip(clip.id, { uploaded: true });
  cloud.sent.add(uid);
}

// เรียกซ้ำได้เสมอ: ถ้ากำลังส่งอยู่จะวนดูคิวอีกรอบ ถ้ากำลังรอลองใหม่จะลองทันที
export async function syncNow() {
  if (!config) return;
  if (running) {
    again = true;
    wake();
    return;
  }
  running = true;
  let delay = RETRY_MIN;
  let failedId = null; // คลิปที่เพิ่งส่งไม่ผ่านไปต่อท้ายคิว ไม่ให้ขวางคลิปอื่น
  try {
    while (config) {
      again = false;
      const target = config;
      let clip;
      try {
        // คลิปล่าสุดก่อน เพราะเจ้าของคลิปอาจยังยืนสแกน QR อยู่
        const queue = (await listClips()).filter((c) => c.status !== 'recording' && !c.uploaded).reverse();
        clip = queue.find((c) => c.id !== failedId) ?? queue[0];
        if (!clip) {
          cloud.uid = '';
          set('done', '');
          if (again) continue;
          break;
        }
        if (!mayRun()) {
          await waitTurn();
          continue; // ดูคิวใหม่ ระหว่างพักอาจมีคลิปเพิ่ม
        }
        cloud.progress = 0;
        set('sending');
        await upload(target, clip);
        delay = RETRY_MIN;
        cloud.error = '';
      } catch (error) {
        if (config !== target) continue;
        failedId = clip?.id ?? null;
        set('waiting', error.message || String(error));
        await Promise.race([wait(delay), new Promise((resolve) => { wake = resolve; })]);
        delay = Math.min(delay * 2, RETRY_MAX);
      }
    }
  } finally {
    running = false;
  }
}
