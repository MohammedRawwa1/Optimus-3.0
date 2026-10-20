import { describe, it, expect } from 'vitest';
import { parseCorsOrigin, parseWindowMs } from './config.js';

describe('parseCorsOrigin', () => {
  it('reflects the request origin when unset or blank', () => {
    // Credentialed requests cannot use a wildcard, so unset must mean "reflect".
    expect(parseCorsOrigin(undefined)).toBe(true);
    expect(parseCorsOrigin('')).toBe(true);
    expect(parseCorsOrigin('   ')).toBe(true);
  });

  it("treats a literal '*' as reflect, not as a wildcard", () => {
    // `Access-Control-Allow-Origin: *` is rejected by browsers when credentials
    // are included — the bug that made sign-in fail with a network error.
    expect(parseCorsOrigin('*')).toBe(true);
  });

  it('keeps a single explicit origin', () => {
    expect(parseCorsOrigin('http://localhost:3000')).toBe('http://localhost:3000');
  });

  it('splits a comma-separated allowlist and trims entries', () => {
    expect(parseCorsOrigin('https://a.example, https://b.example')).toEqual([
      'https://a.example',
      'https://b.example',
    ]);
  });

  it('falls back to reflect when a list contains a wildcard', () => {
    expect(parseCorsOrigin('https://a.example,*')).toBe(true);
  });

  it('falls back to reflect when a list is empty after trimming', () => {
    expect(parseCorsOrigin(' , ,')).toBe(true);
  });
});

describe('parseWindowMs', () => {
  it('passes numbers through', () => {
    expect(parseWindowMs(1500)).toBe(1500);
  });

  it('parses the units @fastify/rate-limit accepts', () => {
    expect(parseWindowMs('1 minute')).toBe(60_000);
    expect(parseWindowMs('30s')).toBe(30_000);
    expect(parseWindowMs('2 hours')).toBe(7_200_000);
    expect(parseWindowMs('1 day')).toBe(86_400_000);
  });

  it('treats a bare number as milliseconds and never returns 0', () => {
    expect(parseWindowMs('250')).toBe(250);
    expect(parseWindowMs('0')).toBe(1);
  });

  it('defaults to one minute on an unparseable value', () => {
    expect(parseWindowMs('whenever')).toBe(60_000);
  });
});
