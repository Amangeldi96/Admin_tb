// Өчүрүлгөн жарнамалардан калган ички жазууларды тазалоо.
// Firestore'до документ өчкөндө анын подколлекциялары өзү өчпөйт: жарнама жок, бирок
// ads/{id}/viewers ж.б. калып, Console'до ID кыйшык тамга менен «бош» көрүнө берет.
import { collection, collectionGroup, getDocs, getDocsFromServer, writeBatch } from 'firebase/firestore';
import { db } from './firebase';

const SUBS = ['viewers', 'callers', 'whatsapp_users', 'rating_favorites'];
const KEY = 'tb_admin_orphans_cleaned_at';
const DAY_MS = 24 * 60 * 60 * 1000;

/** Күнүнө бир жолу иштейт (force менен — дароо). Кайтарат: өчүрүлгөн жазуулардын саны. */
export const cleanOrphans = async (force = false) => {
  const last = Number(localStorage.getItem(KEY) || 0);
  if (!force && Date.now() - last < DAY_MS) return 0;

  // Тирүү жарнамалардын тизмеси СЕРВЕРДЕН алынат — кэштеги толук эмес тизмеге ишенбейбиз.
  const alive = { ads: new Set(), vip_ads: new Set() };
  for (const name of ['ads', 'vip_ads']) {
    (await getDocsFromServer(collection(db, name))).docs.forEach((d) => alive[name].add(d.id));
  }

  const refs = [];
  for (const sub of SUBS) {
    const snap = await getDocs(collectionGroup(db, sub));
    snap.docs.forEach((d) => {
      const parent = d.ref.parent.parent; // ads/{id}
      const root = parent?.parent;        // ads
      // Тек гана түз ads/{id}/… жана vip_ads/{id}/… (башка жерлердеги окшош аттуу жыйнактарга тийбейбиз).
      if (!parent || !root || root.parent || !alive[root.id]) return;
      if (!alive[root.id].has(parent.id)) refs.push(d.ref);
    });
  }

  for (let i = 0; i < refs.length; i += 400) {
    const batch = writeBatch(db);
    refs.slice(i, i + 400).forEach((ref) => batch.delete(ref));
    await batch.commit();
  }
  localStorage.setItem(KEY, String(Date.now()));
  return refs.length;
};
