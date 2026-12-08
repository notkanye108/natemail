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

  // ---- Gmail changes lists on its own: finished when you're back ----
  {
    const { ctx, page } = await launch(fakeGmail(6));
    await ready(page);
    const important = await page.evaluate(() => location.hash);
    await page.keyboard.press('e');
    await page.waitForSelector('.natemail-undo-toast');
    await page.evaluate(() => { location.hash = '#sent'; });
    await page.waitForTimeout(6000);
    check((await calls(page)).length === 0, 'nothing is archived from the wrong list (Sent)');
    await page.evaluate((h) => { location.hash = h; }, important);
    await page.waitForFunction(() => window.archiveCalls.flat().includes('Subject 0'), null, { timeout: 3000 })
      .then(() => check(true, 'back on an inbox list, the unfinished archive is finished'))
      .catch(() => check(false, 'back on an inbox list, the unfinished archive is finished'));
    const cleared = await page.waitForFunction(() => !localStorage.getItem('natemail:outbox'), null, { timeout: 6000 }).then(() => true, () => false);
    check(cleared, 'and once Gmail drops the row, nothing is left waiting');
    await ctx.close();
  }

  // ---- Gmail's go-to keys (g then i, ...) send the archive first ----
  {
    const { ctx, page } = await launch(fakeGmail(6));
    await ready(page);
    await page.keyboard.press('e');
    await page.waitForSelector('.natemail-undo-toast');
    await page.keyboard.press('g');
    check((await calls(page)).includes('Subject 0'), 'pressing g sends the pending archive at once');
    await ctx.close();
  }

  // ---- Typing in a new email when the window closes ----
  {
    const { ctx, page } = await launch(fakeGmail(6));
    await ready(page);
    await page.keyboard.press('e');
    await page.waitForSelector('.natemail-undo-toast');
    await page.keyboard.press('c');
    await page.keyboard.type('hi there');
    await page.waitForTimeout(6000);
    const draft = await page.$eval('#compose', (b) => b.textContent);
    check(draft === 'hi there', 'nothing natemail sends lands in your draft: "' + draft + '"');
    check((await calls(page)).length === 0, 'the archive waits while you type');
    await page.evaluate(() => document.activeElement.blur());
    await page.waitForFunction(() => window.archiveCalls.flat().includes('Subject 0'), null, { timeout: 3000 })
      .then(() => check(true, 'and goes through once you stop typing'))
      .catch(() => check(false, 'and goes through once you stop typing'));
    await ctx.close();
  }

  // ---- Reload during the Undo window: finished on the next load ----
  {
    const { ctx, page } = await launch(fakeGmail(6));
    await ready(page);
    await page.keyboard.press('e');
    await page.waitForSelector('.natemail-undo-toast');
    await page.reload(); // the fake page comes back with every thread, as if Gmail never got it
    await ready(page);
    await page.waitForFunction(() => window.archiveCalls.flat().includes('Subject 0'), null, { timeout: 4000 })
      .then(() => check(true, 'after a reload, the archive is finished'))
      .catch(() => check(false, 'after a reload, the archive is finished'));
    const toasts = await page.$$eval('.natemail-toast', (ts) => ts.map((t) => t.textContent).join(' | '));
    check(/Finishing an archive/.test(toasts), 'and natemail says so: ' + toasts);
    await ctx.close();
  }

  // ---- ...unless a new reply came in (now unread): then it stays ----
  {
    const { ctx, page } = await launch(fakeGmail(6));
    await ready(page);
    await page.keyboard.press('e');
    await page.waitForSelector('.natemail-undo-toast');
    await ctx.route('https://mail.google.com/**', (r) => r.fulfill({ contentType: 'text/html', body: fakeGmail(6, { unread: [0] }) }));
    await page.reload();
    await ready(page);
    await page.waitForTimeout(1500);
    check(!(await calls(page)).includes('Subject 0'), 'a thread with a new reply is not archived behind your back');
    check(await page.evaluate(() => !localStorage.getItem('natemail:outbox')), 'and is dropped from the waiting list');
    await ctx.close();
  }

  // ---- Undo means undo: nothing finished later ----
  {
    const { ctx, page } = await launch(fakeGmail(6));
    await ready(page);
    await page.keyboard.press('e');
    await page.waitForSelector('.natemail-undo-toast');
    await page.keyboard.press('z');
    await page.reload();
    await ready(page);
    await page.waitForTimeout(1500);
    check((await calls(page)).length === 0, 'an undone archive is not finished after a reload');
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
