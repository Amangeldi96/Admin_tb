import { useEffect, useMemo, useState } from 'react';
import { Ban, Check, Crown, Eye, Image as ImageIcon, LayoutList, LoaderCircle, Receipt, Snowflake, Store, Trash2, X } from 'lucide-react';
import {
  collection,
  deleteDoc,
  deleteField,
  doc,
  getDocs,
  onSnapshot,
  orderBy,
  query,
  runTransaction,
  serverTimestamp,
  setDoc,
  Timestamp,
  updateDoc,
  where,
  writeBatch,
} from 'firebase/firestore';
import { auth, db } from './firebase';
import FastImg from './FastImg';
import { stripBusinessEmails } from './privacy';
import { askDialog, confirmDialog, promptDialog } from './dialog';
import ShopAdsBrowser, { isShopFrozen } from './ShopAds';
import './business.css';

// Мобилдик колдонмодогу utils/business.ts жана utils/seller-rating.ts менен бирдей.
const LEVELS = ['start', 'business', 'pro'];
const LEVEL_TITLES = { start: 'Старт', business: 'Бизнес', pro: 'PRO' };
const DEFAULT_PLANS = {
  start: { price: 300, dailyLimit: 10 },
  business: { price: 700, dailyLimit: 30 },
  pro: { price: 1500, dailyLimit: 100 },
};
const MONTH_DAYS = 30;
const DAY = 86_400_000;
const PRIOR_COUNT = 5;
const PRIOR_AVG = 4;

const toMs = (v) => v?.toMillis?.() || (typeof v?.seconds === 'number' ? v.seconds * 1000 : 0) || Number(v) || 0;
const fmt = (v) => {
  const ms = toMs(v);
  return ms ? new Date(ms).toLocaleDateString('ky-KG') : '—';
};
const bayes = (count, sum) => (count > 0 ? Math.round(((PRIOR_COUNT * PRIOR_AVG + sum) / (PRIOR_COUNT + count)) * 100) / 100 : 0);
const activeLevel = (b) => (b?.status === 'approved' && b.level && toMs(b.planUntil) > Date.now() ? b.level : null);

// Дүкөндүн пакеттеги жарнамасы саат/күн менен эсептелбейт: «чексиз» мөөнөт (2100-жыл) коюлат,
// ал эми көрүнүшү пакетке жараша — пакет бүтсө тоңдурулат, узартылса кайра чыгат
// (колдонмодогу utils/business.ts менен бирдей).
const SHOP_AD_EXPIRES_MS = Date.UTC(2100, 0, 1);
async function extendShopAds(uid) {
  const snap = await getDocs(query(collection(db, 'ads'), where('userId', '==', uid)));
  const batch = writeBatch(db);
  let n = 0;
  snap.docs.forEach((d) => {
    const ad = d.data();
    if (!ad.shopLevel || toMs(ad.expiresAt) >= SHOP_AD_EXPIRES_MS) return;
    batch.update(d.ref, { expiresAt: Timestamp.fromMillis(SHOP_AD_EXPIRES_MS) });
    n += 1;
  });
  if (n) await batch.commit();
  return n;
}

const TABS = [
  ['requests', 'Өтүнмөлөр'],
  ['payments', 'Төлөмдөр'],
  ['shops', 'Дүкөндөр'],
  ['plans', 'Пакеттер'],
  ['reviews', 'Пикирлер'],
];

export default function BusinessPage({ writeLog, flash, ads = [], deleteAd, users = [] }) {
  const [tab, setTab] = useState('requests');
  const [openShop, setOpenShop] = useState('');
  const [businesses, setBusinesses] = useState([]);
  const [payments, setPayments] = useState([]);
  const [image, setImage] = useState('');
  const [busy, setBusy] = useState('');

  useEffect(() => onSnapshot(collection(db, 'businesses'), (s) => setBusinesses(s.docs.map((d) => ({ id: d.id, ...d.data() }))), (e) => flash?.(`Дүкөндөр: ${e.message}`)), []); // eslint-disable-line react-hooks/exhaustive-deps
  useEffect(() => onSnapshot(collection(db, 'businessPayments'), (s) => setPayments(s.docs.map((d) => ({ id: d.id, ...d.data() })).sort((a, b) => toMs(b.createdAt) - toMs(a.createdAt))), (e) => flash?.(`Төлөмдөр: ${e.message}`)), []); // eslint-disable-line react-hooks/exhaustive-deps

  // Ээсинин email'и ачык документте сакталбайт — эскилери тазаланат.
  useEffect(() => { stripBusinessEmails(businesses).catch((e) => console.warn('Shop cleanup:', e)); }, [businesses]);

  const requests = businesses.filter((b) => b.status === 'pending').sort((a, b) => toMs(a.requestedAt) - toMs(b.requestedAt));
  const shops = businesses.filter((b) => b.status === 'approved' || b.status === 'suspended');
  const pendingPayments = payments.filter((p) => p.status === 'pending');

  const run = async (id, fn, ok) => {
    if (busy) return;
    setBusy(id);
    try {
      await fn();
      if (ok) flash?.(ok);
    } catch (e) {
      flash?.(`Ката: ${e.message}`);
    } finally {
      setBusy('');
    }
  };

  const approveBusiness = (b) =>
    run(b.id, async () => {
      await updateDoc(doc(db, 'businesses', b.id), { status: 'approved', rejectReason: '', approvedAt: serverTimestamp(), approvedBy: auth.currentUser?.email || '' });
      await writeLog?.('Бизнес аккаунт ырасталды', b.name);
    }, 'Дүкөн ырасталды');

  const rejectBusiness = async (b) => {
    const reason = await promptDialog('Өтүнмөнү четке кагуу', 'Себеби (колдонуучу көрөт)', 'Маалымат толук эмес', { tone: 'danger', confirmText: 'Четке кагуу', cancelText: 'Артка' });
    if (reason === null) return;
    run(b.id, async () => {
      await updateDoc(doc(db, 'businesses', b.id), { status: 'rejected', rejectReason: reason.trim() });
      await writeLog?.('Бизнес өтүнмө четке кагылды', `${b.name}: ${reason}`);
    }, 'Четке кагылды');
  };

  const toggleSuspend = async (b) => {
    if (b.status === 'suspended') {
      return run(b.id, async () => {
        await updateDoc(doc(db, 'businesses', b.id), { status: 'approved', rejectReason: '' });
        await writeLog?.('Дүкөн кайра ачылды', b.name);
      }, 'Дүкөн кайра ачылды');
    }
    const reason = await promptDialog(`«${b.name}» дүкөнүн токтотуу`, 'Себеби (✔ белгиси алынат, колдонуучу көрөт)', 'Эрежени бузган', { tone: 'danger', confirmText: 'Токтотуу', cancelText: 'Артка' });
    if (reason === null) return;
    run(b.id, async () => {
      await updateDoc(doc(db, 'businesses', b.id), { status: 'suspended', rejectReason: reason.trim() });
      await writeLog?.('Дүкөн токтотулду', `${b.name}: ${reason}`);
    }, 'Дүкөн токтотулду');
  };

  const grantPlan = async (b) => {
    const form = await askDialog({
      title: 'Пакет берүү',
      text: `«${b.name}» дүкөнүнө пакетти кол менен ачуу.`,
      fields: [
        { name: 'level', label: 'Деңгээл', type: 'select', options: LEVELS.map((l) => [l, LEVEL_TITLES[l]]), defaultValue: b.level || 'business' },
        { name: 'months', label: 'Канча айга? (1 ай = 30 күн)', type: 'select', options: [[1, '1 ай'], [2, '2 ай'], [3, '3 ай'], [6, '6 ай'], [12, '12 ай']], defaultValue: 1 },
      ],
      confirmText: 'Пакет берүү',
      cancelText: 'Артка',
    });
    if (!form) return;
    const level = String(form.level || '');
    const months = Number(form.months);
    const days = months * MONTH_DAYS;
    if (!LEVELS.includes(level) || !Number.isFinite(months) || months <= 0) return flash?.('Деңгээлди жана айды туура тандаңыз');
    run(b.id, async () => {
      const base = Math.max(Date.now(), b.level === level ? toMs(b.planUntil) : 0);
      const until = base + days * DAY;
      await updateDoc(doc(db, 'businesses', b.id), { level, planUntil: Timestamp.fromMillis(until) });
      await extendShopAds(b.id).catch(() => 0);
      await writeLog?.('Пакет кол менен берилди', `${b.name}: ${LEVEL_TITLES[level]} ${months} ай`);
    }, isShopFrozen(b) ? 'Пакет берилди — дүкөн жибиди, жарнамалар кайра чыкты' : 'Пакет берилди');
  };

  const approvePayment = (p) =>
    run(p.id, async () => {
      let until = 0;
      await runTransaction(db, async (tx) => {
        const ref = doc(db, 'businesses', p.uid);
        const pay = doc(db, 'businessPayments', p.id);
        const [snap, paySnap] = await Promise.all([tx.get(ref), tx.get(pay)]);
        if (!snap.exists()) throw new Error('Дүкөн табылган жок');
        if (paySnap.data()?.status !== 'pending') throw new Error('Бул төлөм мурун каралган');
        const b = snap.data();
        // Ошол эле деңгээл узартылса — калган күндөргө кошулат; башка деңгээл болсо — бүгүндөн.
        const base = Math.max(Date.now(), b.level === p.level ? toMs(b.planUntil) : 0);
        until = base + Number(p.months || 1) * MONTH_DAYS * DAY;
        tx.update(ref, { level: p.level, planUntil: Timestamp.fromMillis(until) });
        tx.update(pay, { status: 'approved', reviewedAt: serverTimestamp(), reviewedBy: auth.currentUser?.email || '' });
      });
      if (until) await extendShopAds(p.uid).catch(() => 0);
      await writeLog?.('Бизнес пакет ырасталды', `${p.shopName}: ${LEVEL_TITLES[p.level]} · ${p.months} ай · ${p.amount} сом`);
    }, 'Пакет ачылды');

  // Бизнес аккаунтту толук жокко чыгаруу: дүкөн өчөт, колдонуучу кадимки сатуучу болуп калат.
  // Жарнамаларындагы 🏪 белгиси, пакет жана тоңдуруу алынат; пакеттеги жарнамалар кадимки
  // жарнамадай 3 күндөн кийин өчөт. Төлөмдөр тарыхы калат.
  const cancelBusiness = async (b) => {
    const ok = await confirmDialog(
      'Бизнес аккаунтту жокко чыгарасызбы?',
      `«${b.name}» дүкөнү өчүрүлөт: пакет, папкалар, галерея, дүкөн барагы жана бардык бизнес функциялары жоголот. Колдонуучу кадимки аккаунт болуп калат, жарнамалары кадимки жарнамадай 3 күн туруп өчөт. Кайра ачуу үчүн ал жаңы өтүнмө бериши керек.`,
      { confirmText: 'Ооба, жокко чыгаруу', cancelText: 'Артка' },
    );
    if (!ok) return;
    run(b.id, async () => {
      const ads = await getDocs(query(collection(db, 'ads'), where('userId', '==', b.id)));
      const strip = { sellerType: deleteField(), shopName: deleteField(), shopLogo: deleteField(), shopLevel: deleteField(), frozen: deleteField() };
      const regularUntil = Timestamp.fromMillis(Date.now() + 3 * DAY);
      for (let i = 0; i < ads.docs.length; i += 400) {
        const batch = writeBatch(db);
        ads.docs.slice(i, i + 400).forEach((d) => {
          const ad = d.data();
          if (ad.sellerType === 'business' || ad.shopName || ad.shopLevel || ad.frozen !== undefined) {
            batch.update(d.ref, ad.shopLevel || toMs(ad.expiresAt) > Date.now() + 3 * DAY ? { ...strip, expiresAt: regularUntil } : strip);
          }
        });
        await batch.commit();
      }
      await deleteDoc(doc(db, 'businesses', b.id));
      await writeLog?.('Бизнес аккаунт жокко чыгарылды', b.name);
    }, 'Бизнес аккаунт жокко чыгарылды');
  };

  const rejectPayment = async (p) => {
    const reason = await promptDialog('Төлөмдү четке кагуу', 'Себеби (колдонуучу көрөт)', 'Төлөм табылган жок', { tone: 'danger', confirmText: 'Четке кагуу', cancelText: 'Артка' });
    if (reason === null) return;
    run(p.id, async () => {
      await updateDoc(doc(db, 'businessPayments', p.id), { status: 'rejected', rejectReason: reason.trim(), reviewedAt: serverTimestamp() });
      await writeLog?.('Бизнес төлөм четке кагылды', `${p.shopName}: ${reason}`);
    }, 'Төлөм четке кагылды');
  };

  // Төлөмдүн жазуусун тизмеден биротоло өчүрүү (дүкөндүн пакетине таасир этпейт).
  const deletePayment = async (p) => {
    const ok = await confirmDialog(
      'Төлөмдү өчүрөсүзбү?',
      `«${p.shopName || p.email || 'Төлөм'}» — ${p.months} ай · ${p.amount} сом. Жазуу чеги менен кошо биротоло өчөт, кайтарылбайт.${p.status === 'pending' ? ' Бул төлөм али текшериле элек!' : ' Дүкөндүн ачылган пакети өзгөрбөйт.'}`,
      { confirmText: 'Ооба, өчүрүү', cancelText: 'Артка' },
    );
    if (!ok) return;
    run(p.id, async () => {
      await deleteDoc(doc(db, 'businessPayments', p.id));
      await writeLog?.('Бизнес төлөм өчүрүлдү', `${p.shopName || p.email || p.id}: ${p.amount} сом`);
    }, 'Төлөм өчүрүлдү');
  };

  return (
    <>
      <header className="page-title">
        <div>
          <h1>Бизнес аккаунттар</h1>
          <p className="subtitle">Өтүнмөлөр, пакет төлөмдөрү, дүкөндөр, баалар жана пикирлер</p>
        </div>
      </header>
      <ShopsSwitch writeLog={writeLog} flash={flash} />
      <div className="biz-tabs">
        {TABS.map(([id, label]) => {
          const count = id === 'requests' ? requests.length : id === 'payments' ? pendingPayments.length : 0;
          return (
            <button key={id} className={tab === id ? 'active' : ''} onClick={() => { setTab(id); setOpenShop(''); }}>
              {label}
              {count > 0 && <em>{count}</em>}
            </button>
          );
        })}
      </div>

      {tab === 'requests' && (
        <div className="biz-grid">
          {requests.map((b) => (
            <article className="biz-card" key={b.id}>
              <ShopHead b={b} />
              <dl>
                <dt>Категория</dt><dd>{b.category || '—'}</dd>
                <dt>Дарек</dt><dd>{b.address || '—'}</dd>
                <dt>Телефон</dt><dd>{b.phone || '—'}</dd>
                <dt>Почта</dt><dd>{b.ownerEmail || users.find((u) => u.id === b.id)?.email || b.id}</dd>
                <dt>Убакыт</dt><dd>{b.hours ? `${b.hours.open}–${b.hours.close}` : '—'}</dd>
                <dt>Жөнөтүлдү</dt><dd>{fmt(b.requestedAt)}</dd>
              </dl>
              {b.description && <p className="biz-desc">{b.description}</p>}
              <div className="biz-actions">
                <button className="biz-btn green" disabled={busy === b.id} onClick={() => approveBusiness(b)}>{busy === b.id ? <LoaderCircle className="spin" /> : <Check />}Ырастоо</button>
                <button className="biz-btn red" disabled={busy === b.id} onClick={() => rejectBusiness(b)}><X />Четке кагуу</button>
              </div>
            </article>
          ))}
          {!requests.length && <p className="biz-empty">Жаңы өтүнмө жок</p>}
        </div>
      )}

      {tab === 'payments' && (
        <div className="biz-grid">
          {payments.map((p) => (
            <article className={`biz-card ${p.status !== 'pending' ? 'muted' : ''}`} key={p.id}>
              <div className="biz-pay">
                <button className="biz-receipt" onClick={() => p.receiptImage && setImage(p.receiptImage)}>
                  {p.receiptImage ? <FastImg src={p.receiptImage} alt="Чек" /> : <ImageIcon />}
                </button>
                <div>
                  <b>{p.shopName || p.email}</b>
                  <span className={`biz-level ${p.level}`}>{LEVEL_TITLES[p.level] || p.level}</span>
                  <p>{`${p.months} ай · `}<strong>{`${p.amount} сом`}</strong></p>
                  <small>{fmt(p.createdAt)} · {p.email}</small>
                  {p.status !== 'pending' && <small className={p.status === 'approved' ? 'ok' : 'bad'}>{p.status === 'approved' ? '✔ Ырасталган' : `✖ Четке кагылган${p.rejectReason ? `: ${p.rejectReason}` : ''}`}</small>}
                </div>
              </div>
              <div className="biz-actions">
                {p.status === 'pending' && (
                  <>
                    <button className="biz-btn green" disabled={busy === p.id} onClick={() => approvePayment(p)}>{busy === p.id ? <LoaderCircle className="spin" /> : <Receipt />}Төлөм келди — ачуу</button>
                    <button className="biz-btn red" disabled={busy === p.id} onClick={() => rejectPayment(p)}><X />Четке кагуу</button>
                  </>
                )}
                <button className="biz-btn red" disabled={busy === p.id} onClick={() => deletePayment(p)}><Trash2 />Өчүрүү</button>
              </div>
            </article>
          ))}
          {!payments.length && <p className="biz-empty">Төлөм жок</p>}
        </div>
      )}

      {tab === 'shops' && openShop && (
        <ShopAdsBrowser ads={ads} deleteAd={deleteAd} writeLog={writeLog} flash={flash} initialShop={openShop} onExit={() => setOpenShop('')} />
      )}

      {tab === 'shops' && !openShop && (
        <div className="biz-grid">
          {shops.map((b) => {
            const level = activeLevel(b);
            const frozen = isShopFrozen(b);
            const count = ads.filter((ad) => ad.userId === b.id && (!ad._collection || ad._collection === 'ads')).length;
            return (
              <article className={`biz-card ${frozen ? 'frozen' : ''}`} key={b.id}>
                <ShopHead b={b} />
                <p className="biz-plan">
                  {b.status === 'suspended'
                    ? <span className="bad">⛔ Токтотулган{b.rejectReason ? `: ${b.rejectReason}` : ''}</span>
                    : level
                      ? <><span className={`biz-level ${level}`}>{LEVEL_TITLES[level]}</span> {fmt(b.planUntil)} чейин</>
                      : frozen
                        ? <span className="ice"><Snowflake />Тоңдурулган — пакет {fmt(b.planUntil)} бүткөн. Жарнамалары элге көрүнбөйт.</span>
                        : <span className="bad">Пакет жок</span>}
                </p>
                <p className="biz-desc">{`Папка: ${(b.folders || []).length} · Галерея: ${(b.gallery || []).length} · ${b.phone || ''}`}</p>
                <div className="biz-actions">
                  <button className="biz-btn" onClick={() => setOpenShop(b.id)}><LayoutList />Жарнамалары ({count})</button>
                  <button className={`biz-btn ${frozen ? 'green' : ''}`} disabled={busy === b.id} onClick={() => grantPlan(b)}><Crown />{frozen ? 'Узартуу (жибитүү)' : 'Пакет берүү'}</button>
                  <button className={`biz-btn ${b.status === 'suspended' ? 'green' : 'red'}`} disabled={busy === b.id} onClick={() => toggleSuspend(b)}>{b.status === 'suspended' ? <Check /> : <X />}{b.status === 'suspended' ? 'Кайра ачуу' : 'Токтотуу'}</button>
                  <button className="biz-btn danger-fill" disabled={busy === b.id} onClick={() => cancelBusiness(b)}><Ban />Жокко чыгаруу</button>
                </div>
              </article>
            );
          })}
          {!shops.length && <p className="biz-empty">Ырасталган дүкөн жок</p>}
        </div>
      )}

      {tab === 'plans' && <PlansEditor writeLog={writeLog} flash={flash} />}
      {tab === 'reviews' && <SellerReviews writeLog={writeLog} flash={flash} businesses={businesses} />}

      {image && (
        <div className="modal-backdrop" onMouseDown={(e) => e.target === e.currentTarget && setImage('')}>
          <div className="biz-image"><FastImg w={1400} src={image} alt="Чек" /><button className="outline" onClick={() => setImage('')}>Жабуу</button></div>
        </div>
      )}
    </>
  );
}

function ShopHead({ b }) {
  return (
    <div className="biz-head">
      {b.logo ? <FastImg src={b.logo} alt="" /> : <i><Store /></i>}
      <div>
        <b>{b.name || 'Аты жок'}</b>
        <span>{b.category || ''}</span>
      </div>
    </div>
  );
}

/** Колдонмодогу «Жарнамалар / Дүкөндөр» менюсун күйгүзүп-өчүргүч (settings/businessPlans.shopsEnabled). */
function ShopsSwitch({ writeLog, flash }) {
  const [enabled, setEnabled] = useState(null);
  const [saving, setSaving] = useState(false);
  const ref = doc(db, 'settings', 'businessPlans');

  // eslint-disable-next-line react-hooks/exhaustive-deps
  useEffect(() => onSnapshot(ref, (s) => setEnabled(s.data()?.shopsEnabled !== false), (e) => flash?.(e.message)), []);

  const toggle = async () => {
    if (enabled === null || saving) return;
    const next = !enabled;
    if (!next && !(await confirmDialog('Дүкөндөр бөлүмүн өчүрөсүзбү?', 'Колдонмодо «Жарнамалар / Дүкөндөр» менюсу жоголот, баарына жарнамалар гана көрүнөт. Дүкөндөр менен товарлар өчпөйт — кайра күйгүзсөңүз баары ордуна келет.', { confirmText: 'Ооба, өчүрүү', cancelText: 'Артка' }))) return;
    setSaving(true);
    try {
      await setDoc(ref, { shopsEnabled: next }, { merge: true });
      await writeLog?.(next ? 'Дүкөндөр бөлүмү күйгүзүлдү' : 'Дүкөндөр бөлүмү өчүрүлдү', '');
      flash?.(next ? 'Дүкөндөр бөлүмү күйгүзүлдү' : 'Дүкөндөр бөлүмү өчүрүлдү');
    } catch (e) {
      flash?.(`Ката: ${e.message}`);
    } finally {
      setSaving(false);
    }
  };

  return (
    <div className={`shops-switch ${enabled === false ? 'off' : ''}`}>
      <i><Store /></i>
      <div>
        <b>Дүкөндөр бөлүмү</b>
        <span>{enabled === null ? 'Жүктөлүүдө…' : enabled ? 'Күйүк — колдонмодо «Жарнамалар / Дүкөндөр» менюсу көрүнөт' : 'Өчүк — колдонмодо жарнамалар гана көрүнөт'}</span>
      </div>
      <button type="button" role="switch" aria-checked={enabled === true} aria-label="Дүкөндөр бөлүмү" disabled={enabled === null || saving} className={enabled ? 'on' : ''} onClick={toggle}><em /></button>
    </div>
  );
}

function PlansEditor({ writeLog, flash }) {
  const [plans, setPlans] = useState(null);
  const [saving, setSaving] = useState(false);
  const ref = doc(db, 'settings', 'businessPlans');

  useEffect(() => onSnapshot(ref, (s) => {
    const raw = s.data() || {};
    const next = {};
    LEVELS.forEach((l) => { next[l] = { ...DEFAULT_PLANS[l], ...(raw[l] || {}) }; });
    setPlans(next);
  // eslint-disable-next-line react-hooks/exhaustive-deps
  }, (e) => flash?.(e.message)), []);

  if (!plans) return <p className="biz-empty"><LoaderCircle className="spin" /></p>;

  const set = (level, key, value) => setPlans((p) => ({ ...p, [level]: { ...p[level], [key]: value } }));
  const save = async () => {
    const clean = {};
    for (const l of LEVELS) {
      const price = Math.round(Number(plans[l].price));
      const dailyLimit = Math.round(Number(plans[l].dailyLimit));
      if (!(price > 0) || !(dailyLimit > 0)) return flash?.(`${LEVEL_TITLES[l]}: баа жана лимит 0дөн чоң болушу керек`);
      clean[l] = { price, dailyLimit };
    }
    setSaving(true);
    try {
      // merge: башка талаалар (productLimit ж.б.) өчүп кетпейт.
      await setDoc(ref, clean, { merge: true });
      await writeLog?.('Бизнес пакеттердин баасы өзгөрдү', LEVELS.map((l) => `${LEVEL_TITLES[l]} ${clean[l].price} сом/${clean[l].dailyLimit}`).join(', '));
      flash?.('Пакеттер сакталды');
    } catch (e) {
      flash?.(`Ката: ${e.message}`);
    } finally {
      setSaving(false);
    }
  };

  return (
    <div className="biz-plans">
      {LEVELS.map((l) => (
        <article className="biz-card" key={l}>
          <span className={`biz-level ${l}`}>{LEVEL_TITLES[l]}</span>
          <label>Айлык баа (сом)<input type="number" min="1" value={plans[l].price} onChange={(e) => set(l, 'price', e.target.value)} /></label>
          <label>Күнүнө жарнама<input type="number" min="1" value={plans[l].dailyLimit} onChange={(e) => set(l, 'dailyLimit', e.target.value)} /></label>
          <small>3 ай — 10% арзан, 6 ай — 15% арзан (колдонмо өзү эсептейт).</small>
        </article>
      ))}
      <button className="biz-btn green big" disabled={saving} onClick={save}>{saving ? <LoaderCircle className="spin" /> : <Check />}Сактоо</button>
    </div>
  );
}

function SellerReviews({ writeLog, flash, businesses }) {
  const [rows, setRows] = useState(null);
  const [busy, setBusy] = useState('');
  const [filter, setFilter] = useState('all');
  const names = useMemo(() => Object.fromEntries(businesses.map((b) => [b.id, b.name])), [businesses]);

  const load = async () => {
    try {
      const sellers = await getDocs(collection(db, 'sellerReviews'));
      const all = [];
      for (const s of sellers.docs) {
        const reviews = await getDocs(query(collection(db, 'sellerReviews', s.id, 'reviews'), orderBy('createdAt', 'desc')));
        reviews.docs.forEach((r) => all.push({ sellerId: s.id, stats: s.data(), id: r.id, ...r.data() }));
      }
      setRows(all.sort((a, b) => toMs(b.createdAt) - toMs(a.createdAt)));
    } catch (e) {
      flash?.(`Пикирлер: ${e.message}`);
      setRows([]);
    }
  };
  // eslint-disable-next-line react-hooks/exhaustive-deps
  useEffect(() => { load(); }, []);

  const remove = async (r) => {
    if (!(await confirmDialog('Пикирди өчүрөсүзбү?', `«${r.userName}» пикири өчүрүлөт. Сатуучунун баасы кайра эсептелет.`, { confirmText: 'Ооба, өчүрүү', cancelText: 'Артка' }))) return;
    setBusy(r.id + r.sellerId);
    try {
      await runTransaction(db, async (tx) => {
        const statsRef = doc(db, 'sellerReviews', r.sellerId);
        const reviewRef = doc(db, 'sellerReviews', r.sellerId, 'reviews', r.id);
        const [stats, review] = await Promise.all([tx.get(statsRef), tx.get(reviewRef)]);
        if (!review.exists()) return;
        const s = stats.data() || {};
        const count = Math.max(0, Number(s.count || 0) - 1);
        const sum = Math.max(0, Number(s.sum || 0) - Number(review.data().rating || 0));
        const score = bayes(count, count ? sum : 0);
        tx.delete(reviewRef);
        tx.set(statsRef, { count, sum: count ? sum : 0, score, topSeller: count >= 5 && score >= 4.3 && Boolean(s.topSeller), updatedAt: serverTimestamp() }, { merge: true });
      });
      await writeLog?.('Пикир өчүрүлдү', `${r.userName}: ${r.rating}★ — ${r.text || ''}`);
      flash?.('Пикир өчүрүлдү');
      setRows((list) => list.filter((x) => !(x.id === r.id && x.sellerId === r.sellerId)));
    } catch (e) {
      flash?.(`Ката: ${e.message}`);
    } finally {
      setBusy('');
    }
  };

  if (!rows) return <p className="biz-empty"><LoaderCircle className="spin" /></p>;
  const lowSellers = [...new Map(rows.filter((r) => Number(r.stats?.count) >= 5 && Number(r.stats?.score) < 3).map((r) => [r.sellerId, r])).values()];
  const shown = filter === 'low' ? rows.filter((r) => Number(r.rating) <= 2) : rows;

  return (
    <>
      {lowSellers.length > 0 && (
        <div className="biz-warn">⚠️ Төмөн баалуу сатуучулар (5+ пикир, 3.0★тен төмөн): {lowSellers.map((r) => `${names[r.sellerId] || r.sellerId.slice(0, 6)} (${Number(r.stats.score).toFixed(2)})`).join(', ')}</div>
      )}
      <div className="biz-tabs small">
        <button className={filter === 'all' ? 'active' : ''} onClick={() => setFilter('all')}>Баары ({rows.length})</button>
        <button className={filter === 'low' ? 'active' : ''} onClick={() => setFilter('low')}>1–2★</button>
        <button onClick={() => { setRows(null); load(); }}><Eye />Жаңылоо</button>
      </div>
      <div className="biz-grid">
        {shown.map((r) => (
          <article className="biz-card" key={r.sellerId + r.id}>
            <div className="biz-review-top">
              <b>{r.userName || 'Колдонуучу'}</b>
              <span className="stars">{'★'.repeat(Number(r.rating) || 0)}{'☆'.repeat(5 - (Number(r.rating) || 0))}</span>
            </div>
            <small>{`Сатуучу: ${names[r.sellerId] || r.sellerId.slice(0, 8)} · ★ ${Number(r.stats?.score || 0).toFixed(2)} (${r.stats?.count || 0})`}</small>
            {r.adTitle && <small>{`Жарнама: ${r.adTitle}`}</small>}
            {r.text && <p className="biz-desc">{r.text}</p>}
            <small>{fmt(r.createdAt)}</small>
            <div className="biz-actions">
              <button className="biz-btn red" disabled={busy === r.id + r.sellerId} onClick={() => remove(r)}><Trash2 />Өчүрүү</button>
            </div>
          </article>
        ))}
        {!shown.length && <p className="biz-empty">Пикир жок</p>}
      </div>
    </>
  );
}

