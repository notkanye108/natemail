// Archive and snooze act on exactly the threads natemail shows as selected.
// `e` goes straight to Gmail (no waiting window), and a tick left over from
// anything else can never ride along with the next archive or snooze.
const { launch, check } = require('./harness');
const fakeGmail = require('./fakegmail');

const calls = (page) => page.evaluate(() => window.archiveCalls.flat());
const ready = async (page) => {
  await page.waitForSelector('[data-natemail-tab="important"][aria-selected="true"]');
  await page.waitForSelector('tr.natemail-cursor');
  await page.waitForTimeout(400);
};
// Tick a row behind natemail's back (a scripted click, like a leftover tick).
const strayTick = (page, n) => page.evaluate((n) => {
  const row = [...document.querySelectorAll('tr.zA')].find((r) => r.querySelector('.xT').textContent === 'Subject ' + n);
  const cb = row.querySelector('.cb');
  if (cb.getAttribute('aria-checked') !== 'true') cb.click();
}, n);

(async () => {
  // ---- e, then Tab to another split straight away: already archived ----
  {
    const { ctx, page } = await launch(fakeGmail(6));
    await ready(page);
    await page.keyboard.press('e');
    await page.keyboard.press('Tab');
    await page.waitForFunction(() => !decodeURIComponent(location.hash).includes('is:important'));
    check(JSON.stringify(await calls(page)) === '["Subject 0"]', 'archived before the split changed: ' + JSON.stringify(await calls(page)));
    check(page.errors.length === 0, 'no page errors ' + page.errors.join('; '));
    await ctx.close();
  }

  // ---- A stray tick does not get archived along with the cursor thread ----
  {
    const { ctx, page } = await launch(fakeGmail(6));
    await ready(page);
    await strayTick(page, 3);
    await strayTick(page, 4);
    await page.keyboard.press('e');
    await page.waitForTimeout(200);
    check(JSON.stringify(await calls(page)) === '["Subject 0"]', 'only the cursor thread was archived: ' + JSON.stringify(await calls(page)));
    await ctx.close();
  }

  // ---- Archive several, then snooze one: only that one is snoozed ----
  // (Gmail here ignores the archives, and their rows end up ticked again:
  // the worst case, and what snoozed a whole batch before.)
  {
    const { ctx, page } = await launch(fakeGmail(8, { archiveFails: true }));
    await ready(page);
    for (let i = 0; i < 3; i++) { await page.keyboard.press('e'); await page.waitForTimeout(60); }
    await page.waitForTimeout(400);
    for (const n of [0, 1, 2]) await strayTick(page, n);
    const on = await page.$eval('tr.natemail-cursor .xT', (x) => x.textContent);
    await page.keyboard.press('h');
    await page.waitForSelector('.natemail-modal');
    await page.keyboard.press('Enter');
    await page.waitForFunction(() => window.snoozed.length > 0, null, { timeout: 5000 });
    await page.waitForTimeout(300);
    const snoozed = await page.evaluate(() => window.snoozed);
    check(snoozed.length === 1 && snoozed[0].startsWith(on + ' @'), 'snooze took only the cursor thread (' + on + '): ' + JSON.stringify(snoozed));
    await ctx.close();
  }

  // ---- Pressing c right after e: nothing stray lands in the draft ----
  {
    const { ctx, page } = await launch(fakeGmail(6));
    await ready(page);
    await page.keyboard.press('e');
    await page.keyboard.press('c');
    await page.keyboard.type('hi there');
    await page.waitForTimeout(1200);
    const draft = await page.$eval('#compose', (b) => b.textContent);
    check(draft === 'hi there', 'the draft holds only what you typed: "' + draft + '"');
    check(JSON.stringify(await calls(page)) === '["Subject 0"]', 'and the archive already went through');
    await ctx.close();
  }

  // ---- Gmail redraws every row right after e: the thread stays gone ----
  {
    const { ctx, page } = await launch(fakeGmail(6, { archiveDelay: 2000, redraw: true }));
    await ready(page);
    await page.keyboard.press('e');
    await page.waitForTimeout(1000);
    const visible = await page.$$eval('tr.zA', (rs) => rs.filter((r) => r.getClientRects().length > 0).map((r) => r.querySelector('.xT').textContent));
    check(!visible.includes('Subject 0'), 'still hidden after the redraw');
    await page.waitForFunction(() => document.querySelectorAll('tr.zA').length === 5, null, { timeout: 6000 });
    check(JSON.stringify(await page.evaluate(() => window.archived)) === '["Subject 0"]', 'and Gmail archived it');
    await ctx.close();
  }
})().catch((e) => { console.log('CRASH ' + e.message); process.exit(1); });
