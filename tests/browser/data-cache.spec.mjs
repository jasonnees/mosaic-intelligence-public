import {test, expect} from '@playwright/test';

test('mutable catalog and nested history responses forbid storage', async ({request}) => {
  for (const path of ['/data/catalog.json', '/data/series/DGORDER.json']) {
    const response = await request.get(path);
    expect(response.ok(), path).toBeTruthy();
    const cache = response.headers()['cache-control'] ?? '';
    expect(cache.split(',').map(value => value.trim()).sort(), path)
      .toEqual(['no-store', 'no-transform'].sort());
    expect(response.headers()['x-content-type-options'], path).toBe('nosniff');
  }
});
