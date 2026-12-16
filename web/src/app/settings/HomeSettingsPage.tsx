import { TILE_IDS, type TileId } from '@magnetary/shared';
import { useQueryClient } from '@tanstack/react-query';
import { PAGE_TITLE_CLASS } from '../../components/formControls';
import { BackLink } from '../../components/parts';
import { ReorderList } from '../../components/ReorderList';
import { Switch } from '../../components/Switch';
import { useToast } from '../../components/Toast';
import { useT } from '../../lib/i18n';
import { useSaveSettings, useSettings } from '../../lib/me';
import { placeTiles, tileSpecs, useModules } from '../../modules/context';
import type { TileSpec } from '../../modules/types';
import { messages } from './messages';

const isTileId = (id: string): id is TileId => TILE_IDS.some((known) => known === id);

/** Which tiles Home shows and in what order: a switch for each and a drag handle, saved with your settings. */
export function HomeSettingsPage() {
  const t = useT(messages);
  const { settings } = useSettings();
  const save = useSaveSettings();
  const toast = useToast();
  const client = useQueryClient();
  const { hidden, order } = settings.home;
  const specs = placeTiles(tileSpecs(useModules()), order);

  async function change(home: { hidden: TileId[]; order: TileId[] }) {
    try {
      await save({ home });
      void client.invalidateQueries({ queryKey: ['home'] });
    } catch (error) {
      toast(t.homeSaveFailed, 'error');
      throw error;
    }
  }

  function toggle(spec: TileSpec, on: boolean) {
    if (!isTileId(spec.id)) return;
    const id = spec.id;
    void change({ hidden: on ? hidden.filter((tile) => tile !== id) : [...hidden, id], order }).catch(() => undefined);
  }

  return (
    <div className="flex flex-col gap-3">
      <BackLink to="/settings">{t.settings}</BackLink>
      <h1 className={`px-1 ${PAGE_TITLE_CLASS}`}>{t.homeTitle}</h1>
      <p className="px-1 text-base text-ink/72">{t.homeHint}</p>
      <div className="max-w-xl rounded-[26px] bg-white p-3.5">
        <ReorderList
          label={t.homeTiles}
          items={specs}
          idOf={(spec) => spec.id}
          labelOf={(spec) => spec.title}
          trailingButtons={2}
          onReorder={(ids) => change({ hidden, order: ids.filter(isTileId) })}
          renderRow={(spec) => (
            <div className="px-2">
              <Switch
                label={spec.title}
                checked={!hidden.some((id) => id === spec.id)}
                onChange={(on) => toggle(spec, on)}
              />
            </div>
          )}
        />
      </div>
    </div>
  );
}
