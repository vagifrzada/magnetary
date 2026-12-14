import type { TemplateView } from '@magnetary/shared';
import { screen, waitFor, within } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { jsonResponse, listServer, mockApi, requestsTo } from '../../../test-utils';
import { CHORES, location, MORNING, NOW, OLD, previewRoutes, READING, renderTemplates, URLS } from './templateFixtures';

beforeEach(() => {
  vi.useFakeTimers({ toFake: ['Date'] });
  vi.setSystemTime(NOW);
});

afterEach(() => {
  vi.useRealTimers();
  vi.unstubAllGlobals();
});

const open = () => renderTemplates('/checklist/templates');

describe('TemplatesPage', () => {
  it('lists templates with their schedule, item count and state', async () => {
    mockApi({
      [URLS.all]: jsonResponse(200, [MORNING, CHORES, READING]),
      ...previewRoutes([MORNING, CHORES, READING]),
    });
    open();

    expect(screen.getByRole('heading', { level: 1, name: 'Templates' })).toBeInTheDocument();
    expect(screen.getByRole('link', { name: 'Checklist' })).toHaveAttribute('href', '/checklist');

    const morning = await screen.findByRole('listitem', { name: 'Morning routine' });
    expect(within(morning).getByText('Every day · 2 items')).toBeInTheDocument();
    expect(within(morning).queryByText('Off')).not.toBeInTheDocument();
    expect(within(morning).queryByText(/Starts/)).not.toBeInTheDocument();
    expect(within(morning).getByRole('link', { name: 'Morning routine' })).toHaveAttribute(
      'href',
      '/checklist/templates/t-morning',
    );
    expect(within(morning).getByRole('switch', { name: 'Fills Checklist' })).toBeChecked();

    const chores = screen.getByRole('listitem', { name: 'Weekend chores' });
    expect(within(chores).getByText('Weekends · 1 item')).toBeInTheDocument();
    expect(within(chores).getByRole('switch', { name: 'Fills Checklist' })).not.toBeChecked();

    const reading = screen.getByRole('listitem', { name: 'Reading' });
    expect(within(reading).getByText('Mon, Wed, Fri · 3 items')).toBeInTheDocument();
    expect(within(reading).getByText('Starts tomorrow')).toBeInTheDocument();
  });

  it('shows what to do when there are no templates', async () => {
    mockApi({ [URLS.all]: jsonResponse(200, []) });
    open();

    expect(
      await screen.findByText('No templates yet. Add one for the things you do on a schedule.'),
    ).toBeInTheDocument();
    // The page action beside the title, and the dashed card at the end of the grid.
    expect(screen.getAllByRole('button', { name: 'Add template' })).toHaveLength(2);
  });

  it('says so when the templates cannot be loaded, and tries again on request', async () => {
    const user = userEvent.setup();
    const answers = [jsonResponse(500, { error: 'internal' }), jsonResponse(200, [MORNING])];
    mockApi({ [URLS.all]: () => answers.shift()!, ...previewRoutes([MORNING]) });
    open();

    expect(await screen.findByText('Couldn’t load your templates.')).toBeInTheDocument();
    await user.click(screen.getByRole('button', { name: 'Try again' }));
    expect(await screen.findByRole('listitem', { name: 'Morning routine' })).toBeInTheDocument();
  });

  it('adds a template with its schedule and one item per line', async () => {
    const user = userEvent.setup();
    const templates = listServer<TemplateView>([CHORES]);
    const fetchMock = mockApi({
      [URLS.all]: templates.route,
      ...previewRoutes([MORNING, CHORES]),
      [URLS.create]: () => {
        templates.add({ ...MORNING, schedule: { kind: 'days', days: [1, 3, 5] } });
        return jsonResponse(201, { ...MORNING, items: [] });
      },
    });
    open();
    await screen.findByRole('listitem', { name: 'Weekend chores' });

    await user.click(screen.getAllByRole('button', { name: 'Add template' })[0]!);
    const sheet = await screen.findByRole('dialog', { name: 'Add template' });
    await user.type(within(sheet).getByRole('textbox', { name: 'Name' }), 'Morning routine');
    await user.selectOptions(within(sheet).getByRole('combobox', { name: 'Repeats' }), 'Chosen days');

    // Today is a Tuesday, so that day starts picked.
    const days = within(sheet).getByRole('group', { name: 'Days' });
    expect(within(days).getByRole('button', { name: 'Tuesday' })).toHaveAttribute('aria-pressed', 'true');
    expect(within(days).getByRole('button', { name: 'Monday' })).toHaveAttribute('aria-pressed', 'false');
    await user.click(within(days).getByRole('button', { name: 'Friday' }));
    await user.click(within(days).getByRole('button', { name: 'Wednesday' }));
    await user.click(within(days).getByRole('button', { name: 'Monday' }));
    await user.click(within(days).getByRole('button', { name: 'Tuesday' }));

    // Enter moves to the next row and does nothing in an empty one; spaces around an item go.
    await user.type(
      within(sheet).getByRole('textbox', { name: 'New item' }),
      'Stretch{Enter}{Enter}  Water the plants  ',
    );
    await user.click(within(sheet).getByRole('button', { name: 'Add template' }));

    expect(await screen.findByText('Template added')).toBeInTheDocument();
    expect(requestsTo(fetchMock, URLS.create)).toEqual([
      {
        id: expect.any(String),
        name: 'Morning routine',
        schedule: { kind: 'days', days: [1, 3, 5] },
        items: ['Stretch', 'Water the plants'],
      },
    ]);
    await waitFor(() => expect(screen.queryByRole('dialog')).not.toBeInTheDocument());
    expect(await screen.findByRole('listitem', { name: 'Morning routine' })).toBeInTheDocument();
  });

  it('edits the items as rows: Backspace in an empty row removes it, a pasted list adds one row per line', async () => {
    const user = userEvent.setup();
    const fetchMock = mockApi({
      [URLS.all]: jsonResponse(200, []),
      [URLS.create]: () => jsonResponse(201, { ...MORNING, items: [] }),
    });
    open();

    await user.click(await screen.findByRole('button', { name: 'Add template' }));
    const sheet = await screen.findByRole('dialog', { name: 'Add template' });
    await user.type(within(sheet).getByRole('textbox', { name: 'Name' }), 'Packing');
    await user.click(within(sheet).getByRole('textbox', { name: 'New item' }));
    await user.paste('Passport\n\nCharger\nSocks');
    expect(within(sheet).getByRole('textbox', { name: 'Item 1' })).toHaveValue('Passport');
    expect(within(sheet).getByRole('textbox', { name: 'Item 3' })).toHaveValue('Socks');

    // Enter in a middle row opens an empty row after it; Backspace there removes it again.
    await user.click(within(sheet).getByRole('textbox', { name: 'Item 1' }));
    await user.keyboard('{End}{Enter}');
    expect(within(sheet).getByRole('textbox', { name: 'Item 2' })).toHaveValue('');
    await user.keyboard('{Backspace}');
    expect(within(sheet).getByRole('textbox', { name: 'Item 2' })).toHaveValue('Charger');
    expect(within(sheet).getByRole('textbox', { name: 'Item 1' })).toHaveFocus();

    await user.click(within(sheet).getByRole('button', { name: 'Remove Charger' }));
    await user.click(within(sheet).getByRole('button', { name: 'Add template' }));

    expect(await screen.findByText('Template added')).toBeInTheDocument();
    expect(requestsTo(fetchMock, URLS.create)).toEqual([
      { id: expect.any(String), name: 'Packing', schedule: { kind: 'daily' }, items: ['Passport', 'Socks'] },
    ]);
  });

  it('makes a row a sub-item of the item above it with Tab, and a pasted dash line a sub-item', async () => {
    const user = userEvent.setup();
    const fetchMock = mockApi({
      [URLS.all]: jsonResponse(200, []),
      [URLS.create]: () => jsonResponse(201, { ...MORNING, items: [] }),
    });
    open();

    await user.click(await screen.findByRole('button', { name: 'Add template' }));
    const sheet = await screen.findByRole('dialog', { name: 'Add template' });
    await user.type(within(sheet).getByRole('textbox', { name: 'Name' }), 'Morning');
    // Enter keeps the level: after a sub-item comes another sub-item, and Enter in an empty one steps back out.
    await user.type(
      within(sheet).getByRole('textbox', { name: 'New item' }),
      'Stay up to date{Enter}{Tab}Emails{Enter}Slack{Enter}{Enter}Stretch{Enter}',
    );
    expect(within(sheet).getByRole('textbox', { name: 'Sub-item 2 of item 1' })).toHaveValue('Slack');
    await user.paste('Tidy up\n- Desk\n- Kitchen');
    await user.click(within(sheet).getByRole('button', { name: 'Add template' }));

    expect(await screen.findByText('Template added')).toBeInTheDocument();
    expect(requestsTo(fetchMock, URLS.create)[0]).toMatchObject({
      items: [
        { text: 'Stay up to date', subItems: [{ text: 'Emails' }, { text: 'Slack' }] },
        'Stretch',
        { text: 'Tidy up', subItems: [{ text: 'Desk' }, { text: 'Kitchen' }] },
      ],
    });
  });

  it('nests a row two levels under an item with Tab twice, and a pasted indented line too', async () => {
    const user = userEvent.setup();
    const fetchMock = mockApi({
      [URLS.all]: jsonResponse(200, []),
      [URLS.create]: () => jsonResponse(201, { ...MORNING, items: [] }),
    });
    open();

    await user.click(await screen.findByRole('button', { name: 'Add template' }));
    const sheet = await screen.findByRole('dialog', { name: 'Add template' });
    await user.type(within(sheet).getByRole('textbox', { name: 'Name' }), 'Work');
    await user.type(
      within(sheet).getByRole('textbox', { name: 'New item' }),
      'Work{Enter}{Tab}Cihazone{Enter}{Tab}Orders{Enter}Stock{Enter}',
    );
    expect(within(sheet).queryByRole('button', { name: 'Indent Stock' })).not.toBeInTheDocument();
    expect(within(sheet).getByRole('textbox', { name: 'Sub-item 2 of sub-item 1 of item 1' })).toHaveValue('Stock');
    await user.paste('Home\n- Clean\n    - Kitchen');
    await user.click(within(sheet).getByRole('button', { name: 'Add template' }));

    expect(await screen.findByText('Template added')).toBeInTheDocument();
    expect(requestsTo(fetchMock, URLS.create)[0]).toMatchObject({
      items: [
        { text: 'Work', subItems: [{ text: 'Cihazone', subItems: [{ text: 'Orders' }, { text: 'Stock' }] }] },
        { text: 'Home', subItems: [{ text: 'Clean', subItems: [{ text: 'Kitchen' }] }] },
      ],
    });
  });

  it('asks for a name before sending anything', async () => {
    const user = userEvent.setup();
    const fetchMock = mockApi({ [URLS.all]: jsonResponse(200, []) });
    open();

    await user.click(await screen.findByRole('button', { name: 'Add template' }));
    const sheet = await screen.findByRole('dialog', { name: 'Add template' });
    await user.click(within(sheet).getByRole('button', { name: 'Add template' }));

    expect(within(sheet).getByText('Enter a name.')).toBeInTheDocument();
    expect(requestsTo(fetchMock, URLS.create)).toHaveLength(0);
  });

  it('shows Pick at least one day. when no day is chosen', async () => {
    const user = userEvent.setup();
    mockApi({
      [URLS.all]: jsonResponse(200, []),
      [URLS.create]: jsonResponse(400, {
        error: 'validation',
        issues: [{ path: ['schedule', 'days'], message: 'Pick at least one day.' }],
      }),
    });
    open();

    await user.click(await screen.findByRole('button', { name: 'Add template' }));
    const sheet = await screen.findByRole('dialog', { name: 'Add template' });
    await user.type(within(sheet).getByRole('textbox', { name: 'Name' }), 'Reading');
    await user.selectOptions(within(sheet).getByRole('combobox', { name: 'Repeats' }), 'Chosen days');
    await user.click(
      within(within(sheet).getByRole('group', { name: 'Days' })).getByRole('button', { name: 'Tuesday' }),
    );
    await user.click(within(sheet).getByRole('button', { name: 'Add template' }));

    expect(await within(sheet).findByText('Pick at least one day.')).toBeInTheDocument();
    expect(screen.queryByText('Template added')).not.toBeInTheDocument();
  });

  it('keeps each day button at least 44 px wide and lets the row wrap on a narrow phone', async () => {
    const user = userEvent.setup();
    mockApi({ [URLS.all]: jsonResponse(200, []) });
    open();

    await user.click(await screen.findByRole('button', { name: 'Add template' }));
    const sheet = await screen.findByRole('dialog', { name: 'Add template' });
    await user.selectOptions(within(sheet).getByRole('combobox', { name: 'Repeats' }), 'Chosen days');

    const days = within(sheet).getByRole('group', { name: 'Days' });
    expect(days).toHaveClass('flex-wrap');
    for (const day of within(days).getAllByRole('button')) {
      expect(day).toHaveClass('min-w-11', 'h-11');
    }
  });

  it('says to keep each item to 200 characters when the server refuses one', async () => {
    const user = userEvent.setup();
    mockApi({
      [URLS.all]: jsonResponse(200, []),
      [URLS.create]: jsonResponse(400, {
        error: 'validation',
        issues: [{ path: ['items', 1], message: 'Too big: expected string to have <=200 characters' }],
      }),
    });
    open();

    await user.click(await screen.findByRole('button', { name: 'Add template' }));
    const sheet = await screen.findByRole('dialog', { name: 'Add template' });
    await user.type(within(sheet).getByRole('textbox', { name: 'Name' }), 'Reading');
    await user.type(within(sheet).getByRole('textbox', { name: 'New item' }), 'Short{Enter}Long');
    await user.click(within(sheet).getByRole('button', { name: 'Add template' }));

    expect(await within(sheet).findByText('Keep each item to 200 characters.')).toBeInTheDocument();
  });

  it('restores an archived template from Archived', async () => {
    const user = userEvent.setup();
    const templates = listServer<TemplateView>([MORNING, OLD]);
    const fetchMock = mockApi({
      [URLS.all]: templates.route,
      ...previewRoutes([MORNING, OLD]),
      [URLS.patch('t-old')]: () => {
        templates.update('t-old', { archived: false });
        return jsonResponse(200, { ...OLD, archived: false, items: [] });
      },
    });
    open();

    await screen.findByRole('listitem', { name: 'Morning routine' });
    expect(screen.queryByRole('listitem', { name: 'Old routine' })).not.toBeInTheDocument();

    await user.click(screen.getByRole('button', { name: 'Archived (1)' }));
    await user.click(screen.getByRole('button', { name: 'Restore Old routine' }));

    expect(await screen.findByText('Template restored')).toBeInTheDocument();
    expect(requestsTo(fetchMock, URLS.patch('t-old'))).toEqual([{ archived: false }]);
    await waitFor(() => expect(screen.queryByRole('button', { name: /^Archived/ })).not.toBeInTheDocument());
    expect(screen.getByRole('listitem', { name: 'Old routine' })).toBeInTheDocument();
  });

  describe('cards', () => {
    const BIG: TemplateView = { ...MORNING, id: 't-big', name: 'Big routine', itemCount: 5 };

    it('previews the first three items and says how many more there are', async () => {
      mockApi({ [URLS.all]: jsonResponse(200, [BIG, OLD]), ...previewRoutes([BIG, OLD]) });
      open();

      const card = await screen.findByRole('listitem', { name: 'Big routine' });
      expect(await within(card).findByText('Read')).toBeInTheDocument();
      expect(within(card).getByText('Stretch')).toBeInTheDocument();
      expect(within(card).queryByText('Tidy the desk')).not.toBeInTheDocument();
      expect(within(card).getByText('+2 more')).toBeInTheDocument();
    });

    it('says an empty template has no items yet', async () => {
      const empty = { ...MORNING, itemCount: 0 };
      mockApi({ [URLS.all]: jsonResponse(200, [empty]), ...previewRoutes([empty]) });
      open();

      expect(await screen.findByText('No items yet')).toBeInTheDocument();
    });

    it('opens the template’s page from the name, and not from the icons', async () => {
      const user = userEvent.setup();
      mockApi({
        [URLS.all]: jsonResponse(200, [MORNING]),
        ...previewRoutes([MORNING]),
        [URLS.one('t-morning')]: jsonResponse(200, { ...MORNING, items: [] }),
      });
      open();
      const card = await screen.findByRole('listitem', { name: 'Morning routine' });

      await user.click(within(card).getByRole('button', { name: 'Edit Morning routine' }));
      await screen.findByRole('dialog', { name: 'Edit template' });
      await user.keyboard('{Escape}');
      await waitFor(() => expect(screen.queryByRole('dialog')).not.toBeInTheDocument());
      await user.click(within(card).getByRole('button', { name: 'Delete Morning routine' }));
      await user.click(screen.getByRole('button', { name: 'Cancel' }));
      expect(location()).toBe('/checklist/templates');

      await user.click(within(card).getByRole('link', { name: 'Morning routine' }));
      expect(location()).toBe('/checklist/templates/t-morning');
    });

    it('edits the name and schedule from the pencil, sending only what changed', async () => {
      const user = userEvent.setup();
      const templates = listServer<TemplateView>([MORNING]);
      const fetchMock = mockApi({
        [URLS.all]: templates.route,
        ...previewRoutes([MORNING]),
        [URLS.patch('t-morning')]: () => {
          templates.update('t-morning', { name: 'Evening routine' });
          return jsonResponse(200, { ...MORNING, name: 'Evening routine', items: [] });
        },
      });
      open();
      await user.click(await screen.findByRole('button', { name: 'Edit Morning routine' }));

      const sheet = await screen.findByRole('dialog', { name: 'Edit template' });
      const name = within(sheet).getByRole('textbox', { name: 'Name' });
      expect(name).toHaveValue('Morning routine');
      await user.clear(name);
      await user.type(name, 'Evening routine');
      await user.click(within(sheet).getByRole('button', { name: 'Save' }));

      expect(await screen.findByText('Template saved')).toBeInTheDocument();
      expect(requestsTo(fetchMock, URLS.patch('t-morning'))).toEqual([{ name: 'Evening routine' }]);
      expect(await screen.findByRole('listitem', { name: 'Evening routine' })).toBeInTheDocument();
    });

    it('deletes a template only after the confirmation, and not when it is cancelled', async () => {
      const user = userEvent.setup();
      const templates = listServer<TemplateView>([MORNING, CHORES]);
      const fetchMock = mockApi({
        [URLS.all]: templates.route,
        ...previewRoutes([MORNING, CHORES]),
        [URLS.remove('t-morning')]: () => {
          templates.remove('t-morning');
          return jsonResponse(204);
        },
      });
      open();

      await user.click(await screen.findByRole('button', { name: 'Delete Morning routine' }));
      const box = await screen.findByRole('alertdialog', { name: 'Delete Morning routine?' });
      expect(requestsTo(fetchMock, URLS.remove('t-morning'))).toHaveLength(0);
      await user.click(within(box).getByRole('button', { name: 'Cancel' }));
      await waitFor(() => expect(screen.queryByRole('alertdialog')).not.toBeInTheDocument());
      expect(requestsTo(fetchMock, URLS.remove('t-morning'))).toHaveLength(0);
      expect(screen.getByRole('listitem', { name: 'Morning routine' })).toBeInTheDocument();

      await user.click(screen.getByRole('button', { name: 'Delete Morning routine' }));
      await user.click(within(await screen.findByRole('alertdialog')).getByRole('button', { name: 'Delete template' }));

      expect(await screen.findByText('Template deleted')).toBeInTheDocument();
      expect(requestsTo(fetchMock, URLS.remove('t-morning'))).toHaveLength(1);
      await waitFor(() => expect(screen.queryByRole('listitem', { name: 'Morning routine' })).not.toBeInTheDocument());
      expect(screen.getByRole('listitem', { name: 'Weekend chores' })).toBeInTheDocument();
    });

    it('keeps the confirmation open and says so when the delete fails', async () => {
      const user = userEvent.setup();
      mockApi({
        [URLS.all]: jsonResponse(200, [MORNING]),
        ...previewRoutes([MORNING]),
        [URLS.remove('t-morning')]: jsonResponse(500, { error: 'internal' }),
      });
      open();

      await user.click(await screen.findByRole('button', { name: 'Delete Morning routine' }));
      await user.click(within(await screen.findByRole('alertdialog')).getByRole('button', { name: 'Delete template' }));

      expect(await screen.findByText('Couldn’t delete the template. Try again.')).toBeInTheDocument();
      expect(screen.getByRole('alertdialog')).toBeInTheDocument();
      expect(screen.getByRole('listitem', { name: 'Morning routine' })).toBeInTheDocument();
    });

    it('gives an archived card Restore and Delete, and no pencil or switch', async () => {
      const user = userEvent.setup();
      mockApi({ [URLS.all]: jsonResponse(200, [MORNING, OLD]), ...previewRoutes([MORNING, OLD]) });
      open();
      await screen.findByRole('listitem', { name: 'Morning routine' });

      await user.click(screen.getByRole('button', { name: 'Archived (1)' }));

      const old = screen.getByRole('listitem', { name: 'Old routine' });
      expect(within(old).getByRole('button', { name: 'Restore Old routine' })).toBeInTheDocument();
      expect(within(old).getByRole('button', { name: 'Delete Old routine' })).toBeInTheDocument();
      expect(within(old).queryByRole('button', { name: 'Edit Old routine' })).not.toBeInTheDocument();
      expect(within(old).queryByRole('switch')).not.toBeInTheDocument();
      expect(within(old).getByText('Archived. Restore it to use it again.')).toBeInTheDocument();
    });
  });
});
