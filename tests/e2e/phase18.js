// Picking several threads (s, j, s, j, s) and archiving them together, with
// the preview on. Picks live in natemail until you act: no Gmail checkbox is
// ticked while you pick, and `e` archives exactly the picked threads through
// Gmail's own Archive button.
const { launch, check } = require('./harness');
const fakeGmail = require('./fakegmail');

const shown = (page) => page.$$eval('tr.zA', (rs) => rs.filter((r) => r.getClientRects().length > 0).map((r) => r.querySelector('.xT').textContent));
const picked = (page) => page.$$eval('tr.natemail-picked', (rs) => rs.map((r) => r.querySelector('.xT').textContent));
const ticked = (page) => page.$$eval('tr.zA', (rs) => rs.filter((r) => r.querySelector('.cb').getAttribute('aria-checked') === 'true').map((r) => r.querySelector('.xT').textContent));
const ready = async (page) => {
  await page.waitForSelector('[data-natemail-tab="important"][aria-selected="true"]');
  await page.waitForSelector('tr.natemail-cursor');
  await page.waitForTimeout(400);
};

(async () => {
  {
    const { ctx, page } = await launch(fakeGmail(8));
    await ready(page);
    for (const k of ['s', 'j', 's', 'j', 's', 'j']) {
      await page.keyboard.press(k);
      await page.waitForTimeout(60);
    }
    await page.waitForTimeout(500); // the preview opens threads meanwhile
    check(JSON.stringify(await picked(page)) === '["Subject 0","Subject 1","Subject 2"]', 's j s j s picks three threads: ' + JSON.stringify(await picked(page)));
    check((await ticked(page)).length === 0 && (await page.evaluate(() => window.cbClicks)) === 0, 'no Gmail checkbox touched while picking');
    check((await page.evaluate(() => window.opened || [])).length > 0, 'the preview kept working while picking');
    check((await page.$eval('tr.natemail-cursor .xT', (x) => x.textContent)) === 'Subject 3', 'cursor moved on to a thread that is not picked');

    await page.keyboard.press('s'); // pick, then unpick the fourth
    await page.keyboard.press('s');
    check((await picked(page)).length === 3, 's again unpicks');

    await page.keyboard.press('e');
    check((await ticked(page)).length === 3 && (await shown(page)).length === 8, 'the picked threads are ticked while still on screen');
    await page.waitForFunction(() => document.querySelectorAll('tr.zA').length === 5, null, { timeout: 5000 })
      .then(() => check(true, 'Gmail archived them'))
      .catch(() => check(false, 'Gmail archived them'));
    const calls = await page.evaluate(() => window.archiveCalls);
    check(JSON.stringify(calls) === '[["Subject 0","Subject 1","Subject 2"]]', 'exactly the picked threads, in one go: ' + JSON.stringify(calls));
    check(!(await page.evaluate(() => window.gmailKeys)).includes('e'), 'through the Archive button, not the e key');
    check((await shown(page)).includes('Subject 3'), 'the cursor thread (not picked) stays');
    await page.waitForTimeout(600);
    check((await ticked(page)).length === 0 && (await picked(page)).length === 0, 'nothing left ticked or picked');
    check(!(await page.$('.natemail-toast--error')), 'no error');

    // Back to one at a time: e takes just the cursor thread.
    await page.keyboard.press('e');
    await page.waitForFunction(() => document.querySelectorAll('tr.zA').length === 4, null, { timeout: 5000 }).catch(() => {});
    const after = await page.evaluate(() => window.archiveCalls);
    check(JSON.stringify(after[after.length - 1]) === '["Subject 3"]', 'then e archives only the cursor thread: ' + JSON.stringify(after));
    check(page.errors.length === 0, 'no page errors ' + page.errors.join('; '));
    await ctx.close();
  }

  // Remind me with picks: exactly the picked threads are snoozed.
  {
    const { ctx, page } = await launch(fakeGmail(6));
    await ready(page);
    for (const k of ['j', 's', 'j', 'j', 's']) await page.keyboard.press(k);
    await page.keyboard.press('h');
    await page.waitForSelector('.natemail-backdrop');
    await page.keyboard.type('tomorrow');
    await page.keyboard.press('Enter');
    await page.waitForFunction(() => window.snoozed.length >= 2, null, { timeout: 8000 }).catch(() => {});
    const snoozed = await page.evaluate(() => window.snoozed.map((s) => s.split(' @ ')[0]));
    check(JSON.stringify(snoozed) === '["Subject 1","Subject 3"]', 'remind me takes exactly the picked threads: ' + JSON.stringify(snoozed));
    check(page.errors.length === 0, 'no page errors ' + page.errors.join('; '));
    await ctx.close();
  }
})().catch((e) => { console.log('CRASH ' + e.message); process.exit(1); });
