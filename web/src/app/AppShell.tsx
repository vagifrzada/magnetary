import { QueryClientProvider } from '@tanstack/react-query';
import { MotionConfig } from 'motion/react';
import { useState } from 'react';
import { Outlet, ScrollRestoration } from 'react-router';
import { BottomNav } from '../components/BottomNav';
import { CurrencySwitch } from '../components/CurrencySwitch';
import { PrivacyToggle } from '../components/PrivacyToggle';
import { SideNav } from '../components/SideNav';
import { ToastProvider } from '../components/Toast';
import { QuickAddSheet } from '../modules/money/public';
import { CurrencyProvider } from '../lib/currency';
import { createQueryClient } from '../lib/queryClient';
import { useDesktop } from '../lib/useMediaQuery';
import { useToday } from '../lib/useToday';

export function AppShell() {
  const [queryClient] = useState(createQueryClient);
  const today = useToday();
  const [quickAddOpen, setQuickAddOpen] = useState(false);
  const desktop = useDesktop();

  return (
    <QueryClientProvider client={queryClient}>
      <CurrencyProvider>
        <MotionConfig reducedMotion="user">
          <ToastProvider>
            <div className="group/shell min-h-dvh lg:pl-60">
              <header className="sticky top-0 z-30 bg-mist/90 backdrop-blur">
                <div className="mx-auto flex max-w-3xl items-center justify-between px-4 py-2 pt-[max(0.5rem,env(safe-area-inset-top))] lg:max-w-5xl lg:px-8 lg:py-4">
                  <span className="num num-public text-sm font-semibold text-ink">{today.label}</span>
                  <div className="flex items-center gap-2">
                    <PrivacyToggle />
                    <CurrencySwitch />
                  </div>
                </div>
              </header>
              <main className="mx-auto max-w-3xl px-4 pt-4 pb-40 lg:max-w-5xl lg:px-8 lg:pb-12">
                <Outlet />
              </main>
              {desktop ? (
                <SideNav onAddExpense={() => setQuickAddOpen(true)} />
              ) : (
                <>
                  {/* It steps aside while a to-do, the note or another field on the page is being typed in. */}
                  <button
                    type="button"
                    onClick={() => setQuickAddOpen(true)}
                    className="fixed right-4 bottom-[calc(4.75rem+env(safe-area-inset-bottom))] z-30 flex items-center gap-2 rounded-full bg-teal px-5 py-3 text-base font-semibold text-white ring-4 ring-mist outline-offset-2 group-has-[main_input[type=text]:focus,main_textarea:focus]/shell:hidden focus-visible:outline-2 focus-visible:outline-teal"
                  >
                    <span aria-hidden="true" className="text-xl leading-none">
                      +
                    </span>
                    Add expense
                  </button>
                  <BottomNav />
                </>
              )}
              <QuickAddSheet open={quickAddOpen} onClose={() => setQuickAddOpen(false)} />
              {/* A new page starts at its top; Back returns to where the page was left. */}
              <ScrollRestoration />
            </div>
          </ToastProvider>
        </MotionConfig>
      </CurrencyProvider>
    </QueryClientProvider>
  );
}
