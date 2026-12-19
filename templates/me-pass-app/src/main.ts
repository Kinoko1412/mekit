import './style.css'
import { installMeConnect, getUserInfo, hasHost } from './bridge.ts'
import { lookupMeId, getBalanceUmec, umecToMec, maskDid, explorer, type MeIdResult } from './mekit/index.ts'

installMeConnect()
const $ = <T extends HTMLElement>(s: string) => document.querySelector(s) as T
const esc = (s: unknown) => String(s ?? '').replace(/[&<>"']/g, (c) => `&#${c.charCodeAt(0)};`)
const KYC = ['None', 'Basic', 'Advanced', 'L3', 'L4', 'L5']

async function show(address: string, via: 'ME Pass' | 'dev mode') {
  const card = $('#card')
  card.hidden = false
  card.innerHTML = '<p class="muted">Checking ME ID on testnet…</p>'
  try {
    const [id, bal] = await Promise.all([lookupMeId(address), getBalanceUmec(address).catch(() => null)])
    card.innerHTML = render(id, bal, via)
  } catch (e) {
    card.innerHTML = `<p class="bad">Lookup failed: ${esc((e as Error).message)}</p>`
  }
}

function render(id: MeIdResult, bal: bigint | null, via: string): string {
  const head = id.hasMeId && id.active
    ? '<div class="badge ok">Verified human · ME ID active</div>'
    : id.hasMeId ? '<div class="badge warn">ME ID inactive</div>' : '<div class="badge warn">No ME ID on this address</div>'
  const rows: [string, string][] = [
    ['Address', `<a href="${explorer.account(id.queried)}" target="_blank" rel="noopener">${esc(id.queried)}</a>`],
    ['MEC balance', bal == null ? '—' : `${esc(umecToMec(bal))} MEC`],
  ]
  if (id.hasMeId) {
    rows.push(['KYC level', esc(KYC[id.kycLevel ?? 0] ?? id.kycLevel)], ['ME ID', esc(maskDid(id.did))])
    if (id.issuedOn) rows.push(['ME ID issued', esc(id.issuedOn)])
    if (id.role === 'sub-account') rows.push(['Linked via', 'bound sub-account'])
  }
  return head + '<dl>' + rows.map(([k, v]) => `<dt>${k}</dt><dd>${v}</dd>`).join('') + `</dl><p class="muted small">Source: ${via}</p>`
}

// ---- your app logic goes here ----
// Example gate: only let verified humans continue.
//   const id = await lookupMeId(address); if (!id.active) return showOnlyForVerifiedUsers()

$('#signin').addEventListener('click', async () => {
  if (!hasHost()) {
    $('#hostHint').textContent = 'Not running inside ME Pass — using dev mode.'
    $('#manual').hidden = false
    $<HTMLInputElement>('#addr').focus()
    return
  }
  try {
    const u = await getUserInfo()
    if (!u.result || !u.address) throw new Error('ME Pass returned no address')
    await show(u.address, 'ME Pass')
  } catch (e) {
    $('#hostHint').textContent = (e as Error).message
  }
})

$('#manual').addEventListener('submit', (e) => {
  e.preventDefault()
  const a = $<HTMLInputElement>('#addr').value.trim()
  if (a) show(a, 'dev mode')
})
