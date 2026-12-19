import { CosmWasmClient } from '@cosmjs/cosmwasm-stargate'
import { TESTNET } from '../src/index.js'
import { evmToMe } from '../../me-kit/dist/index.js'
const dep = JSON.parse((await import('node:fs')).readFileSync(new URL('../deployment.testnet.json', import.meta.url), 'utf8'))
const c = await CosmWasmClient.connect(TESTNET.rpc)
for (const a of process.argv.slice(2)) {
  const user = a.startsWith('0x') ? evmToMe(a) : a
  try { console.log(user, JSON.stringify(await c.queryContractSmart(dep.vault, { check: { user, main: null } }))) }
  catch (e) { console.log(user, 'ERR', e.message.slice(0, 300)) }
}
console.log('config', JSON.stringify(await c.queryContractSmart(dep.vault, { config: {} })))
