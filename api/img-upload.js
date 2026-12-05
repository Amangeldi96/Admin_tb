// Токтогул Базар — сүрөт жүктөөнүн камдык жолу (веб үчүн).
// ImgBB иштебей калганда браузер сүрөттү ушул жерге жөнөтөт: freeimage → pixhost → catbox.
// freeimage.host браузерден түз кабыл албайт (CORS жок), ошондуктан ортомчу керек.

export const config = { runtime: 'edge' };

const FREEIMAGE_URL = 'https://freeimage.host/api/1/upload?key=6d207e02198a847aa98d0a2a901485a5';
// Кээ бир серверлер UA'сыз (curl, бот) суроо-талапты «forbidden» деп кайтарат.
const UA = 'Mozilla/5.0 (compatible; ToktogulBazar/1.0; +https://reklamakg-73685.web.app)';
const PIXHOST_URL = 'https://api.pixhost.to/images';
const CATBOX_URL = 'https://catbox.moe/user/api.php';
const MAX_BYTES = 4 * 1024 * 1024;
const ALLOWED_ORIGINS = [
  'https://reklamakg-73685.web.app',
  'https://reklamakg-73685.firebaseapp.com',
  'https://toktogulbazar.web.app',
  'https://toktogulbazar.firebaseapp.com',
  'http://localhost:8081',
];

const corsHeaders = (origin) => ({
  'Access-Control-Allow-Origin': ALLOWED_ORIGINS.includes(origin) ? origin : ALLOWED_ORIGINS[0],
  'Access-Control-Allow-Methods': 'POST, OPTIONS',
  'Access-Control-Allow-Headers': 'Content-Type',
  'Access-Control-Max-Age': '86400',
  Vary: 'Origin',
});

const json = (body, status, origin) =>
  new Response(JSON.stringify(body), {
    status,
    headers: { 'Content-Type': 'application/json', 'Cache-Control': 'no-store', ...corsHeaders(origin) },
  });

export default async function handler(request) {
  const origin = request.headers.get('origin') || '';
  if (request.method === 'OPTIONS') return new Response(null, { status: 204, headers: corsHeaders(origin) });
  if (request.method !== 'POST') return json({ success: false, error: { message: 'POST only' } }, 405, origin);
  if (!ALLOWED_ORIGINS.includes(origin)) return json({ success: false, error: { message: 'Forbidden origin' } }, 403, origin);

  let file;
  try {
    file = (await request.formData()).get('image');
  } catch {
    return json({ success: false, error: { message: 'Bad form data' } }, 400, origin);
  }
  if (!file || typeof file === 'string' || !file.size) {
    return json({ success: false, error: { message: 'No image' } }, 400, origin);
  }
  if (file.size > MAX_BYTES) return json({ success: false, error: { message: 'Image too large' } }, 413, origin);
  if (file.type && !file.type.startsWith('image/')) {
    return json({ success: false, error: { message: 'Not an image' } }, 415, origin);
  }

  const errors = [];
  for (const upload of [toFreeimage, toPixhost, toCatbox]) {
    try {
      const url = await upload(file);
      if (url) return json({ success: true, data: { url, delete_url: '' } }, 200, origin);
    } catch (error) {
      errors.push(String(error?.message || error));
    }
  }
  return json({ success: false, error: { message: errors.join(' | ') || 'Upload failed' } }, 502, origin);
}

// 1) freeimage.host (iili.io). Кээ бир серверлердин IP'син бөгөттөйт — анда 2-жол.
async function toFreeimage(file) {
  const form = new FormData();
  form.append('source', file, 'image.jpg');
  form.append('format', 'json');
  const response = await fetch(FREEIMAGE_URL, { method: 'POST', body: form, headers: { 'User-Agent': UA } });
  const data = await response.json().catch(() => ({}));
  if (!response.ok || !data?.image?.url) throw new Error(`freeimage: ${data?.error?.message || response.status}`);
  return String(data.image.url);
}

// 2) pixhost.to — түз шилтеме: tN.pixhost.to/thumbs/... → imgN.pixhost.to/images/...
async function toPixhost(file) {
  const form = new FormData();
  form.append('img', file, 'image.jpg');
  form.append('content_type', '0');
  const response = await fetch(PIXHOST_URL, { method: 'POST', body: form, headers: { Accept: 'application/json', 'User-Agent': UA } });
  const data = await response.json().catch(() => ({}));
  const thumb = String(data?.th_url || '');
  const match = thumb.match(/^https:\/\/t(\d+)\.pixhost\.to\/thumbs\/(.+)$/);
  if (!response.ok || !match) throw new Error(`pixhost: ${data?.error_msg || response.status}`);
  return `https://img${match[1]}.pixhost.to/images/${match[2]}`;
}

// 3) catbox.moe — жооп жөн текст: https://files.catbox.moe/xxxx.jpg
async function toCatbox(file) {
  const form = new FormData();
  form.append('reqtype', 'fileupload');
  form.append('fileToUpload', file, 'image.jpg');
  const response = await fetch(CATBOX_URL, { method: 'POST', body: form, headers: { 'User-Agent': UA } });
  const url = (await response.text().catch(() => '')).trim();
  if (!response.ok || !/^https:\/\/files\.catbox\.moe\/\S+$/.test(url)) throw new Error(`catbox: ${response.status}`);
  return url;
}
