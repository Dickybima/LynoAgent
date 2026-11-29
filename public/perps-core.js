/*
 * Lyno · Hyperliquid perps core (browser + Node).
 *
 * Non-custodial: orders are signed in the user's browser and sent straight to Hyperliquid's public API.
 * Lyno never sees keys or funds.
 *
 * Two kinds of signatures, as in Hyperliquid's own app and SDK:
 *  - user-signed actions (approveAgent): signed once by the user's wallet (EIP-712, HyperliquidSignTransaction)
 *  - L1 actions (order, updateLeverage): signed by a local "agent" key the user approved.
 *    An agent can trade but cannot withdraw funds.
 */
(function (root, factory) {
  if (typeof module === "object" && module.exports) module.exports = factory(require("ethers"), require("@msgpack/msgpack"));
  else root.LynoHL = factory(root.ethers, root.MessagePack);
})(typeof self !== "undefined" ? self : this, function (ethers, msgpack) {
  "use strict";

  const NETWORKS = {
    mainnet: { api: "https://api.hyperliquid.xyz", source: "a", chain: "Mainnet", app: "https://app.hyperliquid.xyz" },
    testnet: { api: "https://api.hyperliquid-testnet.xyz", source: "b", chain: "Testnet", app: "https://app.hyperliquid-testnet.xyz" },
  };
  const ZERO = "0x0000000000000000000000000000000000000000";

  async function post(net, path, body) {
    const res = await fetch(NETWORKS[net].api + path, {
      method: "POST",
      headers: { "content-type": "application/json" },
      body: JSON.stringify(body),
    });
    const text = await res.text();
    let data;
    try { data = JSON.parse(text); } catch { data = text; }
    if (!res.ok) throw new Error(typeof data === "string" ? data : JSON.stringify(data));
    return data;
  }
  const info = (net, body) => post(net, "/info", body);

  // ---------------------------------------------------------------- number formatting (matches the official SDK)

  /** float -> wire string: 8 decimals max, no trailing zeros. */
  function toWire(x) {
    let s = Number(x).toFixed(8);
    if (Math.abs(Number(s) - x) >= 1e-12) throw new Error(`Rounding error for ${x}`);
    s = s.replace(/\.?0+$/, "");
    return s === "-0" || s === "" ? "0" : s;
  }
  /** Perp prices: at most 5 significant figures and (6 - szDecimals) decimals; integers are always allowed. */
  function roundPx(px, szDecimals) {
    if (px > 100_000) return Math.round(px);
    const sig = Number(px.toPrecision(5));
    const dec = Math.max(0, 6 - szDecimals);
    return Number(sig.toFixed(dec));
  }
  function roundSz(sz, szDecimals) {
    const f = 10 ** szDecimals;
    return Math.floor(sz * f + 1e-9) / f; // never round a size up
  }

  // ---------------------------------------------------------------- signing

  function actionHash(action, vaultAddress, nonce) {
    const packed = msgpack.encode(action);
    const nonceBytes = new Uint8Array(8);
    new DataView(nonceBytes.buffer).setBigUint64(0, BigInt(nonce));
    const vault = vaultAddress ? ethers.getBytes(ethers.concat(["0x01", vaultAddress])) : new Uint8Array([0]);
    return ethers.keccak256(ethers.concat([packed, nonceBytes, vault]));
  }

  const AGENT_DOMAIN = { chainId: 1337, name: "Exchange", verifyingContract: ZERO, version: "1" };
  const AGENT_TYPES = { Agent: [{ name: "source", type: "string" }, { name: "connectionId", type: "bytes32" }] };

  async function signL1(agentWallet, net, action, nonce) {
    const connectionId = actionHash(action, null, nonce);
    const sig = await agentWallet.signTypedData(AGENT_DOMAIN, AGENT_TYPES, { source: NETWORKS[net].source, connectionId });
    const { r, s, v } = ethers.Signature.from(sig);
    return { r, s, v };
  }

  async function sendL1(agentWallet, net, action) {
    const nonce = Date.now();
    const signature = await signL1(agentWallet, net, action, nonce);
    const res = await post(net, "/exchange", { action, nonce, signature, vaultAddress: null });
    if (res && res.status === "err") throw new Error(res.response);
    return res;
  }

  const APPROVE_TYPES = {
    "HyperliquidTransaction:ApproveAgent": [
      { name: "hyperliquidChain", type: "string" },
      { name: "agentAddress", type: "address" },
      { name: "agentName", type: "string" },
      { name: "nonce", type: "uint64" },
    ],
  };

  /**
   * Ask the user's wallet (EIP-1193 provider) to approve `agentAddress` as an API wallet.
   * `chainIdHex` is the wallet's current chain: Hyperliquid accepts any, and wallets refuse
   * typed data for a chain they are not on.
   */
  async function approveAgent(provider, user, net, agentAddress, chainIdHex, agentName = "Lyno") {
    const nonce = Date.now();
    const action = {
      type: "approveAgent",
      signatureChainId: chainIdHex,
      hyperliquidChain: NETWORKS[net].chain,
      agentAddress: agentAddress.toLowerCase(),
      agentName,
      nonce,
    };
    const typed = {
      domain: { name: "HyperliquidSignTransaction", version: "1", chainId: Number(BigInt(chainIdHex)), verifyingContract: ZERO },
      types: {
        EIP712Domain: [
          { name: "name", type: "string" }, { name: "version", type: "string" },
          { name: "chainId", type: "uint256" }, { name: "verifyingContract", type: "address" },
        ],
        ...APPROVE_TYPES,
      },
      primaryType: "HyperliquidTransaction:ApproveAgent",
      message: { hyperliquidChain: action.hyperliquidChain, agentAddress: action.agentAddress, agentName, nonce },
    };
    const sig = await provider.request({ method: "eth_signTypedData_v4", params: [user, JSON.stringify(typed)] });
    const { r, s, v } = ethers.Signature.from(sig);
    const res = await post(net, "/exchange", { action, nonce, signature: { r, s, v } });
    if (res && res.status === "err") throw new Error(res.response);
    return res;
  }

  // ---------------------------------------------------------------- market data

  async function markets(net) {
    const [meta, ctxs] = await info(net, { type: "metaAndAssetCtxs" });
    return meta.universe.map((u, i) => {
      const c = ctxs[i] || {};
      const mark = Number(c.markPx), prev = Number(c.prevDayPx);
      return {
        asset: i, coin: u.name, szDecimals: u.szDecimals, maxLeverage: u.maxLeverage, onlyIsolated: !!u.onlyIsolated,
        delisted: !!u.isDelisted,
        markPx: mark, midPx: Number(c.midPx) || mark, oraclePx: Number(c.oraclePx),
        change24h: prev ? ((mark - prev) / prev) * 100 : undefined,
        funding: Number(c.funding), openInterest: Number(c.openInterest) * mark, volume24h: Number(c.dayNtlVlm),
      };
    }).filter((m) => !m.delisted);
  }

  const account = (net, user) => info(net, { type: "clearinghouseState", user });
  const openOrders = (net, user) => info(net, { type: "openOrders", user });
  const spotBalances = (net, user) => info(net, { type: "spotClearinghouseState", user });

  // ---------------------------------------------------------------- trading

  function updateLeverage(agentWallet, net, asset, leverage, isCross) {
    return sendL1(agentWallet, net, { type: "updateLeverage", asset, isCross, leverage: Math.round(leverage) });
  }

  /**
   * Market-style order: an immediate-or-cancel limit at the mid price ± slippage, like Hyperliquid's own app.
   * `size` is in coins. Returns Hyperliquid's response (filled / resting / error per order).
   */
  async function marketOrder(agentWallet, net, m, isBuy, size, { slippage = 0.01, reduceOnly = false, builder } = {}) {
    const px = roundPx(m.midPx * (isBuy ? 1 + slippage : 1 - slippage), m.szDecimals);
    const sz = roundSz(size, m.szDecimals);
    if (!(sz > 0)) throw new Error("Order size is too small for this market.");
    const action = {
      type: "order",
      orders: [{ a: m.asset, b: isBuy, p: toWire(px), s: toWire(sz), r: reduceOnly, t: { limit: { tif: "Ioc" } } }],
      grouping: "na",
    };
    if (builder) action.builder = { b: builder.address.toLowerCase(), f: builder.fee };
    const res = await sendL1(agentWallet, net, action);
    const st = res?.response?.data?.statuses?.[0];
    if (st && st.error) throw new Error(st.error);
    return { res, status: st, px, sz };
  }

  return {
    NETWORKS, info, markets, account, openOrders, spotBalances,
    approveAgent, updateLeverage, marketOrder, sendL1,
    _internal: { toWire, roundPx, roundSz, actionHash, signL1 },
  };
});
