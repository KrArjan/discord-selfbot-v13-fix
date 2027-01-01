# discord-selfbot-v13-fix

**The fix for `discord.js-selfbot-v13` token revocations.**

If your selfbot tokens keep dying — logging in works for a few minutes/hours then you get a `4004` gateway close or `401` on REST — this is why, and this is the fix.

`discord.js-selfbot-v13` is deprecated and unmaintained. Its client fingerprint is **frozen** at the version it shipped with: a stale `client_build_number`, an Electron-desktop `User-Agent`, and `X-Super-Properties` that haven't been updated in years. Discord compares this fingerprint against the token's origin — and when they don't match, the token is revoked.

This module fixes that by:
1. **Scraping Discord's live `client_build_number`** at boot (auto-refreshes every 6h)
2. **Building a current Firefox-web fingerprint** (UA + X-Super-Properties + gateway IDENTIFY)
3. **Patching the client** so gateway and REST present the same, up-to-date identity

Two lines of code. Tokens stop dying.

> 📖 **Using Python (`discord.py-self`) or another stack?** The problem and the fix are
> the same everywhere. Read the portable, language-agnostic guide:
> **[docs/TOKEN_REVOCATION_FIX.md](docs/TOKEN_REVOCATION_FIX.md)** — it covers JavaScript
> *and* Python with copy-paste implementations for each.

---

## Table of Contents

- [The Problem (Technical Deep Dive)](#the-problem)
- [The Fix](#the-fix)
- [Installation](#installation)
- [Quick Start](#quick-start)
- [API Reference](#api-reference)
- [Advanced Usage](#advanced-usage)
- [FAQ](#faq)
- [How It Works Internally](#how-it-works-internally)

---

## The Problem

### Why tokens get revoked — the full picture

When you log into Discord in a browser, Discord records a **client fingerprint** for that session:

```
User-Agent:        Mozilla/5.0 ... Firefox/134.0
X-Super-Properties: {
  "browser": "Firefox",
  "browser_version": "134.0",
  "client_build_number": 698700,  ← the web app's current build
  "os": "Windows",
  ...
}
```

This fingerprint is sent with:
- **Every REST API call** (as headers)
- **The gateway IDENTIFY handshake** (as the `d.properties` object)

Discord expects these to be **coherent** (REST matches gateway) and **consistent with where the token was born** (the browser/client it was created in).

### What discord.js-selfbot-v13 sends instead

The library's default fingerprint is an **Electron desktop client**:

```
User-Agent:        Mozilla/5.0 ... discord/1.0.9198 ... Electron/35.3.0
X-Super-Properties: {
  "browser": "Discord Client",
  "client_build_number": 455964,  ← FROZEN, months/years behind
  ...
}
```

**Three problems at once:**

| Problem | Why it kills your token |
|---------|------------------------|
| Wrong browser | Token born in Firefox/Chrome, now talking from "Discord Client" → identity mismatch |
| Stale build number | `455964` when Discord's live build is `698700+` → flagged as outdated/suspicious client |
| REST ≠ Gateway | If you patch one but not the other, the two halves of your session disagree → flagged |

Each of these alone can trigger revocation. Together, it's a matter of time — sometimes minutes.

### The kill chain

```
1. Your token was born in a browser (Firefox/Chrome)
2. discord.js-selfbot-v13 connects with Electron fingerprint + stale build
3. Discord sees: "This token was created in Firefox, but it's now talking from
   an Electron client with a build number from 6 months ago"
4. Gateway close code 4004 → token revoked
5. All REST calls return 401 (token is dead across all IPs/proxies)
```

> **Important:** Once a token is revoked, it's dead. No fix can revive it. This fix is **preventative** — it stops healthy tokens from being killed.

---

## The Fix

This module replaces the stale Electron fingerprint with a **current Firefox-web identity** that:

- Uses Discord's **live `client_build_number`** (scraped from `discord.com/app`, refreshed every 6h)
- Presents a **Firefox User-Agent** matching the `X-Super-Properties`
- Applies the **same identity to both gateway IDENTIFY and REST calls**
- Carries **no per-session fields** (`client_launch_id`, `launch_signature`), so it's safe to share across multiple accounts
- **Self-heals** — when Discord pushes a new build, it picks it up automatically

### Before vs After

```
BEFORE (library default):
  Gateway IDENTIFY → { browser: "Discord Client", build: 455964 }
  REST headers     → User-Agent: ...Electron/35.3.0, X-Super-Properties: { build: 455964 }
  Result: 4004 → token dead

AFTER (this fix):
  Gateway IDENTIFY → { browser: "Firefox", build: 698700 }
  REST headers     → User-Agent: ...Firefox/134.0, X-Super-Properties: { build: 698700 }
  Result: Token survives ✓
```

---

## Installation

```bash
# Clone
git clone https://github.com/KrArjan/discord-selfbot-v13-fix.git

# Or copy just the src/ folder into your project

# Install dependencies
npm install undici
```

You need:
- **Node.js 16+**
- **`undici`** (for fetching the build number)
- **`discord.js-selfbot-v13`** (the library you're fixing — optional, only needed if using `patchClient()`)

---

## Quick Start

### Method 1: Patch the Client (Easiest)

```js
const { Client } = require("discord.js-selfbot-v13");
const { patchClient, ensureBuildNumber } = require("discord-selfbot-v13-fix");

(async () => {
    // Scrape Discord's current build number
    await ensureBuildNumber();

    // Create and patch the client
    const client = new Client({ checkUpdate: false });
    patchClient(client);

    client.on("ready", () => {
        console.log(`Logged in as ${client.user.tag}`);
    });

    client.login("your-token-here");
})();
```

### Method 2: Manual REST Calls

```js
const { buildRESTHeaders, ensureBuildNumber } = require("discord-selfbot-v13-fix");

(async () => {
    await ensureBuildNumber();

    const headers = buildRESTHeaders("your-token-here");
    const res = await fetch("https://discord.com/api/v9/users/@me", { headers });
    const user = await res.json();
    console.log(`Authenticated as: ${user.username}`);
})();
```

### Method 3: Copy-Paste (No Package)

If you don't want a dependency, just copy `src/discordBuild.js` and `src/clientIdentity.js` into your project and require them directly.

---

## API Reference

### `ensureBuildNumber(options?)`

Scrape and cache Discord's current web `client_build_number`. Call this **once at startup** before patching any client or building headers.

```js
const build = await ensureBuildNumber();
// build = 698700 (or null if scraping failed)
```

| Option | Type | Default | Description |
|--------|------|---------|-------------|
| `maxAgeMs` | `number` | `21600000` (6h) | Re-scrape after this many ms |

Returns the build number or `null`. Never throws.

### `patchClient(client, customIdentity?)`

Patch a `discord.js-selfbot-v13` Client instance to use the fixed identity.

```js
const identity = patchClient(client);
// identity.source = "firefox-web"
// identity.properties.client_build_number = 698700
```

Returns the identity object that was applied.

### `buildRESTHeaders(token, customIdentity?)`

Build a complete headers object for manual REST API calls.

```js
const headers = buildRESTHeaders(token);
// { Authorization, "User-Agent", "X-Super-Properties", "Content-Type" }
```

### `buildIdentifyProperties(token, customIdentity?)`

Get the `d.properties` object for a manual gateway IDENTIFY.

### `getDefaultIdentity()`

Get the current default identity object (Firefox-web if build is known, else library default).

### `resolveIdentity(customIdentity?)`

Resolve an identity from a custom override or the default.

### `getBuildNumber()`

Get the cached build number synchronously (null if not yet scraped).

---

## Advanced Usage

### Custom Identity (Captured from Your Browser)

If you captured your browser's exact fingerprint, you can pass it through:

```js
const myIdentity = {
    userAgent: "Mozilla/5.0 ... your actual UA ...",
    superProperties: {
        os: "Windows",
        browser: "Chrome",
        browser_version: "131.0.0.0",
        client_build_number: 698700,
        // ... full properties object
    }
};

patchClient(client, myIdentity);
// or
const headers = buildRESTHeaders(token, myIdentity);
```

### Proxy + Identity Pinning

For multi-account setups, each account should use **one consistent proxy**. Rotating proxies per-request is an IP inconsistency that Discord flags independently of the fingerprint.

```js
const { ProxyAgent } = require("undici");

const agent = new ProxyAgent("http://user:pass@proxy:port");
const headers = buildRESTHeaders(token);

const res = await fetch("https://discord.com/api/v9/users/@me", {
    headers,
    dispatcher: agent,
});
```

> **Rule of thumb:** One token → one proxy → one identity. Consistency is what keeps tokens alive.

### Refreshing the Build Number

The build number is cached for 6 hours by default. For long-running bots:

```js
// Refresh every 4 hours
setInterval(() => ensureBuildNumber({ maxAgeMs: 0 }), 4 * 60 * 60 * 1000);
```

---

## FAQ

### Q: Will this fix my already-dead tokens?

**No.** Once Discord revokes a token (4004), it's permanently dead. This fix is **preventative** — it stops working tokens from being revoked. You need to generate new tokens.

### Q: I'm getting 4004 even with this fix?

Check:
1. Did you call `ensureBuildNumber()` **before** `patchClient()`? The build must be scraped first.
2. Is the token already revoked? Test with a fresh token.
3. Are you rotating proxies? Pin one proxy per token.
4. Are you mass-reconnecting? Many accounts re-IDENTIFYing at once is itself a flag trigger. Stagger connections.

### Q: Can I use this without discord.js-selfbot-v13?

**Yes.** Use `buildRESTHeaders()` for direct REST calls and `buildIdentifyProperties()` for manual gateway connections. The library is a peer dependency, not required.

### Q: What if Discord changes their page and the scraper breaks?

It falls back to the library default (same as before this fix — no worse). The scraper checks the last 6 JS chunks for `build_number`/`buildNumber` patterns, which has been stable across Discord's deploys. If it does break, open an issue and we'll update the patterns.

### Q: Is the Firefox identity safe for tokens born in Chrome?

The browser in `X-Super-Properties` matters less than the **build number being current** and the **REST/gateway fingerprints being coherent**. A current Firefox identity is vastly safer than a stale Electron one, regardless of the token's origin browser. That said, if you have the exact browser identity from token creation, pass it as a custom identity for the best match.

### Q: Does this work with other selfbot libraries?

The `buildRESTHeaders()` and `buildIdentifyProperties()` functions are library-agnostic. You can use them with any Discord client that lets you set headers and gateway properties.

---

## How It Works Internally

### Build Number Scraper (`discordBuild.js`)

```
1. Fetch https://discord.com/app with a Firefox UA
2. Parse the HTML for /assets/*.js script URLs
3. Fetch the last 6 JS chunks (entry points)
4. Regex for: build_number = 698700 or buildNumber: "698700"
5. Cache the number; re-scrape after 6 hours
```

### Identity Builder (`clientIdentity.js`)

```
1. If custom identity provided → use it (exact browser match)
2. If live build number known → build Firefox-web fingerprint:
   - UA: Mozilla/5.0 (Windows NT 10.0; Win64; x64; rv:134.0) Gecko/20100101 Firefox/134.0
   - X-Super-Properties: { browser: "Firefox", client_build_number: <live>, ... }
3. If build unknown → fall back to library's Electron default (no worse than before)
```

### Client Patcher (`index.js`)

```
1. Resolve the identity (custom → firefox-web → library default)
2. Overwrite client.options.http.headers["User-Agent"]
3. Overwrite client.options.http.headers["X-Super-Properties"]
4. Overwrite client.options.ws.properties (gateway IDENTIFY)
5. Now REST and gateway present the SAME, CURRENT fingerprint
```

---

## Verification

Run the built-in verification script (no token needed):

```bash
node examples/verify.js
```

This scrapes the live build number and shows you exactly what identity would be sent.

---

## License

MIT — use it however you want. If this saved your tokens, star the repo.

---

## Credits

Built by [KrArjan](https://github.com/KrArjan) as part of the [NullByte](https://github.com/KrArjan/NullByte-Revamped-AIO) project.

The discord.js-selfbot-v13 community needed this fix since the library went unmaintained. This is it.
