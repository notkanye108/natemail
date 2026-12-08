// Gmail ignores an archive without a word. natemail notices (the row is
// still listed 10s later), tries once more with Gmail's Archive button, and
// if that fails too, shows the thread again, unticked, and says so.
const { launch, check } = require('./harness');
const fakeGmail = require('./fakegmail');

const shown = (page) => page.$$eval('tr.zA', (rs) => rs.filter((r) => r.getClientRects().length > 0).map((r) => r.querySelector('.xT').textContent));
const ready = async (page) => {
  await page.waitForSelector('[data-natemail-tab="important"][aria-selected="true"]');
  await page.waitForSelector('tr.natemail-cursor');
  await page.waitForTimeout(400);
};

(async () => {
  // ---- The second try (Gmail's Archive button) works ----
  {
    const { ctx, page } = await launch(fakeGmail(6, { archiveFails: true, buttonWorks: true }));
    await ready(page);
    await page.keyboard.press('e');
    await page.waitForFunction(() => document.querySelectorAll('tr.zA').length === 5, null, { timeout: 20000, polling: 200 })
      .then(() => check(true, 'ignored the first time, archived on the second try'))
      .catch(() => check(false, 'ignored the first time, archived on the second try'));
    const calls = await page.evaluate(() => window.archiveCalls);
    check(JSON.stringify(calls[calls.length - 1]) === '["Subject 0"]', 'the second try took exactly that thread: ' + JSON.stringify(calls));
    check(!(await shown(page)).includes('Subject 0') && !(await page.$('.natemail-toast--error')), 'it never came back, and no error');
    await ctx.close();
  }

  // ---- Both tries fail: the thread comes back, unticked, with a message ----
  {
    const { ctx, page } = await launch(fakeGmail(6, { archiveFails: true }));
    await ready(page);
    await page.keyboard.press('e');
    await page.keyboard.press('e');
    await page.waitForTimeout(8000);
    check((await shown(page)).length === 4, 'hidden while natemail checks on them');
    await page.waitForFunction(() => [...document.querySelectorAll('tr.zA')].filter((r) => r.getClientRects().length > 0).length === 6, null, { timeout: 30000, polling: 200 })
      .then(() => check(true, 'after the second try fails, both threads are back'))
      .catch(() => check(false, 'after the second try fails, both threads are back'));
    const toast = await page.$eval('.natemail-toast--error', (t) => t.textContent).catch(() => '');
    check(/didn't archive 2 threads.*Press e to try again/.test(toast), 'with a plain message: ' + toast);
    await page.waitForTimeout(400);
    const ticked = await page.$$eval('tr.zA', (rs) => rs.filter((r) => r.querySelector('.cb').getAttribute('aria-checked') === 'true').map((r) => r.querySelector('.xT').textContent));
    const cursor = await page.$eval('tr.natemail-cursor .xT', (x) => x.textContent);
    check(ticked.length <= 1 && ticked.every((t) => t === cursor), 'no ticks left on them (only the cursor thread may be ticked): ' + JSON.stringify(ticked));
    check(page.errors.length === 0, 'no page errors ' + page.errors.join('; '));
    await ctx.close();
  }
})().catch((e) => { console.log('CRASH ' + e.message); process.exit(1); });
