// กล้อง ไมค์ เสียงตี๊ด และการอัดลงเครื่อง
import { createClip, updateClip, addChunk, deleteClip, newUid, EMPTY_CLIP } from './db.js';

// Safari บน iPad แนะนำตัวเองเป็น Macintosh จึงต้องดูจอสัมผัสประกอบ
export const IS_IPAD = /iPad|iPhone|Macintosh/.test(navigator.userAgent) && navigator.maxTouchPoints > 1;

// บน iPad ไมค์ในตัวมีคำว่า iPad ในชื่อ ที่เหลือคือไมค์ที่ต่อเพิ่ม ไม่ว่าจะยี่ห้ออะไร
// Android เรียกไมค์ในตัวเครื่องว่า "Headset earpiece" ไม่ใช่หูฟังที่ต่อเพิ่ม
export const isExternalMic = (label) => !/earpiece/i.test(label) && (/usb|headset|handset|external|หูฟัง/i.test(label)
  || (IS_IPAD && label !== '' && !/ipad|iphone/i.test(label)));
const MIN_SECONDS = 2;
const CAMERA_TIMEOUT = 15_000;

let audio;
let meterSource;
let analyser;

const AUDIO_BITS = 128_000;
export const QUALITY = {
  high: { width: 1920, height: 1080, videoBits: 5_000_000 },
  small: { width: 1280, height: 720, videoBits: 2_500_000 },
};
export const bytesPerMinute = () => (QUALITY[media.quality].videoBits + AUDIO_BITS) * 60 / 8;

export const media = { quality: 'high', stream: null, micLabel: '', mics: [] };

// เรียกจากการแตะจอ เพื่อให้ iPadOS ยอมเล่นเสียงเองหลังจากนั้น
export function unlockAudio() {
  audio ??= new (window.AudioContext || window.webkitAudioContext)();
  return audio.resume().catch(() => {});
}

export async function beep(frequency = 880, seconds = 0.45) {
  if (!audio) return;
  if (audio.state !== 'running') await Promise.race([audio.resume().catch(() => {}), wait(300)]);
  const osc = audio.createOscillator();
  const gain = audio.createGain();
  const t = audio.currentTime;
  osc.frequency.value = frequency;
  gain.gain.setValueAtTime(0, t);
  gain.gain.linearRampToValueAtTime(0.35, t + 0.02);
  gain.gain.setValueAtTime(0.35, t + seconds - 0.04);
  gain.gain.linearRampToValueAtTime(0, t + seconds);
  osc.connect(gain).connect(audio.destination);
  osc.start(t);
  osc.stop(t + seconds);
  await wait(seconds * 1000);
}

export const wait = (ms) => new Promise((resolve) => setTimeout(resolve, ms));

export function streamIsLive() {
  const tracks = media.stream?.getTracks() ?? [];
  return tracks.length >= 2 && tracks.every((t) => t.readyState === 'live' && !t.muted);
}

export function closeStream() {
  media.stream?.getTracks().forEach((t) => t.stop());
  media.stream = null;
}

// ระบบอาจไม่ตอบเลยตอนขอกล้อง เช่น ถูกแอปอื่นจับไว้ ให้เลิกรอ และปิดกล้องที่มาช้าทิ้ง
function request(micId) {
  const { width, height } = QUALITY[media.quality];
  const asked = navigator.mediaDevices.getUserMedia({
    video: { facingMode: 'user', width: { ideal: width }, height: { ideal: height }, frameRate: { ideal: 30 } },
    audio: {
      ...(micId ? { deviceId: { exact: micId } } : {}),
      echoCancellation: false,
      noiseSuppression: true,
      autoGainControl: true,
    },
  });
  return new Promise((resolve, reject) => {
    let late = false;
    const timer = setTimeout(() => {
      late = true;
      reject(new Error('กล้องหรือไมค์ไม่ตอบ'));
    }, CAMERA_TIMEOUT);
    asked.then((stream) => {
      if (late) stream.getTracks().forEach((t) => t.stop());
      else { clearTimeout(timer); resolve(stream); }
    }, (error) => {
      clearTimeout(timer);
      reject(error);
    });
  });
}

// preferredLabel: ชื่อไมค์ที่ทีมงานเลือกไว้ (ใช้ชื่อ เพราะรหัสอุปกรณ์เปลี่ยนได้เมื่อเปิดแอปใหม่)
// ownMic: มือถือของแขก ใช้ไมค์ที่เครื่องเลือกให้ ไม่ต้องหาไมค์ของตู้
export async function openStream(preferredLabel, ownMic = false) {
  if (!navigator.mediaDevices?.getUserMedia) {
    throw new Error('เปิดกล้องไม่ได้ ต้องเปิดแอปผ่านลิงก์ https เท่านั้น');
  }
  closeStream();
  media.stream = await request();
  await refreshMics();
  const wanted = ownMic ? null : media.mics.find((m) => m.label === preferredLabel)
    ?? media.mics.find((m) => isExternalMic(m.label));
  const current = media.stream.getAudioTracks()[0].label;
  if (wanted && wanted.label !== current) {
    closeStream();
    media.stream = await request(wanted.deviceId);
  }
  media.micLabel = media.stream.getAudioTracks()[0].label;
  connectMeter();
  return media.stream;
}

export async function refreshMics() {
  const devices = await navigator.mediaDevices.enumerateDevices();
  media.mics = devices.filter((d) => d.kind === 'audioinput' && d.label);
  return media.mics;
}

function connectMeter() {
  if (!audio) return;
  meterSource?.disconnect();
  meterSource = audio.createMediaStreamSource(new MediaStream(media.stream.getAudioTracks()));
  analyser ??= new AnalyserNode(audio, { fftSize: 1024 });
  meterSource.connect(analyser);
}

// แถบเสียงอ่านค่าได้จริงหรือยัง (ถ้าเสียงถูกพักไว้ ค่าที่อ่านได้เชื่อไม่ได้)
export const meterLive = () => Boolean(analyser) && audio?.state === 'running';

// ความดังของไมค์ 0–1
export function micLevel() {
  if (!analyser) return 0;
  const data = new Float32Array(analyser.fftSize);
  analyser.getFloatTimeDomainData(data);
  const rms = Math.sqrt(data.reduce((sum, v) => sum + v * v, 0) / data.length);
  const db = 20 * Math.log10(rms || 1e-6);
  return Math.min(1, Math.max(0, (db + 60) / 50));
}

// วิดีโอที่ถ่ายด้วยแอปกล้องของมือถือ เก็บลงเครื่องเหมือนคลิปที่อัดในหน้าเว็บ แล้วเข้าคิวส่งเดียวกัน
export async function saveVideoFile(file) {
  const uid = newUid();
  const type = file.type || 'video/mp4';
  const id = await createClip({ createdAt: Date.now(), uid, type, question: '', status: 'recording', imported: true, size: 0, seconds: 0, exported: false });
  const PIECE = 4 * 1024 * 1024;
  try {
    for (let seq = 0; seq * PIECE < file.size; seq++) {
      await addChunk(id, seq, await file.slice(seq * PIECE, (seq + 1) * PIECE).arrayBuffer());
    }
    await updateClip(id, { status: 'saved', size: file.size });
  } catch (error) {
    await deleteClip(id).catch(() => {});
    throw error;
  }
  return { id, uid };
}

function pickType() {
  return ['video/mp4;codecs=avc1.42E01E,mp4a.40.2', 'video/mp4', 'video/webm;codecs=vp8,opus', 'video/webm']
    .find((t) => MediaRecorder.isTypeSupported(t)) ?? '';
}

export async function startRecording(question, onFailure) {
  const recorder = new MediaRecorder(media.stream, {
    mimeType: pickType(),
    videoBitsPerSecond: QUALITY[media.quality].videoBits,
    audioBitsPerSecond: AUDIO_BITS,
    // ไฟล์ mp4 ถูกส่งออกมาทีละช่วง keyframe ถ้าไม่กำหนด อาจค้างในหน่วยความจำเกิน 10 วินาที
    videoKeyFrameIntervalDuration: 2000,
  });
  const type = (recorder.mimeType || 'video/mp4').split(';')[0];
  const createdAt = Date.now();
  const uid = newUid();
  const id = await createClip({ createdAt, uid, type, question, status: 'recording', size: 0, seconds: 0, exported: false });

  let seq = 0;
  let size = 0;
  let failure = null;
  let writes = Promise.resolve();
  const fail = (error) => {
    if (failure) return;
    failure = error;
    onFailure(error);
  };

  recorder.ondataavailable = (event) => {
    if (!event.data.size || failure) return;
    const n = seq++;
    writes = writes.then(async () => {
      if (failure) return; // เขียนไม่ได้แล้ว ไม่ต้องรอก้อนที่เหลือ
      await addChunk(id, n, await event.data.arrayBuffer());
      size += event.data.size;
    }).catch(fail);
  };
  recorder.onerror = (event) => fail(event.error ?? new Error('อัดวิดีโอไม่สำเร็จ'));
  const stopped = new Promise((resolve) => { recorder.onstop = resolve; });

  const startedAt = performance.now();
  recorder.start(1000);

  return {
    id,
    uid,
    // คืน true ถ้ามีคลิปเก็บไว้ในเครื่อง
    async stop() {
      const seconds = (performance.now() - startedAt) / 1000;
      if (recorder.state !== 'inactive') recorder.stop();
      await Promise.race([stopped, wait(5000)]);
      await writes;
      if (size < EMPTY_CLIP || (seconds < MIN_SECONDS && !failure)) {
        await deleteClip(id);
        return false;
      }
      await updateClip(id, { status: failure ? 'recovered' : 'saved', size, seconds: Math.round(seconds) });
      return true;
    },
  };
}
