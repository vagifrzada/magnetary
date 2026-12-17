import type { TemplateItemView } from '@magnetary/shared';
import { screen, waitFor, within } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { deferred, jsonResponse, mockApi, requestsTo } from '../../../test-utils';
import {
  detailOf,
  detailServer,
  location,
  MORNING,
  NOW,
  OLD,
  READ,
  renderTemplates,
  STRETCH,
  URLS,
  WATER,
} from './templateFixtures';

beforeEach(() => {
  vi.useFakeTimers({ toFake: ['Date'] });
  vi.setSystemTime(NOW);
});

afterEach(() => {
  vi.useRealTimers();
  vi.unstubAllGlobals();
});

const ID = MORNING.id;
const open = (id = ID) => renderTemplates(`/checklist/templates/${id}`);
/** The list row an item's text sits in. */
const row = (text: string) => screen.getByText(text).closest('li')!;
const rowTexts = () => screen.getAllByRole('listitem').map((item) => item.textContent);
const itemTexts = () =>
  screen
    .getAllByRole('group')
    .map((group) => group.getAttribute('aria-label'))
    .filter(Boolean);

describe('TemplatePage', () => {
  it('shows the name, schedule, switch and items', async () => {
    const tomorrow: TemplateItemView = { ...READ, activeFrom: '2026-12-09' };
    mockApi({ [URLS.one(ID)]: jsonResponse(200, detailOf(MORNING, [STRETCH, WATER, tomorrow])) });
    open();

    expect(await screen.findByRole('heading', { level: 1, name: 'Morning routine' })).toBeInTheDocument();
    expect(screen.getByRole('link', { name: 'Templates' })).toHaveAttribute('href', '/checklist/templates');
    expect(screen.getByText('Every day')).toBeInTheDocument();

    const toggle = screen.getByRole('switch', { name: 'Fills Checklist' });
    expect(toggle).toBeChecked();
    expect(toggle).toHaveAccessibleDescription('Adds its items to each day it repeats on.');

    expect(itemTexts()).toEqual(['Stretch', 'Water the plants', 'Read']);
    const read = row('Read');
    expect(within(read).getByText('Starts tomorrow')).toBeInTheDocument();
    expect(within(row('Stretch')).queryByText(/Starts/)).not.toBeInTheDocument();
    expect(screen.getByRole('button', { name: 'Edit Read' })).toHaveAccessibleDescription('Starts tomorrow');
  });

  it('says when a switched-on template has not started yet', async () => {
    mockApi({
      [URLS.one(ID)]: jsonResponse(200, detailOf({ ...MORNING, activeFrom: '2026-12-14' }, [STRETCH])),
    });
    open();

    const toggle = await screen.findByRole('switch', { name: 'Fills Checklist' });
    expect(toggle).toHaveAccessibleDescription('Starts Dec 14.');
  });

  it('switches off and on, saying when it starts', async () => {
    const user = userEvent.setup();
    const server = detailServer(detailOf(MORNING, [STRETCH]));
    const fetchMock = mockApi({
      [URLS.one(ID)]: server.route,
      [URLS.patch(ID)]: vi
        .fn()
        .mockImplementationOnce(() => {
          server.set({ on: false, activeFrom: null });
          return jsonResponse(200, detailOf({ ...MORNING, on: false, activeFrom: null }, [STRETCH]));
        })
        .mockImplementationOnce(() => {
          server.set({ on: true, activeFrom: '2026-12-09' });
          return jsonResponse(200, detailOf({ ...MORNING, activeFrom: '2026-12-09' }, [STRETCH]));
        }),
    });
    open();

    await user.click(await screen.findByRole('switch', { name: 'Fills Checklist' }));
    expect(await screen.findByText('Template switched off')).toBeInTheDocument();
    await waitFor(() =>
      expect(screen.getByRole('switch', { name: 'Fills Checklist' })).toHaveAccessibleDescription(
        'Switch on to start from tomorrow.',
      ),
    );
    expect(screen.getByRole('switch', { name: 'Fills Checklist' })).not.toBeChecked();

    await user.click(screen.getByRole('switch', { name: 'Fills Checklist' }));
    expect(await screen.findByText('Template switched on. Starts tomorrow.')).toBeInTheDocument();
    await waitFor(() =>
      expect(screen.getByRole('switch', { name: 'Fills Checklist' })).toHaveAccessibleDescription('Starts tomorrow.'),
    );
    expect(requestsTo(fetchMock, URLS.patch(ID))).toEqual([{ on: false }, { on: true }]);
  });

  it('adds an item last, tagged Starts tomorrow', async () => {
    const user = userEvent.setup();
    const server = detailServer(detailOf(MORNING, [STRETCH, WATER]));
    const added: TemplateItemView = { id: 'i-dust', text: 'Dust shelves', activeFrom: '2026-12-09', archived: false };
    const fetchMock = mockApi({
      [URLS.one(ID)]: server.route,
      [URLS.addItem(ID)]: () => {
        server.set({ items: [STRETCH, WATER, added], itemCount: 3 });
        return jsonResponse(201, added);
      },
    });
    open();

    expect(
      await screen.findByText('New items start tomorrow. Use Fill from template on Checklist to add them today.'),
    ).toBeInTheDocument();
    await user.type(screen.getByRole('textbox', { name: 'Add an item' }), '  Dust shelves {Enter}');

    await waitFor(() => expect(itemTexts()).toEqual(['Stretch', 'Water the plants', 'Dust shelves']));
    expect(requestsTo(fetchMock, URLS.addItem(ID))).toEqual([{ id: expect.any(String), text: 'Dust shelves' }]);
    expect(within(row('Dust shelves')).getByText('Starts tomorrow')).toBeInTheDocument();
    expect(screen.getByRole('textbox', { name: 'Add an item' })).toHaveValue('');
  });

  it('says what to do when there are no items', async () => {
    mockApi({ [URLS.one(ID)]: jsonResponse(200, detailOf({ ...MORNING, itemCount: 0 }, [])) });
    open();

    expect(await screen.findByText('No items yet. Add the first one.')).toBeInTheDocument();
  });

  it('deletes an item with one tap on its trash', async () => {
    const user = userEvent.setup();
    const server = detailServer(detailOf(MORNING, [STRETCH, WATER]));
    const fetchMock = mockApi({
      [URLS.one(ID)]: server.route,
      [URLS.removeItem(WATER.id)]: () => {
        server.set({ items: [STRETCH], itemCount: 1 });
        return jsonResponse(204);
      },
    });
    open();

    expect(await screen.findByRole('button', { name: 'Edit Stretch' })).toBeInTheDocument();
    expect(screen.queryByRole('button', { name: /^Archive Water/ })).not.toBeInTheDocument();
    await user.click(screen.getByRole('button', { name: 'Delete Water the plants' }));

    expect(await screen.findByText('Item deleted')).toBeInTheDocument();
    expect(requestsTo(fetchMock, URLS.removeItem(WATER.id))).toHaveLength(1);
    await waitFor(() =>
      expect(screen.queryByRole('button', { name: 'Edit Water the plants' })).not.toBeInTheDocument(),
    );
    expect(screen.getByRole('button', { name: 'Edit Stretch' })).toBeInTheDocument();
  });

  describe('renaming an item', () => {
    it('renames an item from its text, sending only the new text, and says Item saved', async () => {
      const user = userEvent.setup();
      const server = detailServer(detailOf(MORNING, [STRETCH, WATER]));
      const renamed = { ...WATER, text: 'Water the ferns' };
      const fetchMock = mockApi({
        [URLS.one(ID)]: server.route,
        [URLS.patchItem(WATER.id)]: () => {
          server.set({ items: [STRETCH, renamed] });
          return jsonResponse(200, renamed);
        },
      });
      open();

      await user.click(await screen.findByRole('button', { name: 'Edit Water the plants' }));
      const dialog = await screen.findByRole('dialog', { name: 'Edit item' });
      const field = within(dialog).getByLabelText('Item');
      expect(field).toHaveValue('Water the plants');
      expect(field).toHaveAttribute('maxLength', '200');
      await user.clear(field);
      await user.type(field, '  Water the ferns ');
      await user.click(within(dialog).getByRole('button', { name: 'Save' }));

      expect(await screen.findByText('Item saved')).toBeInTheDocument();
      expect(requestsTo(fetchMock, URLS.patchItem(WATER.id))).toEqual([{ text: 'Water the ferns' }]);
      await waitFor(() => expect(itemTexts()).toEqual(['Stretch', 'Water the ferns']));
      expect(screen.queryByRole('dialog')).not.toBeInTheDocument();
    });

    it('edits the sub-items of an item and shows them under it', async () => {
      const user = userEvent.setup();
      const server = detailServer(detailOf(MORNING, [STRETCH, WATER]));
      const edited = { ...STRETCH, subItems: [{ text: 'Neck' }, { text: 'Back' }] };
      const fetchMock = mockApi({
        [URLS.one(ID)]: server.route,
        [URLS.patchItem(STRETCH.id)]: () => {
          server.set({ items: [edited, WATER] });
          return jsonResponse(200, edited);
        },
      });
      open();

      await user.click(await screen.findByRole('button', { name: 'Edit Stretch' }));
      const dialog = await screen.findByRole('dialog', { name: 'Edit item' });
      await user.type(within(dialog).getByRole('textbox', { name: 'New sub-item' }), 'Neck{Enter}Back');
      await user.click(within(dialog).getByRole('button', { name: 'Save' }));

      expect(await screen.findByText('Item saved')).toBeInTheDocument();
      expect(requestsTo(fetchMock, URLS.patchItem(STRETCH.id))).toEqual([
        { subItems: [{ text: 'Neck' }, { text: 'Back' }] },
      ]);
      expect(await screen.findByText('Neck')).toBeInTheDocument();
      expect(screen.getByText('Back')).toBeInTheDocument();
    });

    it('asks for some text instead of saving an empty item', async () => {
      const user = userEvent.setup();
      const fetchMock = mockApi({ [URLS.one(ID)]: jsonResponse(200, detailOf(MORNING, [STRETCH])) });
      open();

      await user.click(await screen.findByRole('button', { name: 'Edit Stretch' }));
      const dialog = await screen.findByRole('dialog', { name: 'Edit item' });
      await user.clear(within(dialog).getByLabelText('Item'));
      await user.click(within(dialog).getByRole('button', { name: 'Save' }));

      expect(within(dialog).getByLabelText('Item')).toHaveAccessibleDescription(
        expect.stringContaining('Write what the item is.'),
      );
      expect(requestsTo(fetchMock, URLS.patchItem(STRETCH.id))).toEqual([]);
    });

    it('closes without a request when the text is the same', async () => {
      const user = userEvent.setup();
      const fetchMock = mockApi({ [URLS.one(ID)]: jsonResponse(200, detailOf(MORNING, [STRETCH])) });
      open();

      await user.click(await screen.findByRole('button', { name: 'Edit Stretch' }));
      const dialog = await screen.findByRole('dialog', { name: 'Edit item' });
      await user.click(within(dialog).getByRole('button', { name: 'Save' }));

      await waitFor(() => expect(screen.queryByRole('dialog')).not.toBeInTheDocument());
      expect(requestsTo(fetchMock, URLS.patchItem(STRETCH.id))).toEqual([]);
    });

    it('says the server’s reason on the form when the template was archived meanwhile', async () => {
      const user = userEvent.setup();
      mockApi({
        [URLS.one(ID)]: jsonResponse(200, detailOf(MORNING, [STRETCH])),
        [URLS.patchItem(STRETCH.id)]: jsonResponse(409, { error: 'template_archived' }),
      });
      open();

      await user.click(await screen.findByRole('button', { name: 'Edit Stretch' }));
      const dialog = await screen.findByRole('dialog', { name: 'Edit item' });
      await user.type(within(dialog).getByLabelText('Item'), ' well');
      await user.click(within(dialog).getByRole('button', { name: 'Save' }));

      expect(await within(dialog).findByRole('alert')).toHaveTextContent(
        'This template is archived. Restore it to change it.',
      );
    });

    it('leaves out an item archived before items could only be deleted', async () => {
      mockApi({ [URLS.one(ID)]: jsonResponse(200, detailOf(MORNING, [STRETCH, { ...WATER, archived: true }])) });
      open();

      await screen.findByRole('button', { name: 'Edit Stretch' });
      expect(screen.queryByText('Water the plants')).not.toBeInTheDocument();
      expect(screen.queryByRole('button', { name: /^Archived/ })).not.toBeInTheDocument();
    });
  });

  it('moves an item down and saves the order', async () => {
    const user = userEvent.setup();
    const server = detailServer(detailOf(MORNING, [STRETCH, WATER, READ]));
    const fetchMock = mockApi({
      [URLS.one(ID)]: server.route,
      [URLS.reorder(ID)]: () => {
        server.set({ items: [WATER, STRETCH, READ] });
        return jsonResponse(204);
      },
    });
    open();

    const group = await screen.findByRole('group', { name: 'Stretch' });
    await user.click(within(group).getByRole('button', { name: 'Move down' }));

    await waitFor(() =>
      expect(requestsTo(fetchMock, URLS.reorder(ID))).toEqual([{ ids: ['i-water', 'i-stretch', 'i-read'] }]),
    );
    await waitFor(() => expect(rowTexts()).toEqual(['Water the plants', 'Stretch', 'Read']));
  });

  describe('overlapping order saves', () => {
    const ORDER_FAILED = 'Couldn’t save the order. Try again.';
    const down = async (name: string) =>
      within(await screen.findByRole('group', { name })).getByRole('button', { name: 'Move down' });
    const pause = () => new Promise((resolve) => setTimeout(resolve, 30));
    const loads = (fetchMock: ReturnType<typeof mockApi>) => requestsTo(fetchMock, URLS.one(ID)).length;

    it('keeps both moves and loads once, after the last save', async () => {
      const user = userEvent.setup();
      const server = detailServer(detailOf(MORNING, [STRETCH, WATER, READ]));
      const first = deferred();
      const second = deferred();
      const fetchMock = mockApi({
        [URLS.one(ID)]: server.route,
        [URLS.reorder(ID)]: vi.fn().mockReturnValueOnce(first.promise).mockReturnValueOnce(second.promise),
      });
      open();

      await user.click(await down('Stretch'));
      await user.click(await down('Stretch'));
      expect(rowTexts()).toEqual(['Water the plants', 'Read', 'Stretch']);

      first.resolve(jsonResponse(204));
      await pause();
      expect(rowTexts()).toEqual(['Water the plants', 'Read', 'Stretch']);
      expect(loads(fetchMock)).toBe(1);

      server.set({ items: [WATER, READ, STRETCH] });
      second.resolve(jsonResponse(204));
      await waitFor(() => expect(loads(fetchMock)).toBe(2));
      await waitFor(() => expect(rowTexts()).toEqual(['Water the plants', 'Read', 'Stretch']));
      expect(requestsTo(fetchMock, URLS.reorder(ID))).toEqual([
        { ids: ['i-water', 'i-stretch', 'i-read'] },
        { ids: ['i-water', 'i-read', 'i-stretch'] },
      ]);
    });

    it('says so once for the failed save and ends in the server’s order when a later one works', async () => {
      const user = userEvent.setup();
      const server = detailServer(detailOf(MORNING, [STRETCH, WATER, READ]));
      const first = deferred();
      const second = deferred();
      const fetchMock = mockApi({
        [URLS.one(ID)]: server.route,
        [URLS.reorder(ID)]: vi.fn().mockReturnValueOnce(first.promise).mockReturnValueOnce(second.promise),
      });
      open();

      await user.click(await down('Stretch'));
      await user.click(await down('Stretch'));

      first.resolve(jsonResponse(400, { error: 'invalid_reorder' }));
      expect(await screen.findByText(ORDER_FAILED)).toBeInTheDocument();
      // The second move is still on its way: it stays, and nothing is loaded yet.
      expect(rowTexts()).toEqual(['Water the plants', 'Read', 'Stretch']);
      expect(loads(fetchMock)).toBe(1);

      server.set({ items: [WATER, READ, STRETCH] });
      second.resolve(jsonResponse(204));
      await waitFor(() => expect(loads(fetchMock)).toBe(2));
      await waitFor(() => expect(rowTexts()).toEqual(['Water the plants', 'Read', 'Stretch']));
      expect(screen.getAllByText(ORDER_FAILED)).toHaveLength(1);
    });

    it('puts back the order from before the first save when two overlapping saves both fail', async () => {
      const user = userEvent.setup();
      let loads = 0;
      const first = deferred();
      const second = deferred();
      mockApi({
        [URLS.one(ID)]: () =>
          ++loads === 1
            ? jsonResponse(200, detailOf(MORNING, [STRETCH, WATER, READ]))
            : new Promise<Response>(() => {}),
        [URLS.reorder(ID)]: vi.fn().mockReturnValueOnce(first.promise).mockReturnValueOnce(second.promise),
      });
      open();

      await user.click(await down('Stretch'));
      await user.click(await down('Stretch'));
      expect(rowTexts()).toEqual(['Water the plants', 'Read', 'Stretch']);

      first.resolve(jsonResponse(400, { error: 'invalid_reorder' }));
      await pause();
      expect(rowTexts()).toEqual(['Water the plants', 'Read', 'Stretch']);
      second.resolve(jsonResponse(400, { error: 'invalid_reorder' }));

      await waitFor(() => expect(loads).toBe(2));
      expect(rowTexts()).toEqual(['Stretch', 'Water the plants', 'Read']);
    });

    it('still says so when the save fails after the page was left', async () => {
      const user = userEvent.setup();
      const failing = deferred();
      mockApi({
        [URLS.one(ID)]: jsonResponse(200, detailOf(MORNING, [STRETCH, WATER])),
        [URLS.reorder(ID)]: () => failing.promise,
        [URLS.all]: jsonResponse(200, []),
      });
      open();

      await user.click(await down('Stretch'));
      await user.click(screen.getByRole('link', { name: 'Templates' }));
      await waitFor(() => expect(location()).toBe('/checklist/templates'));
      failing.resolve(jsonResponse(400, { error: 'invalid_reorder' }));

      expect(await screen.findByText(ORDER_FAILED)).toBeInTheDocument();
    });
  });

  it('says the server’s reason when switching an archived template off', async () => {
    const user = userEvent.setup();
    mockApi({
      [URLS.one(ID)]: jsonResponse(200, detailOf(MORNING, [STRETCH])),
      [URLS.patch(ID)]: jsonResponse(409, { error: 'template_archived' }),
    });
    open();

    await user.click(await screen.findByRole('switch', { name: 'Fills Checklist' }));

    expect(await screen.findByText('This template is archived. Restore it to change it.')).toBeInTheDocument();
    expect(screen.queryByText(/Try again/)).not.toBeInTheDocument();
  });

  it('says the server’s reason when deleting an item of an archived template', async () => {
    const user = userEvent.setup();
    mockApi({
      [URLS.one(ID)]: jsonResponse(200, detailOf(MORNING, [STRETCH, WATER])),
      [URLS.removeItem(WATER.id)]: jsonResponse(409, { error: 'template_archived' }),
    });
    open();

    await user.click(await screen.findByRole('button', { name: 'Delete Water the plants' }));

    expect(await screen.findByText('This template is archived. Restore it to change it.')).toBeInTheDocument();
    expect(screen.queryByText(/Try again/)).not.toBeInTheDocument();
  });

  it('lets a long unbroken name wrap inside the title', async () => {
    mockApi({
      [URLS.one(ID)]: jsonResponse(
        200,
        detailOf({ ...MORNING, name: 'Supercalifragilisticexpialidocious'.repeat(3) }, []),
      ),
    });
    open();

    expect(await screen.findByRole('heading', { level: 1 })).toHaveClass('[overflow-wrap:anywhere]');
  });

  it('says so and puts the old order back while the reload is still on its way', async () => {
    const user = userEvent.setup();
    let loads = 0;
    mockApi({
      [URLS.one(ID)]: () =>
        ++loads === 1 ? jsonResponse(200, detailOf(MORNING, [STRETCH, WATER])) : new Promise<Response>(() => {}),
      [URLS.reorder(ID)]: jsonResponse(400, { error: 'invalid_reorder' }),
    });
    open();

    await user.click(
      within(await screen.findByRole('group', { name: 'Stretch' })).getByRole('button', { name: 'Move down' }),
    );

    expect(await screen.findByText('Couldn’t save the order. Try again.')).toBeInTheDocument();
    await waitFor(() => expect(loads).toBe(2));
    expect(itemTexts()).toEqual(['Stretch', 'Water the plants']);
  });

  it('puts the old order back when saving fails and the reload fails too', async () => {
    const user = userEvent.setup();
    let loads = 0;
    mockApi({
      [URLS.one(ID)]: () =>
        ++loads === 1 ? jsonResponse(200, detailOf(MORNING, [STRETCH, WATER])) : Promise.reject(new Error('offline')),
      [URLS.reorder(ID)]: jsonResponse(400, { error: 'invalid_reorder' }),
    });
    open();

    await user.click(
      within(await screen.findByRole('group', { name: 'Stretch' })).getByRole('button', { name: 'Move down' }),
    );

    expect(await screen.findByText('Couldn’t save the order. Try again.')).toBeInTheDocument();
    await waitFor(() => expect(loads).toBeGreaterThanOrEqual(2));
    await new Promise((resolve) => setTimeout(resolve, 30));
    expect(itemTexts()).toEqual(['Stretch', 'Water the plants']);
  });

  it('says so and keeps the order when saving it fails', async () => {
    const user = userEvent.setup();
    mockApi({
      [URLS.one(ID)]: jsonResponse(200, detailOf(MORNING, [STRETCH, WATER])),
      [URLS.reorder(ID)]: jsonResponse(400, { error: 'invalid_reorder' }),
    });
    open();

    await user.click(
      within(await screen.findByRole('group', { name: 'Stretch' })).getByRole('button', { name: 'Move down' }),
    );

    expect(await screen.findByText('Couldn’t save the order. Try again.')).toBeInTheDocument();
    await waitFor(() => expect(itemTexts()).toEqual(['Stretch', 'Water the plants']));
  });

  it('edits the name and schedule in Edit template', async () => {
    const user = userEvent.setup();
    const server = detailServer(detailOf(MORNING, [STRETCH]));
    const renamed = { ...MORNING, name: 'Evening routine', schedule: { kind: 'weekdays' } } as const;
    const fetchMock = mockApi({
      [URLS.one(ID)]: server.route,
      [URLS.patch(ID)]: () => {
        server.set(renamed);
        return jsonResponse(200, detailOf(renamed, [STRETCH]));
      },
    });
    open();

    await user.click(await screen.findByRole('button', { name: 'Edit' }));
    const sheet = await screen.findByRole('dialog', { name: 'Edit template' });
    const name = within(sheet).getByRole('textbox', { name: 'Name' });
    expect(name).toHaveValue('Morning routine');
    expect(within(sheet).queryByRole('textbox', { name: 'Items' })).not.toBeInTheDocument();
    await user.clear(name);
    await user.type(name, 'Evening routine');
    await user.selectOptions(within(sheet).getByRole('combobox', { name: 'Repeats' }), 'Weekdays');
    await user.click(within(sheet).getByRole('button', { name: 'Save' }));

    expect(await screen.findByText('Template saved')).toBeInTheDocument();
    expect(requestsTo(fetchMock, URLS.patch(ID))).toEqual([
      { name: 'Evening routine', schedule: { kind: 'weekdays' } },
    ]);
    expect(await screen.findByRole('heading', { level: 1, name: 'Evening routine' })).toBeInTheDocument();
    expect(screen.getByText('Weekdays')).toBeInTheDocument();
  });

  it('archives the template and goes back to Templates', async () => {
    const user = userEvent.setup();
    const fetchMock = mockApi({
      [URLS.one(ID)]: jsonResponse(200, detailOf(MORNING, [STRETCH])),
      [URLS.patch(ID)]: jsonResponse(200, detailOf({ ...MORNING, archived: true }, [STRETCH])),
      [URLS.all]: jsonResponse(200, []),
    });
    open();

    await user.click(await screen.findByRole('button', { name: 'Archive template' }));

    expect(await screen.findByText('Template archived')).toBeInTheDocument();
    expect(requestsTo(fetchMock, URLS.patch(ID))).toEqual([{ archived: true }]);
    await waitFor(() => expect(location()).toBe('/checklist/templates'));
  });

  it('deletes the template after asking, and goes back to Templates', async () => {
    const user = userEvent.setup();
    const fetchMock = mockApi({
      [URLS.one(ID)]: jsonResponse(200, detailOf(MORNING, [STRETCH])),
      [URLS.remove(ID)]: jsonResponse(204),
      [URLS.all]: jsonResponse(200, []),
    });
    open();

    await user.click(await screen.findByRole('button', { name: 'Delete template' }));
    const dialog = await screen.findByRole('alertdialog', { name: `Delete ${MORNING.name}?` });
    await user.click(within(dialog).getByRole('button', { name: 'Cancel' }));
    expect(requestsTo(fetchMock, URLS.remove(ID))).toHaveLength(0);

    await user.click(screen.getByRole('button', { name: 'Delete template' }));
    await user.click(
      within(await screen.findByRole('alertdialog', { name: `Delete ${MORNING.name}?` })).getByRole('button', {
        name: 'Delete template',
      }),
    );

    expect(await screen.findByText('Template deleted')).toBeInTheDocument();
    expect(requestsTo(fetchMock, URLS.remove(ID))).toHaveLength(1);
    await waitFor(() => expect(location()).toBe('/checklist/templates'));
  });

  it('shows an archived template read-only with Restore template', async () => {
    const user = userEvent.setup();
    const server = detailServer(detailOf(OLD, [STRETCH]));
    const fetchMock = mockApi({
      [URLS.one(OLD.id)]: server.route,
      [URLS.patch(OLD.id)]: () => {
        server.set({ archived: false });
        return jsonResponse(200, detailOf({ ...OLD, archived: false }, [STRETCH]));
      },
    });
    open(OLD.id);

    expect(await screen.findByText('This template is archived.')).toBeInTheDocument();
    expect(row('Stretch')).toBeInTheDocument();
    expect(screen.queryByRole('switch')).not.toBeInTheDocument();
    expect(screen.queryByRole('textbox', { name: 'Add an item' })).not.toBeInTheDocument();
    expect(screen.queryByRole('button', { name: 'Archive Stretch' })).not.toBeInTheDocument();
    expect(screen.queryByRole('button', { name: 'Edit Stretch' })).not.toBeInTheDocument();
    expect(screen.queryByRole('button', { name: 'Edit' })).not.toBeInTheDocument();
    expect(screen.queryByRole('button', { name: 'Archive template' })).not.toBeInTheDocument();

    await user.click(screen.getByRole('button', { name: 'Restore template' }));

    expect(await screen.findByText('Template restored')).toBeInTheDocument();
    expect(requestsTo(fetchMock, URLS.patch(OLD.id))).toEqual([{ archived: false }]);
    await waitFor(() => expect(screen.queryByText('This template is archived.')).not.toBeInTheDocument());
    expect(screen.getByRole('switch', { name: 'Fills Checklist' })).toBeInTheDocument();
  });

  it('says Template not found. for an unknown template', async () => {
    mockApi({ [URLS.one('nope')]: jsonResponse(404, { error: 'not_found' }) });
    open('nope');

    expect(await screen.findByText('Template not found.')).toBeInTheDocument();
    expect(screen.getByRole('link', { name: 'Templates' })).toHaveAttribute('href', '/checklist/templates');
  });

  it('says Template not found. for an address that is no template id', async () => {
    mockApi({ [URLS.one('abc')]: jsonResponse(400, { error: 'validation' }) });
    open('abc');

    expect(await screen.findByText('Template not found.')).toBeInTheDocument();
    expect(screen.queryByRole('button', { name: 'Try again' })).not.toBeInTheDocument();
  });

  it('says it could not load the template for any other failure', async () => {
    mockApi({ [URLS.one(ID)]: jsonResponse(500, { error: 'internal' }) });
    open();

    expect(await screen.findByText('Couldn’t load this template.')).toBeInTheDocument();
    expect(screen.getByRole('button', { name: 'Try again' })).toBeInTheDocument();
  });
});
