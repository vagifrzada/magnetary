import { BackLink } from '../../../components/parts';
import { useT } from '../../../lib/i18n';
import { CategoryLimitsList } from './CategoryLimitsList';
import { messages } from './messages';

/** The categories and their limits, one level under the Settings hub. */
export function CategoriesPage() {
  const t = useT(messages);
  return (
    <div className="flex flex-col gap-3">
      <BackLink to="/settings">{t.settings}</BackLink>
      <CategoryLimitsList />
    </div>
  );
}
