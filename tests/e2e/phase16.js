// Speed and typing: natemail leaves Gmail's checkboxes alone until an action
// needs them, opens on the right split before Gmail draws, and never lets a
// key typed while a reply box is opening act as a shortcut.
const { launch, check } = require('./harness');
const fakeGmail = require('./fakegmail');

const ready = async (page) => {
  await page.waitForSelector('[data-natemail-tab="important"][aria-selected="true"]');
  await page.waitForSelector('tr.natemail-cursor');
  await page.waitForTimeout(500);
};
const cursor = (page) => page.$eval('tr.natemail-cursor .xT', (x) => x.textContent);
const ticked = (page) => page.$$eval('tr.zA', (rs) => rs.filter((r) => r.querySelector('.cb').getAttribute('aria-checked') === 'true').map((r) => r.querySelector('.xT').textContent));
const clicks = (page) => page.evaluate(() => window.cbClicks);

(async () => {
  // ---- Moving and clicking cost Gmail nothing extra ----
  {
    const { ctx, page } = await launch(fakeGmail(8));
    await ready(page);
    await page.evaluate(() => { window.cbClicks = 0; });
    for (let i = 0; i < 3; i++) { await page.keyboard.press('j'); await page.waitForTimeout(450); }
    check((await clicks(page)) === 0 && (await ticked(page)).length === 0, 'three moves: Gmail\'s checkboxes were not touched (' + (await clicks(page)) + ' clicks)');
    await page.click('tr.zA:nth-child(6) .xT');
    await page.waitForTimeout(450);
    check((await cursor(page)) === 'Subject 5' && (await clicks(page)) === 0, 'clicking a thread: cursor moves, still no checkbox work');

    // One step opens the thread at once, not after a pause
    await page.evaluate(() => { window.openedAt = null; window.keyAt = performance.now();
      new MutationObserver(() => { if (window.keyAt && !window.openedAt && document.querySelector('#pane h2.hP')?.textContent === 'Subject 6') window.openedAt = performance.now(); }).observe(document.getElementById('pane'), { childList: true, subtree: true }); });
    await page.keyboard.press('j');
    await page.waitForTimeout(400);
    const ms = Math.round(await page.evaluate(() => window.openedAt - window.keyAt));
    check((await page.evaluate(() => window.openedAt)) !== null && ms < 100, `a single j opens the thread within ${ms}ms, test overhead included (was a fixed 180ms pause)`);

    // Gmail's own keys that act on the selection get the tick just in time
    await page.keyboard.press('#');
    check(JSON.stringify(await ticked(page)) === '["Subject 6"]', 'Gmail\'s # key: exactly the cursor thread is ticked first: ' + JSON.stringify(await ticked(page)));
    // ...and keys that don't act on it leave the boxes alone
    await page.keyboard.press('j');
    await page.waitForTimeout(450);
    const n = await clicks(page);
    await page.keyboard.press('r');
    await page.waitForSelector('#reply');
    check((await clicks(page)) === n, 'r (reply) does no checkbox work');
    await page.evaluate(() => { document.getElementById('reply').remove(); });

    // e still archives exactly the cursor thread
    await page.keyboard.press('e');
    await page.waitForTimeout(300);
    check(JSON.stringify(await page.evaluate(() => window.archiveCalls)) === '[["Subject 7"]]', 'e archives exactly the thread you are on: ' + JSON.stringify(await page.evaluate(() => window.archiveCalls)));
    check(page.errors.length === 0, 'no page errors ' + page.errors.join('; '));
    await ctx.close();
  }

  // ---- Mouse on Gmail's toolbar Archive: acts on the thread you're on ----
  {
    const { ctx, page } = await launch(fakeGmail(6));
    await ready(page);
    await page.keyboard.press('j');
    await page.waitForTimeout(400);
    await page.click('#archive');
    await page.waitForTimeout(300);
    check(JSON.stringify(await page.evaluate(() => window.archiveCalls)) === '[["Subject 1"]]', 'toolbar Archive took the cursor thread: ' + JSON.stringify(await page.evaluate(() => window.archiveCalls)));
    await ctx.close();
  }

  // ---- Fast selection off (Cmd+K): the cursor thread is always ticked ----
  {
    const { ctx, page } = await launch(fakeGmail(6));
    await ready(page);
    await page.keyboard.press('Control+k');
    await page.waitForSelector('.natemail-palette');
    await page.keyboard.type('fast selection');
    await page.keyboard.press('Enter');
    await page.waitForTimeout(500);
    await page.keyboard.press('j');
    await page.waitForTimeout(500);
    check(JSON.stringify(await ticked(page)) === '["Subject 1"]', 'turned off: the cursor thread is ticked as before: ' + JSON.stringify(await ticked(page)));
    await ctx.close();
  }

  // ---- Click Reply on slow Gmail (3s), type straight away ----
  {
    const { ctx, page } = await launch(fakeGmail(6));
    await ready(page);
    await page.keyboard.press('j');
    await page.waitForSelector('#rep');
    const on = await cursor(page);
    await page.evaluate(() => { window.boxDelay = 3000; window.gmailKeys.length = 0; });
    await page.click('#rep');
    await page.keyboard.type('sounds good, lets do july');
    await page.keyboard.press('ArrowDown');
    await page.keyboard.press('ArrowDown');
    check(!(await page.$('#reply')), '(the reply box has not opened yet)');
    await page.waitForSelector('#reply', { timeout: 6000 });
    await page.waitForTimeout(300);
    const text = await page.$eval('#reply', (b) => b.textContent);
    check(text === 'sounds good, lets do july', 'everything typed during the 3s wait is in the reply: "' + text + '"');
    check((await page.evaluate(() => window.gmailKeys)).length === 0, 'not one key reached Gmail as a shortcut: ' + JSON.stringify(await page.evaluate(() => window.gmailKeys)));
    check((await cursor(page)) === on && (await page.evaluate(() => window.archiveCalls)).length === 0 && (await page.evaluate(() => window.snoozed)).length === 0,
      'the cursor did not move, nothing archived or snoozed');
    check(!(await page.$('.natemail-modal')), 'no natemail window opened (h, b, ?, Shift+S ...)');

    // Gmail takes the cursor out of the box for a moment: keys still land in it
    await page.evaluate(() => document.activeElement.blur());
    await page.keyboard.type(' ok');
    await page.waitForTimeout(200);
    const text2 = await page.$eval('#reply', (b) => b.textContent);
    check(text2 === 'sounds good, lets do july ok', 'keys typed while the cursor slipped out still go into the reply: "' + text2 + '"');
    check((await page.evaluate(() => window.gmailKeys)).length === 0, 'and still none reached Gmail');
    await ctx.close();
  }

  // ---- Gmail opens the reply box but never puts the cursor in it ----
  {
    const { ctx, page } = await launch(fakeGmail(6));
    await ready(page);
    await page.keyboard.press('j');
    await page.waitForSelector('#rep');
    await page.evaluate(() => { window.noFocus = true; window.gmailKeys.length = 0; });
    await page.click('#rep');
    await page.keyboard.type('hello');
    await page.waitForSelector('#reply');
    await page.waitForTimeout(300);
    await page.keyboard.type(' there');
    await page.waitForTimeout(300);
    const text = await page.$eval('#reply', (b) => b.textContent);
    check(text === 'hello there', 'natemail finds the new box itself and types into it: "' + text + '"');
    check(await page.evaluate(() => document.activeElement.id === 'reply'), 'and puts the cursor there');
    check((await page.evaluate(() => window.gmailKeys)).length === 0, 'no key reached Gmail');
    await ctx.close();
  }

  // ---- Changed your mind: clicking elsewhere stops the wait ----
  {
    const { ctx, page } = await launch(fakeGmail(6));
    await ready(page);
    await page.keyboard.press('j');
    await page.waitForSelector('#rep');
    await page.evaluate(() => { window.boxDelay = 99999; });
    await page.click('#rep');
    await page.click('tr.zA:nth-child(4) .xT');
    await page.waitForTimeout(300);
    await page.keyboard.press('j');
    await page.waitForTimeout(300);
    check((await cursor(page)) === 'Subject 4', 'after clicking a thread, j works right away: ' + (await cursor(page)));
    await ctx.close();
  }

  // ---- Start-up: the second time, Gmail opens the right way at once ----
  {
    const { ctx, page } = await launch(fakeGmail(6));
    await ready(page);
    check((await page.evaluate(() => window.hashAtBoot)) === '#inbox', 'first ever load: Gmail starts on the inbox, natemail switches after');
    await page.waitForFunction(() => document.getElementById('addons').hasAttribute('data-natemail-panel'), null, { timeout: 4000 }).catch(() => {});
    await page.waitForTimeout(500);
    await page.goto('https://mail.google.com/mail/u/0/?next');
    await ready(page);
    const boot = decodeURIComponent(await page.evaluate(() => window.hashAtBoot));
    check(boot.includes('#search/in:inbox (is:important)'), 'next load: already on the Important split before Gmail\'s own code runs: ' + boot);
    const shown = await page.evaluate(() => window.sidesShownAtBoot);
    check(shown.length === 0, 'and the side columns are hidden from the first frame (showing at start: ' + JSON.stringify(shown) + ')');
    await page.keyboard.press('Shift+L');
    await page.waitForTimeout(300);
    check(await page.$eval('#sidebar', (el) => getComputedStyle(el).display !== 'none'), 'Shift+L still shows them');
    await page.goto('https://mail.google.com/mail/u/0/?again');
    await ready(page);
    check((await page.evaluate(() => window.sidesShownAtBoot)).length === 3, 'and when you left them showing, the next load leaves them showing');
    check(page.errors.length === 0, 'no page errors ' + page.errors.join('; '));
    await ctx.close();
  }
})().catch((e) => { console.log('CRASH ' + e.message); process.exit(1); });
