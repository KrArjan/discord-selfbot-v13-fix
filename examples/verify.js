/**
 * Verification script — test that the build scraper works without needing a token.
 * Run: node examples/verify.js
 */

const { ensureBuildNumber, getDefaultIdentity } = require("../src/index");

(async () => {
    console.log("discord-selfbot-v13-fix verification\n");

    console.log("1. Scraping Discord's live build number...");
    const build = await ensureBuildNumber();

    if (build) {
        console.log(`   ✓ Build number: ${build}\n`);
    } else {
        console.log("   ✗ Could not scrape (network issue or Discord changed their page)\n");
        process.exit(1);
    }

    console.log("2. Generated identity:");
    const identity = getDefaultIdentity();
    console.log(`   Source: ${identity.source}`);
    console.log(`   UA: ${identity.userAgent}`);
    console.log(`   Browser: ${identity.properties?.browser}`);
    console.log(`   Build: ${identity.properties?.client_build_number}`);
    console.log(`   X-Super-Properties: ${identity.superPropertiesB64?.substring(0, 50)}...`);

    console.log("\n3. Decoded X-Super-Properties:");
    const decoded = JSON.parse(Buffer.from(identity.superPropertiesB64, "base64").toString());
    console.log(JSON.stringify(decoded, null, 2));

    console.log("\n✓ Everything works. This identity will be used for gateway + REST calls.");
})();
