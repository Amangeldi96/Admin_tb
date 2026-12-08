// Купуялык: email жана сүрөт өчүрүү шилтемелери ачык окулган документтерде сакталбайт.
//  • userPrivate/{uid} — { email }: ээси жана админ гана окуйт;
//  • emailIndex/{sha256(email)} — { uid }: колдонмодогу «бул email катталганбы» текшерүүсү.
// Бул файл эски маалыматтарды панел ачылганда автоматтык түрдө көчүрүп/тазалап турат.
import { collection, deleteDoc, deleteField, doc, getDocs, getDocsFromServer, serverTimestamp, writeBatch } from 'firebase/firestore';
import { db } from './firebase';

const normalize = (email) => String(email || '').trim().toLowerCase();

export const emailKey = async (email) => {
  const bytes = await crypto.subtle.digest('SHA-256', new TextEncoder().encode(normalize(email)));
  return [...new Uint8Array(bytes)].map((b) => b.toString(16).padStart(2, '0')).join('');
};

const chunks = (list, size) => Array.from({ length: Math.ceil(list.length / size) }, (_, i) => list.slice(i * size, i * size + size));

/** uid → email (жабык жыйнактан). */
export const loadPrivateEmails = async () => {
  const snap = await getDocs(collection(db, 'userPrivate'));
  return Object.fromEntries(snap.docs.map((d) => [d.id, d.data().email || '']));
};

/**
 * Колдонуучулардын тизмеси: email жабык жыйнактан кошулат. Ачык профилде email калган
 * аккаунттар болсо — серверден так тизме алынып, email жабык жерге көчүрүлөт да, ачык
 * профилден өчүрүлөт. Кайтарат: email'и кошулган тизме.
 */
export const usersWithEmails = async (list, mapDocs) => {
  let users = list;
  if (users.some((u) => u.email)) {
    users = mapDocs(await getDocsFromServer(collection(db, 'users')), 'users');
    const legacy = users.filter((u) => normalize(u.email));
    for (const part of chunks(legacy, 150)) {
      const batch = writeBatch(db);
      for (const u of part) {
        const email = normalize(u.email);
        batch.set(doc(db, 'userPrivate', u.id), { email, updatedAt: serverTimestamp() });
        batch.set(doc(db, 'emailIndex', await emailKey(email)), { uid: u.id });
        batch.update(doc(db, 'users', u.id), { email: deleteField() });
      }
      await batch.commit();
    }
    // Бош email талаасы калгандар.
    const empty = users.filter((u) => 'email' in u && !normalize(u.email));
    for (const part of chunks(empty, 400)) {
      const batch = writeBatch(db);
      part.forEach((u) => batch.update(doc(db, 'users', u.id), { email: deleteField() }));
      await batch.commit();
    }
  }
  const emails = await loadPrivateEmails().catch(() => ({}));
  return users.map((u) => ({ ...u, email: normalize(u.email) || emails[u.id] || '' }));
};

const AD_SECRET_FIELDS = ['userEmail', 'imageDeleteUrls', 'paymentReceiptDeleteUrl', 'paymentReceiptImage'];

/** adId → чектин шилтемеси (жабык adReceipts жыйнагынан; App.jsx толтурат). */
export const receiptMap = {};
const cleaned = new Set();

/** Жарнамалардагы купуя талааларды тазалайт (эски колдонмо кайра жазып койсо да). */
export const stripAdSecrets = async (items) => {
  const dirty = items.filter((a) => a?.id && a._collection && !cleaned.has(`${a._collection}/${a.id}`) && AD_SECRET_FIELDS.some((f) => f in a));
  if (!dirty.length) return 0;
  dirty.forEach((a) => cleaned.add(`${a._collection}/${a.id}`));
  for (const part of chunks(dirty, 200)) {
    const batch = writeBatch(db);
    part.forEach((a) => {
      // Чек ачык жарнамадан жабык жыйнакка көчүрүлөт (эски колдонмо дагы эле жарнамага жазат).
      if (a.paymentReceiptImage) {
        receiptMap[a.id] = a.paymentReceiptImage;
        batch.set(doc(db, 'adReceipts', a.id), { userId: a.userId || '', collection: a._collection, url: a.paymentReceiptImage, createdAt: serverTimestamp() });
      }
      batch.update(doc(db, a._collection, a.id), Object.fromEntries(AD_SECRET_FIELDS.filter((f) => f in a).map((f) => [f, deleteField()])));
    });
    await batch.commit().catch((e) => { part.forEach((a) => cleaned.delete(`${a._collection}/${a.id}`)); throw e; });
  }
  return dirty.length;
};

/** Дүкөн документиндеги ээсинин email'и (ачык окулат) алынып салынат. */
export const stripBusinessEmails = async (businesses) => {
  const dirty = businesses.filter((b) => 'ownerEmail' in b && !cleaned.has(`businesses/${b.id}`));
  if (!dirty.length) return;
  dirty.forEach((b) => cleaned.add(`businesses/${b.id}`));
  const batch = writeBatch(db);
  dirty.slice(0, 400).forEach((b) => batch.update(doc(db, 'businesses', b.id), { ownerEmail: deleteField() }));
  await batch.commit();
};

/** Колдонуучу өчүрүлгөндө email кайра катталууга бошотулат. */
export const removeEmailRecords = async (uid, email) => {
  await deleteDoc(doc(db, 'userPrivate', uid)).catch(() => {});
  if (normalize(email)) await deleteDoc(doc(db, 'emailIndex', await emailKey(email))).catch(() => {});
};
