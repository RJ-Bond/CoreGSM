import { applyDefaultLook, useAppearance } from './appearance';
import MapBackground from './components/MapBackground';
import { onPageTitleDetail, tabTitle } from './pageTitle';
import { NewsUnreadDot } from './components/news/newsSeen';
import { UpdateBadge, shownUpdate, useUpdatePolling, useUpdateState } from './components/UpdateBadge';
import { paintGameTheme } from './gameThemes';
import { Suspense, useCallback, useEffect, useMemo, useRef, useState, type ReactNode } from 'react';
import { api, ApiError, clearCache, getToken, setToken, type Access, type Me } from './api';
import { AuthContext } from './auth';
import { onAccentChange, paintBrand, useAutoAccent } from './accent';
import NotificationBell from './components/NotificationBell';
import AttentionBell from './components/AttentionBell';
import RulesBanner from './components/RulesBanner';
import { AppFooter, ProfileMenu, RecentServers, TopLine, RouteProgress, Tooltips, restoreScroll, useHideOnScroll, usePanelPulse, useScrollMemory } from './components/ShellExtras';
import NotFound from './components/NotFound';
import { ConfirmHost } from './confirm';
import Login from './pages/Login';
import Register from './pages/Register';
import ServersPage from './pages/Servers';
import { applyServerPrefs, t, useI18n, type TKey } from './i18n';
import { lastPathOf, rememberPath } from './ui/lastPath';
import { lazyPage, PageFrame } from './lazyPage';
import { OfflineBar } from './components/OfflineBar';
import { MotionToggle } from './components/MotionToggle';
import { AuthCard, AuthShell, IconNews, IconServers, IconSettings, Logo, ThemeToggle, Toaster, Wordmark, applyDefaultTheme, setThemeScope, navigate, parseRoute, toast, useRoute } from './ui';

// loaded on demand: the server list (the first screen) does not wait for these
const NewsFeed = lazyPage(() => import('./pages/NewsFeed'));
const AdminPage = lazyPage(() => import('./pages/Admin'));
const ProfilePage = lazyPage(() => import('./pages/Profile'));
const PublicProfilePage = lazyPage(() => import('./pages/PublicProfile'));
const StatusPage = lazyPage(() => import('./pages/Status'));
const AboutPage = lazyPage(() => import('./pages/About'));
const UiKitPage = lazyPage(() => import('./pages/UiKit'));
const CommunityPage = lazyPage(() => import('./pages/Community'));
const PlayerPage = lazyPage(() => import('./pages/Player'));
const BansPage = lazyPage(() => import('./pages/Bans'));
// rare screens: the first-run wizard, the e-mail flows, the tour and the command palette
const Setup = lazyPage(() => import('./pages/Setup'));
const ForgotPassword = lazyPage(() => import('./pages/ForgotPassword'));
const ResetPassword = lazyPage(() => import('./pages/ResetPassword'));
const VerifyEmail = lazyPage(() => import('./pages/VerifyEmail'));
const Tour = lazyPage(() => import('./components/Tour'));
const PlayerWelcome = lazyPage(() => import('./components/PlayerWelcome'));
const WhatsNew = lazyPage(() => import('./components/WhatsNew'));
const CommandPalette = lazyPage(() => import('./components/CommandPalette'));

const IconCommunity = () => (
  <svg width="22" height="22" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round" aria-hidden>
    <circle cx="9" cy="8" r="3.2" /><path d="M3 20c0-3.3 2.7-5.5 6-5.5s6 2.2 6 5.5" /><circle cx="17" cy="9" r="2.4" /><path d="M16.5 14.6c2.6.2 4.5 2 4.5 4.9" />
  </svg>
);

const IconBans = () => (
  <svg width="22" height="22" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round" aria-hidden>
    <circle cx="12" cy="12" r="9" /><path d="m5.7 5.7 12.6 12.6" />
  </svg>
);

const IconStatus = () => (
  <svg width="22" height="22" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round" aria-hidden>
    <path d="M22 12h-4l-3 9L9 3l-3 9H2" />
  </svg>
);

interface PageDef { id: string; label: TKey; icon: () => ReactNode; admin?: boolean }

// everybody can open the server list and the news; everything that changes the panel is in "Админка"
const PAGES: PageDef[] = [
  { id: 'servers', label: 'nav.servers', icon: IconServers },
  { id: 'news', label: 'nav.news', icon: IconNews },
  { id: 'status', label: 'nav.status', icon: IconStatus },
  { id: 'community', label: 'nav.community', icon: IconCommunity },
  { id: 'bans', label: 'nav.bans', icon: IconBans },
  { id: 'admin', label: 'nav.admin', icon: IconSettings, admin: true },
];

const ADMIN_TITLES: Record<string, string> = {
  start: 'Начало работы',
  servers: 'Серверы',
  discord: 'Discord',
  news: 'Новости',
  alerts: 'Оповещения',
  cards: 'Карточки',
  community: 'Сообщество',
  users: 'Пользователи',
  journal: 'Журнал',
  health: 'Здоровье',
  system: 'Система',
  settings: 'Настройки',
};

const DEFAULT_ACCESS: Access = { publicPanel: true, registration: true, registrationMode: 'open', rules: '', discordLogin: false, brand: { name: 'CoreGSM', color: '#4f46e5', hasLogo: false, logoV: 0 } };

/**
 * Brand colour, name and tab colour; recomputed when the theme flips.
 * Safeguards: white text on filled buttons keeps >= 4.5:1 (the fill is darkened, hue kept); brand-coloured text (--link)
 * keeps >= 4.5:1 on the card and soft surfaces of the current theme (darkened in light, lightened in dark).
 */
/**
 * `known`: the answer of the panel about itself has arrived. Until then `b` is only a placeholder with no theme and no look, and applying it
 * would turn a page that the inline script of index.html has just painted in the Ember look back to the classic one (and write that
 * into the remembered defaults) until the answer came: a second of the old design on every reload.
 */
function useBrand(b: Access['brand'], known: boolean) {
  // the community's default theme, for visitors who have not picked one
  useEffect(() => { if (known) applyDefaultTheme(b.theme ?? 'dark'); }, [b.theme, known]);
  // the community's default look, for visitors who have not chosen one in their profile
  useEffect(() => { if (known) { applyDefaultLook(b.look ?? 'classic'); document.documentElement.removeAttribute('data-look-pending'); } }, [b.look, known]);
  // a game theme also tints the page glow and lays the game's picture across the top
  useEffect(() => { if (known) paintGameTheme(b.preset); }, [b.preset, known]);
  useEffect(() => {
    if (!known) return undefined;
    const root = document.documentElement;
    // paintBrand (accent.ts) applies the community colour, or the game accent chosen in «Внешний вид»
    const apply = () => paintBrand(b.color, b.color2);
    apply();
    const mo = new MutationObserver(apply);
    mo.observe(root, { attributes: true, attributeFilter: ['data-theme'] });
    const off = onAccentChange(apply);
    // "as in the system" theme: follow the OS switching while the page is open
    const mq = window.matchMedia('(prefers-color-scheme: dark)');
    mq.addEventListener?.('change', apply);
    return () => {
      mo.disconnect();
      off();
      mq.removeEventListener?.('change', apply);
    };
  }, [b.color, b.color2, known]);
}

interface Boot { ready: boolean; offline: boolean; needsSetup: boolean; me: Me | null; access: Access }

const IconSearch = () => (
  <svg width="18" height="18" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2.2" strokeLinecap="round" strokeLinejoin="round" aria-hidden>
    <circle cx="11" cy="11" r="7" />
    <path d="M21 21l-4.3-4.3" />
  </svg>
);

export default function App() {
  const [{ ember }] = useAppearance();
  const { page: rawPage, sub } = useRoute();
  // the bottom bar of a phone returns to the place you left in a section
  const here = sub ? `/${rawPage}/${sub}` : `/${rawPage}`;
  useEffect(() => { rememberPath(rawPage, here); }, [rawPage, here]);
  // re-renders the whole shell when the language or a regional setting changes
  useI18n();
  // the admin area keeps a theme of its own (the header button then changes only that one)
  useEffect(() => { setThemeScope(rawPage === 'admin'); }, [rawPage]);
  // the header lifts off the page once it scrolls (a class on the element, no state: nothing re-renders on scroll)
  useEffect(() => {
    let on = false;
    const sync = () => {
      const now = window.scrollY > 8;
      if (now === on) return;
      on = now;
      document.querySelector('header.hdr')?.classList.toggle('is-scrolled', now);
    };
    window.addEventListener('scroll', sync, { passive: true });
    sync();
    return () => window.removeEventListener('scroll', sync);
  }, []);
  const [boot, setBoot] = useState<Boot>({ ready: false, offline: false, needsSetup: false, me: null, access: DEFAULT_ACCESS });
  const [updateAvailable, setUpdateAvailable] = useState(false);
  const [authing, setAuthing] = useState(false);
  const [paletteOpen, setPaletteOpen] = useState(false);
  const paletteRef = useRef(false);
  const shellOk = useRef(false);
  paletteRef.current = paletteOpen;
  const mainRef = useRef<HTMLElement>(null);

  // who is signed in, what is open to guests, and whether the first-run wizard is still pending
  const load = useCallback(async () => {
    const [access, setup] = await Promise.all([
      api<Access>('/access').catch(() => DEFAULT_ACCESS),
      api<{ needed: boolean }>('/setup/status').catch(() => ({ needed: false })),
    ]);
    let me: Me | null = null;
    let offline = false;
    if (getToken()) {
      try {
        me = await api<Me>('/me');
      } catch (e) {
        // only a rejected token ends the session; a network error or a 5xx must not log anyone out
        if (e instanceof ApiError && e.status === 401) setToken('');
        else offline = true;
      }
    }
    // language and regional settings of the account apply as soon as we know who is signed in
    if (me?.prefs) applyServerPrefs(me.prefs);
    setBoot((prev) => {
      if (offline) return prev.ready && prev.me ? prev : { ...prev, ready: true, offline: true };
      return { ready: true, offline: false, needsSetup: setup.needed, me, access };
    });
  }, []);

  const meRef = useRef<Me | null>(null);
  const accessRef = useRef<Access>(DEFAULT_ACCESS);
  meRef.current = boot.me;
  accessRef.current = boot.access;
  const loggingOut = useRef(false);

  useEffect(() => { void load(); }, [load]);

  // while the server is unreachable at start, try again by itself
  useEffect(() => {
    if (!boot.offline) return;
    const timer = setInterval(() => void load(), 10_000);
    return () => clearInterval(timer);
  }, [boot.offline, load]);

  // back from "Войти через Discord": the backend puts the new session token into the address (/auth/<jwt>).
  // The token leaves the address bar at once (no history entry), is checked with /me and only then kept.
  const pendingJwt = useRef('');
  useEffect(() => {
    if (rawPage !== 'auth' || !sub) return;
    pendingJwt.current = sub;
    setAuthing(true);
    navigate('/servers', { replace: true });
  }, [rawPage, sub]);
  useEffect(() => {
    if (!boot.ready || !authing) return;
    const jwt = pendingJwt.current;
    pendingJwt.current = '';
    if (!jwt) { setAuthing(false); return; }
    // already signed in: the link is ignored
    if (boot.me) { setAuthing(false); return; }
    void (async () => {
      let ok = false;
      try {
        ok = (await fetch('/api/me', { headers: { Authorization: `Bearer ${jwt}` } })).ok;
      } catch {
        ok = false;
      }
      if (ok) {
        setToken(jwt);
        await load();
      } else {
        toast(t('app.discordFail'), 'err');
        navigate('/login');
      }
      setAuthing(false);
    })();
  }, [boot.ready, boot.me, authing, load]);

  useEffect(() => {
    // a rejected token (expired, account removed) comes back as this event; several requests may report it at once
    let timer = 0;
    const out = () => {
      window.clearTimeout(timer);
      timer = window.setTimeout(() => {
        // nobody was signed in, we signed out ourselves, or a new sign-in has already happened: nothing to do
        if (!meRef.current || loggingOut.current || getToken()) return;
        toast(t('app.sessionEnded'), 'info');
        setBoot((p) => ({ ...p, me: null }));
        const { page } = parseRoute();
        const publicRoute = accessRef.current.publicPanel && (page === '' || page === 'servers' || page === 'news' || page === 'status' || page === 'community' || page === 'bans' || page === 'about' || page === 'player' || page === 'u');
        if (!publicRoute) navigate('/login');
        void load();
      }, 300);
    };
    window.addEventListener('coregsm:logout', out);
    return () => {
      window.clearTimeout(timer);
      window.removeEventListener('coregsm:logout', out);
    };
  }, [load]);

  const { me, access } = boot;
  const isAdmin = me?.role === 'admin';

  useUpdatePolling(isAdmin, setUpdateAvailable);
  const updState = useUpdateState();
  // the Admin link leads straight to the updates while one waits or is being installed
  const adminHref = isAdmin && shownUpdate(updState) ? '/admin/settings/updates' : '/admin';

  const logout = useCallback(async () => {
    if (loggingOut.current) return;
    loggingOut.current = true;
    try {
      // ends the session on the server too; a failure (404, no connection) must not keep the user signed in
      await api('/sessions/current', 'DELETE');
    } catch {
      /* ignore */
    }
    setToken('');
    clearCache();
    navigate('/servers');
    await load();
    loggingOut.current = false;
  }, [load]);

  useBrand(access.brand, boot.ready && !boot.offline);
  useAutoAccent(boot.ready && !boot.offline && !boot.needsSetup, { page: rawPage, sub });

  // Ctrl/Cmd+K: the command palette (not over another dialog, not on the sign-in screens)
  useEffect(() => {
    const onKey = (e: KeyboardEvent) => {
      if (!(e.ctrlKey || e.metaKey) || e.altKey || e.shiftKey || e.key.toLowerCase() !== 'k') return;
      if (!shellOk.current) return;
      if (!paletteRef.current && document.querySelector('[aria-modal="true"]')) return;
      e.preventDefault();
      setPaletteOpen((o) => !o);
    };
    const onOpen = () => { if (shellOk.current) setPaletteOpen(true); };
    window.addEventListener('keydown', onKey);
    window.addEventListener('coregsm:palette', onOpen);
    return () => { window.removeEventListener('keydown', onKey); window.removeEventListener('coregsm:palette', onOpen); };
  }, []);

  const isStaff = isAdmin || me?.role === 'moderator';
  const ctx = useMemo(() => ({ me, isAdmin: !!isAdmin, isStaff, access, reload: load, logout }), [me, isAdmin, isStaff, access, load, logout]);

  // ---- document title and focus follow the route ----
  const visible = PAGES.filter((p) => !p.admin || isStaff);
  // a public player page (/u/<name>) is open to guests even when the rest of the panel is closed
  const showAuth = !me && rawPage !== 'u' && (!access.publicPanel || rawPage === 'login' || rawPage === 'auth' || rawPage === 'register');
  shellOk.current = boot.ready && !authing && !boot.offline && !boot.needsSetup && !showAuth;
  // a first segment nobody knows (typo, old link) gets the 404 page; known-but-unavailable routes keep falling back to the list
  const notFound = rawPage !== '' && !['login', 'register', 'auth', 'profile', 'u', '_ui', 'forgot', 'reset', 'verify', 'player', 'about'].includes(rawPage) && !PAGES.some((p) => p.id === rawPage);
  const page = notFound ? '404' : rawPage === 'u' ? 'u' : rawPage === 'about' ? 'about' : rawPage === 'player' && sub ? 'player' : rawPage === 'profile' && me ? 'profile' : rawPage === '_ui' && isAdmin ? '_ui' : visible.some((p) => p.id === rawPage) ? rawPage : 'servers';
  const adminSection = sub.split('/')[0];
  let publicName = '';
  if (page === 'u' || page === 'player') {
    try { publicName = decodeURIComponent(sub.split('/')[0]); } catch { publicName = sub.split('/')[0]; }
  }
  const sectionTitle = boot.needsSetup
    ? t('title.setup')
    : showAuth
      ? rawPage === 'register' && access.registration ? t('auth.register') : t('auth.signIn')
      : page === '_ui'
        ? 'UI-кит'
        : page === '404'
        ? t('title.notfound')
        : page === 'about'
        ? t('foot.about')
        : page === 'u' || page === 'player'
        ? publicName
        : page === 'profile'
        ? t('hdr.profile')
        : page === 'admin'
          ? (ADMIN_TITLES[adminSection] ? `${t('nav.admin')} · ${ADMIN_TITLES[adminSection]}` : t('nav.admin'))
          : (() => { const d = PAGES.find((p) => p.id === page); return d ? t(d.label) : ''; })();
  // players now in the tab title and a dot on the icon (only where the panel is shown)
  const livePlayers = usePanelPulse(shellOk.current && access.publicPanel !== false);
  const [titleDetail, setTitleDetail] = useState<string | null>(null);
  useEffect(() => onPageTitleDetail(setTitleDetail), []);
  // the page is on the root element: a look may lay out the shell differently for the admin area
  useEffect(() => { document.documentElement.dataset.page = page; }, [page]);
  useEffect(() => {
    const title = boot.ready && sectionTitle ? tabTitle(sectionTitle, page === 'servers' ? titleDetail : null, access.brand.name) : access.brand.name;
    document.title = livePlayers > 0 && shellOk.current ? `(${livePlayers}) ${title}` : title;
  }, [boot.ready, sectionTitle, titleDetail, page, access.brand.name, livePlayers]);
  useScrollMemory();
  const navHidden = useHideOnScroll();

  const routeKey = `${page}/${page === 'servers' || page === 'admin' ? adminSection : ''}`;
  const firstRoute = useRef(true);
  useEffect(() => {
    if (!boot.ready) return;
    if (firstRoute.current) { firstRoute.current = false; return; }
    // «Back» returns to where the page was left, any other step starts at the top
    if (!restoreScroll()) window.scrollTo(0, 0);
    // a dialog (the tour, a confirmation) keeps the focus it has
    if (document.querySelector('[aria-modal="true"]')) return;
    mainRef.current?.focus({ preventScroll: true });
  }, [routeKey, boot.ready]);

  if (!boot.ready || authing) {
    return (
      <div className="grid min-h-dvh place-items-center text-2xl" role="status" aria-label={t('hdr.loading')}>
        <Wordmark />
      </div>
    );
  }

  if (boot.offline) {
    return (
      <div className="grid min-h-dvh place-items-center p-6">
        <div className="panel w-full max-w-sm space-y-4 p-6 text-center">
          <Wordmark className="text-2xl" />
          <p className="text-lg font-black" role="alert">{t('hdr.offlineTitle')}</p>
          <p className="font-semibold text-mute">{t('hdr.offlineText')}</p>
          <button className="btn btn-block" onClick={() => void load()}>{t('common.retry')}</button>
        </div>
        <OfflineBar />
        <Toaster />
      </div>
    );
  }

  if (boot.needsSetup) {
    return (
      <AuthContext.Provider value={ctx}>
        <PageFrame>
          <Setup onDone={() => void load()} />
        </PageFrame>
        <Toaster />
        <ConfirmHost />
      </AuthContext.Provider>
    );
  }

  // e-mail flows (forgot / reset / verify): open to everybody, also while the panel is closed or someone is signed in
  if (rawPage === 'forgot' || rawPage === 'reset' || rawPage === 'verify') {
    const token = sub.split('/')[0];
    return (
      <AuthContext.Provider value={ctx}>
        <MapBackground />
        <AuthShell>
          <PageFrame>
            {rawPage === 'forgot' ? <ForgotPassword /> : rawPage === 'reset' ? <ResetPassword token={token} /> : <VerifyEmail token={token} />}
          </PageFrame>
        </AuthShell>
        <Toaster />
        <ConfirmHost />
      </AuthContext.Provider>
    );
  }

  // sign-in / registration screens: for a closed panel they are the only thing a guest sees
  if (showAuth) {
    const done = () => { navigate('/servers'); void load(); };
    const mode = rawPage === 'register' && access.registration ? 'register' : 'login';
    // after a failed Discord sign-in the backend sends /login/<message>
    let notice = '';
    if (rawPage === 'login' && sub) {
      try { notice = decodeURIComponent(sub); } catch { notice = sub; }
    }
    return (
      <AuthContext.Provider value={ctx}>
        <AuthShell>
          <AuthCard mode={mode}>
            {mode === 'register' ? <Register onDone={done} /> : <Login onDone={done} notice={notice} />}
          </AuthCard>
        </AuthShell>
        <Toaster />
        <ConfirmHost />
      </AuthContext.Provider>
    );
  }

  const dot = <UpdateBadge className="ml-1.5 align-middle" />;

  return (
    <AuthContext.Provider value={ctx}>
      <a
        href="/servers"
        className="skip-link"
        onClick={(e) => { e.preventDefault(); mainRef.current?.focus(); }}
      >
        {t('nav.skip')}
      </a>
      <RouteProgress routeKey={routeKey} />
      <MapBackground />
      <Tooltips />
      <div className={`app-wrap mx-auto min-h-full ${page === 'admin' ? 'max-w-[100rem]' : 'max-w-6xl'} px-3 pb-[calc(6.5rem+env(safe-area-inset-bottom,0px))] pt-3 sm:px-6 sm:pt-4 md:pb-16`}>
        {ember && <TopLine />}
        <header className="hdr glass sticky top-2 z-30 mb-5 flex items-center gap-x-2 rounded-ui-xl py-2 pl-3 pr-2 sm:top-3 md:mb-7 md:gap-x-3 md:pl-4">
          <a href="/servers" aria-label={access.brand.name} className="flex min-w-0 items-center gap-2.5 text-xl font-black tracking-tight max-md:flex-1 sm:text-[22px] md:max-w-60 md:shrink-0">
            <Logo size={34} alt="" />
            <Wordmark className="hdr-word min-w-0 truncate" />
          </a>
          {/* desktop navigation; on phones the same sections live in the bottom bar */}
          <nav className="seg hdr-nav hidden md:inline-flex" aria-label={t('nav.sections')}>
            {visible.map((p) => (
              <a key={p.id} href={p.id === 'admin' ? adminHref : `/${p.id}`} aria-current={page === p.id ? 'page' : undefined} title={t(p.label)} className="seg-item py-1.5!">
                {p.icon()}<span>{t(p.label)}</span>
                {p.id === 'news' && page !== 'news' && <NewsUnreadDot />}
                {p.id === 'admin' && dot}
              </a>
            ))}
          </nav>
          {page !== 'admin' && <RecentServers currentId={page === 'servers' ? Number(sub.split('/')[0]) || undefined : undefined} />}
          <div className="hdr-actions flex shrink-0 items-center gap-1 sm:gap-1.5">
            <button
              type="button"
              onClick={() => setPaletteOpen(true)}
              className="btn-soft hdr-search"
              aria-label={t('hdr.searchAria')}
              aria-haspopup="dialog"
              title={t('hdr.searchTitle')}
            >
              <IconSearch />
            </button>
            {isAdmin && <AttentionBell />}
            {me && <NotificationBell initialUnread={me.unreadNotifications ?? 0} />}
            <MotionToggle />
            <ThemeToggle />
            <i className="hdr-sep" aria-hidden />
            {me ? (
              <>
                <ProfileMenu me={me} isStaff={isStaff} logout={() => void logout()} active={page === 'profile'} />
              </>
            ) : (
              <>
                <a href="/login" className="btn btn-soft btn-sm">{t('hdr.login')}</a>
                {access.registration && <a href="/register" className="btn btn-sm hidden sm:inline-flex">{t('hdr.register')}</a>}
              </>
            )}
          </div>
        </header>

        <main id="main-content" ref={mainRef} tabIndex={-1} key={page} className="pop min-w-0 outline-hidden">
          {me && !isStaff && <RulesBanner />}
          <PageFrame>
            {page === 'servers' && <ServersPage sub={sub} />}
            {page === 'news' && <NewsFeed sub={sub} />}
            {page === 'status' && <StatusPage sub={sub} />}
            {page === 'community' && <CommunityPage />}
            {page === 'bans' && <BansPage />}
            {page === 'about' && <AboutPage brand={access.brand.name} />}
            {page === 'player' && <PlayerPage name={publicName} />}
            {page === 'admin' && <AdminPage sub={sub} updateAvailable={updateAvailable} />}
            {page === 'profile' && <ProfilePage />}
            {page === 'u' && <PublicProfilePage username={publicName} />}
            {page === '_ui' && <UiKitPage />}
            {page === '404' && <NotFound />}
          </PageFrame>
        </main>

        <Toaster />
        <ConfirmHost />
        <Suspense fallback={null}>
          {isAdmin && <Tour />}
          {me && !isStaff && <PlayerWelcome />}
          {isAdmin && <WhatsNew />}
          {paletteOpen && <CommandPalette onClose={() => setPaletteOpen(false)} isStaff={isStaff} isAdmin={!!isAdmin} />}
        </Suspense>

        <AppFooter brand={access.brand.name} version={isStaff ? access.version : null} compact={page === 'admin' || ember} links={page !== 'admin'} />

        <nav
          className={`nav-bottom glass fixed inset-x-3 z-40 mx-auto max-w-md rounded-ui-xl md:hidden ${navHidden ? 'is-hidden' : ''}`}
          style={{ bottom: 'max(0.75rem, env(safe-area-inset-bottom, 0px))' }}
          aria-label={t('nav.sections')}
        >
          <ul className="flex px-1.5">
            {visible.map((p) => {
              const active = page === p.id;
              return (
                <li key={p.id} className="flex-1">
                  <a
                    href={p.id === 'admin' ? adminHref : lastPathOf(p.id, active)}
                    aria-current={active ? 'page' : undefined}
                    className={`bn-item relative flex min-h-[58px] flex-col items-center gap-0.5 px-1 pb-1.5 pt-2 text-xs font-extrabold ${active ? 'text-link' : 'text-mute'}`}
                  >
                    <span className={`relative grid h-7 w-14 place-items-center rounded-full transition ${active ? 'bg-linear-to-br from-brand to-brand-2 text-white shadow-pop' : ''}`}>
                      {p.icon()}
                      {p.id === 'admin' && <UpdateBadge className="bn-update" />}
                    </span>
                    {t(p.label)}
                    {p.id === 'news' && page !== 'news' && <NewsUnreadDot className="nw-unread-abs" />}
                  </a>
                </li>
              );
            })}
            {!me && (
              <li className="flex-1">
                <a href={access.registration ? '/register' : '/login'} className="flex min-h-[58px] flex-col items-center gap-0.5 px-1 pb-1.5 pt-2 text-xs font-extrabold text-link">
                  <span className="grid h-7 w-14 place-items-center rounded-full bg-soft text-lg" aria-hidden>→</span>
                  {t('hdr.login')}
                </a>
              </li>
            )}
          </ul>
        </nav>
      </div>
    </AuthContext.Provider>
  );
}
