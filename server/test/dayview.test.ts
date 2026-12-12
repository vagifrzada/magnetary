import type { DayItemView } from '@magnetary/shared';
import { describe, expect, it } from 'vitest';
import { dayView, type DayItem } from '../src/modules/checklist/dayview';

const items: DayItem[] = [
  { id: 'a', createdFor: '2026-12-05', text: 'Renew domain', completedOn: null, position: 0, templateItemId: null },
  { id: 'b', createdFor: '2026-12-08', text: 'Gym', completedOn: null, position: 0, templateItemId: null },
  {
    id: 'c',
    createdFor: '2026-12-07',
    text: 'Call supplier',
    completedOn: '2026-12-07',
    position: 1,
    templateItemId: null,
  },
  { id: 'd', createdFor: '2026-12-06', text: 'Pay rent', completedOn: '2026-12-08', position: 0, templateItemId: null },
];
const ids = (view: DayItemView[]) => view.map((i) => `${i.id}:${i.done ? 'x' : 'o'}:${i.carriedFrom ?? '-'}`);

describe('dayView', () => {
  it('shows today with carried items first, then own items', () => {
    expect(ids(dayView(items, '2026-12-08', '2026-12-08'))).toEqual(['a:o:2026-12-05', 'd:x:2026-12-06', 'b:o:-']);
  });

  it('shows an item ticked later as still open on the days it was pending', () => {
    expect(ids(dayView(items, '2026-12-07', '2026-12-08'))).toEqual(['a:o:2026-12-05', 'd:o:2026-12-06', 'c:x:-']);
  });

  it('shows nothing on a future date that has no items of its own', () => {
    expect(ids(dayView(items, '2026-12-09', '2026-12-08'))).toEqual([]);
  });

  it('drops an item from the days after it was ticked', () => {
    expect(ids(dayView(items, '2026-12-09', '2026-12-09'))).toEqual(['a:o:2026-12-05', 'b:o:2026-12-08']);
  });

  it('does not carry an item back to a day before it was created', () => {
    expect(ids(dayView(items, '2026-12-04', '2026-12-08'))).toEqual([]);
  });

  it('shows only the own items of a future date, even when earlier items are open', () => {
    const future: DayItem[] = [
      ...items,
      { id: 'e', createdFor: '2026-12-10', text: 'Plan trip', completedOn: null, position: 0, templateItemId: null },
    ];
    expect(ids(dayView(future, '2026-12-10', '2026-12-08'))).toEqual(['e:o:-']);
  });

  it('orders carried items by creation date then position, and own items by position', () => {
    const mixed: DayItem[] = [
      {
        id: 'own2',
        createdFor: '2026-12-08',
        text: 'Own second',
        completedOn: null,
        position: 2,
        templateItemId: null,
      },
      { id: 'own1', createdFor: '2026-12-08', text: 'Own first', completedOn: null, position: 1, templateItemId: null },
      { id: 'late', createdFor: '2026-12-07', text: 'Later', completedOn: null, position: 0, templateItemId: null },
      {
        id: 'early1',
        createdFor: '2026-12-06',
        text: 'Early second',
        completedOn: null,
        position: 1,
        templateItemId: null,
      },
      {
        id: 'early0',
        createdFor: '2026-12-06',
        text: 'Early first',
        completedOn: null,
        position: 0,
        templateItemId: null,
      },
    ];
    expect(dayView(mixed, '2026-12-08', '2026-12-08').map((i) => i.id)).toEqual([
      'early0',
      'early1',
      'late',
      'own1',
      'own2',
    ]);
  });

  it('keeps the text of each item', () => {
    expect(dayView(items, '2026-12-08', '2026-12-08')[0]).toEqual({
      id: 'a',
      text: 'Renew domain',
      done: false,
      carriedFrom: '2026-12-05',
      templateItemId: null,
      preview: false,
    });
  });

  it('does not carry a template to-do to the next day', () => {
    const routine: DayItem[] = [
      { id: 't', createdFor: '2026-12-08', text: 'Stretch', completedOn: null, position: 0, templateItemId: 'item-1' },
      { id: 'o', createdFor: '2026-12-08', text: 'Renew domain', completedOn: null, position: 1, templateItemId: null },
    ];
    expect(ids(dayView(routine, '2026-12-08', '2026-12-09'))).toEqual(['t:o:-', 'o:o:-']);
    expect(ids(dayView(routine, '2026-12-09', '2026-12-09'))).toEqual(['o:o:2026-12-08']);
  });

  it('does not change the input array', () => {
    const copy = structuredClone(items);
    dayView(items, '2026-12-08', '2026-12-08');
    expect(items).toEqual(copy);
  });
});
