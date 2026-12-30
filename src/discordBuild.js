/**
 * discordBuild.js — fetch Discord's CURRENT web client_build_number at runtime.
 *
 * discord.js-selfbot-v13 ships a FROZEN client_build_number that goes stale the moment Discord
 * pushes a new web build. A stale build number in your gateway IDENTIFY / X-Super-Properties
 * fingerprint is one of the primary reasons Discord flags and revokes selfbot tokens.
 *
 * This module scrapes the live build number from discord.com/app on boot, caches it (refreshes
 * every 6 hours), and exposes it so clientIdentity.js can keep the fingerprint current with
 * zero manual maintenance. If the scrape fails it returns null and the caller falls back to
 * the library default — it never invents a number.
 *
 * @module discordBuild
 * @author NullByte Team (https://github.com/KrArjan)
 * @license MIT
 */

"use strict";

let undiciFetch = null;
try {
    undiciFetch = require("undici").fetch;
} catch (_) {
    undiciFetch = (typeof fetch !== "undefined" ? fetch : null);
}

const FX_UA = "Mozilla/5.0 (Windows NT 10.0; Win64; x64; rv:134.0) Gecko/20100101 Firefox/134.0";

let cachedBuild = null;
let lastFetchedAt = 0;
let inflight = null;

/**
 * Returns the cached build number, or null if not yet scraped.
 * @returns {number|null}
 */
function getBuildNumber() {
    return cachedBuild;
}

/** @private */
async function _scrape() {
    if (!undiciFetch) return null;
    const headers = { "User-Agent": FX_UA, "Accept-Language": "en-US,en;q=0.9" };
    let html;
    try {
        const res = await undiciFetch("https://discord.com/app", { headers, redirect: "follow" });
        if (!res.ok) return null;
        html = await res.text();
    } catch (_) {
        return null;
    }

    // Collect the JS asset URLs the app references, newest/entry chunks last.
    const assets = [];
    const re = /\/assets\/([^"']+?\.js)/g;
    let m;
    while ((m = re.exec(html)) !== null) assets.push(`https://discord.com/assets/${m[1]}`);
    if (!assets.length) return null;

    // The build number lives in one of the entry chunks; check the last few.
    const candidates = assets.slice(-6).reverse();
    const patterns = [
        /build_number["']?\s*[:=]\s*["']?(\d{5,8})/i,
        /buildNumber["']?\s*[:=]\s*["']?(\d{5,8})/i,
    ];
    for (const url of candidates) {
        let js;
        try {
            const r = await undiciFetch(url, { headers });
            if (!r.ok) continue;
            js = await r.text();
        } catch (_) {
            continue;
        }
        for (const p of patterns) {
            const mm = js.match(p);
            if (mm && mm[1]) {
                const n = parseInt(mm[1], 10);
                if (Number.isFinite(n) && n > 100000) return n;
            }
        }
    }
    return null;
}

/**
 * Ensure the build number is known. Returns the number or null.
 * Deduplicates concurrent calls and only re-scrapes after maxAgeMs (default 6h).
 * Never throws.
 *
 * @param {Object} [options]
 * @param {number} [options.maxAgeMs=21600000] Cache duration in ms (default 6 hours)
 * @returns {Promise<number|null>}
 */
async function ensureBuildNumber({ maxAgeMs = 6 * 60 * 60 * 1000 } = {}) {
    const fresh = cachedBuild && (Date.now() - lastFetchedAt) < maxAgeMs;
    if (fresh) return cachedBuild;
    if (inflight) return inflight;
    inflight = (async () => {
        try {
            const n = await _scrape();
            if (n) {
                cachedBuild = n;
                lastFetchedAt = Date.now();
            }
            return cachedBuild;
        } finally {
            inflight = null;
        }
    })();
    return inflight;
}

module.exports = { getBuildNumber, ensureBuildNumber, FIREFOX_UA: FX_UA };
