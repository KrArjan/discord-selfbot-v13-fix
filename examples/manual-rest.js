/**
 * Manual REST usage — make direct API calls with the correct identity headers.
 *
 * Use this when you're NOT using the discord.js-selfbot-v13 Client object,
 * e.g. with fetch/axios/undici directly.
 */

const { buildRESTHeaders, ensureBuildNumber } = require("../src/index");

const TOKEN = process.env.DISCORD_TOKEN || "your-token-here";

(async () => {
    // Scrape the live build number first
    await ensureBuildNumber();

    // Build headers with correct identity
    const headers = buildRESTHeaders(TOKEN);
    console.log("Headers that will be sent:");
    console.log("  User-Agent:", headers["User-Agent"]);
    console.log("  X-Super-Properties:", headers["X-Super-Properties"]?.substring(0, 40) + "...");

    // Make a request
    const res = await fetch("https://discord.com/api/v9/users/@me", { headers });
    if (res.ok) {
        const user = await res.json();
        console.log(`\n✓ Authenticated as: ${user.username}#${user.discriminator}`);
    } else {
        console.log(`\n✗ Failed: ${res.status} ${res.statusText}`);
    }
})();
