import { describe, expect, it } from 'vitest';
import { ApiError } from './api';
import { setAppLocale } from './i18n';
import { describeDeleteError, describeSaveError, fieldIssues } from './sheetErrors';

const FIELDS = ['name', 'amount'] as const;

describe('fieldIssues', () => {
  it('maps zod issues of a 400 validation to their first path segment', () => {
    const error = new ApiError(400, 'validation', [
      { path: ['name'], message: 'Too small' },
      { path: ['amount'], message: 'Use a positive number with up to 2 decimals.' },
      { path: ['amount'], message: 'Second message for the same field' },
    ]);
    expect(fieldIssues(error)).toEqual({
      name: 'Too small',
      amount: 'Use a positive number with up to 2 decimals.',
    });
  });

  it('is empty for other errors and malformed issues', () => {
    expect(fieldIssues(new Error('x'))).toEqual({});
    expect(fieldIssues(new ApiError(500, 'internal'))).toEqual({});
    expect(fieldIssues(new ApiError(400, 'validation'))).toEqual({});
    expect(
      fieldIssues(new ApiError(400, 'validation', [null, { path: [], message: 'x' }])),
    ).toEqual({});
  });
});

describe('describeSaveError', () => {
  it('puts field issues next to their fields', () => {
    const error = new ApiError(400, 'validation', [{ path: ['name'], message: 'Too small' }]);
    expect(describeSaveError(error, FIELDS)).toEqual({
      fields: { name: 'Too small' },
      general: null,
    });
  });

  it('falls back to the general message when no issue belongs to a shown field', () => {
    const error = new ApiError(400, 'validation', [{ path: ['other'], message: 'x' }]);
    expect(describeSaveError(error, FIELDS)).toEqual({
      fields: {},
      general: 'Couldn’t save. Try again.',
    });
  });

  it('maps a known code to its field, or to the general line when that field is not shown', () => {
    const known = {
      duplicate_name: { message: 'A category with that name already exists.', field: 'name' },
    };
    const error = new ApiError(409, 'duplicate_name');
    expect(describeSaveError(error, FIELDS, known)).toEqual({
      fields: { name: 'A category with that name already exists.' },
      general: null,
    });
    expect(describeSaveError(error, ['amount'], known)).toEqual({
      fields: {},
      general: 'A category with that name already exists.',
    });
  });

  it('maps a known code without a field to the general line', () => {
    const known = { account_archived: { message: 'This account is archived.' } };
    expect(describeSaveError(new ApiError(409, 'account_archived'), FIELDS, known).general).toBe(
      'This account is archived.',
    );
  });

  it('says the app is offline for a network failure and rates are missing for a 503', () => {
    expect(describeSaveError(new ApiError(0, 'network'), FIELDS).general).toBe(
      'You’re offline. Try again when you’re back online.',
    );
    expect(describeSaveError(new ApiError(503, 'rates_missing'), FIELDS).general).toBe(
      'Exchange rates aren’t loaded yet. Try again in a minute.',
    );
  });

  it('uses the generic message for anything else', () => {
    expect(describeSaveError(new ApiError(500, 'internal'), FIELDS).general).toBe(
      'Couldn’t save. Try again.',
    );
    expect(describeSaveError(new Error('boom'), FIELDS).general).toBe('Couldn’t save. Try again.');
  });
});

describe('describeDeleteError', () => {
  it('says the app is offline for a network failure and could not delete otherwise', () => {
    expect(describeDeleteError(new ApiError(0, 'network'))).toBe(
      'You’re offline. Try again when you’re back online.',
    );
    expect(describeDeleteError(new ApiError(500, 'internal'))).toBe('Couldn’t delete. Try again.');
  });
});

describe('in Azerbaijani', () => {
  it('translates the server’s validation messages, the unknown ones to a general line', () => {
    setAppLocale('az');
    const error = new ApiError(400, 'validation', [
      { path: ['name'], message: 'Enter a name.' },
      { path: ['amount'], message: 'Too small' },
      { path: ['address'], message: 'Enter a valid Solana address.' },
    ]);
    expect(fieldIssues(error)).toEqual({
      name: 'Ad daxil edin.',
      amount: 'Düzgün dəyər daxil edin.',
      address: 'Düzgün Solana ünvanı daxil edin.',
    });
    expect(describeSaveError(new ApiError(500, 'internal'), FIELDS).general).toBe(
      'Yadda saxlamaq alınmadı. Yenidən cəhd edin.',
    );
    expect(describeDeleteError(new ApiError(0, 'network'))).toContain('İnternetə');
  });
});
