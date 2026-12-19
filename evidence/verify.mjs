// Re-check every on-chain claim in evidence/testnet.json against the live chain. No wallet, no keys.
// node evidence/verify.mjs   (exit code 1 if any claim does not hold)
import fs from 'node:fs'
const ev = JSON.parse(fs.readFileSync(new URL('./testnet.json', import.meta.url), 'utf8'))
let bad = 0
for (const row of ev.rows) {
  if (!row.tx) { console.log(`  …  ${row.title} (pending)`); continue }
  const r = await fetch(`${ev.rest}/cosmos/tx/v1beta1/txs/${row.tx}`)
  const j = await r.json()
  const t = j.tx_response
  const problems = []
  if (!t) problems.push('tx not found')
  else {
    const ok = t.code === 0
    if (row.expect === 'success' && !ok) problems.push(`expected success, got code ${t.code}`)
    if (row.expect === 'refused' && ok) problems.push('expected refusal, but tx succeeded')
    if (row.log && !(t.raw_log || '').includes(row.log)) problems.push(`log lacks "${row.log}"`)
    const events = t.events || []
    for (const [type, key, value] of [...(row.events || []), ...(row.event ? [row.event] : [])]) {
      if (!events.some((e) => e.type === type && e.attributes.some((a) => a.key === key && a.value === value))) problems.push(`no event ${type}.${key}=${value}`)
    }
    if (row.notSpentBy && events.some((e) => e.type === 'coin_spent' && e.attributes.some((a) => a.key === 'spender' && a.value === row.notSpentBy))) problems.push(`${row.notSpentBy} paid something`)
    if (row.feeGranter && t.tx.auth_info.fee.granter !== row.feeGranter) problems.push(`fee granter is ${t.tx.auth_info.fee.granter || 'none'}`)
  }
  if (problems.length) bad++
  console.log(`${problems.length ? 'FAIL' : ' ok '} ${row.title}${t ? ` (height ${t.height})` : ''}${problems.length ? ' -> ' + problems.join('; ') : ''}`)
}
const s = await (await fetch(`${ev.rest}/cosmwasm/wasm/v1/contract/${ev.vault}/smart/${Buffer.from('{"stats":{}}').toString('base64')}`)).json()
console.log(`\nlive vault ${ev.vault}: ${JSON.stringify(s.data)}`)
console.log(bad ? `\n${bad} claim(s) did not hold` : '\nall claims hold')
process.exit(bad ? 1 : 0)
