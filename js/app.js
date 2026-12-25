import * as db from './db.js';
import { HookSwitch } from './hook.js';
import { cloud, setupCloud, connectCloud, testCloud, syncNow, shareLink, resumeCloud } from './cloud.js';
import { qrSvg } from './qr.js';
import {
  media, unlockAudio, beep, wait, openStream, closeStream, streamIsLive,
  refreshMics, micLevel, meterLive, startRecording, saveVideoFile, isExternalMic, IS_IPAD, bytesPerMinute,
} from './media.js';

const $ = (id) => document.getElementById(id);
const setText = (id, text) => { $(id).textContent = text; };

// ข้อความที่ต่างกันตามอุปกรณ์ ใช้กับ data-word ใน index.html
const WORDS = {
  phone: {
    invite: 'ยกหูเพื่อฝากคำอวยพร',
    start: 'หรือแตะตรงนี้เพื่อเริ่ม',
    listen: 'ฟังจากหูโทรศัพท์ได้เลย',
    ready: 'มองกล้องแล้วเตรียมพูด',
    finish: 'พูดจบแล้ววางหูได้เลย',
    putBack: 'วางหูกลับที่เดิมได้เลย',
    micTitle: 'ไมค์หูโทรศัพท์',
    micHelp: 'พูดใส่หูแล้วแถบต้องขยับ ถ้าขยับตอนพูดใส่ iPad แทน ให้เลือกไมค์ใหม่',
    micLost: 'ทีมงาน: ไมค์หูโทรศัพท์หลุด กรุณาเช็กสาย',
    hookTitle: 'สวิตช์ยกหู',
    hookNone: 'ยังไม่ได้ตั้ง ระหว่างนี้ใช้ปุ่มแตะบนจอได้',
    hookLearn: 'วางหูให้เข้าที่ แล้วยกขึ้น 1 ครั้ง',
    hookUp: 'ตอนนี้: ยกหูอยู่',
    hookDown: 'ตอนนี้: วางหูอยู่ ลองยกดูว่าข้อความเปลี่ยน',
    greetingTip: 'เสียงจะออกที่หูโทรศัพท์',
  },
  mic: {
    invite: 'กดเพื่ออัดเสียง',
    start: 'แตะหัวใจเพื่อเริ่ม',
    listen: 'บ่าวสาวมีอะไรจะบอก',
    ready: 'หยิบไมค์ มองกล้อง แล้วเตรียมพูด',
    finish: 'ถือไมค์ใกล้ปาก พูดจบแล้วแตะปุ่มด้านบน',
    putBack: 'วางไมค์กลับที่เดิมได้เลย',
    micTitle: 'ไมค์',
    micHelp: 'พูดใส่ไมค์แล้วแถบต้องขยับ ถ้าขยับตอนพูดใส่ iPad แทน ให้เลือกไมค์ใหม่',
    micLost: 'ทีมงาน: ไมค์หลุด กรุณาเช็กสาย',
    hookTitle: 'สวิตช์ที่แท่นวางไมค์ (ไม่มีก็ได้)',
    hookNone: 'ไม่ได้ใช้ แขกแตะจอเพื่อเริ่มและจบ',
    hookLearn: 'วางไมค์บนแท่น แล้วยกขึ้น 1 ครั้ง',
    hookUp: 'ตอนนี้: ยกไมค์อยู่',
    hookDown: 'ตอนนี้: วางไมค์อยู่ ลองยกดูว่าข้อความเปลี่ยน',
    greetingTip: 'ควรใส่ซับในวิดีโอ เผื่องานเสียงดังจนไม่ได้ยินลำโพง',
  },
};
WORDS.touch = {
  ...WORDS.mic,
  ready: 'มองกล้องแล้วเตรียมพูด',
  finish: 'พูดดังๆ ใกล้จอ จบแล้วแตะปุ่มด้านบน',
  putBack: '',
  micHelp: 'พูดแล้วแถบต้องขยับ ไมค์ใน iPad เก็บเสียงรอบข้างด้วย ควรวางบูธห่างลำโพง',
};
const word = (key) => WORDS[settings.device][key];

const DEFAULTS = {
  device: 'touch',
  names: '',
  date: '',
  questions: [
    'อยากบอกอะไรบ่าวสาวในวันนี้',
    'เจอบ่าวสาวครั้งแรกเมื่อไหร่ จำอะไรได้บ้าง',
    'ขอเคล็ดลับชีวิตคู่ 1 ข้อ',
    'เล่าเรื่องตลกของบ่าวหรือสาวให้ฟังหน่อย',
    'อีก 10 ปีข้างหน้า อยากเห็นคู่นี้เป็นแบบไหน',
  ].join('\n'),
  maxSeconds: 60,
  quality: 'high',
  touch: true,
  pin: '',
  micLabel: '',
  hook: null,
  cloud: null, // { url, key } ของสคริปต์ Google Drive
  qr: true,     // ขึ้น QR ให้แขกโหลดคลิป เมื่อเชื่อมต่อ Drive แล้ว
  boothMode: false, // ตู้ในงาน: อัดเสร็จกลับหน้าแรกทันที ส่งขึ้น Drive เบื้องหลัง (ทีมงานเปิดเอง)
  greetingLoop: true,  // วิดีโอทักทายเล่นวนที่หน้าแรก แทนการเล่นหลังแขกแตะ
  greetingSound: true,
  builtinGreeting: true, // ไม่ได้เลือกวิดีโอเอง ใช้วิดีโอที่ฝังมากับเว็บ
};

const LOW_SPACE = 1.5e9;
const BATCH_CLIPS = 10;
const BATCH_BYTES = 400e6;

let settings = { ...DEFAULTS };
let state = 'staff';
let session = 0;          // เพิ่มทุกครั้งที่เริ่มหรือยกเลิก เพื่อให้ขั้นตอนเก่าหยุดเอง
let recording = null;
let liftedWhileSaving = false;
let questionIndex = 0;
let greetingUrl = null;
let photoUrl = null;
let thanksTimer = 0;
// เบราว์เซอร์ในแอปแชต (LINE, Messenger, IG) บางเครื่องเปิดกล้องในหน้าเว็บไม่ได้ จึงมีปุ่มกล้องมือถือสำรองไว้
const IN_APP_BROWSER = /\bLine\/|FBAN|FBAV|FB_IAB|Instagram|MicroMessenger|KAKAOTALK/i.test(navigator.userAgent);
let updateReady = false; // มีแอปเวอร์ชันใหม่รออยู่
let fromLink = false; // เปิดบูธจากลิงก์ให้ญาติลองอัด
let phoneCamera = false; // แขกกำลังใช้แอปกล้องของมือถือ อย่าเพิ่งแย่งกล้องคืน
let qrUid = '';       // คลิปที่ QR บนจอชี้ไป
let qrUntil = 0;
let problemTimer = 0;
let loudest = 0;      // เสียงดังสุดในคลิปที่กำลังอัด
let metered = false;  // อ่านแถบเสียงได้จริงระหว่างอัด
let lastSilent = false;

const RECOVER_DELAY = 10_000;
const SILENT_LEVEL = 0.05;   // ราว -57 dB เบากว่านี้ถือว่าไม่มีเสียง
const SILENT_MIN_SECONDS = 4;
let wakeLock = null;

const hook = new HookSwitch({ onLift: handleLift, onHang: handleHang });

// โหมดตู้ในงาน: ส่งขึ้น Drive เฉพาะตอนว่าง (หน้าแรกนิ่งเกินนี้ หรืออยู่หน้าทีมงาน)
// ไม่แย่งเน็ตและเครื่องตอนแขกกำลังอัด
const QUIET_MS = 20_000;
let quietSince = 0;
let quietTimer = 0;
const cloudMayRun = () => !settings.boothMode || state === 'staff'
  || (state === 'idle' && performance.now() - quietSince >= QUIET_MS);

function setState(next) {
  if (next === 'staff' && updateReady) { location.reload(); return; }
  if (next === 'idle' && state !== 'idle') {
    quietSince = performance.now();
    clearTimeout(quietTimer);
    quietTimer = setTimeout(resumeCloud, QUIET_MS + 200);
  }
  if (next === 'staff') setTimeout(resumeCloud);
  state = next;
  document.body.dataset.state = next;
  if (next === 'idle') playIdleVideo();
  else $('idleVideo').pause(); // หยุดก่อนนับถอยหลัง เสียงวิดีโอจะได้ไม่เข้าไมค์
}

const idleLoop = () => Boolean(greetingUrl) && settings.greetingLoop;

function playIdleVideo() {
  const video = $('idleVideo');
  if (!idleLoop()) {
    video.pause();
    return;
  }
  video.muted = !settings.greetingSound;
  video.play().catch(() => {
    // เบราว์เซอร์ไม่ยอมเล่นมีเสียง ก็ยังวนภาพแบบไม่มีเสียงไว้
    video.muted = true;
    video.play().catch(() => {});
  });
}

function renderIdleMedia() {
  $('idleVideo').hidden = !idleLoop();
  $('couplePhoto').hidden = !photoUrl || idleLoop();
  form.elements.greetingSound.closest('label').hidden = !settings.greetingLoop;
  if (state === 'idle') playIdleVideo();
}

/* ================= ขั้นตอนของแขก ================= */

function handleLift() {
  renderHook();
  if (state === 'thanks') goIdle(); // คนถัดไปยกหูต่อทันที
  if (state === 'idle') runSession();
  else if (state === 'saving') liftedWhileSaving = true;
}

function handleHang() {
  renderHook();
  if (state === 'greeting' || state === 'countdown') goIdle();
  else if (state === 'recording') finishRecording();
  // มี QR: วางหูแล้วยังให้สแกนต่อได้ จนครบเวลาหรือแตะเสร็จแล้ว
  else if (state === 'thanks' && (!qrUid || performance.now() > qrUntil)) goIdle();
}

function goIdle() {
  session += 1;
  clearTimeout(thanksTimer);
  hideQr();
  $('greetingVideo').pause();
  setState('idle');
  updateIdleWarning();
  if (!streamIsLive()) restoreStream();
}

async function runSession() {
  phoneCamera = false;
  const run = ++session;
  const active = () => run === session;

  if (!streamIsLive()) {
    await restoreStream();
    if (!active() || !streamIsLive()) return;
  }

  const questions = settings.questions.split('\n').map((q) => q.trim()).filter(Boolean);
  const question = questions.length ? questions[questionIndex++ % questions.length] : '';
  document.querySelectorAll('.question').forEach((el) => { el.textContent = question; });

  if (greetingUrl && !settings.greetingLoop) {
    setState('greeting');
    await playGreeting(active);
    if (!active()) return;
  }

  setText('count', '3');
  setState('countdown');
  if (!(await playCountdownVideo(active))) {
    for (const n of [3, 2, 1]) {
      setText('count', n);
      await wait(1000);
      if (!active()) return;
    }
  }
  if (!active()) return;
  await beep();
  if (!active()) return;

  await record(question, active);
}

// หน้าเตรียมตัวแบบวิดีโอ (เตรียมตัว 3-2-1 go!) เล่นไม่ได้ก็กลับไปใช้ตัวเลขนับเอง
async function playCountdownVideo(active) {
  const video = $('countdownVideo');
  const screen = document.querySelector('.countdown');
  if (!countdownUrl) return false;
  screen.classList.add('with-video');
  video.hidden = false;
  const played = await playGreeting(active, video);
  video.hidden = true;
  screen.classList.remove('with-video');
  return played;
}

async function playGreeting(active, video = $('greetingVideo')) {
  video.currentTime = 0;
  try {
    await video.play();
  } catch {
    return false; // เล่นไม่ได้ก็ข้ามไปอัดเลย แขกไม่ต้องติดอยู่หน้านี้
  }
  let last = -1;
  let stuck = 0;
  while (active() && !video.ended && !video.error && stuck < 12) {
    await wait(250);
    stuck = video.currentTime === last ? stuck + 1 : 0;
    last = video.currentTime;
  }
  video.pause();
  return true;
}

async function record(question, active) {
  let current;
  try {
    current = await startRecording(question, (error) => {
      if (recording === current) finishRecording(error);
    });
  } catch (error) {
    if (active()) showProblem(error);
    return;
  }
  if (!active()) { // วางหูพอดีตอนกำลังเริ่ม
    current.stop();
    return;
  }
  recording = current;
  recording.startedAt = performance.now();
  loudest = 0;
  metered = false;
  setState('recording');

  const endsAt = performance.now() + settings.maxSeconds * 1000;
  while (active() && state === 'recording') {
    if (meterLive()) {
      metered = true;
      loudest = Math.max(loudest, micLevel());
    }
    const left = Math.max(0, Math.ceil((endsAt - performance.now()) / 1000));
    setText('remaining', `${Math.floor(left / 60)}:${String(left % 60).padStart(2, '0')}`);
    document.querySelector('.record-bar').classList.toggle('ending', left <= 10);
    if (left === 0) {
      finishRecording();
      return;
    }
    await wait(200);
  }
}

async function finishRecording(failure) {
  if (!recording) return;
  const current = recording;
  recording = null;
  const run = ++session;
  liftedWhileSaving = false;
  setState('saving');
  let kept = false;
  try {
    kept = await current.stop();
  } catch (error) {
    failure ??= error;
  }
  syncNow();
  if (run !== session) return;
  if (failure) {
    showProblem(failure);
    return;
  }
  if (!kept || liftedWhileSaving) {
    goIdle();
    if (liftedWhileSaving && hook.lifted) runSession();
    return;
  }
  checkSilence(current);
  showThanks(current.uid);
}

function showThanks(uid) {
  setText('thanksHint', hook.lifted || settings.device !== 'phone' ? word('putBack') : '');
  const quick = settings.boothMode; // โหมดตู้ในงาน (ทีมงานติ๊กเอง): ไม่ขึ้น QR ไม่รอส่ง ใช้เสมอแม้แท็บนี้เคยเปิดจากลิงก์ญาติ
  const qr = !quick && settings.qr && settings.cloud && !chatGuest() && showQr(uid); // ใน LINE สแกนจอตัวเองไม่ได้
  showLetter(!quick && settings.cloud ? uid : '');
  setState('thanks');
  if (hook.lifted) beep(660, 0.25);
  // ถ้าหูยังยกอยู่ ให้รอจนวาง ไม่อย่างนั้นจะกลับหน้ารอทั้งที่หูยังไม่เข้าที่
  if (chatGuest() && letterUid) return; // ค้างไว้ให้เห็นว่าส่งถึงแล้ว แขกปิดหน้าหรือกดอัดอีกคลิปเอง
  const thanksAt = performance.now();
  const leave = () => {
    if (state !== 'thanks') return;
    if (hook.lifted || holdForLetter(thanksAt)) thanksTimer = setTimeout(leave, 2000);
    else goIdle();
  };
  thanksTimer = setTimeout(leave, qr ? QR_SECONDS * 1000 : quick ? 2500 : 5000);
}

/* ---------- ลิงก์แขก: ถ่ายด้วยแอปกล้องของมือถือ ---------- */

const MAX_FILE = 300 * 1024 * 1024; // ตรงกับ MAX_SIZE ใน cloud/Code.gs
// มือถือของแขกเอง ไม่ใช่ตู้ในงาน: ไม่มีไมค์ประจำตู้ให้เฝ้า
const ownPhone = () => fromLink && !settings.boothMode;
const chatGuest = () => fromLink && IN_APP_BROWSER;

for (const id of ['shootFile', 'pickFile']) {
  const input = $(id);
  input.addEventListener('click', () => { // มาจาก label ในจังหวะแตะ
    phoneCamera = true;
    if (state === 'idle') session += 1; // เผื่อกำลังรอเปิดกล้องในหน้าเว็บอยู่
    $('idleVideo').pause();
    closeStream(); // คืนกล้องให้แอปกล้อง
  });
  input.addEventListener('cancel', () => { if (state === 'idle') playIdleVideo(); });
  input.addEventListener('change', () => {
    const file = input.files[0];
    if (file) usePhoneVideo(file).finally(() => { input.value = ''; });
  });
}

async function usePhoneVideo(file) {
  if (state !== 'idle' && state !== 'problem') return;
  const run = ++session;
  clearTimeout(problemTimer);
  if (file.type && !file.type.startsWith('video/')) {
    showProblem(new Error('ไฟล์นี้ไม่ใช่วิดีโอ ลองเลือกใหม่อีกครั้ง'));
    return;
  }
  if (file.size > MAX_FILE) {
    showProblem(new Error('วิดีโอใหญ่เกินไป ลองถ่ายให้สั้นลง ไม่เกิน 1 นาที'));
    return;
  }
  if (file.size < db.EMPTY_CLIP) {
    showProblem(new Error('วิดีโอสั้นเกินไป ลองถ่ายใหม่อีกครั้ง'));
    return;
  }
  setState('saving');
  let clip;
  try {
    clip = await saveVideoFile(file);
  } catch (error) {
    if (run === session) showProblem(error);
    return;
  }
  syncNow();
  if (run === session) showThanks(clip.uid);
}

/* ---------- จดหมายรัก: แถบส่งคลิปขึ้น Drive บนหน้าขอบคุณ ---------- */

const LETTER_HOLD_MS = 3 * 60 * 1000; // บูธในงาน: รอส่งเสร็จได้ไม่เกินนี้ แขกคนถัดไปจะได้ไม่ต้องรอ
let letterUid = '';
let letterShown = 0;
let letterTicker = 0;

const letterSent = () => Boolean(letterUid) && cloud.sent.has(letterUid);

// ญาติที่อัดจากลิงก์: ค้างหน้านี้จนส่งเสร็จ  บูธในงาน: รอเฉพาะตอนกำลังส่ง และไม่เกิน 3 นาที
function holdForLetter(since) {
  if (!letterUid || letterSent() || !settings.cloud) return false;
  if (fromLink) return true;
  return cloud.state === 'sending' && performance.now() - since < LETTER_HOLD_MS;
}

function showLetter(uid) {
  letterUid = uid;
  letterShown = 0;
  $('letterCard').hidden = !uid;
  $('letterCard').classList.remove('sent');
  clearInterval(letterTicker);
  if (uid) letterTicker = setInterval(renderLetter, 200);
  renderLetter();
}

function renderLetter() {
  if (!letterUid) return;
  if (state !== 'thanks' && state !== 'saving') { clearInterval(letterTicker); return; }
  const sent = letterSent();
  const mine = cloud.uid === letterUid && cloud.state === 'sending';
  const real = sent ? 1 : mine ? cloud.progress : 0;
  // Drive รับทีละก้อน ระหว่างรอก้อนถัดไปให้แถบค่อยๆ ขยับ ไม่ให้ดูค้าง (ไม่เกินก้อนที่กำลังส่ง)
  const ceiling = mine && cloud.size ? Math.min(0.99, real + (4 * 1024 * 1024) / cloud.size) : real;
  letterShown = sent ? 1 : Math.max(real, letterShown + (ceiling - letterShown) * 0.02);
  const pct = Math.min(100, Math.floor(letterShown * 100));
  $('letterFill').style.transform = `scaleX(${letterShown})`;
  $('letterCard').querySelector('.letter-bar').setAttribute('aria-valuenow', pct);
  setText('letterPct', `${pct}%`);
  $('letterCard').classList.toggle('sent', sent);
  setText('letterTitle', sent ? 'ส่งจดหมายรักถึงบ่าวสาวแล้ว ♥' : 'กำลังส่งจดหมายรักถึงบ่าวสาว');
  setText('letterHint', sent ? (chatGuest() ? 'เสร็จแล้ว ปิดหน้านี้ได้เลย' : 'ขอบคุณที่ร่วมอวยพรนะ')
    : cloud.state === 'waiting' && (mine || cloud.uid === letterUid) ? 'เน็ตสะดุด กำลังลองส่งใหม่เอง อย่าเพิ่งปิดหน้านี้นะ'
      : !mine ? 'กำลังเตรียมซอง อย่าเพิ่งปิดหน้านี้นะ'
        : 'อย่าเพิ่งปิดหน้านี้นะ');
  if (fromLink) $('qrDone').hidden = !sent;
  $('letterAgain').hidden = !(sent && chatGuest());
  if (sent) clearInterval(letterTicker);
}

// กำลังส่งอยู่แล้วจะปิดหน้า เบราว์เซอร์จะถามก่อน
window.addEventListener('beforeunload', (e) => {
  if (settings.cloud && (cloud.state === 'sending' || (letterUid && !letterSent()))) e.preventDefault();
});

// ไมค์ถูกปิดเสียงที่ตัวไมค์หรือสายหลวม: ภาพมาแต่เสียงเงียบ ให้ทีมงานรู้ตั้งแต่คลิปแรก
function checkSilence(take) {
  const seconds = (performance.now() - take.startedAt) / 1000;
  if (!metered || seconds < SILENT_MIN_SECONDS) return;
  lastSilent = loudest < SILENT_LEVEL;
  if (lastSilent) db.updateClip(take.id, { silent: true }).catch(() => {});
  updateIdleWarning();
}

const QR_SECONDS = 60;

function showQr(uid) {
  const link = shareLink(uid);
  try {
    $('qrImage').innerHTML = qrSvg(link);
  } catch {
    return false; // ลิงก์ยาวผิดปกติ ข้ามไป แขกยังได้หน้าขอบคุณตามเดิม
  }
  qrUid = uid;
  qrUntil = performance.now() + QR_SECONDS * 1000;
  $('qrCard').hidden = false;
  document.querySelector('.thanks').classList.add('with-qr');
  renderQrStatus();
  return true;
}

function hideQr() {
  qrUid = '';
  $('qrCard').hidden = true;
  $('qrImage').replaceChildren();
  document.querySelector('.thanks').classList.remove('with-qr');
}

function renderQrStatus() {
  renderLetter();
  if (!qrUid) return;
  $('qrStatus').hidden = Boolean(letterUid); // มีแถบจดหมายรักบอกสถานะแล้ว
  setText('qrStatus', cloud.sent.has(qrUid) ? 'วิดีโอพร้อมแล้ว'
    : cloud.uid === qrUid && cloud.state === 'sending' ? `กำลังส่งวิดีโอ ${Math.round(cloud.progress * 100)}% สแกนเก็บไว้ได้เลย`
      : 'สแกนเก็บไว้ได้เลย วิดีโอจะพร้อมในอีกสักครู่');
}

function showProblem(error) {
  session += 1;
  clearTimeout(problemTimer);
  // พื้นที่เต็มหรือไม่ได้อนุญาตกล้อง ลองใหม่เองก็ไม่หาย ต้องให้ทีมงานแก้
  // ลิงก์แขก: ไม่มีทีมงานให้เรียก ให้ถ่ายด้วยกล้องมือถือแทน ไม่ลองเปิดเองซ้ำๆ
  const retry = !fromLink && !['QuotaExceededError', 'NotAllowedError'].includes(error?.name);
  setText('problemTitle', fromLink ? 'อัดในหน้านี้ไม่สำเร็จ' : 'ขอเวลาสักครู่');
  setText('problemSub', fromLink ? 'ไม่เป็นไร ถ่ายด้วยกล้องมือถือแล้วส่งได้เลย' : 'กรุณาเรียกทีมงานที่บูธ');
  setText('problemRetry', fromLink ? 'ลองอัดในหน้านี้อีกครั้ง' : 'ทีมงาน: แตะเพื่อเปิดระบบใหม่');
  setText('problemDetail', describe(error) + (retry ? ' · ระบบกำลังลองเปิดใหม่เอง' : ''));
  setState('problem');
  if (retry) problemTimer = setTimeout(autoRecover, RECOVER_DELAY);
}

async function autoRecover() {
  if (state !== 'problem') return;
  try {
    await db.listClips(); // ที่เก็บข้อมูลกลับมาใช้ได้หรือยัง
  } catch (error) {
    showProblem(error);
    return;
  }
  if (!streamIsLive()) await restoreStream(); // ถ้าไม่สำเร็จ จะขึ้นหน้านี้ใหม่และนัดลองอีกรอบเอง
  if (state === 'problem' && streamIsLive()) {
    hook.reset();
    goIdle();
  }
}

function describe(error) {
  if (fromLink && error?.name === 'QuotaExceededError') return 'พื้นที่ในมือถือเต็ม';
  if (fromLink && error?.name === 'NotAllowedError') return 'แอปนี้ยังไม่ได้รับอนุญาตให้ใช้กล้องหรือไมค์';
  if (error?.name === 'QuotaExceededError') return 'พื้นที่ใน iPad เต็ม ให้ส่งออกและลบคลิปเก่าก่อน';
  if (error?.name === 'NotAllowedError') return 'ยังไม่ได้อนุญาตกล้องหรือไมค์ เปิดได้ที่ การตั้งค่า > แอป > Safari > กล้อง และไมโครโฟน';
  if (error?.name === 'NotFoundError') return 'ไม่พบกล้องหรือไมค์';
  return error?.message || String(error);
}

/* ================= กล้องและไมค์ ================= */

let restoring = null;

function restoreStream() {
  restoring ??= (async () => {
    try {
      await openStream(settings.micLabel, ownPhone());
      if (!ownPhone() && !settings.micLabel && isExternalMic(media.micLabel)) {
        settings.micLabel = media.micLabel; // จำไว้ เพื่อเตือนได้ถ้าสายหลุด
        saveSettings();
      }
      await showStream();
      watchTracks();
    } catch (error) {
      if (phoneCamera) return; // แขกไปใช้กล้องมือถือแล้ว
      if (state !== 'staff') showProblem(error);
      else showNotice(describe(error));
    } finally {
      restoring = null;
      renderMics();
      updateIdleWarning();
    }
  })();
  return restoring;
}

async function showStream() {
  for (const id of ['camera', 'checkCamera']) {
    $(id).srcObject = media.stream;
    await $(id).play().catch(() => {});
  }
  $('openCamera').hidden = true;
}

function watchTracks() {
  const stream = media.stream;
  for (const track of stream.getTracks()) {
    // iPadOS พักกล้องหรือไมค์ชั่วคราวได้ เช่น มีสายเข้า ถ้าพักนานระหว่างอัด คลิปจะไม่มีภาพหรือเสียง
    track.onmute = () => {
      setTimeout(() => {
        if (media.stream === stream && track.muted && state === 'recording') {
          finishRecording(new Error('ระบบพักกล้องหรือไมค์ระหว่างอัด ส่วนที่อัดไปแล้วยังอยู่'));
        }
      }, 2000);
    };
    track.onended = () => {
      if (media.stream !== stream) return;
      if (state === 'recording') finishRecording(new Error('กล้องหรือไมค์หลุดระหว่างอัด ส่วนที่อัดไปแล้วยังอยู่'));
      else if (state === 'idle' || state === 'staff') restoreStream();
    };
  }
}

function micMissing() {
  return !ownPhone() && settings.micLabel !== '' && media.stream !== null && media.micLabel !== settings.micLabel;
}

function updateIdleWarning() {
  const el = $('idleWarning');
  const text = micMissing() ? word('micLost')
    : lastSilent && ownPhone() ? 'คลิปล่าสุดแทบไม่มีเสียง ลองพูดใกล้มือถือแล้วอัดใหม่อีกครั้งนะ'
    : lastSilent ? 'ทีมงาน: คลิปล่าสุดแทบไม่มีเสียง เช็กไมค์และปุ่มปิดเสียงบนไมค์'
      // ไอคอนบนหน้าจอโฮม iPad มีที่เก็บแยกจาก Safari เพิ่มใหม่แล้วต้องเชื่อม Drive ใหม่
      : !settings.cloud ? 'ทีมงาน: เครื่องนี้ยังไม่ได้เชื่อม Google Drive คลิปจะเก็บไว้ในเครื่องนี้เท่านั้น' : '';
  el.hidden = !text;
  el.textContent = text;
}

navigator.mediaDevices?.addEventListener('devicechange', async () => {
  if (!media.stream) return;
  await refreshMics();
  const back = media.mics.some((m) => m.label === settings.micLabel);
  if (micMissing() && back && (state === 'idle' || state === 'staff')) await restoreStream();
  renderMics();
  updateIdleWarning();
});

document.addEventListener('visibilitychange', () => {
  if (document.hidden) {
    if (state === 'recording') finishRecording();
    else if (state === 'greeting' || state === 'countdown') goIdle();
    return;
  }
  if (state === 'staff') return;
  keepAwake();
  if (state === 'idle') playIdleVideo();
  if (state === 'idle' && !streamIsLive() && !phoneCamera) restoreStream();
});

async function keepAwake() {
  if (wakeLock && !wakeLock.released) return;
  try {
    wakeLock = await navigator.wakeLock?.request('screen');
  } catch { /* เครื่องเก่าไม่รองรับ ใช้การปิดล็อกหน้าจออัตโนมัติแทน */ }
}

/* ================= เปิดและปิดบูธ ================= */

async function openBooth() {
  phoneCamera = false;
  document.activeElement?.blur();
  sessionStorage.removeItem('stayStaff');
  hideNotice();
  // ทั้งสองอย่างนี้ต้องเริ่มในจังหวะที่แตะจอ ก่อน await ใดๆ
  const audioReady = unlockAudio();
  if (idleLoop()) playIdleVideo(); // เริ่มเล่นในจังหวะแตะ iPad จึงยอมให้มีเสียง
  else if (greetingUrl) unlockGreeting();
  // เปิดเองจากลิงก์ (ไม่มีการแตะ) เสียงยังไม่ปลดล็อก ไม่ต้องรอ แตะครั้งแรกจะปลดให้
  await Promise.race([audioReady, wait(500)]);
  if (!streamIsLive()) await restoreStream();
  if (!streamIsLive() || phoneCamera) return;
  navigator.storage?.persist?.();
  keepAwake();
  applySettings();
  hook.reset();
  goIdle();
}

function unlockGreeting() {
  const video = $('greetingVideo');
  video.muted = true;
  video.play().then(() => {
    video.pause();
    video.currentTime = 0;
  }).catch(() => {}).finally(() => { video.muted = false; });
}

async function closeBooth() {
  if (recording) await finishRecording();
  session += 1;
  clearTimeout(problemTimer);
  clearTimeout(thanksTimer);
  $('greetingVideo').pause();
  sessionStorage.setItem('stayStaff', '1'); // รีเฟรชระหว่างตั้งค่า ยังอยู่หน้าทีมงาน
  setState('staff');
  wakeLock?.release().catch(() => {});
  wakeLock = null;
  showTab('check');
  refreshClips();
}

let cornerTimer = 0;
$('staffCorner').addEventListener('pointerdown', () => {
  clearTimeout(cornerTimer);
  cornerTimer = setTimeout(askPin, 3000);
});
for (const type of ['pointerup', 'pointercancel', 'pointerleave']) {
  $('staffCorner').addEventListener(type, () => clearTimeout(cornerTimer));
}

function askPin() {
  if (!settings.pin) {
    closeBooth();
    return;
  }
  $('pinInput').value = '';
  $('pinDialog').returnValue = '';
  $('pinDialog').showModal();
}
$('pinDialog').addEventListener('close', () => {
  if ($('pinDialog').returnValue === 'ok' && $('pinInput').value === settings.pin) closeBooth();
});
// Enter ในช่องรหัสให้เท่ากับปุ่มเข้าเมนู
$('pinInput').addEventListener('keydown', (e) => {
  if (e.key !== 'Enter') return;
  e.preventDefault();
  $('pinDialog').close('ok');
});

$('openBooth').addEventListener('click', openBooth);
$('touchStart').addEventListener('click', () => { if (state === 'idle') runSession(); });
$('idleVideo').addEventListener('click', () => { if (state === 'idle') runSession(); });
$('touchStop').addEventListener('click', () => { if (state === 'recording') finishRecording(); });
for (const button of document.querySelectorAll('.cancel')) {
  button.addEventListener('click', () => { if (state === 'greeting' || state === 'countdown') goIdle(); });
}
$('problemRetry').addEventListener('click', openBooth);
$('qrDone').addEventListener('click', () => { if (state === 'thanks') goIdle(); });
$('letterAgain').addEventListener('click', () => { if (state === 'thanks') goIdle(); });
document.querySelector('.thanks').addEventListener('click', () => {
  if (chatGuest() && letterUid) return; // กันแตะโดนระหว่างส่ง
  if (state !== 'thanks' || qrUid) return; // มี QR อยู่ ต้องแตะปุ่มเสร็จแล้ว กันแตะโดนตอนสแกน
  hook.reset(); // ทางออกเมื่อสวิตช์ค้าง
  goIdle();
});

/* ================= หน้าทีมงาน: เช็กระบบ ================= */

function showTab(name) {
  for (const button of document.querySelectorAll('[data-tab]')) {
    const on = button.dataset.tab === name;
    button.setAttribute('aria-pressed', on);
    $(`tab-${button.dataset.tab}`).hidden = !on;
  }
  if (name === 'clips') refreshClips();
  if (name === 'check') refreshStorage();
}
document.querySelectorAll('[data-tab]').forEach((b) => b.addEventListener('click', () => showTab(b.dataset.tab)));

function showNotice(text) {
  setText('notice', text);
  $('notice').hidden = false;
}
function hideNotice() { $('notice').hidden = true; }

$('openCamera').addEventListener('click', async () => {
  hideNotice();
  unlockAudio();
  await restoreStream();
});

function renderMics() {
  const select = $('micSelect');
  if (!media.mics.length) return;
  select.disabled = false;
  select.replaceChildren(...media.mics.map((m) => new Option(m.label, m.label, false, m.label === media.micLabel)));
}
$('micSelect').addEventListener('change', async () => {
  settings.micLabel = $('micSelect').value;
  saveSettings();
  await restoreStream();
});

$('testSound').addEventListener('click', async () => {
  await unlockAudio();
  beep();
});

setInterval(() => {
  if (state === 'staff' && media.stream) $('meter').style.transform = `scaleX(${micLevel()})`;
}, 80);

function renderHook() {
  if (hook.learning) return;
  setText('hookStatus', !settings.hook
    ? word('hookNone')
    : word(hook.lifted ? 'hookUp' : 'hookDown'));
}

$('learnHook').addEventListener('click', async () => {
  const button = $('learnHook');
  button.blur();
  if (hook.learning) {
    hook.cancelLearn();
    button.textContent = 'ตั้งสวิตช์';
    renderHook();
    return;
  }
  setText('hookStatus', word('hookLearn'));
  button.textContent = 'ยกเลิก';
  settings.hook = await hook.learn();
  saveSettings();
  button.textContent = 'ตั้งสวิตช์';
  renderHook();
});

const gb = (bytes) => `${(bytes / 1e9).toFixed(1)} GB`;

async function refreshStorage() {
  const estimate = await navigator.storage?.estimate?.().catch(() => null);
  if (!estimate?.quota) {
    setText('storageStatus', 'เช็กในแอปไม่ได้ ดูที่ การตั้งค่า > ทั่วไป > พื้นที่จัดเก็บข้อมูล');
    return;
  }
  const free = estimate.quota - estimate.usage;
  const minutes = Math.floor(free / bytesPerMinute());
  setText('storageStatus', `แอปใช้ได้อีกประมาณ ${gb(free)} อัดได้ราว ${minutes.toLocaleString('th-TH')} นาที`
    + (free < LOW_SPACE ? ' พื้นที่เหลือน้อย ควรลบไฟล์อื่นก่อน' : ''));
}

/* ================= หน้าทีมงาน: สำรองขึ้น Google Drive ================= */

let cloudRender = 0;

async function renderCloud() {
  const turn = ++cloudRender;
  const all = (await db.listClips()).filter((c) => c.status !== 'recording');
  if (turn !== cloudRender) return;
  const done = all.filter((c) => c.uploaded).length;
  const count = `อยู่ใน Drive แล้ว ${done} จาก ${all.length} คลิป`;
  const text = !settings.cloud ? 'ยังไม่ได้เชื่อมต่อ คลิปมีอยู่ใน iPad เครื่องเดียว'
    : cloud.state === 'sending' ? `${count} กำลังส่ง ${Math.round(cloud.progress * 100)}%`
      : cloud.state === 'waiting' ? `${count} จะลองใหม่เอง: ${cloud.error}`
        : cloud.state === 'paused' ? `${count} รอช่วงว่างค่อยส่ง`
        : count;
  document.querySelectorAll('[data-cloud-status]').forEach((el) => { el.textContent = text; });
  $('qrNeeds').hidden = Boolean(settings.cloud);
  $('cloudForm').hidden = Boolean(settings.cloud);
  $('cloudOff').hidden = !settings.cloud;
}

$('cloudForm').addEventListener('submit', (e) => {
  e.preventDefault();
  connectWith($('cloudUrl').value.trim(), $('cloudKey').value.trim());
});

// ลิงก์ตั้งค่า: ...#connect=<ลิงก์และรหัส> หรือ ...?connect=<...> เปิดแล้วเชื่อม Drive ให้เลย
// แบบ ? มีไว้เพราะ LINE ตัดส่วนหลัง # ทิ้งตอนเด้งไปเปิดเบราว์เซอร์
// อยู่หลัง # จึงไม่ถูกส่งไปที่เซิร์ฟเวอร์ และแอปลบออกจากแถบที่อยู่ทันที
function readSetupLink(text) {
  const match = /[#?&]connect=([\w-]+)/.exec(text);
  if (!match) return null;
  try {
    const raw = atob(match[1].replace(/-/g, '+').replace(/_/g, '/'));
    const { u, k } = JSON.parse(new TextDecoder().decode(Uint8Array.from(raw, (c) => c.charCodeAt(0))));
    return typeof u === 'string' && typeof k === 'string' ? { url: u, key: k } : null;
  } catch {
    return null;
  }
}

// วางลิงก์ตั้งค่าลงช่องลิงก์ก็ได้ (สำหรับแอปที่เพิ่มไว้หน้าโฮม ซึ่งเปิดลิงก์ตรงๆ ไม่ได้)
$('cloudUrl').addEventListener('input', () => {
  const setup = readSetupLink($('cloudUrl').value);
  if (setup) connectWith(setup.url, setup.key);
});

async function connectWith(url, key) {
  hideNotice();
  let connected = false;
  const button = $('cloudForm').querySelector('button');
  $('cloudUrl').value = url;
  $('cloudKey').value = key;
  button.disabled = true;
  button.textContent = 'กำลังเชื่อมต่อ';
  try {
    const { free } = await testCloud(url, key);
    settings.cloud = { url, key };
    saveSettings();
    connectCloud(settings.cloud);
    connected = true;
    showNotice(free !== null && free < 5e9
      ? `เชื่อมต่อ Google Drive แล้ว แต่เหลือที่แค่ ${gb(free)} อาจไม่พอ`
      : 'เชื่อมต่อ Google Drive แล้ว คลิปจะสำรองขึ้น Drive เอง');
  } catch (error) {
    showNotice(`เชื่อมต่อไม่ได้: ${describe(error)}`);
  }
  button.disabled = false;
  button.textContent = 'เชื่อมต่อ';
  $('cloudKey').value = '';
  renderCloud();
  return connected;
}

confirmTwice($('cloudOff'), () => 'แตะอีกครั้งเพื่อหยุดสำรอง', () => {
  settings.cloud = null;
  saveSettings();
  connectCloud(null);
  renderCloud();
});

/* ================= หน้าทีมงาน: ตั้งค่า ================= */

const form = $('settingsForm');

function saveSettings() {
  db.setValue('settings', settings).catch((error) => showNotice(`บันทึกการตั้งค่าไม่ได้: ${describe(error)}`));
}

function applySettings() {
  setText('names', settings.names || 'Let’s Celebrate Love!');
  setText('date', settings.date);
  media.quality = settings.quality;
  document.body.dataset.device = settings.device;
  document.querySelectorAll('[data-word]').forEach((el) => { el.textContent = word(el.dataset.word); });
  // โหมดแตะจอกับโหมดไมค์เริ่มจากการแตะจอ จึงซ่อนปุ่มไม่ได้
  document.body.classList.toggle('no-touch', !settings.touch && settings.device === 'phone');
  form.elements.touch.closest('label').hidden = settings.device !== 'phone';
  $('hookRow').hidden = settings.device === 'touch';
  hook.config = settings.device === 'touch' ? null : settings.hook;
  cloud.share = settings.qr && !settings.boothMode; // ไม่มี QR ก็ไม่ต้องเปิดลิงก์ให้ใครดู
  form.elements.qr.disabled = settings.boothMode; // โหมดตู้ในงานไม่ขึ้น QR อยู่แล้ว
  renderIdleMedia();
  renderHook();
}

function fillForm() {
  for (const name of ['device', 'names', 'date', 'questions', 'quality', 'maxSeconds', 'pin']) form.elements[name].value = settings[name];
  form.elements.touch.checked = settings.touch;
  form.elements.qr.checked = settings.qr;
  form.elements.boothMode.checked = settings.boothMode;
  form.elements.greetingLoop.checked = settings.greetingLoop;
  form.elements.greetingSound.checked = settings.greetingSound;
  form.elements.builtinGreeting.checked = settings.builtinGreeting;
}

form.addEventListener('submit', (e) => e.preventDefault());
// บันทึกทันทีที่เปลี่ยน ไม่ต้องกดปุ่มบันทึก
// ฟังทั้ง input และ change เพราะ Safari บางรุ่นไม่ส่ง input ตอนติ๊กช่องสี่เหลี่ยม
let savedTipTimer = 0;
const onSettingChange = (e) => {
  const { name, type, value, checked } = e.target;
  if (!name || !(name in DEFAULTS) || e.target.disabled) return;
  const next = type === 'checkbox' ? checked : name === 'maxSeconds' ? Number(value) : name === 'pin' ? value.replace(/\D/g, '') : value;
  if (settings[name] === next) return; // input กับ change มาคู่กัน ทำครั้งเดียวพอ
  settings[name] = next;
  saveSettings();
  $('savedTip').hidden = false;
  clearTimeout(savedTipTimer);
  savedTipTimer = setTimeout(() => { $('savedTip').hidden = true; }, 1800);
  applySettings();
  if (name === 'builtinGreeting') refreshGreeting();
  if (name === 'boothMode') resumeCloud();
  if (name === 'quality' && media.stream) restoreStream(); // เปิดกล้องใหม่ตามความละเอียดที่เลือก
};
form.addEventListener('input', onSettingChange);
form.addEventListener('change', onSettingChange);

async function loadAsset(key) {
  const asset = await db.getValue(key);
  return asset ? { url: URL.createObjectURL(new Blob([asset.data], { type: asset.type })), name: asset.name } : null;
}

async function refreshPhoto() {
  if (photoUrl) URL.revokeObjectURL(photoUrl);
  const asset = await loadAsset('photo');
  photoUrl = asset?.url ?? null;
  if (photoUrl) $('couplePhoto').src = photoUrl;
  renderIdleMedia();
  $('photoClear').hidden = !photoUrl;
  setText('photoStatus', asset ? `ใช้อยู่: ${asset.name}` : 'ยังไม่ได้เลือก หน้ารอจะมีแค่ชื่อกับภาพวาด');
}

// วิดีโอทักทายที่ฝังมากับเว็บ เปลี่ยนไฟล์เมื่อไหร่ให้เปลี่ยนชื่อไฟล์ด้วย iPad จะได้โหลดใหม่
// วิดีโอที่ฝังมากับเว็บ เปลี่ยนไฟล์เมื่อไหร่ให้ตั้งชื่อใหม่ iPad จะรู้ว่าต้องโหลดใหม่
const BUILTIN_GREETING = 'media/greeting-3.mp4';
const BUILTIN_COUNTDOWN = 'media/countdown-1.mp4';
let greetingRun = 0;
let countdownUrl = null;

const builtinGreeting = () => builtinVideo(BUILTIN_GREETING, 'builtinGreeting');

// คืน { url, name } ที่ใส่ใน <video> ได้เลย
// มีในเครื่องแล้ว: เล่นจากในเครื่อง (ไม่ต้องมีเน็ต)
// ยังไม่มี: เล่นจากเว็บไปก่อน เริ่มเล่นได้ทันทีไม่ต้องรอโหลดครบ แล้วเก็บลงเครื่องอยู่เบื้องหลัง
const storing = {};
async function builtinVideo(path, key) {
  const saved = await db.getValue(key);
  const local = (asset) => ({ url: URL.createObjectURL(new Blob([asset.data], { type: asset.type })), name: asset.name });
  if (saved?.name === path) return local(saved);
  // ให้วิดีโอบนจอได้เน็ตก่อน แล้วค่อยเก็บลงเครื่อง (โหลดพร้อมกัน เบราว์เซอร์จะให้วิดีโอรอ)
  storing[key] ??= afterVideoReady().then(() => storeBuiltin(path, key)).finally(() => { delete storing[key]; });
  if (navigator.onLine === false) return saved ? local(saved) : null; // ไม่มีเน็ต ใช้ตัวเก่าที่เคยเก็บไว้
  return { url: path, name: path };
}

function afterVideoReady() {
  return new Promise((resolve) => {
    const video = $('idleVideo');
    if (video.readyState >= 4) return resolve();
    video.addEventListener('canplaythrough', resolve, { once: true });
    setTimeout(resolve, 60_000); // วิดีโอไม่ได้เล่น (เช่น ปิดวนวิดีโอไว้) ก็เก็บอยู่ดี
  });
}

async function storeBuiltin(path, key) {
  try {
    const response = await fetch(`${path}?keep`, { cache: 'no-store' }); // คนละ URL กับที่วิดีโอใช้ ไม่ต้องรอคิวกัน
    if (!response.ok) throw new Error(`HTTP ${response.status}`);
    await db.setValue(key, { name: path, type: 'video/mp4', data: await response.arrayBuffer() });
  } catch {
    // ไม่เป็นไร เปิดแอปครั้งหน้าจะลองเก็บใหม่
  }
}

async function refreshCountdown() {
  const stored = await builtinVideo(BUILTIN_COUNTDOWN, 'builtinCountdown');
  if (!stored) return;
  countdownUrl = stored.url;
  $('countdownVideo').src = countdownUrl;
  $('countdownVideo').load();
}

async function refreshGreeting() {
  const run = ++greetingRun;
  let asset = await loadAsset('greeting');
  let source = asset ? 'file' : '';
  if (!asset && settings.builtinGreeting) {
    setText('greetingStatus', 'กำลังโหลดวิดีโอทักทายจากเว็บ…');
    const stored = await builtinGreeting();
    if (stored) {
      asset = stored;
      source = 'web';
    }
  }
  if (run !== greetingRun) { // มีการเปลี่ยนซ้อนระหว่างรอ ให้รอบใหม่ทำแทน
    if (asset) URL.revokeObjectURL(asset.url);
    return;
  }
  if (greetingUrl) URL.revokeObjectURL(greetingUrl);
  greetingUrl = asset?.url ?? null;
  const video = $('greetingVideo');
  const loop = $('idleVideo');
  // วนวิดีโอบนหน้าแรกอยู่แล้ว ตัวเล่นตอนแตะไม่ต้องโหลดล่วงหน้า ไม่แย่งเน็ตกัน
  video.preload = idleLoop() ? 'none' : 'auto';
  for (const v of [video, loop]) {
    if (greetingUrl) v.src = greetingUrl; else v.removeAttribute('src');
    v.load();
  }
  renderIdleMedia();
  $('greetingClear').hidden = source !== 'file';
  setText('greetingStatus',
    source === 'file' ? `ใช้อยู่: ${asset.name} (เลือกเอง)`
      : source === 'web' ? 'ใช้วิดีโอทักทายที่อยู่บนเว็บ'
        : settings.builtinGreeting ? 'โหลดวิดีโอจากเว็บไม่ได้ ต่อเน็ตแล้วเปิดแอปใหม่ หรือเลือกไฟล์เอง'
          : 'ยังไม่ได้เลือก แขกเริ่มแล้วจะนับ 3-2-1 เลย แนะนำยาว 10–15 วินาที');
}
$('greetingVideo').addEventListener('error', () => {
  if (greetingUrl) setText('greetingStatus', 'เปิดวิดีโอนี้ไม่ได้ ลองไฟล์ที่ถ่ายจาก iPhone หรือ .mp4');
});

function bindAsset(inputId, clearId, key, refresh) {
  $(inputId).addEventListener('change', async (e) => {
    const file = e.target.files[0];
    e.target.value = '';
    if (!file) return;
    try {
      await db.setValue(key, { name: file.name, type: file.type, data: await file.arrayBuffer() });
      hideNotice();
    } catch (error) {
      showNotice(`เก็บไฟล์ไม่ได้: ${describe(error)}`);
    }
    await refresh();
  });
  $(clearId).addEventListener('click', async () => {
    await db.deleteValue(key);
    await refresh();
  });
}
bindAsset('photoFile', 'photoClear', 'photo', refreshPhoto);
bindAsset('greetingFile', 'greetingClear', 'greeting', refreshGreeting);

/* ================= หน้าทีมงาน: คลิป ================= */

let clips = [];
let batch = null; // ไฟล์ที่เตรียมไว้แล้ว รอแตะเพื่อบันทึก

const two = (n) => String(n).padStart(2, '0');

// รหัสเครื่องสั้นๆ ในชื่อไฟล์ เลขลำดับนับแยกแต่ละเครื่อง หลายเครื่องส่งเข้า Drive เดียวกันชื่อจะได้ไม่ซ้ำ
const deviceTag = (() => {
  try {
    let tag = localStorage.getItem('deviceTag');
    if (!/^[a-z0-9]{4}$/.test(tag || '')) {
      tag = Array.from(crypto.getRandomValues(new Uint8Array(4)), (b) => 'abcdefghjkmnpqrstuvwxyz23456789'[b % 31]).join('');
      localStorage.setItem('deviceTag', tag);
    }
    return tag;
  } catch {
    return 'xxxx';
  }
})();

function fileName(clip) {
  const d = new Date(clip.createdAt);
  const ext = clip.type.includes('webm') ? 'webm' : clip.type.includes('quicktime') ? 'mov' : 'mp4';
  return `guestbook-${d.getFullYear()}${two(d.getMonth() + 1)}${two(d.getDate())}-${two(d.getHours())}${two(d.getMinutes())}-${deviceTag}-${String(clip.id).padStart(3, '0')}.${ext}`;
}

async function refreshClips() {
  // คลิปที่ค้างสถานะกำลังอัด เช่น ตอนพื้นที่เต็ม ให้กู้และแสดงด้วย ไม่ต้องรอเปิดแอปใหม่
  if (!recording) await db.recoverClips().catch(() => 0);
  clips = (await db.listClips()).filter((c) => !recording || c.status !== 'recording');
  setText('clipCount', clips.length || '');
  $('noClips').hidden = clips.length > 0;
  document.querySelector('.export').hidden = clips.length === 0;
  $('clipList').replaceChildren(...clips.toReversed().map(clipRow));
  renderExport();
  renderCloud();
}

function clipRow(clip) {
  const li = document.createElement('li');
  const info = document.createElement('div');
  info.className = 'info';
  const title = document.createElement('span');
  const time = new Date(clip.createdAt).toLocaleString('th-TH', { dateStyle: 'medium', timeStyle: 'short' });
  title.textContent = `#${clip.id} ${time}`;
  const detail = document.createElement('small');
  detail.textContent = [
    clip.status === 'recovered' ? 'กู้คืนจากการหยุดกลางคัน'
      : clip.status === 'recording' ? 'บันทึกไม่ครบ ลองเปิดดู' : `${clip.seconds} วินาที`,
    clip.silent ? 'แทบไม่มีเสียง' : '',
    `${(clip.size / 1e6).toFixed(1)} MB`,
    clip.exported ? 'ส่งออกแล้ว' : 'ยังไม่ส่งออก',
    clip.uploaded ? 'อยู่ใน Drive แล้ว' : '',
    clip.question,
  ].filter(Boolean).join(' · ');
  info.append(title, detail);

  const play = document.createElement('button');
  play.type = 'button';
  play.textContent = 'เล่น';
  play.addEventListener('click', () => playClip(clip));

  const remove = document.createElement('button');
  remove.type = 'button';
  remove.className = 'danger';
  remove.textContent = 'ลบ';
  confirmTwice(remove, () => 'แตะอีกครั้งเพื่อลบถาวร', async () => {
    await db.deleteClip(clip.id);
    batch = null;
    await refreshClips();
  });

  li.append(info, play, remove);
  return li;
}

function confirmTwice(button, warning, action) {
  const label = button.textContent;
  let timer = 0;
  const disarm = () => {
    clearTimeout(timer);
    button.classList.remove('armed');
    button.textContent = label;
  };
  button.addEventListener('click', async () => {
    if (!button.classList.contains('armed')) {
      button.classList.add('armed');
      button.textContent = warning();
      timer = setTimeout(disarm, 4000);
      return;
    }
    disarm();
    await action();
  });
}

async function playClip(clip) {
  const player = $('player');
  const url = URL.createObjectURL(await db.readClip(clip));
  player.src = url;
  $('playDialog').showModal();
  player.play().catch(() => {});
  $('playDialog').addEventListener('close', () => {
    player.pause();
    player.removeAttribute('src');
    player.load();
    URL.revokeObjectURL(url);
  }, { once: true });
}
$('closePlayer').addEventListener('click', () => $('playDialog').close());

function renderExport() {
  const pending = clips.filter((c) => !c.exported);
  const done = clips.length - pending.length;
  setText('exportStatus', `ทั้งหมด ${clips.length} คลิป ส่งออกแล้ว ${done} เหลือ ${pending.length}`);
  const button = $('exportNext');
  button.disabled = pending.length === 0;
  button.textContent = batch
    ? `แตะเพื่อบันทึก ${batch.files.length} คลิป`
    : pending.length ? 'เตรียมคลิปชุดถัดไป' : 'ส่งออกครบแล้ว';
  $('deleteExported').disabled = done === 0;
}

// iPadOS ยอมเปิดหน้าแชร์เฉพาะทันทีที่แตะจอ จึงแยกการเตรียมไฟล์กับการบันทึกเป็น 2 แตะ
$('exportNext').addEventListener('click', async () => {
  hideNotice();
  try {
    if (batch) await saveBatch(); else await prepareBatch();
  } catch (error) {
    if (error?.name !== 'AbortError') showNotice(`ส่งออกไม่สำเร็จ: ${describe(error)}`);
  }
  renderExport();
});

async function prepareBatch() {
  $('exportNext').disabled = true;
  $('exportNext').textContent = 'กำลังเตรียม';
  const picked = [];
  const files = [];
  let bytes = 0;
  for (const clip of clips.filter((c) => !c.exported)) {
    if (picked.length && (picked.length >= BATCH_CLIPS || bytes + clip.size > BATCH_BYTES)) break;
    files.push(new File([await db.readClip(clip)], fileName(clip), { type: clip.type }));
    picked.push(clip.id);
    bytes += clip.size;
  }
  batch = { ids: picked, files };
}

async function saveBatch() {
  const { ids, files } = batch;
  if (IS_IPAD && navigator.canShare?.({ files })) {
    await navigator.share({ files });
  } else {
    for (const file of files) {
      const link = document.createElement('a');
      link.href = URL.createObjectURL(file);
      link.download = file.name;
      link.click();
      setTimeout(() => URL.revokeObjectURL(link.href), 60_000);
      await wait(400);
    }
  }
  batch = null;
  for (const id of ids) await db.updateClip(id, { exported: true });
  await refreshClips();
}

confirmTwice(
  $('deleteExported'),
  () => `เช็กไฟล์แล้วใช่ไหม แตะอีกครั้งเพื่อลบ ${clips.filter((c) => c.exported).length} คลิปถาวร`,
  async () => {
    for (const clip of clips.filter((c) => c.exported)) await db.deleteClip(clip.id);
    await refreshClips();
  },
);

/* ================= เริ่มทำงาน ================= */

async function start() {
  try {
    settings = { ...DEFAULTS, ...(await db.getValue('settings')) };
    const recovered = await db.recoverClips();
    if (recovered) showNotice(`กู้คืนคลิปที่หยุดกลางคันได้ ${recovered} คลิป ดูได้ที่แท็บคลิป`);
  } catch (error) {
    showNotice(`เปิดที่เก็บข้อมูลไม่ได้: ${describe(error)} อย่าใช้โหมดส่วนตัว`);
  }
  fillForm();
  applySettings();
  renderHook();
  await Promise.all([refreshPhoto(), refreshGreeting(), refreshCountdown(), refreshClips(), refreshStorage()]);
  let lastState = '';
  setupCloud({
    nameOf: fileName,
    mayRun: cloudMayRun,
    onChange: async () => {
      renderCloud();
      renderQrStatus();
      // ป้าย "อยู่ใน Drive แล้ว" ในรายการ เปลี่ยนเฉพาะเมื่อส่งครบคิว ไม่รบกวนปุ่มที่กำลังแตะ
      if (cloud.state === 'done' && state === 'staff' && lastState !== 'done') await refreshClips();
      lastState = cloud.state;
    },
  });
  connectCloud(settings.cloud);

  // ลิงก์ให้ญาติลองอัด: ...#connect=...&booth เชื่อม Drive แล้วเข้าหน้าบูธเลย
  const linkText = location.search + location.hash;
  const setup = readSetupLink(linkText);
  const toBooth = /[#?&]booth\b/.test(linkText);
  // เปิดเว็บเมื่อไหร่ก็เข้าหน้าบูธเลย ยกเว้นทีมงานเพิ่งออกจากบูธมาตั้งค่า (จำไว้เฉพาะแท็บนี้)
  // และลิงก์เชื่อม Drive ที่ไม่มี &booth ซึ่งใช้ตั้งค่า iPad ตู้ในงาน
  const autoBooth = setup ? toBooth : !sessionStorage.getItem('stayStaff');
  if (autoBooth && IN_APP_BROWSER && !setup && !settings.cloud) {
    // LINE ตัดส่วนหลัง # ของลิงก์รุ่นเก่าทิ้ง ถ้าให้อัดต่อ คลิปจะค้างในมือถือ ไม่ถึงบ่าวสาว
    showNotice('ลิงก์นี้ไม่ครบ คลิปจะส่งไม่ถึงบ่าวสาว ขอลิงก์ใหม่จากคนที่ส่งให้นะ');
    return;
  }
  // ในแอปแชตคงลิงก์ไว้ เผื่อแขกกด "เปิดในเบราว์เซอร์อื่น" จะได้ยังมีรหัสครบ
  if (setup && !IN_APP_BROWSER) history.replaceState(null, '', location.pathname); // ลบรหัสออกจากแถบที่อยู่และประวัติ
  if (setup) {
    // จำการเชื่อมต่อไว้ก่อนเลย เน็ตช้าหรือหลุดตอนเปิดลิงก์ คิวจะส่งเองเมื่อกลับมา
    settings.cloud = { url: setup.url, key: setup.key };
    if (toBooth && !settings.boothMode) settings.micLabel = ''; // ล้างไมค์ที่รุ่นก่อนจำไว้ผิดๆ บนมือถือแขก
    saveSettings();
    connectCloud(settings.cloud);
    const check = connectWith(setup.url, setup.key); // เช็กกับ Drive (ไม่กี่วินาที)
    if (!autoBooth) await check; // ตั้งค่า iPad: รอดูผล  ลิงก์ญาติ: เข้าบูธเลยไม่ต้องรอ
    else check.then(() => { if (state !== 'staff') hideNotice(); }); // ข้อความเชื่อมต่อเป็นของทีมงาน ไม่ขึ้นทับหน้าบูธ
  }
  if (setup && toBooth) sessionStorage.setItem('relative', '1');
  if (autoBooth) enterBoothFromLink();
}

// เข้าหน้าบูธทันที แล้วขึ้นการ์ด "มีจดหมายจากบ่าวสาว" ทับไว้
// เบราว์เซอร์ให้เปิดเสียงและกล้องได้เฉพาะตอนแตะ การ์ดนี้จึงเป็นการแตะครั้งเดียวที่ได้ทั้งหมด
function enterBoothFromLink() {
  fromLink = sessionStorage.getItem('relative') === '1'; // ญาติที่เปิดจากลิงก์ รีเฟรชแล้วก็ยังนับ
  if (fromLink) document.body.dataset.guest = IN_APP_BROWSER ? 'chat' : 'web';
  hideNotice();
  unlockAudio();
  navigator.storage?.persist?.();
  keepAwake();
  applySettings();
  hook.reset();
  session += 1;
  hideQr();
  setState('idle');
  updateIdleWarning();
  $('welcome').hidden = false; // แตะการ์ดนี้ครั้งเดียว ได้ทั้งเสียงวิดีโอ กล้อง และไมค์
}

$('welcomeOpen').addEventListener('click', () => {
  $('welcome').hidden = true;
  openBooth(); // อยู่ในจังหวะแตะ เบราว์เซอร์จึงยอมเปิดเสียงและถามสิทธิ์กล้องกับไมค์
});
// ปิดป๊อปอัปได้ ยังอยู่หน้าบูธ แตะหัวใจแล้วจะขอกล้องและไมค์ตอนนั้น
$('welcomeClose').addEventListener('click', () => { $('welcome').hidden = true; });


// แตะครั้งแรกปลดล็อกเสียง สำหรับบูธที่เปิดเองจากลิงก์ วิดีโอหน้าแรกจะได้มีเสียงในรอบถัดไป
document.addEventListener('pointerdown', () => {
  unlockAudio();
  const video = $('idleVideo');
  if (state === 'idle' && video.muted && settings.greetingSound) {
    video.muted = false;
    video.play().catch(() => { video.muted = true; });
  }
}, { capture: true });
start();

window.addEventListener('pagehide', closeStream);

// บน localhost ไม่เปิดแคช เพื่อให้แก้โค้ดแล้วเห็นผลทันที (เติม ?sw เพื่อลองออฟไลน์)
const isLocal = ['localhost', '127.0.0.1'].includes(location.hostname);
if ('serviceWorker' in navigator && (!isLocal || location.search.includes('sw'))) {
  // มีเวอร์ชันใหม่: เปลี่ยนทันทีถ้าอยู่หน้าทีมงาน ถ้ากำลังเปิดบูธอยู่ รอปิดบูธก่อน แขกจะได้ไม่สะดุด
  const hadController = Boolean(navigator.serviceWorker.controller);
  navigator.serviceWorker.addEventListener('controllerchange', () => {
    if (!hadController) return; // เปิดครั้งแรก ไม่ต้องโหลดซ้ำ
    if (state === 'staff') location.reload();
    else updateReady = true;
  });
  navigator.serviceWorker.register('sw.js').then((reg) => reg.update()).catch(() => {});
}
