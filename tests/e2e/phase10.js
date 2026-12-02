// The follow-up fixes: natemail's own Undo with batched archive, no
// restore-on-timeout for slow Gmail, and cheap j/k in a 500+ thread inbox.
const { launch, check } = require('./harness');
const fakeGmail = require('./fakegmail');

// Visible rows only: ">" = cursor, then its number.
const state = (page) => page.$$eval('tr.zA', rs => rs.filter(r => r.getClientRects().length > 0)
  .map(r => (r.classList.contains('natemail-cursor') ? '>' : ' ') + r.querySelector('.xT').textContent.slice(-1)).join(' '));
const allRows = (page) => page.$$eval('tr.zA', rs => rs.length);
const calls = (page) => page.evaluate(() => window.archiveCalls);

(async () => {
  // ---- Undo toast appears; clicking Undo cancels the archive entirely ----
  {
    const { ctx, page } = await launch(fakeGmail(6));
    await page.waitForSelector('tr.natemail-cursor');
    await page.waitForTimeout(300);
    await page.keyboard.press('e');
    await page.waitForSelector('.natemail-undo-toast');
    const label = await page.$eval('.natemail-undo-label', (el) => el.textContent);
    check(/Archived 1 thread/.test(label), 'Undo toast appears after archiving: "' + label + '"');
    check((await state(page)) === '>1  2  3  4  5', 'thread hidden at once: ' + (await state(page)));
    await page.click('.natemail-undo-btn');
    await page.waitForTimeout(300);
    check((await state(page)).replace(/>/g, ' ').trim() === '0  1  2  3  4  5', 'clicking Undo brings the thread back in the same place: ' + (await state(page)));
    await page.waitForTimeout(6000);
    check((await allRows(page)) === 6, 'after the window, the thread is still there');
    check((await calls(page)).length === 0, 'and Gmail never received an archive call');
    check(!(await page.$('.natemail-undo-toast')), 'the Undo toast is gone');
    check(page.errors.length === 0, 'no page errors ' + page.errors.join('; '));
    await ctx.close();
  }

  // ---- z while the toast is up is natemail's Undo too ----
  {
    const { ctx, page } = await launch(fakeGmail(6));
    await page.waitForSelector('tr.natemail-cursor');
    await page.waitForTimeout(300);
    await page.keyboard.press('e');
    await page.waitForSelector('.natemail-undo-toast');
    await page.keyboard.press('z');
    await page.waitForTimeout(300);
    check((await state(page)).replace(/>/g, ' ').trim() === '0  1  2  3  4  5', 'z brings the thread back: ' + (await state(page)));
    await page.waitForTimeout(6000);
    check((await allRows(page)) === 6 && (await calls(page)).length === 0, 'and nothing was archived afterwards');
    check(page.errors.length === 0, 'no page errors ' + page.errors.join('; '));
    await ctx.close();
  }

  // ---- Five fast archives become ONE batched call when the window closes ----
  {
    const { ctx, page } = await launch(fakeGmail(6));
    await page.waitForSelector('tr.natemail-cursor');
    await page.waitForTimeout(300);
    for (let i = 0; i < 5; i++) { await page.keyboard.press('e'); await page.waitForTimeout(30); }
    await page.waitForTimeout(60);
    check((await state(page)) === '>5', 'all 5 hidden at once: ' + (await state(page)));
    const label = await page.$eval('.natemail-undo-label', (el) => el.textContent);
    check(/Archived 5 threads/.test(label), 'the toast counts the batch: "' + label + '"');
    await page.waitForFunction(() => window.archiveCalls.length === 1, null, { timeout: 12000, polling: 100 });
    const batch = (await calls(page))[0].slice().sort();
    check(JSON.stringify(batch) === JSON.stringify(['Subject 0', 'Subject 1', 'Subject 2', 'Subject 3', 'Subject 4']),
      'Gmail received one batched call with exactly those 5: ' + batch.join(', '));
    await page.waitForFunction(() => document.querySelectorAll('tr.zA').length === 1, null, { timeout: 8000, polling: 100 });
    check((await allRows(page)) === 1, 'and Gmail removed them');
    check(page.errors.length === 0, 'no page errors ' + page.errors.join('; '));
    await ctx.close();
  }

  // ---- Letting the toast expire archives for real ----
  {
    const { ctx, page } = await launch(fakeGmail(6));
    await page.waitForSelector('tr.natemail-cursor');
    await page.waitForTimeout(300);
    await page.keyboard.press('e');
    await page.waitForSelector('.natemail-undo-toast');
    await page.waitForFunction(() => document.querySelectorAll('tr.zA').length === 5, null, { timeout: 12000, polling: 100 });
    check(JSON.stringify(await calls(page)) === '[["Subject 0"]]', 'one archive call, for the right thread');
    check(JSON.stringify(await page.evaluate(() => window.archived)) === '["Subject 0"]', 'Gmail archived it');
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

  // ---- Gmail says nothing at all: still no restore on a timer ----
  {
    const { ctx, page } = await launch(fakeGmail(6, { archiveFails: true }));
    await page.waitForSelector('tr.natemail-cursor');
    await page.waitForTimeout(300);
    await page.keyboard.press('e');
    await page.waitForTimeout(100);
    check((await state(page)) === '>1  2  3  4  5', 'row hidden at once');
    await page.waitForTimeout(12000);
    check((await state(page)) === '>1  2  3  4  5', '12s of silence later: still hidden (no timeout restore): ' + (await state(page)));
    check(!(await page.$('.natemail-toast--error')), 'and no error invented');
    check((await calls(page)).length === 1, 'the archive call was sent; Gmail just never answered');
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
    await page.keyboard.press('z'); // cancel the pending batch again, at once
    await page.waitForTimeout(300);
    const ms = Math.round(await page.evaluate(() => window.hiddenAfter));
    check(ms < 50, `archive mid-scroll: row hidden ${ms === 0 ? 'within the key press itself' : ms + 'ms after the key press'}`);
    check((await cursor()) === 'Subject 101', 'cursor moved to the next thread');
    const scrollAfter = await page.evaluate(() => document.scrollingElement.scrollTop);
    check(Math.abs(scrollAfter - scrollBefore) <= 32, `scroll did not jump (moved ${Math.abs(scrollAfter - scrollBefore)}px)`);
    const back = await page.$$eval('tr.zA', (rs) => rs.filter((r) => r.getClientRects().length > 0).map((r) => r.querySelector('.xT').textContent));
    check(back.includes('Subject 100') && (await calls(page)).length === 0, 'z cancelled it: Subject 100 back, nothing sent to Gmail');
    check(page.errors.length === 0, 'no page errors ' + page.errors.join('; '));
    await ctx.close();
  }
})().catch((e) => { console.error('CRASH', e.message); process.exit(1); });
