import React from 'react';
import { keepInstallPrompt } from './installPrompt';
import ReactDOM from 'react-dom/client';
// variable Manrope (the Ember look): Latin and Cyrillic subsets, one file per subset covers weights 200-800 (font-black maps to 800).
// Loaded with the main styles, not after the script has run: the rules only name the files, a font is fetched when text uses it, and the
// typeface arrives with the first paint instead of swapping in a second later
import '@fontsource-variable/manrope/wght.css';
import '@fontsource-variable/golos-text/wght.css';
// the wide face of the news headlines (Cyrillic)
import '@fontsource-variable/unbounded/wght.css';
// the monospace of addresses and codes (Latin and Cyrillic)
import '@fontsource-variable/jetbrains-mono/wght.css';
import './index.css';
import './styles/servers.css';
import './styles/detail.css';
import './styles/system.css';
import './styles/news-page.css';
import './styles/profile.css';
// depth, headings, background, tooltips, header and footer, reaction of link cards
import './styles/polish.css';
import './styles/ember.css';
import './styles/ember2.css';
// the button system last: one source of truth for every .btn* class
import './styles/buttons.css';
// phone layout fixes: loaded after the others, so it wins at equal specificity
import './styles/mobile.css';
import './styles/visual.css';
// the areas with sheets of their own: after the shared ones. The admin area brings admin.css with its code.
import './styles/home.css';
import './styles/news.css';
import './reauth';
import App from './App';
import { RootBoundary } from './RootBoundary';
import { api, getToken } from './api';
import { toast } from './ui/toast';
import { initAppearance } from './appearance';
import { initEmberAccent } from './emberAccent';
import { initRum } from './rum';
import { QueryProvider } from './ui/query';
import { ready as i18nReady } from './i18n';
import { installViewport } from './ui/viewport';
import { initDensity, installMagnetic, installSegIndicator } from './useMotion';

// before the first paint: the accessibility options (less motion, large text, high contrast), the saved density, the magnetic call-to-action buttons and the sliding tab pill
initAppearance();
initEmberAccent();
initRum();
initDensity();
installMagnetic();
installSegIndicator();
installViewport();

// the English dictionary is a separate chunk: wait for it so that an English page never flashes in Russian first
void i18nReady().then(() => {
  ReactDOM.createRoot(document.getElementById('root')!).render(
    <React.StrictMode>
      <RootBoundary>
        <QueryProvider>
          <App />
        </QueryProvider>
      </RootBoundary>
    </React.StrictMode>,
  );
});

// installable as an app (home screen on phones, window on desktop)
// the browser offers to install the panel as an app: keep the offer for the «Установить приложение» button
window.addEventListener('beforeinstallprompt', (e) => {
  e.preventDefault();
  keepInstallPrompt(e);
  window.dispatchEvent(new Event('coregsm:installable'));
});
if ('serviceWorker' in navigator) {
  window.addEventListener('load', () => { navigator.serviceWorker.register('/sw.js').catch(() => undefined); });
  // a new service worker took over a page that was already controlled: the page may run old scripts next to new
  // ones, so offer a reload (not forced: the person may be in the middle of a form)
  const hadController = !!navigator.serviceWorker.controller;
  let offered = false;
  navigator.serviceWorker.addEventListener('controllerchange', () => {
    if (!hadController || offered) return;
    offered = true;
    toast('Доступна новая версия панели', { kind: 'ok', duration: 60000, action: { label: 'Обновить', onClick: () => location.reload() } });
  });
  // the browser renewed the push subscription: the service worker subscribed again, the signed-in page stores it
  navigator.serviceWorker.addEventListener('message', (e: MessageEvent) => {
    if (e.data && e.data.type === 'push-resubscribe' && e.data.subscription && getToken()) {
      void api('/push/subscribe', 'POST', e.data.subscription).catch(() => undefined);
    }
  });
}

// pause decorative animations while the page is not visible or the window is not focused (see the black-square note in index.css)
{
  const sync = () => document.documentElement.toggleAttribute('data-hidden', document.hidden || !document.hasFocus());
  document.addEventListener('visibilitychange', sync);
  window.addEventListener('blur', sync);
  window.addEventListener('focus', sync);
  sync();
}

if (/[?&]flashdebug=1/.test(location.search)) void import('./flashDebug').then((m) => m.installFlashDebug());
{
  const m = location.search.match(/[?&]flat=(\w+)/);
  if (m) document.documentElement.setAttribute('data-flat', m[1]);
}
