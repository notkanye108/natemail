// Archived threads must not come back: an archive still in natemail's 5s
// Undo window is sent, not dropped, when you switch splits, when Gmail
// redraws its rows, or when you leave the tab.
const { launch, check } = require('./harness');
const fakeGmail = require('./fakegmail');

const calls = (page) => page.evaluate(() => window.archiveCalls.flat());
const ready = async (page) => {
  await page.waitForSelector('[data-natemail-tab="important"][aria-selected="true"]');
  await page.waitForSelector('tr.natemail-cursor');
  await page.waitForTimeout(400);
};

(async () => {
  // ---- Tab to another split right after `e`: the archive is sent first ----
  {
    const { ctx, page } = await launch(fakeGmail(6));
    await ready(page);
    await page.keyboard.press('e');
    await page.waitForSelector('.natemail-undo-toast');
    check((await calls(page)).length === 0, 'archive waits for the Undo window');
    await page.keyboard.press('Tab');
    await page.waitForFunction(() => !decodeURIComponent(location.hash).includes('is:important'));
    check((await calls(page)).includes('Subject 0'), 'switching splits sends the pending archive first: ' + JSON.stringify(await calls(page)));
    check(!(await page.$('.natemail-undo-toast')), 'the Undo toast is gone');
    check(page.errors.length === 0, 'no page errors ' + page.errors.join('; '));
    await ctx.close();
  }

  // ---- Clicking a split tab does the same ----
  {
    const { ctx, page } = await launch(fakeGmail(6));
    await ready(page);
    await page.keyboard.press('e');
    await page.keyboard.press('e');
    await page.waitForSelector('.natemail-undo-toast');
    await page.click('[data-natemail-tab]:not([aria-selected="true"]):not(.natemail-tab--empty)');
    await page.waitForFunction(() => !decodeURIComponent(location.hash).includes('is:important'));
    const sent = await calls(page);
    check(sent.includes('Subject 0') && sent.includes('Subject 1'), 'clicking a tab sends both pending archives: ' + JSON.stringify(sent));
    await ctx.close();
  }

  // ---- Gmail redraws every row during the Undo window: still archived ----
  {
    const { ctx, page } = await launch(fakeGmail(6));
    await ready(page);
    await page.keyboard.press('e');
    await page.waitForSelector('.natemail-undo-toast');
    await page.evaluate(() => document.querySelectorAll('tr.zA').forEach((r) => {
      const c = r.cloneNode(true); c.className = 'zA'; r.replaceWith(c);
    }));
    await page.waitForTimeout(800);
    const visible = await page.$$eval('tr.zA', (rs) => rs.filter((r) => r.getClientRects().length > 0).map((r) => r.querySelector('.xT').textContent));
    check(!visible.includes('Subject 0'), 'the archived thread stays hidden after the redraw');
    await page.waitForTimeout(5000);
    check((await calls(page)).includes('Subject 0'), 'after the window, the redrawn row is archived: ' + JSON.stringify(await calls(page)));
    check(!(await page.$$eval('tr.zA .xT', (xs) => xs.map((x) => x.textContent))).includes('Subject 0'), 'and Gmail removed it');
    await ctx.close();
  }

  // ---- Gmail changes lists on its own: say the archive wasn't sent ----
  {
    const { ctx, page } = await launch(fakeGmail(6));
    await ready(page);
    await page.keyboard.press('e');
    await page.waitForSelector('.natemail-undo-toast');
    await page.evaluate(() => { location.hash = '#sent'; });
    await page.waitForFunction(() => [...document.querySelectorAll('.natemail-toast')].some((t) => /wasn't archived/.test(t.textContent)), null, { timeout: 3000 })
      .then(() => check(true, 'leaving the list another way says the thread was not archived'))
      .catch(() => check(false, 'leaving the list another way says the thread was not archived'));
    check((await calls(page)).length === 0, 'and nothing was archived in the wrong list');
    await ctx.close();
  }

  // ---- Closing or reloading the tab sends the archive at once ----
  {
    const { ctx, page } = await launch(fakeGmail(6));
    await ready(page);
    await page.keyboard.press('e');
    await page.waitForSelector('.natemail-undo-toast');
    // (A faked visibilityState can't reach the extension's isolated script,
    // so this checks the closing / reloading path, which shares the code.)
    await page.evaluate(() => window.dispatchEvent(new Event('pagehide')));
    await page.waitForTimeout(200);
    check((await calls(page)).includes('Subject 0'), 'closing or reloading the tab sends the pending archive');
    await ctx.close();
  }
})().catch((e) => { console.log('CRASH ' + e.message); process.exit(1); });
