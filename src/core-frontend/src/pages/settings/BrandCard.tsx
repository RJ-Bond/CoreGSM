/** Settings → Branding: community name, accent colours, theme presets and logo. */
import { THEME_PRESETS, type ThemePreset } from '../../gameThemes';
import '../../styles/admin.css';
import { useState } from 'react';
import { api, getToken } from '../../api';
import { useAuth } from '../../auth';
import { parseHex } from '../../colors';
import { ErrorLine, FieldError, Logo, SaveBadge, Section, TextField, toast, useAutosave, errText } from '../../ui';
import { useSaveBar, useSaveBarActive } from '../../saveBar';
import { errorText } from '../../apiErrors';
import { t, useI18n } from '../../i18n';

/** название, цвет и логотип сообщества: изменения сохраняются сами */
export function BrandCard() {
  useI18n();
  const { access, reload } = useAuth();
  const b = access.brand;
  const [name, setName] = useState(b.name);
  const [color, setColor] = useState(b.color);
  const [color2, setColor2] = useState(b.color2 ?? '');
  const [preset, setPreset] = useState(b.preset ?? '');
  const [error, setError] = useState('');
  const [busy, setBusy] = useState(false);
  const swatches = ['#4f46e5', '#7c3aed', '#db2777', '#e11d48', '#ea580c', '#16a34a', '#0891b2', '#2563eb'];

  const pickColor = (c: string) => { setColor(c); setColor2(''); setPreset(''); };
  const pickPreset = (p: ThemePreset) => { setColor(p.c1); setColor2(p.c2); setPreset(p.id); };

  // name and colours are saved as you go: on a pause, on leaving the name field, on picking a colour
  const form = { name, color, color2, preset };
  const savedForm = { name: b.name, color: b.color, color2: b.color2 ?? '', preset: b.preset ?? '' };
  const nameError = !name.trim() ? t('d2.brand.nameEmpty') : name.trim().length > 32 ? t('d2.brand.nameLong') : '';
  const colorError = parseHex(color) ? '' : t('d2.brand.colorFmt');
  const bar = useSaveBarActive();
  const auto = useAutosave({
    manual: bar,
    value: form,
    saved: savedForm,
    delay: 800,
    validate: (f) => (!f.name.trim() ? t('d2.brand.nameEmpty') : f.name.trim().length > 32 ? t('d2.brand.nameLong') : parseHex(f.color) ? null : t('d2.brand.colorFmt')),
    save: async (f) => {
      await api('/branding', 'PUT', { name: f.name.trim(), color: f.color, color2: f.color2, preset: f.preset });
      await reload();
    },
  });

  useSaveBar('brand', t('d2.brand.bar'), auto.status, auto.saveNow, () => { setName(b.name); setColor(b.color); setColor2(b.color2 ?? ''); setPreset(b.preset ?? ''); });

  const upload = async (file: File) => {
    setBusy(true);
    setError('');
    try {
      const r = await fetch('/api/branding/logo', { method: 'PUT', headers: { 'Content-Type': file.type, Authorization: `Bearer ${getToken() ?? ''}` }, body: file });
      if (!r.ok) throw new Error(errorText(await r.json().catch(() => null), t('d2.brand.uploadFail')));
      toast(t('d2.brand.t.updated'));
      await reload();
    } catch (x) {
      setError(errText(x));
    } finally {
      setBusy(false);
    }
  };
  const clearLogo = async () => { await api('/branding/logo', 'DELETE').catch(() => undefined); toast(t('d2.brand.t.reset')); await reload(); };

  return (
    <Section
      title={t('d2.brand.title')}
      description={t('d2.brand.desc')}
      actions={<SaveBadge status={auto.status} error={auto.error} retry={auto.retry} />}
      data-tour="brand"
    >
      <div>
        <label htmlFor="brand-theme" className="label">{t('d2.brand.visitorTheme')}</label>
        <select
          id="brand-theme"
          className="input"
          value={b.theme ?? 'dark'}
          onChange={(e) => {
            void api('/branding/theme', 'PUT', { theme: e.target.value })
              .then(() => { toast(t('d2.brand.t.theme')); return reload(); })
              .catch((err: Error) => toast(err.message, 'err'));
          }}
        >
          <option value="dark">{t('d2.brand.dark')}</option>
          <option value="light">{t('d2.brand.light')}</option>
          <option value="auto">{t('d2.brand.auto')}</option>
        </select>
        <p className="mt-1 text-sm font-semibold text-mute">{t('d2.brand.themeNote')}</p>
      </div>
      <TextField
        id="brand-name"
        label={t('d2.sf.name')}
        value={name}
        maxLength={32}
        onChange={setName}
        error={nameError && name !== b.name ? nameError : undefined}
        onBlur={auto.flush}
        hint={`${name.trim().length} / 32`}
      />
      <div>
        <span className="label">{t('d2.brand.theme')}</span>
        <p className="mb-2 text-sm font-semibold text-mute">{t('d2.brand.colorNote')}</p>
        <div className="grid grid-cols-2 gap-2.5 sm:grid-cols-3">
          {THEME_PRESETS.map((p) => {
            const on = preset === p.id;
            return (
              <button type="button" key={p.id} onClick={() => pickPreset(p)} aria-pressed={on} className={`rounded-ui-lg border bg-card p-2 text-left ${on ? 'border-transparent ring-2 ring-ink ring-offset-2 ring-offset-card' : 'border-line hover:shadow-1'}`}>
                <span className="block h-12 rounded-ui-md" style={{ background: `linear-gradient(135deg, ${p.c1}, ${p.c2})` }} />
                <span className="mt-1.5 block px-0.5 text-sm font-extrabold">{p.name}</span>
              </button>
            );
          })}
        </div>
      </div>
      <div>
        <span className="label">{t('d2.brand.ownColor')}</span>
        <div className="flex flex-wrap items-center gap-2">
          {swatches.map((c) => (
            <button type="button" key={c} onClick={() => pickColor(c)} aria-label={c} aria-pressed={!preset && color === c} className={`h-9 w-9 rounded-full ring-offset-2 ring-offset-card ${!preset && color === c ? 'ring-2 ring-ink' : ''}`} style={{ background: c }} />
          ))}
          <input type="color" value={parseHex(color) ? color : '#4f46e5'} onChange={(e) => pickColor(e.target.value)} className="h-9 w-12 cursor-pointer rounded-ui-sm border border-line bg-card" aria-label={t('d2.brand.ownColor')} />
        </div>
        <FieldError id="brand-color-err" text={colorError} />
      </div>
      <div>
        <span className="label">{t('d2.brand.logo')}</span>
        <div className="flex flex-wrap items-center gap-3">
          <Logo size={48} />
          <label className="btn btn-soft btn-sm cursor-pointer">
            {busy ? t('d2.sf.uploading') : t('d2.sf.upload')}
            <input type="file" accept="image/png,image/jpeg,image/webp" className="hidden" onChange={(e) => { const f = e.target.files?.[0]; if (f) void upload(f); e.target.value = ''; }} />
          </label>
          {b.hasLogo && <button type="button" className="btn btn-soft btn-sm" onClick={() => void clearLogo()}>{t('d2.news.reset')}</button>}
          <span className="text-sm font-semibold text-mute">{t('d2.brand.logoNote')}</span>
        </div>
      </div>
      <ErrorLine text={error} />
    </Section>
  );
}
