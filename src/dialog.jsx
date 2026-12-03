import { useEffect, useRef, useState } from 'react';
import { AlertTriangle, CheckCircle2, HelpCircle, X } from 'lucide-react';
import './dialog.css';

// Браузердин window.prompt / confirm / alert ордуна — панелдин өз стилиндеги терезе.
// askDialog({...}) Promise кайтарат: «Ооба» басылса — талаалардын маанилери ({} талаа жок болсо),
// «Жок» же жабылса — null.

let open = null;
const waiting = [];

export function askDialog(options) {
  return new Promise((resolve) => {
    const request = { ...options, resolve };
    if (open) open(request);
    else waiting.push(request);
  });
}

export const confirmDialog = (title, text, options = {}) =>
  askDialog({ title, text, confirmText: 'Ооба', cancelText: 'Жок', tone: 'danger', ...options }).then(Boolean);

export const promptDialog = (title, label, defaultValue = '', options = {}) =>
  askDialog({ title, fields: [{ name: 'value', label, defaultValue }], ...options }).then((r) => (r ? String(r.value ?? '') : null));

export function DialogHost() {
  const [queue, setQueue] = useState([]);
  const current = queue[0];
  const [values, setValues] = useState({});
  const firstInput = useRef(null);

  useEffect(() => {
    open = (request) => setQueue((q) => [...q, request]);
    if (waiting.length) setQueue((q) => [...q, ...waiting.splice(0)]);
    return () => {
      open = null;
    };
  }, []);

  useEffect(() => {
    if (!current) return;
    setValues(Object.fromEntries((current.fields || []).map((f) => [f.name, f.defaultValue ?? ''])));
    setTimeout(() => firstInput.current?.focus(), 60);
    const onKey = (e) => e.key === 'Escape' && finish(null);
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  }, [current]); // eslint-disable-line react-hooks/exhaustive-deps

  if (!current) return null;

  const finish = (result) => {
    current.resolve(result);
    setQueue((q) => q.slice(1));
  };
  const fields = current.fields || [];
  const missing = fields.some((f) => f.required && !String(values[f.name] ?? '').trim());
  const submit = (e) => {
    e?.preventDefault();
    if (!missing) finish(values);
  };
  const tone = current.tone || 'primary';
  const Icon = tone === 'danger' ? AlertTriangle : tone === 'success' ? CheckCircle2 : HelpCircle;
  const alertOnly = current.alert;

  return (
    <div className="dlg-backdrop" onMouseDown={(e) => e.target === e.currentTarget && finish(null)}>
      <form className="dlg" role="dialog" aria-modal="true" onSubmit={submit}>
        <button type="button" className="dlg-close" aria-label="Жабуу" onClick={() => finish(null)}><X /></button>
        <div className={`dlg-icon ${tone}`}><Icon /></div>
        <h3>{current.title}</h3>
        {current.text && <p>{current.text}</p>}
        {fields.map((f, i) => (
          <label key={f.name} className="dlg-field">
            <span>{f.label}</span>
            {f.type === 'select' ? (
              <div className="dlg-options">
                {f.options.map(([value, label]) => (
                  <button
                    type="button"
                    key={value}
                    className={String(values[f.name]) === String(value) ? 'active' : ''}
                    onClick={() => setValues((v) => ({ ...v, [f.name]: value }))}
                  >
                    {label}
                  </button>
                ))}
              </div>
            ) : f.type === 'textarea' ? (
              <textarea ref={i === 0 ? firstInput : undefined} value={values[f.name] ?? ''} placeholder={f.placeholder} onChange={(e) => setValues((v) => ({ ...v, [f.name]: e.target.value }))} />
            ) : (
              <input
                ref={i === 0 ? firstInput : undefined}
                type={f.type || 'text'}
                inputMode={f.type === 'number' ? 'numeric' : undefined}
                min={f.min}
                value={values[f.name] ?? ''}
                placeholder={f.placeholder}
                onChange={(e) => setValues((v) => ({ ...v, [f.name]: e.target.value }))}
              />
            )}
          </label>
        ))}
        <div className="dlg-actions">
          {!alertOnly && <button type="button" className="dlg-cancel" onClick={() => finish(null)}>{current.cancelText || 'Жок'}</button>}
          <button type="submit" className={`dlg-ok ${tone}`} disabled={missing}>{current.confirmText || 'OK'}</button>
        </div>
      </form>
    </div>
  );
}
