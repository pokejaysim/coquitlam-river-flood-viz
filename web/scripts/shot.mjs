// Usage: node scripts/shot.mjs <url> <out.png> [width] [height]
// Screenshots the viewer with the locally installed Chrome once the water has settled.
import { chromium } from 'playwright-core'

const [url, out, w = '1440', h = '900'] = process.argv.slice(2)
const browser = await chromium.launch({
  channel: 'chrome',
  args: ['--use-angle=metal', '--enable-gpu', '--ignore-gpu-blocklist'],
})
const page = await browser.newPage({ viewport: { width: +w, height: +h }, deviceScaleFactor: 1 })
page.on('pageerror', (e) => console.error('pageerror:', e.message))
page.on('console', (m) => m.type() === 'error' && console.error('console:', m.text()))
await page.goto(url)
await page.waitForFunction(() => document.body.dataset.settled === '1', null, { timeout: 60000 })
await page.waitForTimeout(800)
await page.screenshot({ path: out })
await browser.close()
console.log(out)
