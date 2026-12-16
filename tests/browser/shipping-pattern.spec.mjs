import {test, expect, openView} from './fixtures.mjs';

// Synthetic regression fixtures. No upstream counts or live source claims.
async function shippingFixture(page, mode) {
  const now = Date.now(), day = 86400000;
  const isoDate = days => new Date(now - days * day).toISOString().slice(0, 10);
  const observed = isoDate(mode === 'stale' ? 15 : 3);
  const cape = mode === 'mismatch' ? isoDate(4) : mode === 'missing' ? null : observed;
  const generated = new Date(now - (mode === 'expired' ? 37 : mode === 'stale' ? 24 : 0) * 3600000).toISOString();
  const expires = new Date(Date.parse(generated) + 36 * 3600000).toISOString();
  await page.route('**/data/catalog.json', async route => {
    const response = await route.fetch(), catalog = await response.json();
    await route.fulfill({response, json: {...catalog, generated, expires}});
  });
  const shipping = [
    {id:'chokepoint1', name:'Suez Canal', observed_at:observed, seven_day_average:70, seasonal_baseline:100, below_baseline_pct:30, status:'watch'},
    {id:'chokepoint7', name:'Cape of Good Hope', observed_at:cape, seven_day_average:130, seasonal_baseline:100, below_baseline_pct:-30, status:'no signal'},
  ].map(s => ({...s, data_status:'current', source_id:'portwatch:'+s.id}));
  const sources = shipping.map(s => ({
    id:s.source_id, name:s.name, latest_observation:s.observed_at,
    status:'current', freshness_budget_days:14, retrieved:generated, cadence:'Daily; latest points may be revised',
  }));
  await page.route('**/data/macro-watch.json', route => route.fulfill({json:{
    schema:1, generated, sources, series:{},
    watches:{shipping, shipping_patterns:[{
      id:'suez_cape_rerouting', name:'Suez-to-Cape rerouting pattern',
      observed_at:observed, status:'possible rerouting pattern',
      rule:'Co-movement suggests rerouting; it does not prove the cause.',
    }]},
  }}));
  return {observed, cape};
}

for (const mode of ['current','stale','expired','mismatch','missing']) {
  test('Suez and Cape comparison '+mode+' snapshot or observations', async ({page, isMobile}, testInfo) => {
    const {observed, cape} = await shippingFixture(page, mode);
    await openView(page,'macro','Global Macro Watch');
    const panel = page.locator('[data-shipping-patterns]');
    await expect(panel).toBeVisible();
    await expect(panel.getByText('Daily observations are published weekly',{exact:false})).toBeVisible();
    await expect(panel.getByText('Sources: Kpler; UN Global Platform;', {exact:false})).toBeVisible();
    if (isMobile) {
      const layout = await panel.evaluate(el => {
        const grid = el.querySelector('.macro-signal-grid'), card = grid.querySelector('.macro-signal-card'), badge = card.querySelector('.badge');
        const g = grid.getBoundingClientRect(), c = card.getBoundingClientRect(), b = badge.getBoundingClientRect();
        return {
          columns:getComputedStyle(grid).gridTemplateColumns.trim().split(/\s+/).length,
          cardFillsGrid:Math.abs(g.width-c.width)<=2 && Math.abs(g.left-c.left)<=2,
          badgeContained:b.left>=c.left-1 && b.right<=c.right+1 && badge.scrollWidth<=badge.clientWidth+1,
        };
      });
      expect(layout).toEqual({columns:1,cardFillsGrid:true,badgeContained:true});
    }
    if (mode === 'current') {
      await expect(panel.locator('.badge')).toHaveText('possible rerouting pattern');
      await expect(panel).toContainText('Seven-day windows ending');
    } else {
      await expect(panel.locator('.badge')).toHaveText('not evaluated');
      await expect(panel).toContainText('Suez: '+observed+' · Cape: '+(cape || 'unavailable'));
      await expect(panel.getByText('possible rerouting pattern',{exact:true})).toHaveCount(0);
    }
    if (mode === 'expired') {
      await expect(page.getByText('The published data snapshot is out of date.',{exact:false})).toBeVisible();
    }
    if (['current','stale','expired'].includes(mode)) {
      await page.screenshot({path:testInfo.outputPath('shipping-pattern-'+mode+'.png'),fullPage:true});
    }
  });
}
