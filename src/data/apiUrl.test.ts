import { describe, expect, it } from 'vitest';
import { memexApiUrl } from './apiUrl';

describe('memexApiUrl', () => {
  const production = memexApiUrl({});

  it('is memex-api unless a build says otherwise', () => {
    expect(production).toMatch(/^https:\/\/memex-api\./);
    expect(memexApiUrl({ VITE_GO_API_URL: 'https://memexd.example.test' })).toBe(production);
    expect(memexApiUrl({ VITE_MEMEX_API_URL: 'http://localhost:8787/' })).toBe('http://localhost:8787');
  });

  it('is memexd in a build on the Go backend, so nothing is made in production', () => {
    const go = { VITE_API_BACKEND: 'go', VITE_GO_API_URL: 'https://memexd.example.test/' };
    expect(memexApiUrl(go)).toBe('https://memexd.example.test');
    expect(memexApiUrl({ ...go, VITE_MEMEX_API_URL: 'http://localhost:8787' })).toBe('http://localhost:8787');
  });
});
