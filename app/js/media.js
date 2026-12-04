// กล้อง ไมค์ เสียงตี๊ด และการอัดลงเครื่อง
import { createClip, updateClip, addChunk, deleteClip, EMPTY_CLIP } from './db.js';

export const HANDSET_LABEL = /usb|headset|handset|external|หูฟัง|ชุดหูฟัง/i;
const MIN_SECONDS = 2;

let audio;
let meterSource;
let analyser;

export const media = { stream: null, micLabel: '', mics: [] };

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

async function request(micId) {
  return navigator.mediaDevices.getUserMedia({
    video: { facingMode: 'user', width: { ideal: 1920 }, height: { ideal: 1080 }, frameRate: { ideal: 30 } },
    audio: {
      ...(micId ? { deviceId: { exact: micId } } : {}),
      echoCancellation: false,
      noiseSuppression: true,
      autoGainControl: true,
    },
  });
}

// preferredLabel: ชื่อไมค์ที่ทีมงานเลือกไว้ (ใช้ชื่อ เพราะรหัสอุปกรณ์เปลี่ยนได้เมื่อเปิดแอปใหม่)
export async function openStream(preferredLabel) {
  if (!navigator.mediaDevices?.getUserMedia) {
    throw new Error('เปิดกล้องไม่ได้ ต้องเปิดแอปผ่านลิงก์ https เท่านั้น');
  }
  closeStream();
  media.stream = await request();
  await refreshMics();
  const wanted = media.mics.find((m) => m.label === preferredLabel)
    ?? media.mics.find((m) => HANDSET_LABEL.test(m.label));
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

// ความดังของไมค์ 0–1
export function micLevel() {
  if (!analyser) return 0;
  const data = new Float32Array(analyser.fftSize);
  analyser.getFloatTimeDomainData(data);
  const rms = Math.sqrt(data.reduce((sum, v) => sum + v * v, 0) / data.length);
  const db = 20 * Math.log10(rms || 1e-6);
  return Math.min(1, Math.max(0, (db + 60) / 50));
}

function pickType() {
  return ['video/mp4;codecs=avc1.42E01E,mp4a.40.2', 'video/mp4', 'video/webm;codecs=vp8,opus', 'video/webm']
    .find((t) => MediaRecorder.isTypeSupported(t)) ?? '';
}

export async function startRecording(question, onFailure) {
  const recorder = new MediaRecorder(media.stream, {
    mimeType: pickType(),
    videoBitsPerSecond: 5_000_000,
    audioBitsPerSecond: 128_000,
    // ไฟล์ mp4 ถูกส่งออกมาทีละช่วง keyframe ถ้าไม่กำหนด อาจค้างในหน่วยความจำเกิน 10 วินาที
    videoKeyFrameIntervalDuration: 2000,
  });
  const type = (recorder.mimeType || 'video/mp4').split(';')[0];
  const createdAt = Date.now();
  const id = await createClip({ createdAt, type, question, status: 'recording', size: 0, seconds: 0, exported: false });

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
    if (!event.data.size) return;
    const n = seq++;
    writes = writes.then(async () => {
      await addChunk(id, n, await event.data.arrayBuffer());
      size += event.data.size;
    }).catch(fail);
  };
  recorder.onerror = (event) => fail(event.error ?? new Error('อัดวิดีโอไม่สำเร็จ'));
  const stopped = new Promise((resolve) => { recorder.onstop = resolve; });

  const startedAt = performance.now();
  recorder.start(1000);

  return {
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
