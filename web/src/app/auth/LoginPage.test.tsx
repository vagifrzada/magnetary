import { render, screen, waitFor } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { createMemoryRouter, RouterProvider } from 'react-router';
import { afterEach, describe, expect, it, vi } from 'vitest';
import { setUnauthorizedHandler } from '../../lib/api';
import { jsonResponse, mockApi } from '../../test-utils';
import { LoginPage } from './LoginPage';

function renderLogin() {
  const router = createMemoryRouter(
    [
      { path: '/login', element: <LoginPage /> },
      { path: '/', element: <p>Magnetary home</p> },
    ],
    { initialEntries: ['/login'] },
  );
  render(<RouterProvider router={router} />);
  return router;
}

async function logIn(password: string) {
  const user = userEvent.setup();
  await user.type(await screen.findByLabelText('Password'), password);
  await user.click(screen.getByRole('button', { name: 'Log in' }));
}

afterEach(() => {
  setUnauthorizedHandler(null);
  vi.unstubAllGlobals();
});

describe('LoginPage', () => {
  it('shows a password field and a Log in button', async () => {
    renderLogin();

    const field = await screen.findByLabelText('Password');
    expect(field).toHaveAttribute('type', 'password');
    expect(field).toHaveAttribute('autocomplete', 'current-password');
    expect(screen.getByRole('button', { name: 'Log in' })).toBeEnabled();
    expect(screen.queryByRole('alert')).not.toBeInTheDocument();
  });

  it('sends the password and goes to the board on success', async () => {
    const fetchMock = mockApi({ 'POST /api/auth/login': jsonResponse(204) });
    const router = renderLogin();

    await logIn('test-pass');

    expect(await screen.findByText('Magnetary home')).toBeInTheDocument();
    expect(router.state.location.pathname).toBe('/');
    expect(fetchMock).toHaveBeenCalledTimes(1);
    const init = fetchMock.mock.calls[0]![1]!;
    expect(init.body).toBe('{"password":"test-pass"}');
    expect(init.credentials).toBe('include');
  });

  it('says the password is wrong on a 401 and does not redirect', async () => {
    const handler = vi.fn();
    setUnauthorizedHandler(handler);
    mockApi({ 'POST /api/auth/login': jsonResponse(401, { error: 'invalid_password' }) });
    renderLogin();

    await logIn('nope');

    expect(await screen.findByRole('alert')).toHaveTextContent('Wrong password. Try again.');
    expect(screen.getByLabelText('Password')).toHaveAttribute('aria-invalid', 'true');
    expect(screen.getByRole('button', { name: 'Log in' })).toBeEnabled();
    expect(screen.queryByText('Magnetary home')).not.toBeInTheDocument();
    expect(handler).not.toHaveBeenCalled();
  });

  it('tells the user to wait after too many attempts', async () => {
    mockApi({ 'POST /api/auth/login': jsonResponse(429, { error: 'too_many_attempts' }) });
    renderLogin();

    await logIn('nope');

    expect(await screen.findByRole('alert')).toHaveTextContent('Too many attempts. Try again in 15 minutes.');
  });

  it('shows a generic message when the server is unreachable', async () => {
    mockApi({ 'POST /api/auth/login': new TypeError('Failed to fetch') });
    renderLogin();

    await logIn('test-pass');

    expect(await screen.findByRole('alert')).toHaveTextContent('Something went wrong. Try again.');
  });

  it('disables the button and says Logging in… while the request is pending', async () => {
    let finish: (response: Response) => void = () => {};
    mockApi({
      'POST /api/auth/login': () => new Promise<Response>((resolve) => (finish = resolve)),
    });
    renderLogin();

    await logIn('test-pass');

    const button = await screen.findByRole('button', { name: 'Logging in…' });
    expect(button).toBeDisabled();

    finish(jsonResponse(401, { error: 'invalid_password' }));
    expect(await screen.findByRole('button', { name: 'Log in' })).toBeEnabled();
  });

  it('asks for a password instead of sending an empty one', async () => {
    const fetchMock = mockApi({});
    renderLogin();

    await userEvent.click(await screen.findByRole('button', { name: 'Log in' }));

    expect(screen.getByRole('alert')).toHaveTextContent('Enter your password.');
    expect(fetchMock).not.toHaveBeenCalled();
  });

  it('clears the error when the user tries again', async () => {
    let attempts = 0;
    mockApi({
      'POST /api/auth/login': () =>
        ++attempts === 1 ? jsonResponse(401, { error: 'invalid_password' }) : jsonResponse(204),
    });
    renderLogin();

    await logIn('nope');
    await screen.findByRole('alert');
    await userEvent.click(screen.getByRole('button', { name: 'Log in' }));

    await waitFor(() => expect(screen.queryByRole('alert')).not.toBeInTheDocument());
    expect(await screen.findByText('Magnetary home')).toBeInTheDocument();
  });
});
