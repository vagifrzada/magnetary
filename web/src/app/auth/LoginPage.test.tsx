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

async function logIn(password: string, email = 'owner@test.local') {
  const user = userEvent.setup();
  await user.type(await screen.findByLabelText('Email'), email);
  await user.type(screen.getByLabelText('Password'), password);
  await user.click(screen.getByRole('button', { name: 'Log in' }));
}

afterEach(() => {
  setUnauthorizedHandler(null);
  vi.unstubAllGlobals();
});

describe('LoginPage', () => {
  it('shows email and password fields and a Log in button', async () => {
    renderLogin();

    const email = await screen.findByLabelText('Email');
    expect(email).toHaveAttribute('type', 'email');
    expect(email).toHaveAttribute('autocomplete', 'username');
    const field = await screen.findByLabelText('Password');
    expect(field).toHaveAttribute('type', 'password');
    expect(field).toHaveAttribute('autocomplete', 'current-password');
    expect(screen.getByRole('button', { name: 'Log in' })).toBeEnabled();
    expect(screen.queryByRole('alert')).not.toBeInTheDocument();
  });

  it('sends the email and password and goes to the board on success', async () => {
    const fetchMock = mockApi({ 'POST /api/auth/login': jsonResponse(204) });
    const router = renderLogin();

    await logIn('test-pass');

    expect(await screen.findByText('Magnetary home')).toBeInTheDocument();
    expect(router.state.location.pathname).toBe('/');
    expect(fetchMock).toHaveBeenCalledTimes(1);
    const init = fetchMock.mock.calls[0]![1]!;
    expect(init.body).toBe('{"email":"owner@test.local","password":"test-pass"}');
    expect(init.credentials).toBe('include');
  });

  it('says the email or password is wrong on a 401 and does not redirect', async () => {
    const handler = vi.fn();
    setUnauthorizedHandler(handler);
    mockApi({ 'POST /api/auth/login': jsonResponse(401, { error: 'invalid_credentials' }) });
    renderLogin();

    await logIn('nope');

    expect(await screen.findByRole('alert')).toHaveTextContent('Wrong email or password. Try again.');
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

    finish(jsonResponse(401, { error: 'invalid_credentials' }));
    expect(await screen.findByRole('button', { name: 'Log in' })).toBeEnabled();
  });

  it('asks for an email and then a password instead of sending an empty form', async () => {
    const fetchMock = mockApi({});
    renderLogin();

    await userEvent.click(await screen.findByRole('button', { name: 'Log in' }));
    expect(screen.getByRole('alert')).toHaveTextContent('Enter your email.');
    await userEvent.type(screen.getByLabelText('Email'), 'owner@test.local');
    await userEvent.click(screen.getByRole('button', { name: 'Log in' }));

    expect(screen.getByRole('alert')).toHaveTextContent('Enter your password.');
    expect(fetchMock).not.toHaveBeenCalled();
  });

  it('clears the error when the user tries again', async () => {
    let attempts = 0;
    mockApi({
      'POST /api/auth/login': () =>
        ++attempts === 1 ? jsonResponse(401, { error: 'invalid_credentials' }) : jsonResponse(204),
    });
    renderLogin();

    await logIn('nope');
    await screen.findByRole('alert');
    await userEvent.click(screen.getByRole('button', { name: 'Log in' }));

    await waitFor(() => expect(screen.queryByRole('alert')).not.toBeInTheDocument());
    expect(await screen.findByText('Magnetary home')).toBeInTheDocument();
  });

  it('switches to Azerbaijani with the AZ switch, and this browser remembers it', async () => {
    const user = userEvent.setup();
    renderLogin();

    await user.click(await screen.findByRole('button', { name: 'AZ' }));

    expect(screen.getByLabelText('E-poçt')).toBeInTheDocument();
    expect(screen.getByLabelText('Şifrə')).toBeInTheDocument();
    expect(screen.getByRole('button', { name: 'Daxil ol' })).toBeEnabled();
    expect(screen.getByRole('button', { name: 'AZ' })).toHaveAttribute('aria-pressed', 'true');
    expect(window.localStorage.getItem('magnetary.locale')).toBe('az');
  });
});
