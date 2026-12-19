import {
  lookupMeId, getBalanceUmec, umecToMec, bothForms, addressKind, maskDid, explorer,
  TESTNET, metamaskChainParams,
} from './lib/index.js'

const $ = (s) => document.querySelector(s)
const esc = (s) => String(s ?? '').replace(/[&<>"']/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]))

document.addEventListener('click', async (e) => {
  const b = e.target.closest('[data-copy],[data-copy-text]')
  if (!b) return
  const text = b.dataset.copyText ?? document.querySelector(b.dataset.copy)?.textContent ?? ''
  try { await navigator.clipboard.writeText(text); const t = b.textContent; b.textContent = 'Copied'; setTimeout(() => (b.textContent = t), 1200) } catch {}
})

// ---------- 1. lookup ----------
const KYC = ['none', 'basic (L1)', 'advanced (L2)', 'L3', 'L4', 'L5']
const cell = (k, v) => `<div class="cell"><div class="k">${esc(k)}</div><div class="v">${v}</div></div>`

$('#lookup').addEventListener('submit', async (e) => {
  e.preventDefault()
  const out = $('#result'); out.hidden = false
  const addr = $('#addr').value.trim()
  if (addressKind(addr) === 'invalid') {
    out.innerHTML = `<div class="status"><span class="dot err"></span>Not a Meta Earth address</div><div class="hint">Expected <code>me1…</code> (bech32) or <code>0x…</code> (40 hex characters).</div>`
    return
  }
  out.innerHTML = `<div class="hint">Querying testnet…</div>`
  try {
    const forms = bothForms(addr)
    const [id, bal] = await Promise.all([lookupMeId(addr), getBalanceUmec(addr).catch(() => null)])
    const head = id.hasMeId
      ? `<div class="status"><span class="dot ${id.active ? 'ok' : 'no'}"></span>${id.active ? 'Verified ME ID' : 'ME ID present but inactive'}${id.role === 'sub-account' ? ' · via bound sub-account' : ''}</div>`
      : `<div class="status"><span class="dot no"></span>No ME ID on this address</div>`
    const cells = [
      cell('me1 form', `<a href="${explorer.account(forms.me)}" target="_blank" rel="noopener">${esc(forms.me)}</a>`),
      cell('0x form', esc(forms.evm)),
      cell('MEC balance', bal == null ? '—' : esc(umecToMec(bal)) + ' MEC'),
    ]
    if (id.hasMeId) {
      cells.push(
        cell('KYC level', esc(KYC[id.kycLevel] ?? id.kycLevel)),
        cell('Region', esc(id.region || '—')),
        cell('ME ID (masked)', esc(maskDid(id.did))),
        cell('Issued (from ID number)', esc(id.issuedOn ?? 'not a date-style ID')),
        cell('Main account', esc(id.mainAddress ?? '—')),
        cell('Bound sub-account', esc(id.subAccount ?? 'none')),
      )
    }
    let note = ''
    if (!id.hasMeId && addressKind(addr) === 'evm') {
      note = `<div class="note">An <code>0x</code> wallet only shows an ME ID after it is bound to an ME ID holder's main account as a sub-account (<code>MsgCreateSubAccount</code>). See question “How do I attach my EVM account to my ME ID?” below.</div>`
    }
    if (id.role === 'sub-account') {
      note = `<div class="note">Calling <code>/metaearth/did/did</code> with this address returns “DID not found”. MEkit fell back to <code>/metaearth/kyc/QuerySubAccountDidResponse</code>.</div>`
    }
    out.innerHTML = head + `<div class="grid">${cells.join('')}</div>` + note
  } catch (err) {
    out.innerHTML = `<div class="status"><span class="dot err"></span>Lookup failed</div><div class="hint">${esc(err.message)}</div>`
  }
})

// ---------- 2. settings ----------
const rows = [
  ['Cosmos chain id', TESTNET.chainId],
  ['EVM chain id', `${TESTNET.evmChainId} (0x${TESTNET.evmChainId.toString(16)})`],
  ['EVM JSON-RPC', TESTNET.evmRpc],
  ['REST (LCD)', TESTNET.rest],
  ['CometBFT RPC (for CosmJS)', TESTNET.rpc],
  ['Address prefix', 'me'],
  ['Denom / decimals', 'umec · 1 MEC = 100,000,000 umec (8 decimals) · EVM side uses 18'],
  ['Gas price', TESTNET.gasPrice],
  ['Explorer', TESTNET.explorer],
  ['Faucet', TESTNET.faucet],
]
$('#kv').innerHTML = rows.map(([k, v]) => `<tr><td>${esc(k)}</td><td><code>${esc(v)}</code><button class="copy" data-copy-text="${esc(String(v).split(' ')[0])}">copy</button></td></tr>`).join('')

$('#addChain').addEventListener('click', async () => {
  const msg = $('#addChainMsg')
  if (!window.ethereum) { msg.textContent = ' No browser wallet detected.'; return }
  try { await window.ethereum.request({ method: 'wallet_addEthereumChain', params: [metamaskChainParams()] }); msg.textContent = ' Added.' }
  catch (e) { msg.textContent = ' ' + (e.message || 'Cancelled') }
})

// ---------- 3. FAQ ----------
const QA = [
  {
    q: 'What is the EVM JSON-RPC URL and chain id for ME testnet?', asked: 'asked by 4+ teams',
    a: `<p>Chain id <b>400</b> (<code>0x190</code>), RPC <code>${TESTNET.evmRpc}</code>. Native MEC shows 18 decimals on the EVM side.</p>
<pre>import { TESTNET, metamaskChainParams } from '@mekit/core'
TESTNET.evmRpc        // ${TESTNET.evmRpc}
metamaskChainParams() // ready for wallet_addEthereumChain</pre>`,
  },
  {
    q: 'How do I attach my EVM account to my ME ID?', asked: 'asked 3+ times',
    a: `<p>One mnemonic gives two different accounts: a Cosmos main account (holds the ME ID) and an ETH account. Converting <code>0x→me1</code> gives the ETH account's own address, not the main one. Bind it with <code>MsgCreateSubAccount</code> signed by the main account, then look it up through the sub-account index.</p>
<pre>const r = await lookupMeId('0x…')   // tries main index, then sub-account index
r.role         // 'main' | 'sub-account'
r.mainAddress  // the me1… that holds the ME ID</pre>`,
  },
  {
    q: 'npm install meta-earth-js-sdk fails (ENOVERSIONS)', asked: 'reported in chat',
    a: `<p>The SDK is not published on npm. <code>@mekit/core</code> has no dependencies and covers lookups, conversion and units; for signing, use CosmJS with the settings above.</p>`,
  },
  {
    q: 'Can a contract check the caller\'s ME ID?', asked: 'asked by a HARBOR team',
    a: `<p>CosmWasm: yes — a Stargate query to <code>/metaearth.did.Query/Did</code> works on testnet. The template's <code>contracts/me-id-gate</code> shows it. EVM: we found no documented precompile; use a CosmWasm gate or a server-signed attestation.</p>`,
  },
  {
    q: 'Why does /metaearth/did/did say "DID not found" for my wallet?', asked: 'common integration bug',
    a: `<p>Because the address is a sub-account. Query <code>/metaearth/kyc/QuerySubAccountDidResponse?sub_account=me1…</code>, or just call <code>lookupMeId()</code>.</p>`,
  },
  {
    q: 'My MEC amounts are off by 100×', asked: 'easy to get wrong',
    a: `<p>MEC uses <b>8</b> decimals on the Cosmos side (not 6).</p><pre>mecToUmec('1.5')        // 150000000n
umecToMec(10002500000n)  // '100.025'</pre>`,
  },
]
$('#qa').innerHTML = QA.map((x) => `<details><summary>${esc(x.q)}<span class="asked">${esc(x.asked)}</span></summary><div class="body">${x.a}</div></details>`).join('')
