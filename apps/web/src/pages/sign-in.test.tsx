import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import { render, screen } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { afterEach, describe, expect, it, vi } from 'vitest';
import { SignInPage } from './sign-in';

afterEach(() => vi.restoreAllMocks());

describe('SignInPage (dev mode)', () => {
  it('signs in with name and email and refreshes the session', async () => {
    const fetchMock = vi
      .spyOn(globalThis, 'fetch')
      .mockResolvedValue(new Response(JSON.stringify({ ok: true }), { status: 200 }));
    const client = new QueryClient();
    render(
      <QueryClientProvider client={client}>
        <SignInPage config={{ mode: 'dev', supabase: null }} />
      </QueryClientProvider>,
    );
    await userEvent.type(screen.getByLabelText('Name'), 'Asha R');
    await userEvent.type(screen.getByLabelText('Work email'), 'asha@example.com');
    await userEvent.click(screen.getByRole('button', { name: 'Sign in' }));
    expect(fetchMock).toHaveBeenCalledWith(
      '/api/v1/auth/dev/session',
      expect.objectContaining({ method: 'POST' }),
    );
    const body = JSON.parse(String((fetchMock.mock.calls[0]?.[1] as RequestInit).body)) as Record<
      string,
      string
    >;
    expect(body).toEqual({ email: 'asha@example.com', name: 'Asha R' });
  });
});
