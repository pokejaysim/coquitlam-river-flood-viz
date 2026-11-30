// Usage: node scripts/fly.mjs <url> <outPrefix> — clicks "Fly the river" and captures frames along the way.
import { chromium } from 'playwright-core'

const [url, prefix] = process.argv.slice(2)
const browser = await chromium.launch({ channel: 'chrome', args: ['--use-angle=metal', '--enable-gpu', '--ignore-gpu-blocklist'] })
const page = await browser.newPage({ viewport: { width: 1440, height: 900 } })
page.on('pageerror', (e) => console.error('pageerror:', e.message))
await page.goto(url)
await page.waitForFunction(() => document.body.dataset.settled === '1', null, { timeout: 60000 })
await page.getByRole('button', { name: /Fly the river/ }).click()
let prev = 0
for (const t of (process.argv[4] || '4,16,34').split(',').map(Number)) {
  await page.waitForTimeout((t - prev) * 1000)
  prev = t
  await page.screenshot({ path: `${prefix}_${t}s.png` })
  console.log(`${prefix}_${t}s.png`)
}
await browser.close()
