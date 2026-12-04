// Токтогул Базар — сүрөт жүктөөнүн камдык жолу (веб үчүн).
// ImgBB иштебей калганда браузер сүрөттү ушул жерге жөнөтөт, биз аны freeimage.host'ко өткөрөбүз.
// freeimage.host браузерден түз кабыл албайт (CORS жок), ошондуктан ортомчу керек.

export const config = { runtime: 'edge' };

const FREEIMAGE_URL = 'https://freeimage.host/api/1/upload?key=6d207e02198a847aa98d0a2a901485a5';
const MAX_BYTES = 4 * 1024 * 1024;
const ALLOWED_ORIGINS = [
  'https://reklamakg-73685.web.app',
  'https://reklamakg-73685.firebaseapp.com',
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

  const form = new FormData();
  form.append('source', file, 'image.jpg');
  form.append('format', 'json');

  try {
    const response = await fetch(FREEIMAGE_URL, { method: 'POST', body: form });
    const data = await response.json().catch(() => ({}));
    const url = data?.image?.url;
    if (!response.ok || !url) {
      return json({ success: false, error: { message: data?.error?.message || `Upstream ${response.status}` } }, 502, origin);
    }
    return json({ success: true, data: { url: String(url), delete_url: '' } }, 200, origin);
  } catch (error) {
    return json({ success: false, error: { message: String(error?.message || error) } }, 502, origin);
  }
}
