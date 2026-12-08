// Gmail ignores the archive without a word: natemail sends it again, and if
// Gmail still won't, shows the thread again and says so (instead of hiding
// it until a reload brings it back).
const { launch, check } = require('./harness');
const fakeGmail = require('./fakegmail');

(async () => {
  const { ctx, page } = await launch(fakeGmail(6, { archiveFails: true }));
  await page.waitForSelector('[data-natemail-tab="important"][aria-selected="true"]');
  await page.waitForSelector('tr.natemail-cursor');
  await page.waitForTimeout(400);
  await page.keyboard.press('e');
  const shown = () => page.$$eval('tr.zA', (rs) => rs.filter((r) => r.getClientRects().length > 0).map((r) => r.querySelector('.xT').textContent));
  await page.waitForTimeout(13000);
  check(!(await shown()).includes('Subject 0'), 'still hidden while natemail keeps trying');
  await page.waitForFunction(() => window.archiveCalls.length >= 2, null, { timeout: 10000 })
    .then(() => check(true, 'the archive is sent again when Gmail ignored it'))
    .catch(() => check(false, 'the archive is sent again when Gmail ignored it'));
  await page.waitForFunction(() => [...document.querySelectorAll('tr.zA')].filter((r) => r.getClientRects().length > 0).length === 6, null, { timeout: 40000, polling: 200 })
    .then(() => check(true, 'after the last try, the thread is back in the list'))
    .catch(() => check(false, 'after the last try, the thread is back in the list'));
  const n = await page.evaluate(() => window.archiveCalls.length);
  check(n === 3, 'tried 3 times in all: ' + n);
  const toast = await page.$eval('.natemail-toast--error', (t) => t.textContent).catch(() => '');
  check(/didn't archive this thread.*Press e to try again/.test(toast), 'with a plain message: ' + toast);
  check(page.errors.length === 0, 'no page errors ' + page.errors.join('; '));
  await ctx.close();
})().catch((e) => { console.log('CRASH ' + e.message); process.exit(1); });
