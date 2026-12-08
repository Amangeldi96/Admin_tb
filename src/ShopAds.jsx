import { useEffect, useMemo, useState } from 'react';
import FastImg from './FastImg';
import { ArrowLeft, ChevronRight, Eye, EyeOff, ImageOff, LoaderCircle, Snowflake, Store, Trash2 } from 'lucide-react';
import { collection, onSnapshot, updateDoc, doc } from 'firebase/firestore';
import { db } from './firebase';
import { confirmDialog } from './dialog';
import './business.css';

// Дүкөндөрдүн жарнамалары өзүнчө: дүкөндүн тизмеси → ичине кирсең ошол дүкөндүн жарнамалары.
// Админ ар бир жарнаманы тоңдуруп (элге көрүнбөйт) же кайра иштетип, же түбөлүк өчүрө алат.
// Мобилдик колдонмодогу utils/business.ts (isAdHiddenByShop) менен бирдей эреже.

const LEVEL_TITLES = { start: 'Старт', business: 'Бизнес', pro: 'PRO' };
const toMs = (v) => v?.toMillis?.() || (typeof v?.seconds === 'number' ? v.seconds * 1000 : 0) || Number(v) || 0;
const fmt = (v) => {
  const ms = toMs(v);
  return ms ? new Date(ms).toLocaleDateString('ky-KG') : '—';
};
export const isPlanActive = (b) => Boolean(b && b.status === 'approved' && b.level && toMs(b.planUntil) > Date.now());
export const isShopFrozen = (b) => Boolean(b && b.status === 'approved' && toMs(b.planUntil) > 0 && toMs(b.planUntil) <= Date.now());

const imageOf = (ad) => (Array.isArray(ad.images) && ad.images[0]) || ad.imageUrl || ad.image || '';
const priceOf = (ad) => {
  const n = Number(String(ad.price ?? '').replace(/[^0-9.]/g, ''));
  if (!n) return 'Келишим баа';
  return ad.currency === 'USD' || ad.currency === '$' ? `$${n.toLocaleString('ru-RU')}` : `${n.toLocaleString('ru-RU')} сом`;
};

export function ShopStatus({ b }) {
  if (!b) return <span className="shop-chip gray">Дүкөн өчүрүлгөн</span>;
  if (b.status === 'suspended') return <span className="shop-chip red">⛔ Токтотулган</span>;
  if (isPlanActive(b)) return <span className={`shop-chip level ${b.level}`}>{LEVEL_TITLES[b.level] || b.level} · {fmt(b.planUntil)} чейин</span>;
  if (isShopFrozen(b)) return <span className="shop-chip ice"><Snowflake />Тоңдурулган · пакет {fmt(b.planUntil)} бүткөн</span>;
  return <span className="shop-chip gray">Пакет жок</span>;
}

/** Жарнама элге көрүнөбү — жана эмне үчүн көрүнбөйт. */
const adState = (ad, b) => {
  if (ad.frozen === true) return { hidden: true, text: 'Админ тоңдурган', tone: 'ice' };
  if (ad.shopLevel && !isPlanActive(b)) return { hidden: true, text: 'Дүкөн тоңдурулган', tone: 'ice' };
  if (ad.status && ad.status !== 'active' && ad.status !== 'approved') return { hidden: true, text: 'Текшерүүдө', tone: 'gray' };
  return { hidden: false, text: 'Элге көрүнүп турат', tone: 'green' };
};

export default function ShopAdsBrowser({ ads, deleteAd, writeLog, flash, initialShop = '', onExit }) {
  const [businesses, setBusinesses] = useState([]);
  const [shopId, setShopId] = useState(initialShop);
  const [busy, setBusy] = useState('');

  useEffect(() => onSnapshot(collection(db, 'businesses'), (s) => setBusinesses(s.docs.map((d) => ({ id: d.id, ...d.data() }))), (e) => flash?.(`Дүкөндөр: ${e.message}`)), []); // eslint-disable-line react-hooks/exhaustive-deps
  useEffect(() => setShopId(initialShop), [initialShop]);

  const byId = useMemo(() => Object.fromEntries(businesses.map((b) => [b.id, b])), [businesses]);
  const shopAds = useMemo(() => {
    const map = {};
    for (const ad of ads || []) {
      if (ad._collection && ad._collection !== 'ads') continue;
      const uid = ad.userId;
      if (!uid || !(ad.sellerType === 'business' || ad.shopLevel || byId[uid])) continue;
      (map[uid] ||= []).push(ad);
    }
    Object.values(map).forEach((list) => list.sort((a, b) => toMs(b.createdAt) - toMs(a.createdAt)));
    return map;
  }, [ads, byId]);

  const shops = useMemo(() => {
    const ids = new Set([
      ...businesses.filter((b) => b.status === 'approved' || b.status === 'suspended').map((b) => b.id),
      ...Object.keys(shopAds),
    ]);
    const rank = (b) => (isShopFrozen(b) ? 0 : isPlanActive(b) ? 1 : 2);
    return [...ids]
      .map((id) => ({ id, b: byId[id], ads: shopAds[id] || [] }))
      .sort((x, y) => rank(x.b) - rank(y.b) || y.ads.length - x.ads.length);
  }, [businesses, shopAds, byId]);

  const run = async (key, fn, ok) => {
    if (busy) return;
    setBusy(key);
    try {
      await fn();
      if (ok) flash?.(ok);
    } catch (e) {
      flash?.(`Ката: ${e.message}`);
    } finally {
      setBusy('');
    }
  };

  const toggleFreeze = (ad, shopName) =>
    run(ad.id, async () => {
      const next = ad.frozen !== true;
      await updateDoc(doc(db, 'ads', ad.id), { frozen: next });
      await writeLog?.(next ? 'Дүкөндүн жарнамасы тоңдурулду' : 'Дүкөндүн жарнамасы кайра иштетилди', `${shopName}: ${ad.title || ad.id}`);
    }, ad.frozen === true ? 'Жарнама кайра элге чыкты' : 'Жарнама тоңдурулду');

  const remove = async (ad, shopName) => {
    const ok = await confirmDialog('Жарнаманы өчүрөсүзбү?', `«${ad.title || 'Аталышы жок'}» түбөлүккө өчүрүлөт. Аны кайра калыбына келтирүүгө болбойт.`, { confirmText: 'Ооба, өчүрүү', cancelText: 'Артка' });
    if (!ok) return;
    run(ad.id, async () => {
      await deleteAd('ads', ad.id);
      await writeLog?.('Дүкөндүн жарнамасы өчүрүлдү', `${shopName}: ${ad.title || ad.id}`);
    }, 'Жарнама өчүрүлдү');
  };

  if (shopId) {
    const b = byId[shopId];
    const list = shopAds[shopId] || [];
    const name = b?.name || list[0]?.shopName || 'Дүкөн';
    return (
      <div className="shop-ads">
        <div className="shop-ads-head">
          <button className="shop-back" onClick={() => (initialShop && onExit ? onExit() : setShopId(''))}><ArrowLeft /></button>
          {b?.logo ? <FastImg src={b.logo} alt="" /> : <i><Store /></i>}
          <div>
            <b>{name}</b>
            <ShopStatus b={b} />
          </div>
        </div>
        {isShopFrozen(b) && (
          <p className="shop-note"><Snowflake />Пакет бүткөн — бул дүкөндүн пакеттеги жарнамалары элге көрүнбөйт. «Бизнес → Дүкөндөр» бөлүмүнөн пакет берсеңиз, баары кайра чыгат.</p>
        )}
        <div className="shop-ad-list">
          {list.map((ad) => {
            const state = adState(ad, b);
            return (
              <article key={ad.id} className={`shop-ad ${state.hidden ? 'hidden' : ''}`}>
                {imageOf(ad) ? <FastImg src={imageOf(ad)} alt="" /> : <i><ImageOff /></i>}
                <div className="shop-ad-body">
                  <b>{ad.title || 'Аталышы жок'}</b>
                  <span>{priceOf(ad)} · {fmt(ad.createdAt)}</span>
                  <span className={`shop-chip ${state.tone}`}>{state.text}</span>
                </div>
                <div className="shop-ad-actions">
                  <button className={`biz-btn ${ad.frozen === true ? 'green' : ''}`} disabled={busy === ad.id} onClick={() => toggleFreeze(ad, name)}>
                    {busy === ad.id ? <LoaderCircle className="spin" /> : ad.frozen === true ? <Eye /> : <EyeOff />}
                    {ad.frozen === true ? 'Иштетүү' : 'Тоңдуруу'}
                  </button>
                  <button className="biz-btn red" disabled={busy === ad.id} onClick={() => remove(ad, name)}><Trash2 />Өчүрүү</button>
                </div>
              </article>
            );
          })}
          {!list.length && <p className="biz-empty">Бул дүкөндө жарнама жок</p>}
        </div>
      </div>
    );
  }

  return (
    <div className="shop-list">
      {shops.map(({ id, b, ads: list }) => {
        const hidden = list.filter((ad) => adState(ad, b).hidden).length;
        return (
          <button key={id} className={`shop-row ${isShopFrozen(b) ? 'frozen' : ''}`} onClick={() => setShopId(id)}>
            {b?.logo ? <FastImg src={b.logo} alt="" /> : <i><Store /></i>}
            <div>
              <b>{b?.name || list[0]?.shopName || 'Дүкөн'}</b>
              <ShopStatus b={b} />
              <small>{list.length} жарнама{hidden ? ` · ${hidden} көрүнбөйт` : ''}</small>
            </div>
            <ChevronRight />
          </button>
        );
      })}
      {!shops.length && <p className="biz-empty">Дүкөн жок</p>}
    </div>
  );
}
