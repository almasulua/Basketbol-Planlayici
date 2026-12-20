import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import vm from 'node:vm';
const ctx = {};
ctx.self = ctx;
vm.runInNewContext(readFileSync(new URL('../public/stats.js', import.meta.url), 'utf8'), ctx);
const HSS = ctx.HSS;

const doc = (A, B, att = []) => ({ cfg: { teams: 2, sizes: [7, 7], formations: ['2-3-1', '2-3-1'] }, slots: { A, B }, attendees: [...A, ...B, ...att] });
const W = (id, date, d, score, final, ratings = {}, stats = {}, motm = null) => ({ id, date, doc: d, score, final, ratings, stats, motm });
const players = [{ id: 'a' }, { id: 'b' }, { id: 'c' }];

test('katılım, galibiyet oranı, gol/asist, puanlar, seri', () => {
  const weeks = [
    W('w1', '2026-01-01', doc(['a'], ['b']), { a: '3', b: '1' }, true, { a: 8, b: 6 }, { a: { g: 22, a: 0 } }, 'a'),
    W('w2', '2026-01-08', doc(['a'], ['b', 'c']), { a: '2', b: '2' }, true, { a: 7, b: 7, c: 5 }, { b: { g: 1, a: 1 } }),
    W('w3', '2026-01-15', doc(['b'], ['a']), { a: '0', b: '1' }, true, { a: 9 }, {}),
    W('w4', '2026-01-22', doc(['a'], ['b']), { a: '', b: '' }, false), // sonuç onaysız
    W('w5', '2099-01-01', doc(['a'], ['b']), { a: '', b: '' }, false), // gelecek: sayılmaz
  ];
  const s = HSS.allStats(players, weeks, { today: '2026-02-01' });
  assert.equal(s.a.total, 4);
  assert.equal(s.a.played, 4);
  assert.deepEqual([s.a.wins, s.a.draws, s.a.losses], [2, 1, 0]); // w3: a, B takımında; 0-1 → B kazandı
  assert.equal(s.a.goals, 22);
  assert.equal(s.a.hatTricks, 1);
  assert.equal(s.a.motm, 1);
  assert.equal(s.a.best, 9);
  assert.equal(s.a.streak, 4);
  assert.equal(s.b.played, 4);
  assert.equal(s.c.played, 1);
  assert.equal(+s.c.att.toFixed(2), 0.25);
  assert.equal(s.c.streak, 0); // son iki maçta yok
  assert.equal(s.b.assists, 1);
  assert.equal(s.a.avg, (8 + 7 + 9) / 3);
});

test('ikililer: aynı takımda birlikte oynayanların sonuçları', () => {
  const weeks = [
    W('w1', '2026-01-01', doc(['a', 'c'], ['b']), { a: '3', b: '1' }, true),
    W('w2', '2026-01-08', doc(['a', 'c'], ['b']), { a: '1', b: '1' }, true),
    W('w3', '2026-01-15', doc(['a'], ['b', 'c']), { a: '2', b: '0' }, true), // a kazandı; b-c kaybetti
    W('w4', '2026-01-22', doc(['a', 'c'], ['b']), { a: '', b: '' }, false), // onaysız: sayılmaz
  ];
  const pr = HSS.pairs(weeks, { today: '2026-02-01' }, 1);
  const ac = pr.find((p) => p.a === 'a' && p.b === 'c');
  assert.deepEqual([ac.together, ac.wins, ac.draws, ac.losses], [2, 1, 1, 0]);
  const bc = pr.find((p) => p.a === 'b' && p.b === 'c');
  assert.deepEqual([bc.together, bc.wins, bc.losses], [1, 0, 1]);
  assert.equal(HSS.pairs(weeks, { today: '2026-02-01' }, 2).length, 1);
});

test('takım dengesi: maç öncesi güç farkı ve sürpriz', () => {
  const weeks = [
    W('w1', '2026-01-01', doc(['a'], ['b']), { a: '1', b: '0' }, true),
    W('w2', '2026-01-08', doc(['a'], ['b']), { a: '0', b: '2' }, true),
  ];
  weeks[0].ratings = { a: 8, b: 4 };
  const bl = HSS.balance([{ id: 'a' }, { id: 'b' }], weeks, { today: '2026-02-01' }, 6);
  assert.equal(bl.length, 2);
  assert.equal(bl[0].a, 6); assert.equal(bl[0].diff, 0); // ilk maçta veri yok -> fallback
  assert.equal(bl[1].a, 8); assert.equal(bl[1].b, 4);
  assert.equal(bl[1].upset, true); // güçlü A kaybetti
  assert.equal(bl[1].favWon, false);
});

test('rozetler istatistiklerden hesaplanır', () => {
  const weeks = [
    W('w1', '2026-01-01', doc(['a'], ['b']), { a: '3', b: '0' }, true),
  ];
  weeks[0].stats = { a: { g: 22, a: 0 } };
  const st = HSS.allStats([{ id: 'a' }, { id: 'b' }], weeks, { today: '2026-02-01' });
  const got = (id) => HSS.badges(st[id]).filter((b) => b.earned).map((b) => b.id);
  assert.ok(got('a').includes('hattrick'));
  assert.ok(!got('b').includes('hattrick'));
  assert.ok(!got('a').includes('veteran'));
});

// vm bağlamından gelen nesneler başka "realm"dendir: karşılaştırmadan önce düz JSON'a çevir
const eq = (a, b, msg) => assert.deepEqual(JSON.parse(JSON.stringify(a)), b, msg);

test('sezon özeti, form çizgisi, karşılaştırma, rekorlar, en iyi/en kötü ikili', () => {
  const P = [{ id: 'a', name: 'A' }, { id: 'b', name: 'B' }, { id: 'c', name: 'C' }, { id: 'd', name: 'D' }];
  const weeks = [
    W('w0', '2025-12-25', doc(['a', 'b'], ['c', 'd']), { a: '1', b: '0' }, true, {}, { a: { g: 1, a: 0 } }),
    W('w1', '2026-01-01', doc(['a', 'b'], ['c', 'd']), { a: '3', b: '1' }, true, { a: 8, c: 9.5 }, { a: { g: 2, a: 1 }, c: { g: 1, a: 0 } }),
    W('w2', '2026-01-08', doc(['a', 'b'], ['c', 'd']), { a: '2', b: '2' }, true, { a: 7 }, { a: { g: 1, a: 0 }, d: { g: 2, a: 0 } }),
    W('w3', '2026-01-15', doc(['a', 'c'], ['b', 'd']), { a: '0', b: '4' }, true, {}, { b: { g: 4, a: 0 } }),
    W('w4', '2026-01-22', doc(['a', 'b'], ['c']), { a: '5', b: '0' }, true, {}, { a: { g: 1, a: 3 } }), // d yok
    W('w5', '2026-01-29', doc(['a', 'b'], ['c', 'd']), { a: '', b: '' }, false), // sonuç onaysız
  ];
  const o = { today: '2026-02-01' };
  const se = HSS.seasons(P, weeks, o);
  eq(se.map((s) => [s.year, s.matches, s.decided, s.goals]), [['2026', 5, 4, 17], ['2025', 1, 1, 1]]);
  assert.equal(se[0].gpm, 17 / 4);
  eq(se[0].top, { names: ['A', 'B'], value: 4 });
  assert.equal(se[1].stats.a.wins, 1);
  // a ile b: 4 kez aynı takım (G,G,B,G), 1 kez karşı (b kazandı)
  const h = HSS.headToHead(weeks, 'a', 'b', o);
  eq(h.together, { n: 4, W: 3, D: 1, L: 0 });
  eq(h.against, { n: 1, W: 0, D: 0, L: 1 });
  assert.equal(h.both, 6);
  eq(HSS.headToHead(weeks, 'b', 'a', o).against, { n: 1, W: 1, D: 0, L: 0 });
  // form: a = G,G,B,M,G → kayan 5 maç
  const st = HSS.allStats(P, weeks, o);
  eq(HSS.formSeries(st.a.form, 5).map((x) => +x.value.toFixed(2)), [3, 3, 2.33, 1.75, 2]);
  assert.equal(HSS.formSeries(st.a.form, 2).pop().value, 1.5);
  const rec = Object.fromEntries(HSS.records(P, weeks, o).map((r) => [r.k, r]));
  assert.equal(rec.win.value, 2);
  eq(rec.win.holders.map((x) => x.id).sort(), ['a', 'b']); // a: w0-w1; b: w0-w1 ve w3-w4
  assert.equal(rec.unbeaten.value, 5);
  eq(rec.unbeaten.holders.map((x) => x.id), ['b']);
  assert.equal(rec.loss.value, 2); // c ve d: w0-w1
  assert.equal(rec.att.value, 6);
  eq([rec.goals.value, rec.goals.holders[0].id, rec.goals.holders[0].date], [4, 'b', '2026-01-15']);
  eq([rec.scoring.value, rec.scoring.holders[0].id], [3, 'a']); // w0,w1,w2; w3'te atamadı
  eq([rec.rating.value, rec.rating.holders[0].id], [9.5, 'c']);
  assert.equal(rec.assists.value, 3);
  const bw = HSS.bestWorstPairs(weeks, o, 3);
  eq([bw.best.a, bw.best.b, bw.best.together], ['a', 'b', 4]);
  eq([bw.worst.a, bw.worst.b], ['c', 'd']);
  eq(HSS.bestWorstPairs(weeks, o, 9), { best: null, worst: null });
  eq(HSS.records(P, [], o), []);
});
