// Толук өчүрүү жана калдыктарды тазалоо.
// Firestore'до документ өчкөндө анын подколлекциялары өзү өчпөйт: документ жок, бирок ичиндеги
// жазуулар калып, Console'до ID кыйшык тамга менен «бош» көрүнө берет. Бул файл:
//  • колдонуучу өчүрүлгөндө ага тиешелүү бардык жазууларды кошо өчүрөт (deleteUserLeftovers);
//  • мурун өчүрүлгөн жарнама/колдонуучулардан калган калдыктарды күнүнө бир жолу тазалайт (cleanOrphans).
import { collection, collectionGroup, deleteDoc, doc, getDocs, getDocsFromServer, query, where, writeBatch } from 'firebase/firestore';
import { db } from './firebase';

const KEY = 'tb_admin_orphans_cleaned_at_v3';
const DAY_MS = 24 * 60 * 60 * 1000;

const deleteAll = async (refs) => {
  for (let i = 0; i < refs.length; i += 400) {
    const chunk = refs.slice(i, i + 400);
    try {
      const batch = writeBatch(db);
      chunk.forEach((ref) => batch.delete(ref));
      await batch.commit();
    } catch {
      // Бирөөсүнө уруксат жок болсо бүт топ түшөт — анда бирден аракет кылабыз.
      await Promise.all(chunk.map((ref) => deleteDoc(ref).catch(() => {})));
    }
  }
};

const refsOf = async (ref) => {
  try {
    return (await getDocs(ref)).docs.map((d) => d.ref);
  } catch (e) {
    console.warn('Окулбай калды:', e.message);
    return [];
  }
};

/** Сатуучунун пикирлери: ичиндеги пикирлер, байланыш белгилери жана жыйынтык документи. */
const sellerReviewRefs = async (sellerId) => [
  ...(await refsOf(collection(db, 'sellerReviews', sellerId, 'reviews'))),
  ...(await refsOf(collection(db, 'sellerReviews', sellerId, 'contacts'))),
  doc(db, 'sellerReviews', sellerId),
];

/**
 * Колдонуучу өчүрүлгөндө: жарнамаларынан жана профилинен тышкары калган бардык жазуулары.
 * (Заказдар калтырылат — алар экинчи тараптын да тарыхы.)
 */
export const deleteUserLeftovers = async (uid) => {
  const refs = [
    ...(await sellerReviewRefs(uid)),
    ...(await refsOf(query(collection(db, 'businessPayments'), where('uid', '==', uid)))),
    doc(db, 'dailyAdUsage', uid),
    doc(db, 'sellerPrivileges', uid),
    doc(db, 'businesses', uid),
  ];
  await deleteAll(refs);
};

/** Күнүнө бир жолу иштейт (force менен — дароо). Кайтарат: өчүрүлгөн жазуулардын саны. */
export const cleanOrphans = async (force = false) => {
  const last = Number(localStorage.getItem(KEY) || 0);
  if (!force && Date.now() - last < DAY_MS) return 0;

  // Тирүү жазуулардын тизмеси СЕРВЕРДЕН алынат — кэштеги толук эмес тизмеге ишенбейбиз.
  const alive = {};
  for (const name of ['ads', 'vip_ads', 'users', 'businesses', 'userPrivate']) {
    alive[name] = new Set((await getDocsFromServer(collection(db, name))).docs.map((d) => d.id));
  }
  if (!alive.users.size) return 0; // тизме бош келсе — эч нерсеге тийбейбиз
  // Колдонуучу «бар» деп эсептелет: профили, жабык жазуусу же дүкөнү болсо.
  const sellerExists = (id) => alive.users.has(id) || alive.userPrivate.has(id) || alive.businesses.has(id);

  const refs = [];
  const deadSellers = new Set();
  for (const sub of ['viewers', 'callers', 'whatsapp_users', 'rating_favorites', 'reviews', 'contacts', 'favorites']) {
    let snap;
    try {
      snap = await getDocs(collectionGroup(db, sub));
    } catch (e) {
      console.warn(`${sub} окулбай калды:`, e.message);
      continue;
    }
    snap.docs.forEach((d) => {
      const parent = d.ref.parent.parent; // мис. ads/{id}
      const root = parent?.parent;        // мис. ads
      if (!parent || !root || root.parent) return; // түз биринчи деңгээлдегилер гана
      if (root.id === 'ads' || root.id === 'vip_ads') {
        if (!alive[root.id].has(parent.id)) refs.push(d.ref);
      } else if (root.id === 'users') {
        // Өчүрүлгөн колдонуучунун тандалмалары жана өчүрүлгөн жарнамалардын тандалмадагы көчүрмөлөрү.
        if (!sellerExists(parent.id) || (!alive.ads.has(d.id) && !alive.vip_ads.has(d.id))) refs.push(d.ref);
      } else if (root.id === 'sellerReviews' && !sellerExists(parent.id)) {
        refs.push(d.ref);
        deadSellers.add(parent.id);
      }
    });
  }

  // Жок колдонуучулардын жыйынтык документтери жана күндүк эсептери.
  (await refsOf(collection(db, 'sellerReviews'))).forEach((ref) => { if (!sellerExists(ref.id)) deadSellers.add(ref.id); });
  deadSellers.forEach((id) => refs.push(doc(db, 'sellerReviews', id)));
  (await refsOf(collection(db, 'dailyAdUsage'))).forEach((ref) => { if (!sellerExists(ref.id)) refs.push(ref); });
  // Жарнамасы жок төлөм чектери.
  (await refsOf(collection(db, 'adReceipts'))).forEach((ref) => { if (!alive.ads.has(ref.id) && !alive.vip_ads.has(ref.id)) refs.push(ref); });

  await deleteAll(refs);
  localStorage.setItem(KEY, String(Date.now()));
  return refs.length;
};
