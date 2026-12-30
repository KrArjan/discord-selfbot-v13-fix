/**
 * Basic usage — patch a discord.js-selfbot-v13 client so tokens stop dying.
 *
 * Before this fix:  Library sends stale Electron fingerprint → Discord sees mismatch → 4004 → token dead
 * After this fix:   Live Firefox-web fingerprint → Discord sees consistent client → token survives
 */

const { Client } = require("discord.js-selfbot-v13");
const { patchClient, ensureBuildNumber, getBuildNumber } = require("../src/index");

const TOKEN = process.env.DISCORD_TOKEN || "your-token-here";

(async () => {
    // Step 1: Scrape Discord's current build number (cached for 6h, auto-refreshes)
    const buildNumber = await ensureBuildNumber();
    if (buildNumber) {
        console.log(`✓ Live build number: ${buildNumber}`);
    } else {
        console.log("⚠ Could not scrape build number — falling back to library default");
    }

    // Step 2: Create the client and patch it
    const client = new Client({ checkUpdate: false });
    const identity = patchClient(client);
    console.log(`✓ Identity applied: ${identity.source} (build ${identity.properties?.client_build_number || "default"})`);

    // Step 3: Login as usual
    client.on("ready", () => {
        console.log(`✓ Logged in as ${client.user.tag}`);
        console.log(`  Source: ${identity.source}`);
        console.log(`  UA: ${identity.userAgent.substring(0, 60)}...`);
        console.log(`  Build: ${identity.properties?.client_build_number}`);
    });

    client.on("error", (err) => {
        console.error("Client error:", err.message);
    });

    client.login(TOKEN);
})();
