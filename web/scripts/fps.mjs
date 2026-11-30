// Usage: node scripts/fps.mjs <url> [width] [height] — reports load time and average fps over 5 s (incl. a flow change).
import { chromium } from 'playwright-core'

const [url, w = '1440', h = '900'] = process.argv.slice(2)
const browser = await chromium.launch({ channel: 'chrome', args: ['--use-angle=metal', '--enable-gpu', '--ignore-gpu-blocklist'] })
const page = await browser.newPage({ viewport: { width: +w, height: +h }, deviceScaleFactor: +w < 700 ? 3 : 2 })
const t0 = Date.now()
await page.goto(url)
await page.waitForFunction(() => document.body.dataset.settled === '1', null, { timeout: 90000 })
const loadS = (Date.now() - t0) / 1000
const fps = await page.evaluate(async () => {
  const r = document.querySelector('input[type=range]')
  const set = Object.getOwnPropertyDescriptor(HTMLInputElement.prototype, 'value').set
  set.call(r, '450')
  r.dispatchEvent(new Event('input', { bubbles: true }))
  let n = 0
  const start = performance.now()
  await new Promise((res) => {
    const tick = () => (n++, performance.now() - start < 5000 ? requestAnimationFrame(tick) : res())
    requestAnimationFrame(tick)
  })
  return n / ((performance.now() - start) / 1000)
})
console.log(`${w}x${h}: ready in ${loadS.toFixed(1)} s, ${fps.toFixed(0)} fps`)
await browser.close()
