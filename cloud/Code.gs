// ตัวรับคลิปจาก iPad เข้า Google Drive ของคุณเอง (Google Apps Script)
// วิธีติดตั้งอยู่ใน README.md หัวข้อ "สำรองขึ้น Google Drive"
//
// สคริปต์นี้เห็นเฉพาะไฟล์ที่ตัวเองสร้าง (สิทธิ์ drive.file) ไม่เห็นไฟล์อื่นใน Drive

const FOLDER_NAME = 'Wedding Video Guestbook';
const MAX_SIZE = 2 * 1024 * 1024 * 1024;

// กด Run ฟังก์ชันนี้ 1 ครั้ง แล้วคัดลอกรหัสจาก Execution log ไปใส่ในแอป
function setup() {
  const props = PropertiesService.getScriptProperties();
  if (!props.getProperty('folder')) {
    const folder = Drive.Files.create({ name: FOLDER_NAME, mimeType: 'application/vnd.google-apps.folder' });
    props.setProperty('folder', folder.id);
  }
  if (!props.getProperty('key')) {
    props.setProperty('key', Utilities.getUuid());
  }
  console.log('รหัสเชื่อมต่อ: ' + props.getProperty('key'));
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
  const key = props.getProperty('key');
  if (!key || request.key !== key) return { ok: false, error: 'bad-key' };

  if (request.action === 'ping') return ping();

  if (!/^[\w-]{10,64}$/.test(request.uid)) throw new Error('bad uid');
  const size = Number(request.size);
  if (!(size > 0 && size <= MAX_SIZE)) throw new Error('bad size');

  const slot = 'u_' + request.uid;
  const saved = JSON.parse(props.getProperty(slot) || 'null');
  if (saved && saved.done) return { ok: true, done: true, offset: size };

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

  if (state.done) props.setProperty(slot, JSON.stringify({ done: true }));
  return { ok: true, done: Boolean(state.done), offset: state.offset };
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
    return { done: true, offset: size };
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
