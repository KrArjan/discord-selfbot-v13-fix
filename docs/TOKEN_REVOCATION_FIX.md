# Discord Selfbot Token Revocation — The Portable Fix (JS + Python)

> **Read this if:** your selfbot logs in fine, runs for a few minutes or hours, then
> dies with gateway close code **`4004`** and every REST call starts returning **`401`**.
>
> This single document explains *why* it happens and *exactly how to fix it* in both
> **`discord.js-selfbot-v13`** (JavaScript) and **`discord.py-self`** (Python). It is
> written to be self-contained: you should be able to solve your problem from this file
> alone, without reading the rest of the repo.

> ⚠️ **Legality / ToS notice.** Automating a *user* account ("selfbotting") violates
> Discord's Terms of Service and can get your account terminated regardless of how good
> your fingerprint is. This document is educational — it explains an anti-abuse mechanism
> and how existing open-source libraries already account for it. For anything
> user-facing, use a real **bot token** and the official API. Use this at your own risk.

---

## Table of Contents

1. [TL;DR — the one idea](#1-tldr--the-one-idea)
2. [What actually revokes your token](#2-what-actually-revokes-your-token)
3. [The 4 rules of a surviving session](#3-the-4-rules-of-a-surviving-session)
4. [Fix it in JavaScript (`discord.js-selfbot-v13`)](#4-fix-it-in-javascript-discordjs-selfbot-v13)
5. [Fix it in Python (`discord.py-self`)](#5-fix-it-in-python-discordpy-self)
6. [Language-agnostic recipe (any library / raw HTTP)](#6-language-agnostic-recipe-any-library--raw-http)
7. [Verification checklist](#7-verification-checklist)
8. [FAQ](#8-faq)

---

## 1. TL;DR — the one idea

Discord decides whether a session is "the real client" by comparing a **client
fingerprint** against what it expects. Your selfbot dies when that fingerprint is
**stale**, **incoherent**, or **doesn't match where the token was born**.

The fix, in every language, is the same three moves:

1. **Use Discord's *current* `client_build_number`** (scraped live — never hardcoded).
2. **Present *one* coherent browser identity** — the same User-Agent + `X-Super-Properties`
   on REST *and* the same properties in the gateway `IDENTIFY`.
3. **Keep it consistent per token** — one token → one identity → one IP/proxy.

Everything below is just how to apply those three moves in your stack.

---

## 2. What actually revokes your token

When you open Discord in a browser, Discord fingerprints that session:

```
User-Agent:         Mozilla/5.0 (Windows NT 10.0; Win64; x64; rv:134.0) Gecko/20100101 Firefox/134.0
X-Super-Properties: base64({
  "os": "Windows",
  "browser": "Firefox",
  "browser_version": "134.0",
  "client_build_number": 698700,   ← the web app's CURRENT build
  "release_channel": "stable",
  ...
})
```

That exact fingerprint is attached to:

- **every REST call** — as the `User-Agent` and `X-Super-Properties` headers, and
- **the gateway `IDENTIFY` handshake** — as the `d.properties` object.

Discord expects these to be **coherent** (REST matches gateway) and **plausible**
(a real, current client — and ideally the same kind of client the token was created in).

### Why unmaintained selfbot libraries fail

An old or frozen library ships a **hardcoded** fingerprint — typically an Electron
desktop client with a `client_build_number` captured months or years ago:

```
User-Agent:         Mozilla/5.0 ... discord/1.0.9198 ... Electron/35.3.0 ...
X-Super-Properties: base64({ "browser": "Discord Client", "client_build_number": 455964, ... })
```

Three independent red flags, any one of which can get the token flagged:

| Flag | Why it's suspicious |
|------|---------------------|
| **Stale build number** | `455964` while Discord's live build is `698700+` → "client months out of date" |
| **Wrong / frozen browser** | Token created in Firefox/Chrome, now talking as "Discord Client" → origin mismatch |
| **REST ≠ Gateway** | Patch one but not the other and the two halves of the session disagree → incoherent |

### The kill chain

```
1. Token is born in a browser (Firefox/Chrome).
2. Library connects with a stale Electron fingerprint + old build number.
3. Discord's anti-abuse system sees an impossible/outdated client.
4. Gateway sends close code 4004  → token revoked.
5. Every REST call now returns 401 — on every IP, every proxy. The token is dead.
```

> **Revocation is permanent.** Once a token is `4004`'d, no fix revives it. Everything
> here is **preventative**: it keeps *healthy* tokens from being killed. A dead token
> must be replaced.

---

## 3. The 4 rules of a surviving session

These are library-independent. If you only remember four things:

1. **Live build number.** Scrape `client_build_number` at startup; never hardcode it.
   Refresh it periodically (every few hours) for long-running processes.
2. **Coherence.** The identity sent on REST must equal the identity sent on the gateway.
3. **Plausibility.** Use a current, real browser profile (UA + super-properties that
   actually go together). A current Firefox/Chrome web identity is vastly safer than a
   stale desktop one.
4. **Consistency.** One token uses one identity and one IP/proxy. Don't rotate proxies
   per-request, and stagger reconnects so many accounts don't re-`IDENTIFY` at once.

---

## 4. Fix it in JavaScript (`discord.js-selfbot-v13`)

`discord.js-selfbot-v13` is **deprecated and unmaintained**, so its fingerprint is
frozen — it will never update its build number on its own. You have to supply a current,
coherent identity yourself. That is exactly what the module in this repo does.

### 4.1 Install

```bash
npm install undici
# plus the library you're fixing:
npm install discord.js-selfbot-v13
```

`undici` is only needed to fetch the live build number (Node's global `fetch` works too
on Node 18+).

### 4.2 The fix, in two lines

```js
const { Client } = require("discord.js-selfbot-v13");
const { patchClient, ensureBuildNumber } = require("discord-selfbot-v13-fix");
// (or require the files from ./src directly — see 4.4)

(async () => {
    await ensureBuildNumber();          // 1. scrape Discord's LIVE build number
    const client = new Client({ checkUpdate: false });
    patchClient(client);                // 2. apply a coherent, current identity to REST + gateway

    client.on("ready", () => console.log(`Logged in as ${client.user.tag}`));
    client.login("YOUR_TOKEN");
})();
```

`ensureBuildNumber()` **must** run before `patchClient()` — the patch needs the scraped
build number to build the fingerprint. If scraping fails it falls back to the library
default (no worse than before).

### 4.3 What `patchClient()` does under the hood

It overwrites the three places the fingerprint lives so REST and gateway agree:

```js
// REST headers
client.options.http.headers["User-Agent"]        = identity.userAgent;
client.options.http.headers["X-Super-Properties"] = identity.superPropertiesB64;
// Gateway IDENTIFY
client.options.ws.properties                      = identity.properties;
```

`identity.properties` is a current Firefox-web super-properties object carrying the live
`client_build_number`. Because both halves are set from the *same* object, the session is
coherent.

### 4.4 No-package / copy-paste version

You don't need to publish or install this as a package. Copy `src/discordBuild.js` and
`src/clientIdentity.js` into your project and build the headers yourself:

```js
const { ensureBuildNumber } = require("./discordBuild");
const { getDefaultIdentity } = require("./clientIdentity");

await ensureBuildNumber();
const id = getDefaultIdentity();   // { userAgent, properties, superPropertiesB64, source }
```

### 4.5 Manual REST / manual gateway (no `Client`)

```js
const { buildRESTHeaders, buildIdentifyProperties, ensureBuildNumber } =
    require("discord-selfbot-v13-fix");

await ensureBuildNumber();

// REST:
const headers = buildRESTHeaders("YOUR_TOKEN");
const res = await fetch("https://discord.com/api/v9/users/@me", { headers });

// Gateway IDENTIFY payload:
const identify = {
    op: 2,
    d: {
        token: "YOUR_TOKEN",
        capabilities: 16381,
        properties: buildIdentifyProperties("YOUR_TOKEN"), // same identity as REST
        presence: { status: "online", since: 0, activities: [], afk: false },
    },
};
```

### 4.6 Long-running bots — refresh the build number

```js
// Re-scrape every 4 hours so you track Discord's deploys.
setInterval(() => ensureBuildNumber({ maxAgeMs: 0 }), 4 * 60 * 60 * 1000);
```

---

## 5. Fix it in Python (`discord.py-self`)

Good news: **modern `discord.py-self` (v2.2+) already does the right thing for you.**
It ships a `HeadersContext` that:

- scrapes the live `client_build_number` from `discord.com/login`
  (`HeadersContext.scrape_client_build_number`),
- pulls a full, coherent web profile from an info API,
- sends the **same** `super_properties` on REST (`X-Super-Properties`) and on the gateway
  (`gateway_properties`), and
- even adopts a matching **TLS fingerprint** via `curl_cffi` impersonation.

So the "fix" in Python has two cases.

### 5.1 Case A — you're on a recent `discord.py-self` (recommended)

**Just keep the library up to date and let it use its defaults.** Do not hardcode or
override the fingerprint — the library already keeps it current.

```bash
pip install -U "discord.py-self"
```

```python
import discord

client = discord.Client()

@client.event
async def on_ready():
    print(f"Logged in as {client.user} ({client.user.id})")

client.run("YOUR_TOKEN")
```

If you were previously pinned to an old version or had copied an old hardcoded
super-properties dict into your code, **remove that override** — a stale hardcoded dict
is the Python equivalent of the JS frozen-fingerprint bug.

#### Optionally pick the client profile

`Client.headers_context()` is the single hook the library calls once at startup. Override
it only if you need a specific profile (e.g. desktop). Building one *from scratch* is
discouraged by the library because a hand-rolled profile is easy to get wrong:

```python
import aiohttp
import discord

class MyClient(discord.Client):
    async def headers_context(self):
        async with aiohttp.ClientSession() as session:
            # Current, coherent web profile (default). Or .desktop(session) for the desktop client.
            return await discord.HeadersContext.default(session)

client = MyClient()
client.run("YOUR_TOKEN")
```

### 5.2 Case B — you're on an old fork, Discord-S.C.U.M, or hand-rolled aiohttp

If your library **doesn't** scrape the build number (symptom: a hardcoded
`client_build_number` / super-properties somewhere in its source, or your own raw
`aiohttp`/`requests` gateway code), you must replicate the three moves yourself.

Drop-in, dependency-light helper (standard library + `aiohttp`):

```python
import asyncio
import base64
import json
import re
import aiohttp

_FX_VERSION = "134.0"
_FX_UA = (
    f"Mozilla/5.0 (Windows NT 10.0; Win64; x64; rv:{_FX_VERSION}) "
    f"Gecko/20100101 Firefox/{_FX_VERSION}"
)
_BUILD_RE = re.compile(r'build_number["\']?\s*[:=]\s*["\']?(\d{5,8})')

_cache = {"build": None}

async def scrape_build_number(session: aiohttp.ClientSession) -> int | None:
    """Scrape Discord's current web client_build_number. Returns None on failure."""
    headers = {"User-Agent": _FX_UA, "Accept-Language": "en-US,en;q=0.9"}
    try:
        async with session.get("https://discord.com/login", headers=headers) as r:
            html = await r.text()
    except Exception:
        return None
    # The build number sits in one of the app's JS chunks; the login page global env
    # also carries it on most deploys.
    m = _BUILD_RE.search(html)
    if m:
        return int(m.group(1))
    # Fallback: walk the referenced asset chunks (entry chunks last).
    assets = re.findall(r"/assets/([^\"']+?\.js)", html)
    for name in reversed(assets[-6:]):
        try:
            async with session.get(f"https://discord.com/assets/{name}", headers=headers) as r:
                js = await r.text()
        except Exception:
            continue
        m = _BUILD_RE.search(js) or re.search(r'buildNumber["\']?\s*[:=]\s*["\']?(\d{5,8})', js)
        if m:
            return int(m.group(1))
    return None

def firefox_super_properties(build_number: int) -> dict:
    """The exact shape Discord's Firefox web client sends. No per-session fields."""
    return {
        "os": "Windows",
        "browser": "Firefox",
        "device": "",
        "system_locale": "en-US",
        "browser_user_agent": _FX_UA,
        "browser_version": _FX_VERSION,
        "os_version": "10",
        "referrer": "",
        "referring_domain": "",
        "referrer_current": "",
        "referring_domain_current": "",
        "release_channel": "stable",
        "client_build_number": build_number,
        "client_event_source": None,
    }

def encode_super_properties(props: dict) -> str:
    return base64.b64encode(json.dumps(props).encode()).decode()

async def build_identity() -> dict:
    """Call once at startup. Returns a coherent REST+gateway identity."""
    async with aiohttp.ClientSession() as session:
        build = _cache["build"] or await scrape_build_number(session)
    if not build:
        raise RuntimeError("Could not scrape build number — refusing to send a stale fingerprint.")
    _cache["build"] = build
    props = firefox_super_properties(build)
    return {
        "user_agent": _FX_UA,
        "super_properties": props,                       # gateway IDENTIFY d.properties
        "encoded_super_properties": encode_super_properties(props),  # REST X-Super-Properties
        "build_number": build,
    }
```

**Apply it to whatever client you have.** The attribute names differ by fork, but the
targets are always the same three:

```python
identity = await build_identity()

# 1. REST — the HTTP layer of your library (discord.py-self names shown):
client.http.user_agent               = identity["user_agent"]
client.http.super_properties         = identity["super_properties"]
client.http.encoded_super_properties = identity["encoded_super_properties"]

# 2. Gateway IDENTIFY — make the d.properties you send equal identity["super_properties"].
#    In raw code that's the IDENTIFY payload:
identify = {
    "op": 2,
    "d": {
        "token": "YOUR_TOKEN",
        "capabilities": 16381,
        "properties": identity["super_properties"],   # SAME object as REST
        "presence": {"status": "online", "since": 0, "activities": [], "afk": False},
    },
}
```

> Exact attribute names vary between forks. If `client.http.encoded_super_properties`
> doesn't exist, search your library's `http.py` for `super_properties` / `X-Super-Properties`
> and set whatever it reads from. The rule never changes: **REST and gateway must send the
> same current properties.**

### 5.3 Raw REST example (any Python, no library)

```python
import aiohttp

identity = await build_identity()
headers = {
    "Authorization": "YOUR_TOKEN",
    "User-Agent": identity["user_agent"],
    "X-Super-Properties": identity["encoded_super_properties"],
    "Content-Type": "application/json",
}
async with aiohttp.ClientSession() as s:
    async with s.get("https://discord.com/api/v9/users/@me", headers=headers) as r:
        print(await r.json())
```

---

## 6. Language-agnostic recipe (any library / raw HTTP)

If you're in Go, Rust, C#, or any other stack, the fix is identical in shape:

1. **GET `https://discord.com/login`** (or `/app`) with a current Firefox/Chrome
   `User-Agent`. Regex the HTML / referenced `/assets/*.js` entry chunks for
   `build_number`/`buildNumber` → a 6–8 digit integer. Cache it; refresh every few hours.
2. **Build one super-properties object** for a current browser (see the Firefox shape in
   §5.2). Keep it free of per-session fields (`client_launch_id`, `launch_signature`) if
   you reuse it across accounts.
3. **Send it everywhere, identically:**
   - REST → header `X-Super-Properties: base64(json(props))`, plus matching `User-Agent`.
   - Gateway → `IDENTIFY.d.properties = props` (the raw object, not base64).
4. **Pin one IP/proxy per token** and stagger reconnects.

That's the whole mechanism. Libraries just wrap it.

---

## 7. Verification checklist

Before you blame the fix, confirm all of these:

- [ ] Build number is **live-scraped**, not hardcoded (log it at startup and compare to
      the number on `discord.com` → DevTools → any request's `X-Super-Properties`).
- [ ] The **REST** `X-Super-Properties` decodes to the **same** object you send in the
      gateway `IDENTIFY`.
- [ ] `User-Agent` on REST matches `browser_user_agent` inside your super-properties.
- [ ] One token ↔ one proxy/IP (no per-request rotation).
- [ ] Reconnects are staggered, not a thundering herd.
- [ ] The token itself is **not already revoked** (test with a freshly generated one).

**JS:** `node examples/verify.js` scrapes the live build and prints the exact identity it
would send — no token required.

**Python (recent discord.py-self):** enable logging and look for the startup line
`Found user agent "…", build number N.` — if `N` is a large, current number, you're good.

---

## 8. FAQ

**Q: Will this bring back a token that already got `4004`'d?**
No. Revocation is permanent. This is preventative only — generate a new token.

**Q: Still getting `4004` with the fix applied.**
Walk §7 top to bottom. The usual culprits: build number wasn't scraped *before* the
identity was built; REST and gateway disagree; rotating proxies; or the token was already
dead.

**Q: My token was born in Chrome — is a Firefox identity safe?**
A *current, coherent* identity matters far more than matching the exact origin browser.
Current Firefox ≫ stale Electron. If you captured your real browser's UA +
super-properties at token creation, pass those as a custom identity for the closest match.

**Q: Why does JS need this repo but Python (discord.py-self) doesn't?**
Because `discord.js-selfbot-v13` is unmaintained and its fingerprint is frozen, while
modern `discord.py-self` scrapes and refreshes the fingerprint itself. On an *old* Python
fork, you have the same frozen-fingerprint problem and need §5.2.

**Q: The scraper broke after a Discord deploy.**
The build number moves between JS chunks occasionally. Update the regex/patterns. Both
implementations fall back safely (JS → library default; Python §5.2 → raises rather than
sending a stale number) instead of guessing.

---

*This document is part of [discord-selfbot-v13-fix](https://github.com/KrArjan/discord-selfbot-v13-fix).
MIT licensed. Educational use — respect Discord's Terms of Service.*
