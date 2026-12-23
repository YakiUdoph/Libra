// Read-only harness for the two-customer staging experiment. Same checker as the browser view.
// Usage: node tools/trial.mjs run3 path-to-staging-journal.json [--text]   (run ids: data/runs.json)
// Exit codes: 0 MATCH, 1 MISMATCH, 2 INVALID EXPORT / INCONCLUSIVE / unreadable input.
import { open } from 'node:fs/promises';
import { join } from 'node:path';
import { runFolder } from './runs.mjs';
import { check, serialize, parseJournalText, formatXlm, LIMITS } from '../src/check.mjs';

async function readText(path) {
  const file = await open(path, 'r');
  try {
    const info = await file.stat();
    if (!info.isFile() || info.size > LIMITS.maxFileBytes) throw new Error('Expected a small regular JSON file.');
    return await file.readFile({ encoding: 'utf8' });
  } finally {
    await file.close();
  }
}

const xlm = u => formatXlm(u) + ' XLM (' + u + ' stroops)';
const signed = u => (BigInt(u) > 0n ? '+' : '') + formatXlm(u) + ' XLM';

function textReport(result, label) {
  const out = ['Libra · ' + label, 'STATUS: ' + result.status];
  if (result.reason) { out.push('Reason: ' + result.reason); return out.join('\n'); }
  const wrong = result.rows.filter(r => r.status !== 'MATCHED').length;
  out.push('Posting status: ' + (result.rows.length - wrong) + ' of ' + result.rows.length + ' journal rows match the ledger evidence'
    + (result.findings.length ? '; ' + result.findings.length + ' finding(s)' : ''));
  out.push('Balance difference (posted minus expected): pool ' + signed(result.balances.pool.difference)
    + ' · A ' + signed(result.balances.A.difference) + ' · B ' + signed(result.balances.B.difference));
  for (const f of result.findings) {
    out.push('', (f.row ? 'Row ' + f.row : 'No row') + ' · ' + f.title.toUpperCase());
    out.push('  transaction   ' + f.hash);
    if (f.eventId) out.push('  event ID      ' + f.eventId + ' (ledger ' + f.ledger + ')');
    if (f.routingId) out.push('  routing ID    ' + f.routingId);
    out.push('  route map     ' + (f.expectedCustomer ? 'customer ' + f.expectedCustomer + ', ' + xlm(f.expectedUnits) : 'no confirmed deposit'));
    out.push('  journal       ' + (f.observedCustomer ? 'customer ' + f.observedCustomer + ', ' + xlm(f.observedUnits) : 'no posting'));
  }
  return out.join('\n');
}

async function runTrial() {
  const args = process.argv.slice(2);
  const text = args.includes('--text');
  const [runDirectory, journalPath, ...rest] = args.filter(a => a !== '--text');
  if (!/^run\d{1,15}$/.test(runDirectory ?? '') || !journalPath || rest.length) {
    throw new Error('Usage: node tools/trial.mjs run3 path-to-staging-journal.json [--text]');
  }
  const [input, routes, evidence, envelopes] = await Promise.all(
    ['input', 'routes', 'evidence', 'envelopes'].map(async name => JSON.parse(await readText(join(runFolder(runDirectory), name + '.json')))));
  const parsed = parseJournalText(await readText(journalPath));
  const result = parsed.ok ? check({ input, routes, evidence, envelopes, journal: parsed.journal })
    : { status: 'INVALID EXPORT', reason: parsed.reason };
  console.log(text ? textReport(result, runDirectory + ' recorded testnet evidence vs ' + journalPath) : serialize(result));
  return result.status === 'MATCH' ? 0 : result.status === 'MISMATCH' ? 1 : 2;
}

try {
  process.exitCode = await runTrial();
} catch {
  console.error('Unable to read the trial inputs. Use node tools/trial.mjs run3 path-to-staging-journal.json [--text] with valid local JSON files under 64 KB.');
  process.exitCode = 2;
}
