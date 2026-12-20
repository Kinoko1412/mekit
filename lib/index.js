export * from "./networks.js";
export * from "./address.js";
export * from "./mec.js";
export * from "./meid.js";
export { bech32Decode, bech32Encode } from "./bech32.js";
import { getNetwork } from "./networks.js";
/** Explorer links (format confirmed by opening real transactions on the testnet explorer). */
export const explorer = {
    tx: (hash, n = 'testnet') => `${getNetwork(n).explorer}/en-US/transactions/${hash}`,
    account: (addr, n = 'testnet') => `${getNetwork(n).explorer}/en-US/accountDetails/${addr}`,
    contract: (addr, n = 'testnet') => `${getNetwork(n).explorer}/en-US/accountDetails/${addr}?isContractAddress=true`,
};
