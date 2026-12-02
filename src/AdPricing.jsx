import { useEffect, useState } from 'react';
import { doc, getDoc, setDoc } from 'firebase/firestore';
import { sendEmailVerification } from 'firebase/auth';
import { auth, db } from './firebase';

const pricingRef = doc(db, 'settings', 'adPricing');
const defaults = { extension: 25, vip: 50, banner: 50 };
const fields = [
  ['extension', 'Кадимки жарыяны узартуу'],
  ['vip', 'Жарыяны VIP кылуу'],
  ['banner', 'VIP баннер'],
];

export default function AdPricing() {
  const [prices, setPrices] = useState(null);
  const [status, setStatus] = useState('');
  const [saving, setSaving] = useState(false);
  const [retry, setRetry] = useState(0);
  const [showVerification, setShowVerification] = useState(false);
  const [sendingVerification, setSendingVerification] = useState(false);

  useEffect(() => {
    let active = true;
    getDoc(pricingRef).then((snapshot) => {
      if (active) { setPrices({ ...defaults, ...snapshot.data() }); setStatus(''); }
    }).catch(() => {
      if (active) setStatus('Бааларды жүктөй албадык.');
    });
    return () => { active = false; };
  }, [retry]);

  const verifyEmail = async () => {
    const user = auth.currentUser;
    if (!user || sendingVerification) return;
    setSendingVerification(true);
    try {
      await sendEmailVerification(user);
      setStatus('Кат жөнөтүлдү. Каттагы шилтемени ачып, кайра «Бааларды сактоо» басыңыз.');
    } catch (error) {
      setStatus(error.code === 'auth/too-many-requests'
        ? 'Көп жолу суралды. Бир аздан кийин кайра аракет кылыңыз.'
        : 'Ырастоо катын жөнөтө албадык. Кайра аракет кылыңыз.');
    } finally {
      setSendingVerification(false);
    }
  };

  const save = async (event) => {
    event.preventDefault();
    if (!prices || saving) return;
    setSaving(true);
    setStatus('');
    try {
      const values = Object.fromEntries(fields.map(([key]) => [key, Number(prices[key])]));
      if (Object.values(values).some((value) => !Number.isSafeInteger(value) || value < 1)) {
        setStatus('Үч бааны тең оң бүтүн сан менен жазыңыз.');
        return;
      }
      const user = auth.currentUser;
      if (!user) {
        setStatus('Админ аккаунту менен кайра кириңиз.');
        return;
      }
      await user.reload();
      if (!user.emailVerified) {
        setShowVerification(true);
        setStatus('Бааларды сактоо үчүн адегенде email дарегиңизди ырастаңыз.');
        return;
      }
      await user.getIdToken(true);
      setShowVerification(false);
      await setDoc(pricingRef, values);
      setPrices(values);
      setStatus('Баалар сакталды.');
    } catch (error) {
      setStatus(error.message || 'Бааларды сактай албадык.');
    } finally {
      setSaving(false);
    }
  };

  return (
    <div className="settings-card" style={{ gridColumn: '1 / -1' }}>
      <form onSubmit={save} style={{ width: '100%', maxWidth: 420, display: 'grid', gap: 12 }}>
        <div>
          <h3>Жарнама баалары</h3>
          <p>Күнүнө канча сом алынарын жазыңыз.</p>
        </div>
        {prices ? (
          <>
            {fields.map(([key, label]) => (
              <label key={key} style={{ display: 'grid', gap: 5 }}>
                {label}
                <input
                  type="number"
                  min="1"
                  step="1"
                  required
                  disabled={saving}
                  value={prices[key]}
                  onChange={(event) => setPrices({ ...prices, [key]: event.target.value })}
                  style={{ padding: 10, border: '1px solid #ded8e5', borderRadius: 8 }}
                />
              </label>
            ))}
            <button className="primary" disabled={saving}>{saving ? 'Сакталууда…' : 'Бааларды сактоо'}</button>
            {showVerification && (
              <button type="button" className="primary" disabled={sendingVerification} onClick={verifyEmail}>
                {sendingVerification ? 'Жөнөтүлүүдө…' : 'Ырастоо катын жөнөтүү'}
              </button>
            )}
          </>
        ) : status ? (
          <button type="button" className="primary" onClick={() => { setStatus(''); setRetry((value) => value + 1); }}>Кайра аракет кылуу</button>
        ) : <span>Баалар жүктөлүүдө…</span>}
        {status && <p role="status">{status}</p>}
      </form>
    </div>
  );
}
