// No dependencies or network access required. Run with Node.js from any directory.
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';

const file = new URL('../samples/pc-ranked.json', import.meta.url);
const { profiles, platform } = JSON.parse(readFileSync(file, 'utf8'));
assert.equal(platform, 'PC');
assert.equal(profiles.length, 9);
assert.equal(new Set(profiles.map(p => p.profile_key)).size, 9);
const sum = (list, key) => list.reduce((n, row) => n + row[key], 0);
const present = (list, key) => list.filter(row => row[key] != null);
const rows = profiles.flatMap(p => p.recent);
assert.deepEqual(['cards', 'ranked_cards', 'with_damage'].map(k => sum(profiles, k)), [325, 249, 95]);
assert.equal(rows.length, 36);
assert.equal(present(rows, 'damage').length, 14);
assert.equal(present(rows, 'teammates').length, 0);
assert.equal(profiles.filter(p => p.squad_status === 'hidden').length, 8);
assert.equal(present(profiles, 'veryapex_uid_verified').length, 3);
for (const p of profiles) {
  assert.equal(typeof p.profile_key, 'string');
  assert.ok(/^\d+$/.test(p.profile_key));
  assert.equal(p.history_url, 'https://apexlegendsstatus.com/profile/uid/PC/' + p.profile_key + '#S-match-history');
  assert.equal(p.recent.length, Math.min(5, p.ranked_cards), p.name);
  for (const [index, row] of p.recent.entries()) {
    assert.equal(row.row, index + 1);
    assert.ok(Number.isSafeInteger(row.rp_delta));
    assert.ok(Number.isSafeInteger(row.rp_after) && row.rp_after >= 0);
    assert.equal(row.teammates, null);
    for (const k of ['duration_s', 'kills', 'damage']) {
      assert.ok(row[k] === null || (Number.isSafeInteger(row[k]) && row[k] >= 0), p.name + ' ' + k);
    }
  }
}
for (const [rank, count, known] of [['黄金', 9, 4], ['白金', 12, 5], ['钻石', 15, 5]]) {
  const group = profiles.filter(p => p.rank.startsWith(rank));
  assert.equal(group.length, 3);
  const records = group.flatMap(p => p.recent);
  assert.equal(records.length, count);
  assert.equal(present(records, 'damage').length, known);
}
const profile = name => profiles.find(p => p.name === name);
const recent = name => profile(name).recent;
assert.equal(profile('ButtSniffer').profile_key, '76561199235517291');
assert.equal(sum(recent('Rudy Greyrat'), 'damage'), 1185);
assert.equal(sum(recent('CS'), 'damage'), 2658);
assert.equal(sum(recent('bunball'), 'rp_delta'), 340);
assert.equal(present(recent('bunball'), 'damage').length, 0);
assert.equal(recent('我想气死你呢').length, 0);
const diamond = recent('Drpepper-oishii');
assert.deepEqual(['rp_delta', 'damage', 'kills'].map(k => sum(diamond, k)), [269, 3479, 4]);
assert.equal(Math.round(sum(diamond, 'damage') / present(diamond, 'damage').length), 696);
console.log('PASS: 9 PC profiles, 36 recent records, 14 damage values, 0 known per-match rosters.');
