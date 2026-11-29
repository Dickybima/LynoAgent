# Introducing Lyno to the Elysium team and builders (no emoji)

Lyno is an independent community project, not affiliated with Kinetiq. Say so plainly: it builds trust.
Add the Elysium / Kinetiq handles yourself when posting (check the exact @ on X first).

## 1) Direct message (Discord, Telegram, X DM, email)

Hi Elysium team,

I'm the builder behind Lyno Agent (www.lynoagent.com), an independent, Elysium-first tool for checking tokens. We're not affiliated with Kinetiq; we built it because Elysium needed one.

What it does today, all read from the chain (your explorer API and RPC, plus DexScreener):

- Token scan: paste any Elysium CA and get holders split into wallets vs pools, deployer and factory, owner status, contract powers, liquidity and a risk verdict.
- Deployer check: every token a wallet has launched on Elysium and how each one ended. Some wallets launch close to 500 tokens, around 200 a day; their older ones are dead or never traded, and Lyno flags new tokens from them as high risk.
- RWA & Stables: a peg monitor for USDC, WHYPE and kHYPE, a list of verified Elysium assets (bridge-deployed USDC, kHYPE, KNTQ, plus WHYPE), and copycats of USDC, Kinetiq assets, RWAs and majors caught among new launches.
- Signals and New on Elysium: the most-traded v4 pools right now and fresh launchpad tokens, each with rug-risk patterns.
- MCP server: the same checks as 10 read-only tools for Claude, Cursor or any MCP client, at www.lynoagent.com/mcp. No keys, free.

Why it could matter for Elysium:

- New users get a second opinion before they ape, so fewer of them get burned by fake USDC, fake kHYPE or serial launchers.
- Copycats of Kinetiq's own assets get called out automatically.
- Everything is open: JSON endpoints with CORS (/api/token, /api/deployer, /api/rwa, /api/signals) that any Elysium app can use.

What I'd love from you:

1. A quick look and any feedback on accuracy.
2. Confirmation of official asset addresses, so the verified list stays correct as new assets launch, tokenized RWAs included when they arrive.
3. If it's useful, a mention to your community, or a link from the explorer or launchpad. Happy to build an embed or a widget for that.

Thanks for building Elysium.

Lyno Agent: www.lynoagent.com
X: @Lyno_Agent

## 2) X post for Elysium builders

Built for Elysium, open to every builder on it.

Lyno reads Elysium straight from the chain and turns it into answers:

Who deployed this token, and what else did they launch?
Is this USDC the real one, and is it holding $1?
What is moving right now, and what are the rug patterns?

All of it as 10 read-only MCP tools and open JSON endpoints. No keys. Free.

www.lynoagent.com/mcp

## 3) Thread for developers

1/
Building on Elysium? Lyno gives your app, or your AI, eyes on the chain.

An independent, Elysium-first toolkit: token checks, deployer track records, stablecoin pegs and market signals, read from the explorer and RPC.

www.lynoagent.com

2/
For AI agents: an MCP server

Point Claude, Cursor or any MCP client at www.lynoagent.com/mcp. Ten read-only tools:

token_info, deployer_history, elysium_rwa, elysium_signals and more.

Your agent can answer "is this token safe to touch?" with on-chain facts, not guesses.

3/
For apps: open JSON

/api/token?ca=
/api/deployer?address=
/api/rwa
/api/signals
/api/feed

CORS enabled, cached at the edge. Use them in a wallet, a bot, a dashboard or a launchpad page.

4/
What the checks cover

Holders split into wallets vs liquidity pools. Deployer and factory. Owner and contract powers. Verified bridge assets. Peg status. Copycat names and lookalike letters. Serial launchers. Rug-risk patterns on live pools.

5/
Honest by design

Read-only. No wallet connection, no keys. Every token checked the same way, $LYNO included. Automated reads of public data, not financial advice.

Feedback from Elysium builders is welcome: tell us what you want checked next.

## 4) Short pitch (one paragraph, for forms or bios)

Lyno Agent is an independent, Elysium-first token intelligence tool and MCP server. It reads Elysium's explorer and RPC to show who deployed a token and what else they launched, whether a stablecoin is the verified one and holding its peg, which copycats are spreading, and what is moving on the chain right now. Everything is read-only and free: a web scanner, 10 MCP tools for AI agents, and open JSON endpoints for apps. www.lynoagent.com

## Versi Bahasa Indonesia (pesan singkat ke tim Elysium)

Halo tim Elysium,

Saya builder di balik Lyno Agent (www.lynoagent.com), alat pengecek token yang fokus ke Elysium. Kami independen, tidak terafiliasi dengan Kinetiq.

Lyno membaca langsung dari explorer dan RPC Elysium: scan token (holder, deployer, kontrol owner, likuiditas, verdict risiko), riwayat deployer (wallet yang meluncurkan ratusan token yang mati langsung ditandai), peg monitor USDC/WHYPE/kHYPE dan deteksi token tiruan, serta signals pasar. Semua tersedia sebagai 10 tool MCP dan endpoint JSON terbuka, gratis, tanpa API key.

Kami ingin minta masukan soal akurasi, konfirmasi alamat aset resmi, dan kalau dirasa berguna, mention ke komunitas Elysium.

Terima kasih sudah membangun Elysium.
