import { QueryClientProvider } from '@tanstack/react-query';
import { MotionConfig } from 'motion/react';
import { lazy, Suspense, useEffect, useRef, useState } from 'react';
import { Outlet, ScrollRestoration, useLocation } from 'react-router';
import { BottomNav } from '../components/BottomNav';
import { CurrencySwitch } from '../components/CurrencySwitch';
import { PrivacyToggle } from '../components/PrivacyToggle';
import { SideNav } from '../components/SideNav';
import { ThemeToggle } from '../components/ThemeToggle';
import { ToastProvider } from '../components/Toast';
import type { QuickAddKind } from '../modules/money/public';
import { CurrencyProvider } from '../lib/currency';
import { useT } from '../lib/i18n';
import { useSaveSettings, useSettings } from '../lib/me';
import { preloaded } from '../lib/page';
import { createQueryClient } from '../lib/queryClient';
import { offlineEnabled } from '../offline';
import { OfflinePill } from '../offline/OfflinePill';
import { Preloader } from '../offline/Preloader';
import { OfflineQueryProvider } from '../offline/Provider';
import { useSidebarCollapsed } from '../lib/sidebar';
import { useDesktop } from '../lib/useMediaQuery';
import { useToday } from '../lib/useToday';
import { LiveSync } from './LiveSync';
import { messages } from './messages';

/** Pages laid out in tile grids, which get the wider column on a desktop; every other page keeps a narrower one (1152 px, 1280 px on a very wide screen). The top bar is always the wide one, so its buttons stay put from page to page. */
const WIDE_PAGES = [
  '/',
  '/expenses/analytics',
  '/trading',
  '/trading/calendar',
  '/trading/calculator',
  '/trading/review',
  '/trading/plan',
];

/** Read in the background or when it is first opened, so it never holds up the first screen. */
const QuickAddSheet = lazy(
  preloaded(() => import('../modules/money/public').then((m) => ({ default: m.QuickAddSheet }))),
);

export function AppShell() {
  const t = useT(messages);
  // Offline mode saves the cache on this device; without it the plain provider is all there is.
  const QueryProvider = offlineEnabled() ? OfflineQueryProvider : QueryClientProvider;
  const [queryClient] = useState(createQueryClient);
  const { settings, timeZone } = useSettings();
  const saveSettings = useSaveSettings();
  const today = useToday();
  // Another time zone is another today, so whatever was loaded for the old one is asked for again.
  const lastZone = useRef(timeZone);
  useEffect(() => {
    if (lastZone.current === timeZone) return;
    lastZone.current = timeZone;
    void queryClient.invalidateQueries();
  }, [queryClient, timeZone]);
  // The kind stays when the sheet closes, so its title doesn't change while it slides away.
  const [quickAdd, setQuickAdd] = useState<{ open: boolean; kind: QuickAddKind }>({ open: false, kind: 'expense' });
  const [quickAddUsed, setQuickAddUsed] = useState(false);
  const openQuickAdd = (kind: QuickAddKind) => {
    setQuickAddUsed(true);
    setQuickAdd({ open: true, kind });
  };
  const desktop = useDesktop();
  const [sidebarCollapsed, setSidebarCollapsed] = useSidebarCollapsed();
  const width = WIDE_PAGES.includes(useLocation().pathname)
    ? 'lg:max-w-7xl 2xl:max-w-[96rem]'
    : 'lg:max-w-6xl 2xl:max-w-7xl';

  return (
    <QueryProvider client={queryClient}>
      <CurrencyProvider
        initial={settings.currency}
        onChange={(currency) => void saveSettings({ currency }).catch(() => undefined)}
      >
        <MotionConfig reducedMotion="user">
          <ToastProvider>
            <LiveSync />
            <Preloader />
            <div
              data-folded={sidebarCollapsed || undefined}
              className={`group/shell min-h-dvh lg:transition-[padding-left] lg:duration-200 ${sidebarCollapsed ? 'lg:pl-18' : 'lg:pl-60'}`}
            >
              {/* In the Mac app the top bar moves the window; its buttons stay buttons (a drag region covers only the
                  elements that carry the attribute). */}
              <header data-tauri-drag-region className="sticky top-0 z-30 bg-mist/90 backdrop-blur">
                <div
                  data-tauri-drag-region
                  className={`mx-auto flex max-w-3xl items-center justify-between px-4 py-2 pt-[max(0.5rem,env(safe-area-inset-top))] lg:max-w-7xl lg:px-8 lg:py-4 2xl:max-w-[96rem]`}
                >
                  <span
                    data-tauri-drag-region
                    className="num num-public text-sm font-semibold whitespace-nowrap text-ink max-lg:group-has-[[data-offline-pill]]/shell:hidden"
                  >
                    {today.label}
                  </span>
                  <div data-tauri-drag-region className="ml-auto flex items-center gap-2">
                    {/* On a phone there is no room for both, so the pill stands in for the date. */}
                    <OfflinePill />
                    {/* On a desktop the add buttons live here, beside the toggles; a phone has them above its nav. */}
                    {desktop && (
                      <div className="mr-2 flex items-center gap-2">
                        <button
                          type="button"
                          onClick={() => openQuickAdd('income')}
                          className="flex h-11 items-center rounded-full bg-white px-4 text-sm font-semibold whitespace-nowrap text-teal outline-offset-2 focus-visible:outline-2 focus-visible:outline-teal"
                        >
                          {t.addIncome}
                        </button>
                        <button
                          type="button"
                          onClick={() => openQuickAdd('expense')}
                          className="flex h-11 items-center rounded-full bg-teal px-4 text-sm font-semibold whitespace-nowrap text-white outline-offset-2 focus-visible:outline-2 focus-visible:outline-teal"
                        >
                          {t.addExpense}
                        </button>
                      </div>
                    )}
                    <ThemeToggle />
                    <PrivacyToggle />
                    <CurrencySwitch />
                  </div>
                </div>
              </header>
              <main
                className={`mx-auto max-w-3xl px-4 pt-4 pb-[calc(10rem+env(safe-area-inset-bottom))] ${width} lg:px-8 lg:pb-12`}
              >
                <Outlet />
              </main>
              {desktop ? (
                <SideNav collapsed={sidebarCollapsed} onCollapsedChange={setSidebarCollapsed} />
              ) : (
                <>
                  {/* They step aside while a to-do, the note or another field on the page is being typed in. */}
                  <div className="fixed right-4 bottom-[calc(5.625rem+env(safe-area-inset-bottom))] z-30 flex items-center gap-2 group-has-[main_input[type=text]:focus,main_textarea:focus]/shell:hidden">
                    <button
                      type="button"
                      onClick={() => openQuickAdd('income')}
                      className="flex h-12 items-center rounded-full bg-white px-5 text-base font-semibold text-teal ring-4 ring-mist outline-offset-2 focus-visible:outline-2 focus-visible:outline-teal"
                    >
                      {t.addIncome}
                    </button>
                    <button
                      type="button"
                      onClick={() => openQuickAdd('expense')}
                      className="flex h-12 items-center rounded-full bg-teal px-5 text-base font-semibold text-white ring-4 ring-mist outline-offset-2 focus-visible:outline-2 focus-visible:outline-teal"
                    >
                      {t.addExpense}
                    </button>
                  </div>
                  <BottomNav />
                </>
              )}
              {quickAddUsed && (
                <Suspense fallback={null}>
                  <QuickAddSheet
                    open={quickAdd.open}
                    kind={quickAdd.kind}
                    onClose={() => setQuickAdd((state) => ({ ...state, open: false }))}
                  />
                </Suspense>
              )}
              {/* A new page starts at its top; Back returns to where the page was left. */}
              <ScrollRestoration />
            </div>
          </ToastProvider>
        </MotionConfig>
      </CurrencyProvider>
    </QueryProvider>
  );
}
