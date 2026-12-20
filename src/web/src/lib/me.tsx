import type { MeLlm, MeUser, MeView, SettingsPatch, SettingsView, UserSettings } from '@magnetary/shared';
import { createContext, useCallback, useContext, useEffect, useMemo, useRef, useState, type ReactNode } from 'react';
import { api } from './api';
import { LocaleProvider } from './i18n';
import { markSeeded, seedFromBrowser } from './settingsSeed';
import { adoptTheme, setThemePersister } from './theme';
import { setAppTimeZone } from './today';

type MeContextValue = {
  user: MeUser;
  llm: MeLlm;
  view: SettingsView;
  save: (patch: SettingsPatch) => Promise<void>;
  locate: () => Promise<void>;
};

const MeContext = createContext<MeContextValue | null>(null);

/** The settings after `patch`, as the server will answer them. */
function withPatch(view: SettingsView, patch: SettingsPatch): SettingsView {
  const settings: UserSettings = Object.assign({}, view.settings, patch);
  return { ...view, settings, timeZone: settings.timeZone ?? view.defaults.timeZone };
}

/** The settings a change leaves, held until the router loads `me` again (a new `me` replaces them). */
type Held = { source: MeView; view: SettingsView };

/**
 * Hands the logged-in user (from `GET /api/auth/me`) and their settings to everything inside the session gate. It sets
 * the time zone every date is read in before anything draws, shows a settings change at once (and takes it back if the
 * server refuses it), and seeds the server with the currency and theme this browser had saved.
 */
export function MeProvider({ me, children }: { me: MeView; children: ReactNode }) {
  const [held, setHeld] = useState<Held | null>(() => {
    const seed = seedFromBrowser(me.user.id, me.settings);
    return seed ? { source: me, view: withPatch(me, seed) } : null;
  });
  const view: SettingsView = held?.source === me ? held.view : me;
  const current = useRef({ me, view });
  current.current = { me, view };
  // Saves that have not answered yet: only the last answer is shown, so an early one cannot undo a later change.
  const saving = useRef(0);

  setAppTimeZone(view.timeZone);

  const save = useCallback(async (patch: SettingsPatch) => {
    const { me: source, view: before } = current.current;
    setHeld({ source, view: withPatch(before, patch) });
    saving.current += 1;
    try {
      const answer = await api<SettingsView>('/api/account/settings', { method: 'PATCH', body: patch });
      if (saving.current === 1) setHeld({ source: current.current.me, view: answer });
    } catch (error) {
      setHeld({ source, view: before });
      throw error;
    } finally {
      saving.current -= 1;
    }
  }, []);

  // Sends this device's time zone; the server also finds the city of its address while the weather follows it. A save
  // in flight wins, so its answer is not undone by this one.
  const locate = useCallback(async () => {
    const timeZone = Intl.DateTimeFormat().resolvedOptions().timeZone;
    if (!timeZone) return;
    const answer = await api<SettingsView>('/api/account/locate', { method: 'POST', body: { timeZone } });
    if (saving.current === 0) setHeld({ source: current.current.me, view: answer });
  }, []);

  useEffect(() => {
    const { id } = me.user;
    const seed = seedFromBrowser(id, me.settings);
    let seeded: Promise<unknown> = Promise.resolve();
    if (seed) {
      seeded = api<SettingsView>('/api/account/settings', { method: 'PATCH', body: seed }).then(
        (answer) => {
          markSeeded(id);
          setHeld({ source: current.current.me, view: answer });
        },
        () => {
          // The browser's choices still apply here; the next load tries again.
        },
      );
    } else {
      markSeeded(id);
    }
    // After the seed has answered, so the two answers cannot race. A failed lookup changes nothing.
    void seeded.then(() => locate()).catch(() => undefined);
    // Once for each logged-in user, whatever `me` is loaded again.
  }, [me.user.id, locate]);

  // The server's theme wins when `me` is loaded, but a theme chosen meanwhile is not undone by a slow answer.
  useEffect(() => adoptTheme(current.current.view.settings.theme), [me]);
  useEffect(() => {
    setThemePersister((theme) => void save({ theme }).catch(() => undefined));
    return () => setThemePersister(null);
  }, [save]);

  const value = useMemo(
    () => ({ user: me.user, llm: me.llm, view, save, locate }),
    [me.user, me.llm, view, save, locate],
  );
  const { locale } = view.settings;
  // Keyed by the language, so a switch redraws everything, the formatters' output included.
  return (
    <MeContext value={value}>
      <LocaleProvider key={locale} locale={locale}>
        {children}
      </LocaleProvider>
    </MeContext>
  );
}

function useMeContext(): MeContextValue {
  const value = useContext(MeContext);
  if (!value) throw new Error('useMe must be used inside MeProvider');
  return value;
}

/** Who is logged in. Only valid inside the session gate. */
export function useMe(): MeUser {
  return useMeContext().user;
}

/** Whether this server has a model for the assistant, and whether it hears audio. */
export function useMeLlm(): MeLlm {
  return useMeContext().llm;
}

/** The settings, the time zone in effect and the app's defaults. */
export function useSettings(): SettingsView {
  return useMeContext().view;
}

/** Saves some settings: they show at once, and the promise fails (with them taken back) when the server says no. */
export function useSaveSettings(): (patch: SettingsPatch) => Promise<void> {
  return useMeContext().save;
}

/** Finds the device's time zone and, while the weather follows it, the city of the internet connection; may fail. */
export function useLocate(): () => Promise<void> {
  return useMeContext().locate;
}
