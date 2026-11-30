// Optional proxy for the live 08MH002 gauge card.
// The viewer calls ECCC GeoMet directly (it sends CORS headers). Use this only if GeoMet is blocked or
// rate-limited for your audience. It forwards the query string, caches for 5 minutes, and adds CORS.
//
// Deploy: `npx wrangler deploy proxy/cloudflare-worker.js --name coquitlam-gauge-proxy`
// Then build the web app with VITE_GAUGE_PROXY=https://coquitlam-gauge-proxy.<you>.workers.dev
const UPSTREAM = 'https://api.weather.gc.ca/collections/hydrometric-realtime/items'

export default {
  async fetch(request, env, ctx) {
    const url = new URL(request.url)
    // only allow the one station this app needs
    if (url.searchParams.get('STATION_NUMBER') !== '08MH002') return new Response('forbidden', { status: 403 })
    const cache = caches.default
    const key = new Request(UPSTREAM + url.search)
    let res = await cache.match(key)
    if (!res) {
      const up = await fetch(UPSTREAM + url.search, { headers: { Accept: 'application/json' } })
      res = new Response(up.body, up)
      res.headers.set('Cache-Control', 'public, max-age=300')
      if (up.ok) ctx.waitUntil(cache.put(key, res.clone()))
    }
    res = new Response(res.body, res)
    res.headers.set('Access-Control-Allow-Origin', '*')
    return res
  },
}
