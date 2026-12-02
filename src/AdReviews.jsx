import { useEffect, useRef, useState } from 'react';
import { collection, doc, getDocs, limit, onSnapshot, orderBy, query, runTransaction } from 'firebase/firestore';
import { Check, ChevronDown, MessageSquare, Search, Star, Trash2 } from 'lucide-react';
import { db } from './firebase';
import './ad-reviews.css';

const PAGE_SIZE = 25;
const reviewTime = (review) => review.createdAt?.toMillis?.() || Number(review.createdAt) || 0;
const reviewQuery = (adId, size) =>
  query(collection(db, 'ads', adId, 'reviews'), orderBy('createdAt', 'desc'), limit(size));
const mapReviews = (snapshot, adId) =>
  snapshot.docs.map((entry) => ({ ...entry.data(), adId, id: entry.id }));

export default function AdReviews({ ads, ConfirmModal }) {
  const [selectedAd, setSelectedAd] = useState('');
  const [search, setSearch] = useState('');
  const [pickerOpen, setPickerOpen] = useState(false);
  const [pickerSearch, setPickerSearch] = useState('');
  const pickerRef = useRef(null);
  const [pageSize, setPageSize] = useState(PAGE_SIZE);
  const [loaded, setLoaded] = useState(null);
  const [confirm, setConfirm] = useState(null);
  const [deleting, setDeleting] = useState(false);
  const [message, setMessage] = useState('');
  const items = loaded?.adId === selectedAd ? loaded.items : null;
  const reviewedAdIds = JSON.stringify(ads.filter((ad) => Number(ad.reviewCount) > 0).map((ad) => ad.id).sort());
  const adNames = new Map(ads.map((ad) => [ad.id, ad.title || ad.name || 'Жарнама']));

  useEffect(() => {
    if (!selectedAd) return;
    const recent = reviewQuery(selectedAd, pageSize);
    return onSnapshot(recent, (snapshot) => {
      setLoaded({ adId: selectedAd, items: mapReviews(snapshot, selectedAd) });
    }, () => {
      setLoaded({ adId: selectedAd, items: [] });
      setMessage('Пикирлерди жүктөй албадык.');
    });
  }, [pageSize, selectedAd]);

  useEffect(() => {
    if (selectedAd) return;
    let active = true;
    const loadRecentReviews = async () => {
      const ids = JSON.parse(reviewedAdIds);
      const results = [];
      let failed = false;
      for (let index = 0; index < ids.length && active; index += 8) {
        const batch = await Promise.allSettled(ids.slice(index, index + 8).map(async (adId) =>
          mapReviews(await getDocs(reviewQuery(adId, pageSize + 1)), adId)));
        for (const result of batch) {
          if (result.status === 'fulfilled') results.push(...result.value);
          else failed = true;
        }
      }
      if (!active) return;
      results.sort((a, b) => reviewTime(b) - reviewTime(a));
      setLoaded({ adId: '', items: results.slice(0, pageSize), hasMore: results.length > pageSize });
      if (failed) setMessage('Айрым пикирлер жүктөлгөн жок.');
    };
    void loadRecentReviews();
    return () => { active = false; };
  }, [pageSize, reviewedAdIds, selectedAd]);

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
      setLoaded((current) => current && ({
        ...current,
        items: current.items.filter((item) => item.adId !== confirm.adId || item.id !== confirm.review.id),
      }));
      setConfirm(null);
      setMessage('Пикир өчүрүлдү.');
    } catch {
      setMessage('Пикирди өчүрө албадык. Кайра аракет кылыңыз.');
    } finally {
      setDeleting(false);
    }
  };

  useEffect(() => {
    if (!pickerOpen) return;
    const clickOutside = (event) => {
      if (!pickerRef.current?.contains(event.target)) setPickerOpen(false);
    };
    const closeOnEscape = (event) => {
      if (event.key === 'Escape') {
        setPickerOpen(false);
        pickerRef.current?.querySelector('button')?.focus();
      }
    };
    document.addEventListener('pointerdown', clickOutside);
    document.addEventListener('keydown', closeOnEscape);
    return () => {
      document.removeEventListener('pointerdown', clickOutside);
      document.removeEventListener('keydown', closeOnEscape);
    };
  }, [pickerOpen]);

  const chooseAd = (id) => {
    setSelectedAd(id);
    setPageSize(PAGE_SIZE);
    setMessage('');
    setSearch('');
    setPickerOpen(false);
    pickerRef.current?.querySelector('button')?.focus();
  };

  const matchingAds = pickerOpen ? ads.filter((ad) =>
    adNames.get(ad.id).toLowerCase().includes(pickerSearch.trim().toLowerCase())) : [];

  const searchTerm = search.trim().toLowerCase();
  const visibleReviews = items?.filter((review) =>
    [review.userName, review.text, adNames.get(review.adId)].some((value) => String(value ?? '').toLowerCase().includes(searchTerm)));

  return (
    <>
      <header className="page-title">
        <div><h1>Пикирлер</h1><p className="subtitle">Жарнамалардагы пикирлерди текшерүү</p></div>
      </header>
      <div className="reviews-selector">
        <div className="reviews-controls">
          <div className="reviews-control">
            <span id="reviews-ad-label">Жарнама</span>
            <div className="review-ad-picker" ref={pickerRef}>
              <button type="button" className="review-picker-trigger" aria-labelledby="reviews-ad-label reviews-ad-value"
                aria-expanded={pickerOpen} aria-controls="review-ad-options"
                onClick={() => { setPickerSearch(''); setPickerOpen((open) => !open); }}>
                <span id="reviews-ad-value">{adNames.get(selectedAd) || 'Бардык жарнамалар'}</span>
                <ChevronDown size={17} aria-hidden="true" />
              </button>
              {pickerOpen && (
                <div id="review-ad-options" className="review-picker-panel">
                  <label className="review-picker-search">
                    <Search size={16} aria-hidden="true"/>
                    <input autoFocus type="search" value={pickerSearch} placeholder="Жарнаманы издөө"
                      aria-label="Жарнаманы издөө" onChange={(event) => setPickerSearch(event.target.value)} />
                  </label>
                  <div className="review-picker-list">
                    <button type="button" aria-pressed={!selectedAd} onClick={() => chooseAd('')}>
                      <span>Бардык жарнамалар</span>{!selectedAd && <Check size={16} aria-hidden="true" />}
                    </button>
                    {matchingAds.map((ad) => (
                      <button type="button" key={ad.id} aria-pressed={selectedAd === ad.id} onClick={() => chooseAd(ad.id)}>
                        <span>{adNames.get(ad.id)}</span>{selectedAd === ad.id && <Check size={16} aria-hidden="true" />}
                      </button>
                    ))}
                    {!matchingAds.length && <p>Жарнама табылган жок.</p>}
                  </div>
                </div>
              )}
            </div>
          </div>
          <label className="reviews-control">
            Пикир издөө
            <input type="search" placeholder="Автор же пикирдин тексти" value={search}
              onChange={(event) => setSearch(event.target.value)} />
          </label>
        </div>
      </div>
      {message && <p className="reviews-message" role="status">{message}</p>}
      {!visibleReviews ? (
        <div className="reviews-empty" role="status">Пикирлер жүктөлүүдө…</div>
      ) : (
        <div className="reviews-list">
          {visibleReviews.map((review) => {
            const author = review.userName || 'Колдонуучу';
            const reviewedAt = review.createdAt?.toDate?.();
            return (
              <article key={JSON.stringify([review.adId, review.id])} className="review-card">
                <header className="review-card-header">
                  <div className="review-author">
                    <span className="review-avatar" aria-hidden="true">{author.slice(0, 1).toUpperCase()}</span>
                    <div>
                      <strong className="review-author-name">{author}</strong>
                      <span className="review-ad-name">{adNames.get(review.adId) || 'Жарнама'}</span>
                      {reviewedAt && <time className="review-date" dateTime={reviewedAt.toISOString()}>{reviewedAt.toLocaleDateString('ky-KG')}</time>}
                    </div>
                  </div>
                  <span className="review-score"><Star size={14} fill="currentColor" aria-hidden="true"/>{review.rating} / 5</span>
                </header>
                <p>{review.text || 'Текст жазылган эмес'}</p>
                <button type="button" className="review-delete" onClick={() => setConfirm({ adId: review.adId, review })}>
                  <Trash2 size={15} aria-hidden="true"/> Өчүрүү
                </button>
              </article>
            );
          })}
          {visibleReviews.length === 0 && !message && (
            <div className="reviews-empty"><MessageSquare size={24}/>{searchTerm ? 'Издөөгө дал келген пикир жок.' : (selectedAd ? 'Бул жарнамада пикир жок.' : 'Азырынча пикирлер жок.')}</div>
          )}
          {(selectedAd ? items.length === pageSize : loaded.hasMore) && (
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
