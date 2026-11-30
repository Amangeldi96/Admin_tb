import { useEffect, useMemo, useState } from 'react';
import { AlarmClock, CalendarClock, Check, Crown, FileText, Hourglass, LoaderCircle, RotateCcw, X } from 'lucide-react';

// ─── Убакыт эсептөө ───────────────────────────────────────────────────────
const MIN_MS = 60 * 1000;
const HOUR_MS = 60 * MIN_MS;
const DAY_MS = 24 * HOUR_MS;
// Мобилдик колдонмодогу эреже менен бирдей: 3 күн + профиль рейтингинин ар бир баллына 20 саат.
const NORMAL_AD_BASE_MS = 3 * DAY_MS;
const RATING_BONUS_MS = 20 * HOUR_MS;
const DEFAULT_VIP_DAYS = 3;

export const toMillis = (v) => {
  if (!v) return 0;
  if (typeof v.toMillis === 'function') return v.toMillis();
  if (typeof v.seconds === 'number') return v.seconds * 1000;
  if (v instanceof Date) return v.getTime();
  if (typeof v === 'number') return Number.isFinite(v) ? v : 0;
  const parsed = new Date(v).getTime();
  return Number.isNaN(parsed) ? 0 : parsed;
};

/** Мүнөт сайын жаңырган "азыр" — калган убакыт жандуу саналат. */
export function useNow(intervalMs = 30 * 1000) {
  const [now, setNow] = useState(() => Date.now());
  useEffect(() => {
    const id = setInterval(() => setNow(Date.now()), intervalMs);
    return () => clearInterval(id);
  }, [intervalMs]);
  return now;
}

/**
 * Жарнаманын бүтүү убактысы.
 * @returns {{ms:number, source:'explicit'|'computed'|'none', field:'expiresAt'}}
 */
export const getAdExpiry = (ad, ratingOf = () => 0) => {
  const explicit = toMillis(ad?.expiresAt);
  if (explicit) return { ms: explicit, source: 'explicit' };

  const createdMs = toMillis(ad?.createdAt || ad?.timestamp);
  if (!createdMs) return { ms: 0, source: 'none' };

  if (ad?._collection === 'vip_ads') {
    if (ad.status !== 'active') return { ms: 0, source: 'none' };
    const days = Number(ad.vipDays) > 0 ? Number(ad.vipDays) : DEFAULT_VIP_DAYS;
    return { ms: createdMs + days * DAY_MS, source: 'computed' };
  }

  return {
    ms: createdMs + NORMAL_AD_BASE_MS + Math.max(0, Number(ratingOf(ad?.userId)) || 0) * RATING_BONUS_MS,
    source: 'computed',
  };
};

export const formatRemaining = (diffMs) => {
  const abs = Math.abs(diffMs);
  const d = Math.floor(abs / DAY_MS);
  const h = Math.floor((abs % DAY_MS) / HOUR_MS);
  const m = Math.floor((abs % HOUR_MS) / MIN_MS);
  const parts = [];
  if (d) parts.push(`${d} күн`);
  if (h) parts.push(`${h} саат`);
  if (!d && (m || !h)) parts.push(`${m} мүн`);
  return parts.join(' ');
};

export const formatDateTime = (ms) =>
  ms
    ? new Date(ms).toLocaleString('ru-RU', {
        day: '2-digit',
        month: '2-digit',
        year: 'numeric',
        hour: '2-digit',
        minute: '2-digit',
      })
    : '—';

const toneOf = (diffMs) => (diffMs <= 0 ? 'expired' : diffMs < DAY_MS ? 'soon' : 'ok');

const pad = (n) => String(n).padStart(2, '0');
const toDateInput = (ms) => {
  const d = new Date(ms);
  return `${d.getFullYear()}-${pad(d.getMonth() + 1)}-${pad(d.getDate())}`;
};
const toTimeInput = (ms) => {
  const d = new Date(ms);
  return `${pad(d.getHours())}:${pad(d.getMinutes())}`;
};
const fromInputs = (date, time) => {
  if (!date) return 0;
  const [y, mo, da] = date.split('-').map(Number);
  const [h, mi] = (time || '00:00').split(':').map(Number);
  const ms = new Date(y, mo - 1, da, h || 0, mi || 0, 0, 0).getTime();
  return Number.isNaN(ms) ? 0 : ms;
};

// ─── Карточкадагы мөөнөт тилкеси ──────────────────────────────────────────
export function ExpiryChip({ ad, expiry, now, onEdit }) {
  const isPendingVip = ad?._collection === 'vip_ads' && ad.status !== 'active';
  const vipUntil = toMillis(ad?.vipUntil);
  const hasPromotion = ad?.promotionStatus === 'active' && vipUntil > 0;

  if (isPendingVip) {
    return (
      <div className="expiry-strip pending">
        <Hourglass />
        <div>
          <b>Бекитилгенде башталат</b>
          <small>{Number(ad.vipDays) || DEFAULT_VIP_DAYS} күнгө суралган</small>
        </div>
      </div>
    );
  }

  if (!expiry.ms) {
    return (
      <button type="button" className="expiry-strip none" onClick={onEdit}>
        <CalendarClock />
        <div>
          <b>Мөөнөтү белгисиз</b>
          <small>Басып мөөнөт коюңуз</small>
        </div>
        <span className="expiry-edit">Коюу</span>
      </button>
    );
  }

  const diff = expiry.ms - now;
  const tone = toneOf(diff);
  const vipDiff = vipUntil - now;

  return (
    <button type="button" className={`expiry-strip ${tone}`} onClick={onEdit} title="Мөөнөттү өзгөртүү">
      <AlarmClock />
      <div>
        <b>{diff > 0 ? `${formatRemaining(diff)} калды` : `Бүттү · ${formatRemaining(diff)} мурун`}</b>
        <small>
          {formatDateTime(expiry.ms)}
          {expiry.source === 'computed' && ' · эсептелген'}
          {hasPromotion && ` · VIP: ${vipDiff > 0 ? formatRemaining(vipDiff) : 'бүттү'}`}
        </small>
      </div>
      <span className="expiry-edit">Өзгөртүү</span>
    </button>
  );
}

// ─── Мөөнөттү өзгөртүү модалы ─────────────────────────────────────────────
const QUICK_STEPS = [
  { label: '−1 күн', ms: -DAY_MS },
  { label: '−1 саат', ms: -HOUR_MS },
  { label: '+1 саат', ms: HOUR_MS },
  { label: '+6 саат', ms: 6 * HOUR_MS },
  { label: '+1 күн', ms: DAY_MS },
  { label: '+3 күн', ms: 3 * DAY_MS },
  { label: '+7 күн', ms: 7 * DAY_MS },
  { label: '+30 күн', ms: 30 * DAY_MS },
];

export function ExpiryModal({ ad, expiry, title, onSave, onClose }) {
  const now = useNow(15 * 1000);
  const vipUntil = toMillis(ad?.vipUntil);
  const canEditVip = ad?._collection === 'ads' && (ad?.promotionStatus === 'active' || vipUntil > 0);

  const [target, setTarget] = useState('expiresAt');
  const initialFor = (field) => {
    const base = field === 'vipUntil' ? vipUntil : expiry.ms;
    return base || Date.now() + DAY_MS;
  };
  const [date, setDate] = useState(() => toDateInput(initialFor('expiresAt')));
  const [time, setTime] = useState(() => toTimeInput(initialFor('expiresAt')));
  const [saving, setSaving] = useState(false);

  useEffect(() => {
    const ms = initialFor(target);
    setDate(toDateInput(ms));
    setTime(toTimeInput(ms));
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [target]);

  useEffect(() => {
    const key = (e) => e.key === 'Escape' && !saving && onClose();
    window.addEventListener('keydown', key);
    return () => window.removeEventListener('keydown', key);
  }, [onClose, saving]);

  const selectedMs = fromInputs(date, time);
  const currentMs = target === 'vipUntil' ? vipUntil : expiry.ms;
  const diff = selectedMs - now;
  const tone = toneOf(diff);
  const changed = selectedMs && Math.abs(selectedMs - currentMs) >= MIN_MS;

  const shift = (deltaMs) => {
    const base = selectedMs || Date.now();
    const next = base + deltaMs;
    setDate(toDateInput(next));
    setTime(toTimeInput(next));
  };
  const setFromNow = (deltaMs) => {
    const next = Date.now() + deltaMs;
    setDate(toDateInput(next));
    setTime(toTimeInput(next));
  };

  const save = async () => {
    if (!selectedMs || saving) return;
    setSaving(true);
    const ok = await onSave({ field: target, ms: selectedMs });
    setSaving(false);
    if (ok) onClose();
  };

  const summary = useMemo(() => {
    if (!selectedMs) return { text: 'Күн жана убакыт тандаңыз', tone: 'none' };
    if (diff <= 0) {
      return {
        text:
          target === 'vipUntil'
            ? 'VIP дароо өчөт, жарнама кадимки болуп калат.'
            : 'Мөөнөтү бүткөн болот — жарнама сайттан жашырылып, ээси колдонмону ачканда толук өчүрүлөт.',
        tone: 'expired',
      };
    }
    return { text: `${formatRemaining(diff)} кийин бүтөт`, tone };
  }, [selectedMs, diff, tone, target]);

  return (
    <div className="expiry-backdrop" onMouseDown={(e) => e.target === e.currentTarget && !saving && onClose()}>
      <div className="expiry-modal" role="dialog" aria-modal="true" aria-label="Мөөнөттү өзгөртүү">
        <header className="expiry-head">
          <div className="expiry-head-icon">
            <CalendarClock />
          </div>
          <div>
            <h3>Мөөнөттү өзгөртүү</h3>
            <p title={title}>{title}</p>
          </div>
          <button type="button" className="expiry-close" onClick={onClose} disabled={saving} aria-label="Жабуу">
            <X />
          </button>
        </header>

        {canEditVip && (
          <div className="expiry-segment" role="tablist">
            <button type="button" className={target === 'expiresAt' ? 'active' : ''} onClick={() => setTarget('expiresAt')}>
              <FileText /> Жарнама
            </button>
            <button type="button" className={target === 'vipUntil' ? 'active' : ''} onClick={() => setTarget('vipUntil')}>
              <Crown /> VIP көтөрүү
            </button>
          </div>
        )}

        <div className="expiry-current">
          <span>Учурдагы мөөнөт</span>
          <b>{currentMs ? formatDateTime(currentMs) : 'Коюлган эмес'}</b>
          {currentMs > 0 && (
            <em className={toneOf(currentMs - now)}>
              {currentMs > now ? `${formatRemaining(currentMs - now)} калды` : 'бүткөн'}
            </em>
          )}
          {target === 'expiresAt' && expiry.source === 'computed' && (
            <small>Firebase'де жазылган эмес — түзүлгөн күнү жана рейтинг боюнча эсептелди.</small>
          )}
        </div>

        <div className="expiry-inputs">
          <label>
            <span>Күнү</span>
            <input type="date" value={date} onChange={(e) => setDate(e.target.value)} />
          </label>
          <label>
            <span>Убактысы (саат:мүнөт)</span>
            <input type="time" step="60" value={time} onChange={(e) => setTime(e.target.value)} />
          </label>
        </div>

        <div className="expiry-quick">
          {QUICK_STEPS.map((step) => (
            <button key={step.label} type="button" className={step.ms < 0 ? 'minus' : ''} onClick={() => shift(step.ms)}>
              {step.label}
            </button>
          ))}
        </div>

        <div className="expiry-quick secondary">
          <button type="button" onClick={() => setFromNow(DAY_MS)}>Азыртан 1 күн</button>
          <button type="button" onClick={() => setFromNow(7 * DAY_MS)}>Азыртан 7 күн</button>
          <button type="button" onClick={() => { setDate(toDateInput(initialFor(target))); setTime(toTimeInput(initialFor(target))); }}>
            <RotateCcw /> Баштапкы
          </button>
          <button type="button" className="danger-soft" onClick={() => setFromNow(-MIN_MS)}>
            Азыр бүтүрүү
          </button>
        </div>

        <div className={`expiry-summary ${summary.tone}`}>
          <AlarmClock />
          <div>
            <b>{selectedMs ? formatDateTime(selectedMs) : '—'}</b>
            <span>{summary.text}</span>
          </div>
        </div>

        <footer className="expiry-actions">
          <button type="button" className="expiry-cancel" onClick={onClose} disabled={saving}>
            Жокко чыгаруу
          </button>
          <button type="button" className="expiry-save" onClick={save} disabled={!changed || saving}>
            {saving ? <LoaderCircle className="spin" /> : <Check />}
            {saving ? 'Сакталууда…' : 'Сактоо'}
          </button>
        </footer>
      </div>
    </div>
  );
}
