// Токтогул Базар — колдонуучунун Firebase Authentication аккаунтун өчүрүү (админ панел үчүн).
//
// Браузерден башка адамдын Auth аккаунтун өчүрүү мүмкүн эмес — ал серверден гана жасалат.
// Firebase'дин Cloud Functions'у акылуу тарифти талап кылат, ошондуктан бул акысыз Vercel функциясы.
//
// Коргоо: суроо жөнөткөн адамдын Firebase белгиси (ID token) Google'дун өзүнөн текшерилет —
// email'и ырасталган админ гана өчүрө алат. Башка эч ким бул даректи колдоно албайт.
//
// Жөндөө (Vercel → Project → Settings → Environment Variables):
//   FIREBASE_SERVICE_ACCOUNT — Firebase Console → Project settings → Service accounts →
//   «Generate new private key» баскычы берген JSON файлдын толук мазмуну.
import crypto from 'node:crypto';

const ADMIN_EMAILS = ['hobbyplus312@gmail.com', 'smagilov91@gmail.com'];
// Веб-ачкыч жашыруун эмес (браузердеги кодго да кирет); Vercel функциясына .env жетпегендиктен ушул жерде турат.
const API_KEY = process.env.VITE_FIREBASE_API_KEY || process.env.FIREBASE_API_KEY || 'AIzaSyBenpNQgGHz8hW9nfFVxXqdbTva4b_oiUI';

const b64url = (input) => Buffer.from(input).toString('base64').replace(/=+$/, '').replace(/\+/g, '-').replace(/\//g, '_');

/** Кызмат аккаунтунун ачкычы менен Google'дан убактылуу кирүү белгисин алат. */
async function accessToken(account) {
  const now = Math.floor(Date.now() / 1000);
  const header = b64url(JSON.stringify({ alg: 'RS256', typ: 'JWT' }));
  const claims = b64url(JSON.stringify({
    iss: account.client_email,
    scope: 'https://www.googleapis.com/auth/identitytoolkit',
    aud: account.token_uri || 'https://oauth2.googleapis.com/token',
    iat: now,
    exp: now + 600,
  }));
  const signature = crypto.createSign('RSA-SHA256').update(`${header}.${claims}`).sign(account.private_key);
  const assertion = `${header}.${claims}.${b64url(signature)}`;
  const response = await fetch(account.token_uri || 'https://oauth2.googleapis.com/token', {
    method: 'POST',
    headers: { 'Content-Type': 'application/x-www-form-urlencoded' },
    body: new URLSearchParams({ grant_type: 'urn:ietf:params:oauth:grant-type:jwt-bearer', assertion }),
  });
  const data = await response.json();
  if (!response.ok || !data.access_token) throw new Error('service-account');
  return data.access_token;
}

/** Суроо жөнөткөн адам — email'и ырасталган админби? (Белгини Google өзү текшерет.) */
async function callerOf(idToken) {
  const response = await fetch(`https://identitytoolkit.googleapis.com/v1/accounts:lookup?key=${API_KEY}`, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({ idToken }),
  });
  if (!response.ok) return null;
  const user = (await response.json()).users?.[0];
  if (!user || user.emailVerified !== true) return null;
  return ADMIN_EMAILS.includes(String(user.email || '').toLowerCase()) ? user : null;
}

export default async function handler(req, res) {
  res.setHeader('Cache-Control', 'no-store');
  if (req.method !== 'POST') return res.status(405).json({ ok: false, error: 'POST only' });

  const idToken = String(req.headers.authorization || '').replace(/^Bearer\s+/i, '');
  const uid = String(req.body?.uid || '').trim();
  if (!idToken || !/^[A-Za-z0-9_-]{6,128}$/.test(uid)) return res.status(400).json({ ok: false, error: 'bad-request' });

  let account;
  try {
    account = JSON.parse(process.env.FIREBASE_SERVICE_ACCOUNT || '');
  } catch {
    account = null;
  }
  if (!account?.private_key || !account?.client_email || !account?.project_id || !API_KEY) {
    return res.status(501).json({ ok: false, error: 'not-configured' });
  }

  const caller = await callerOf(idToken).catch(() => null);
  if (!caller) return res.status(403).json({ ok: false, error: 'forbidden' });
  if (caller.localId === uid) return res.status(400).json({ ok: false, error: 'self' });

  try {
    const token = await accessToken(account);
    const response = await fetch(`https://identitytoolkit.googleapis.com/v1/projects/${account.project_id}/accounts:delete`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json', Authorization: `Bearer ${token}` },
      body: JSON.stringify({ localId: uid }),
    });
    if (response.ok) return res.status(200).json({ ok: true });
    const message = (await response.json().catch(() => ({})))?.error?.message || '';
    // Аккаунт мурунтан эле жок болсо — максат аткарылды.
    if (/USER_NOT_FOUND/.test(message)) return res.status(200).json({ ok: true, missing: true });
    return res.status(502).json({ ok: false, error: 'auth-delete-failed' });
  } catch {
    return res.status(502).json({ ok: false, error: 'service-account' });
  }
}
