/**
 * discord-selfbot-v13-fix
 *
 * Drop-in fix for discord.js-selfbot-v13's stale client fingerprint that causes
 * token revocations (gateway close 4004). Scrapes Discord's live build number,
 * builds a current Firefox-web identity, and patches the client so your gateway
 * IDENTIFY and REST calls present a coherent, up-to-date fingerprint.
 *
 * Usage:
 *   const { patchClient, ensureBuildNumber } = require("discord-selfbot-v13-fix");
 *   const { Client } = require("discord.js-selfbot-v13");
 *
 *   const client = new Client();
 *   await ensureBuildNumber();   // scrape live build number
 *   patchClient(client);         // apply the fix
 *   client.login(token);
 *
 * @module discord-selfbot-v13-fix
 * @author NullByte Team (https://github.com/KrArjan)
 * @license MIT
 */

const { getBuildNumber, ensureBuildNumber, FIREFOX_UA } = require("./discordBuild");
const {
    getDefaultIdentity,
    resolveIdentity,
    encodeSuperProps,
    buildFirefoxProperties,
    FIREFOX_VERSION,
} = require("./clientIdentity");

/**
 * Patch a discord.js-selfbot-v13 Client instance to use a current, coherent identity
 * instead of the library's stale Electron-desktop default.
 *
 * Call ensureBuildNumber() BEFORE this to have the live build number ready.
 *
 * @param {Client} client - A discord.js-selfbot-v13 Client instance
 * @param {Object} [customIdentity] - Optional custom identity override: { userAgent, superProperties }
 * @returns {Object} The identity that was applied: { source, userAgent, properties, superPropertiesB64 }
 *
 * @example
 * const { Client } = require("discord.js-selfbot-v13");
 * const { patchClient, ensureBuildNumber } = require("discord-selfbot-v13-fix");
 *
 * const client = new Client();
 * await ensureBuildNumber();
 * const identity = patchClient(client);
 * console.log(`Using identity: ${identity.source} (build ${identity.properties?.client_build_number})`);
 * client.login("your-token-here");
 */
function patchClient(client, customIdentity) {
    const identity = resolveIdentity(customIdentity);

    // Patch REST headers — User-Agent + X-Super-Properties
    if (client.options?.http?.headers) {
        client.options.http.headers["User-Agent"] = identity.userAgent;
    }
    if (identity.superPropertiesB64) {
        if (client.options?.http?.headers) {
            client.options.http.headers["X-Super-Properties"] = identity.superPropertiesB64;
        }
    }

    // Patch gateway IDENTIFY properties
    if (client.options?.ws) {
        if (identity.properties) {
            client.options.ws.properties = identity.properties;
        }
    }

    return identity;
}

/**
 * Build the headers object for manual REST requests (fetch/axios/undici).
 * Use this when making direct API calls outside the client library.
 *
 * @param {string} token - The Discord token
 * @param {Object} [customIdentity] - Optional custom identity override
 * @returns {Object} Headers object ready for fetch(): { Authorization, "User-Agent", "X-Super-Properties" }
 *
 * @example
 * const { buildRESTHeaders, ensureBuildNumber } = require("discord-selfbot-v13-fix");
 * await ensureBuildNumber();
 * const headers = buildRESTHeaders("your-token");
 * const res = await fetch("https://discord.com/api/v9/users/@me", { headers });
 */
function buildRESTHeaders(token, customIdentity) {
    const identity = resolveIdentity(customIdentity);
    const headers = {
        "Authorization": token,
        "User-Agent": identity.userAgent,
        "Content-Type": "application/json",
    };
    if (identity.superPropertiesB64) {
        headers["X-Super-Properties"] = identity.superPropertiesB64;
    }
    return headers;
}

/**
 * Get the full IDENTIFY payload properties for a manual gateway connection.
 *
 * @param {string} token - The Discord token
 * @param {Object} [customIdentity] - Optional custom identity override
 * @returns {Object} The `d.properties` object for a gateway IDENTIFY
 */
function buildIdentifyProperties(token, customIdentity) {
    const identity = resolveIdentity(customIdentity);
    return identity.properties || {};
}

module.exports = {
    // Core — the two things you need
    patchClient,
    ensureBuildNumber,

    // For manual REST calls
    buildRESTHeaders,

    // For manual gateway connections
    buildIdentifyProperties,

    // Utilities
    getBuildNumber,
    getDefaultIdentity,
    resolveIdentity,
    encodeSuperProps,
    buildFirefoxProperties,

    // Constants
    FIREFOX_UA,
    FIREFOX_VERSION,
};
