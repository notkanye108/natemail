// Archive goes straight to Gmail, slow Gmail never resurrects a row, and
// j/k stay cheap in a 500+ thread inbox.
const { launch, check } = require('./harness');
const fakeGmail = require('./fakegmail');

// Visible rows only: ">" = cursor, then its number.
const state = (page) => page.$$eval('tr.zA', rs => rs.filter(r => r.getClientRects().length > 0)
  .map(r => (r.classList.contains('natemail-cursor') ? '>' : ' ') + r.querySelector('.xT').textContent.slice(-1)).join(' '));
const allRows = (page) => page.$$eval('tr.zA', rs => rs.length);
const calls = (page) => page.evaluate(() => window.archiveCalls);

(async () => {
  // ---- `e` reaches Gmail at once: no waiting window, no natemail Undo ----
  {
    const { ctx, page } = await launch(fakeGmail(6));
    await page.waitForSelector('tr.natemail-cursor');
    await page.waitForTimeout(300);
    await page.keyboard.press('e');
    await page.waitForTimeout(100);
    check(JSON.stringify(await calls(page)) === '[["Subject 0"]]', 'Gmail got the archive within the key press: ' + JSON.stringify(await calls(page)));
    check((await allRows(page)) === 5, 'and removed the thread');
    check(!(await page.$('.natemail-undo-toast')), 'no natemail Undo window in the way');
    check(page.errors.length === 0, 'no page errors ' + page.errors.join('; '));
    await ctx.close();
  }

  // ---- Five fast archives: each one goes to Gmail, nothing extra ----
  {
    const { ctx, page } = await launch(fakeGmail(6));
    await page.waitForSelector('tr.natemail-cursor');
    await page.waitForTimeout(300);
    for (let i = 0; i < 5; i++) { await page.keyboard.press('e'); await page.waitForTimeout(30); }
    await page.waitForTimeout(200);
    check((await state(page)) === '>5', 'all 5 gone: ' + (await state(page)));
    const got = (await calls(page)).flat().sort();
    check(JSON.stringify(got) === JSON.stringify(['Subject 0', 'Subject 1', 'Subject 2', 'Subject 3', 'Subject 4']),
      'Gmail archived exactly those 5, each once: ' + got.join(', '));
    check((await allRows(page)) === 1, 'and Gmail removed them');
    check((await page.evaluate(() => window.fakeKeysIgnored || 0)) === 0, 'natemail never relied on a scripted key press (Gmail ignores those)');
    check(page.errors.length === 0, 'no page errors ' + page.errors.join('; '));
    await ctx.close();
  }

  // ---- The background call fails (Gmail says so): thread back, plain error ----
  {
    const { ctx, page } = await launch(fakeGmail(6, { archiveError: true }));
    await page.waitForSelector('tr.natemail-cursor');
    await page.waitForTimeout(300);
    await page.keyboard.press('e');
    await page.waitForTimeout(100);
    check((await state(page)) === '>1  2  3  4  5', 'row hidden at once');
    await page.waitForFunction(() => [...document.querySelectorAll('tr.zA')].filter((r) => r.getClientRects().length > 0).length === 6, null, { timeout: 12000, polling: 100 });
    check((await state(page)).replace(/>/g, ' ').trim() === '0  1  2  3  4  5', 'the thread is back after Gmail\u2019s error: ' + (await state(page)));
    const toast = await page.$eval('.natemail-toast--error', (t) => t.textContent).catch(() => '');
    check(/couldn't archive/.test(toast), 'with a plain error: ' + toast);
    check((await calls(page)).length === 1, 'the archive call really was sent (and failed)');
    check(page.errors.length === 0, 'no page errors ' + page.errors.join('; '));
    await ctx.close();
  }

  // ---- Slow Gmail (9s): the row never pops back, however long it takes ----
  {
    const { ctx, page } = await launch(fakeGmail(6, { archiveDelay: 9000 }));
    await page.waitForSelector('tr.natemail-cursor');
    await page.waitForTimeout(300);
    await page.keyboard.press('e');
    await page.waitForTimeout(100);
    check((await state(page)) === '>1  2  3  4  5', 'row hidden at once');
    // Past the old 8s give-up (at ~6s, ~10s, ~13s): still hidden throughout.
    for (const wait of [5900, 4000, 3000]) {
      await page.waitForTimeout(wait);
      check((await state(page)) === '>1  2  3  4  5', 'still hidden, no resurrection: ' + (await state(page)));
    }
    check(!(await page.$('.natemail-toast--error')), 'and no false error');
    await page.waitForFunction(() => document.querySelectorAll('tr.zA').length === 5, null, { timeout: 8000, polling: 100 });
    check(JSON.stringify(await page.evaluate(() => window.archived)) === '["Subject 0"]', 'Gmail archived it in the end');
    check(page.errors.length === 0, 'no page errors ' + page.errors.join('; '));
    await ctx.close();
  }

  // ---- 520 threads: j x40 stays cheap, archive mid-scroll doesn't jump ----
  {
    const { ctx, page } = await launch(fakeGmail(520));
    const keyMs = [];
    const scanLogs = [];
    page.on('console', (m) => {
      const t = m.text();
      if (t.startsWith('[natemail] key move:')) keyMs.push(parseFloat(t.split(':')[1]));
      if (t.startsWith('[natemail] scan:')) scanLogs.push(t);
    });
    await page.waitForSelector('tr.natemail-cursor');
    await page.evaluate(() => localStorage.setItem('natemail:perf', '1'));
    await page.waitForTimeout(400);
    const cursor = () => page.$eval('tr.natemail-cursor .xT', (x) => x.textContent);

    await page.keyboard.press('j'); // warm up, so first-use costs aren't counted
    await page.waitForTimeout(200);
    keyMs.length = 0;
    scanLogs.length = 0;
    for (let i = 0; i < 40; i++) await page.keyboard.press('j');
    await page.waitForTimeout(100);
    check((await cursor()) === 'Subject 41', 'no key dropped in 520 threads: cursor on Subject 41: ' + (await cursor()));
    check(keyMs.length === 40, `every press was timed (${keyMs.length}/40)`);
    check(Math.max(...keyMs) < 50, `slowest j press took ${Math.max(...keyMs).toFixed(1)}ms of 40 (limit ~50ms)`);
    check(scanLogs.length <= 3, `full list scans during the 40 presses: ${scanLogs.length} (the cache should make it ~0)`);

    // Archive mid-scroll: hidden at once, no freeze, no jump.
    for (let i = 0; i < 59; i++) await page.keyboard.press('j');
    check((await cursor()) === 'Subject 100', 'cursor mid-list on Subject 100');
    await page.evaluate(() => {
      window.hiddenAfter = null;
      const row = document.querySelector('tr.natemail-cursor');
      document.addEventListener('keydown', () => {
        const at = performance.now();
        const look = () => { if (row.getClientRects().length === 0) window.hiddenAfter = performance.now() - at; else requestAnimationFrame(look); };
        look();
      }, { capture: true, once: true });
    });
    const scrollBefore = await page.evaluate(() => document.scrollingElement.scrollTop);
    await page.keyboard.press('e');
    await page.waitForTimeout(300);
    const ms = Math.round(await page.evaluate(() => window.hiddenAfter));
    check(ms < 50, `archive mid-scroll: row hidden ${ms === 0 ? 'within the key press itself' : ms + 'ms after the key press'}`);
    check((await cursor()) === 'Subject 101', 'cursor moved to the next thread');
    const scrollAfter = await page.evaluate(() => document.scrollingElement.scrollTop);
    check(Math.abs(scrollAfter - scrollBefore) <= 32, `scroll did not jump (moved ${Math.abs(scrollAfter - scrollBefore)}px)`);
    check(JSON.stringify(await calls(page)) === '[["Subject 100"]]', 'Gmail archived exactly Subject 100: ' + JSON.stringify(await calls(page)));
    check(page.errors.length === 0, 'no page errors ' + page.errors.join('; '));
    await ctx.close();
  }
})().catch((e) => { console.error('CRASH', e.message); process.exit(1); });
