import { describe, expect, it } from 'vitest';
import { ApiError, errorText } from './api';
import { authErrorText } from './auth';
import { addDays, initials } from './format';

describe('format', () => {
  it('adds days across months', () => {
    expect(addDays('2026-12-30', 3)).toBe('2027-01-02');
  });
  it('makes initials', () => {
    expect(initials('Asha  Raman k')).toBe('AR');
  });
});

describe('messages', () => {
  it('shows the server message for 4xx and a ref for 5xx', () => {
    expect(errorText(new ApiError(400, 'BAD', 'Pick a date', null))).toBe('Pick a date');
    expect(errorText(new ApiError(500, 'INTERNAL', 'x', 'abcdef1234'))).toBe(
      'Something went wrong · ref abcdef12',
    );
  });
  it('explains sign-in failures in plain words', () => {
    expect(authErrorText(new ApiError(403, 'EMAIL_NOT_ALLOWED', 'x', null))).toMatch(/not allowed/);
    expect(authErrorText({ code: 'invalid_credentials' })).toBe('Wrong email or password.');
  });
});
