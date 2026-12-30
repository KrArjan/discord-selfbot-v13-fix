/**
 * clientIdentity.js — single coherent client identity for discord.js-selfbot-v13.
 *
 * Discord flags sessions whose REST calls present a different client fingerprint than the
 * gateway handshake, AND flags sessions whose fingerprint doesn't match where the token was
 * created ("born"). discord.js-selfbot-v13's default fingerprint is an Electron desktop client
 * with a frozen, stale client_build_number — this is the #1 reason tokens get revoked (4004).
 *
 * This module replaces that default with a CURRENT Firefox-web fingerprint (matching UA +
 * X-Super-Properties + gateway IDENTIFY properties), built from the live build number scraped
 * by discordBuild.js. The result is self-healing — no manual updates needed.
 *
 * Resolution order:
 *   1. Custom identity you provide (e.g. captured from your browser) — best, exact match
 *   2. Current Firefox-web identity (live build number from discordBuild.js) — safe default
 *   3. Library's Electron-desktop default — only when live build number is unknown
 *
 * @module clientIdentity
 * @author NullByte Team (https://github.com/KrArjan)
 * @license MIT
 */

const { getBuildNumber } = require("./discordBuild");

// ---- Library (Electron-desktop) default — fallback only ----
const FALLBACK_UA = "Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) discord/1.0.9198 Chrome/134.0.6998.205 Electron/35.3.0 Safari/537.36";

let DISCORD_USER_AGENT = FALLBACK_UA;
let SUPER_PROPERTIES = null;
try {
    const def = require("discord.js-selfbot-v13").Options.createDefault();
    if (def?.http?.headers?.["User-Agent"]) DISCORD_USER_AGENT = def.http.headers["User-Agent"];
    if (def?.ws?.properties) SUPER_PROPERTIES = def.ws.properties;
} catch (_) {}

let SUPER_PROPERTIES_B64 = null;
try {
    if (SUPER_PROPERTIES) {
        const p = {
            os: SUPER_PROPERTIES.os,
            browser: SUPER_PROPERTIES.browser,
            release_channel: SUPER_PROPERTIES.release_channel,
            client_version: SUPER_PROPERTIES.client_version,
            os_version: SUPER_PROPERTIES.os_version,
            os_arch: SUPER_PROPERTIES.os_arch,
            app_arch: SUPER_PROPERTIES.app_arch,
            system_locale: SUPER_PROPERTIES.system_locale,
            browser_user_agent: SUPER_PROPERTIES.browser_user_agent,
            browser_version: SUPER_PROPERTIES.browser_version,
            os_sdk_version: SUPER_PROPERTIES.os_sdk_version,
            client_build_number: SUPER_PROPERTIES.client_build_number,
            native_build_number: SUPER_PROPERTIES.native_build_number,
            client_event_source: null,
        };
        SUPER_PROPERTIES_B64 = Buffer.from(JSON.stringify(p)).toString("base64");
    }
} catch (_) {}

const DEFAULT_IDENTITY = {
    source: "default",
    userAgent: DISCORD_USER_AGENT,
    properties: SUPER_PROPERTIES || null,
    superPropertiesB64: SUPER_PROPERTIES_B64,
};

// ---- Firefox-web identity (primary default) ----
const FIREFOX_VERSION = "134.0";
const FIREFOX_UA = `Mozilla/5.0 (Windows NT 10.0; Win64; x64; rv:${FIREFOX_VERSION}) Gecko/20100101 Firefox/${FIREFOX_VERSION}`;

/**
 * Build Firefox-web X-Super-Properties from a live build number.
 * This is exactly the shape Discord's Firefox web client sends.
 * @param {number} buildNumber
 * @returns {Object}
 */
function buildFirefoxProperties(buildNumber) {
    return {
        os: "Windows",
        browser: "Firefox",
        device: "",
        system_locale: "en-US",
        browser_user_agent: FIREFOX_UA,
        browser_version: FIREFOX_VERSION,
        os_version: "10",
        referrer: "",
        referring_domain: "",
        referrer_current: "",
        referring_domain_current: "",
        release_channel: "stable",
        client_build_number: buildNumber,
        client_event_source: null,
    };
}

/**
 * Base64-encode a super-properties object for the X-Super-Properties header.
 * @param {Object} properties
 * @returns {string|null}
 */
function encodeSuperProps(properties) {
    if (!properties || typeof properties !== "object") return null;
    try {
        return Buffer.from(JSON.stringify(properties)).toString("base64");
    } catch (_) {
        return null;
    }
}

/**
 * Get the current default identity — Firefox-web when the live build number is known,
 * otherwise the library's Electron-desktop default.
 *
 * @returns {{ source: string, userAgent: string, properties: Object|null, superPropertiesB64: string|null }}
 */
function getDefaultIdentity() {
    const build = getBuildNumber();
    if (build) {
        const properties = buildFirefoxProperties(build);
        return {
            source: "firefox-web",
            userAgent: FIREFOX_UA,
            properties,
            superPropertiesB64: encodeSuperProps(properties),
        };
    }
    return DEFAULT_IDENTITY;
}

/**
 * Resolve the identity for a specific account. If a custom identity object is provided, it
 * takes priority. Otherwise falls back to the current Firefox-web default.
 *
 * @param {Object} [customIdentity] Optional custom identity: { userAgent, superProperties }
 * @returns {{ source: string, userAgent: string, properties: Object|null, superPropertiesB64: string|null }}
 */
function resolveIdentity(customIdentity) {
    if (!customIdentity || typeof customIdentity !== "object") {
        return getDefaultIdentity();
    }

    const { userAgent, superProperties, source } = customIdentity;

    if (!userAgent && !superProperties) {
        return getDefaultIdentity();
    }

    const properties = (superProperties && typeof superProperties === "object")
        ? superProperties
        : null;
    const ua = userAgent || properties?.browser_user_agent || FIREFOX_UA;

    if (!properties) {
        const def = getDefaultIdentity();
        return { source: source || "custom", userAgent: ua, properties: def.properties, superPropertiesB64: def.superPropertiesB64 };
    }

    return {
        source: source || "custom",
        userAgent: ua,
        properties,
        superPropertiesB64: encodeSuperProps(properties),
    };
}

module.exports = {
    DISCORD_USER_AGENT,
    SUPER_PROPERTIES,
    SUPER_PROPERTIES_B64,
    DEFAULT_IDENTITY,
    FIREFOX_UA,
    FIREFOX_VERSION,
    getDefaultIdentity,
    resolveIdentity,
    encodeSuperProps,
    buildFirefoxProperties,
};
