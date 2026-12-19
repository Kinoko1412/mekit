export * from './networks.ts'
export * from './address.ts'
export * from './mec.ts'
export * from './meid.ts'
export { bech32Decode, bech32Encode } from './bech32.ts'

import { getNetwork, type MeNetwork, type NetworkName } from './networks.ts'

/** Explorer links (format confirmed by opening real transactions on the testnet explorer). */
export const explorer = {
  tx: (hash: string, n: NetworkName | MeNetwork = 'testnet') => `${getNetwork(n).explorer}/en-US/transactions/${hash}`,
  account: (addr: string, n: NetworkName | MeNetwork = 'testnet') => `${getNetwork(n).explorer}/en-US/accountDetails/${addr}`,
  contract: (addr: string, n: NetworkName | MeNetwork = 'testnet') =>
    `${getNetwork(n).explorer}/en-US/accountDetails/${addr}?isContractAddress=true`,
}
