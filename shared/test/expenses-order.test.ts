import { describe, expect, it } from 'vitest';
import { byDueDateNameId, type MonthBillView } from '../src';

const row = (id: string, name: string, dueDate: string): Pick<MonthBillView, 'id' | 'name' | 'dueDate'> => ({
  id,
  name,
  dueDate,
});

describe('byDueDateNameId', () => {
  it('orders by due date, then name, then id', () => {
    const rows = [
      row('c', 'Rent', '2026-12-05'),
      row('b', 'Rent', '2026-12-05'),
      row('d', 'Aqua', '2026-12-09'),
      row('e', 'Zoo', '2026-12-01'),
      row('a', 'Gym', '2026-12-05'),
    ];
    expect(rows.sort(byDueDateNameId).map((r) => r.id)).toEqual(['e', 'a', 'b', 'c', 'd']);
  });
});
