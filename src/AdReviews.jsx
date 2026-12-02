import { useEffect, useState } from 'react';
import { collection, doc, limit, onSnapshot, orderBy, query, runTransaction } from 'firebase/firestore';
import { MessageSquare, Star, Trash2 } from 'lucide-react';
import { db } from './firebase';
import './ad-reviews.css';

const PAGE_SIZE = 25;

export default function AdReviews({ ads, ConfirmModal }) {
  const [selectedAd, setSelectedAd] = useState('');
  const [search, setSearch] = useState('');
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

  const searchTerm = search.trim().toLowerCase();
  const visibleReviews = items?.filter((review) =>
    [review.userName, review.text].some((value) => String(value ?? '').toLowerCase().includes(searchTerm)));

  return (
    <>
      <header className="page-title">
        <div><h1>Пикирлер</h1><p className="subtitle">Жарнамалардагы пикирлерди текшерүү</p></div>
      </header>
      <div className="reviews-selector">
        <div className="reviews-controls">
          <label className="reviews-control">
            Жарнама
            <select value={selectedAd} onChange={(event) => {
              setSelectedAd(event.target.value);
              setPageSize(PAGE_SIZE);
              setMessage('');
              setSearch('');
            }}>
              <option value="">Жарнама тандаңыз</option>
              {ads.map((ad) => <option key={ad.id} value={ad.id}>{ad.title || ad.name || ad.id}</option>)}
            </select>
          </label>
          <label className="reviews-control">
            Пикир издөө
            <input type="search" placeholder="Автор же пикирдин тексти" value={search}
              disabled={!selectedAd} onChange={(event) => setSearch(event.target.value)} />
          </label>
        </div>
      </div>
      {message && <p className="reviews-message" role="status">{message}</p>}
      {!selectedAd ? (
        <div className="reviews-empty"><MessageSquare size={24}/>Пикирлерди көрүү үчүн жарнама тандаңыз.</div>
      ) : !visibleReviews ? (
        <div className="reviews-empty" role="status">Пикирлер жүктөлүүдө…</div>
      ) : (
        <div className="reviews-list">
          {visibleReviews.map((review) => {
            const author = review.userName || 'Колдонуучу';
            const reviewedAt = review.createdAt?.toDate?.();
            return (
              <article key={review.id} className="review-card">
                <header className="review-card-header">
                  <div className="review-author">
                    <span className="review-avatar" aria-hidden="true">{author.slice(0, 1).toUpperCase()}</span>
                    <div>
                      <strong className="review-author-name">{author}</strong>
                      {reviewedAt && <time className="review-date" dateTime={reviewedAt.toISOString()}>{reviewedAt.toLocaleDateString('ky-KG')}</time>}
                    </div>
                  </div>
                  <span className="review-score"><Star size={14} fill="currentColor" aria-hidden="true"/>{review.rating} / 5</span>
                </header>
                <p>{review.text || 'Текст жазылган эмес'}</p>
                <button type="button" className="review-delete" onClick={() => setConfirm({ adId: selectedAd, review })}>
                  <Trash2 size={15} aria-hidden="true"/> Өчүрүү
                </button>
              </article>
            );
          })}
          {visibleReviews.length === 0 && !message && (
            <div className="reviews-empty"><MessageSquare size={24}/>{searchTerm ? 'Издөөгө дал келген пикир жок.' : 'Бул жарнамада пикир жок.'}</div>
          )}
          {items.length === pageSize && (
            <button className="primary reviews-more" onClick={() => setPageSize((previous) => previous + PAGE_SIZE)}>Дагы көрсөтүү</button>
          )}
        </div>
      )}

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
