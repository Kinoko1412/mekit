// Network settings for Meta Earth, in one place.
// Every value here was checked against the live network; see docs/VERIFIED.md for how and when.
export const TESTNET = {
    name: 'testnet',
    chainId: 'mechain_400-1',
    evmChainId: 400,
    rest: 'https://beta-hub-1317.explorer-testnet.me',
    rpc: 'https://beta-hub-26657.explorer-testnet.me',
    evmRpc: 'https://beta-hub-8545.explorer-testnet.me',
    explorer: 'https://www.explorer-testnet.me',
    bech32Prefix: 'me',
    denom: 'umec',
    decimals: 8,
    gasPrice: '0.02umec',
    faucet: 'https://www.mec.me/en-US/faucet',
};
// Mainnet has no documented HTTPS endpoint; the official JS SDK hard-codes plain-HTTP IPs.
// Browsers on HTTPS pages will block these (mixed content) — use a server-side relay.
export const MAINNET = {
    name: 'mainnet',
    chainId: 'me-chain',
    evmChainId: null,
    rest: 'http://118.175.0.247:11317',
    rpc: 'http://118.175.0.247:16657',
    evmRpc: null,
    explorer: 'https://explorer.mec.me',
    bech32Prefix: 'me',
    denom: 'umec',
    decimals: 8,
    gasPrice: '0.02umec',
    faucet: null,
};
export const NETWORKS = { testnet: TESTNET, mainnet: MAINNET };
export function getNetwork(n = 'testnet') {
    return typeof n === 'string' ? NETWORKS[n] : n;
}
/** Ready-to-paste object for wallet_addEthereumChain (MetaMask). */
export function metamaskChainParams(n = 'testnet') {
    const net = getNetwork(n);
    if (net.evmChainId == null || !net.evmRpc)
        throw new Error(`${net.name} has no public EVM RPC`);
    return {
        chainId: '0x' + net.evmChainId.toString(16),
        chainName: `Meta Earth ${net.name}`,
        nativeCurrency: { name: 'MEC', symbol: 'MEC', decimals: 18 },
        rpcUrls: [net.evmRpc],
        blockExplorerUrls: [net.explorer],
    };
}
