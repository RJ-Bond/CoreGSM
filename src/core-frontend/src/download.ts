import { fetchStepUp, getToken } from './api';
import { errorText } from './apiErrors';
import { t } from './i18n';

/** save an authenticated GET as a file */
export async function downloadFile(path: string, fallbackName: string) {
  const r = await fetchStepUp(`/api${path}`, { headers: { Authorization: `Bearer ${getToken() ?? ''}` } });
  if (!r.ok) throw new Error(errorText(await r.json().catch(() => null), t('d2.bk.getFail')));
  const name = /filename="?([^"]+)"?/.exec(r.headers.get('content-disposition') ?? '')?.[1] ?? fallbackName;
  const url = URL.createObjectURL(await r.blob());
  const a = document.createElement('a');
  a.href = url;
  a.download = name;
  a.click();
  setTimeout(() => URL.revokeObjectURL(url), 10_000);
}
