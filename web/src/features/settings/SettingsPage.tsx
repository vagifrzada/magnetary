import { BillsList } from './BillsList';
import { CategoryLimitsList } from './CategoryLimitsList';

export function SettingsPage() {
  return (
    <div className="flex flex-col gap-8">
      <h1 className="px-2 text-2xl font-semibold text-ink">Settings</h1>
      <CategoryLimitsList />
      <BillsList />
    </div>
  );
}
