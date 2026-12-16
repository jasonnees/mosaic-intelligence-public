import test from 'node:test';
import assert from 'node:assert/strict';
import {readFileSync} from 'node:fs';

test('removal-only methodology page publishes no direct email contact',()=>{
  const source=readFileSync(new URL('../web/js/app.js',import.meta.url),'utf8');
  const start=source.indexOf('function methodView()');
  const end=source.indexOf('async function healthView()',start);
  assert.ok(start>=0&&end>start,'Methodology rendering must be present');
  const method=source.slice(start,end);
  // Report only a Boolean on failure, not the potentially private match.
  assert.equal(/mailto:|[\w.+-]+@[\w.-]+\.[a-z]{2,}/i.test(method),false,'Direct email contact must not be published');
  assert.ok(method.includes('About Mosaic Income')&&method.includes('no personalized recommendations'));
});
