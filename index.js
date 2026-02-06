/**
 * BMKG Lightning Realtime API
 * Source: https://www.bmkg.go.id/geofisika-potensial/petir-realtime
 */

const express = require("express");
const cheerio = require("cheerio");
const cron = require("node-cron");

const app = express();
const PORT = 3000;

const URL = "https://www.bmkg.go.id/geofisika-potensial/petir-realtime";

// =========================
// IN-MEMORY CACHE
// =========================
let lightningCache = null;
let lastFetch = null;

// helper resolve index → value
function resolve(nuxt, v) {
  return typeof v === "number" ? nuxt[v] : v;
}

/**
 * Fetch & parse lightning data from BMKG
 */
async function fetchLightning() {
  const res = await fetch(URL, {
    headers: {
      "User-Agent":
        "Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/121.0.0.0 Safari/537.36",
      "Accept-Language": "id-ID,id;q=0.9,en-US;q=0.8"
    }
  });

  const html = await res.text();
  const $ = cheerio.load(html);

  const raw = $("#__NUXT_DATA__").html();
  if (!raw) throw new Error("__NUXT_DATA__ tidak ditemukan");

  const nuxt = JSON.parse(raw);

  // cari blok lightning
  let lightningIdx = null;
  for (const node of nuxt) {
    if (node && typeof node === "object" && node.lightning !== undefined) {
      lightningIdx = node.lightning;
      break;
    }
  }

  if (lightningIdx === null) {
    throw new Error("lightning block tidak ditemukan");
  }

  const lightning = resolve(nuxt, lightningIdx);
  const dataIndexes = resolve(nuxt, lightning.data);

  function parseStrike(idx) {
    const obj = resolve(nuxt, idx);
    if (!obj || typeof obj !== "object") return null;

    const lat = parseFloat(resolve(nuxt, obj.latitude));
    const lon = parseFloat(resolve(nuxt, obj.longitude));

    if (isNaN(lat) || isNaN(lon)) return null;

    return {
      type: "Feature",
      geometry: {
        type: "Point",
        coordinates: [lon, lat]
      },
      properties: {
        id: resolve(nuxt, obj.id),
        time: resolve(nuxt, obj.time),
        tanggal: resolve(nuxt, obj.tanggal),
        current: resolve(nuxt, obj.current),
        polarity: resolve(nuxt, obj.polarity),
        strikeType: resolve(nuxt, obj.striketype)
      }
    };
  }

  const features = dataIndexes
    .map(parseStrike)
    .filter(Boolean);

  return {
    type: "FeatureCollection",
    metadata: {
      source: "BMKG",
      periode: resolve(nuxt, lightning.periode),
      total: features.length,
      generated_at: new Date().toISOString()
    },
    features
  };
}

// =========================
// CRON JOB (EVERY 1 MINUTE)
// =========================
cron.schedule("* * * * *", async () => {
  try {
    console.log("⏱️ Fetching lightning data from BMKG...");
    lightningCache = await fetchLightning();
    lastFetch = new Date();
    console.log(
      `✅ Updated: ${lightningCache.metadata.total} strikes`
    );
  } catch (err) {
    console.error("❌ Cron fetch error:", err.message);
  }
});

// initial fetch saat server start
(async () => {
  try {
    lightningCache = await fetchLightning();
    lastFetch = new Date();
    console.log("🚀 Initial lightning data loaded");
  } catch (err) {
    console.error("❌ Initial fetch failed:", err.message);
  }
})();

// =========================
// ENDPOINTS
// =========================

// Health check
app.get("/health", (req, res) => {
  res.json({
    status: "ok",
    service: "bmkg-lightning-api",
    uptime: process.uptime(),
    last_fetch: lastFetch,
    timestamp: new Date().toISOString()
  });
});

// Lightning GeoJSON API (pakai cache)
app.get("/lightning", (req, res) => {
  if (!lightningCache) {
    return res.status(503).json({
      error: true,
      message: "Data belum tersedia"
    });
  }

  res.json(lightningCache);
});

// Start server
app.listen(PORT, () => {
  console.log(`⚡ BMKG Lightning API running on http://localhost:${PORT}`);
});
