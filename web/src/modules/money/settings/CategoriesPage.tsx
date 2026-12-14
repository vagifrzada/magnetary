import { BackLink } from '../../../components/parts';
import { CategoryLimitsList } from './CategoryLimitsList';

/** The categories and their limits, one level under the Settings hub. */
export function CategoriesPage() {
  return (
    <div className="flex flex-col gap-3">
      <BackLink to="/settings">Settings</BackLink>
      <CategoryLimitsList />
    </div>
  );
}
