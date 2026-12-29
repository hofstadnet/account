// Fellespakken: delen av share.js som ikke trenger nettleser (filnavn og linjebryting). Resten prøves i delene.
import test from 'node:test';
import assert from 'node:assert/strict';
import { fileName, wrapText } from '../../public/shell/v1/share.js';

test('filnavnet har delen, hva det er og tiden, uten tegn som ikke passer i et filnavn', () => {
  const d = new Date(2026, 11, 29, 14, 5);
  assert.equal(fileName('vaeret', 'kart', 'png', d), 'vaeret-kart-2026-12-29-1405.png');
  assert.equal(fileName('kunnskap', 'Termikk 4', 'gif', d), 'kunnskap-termikk-4-2026-12-29-1405.gif');
  assert.equal(fileName('', 'webkamera-kam-1', 'png', d), 'webkamera-kam-1-2026-12-29-1405.png');
  assert.equal(fileName('flylogg', '../../x', 'png', d), 'flylogg-x-2026-12-29-1405.png');
});

test('teksten brytes i linjer som får plass i bredden', () => {
  const g = { measureText: (t) => ({ width: t.length * 10 }) };
  assert.deepEqual(wrapText(g, 'en to tre fire', 70), ['en to', 'tre', 'fire']);
  assert.deepEqual(wrapText(g, '', 70), []);
  assert.deepEqual(wrapText(g, 'langtordsomikkefår', 50), ['langtordsomikkefår']);
});
