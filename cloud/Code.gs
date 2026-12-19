// ตัวรับคลิปจาก iPad เข้า Google Drive ของคุณเอง (Google Apps Script)
// วิธีติดตั้งอยู่ใน README.md หัวข้อ "สำรองขึ้น Google Drive"
//
// สคริปต์นี้เห็นเฉพาะไฟล์ที่ตัวเองสร้าง (สิทธิ์ drive.file) ไม่เห็นไฟล์อื่นใน Drive
// ถ้าเปิด QR ในแอป คลิปที่ส่งมาจะเปิดให้ทุกคนที่มีลิงก์ดูได้ ลิงก์สุ่มยาวจนเดาไม่ได้

const FOLDER_NAME = 'Wedding Video Guestbook';
// คลิปยาวสุดในแอป (3 นาที ชัดสูง) ประมาณ 115 MB เผื่อไว้ แต่ไม่ให้ใครส่งไฟล์ใหญ่มาจน Drive เต็ม
const MAX_SIZE = 300 * 1024 * 1024;

// มี 2 รหัส ใช้ส่งคลิปได้เหมือนกัน
//   key      สำหรับ iPad ตู้งาน เก็บไว้กับทีมงาน
//   guestKey สำหรับลิงก์ที่ส่งให้ญาติ ถ้าลิงก์หลุดไปไกล ลบอันนี้แล้ว Run setup ใหม่ ตู้งานไม่สะดุด
// กด Run ฟังก์ชันนี้ แล้วคัดลอกรหัสจาก Execution log ไปใส่ในแอป
function setup() {
  const props = PropertiesService.getScriptProperties();
  if (!props.getProperty('folder')) {
    const folder = Drive.Files.create({ name: FOLDER_NAME, mimeType: 'application/vnd.google-apps.folder' });
    props.setProperty('folder', folder.id);
  }
  if (!props.getProperty('twoKeys')) {
    // ทำครั้งเดียว: รุ่นเดิมมีรหัสเดียวและส่งให้ญาติไปแล้ว ให้รหัสนั้นเป็นรหัสญาติต่อ ลิงก์เดิมยังใช้ได้
    // แล้วออกรหัสใหม่ที่ยังไม่เคยหลุดให้ตู้งาน
    if (props.getProperty('key')) props.setProperty('guestKey', props.getProperty('key'));
    props.setProperty('key', Utilities.getUuid());
    props.setProperty('twoKeys', '1');
  }
  if (!props.getProperty('key')) props.setProperty('key', Utilities.getUuid());
  if (!props.getProperty('guestKey')) props.setProperty('guestKey', Utilities.getUuid());
  console.log('รหัส iPad ตู้งาน: ' + props.getProperty('key'));
  console.log('รหัสลิงก์ญาติ: ' + props.getProperty('guestKey'));
}

function doPost(e) {
  let result;
  try {
    result = handle(JSON.parse(e.postData.contents));
  } catch (error) {
    console.error(error);
    result = { ok: false, error: String(error.message || error) };
  }
  return ContentService.createTextOutput(JSON.stringify(result)).setMimeType(ContentService.MimeType.JSON);
}

function handle(request) {
  const props = PropertiesService.getScriptProperties();
  const keys = [props.getProperty('key'), props.getProperty('guestKey')].filter(Boolean);
  if (!request.key || keys.indexOf(request.key) < 0) return { ok: false, error: 'bad-key' };

  if (request.action === 'ping') return ping();

  if (!/^[\w-]{10,64}$/.test(request.uid)) throw new Error('bad uid');
  const size = Number(request.size);
  if (!(size > 0 && size <= MAX_SIZE)) throw new Error('bad size');

  const slot = 'u_' + request.uid;
  const saved = JSON.parse(props.getProperty(slot) || 'null');
  if (saved && saved.done) {
    if (request.share && saved.id && !saved.shared) finish(props, slot, saved.id, true);
    return { ok: true, done: true, offset: size };
  }

  let uri = saved && saved.uri;
  let state = null;

  if (request.action === 'start') {
    if (uri) state = readState(uri, size);
    if (!state) { // ยังไม่เคยส่ง หรือช่องส่งเดิมหมดอายุ
      uri = openUpload(request, size, props.getProperty('folder'));
      props.setProperty(slot, JSON.stringify({ uri: uri }));
      state = { offset: 0 };
    }
  } else if (request.action === 'part') {
    if (!uri) return { ok: false, error: 'restart' };
    state = sendPart(uri, size, Number(request.offset), Utilities.base64Decode(request.data));
    if (!state) {
      props.deleteProperty(slot);
      return { ok: false, error: 'restart' };
    }
  } else {
    throw new Error('bad action');
  }

  if (state.done) finish(props, slot, state.id, request.share);
  return { ok: true, done: Boolean(state.done), offset: state.offset };
}

// ส่งครบแล้ว: จำรหัสไฟล์ไว้ และเปิดให้แขกโหลดถ้าแอปขอ
function finish(props, slot, id, share) {
  let shared = false;
  if (share) {
    try {
      Drive.Permissions.create({ role: 'reader', type: 'anyone' }, id);
      shared = true;
    } catch (error) {
      console.error('เปิดลิงก์ให้แขกไม่ได้', error); // เช่น บัญชีองค์กรห้ามแชร์ออกนอก
    }
  }
  props.setProperty(slot, JSON.stringify({ done: true, id: id, shared: shared }));
}

// หน้าที่แขกเปิดจาก QR: ?v=รหัสคลิป
function doGet(e) {
  const uid = String((e && e.parameter && e.parameter.v) || '');
  const valid = /^[\w-]{10,64}$/.test(uid); // ตัวอักษรอื่นไม่รับ จึงใส่ลงในหน้าได้ปลอดภัย
  const saved = valid ? JSON.parse(PropertiesService.getScriptProperties().getProperty('u_' + uid) || 'null') : null;
  let body;
  if (saved && saved.done && saved.shared) {
    body = '<h1>คลิปของคุณพร้อมแล้ว</h1>'
      + '<a class="button" href="https://drive.google.com/uc?export=download&id=' + saved.id + '">ดาวน์โหลดวิดีโอ</a>'
      + '<a class="button light" href="https://drive.google.com/file/d/' + saved.id + '/view">เปิดดูใน Google Drive</a>'
      + '<p><b>iPhone:</b> กดดาวน์โหลด แล้วเปิดไฟล์จากแอปไฟล์ → แชร์ → บันทึกวิดีโอ</p>'
      + '<p><b>Android:</b> ไฟล์อยู่ในโฟลเดอร์ดาวน์โหลด</p>';
  } else if (saved && saved.done) {
    body = '<h1>คลิปนี้ไม่ได้เปิดให้โหลด</h1><p>ติดต่อเจ้าของงานได้เลย</p>';
  } else if (valid) {
    body = '<h1>วิดีโอกำลังส่งจากบูธ</h1><p>ปกติใช้เวลาไม่กี่นาที ถ้าบูธไม่มีเน็ตอาจนานกว่านั้น</p>'
      + '<a class="button" href="' + ScriptApp.getService().getUrl() + '?v=' + uid + '">ลองเปิดอีกครั้ง</a>'
      + '<p>เก็บลิงก์นี้ไว้ แล้วกลับมาเปิดทีหลังได้</p>';
  } else {
    body = '<h1>ไม่พบคลิป</h1>';
  }
  return HtmlService.createHtmlOutput(
    '<!DOCTYPE html><base target="_top"><style>'
    + 'body{font-family:system-ui,sans-serif;background:#143c33;color:#fff;text-align:center;padding:8vw 6vw;line-height:1.5}'
    + 'h1{font-size:1.6rem}p{opacity:.9}.button{display:block;margin:1rem auto;max-width:22rem;padding:1rem;border-radius:999px;'
    + 'background:#f5c6cf;color:#143c33;font-weight:700;text-decoration:none}.light{background:transparent;color:#fff;border:2px solid #f5c6cf}'
    + '</style>' + body)
    .setTitle('คลิปอวยพรของคุณ')
    .addMetaTag('viewport', 'width=device-width, initial-scale=1');
}

function ping() {
  const quota = Drive.About.get({ fields: 'storageQuota' }).storageQuota;
  return { ok: true, free: quota.limit ? Number(quota.limit) - Number(quota.usage) : null };
}

function openUpload(request, size, folder) {
  const response = UrlFetchApp.fetch(
    'https://www.googleapis.com/upload/drive/v3/files?uploadType=resumable&fields=id,size',
    {
      method: 'post',
      contentType: 'application/json',
      headers: {
        Authorization: 'Bearer ' + ScriptApp.getOAuthToken(),
        'X-Upload-Content-Type': request.type === 'video/webm' ? 'video/webm' : 'video/mp4',
        'X-Upload-Content-Length': String(size),
      },
      payload: JSON.stringify({ name: String(request.name).replace(/[^\w.-]/g, '_').slice(0, 100), parents: [folder] }),
      muteHttpExceptions: true,
    });
  if (response.getResponseCode() !== 200) {
    throw new Error('Drive ' + response.getResponseCode() + ': ' + response.getContentText().slice(0, 300));
  }
  return header(response, 'Location');
}

function sendPart(uri, size, offset, bytes) {
  const response = put(uri, 'bytes ' + offset + '-' + (offset + bytes.length - 1) + '/' + size, bytes);
  // ตำแหน่งไม่ตรง เช่น ก้อนนี้เคยส่งถึงแล้วแต่คำตอบหายกลางทาง ให้ถาม Drive ว่ารับถึงไหน
  return parseState(response, size) || readState(uri, size);
}

function readState(uri, size) {
  return parseState(put(uri, 'bytes */' + size, ''), size);
}

function put(uri, range, payload) {
  return UrlFetchApp.fetch(uri, {
    method: 'put',
    contentType: 'application/octet-stream',
    headers: { 'Content-Range': range },
    payload: payload,
    followRedirects: false,
    muteHttpExceptions: true,
  });
}

// คืน null เมื่อช่องส่งใช้ต่อไม่ได้
function parseState(response, size) {
  const code = response.getResponseCode();
  if (code === 200 || code === 201) {
    const file = JSON.parse(response.getContentText());
    if (Number(file.size) !== size) throw new Error('ขนาดไฟล์ใน Drive ไม่ตรง');
    return { done: true, offset: size, id: file.id };
  }
  if (code === 308) {
    const range = header(response, 'Range');
    return { offset: range ? Number(range.split('-')[1]) + 1 : 0 };
  }
  if (code >= 500 || code === 429) throw new Error('Drive ไม่ว่างชั่วคราว (' + code + ')');
  return null;
}

function header(response, name) {
  const headers = response.getHeaders();
  const found = Object.keys(headers).find((k) => k.toLowerCase() === name.toLowerCase());
  return found ? headers[found] : null;
}
