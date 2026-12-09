import { QueryClientProvider } from '@tanstack/react-query';
import { MotionConfig } from 'motion/react';
import { useState } from 'react';
import { Outlet } from 'react-router';
import { BottomNav } from '../components/BottomNav';
import { CurrencySwitch } from '../components/CurrencySwitch';
import { ToastProvider } from '../components/Toast';
import { QuickAddSheet } from '../features/transactions/QuickAddSheet';
import { CurrencyProvider } from '../lib/currency';
import { createQueryClient } from '../lib/queryClient';
import { useToday } from '../lib/useToday';

export function AppShell() {
  const [queryClient] = useState(createQueryClient);
  const today = useToday();
  const [quickAddOpen, setQuickAddOpen] = useState(false);

  return (
    <QueryClientProvider client={queryClient}>
      <CurrencyProvider>
        <MotionConfig reducedMotion="user">
          <ToastProvider>
            <div className="min-h-dvh">
              <header className="sticky top-0 z-30 bg-seaglass/90 backdrop-blur">
                <div className="mx-auto flex max-w-3xl items-center justify-between px-4 py-3 pt-[max(0.75rem,env(safe-area-inset-top))]">
                  <CurrencySwitch />
                  <span className="num text-sm font-medium text-ink">{today.label}</span>
                </div>
              </header>
              <main className="mx-auto max-w-3xl px-4 pt-4 pb-40">
                <Outlet />
              </main>
              <button
                type="button"
                onClick={() => setQuickAddOpen(true)}
                className="fixed right-4 bottom-[calc(4.75rem+env(safe-area-inset-bottom))] z-30 flex items-center gap-2 rounded-full bg-caspian px-5 py-3 text-base font-semibold text-surface shadow-lg ring-4 ring-seaglass outline-offset-2 focus-visible:outline-2 focus-visible:outline-caspian"
              >
                <span aria-hidden="true" className="text-xl leading-none">
                  +
                </span>
                Add expense
              </button>
              <BottomNav />
              <QuickAddSheet open={quickAddOpen} onClose={() => setQuickAddOpen(false)} />
            </div>
          </ToastProvider>
        </MotionConfig>
      </CurrencyProvider>
    </QueryClientProvider>
  );
}
