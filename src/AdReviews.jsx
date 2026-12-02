import { useEffect, useState } from 'react';
import { collection, doc, limit, onSnapshot, orderBy, query, runTransaction } from 'firebase/firestore';
import { db } from './firebase';

const PAGE_SIZE = 25;

export default function AdReviews({ ads, ConfirmModal }) {
  const [selectedAd, setSelectedAd] = useState('');
  const [pageSize, setPageSize] = useState(PAGE_SIZE);
  const [loaded, setLoaded] = useState(null);
  const [confirm, setConfirm] = useState(null);
  const [deleting, setDeleting] = useState(false);
  const [message, setMessage] = useState('');
  const items = loaded?.adId === selectedAd ? loaded.items : null;

  useEffect(() => {
    if (!selectedAd) return;
    const recent = query(
      collection(db, 'ads', selectedAd, 'reviews'),
      orderBy('createdAt', 'desc'),
      limit(pageSize),
    );
    return onSnapshot(recent, (snapshot) => {
      setLoaded({ adId: selectedAd, items: snapshot.docs.map((entry) => ({ ...entry.data(), id: entry.id })) });
    }, () => {
      setLoaded({ adId: selectedAd, items: [] });
      setMessage('Пикирлерди жүктөй албадык.');
    });
  }, [pageSize, selectedAd]);

  const removeReview = async () => {
    if (!confirm || deleting) return;
    setDeleting(true);
    setMessage('');
    try {
      const adRef = doc(db, 'ads', confirm.adId);
      const reviewRef = doc(adRef, 'reviews', confirm.review.id);
      await runTransaction(db, async (transaction) => {
        const ad = await transaction.get(adRef);
        const review = await transaction.get(reviewRef);
        if (!review.exists()) return;
        if (ad.exists()) {
          const data = ad.data();
          const count = Math.max(0, (Number(data.reviewCount) || 0) - 1);
          const sum = count ? Math.max(0, (Number(data.reviewSum) || 0) - (Number(review.data().rating) || 0)) : 0;
          transaction.update(adRef, {
            reviewCount: count,
            reviewSum: sum,
            reviewAvg: count ? Math.round(sum / count * 10) / 10 : 0,
          });
        }
        transaction.delete(reviewRef);
      });
      setConfirm(null);
      setMessage('Пикир өчүрүлдү.');
    } catch {
      setMessage('Пикирди өчүрө албадык. Кайра аракет кылыңыз.');
    } finally {
      setDeleting(false);
    }
  };

  return (
    <>
      <header className="page-title"><div><h1>Пикирлер</h1><p className="subtitle">Жарнамалардагы пикирлерди текшерүү</p></div></header>
      <div className="toolbar">
        <label style={{ display: 'grid', gap: 6 }}>
          Жарнама тандаңыз
          <select value={selectedAd} onChange={(event) => {
            setSelectedAd(event.target.value);
            setPageSize(PAGE_SIZE);
            setMessage('');
          }}>
            <option value="">Жарнамалар</option>
            {ads.map((ad) => <option key={ad.id} value={ad.id}>{ad.title || ad.name || ad.id}</option>)}
          </select>
        </label>
      </div>
      {message && <p role="status">{message}</p>}
      {selectedAd && (items ? (
        <div className="ad-list">
          {items.map((review) => (
            <article key={review.id} className="ad-card" style={{ display: 'block', padding: 16 }}>
              <div className="row"><strong>{review.userName || 'Колдонуучу'}</strong><span>{review.rating} / 5</span></div>
              <p style={{ whiteSpace: 'pre-wrap', overflowWrap: 'anywhere' }}>{review.text || 'Текст жазылган эмес'}</p>
              <button className="cleanup-button danger" onClick={() => setConfirm({ adId: selectedAd, review })}>
                Пикирди өчүрүү
              </button>
            </article>
          ))}
          {items.length === 0 && !message && <p>Бул жарнамада пикир жок.</p>}
          {items.length === pageSize && (
            <button className="primary" onClick={() => setPageSize((previous) => previous + PAGE_SIZE)}>Дагы көрсөтүү</button>
          )}
        </div>
      ) : <p>Пикирлер жүктөлүүдө…</p>)}
      {confirm && (
        <ConfirmModal
          title="Пикирди өчүрөсүзбү?"
          text={confirm.review.text || 'Текст жазылган эмес'}
          confirmText={deleting ? 'Өчүрүлүүдө…' : 'Ооба, өчүрүү'}
          onConfirm={removeReview}
          onClose={() => { if (!deleting) setConfirm(null); }}
        />
      )}
    </>
  );
}
