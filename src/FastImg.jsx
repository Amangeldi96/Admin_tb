// Сүрөттөрдү тез ачуу.
// Сүрөттөр (жарнама, чек, лого) ImgBB'де сакталат: сервери бирөө эле, Кыргызстандагы айрым
// операторлордо өтө жай ачылат же такыр ачылбайт. Ошондуктан сүрөт акысыз wsrv.nl (Cloudflare CDN)
// аркылуу алынат — колдонмодогудай эле. CDN кечиксе же ката берсе, сүрөт түз булагынан жүктөлөт.
import { useEffect, useRef, useState } from 'react';

const CDN = 'https://wsrv.nl/';
const SLOW_HOSTS = /^https?:\/\/((i|image)\.ibb\.co|ibb\.co|iili\.io|freeimage\.host|(img|t)\d*\.pixhost\.to|files\.catbox\.moe)\//i;
const HEDGE_MS = 3500;

export const fastUrl = (url, width = 480) => {
  const value = typeof url === 'string' ? url.trim() : '';
  if (!value || !SLOW_HOSTS.test(value)) return value;
  return `${CDN}?url=${encodeURIComponent(value)}&w=${Math.round(width)}&q=${width <= 600 ? 76 : 84}&output=webp&we`;
};

if (typeof document !== 'undefined' && !document.querySelector('link[data-fast-img]')) {
  const link = document.createElement('link');
  link.rel = 'preconnect';
  link.href = 'https://wsrv.nl';
  link.setAttribute('data-fast-img', '');
  document.head.appendChild(link);
}

/** <img> ордуна. w — экрандагы эң чоң туурасы (пиксель): кичине сүрөттөр 480, толук көрүү 1400. */
export default function FastImg({ src, w = 480, className = '', alt = '', ...props }) {
  const fast = fastUrl(src, w);
  const [direct, setDirect] = useState(false);
  const [state, setState] = useState('loading');
  const loaded = useRef(false);

  useEffect(() => {
    setDirect(false);
    setState('loading');
    loaded.current = false;
    if (!src || fast === src) return undefined;
    // CDN кечиксе — түз булактан да катар жүктөйбүз; кайсынысы биринчи келсе, ошол көрсөтүлөт.
    let alive = true;
    const timer = setTimeout(() => {
      if (loaded.current) return;
      const probe = new Image();
      probe.onload = () => { if (alive && !loaded.current) setDirect(true); };
      probe.src = src;
    }, HEDGE_MS);
    return () => { alive = false; clearTimeout(timer); };
  }, [src, fast]);

  const current = direct ? src : fast;
  return (
    <img
      {...props}
      alt={alt}
      src={current}
      decoding="async"
      className={`${className} fast-img ${state}`.trim()}
      onLoad={() => { loaded.current = true; setState('ready'); }}
      onError={() => { if (!direct && current !== src) setDirect(true); else setState('failed'); }}
    />
  );
}
