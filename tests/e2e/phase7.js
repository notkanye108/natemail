// Instant archive: rows disappear before slow Gmail finishes, the right
// threads get archived, Undo brings them back, failures are shown.
const { launch, check } = require('./harness');
const fakeGmail = require('./fakegmail');

// Visible rows only: ">" = cursor, then its number.
const state = (page) => page.$$eval('tr.zA', rs => rs.filter(r => r.getClientRects().length > 0)
  .map(r => (r.classList.contains('natemail-cursor') ? '>' : ' ') + r.querySelector('.xT').textContent.slice(-1)).join(' '));

(async () => {
  // ---- Slow Gmail: 2 seconds to archive ----
  {
    const { ctx, page } = await launch(fakeGmail(6, { archiveDelay: 2000 }));
    await page.waitForSelector('tr.natemail-cursor');
    await page.waitForTimeout(300);

    // Timed inside the page: from the key press to the row being hidden.
    await page.evaluate(() => {
      window.hiddenAfter = null;
      const row = document.querySelector('tr.zA');
      // natemail's key handler runs first; this runs right after it, in the
      // same key press. Hidden = the row no longer takes up space.
      document.addEventListener('keydown', () => {
        const at = performance.now();
        const look = () => { if (row.getClientRects().length === 0) window.hiddenAfter = performance.now() - at; else requestAnimationFrame(look); };
        look();
      }, { capture: true, once: true });
    });
    await page.keyboard.press('e');
    await page.waitForFunction(() => window.hiddenAfter !== null);
    const ms = Math.round(await page.evaluate(() => window.hiddenAfter));
    check(ms < 50, `e: row hidden ${ms === 0 ? 'within the key press itself' : ms + 'ms after the key press'}, while Gmail is still working`);
    check((await state(page)) === '>1  2  3  4  5', 'cursor moved to the next thread at once: ' + (await state(page)));

    await page.waitForTimeout(2300);
    check(JSON.stringify(await page.evaluate(() => window.archived)) === '["Subject 0"]', 'Gmail archived only the thread you archived: ' + JSON.stringify(await page.evaluate(() => window.archived)));
    check((await page.$$('tr.zA')).length === 5, 'Gmail removed it for real');
    await page.waitForTimeout(300);
    check(await page.$eval('tr.natemail-cursor .cb', c => c.getAttribute('aria-checked') === 'true'), 'next thread is ticked once Gmail is done');

    // Undo
    await page.click('#undo');
    await page.waitForTimeout(300);
    check((await state(page)).replace(/>/g, ' ').trim() === '0  1  2  3  4  5', 'Undo: thread back in the same place: ' + (await state(page)));

    // Five in a row, fast
    await page.keyboard.press('k');
    await page.waitForTimeout(300);
    const scrollBefore = await page.evaluate(() => document.scrollingElement.scrollTop);
    await page.evaluate(() => { window.archived = []; });
    for (let i = 0; i < 5; i++) { await page.keyboard.press('e'); await page.waitForTimeout(30); }
    await page.waitForTimeout(60);
    check((await state(page)) === '>5', '5 fast archives: all 5 gone at once: ' + (await state(page)));
    check((await page.evaluate(() => document.scrollingElement.scrollTop)) === scrollBefore, 'scroll position did not jump');
    await page.waitForTimeout(2500);
    const got = [...new Set(await page.evaluate(() => window.archived))].sort();
    check(JSON.stringify(got) === JSON.stringify(['Subject 0', 'Subject 1', 'Subject 2', 'Subject 3', 'Subject 4']), 'Gmail archived exactly those 5: ' + got.join(', '));
    check((await page.$$('tr.zA')).length === 1, 'and removed them');
    check(page.errors.length === 0, 'no page errors ' + page.errors.join('; '));
    await ctx.close();
  }

  // ---- Gmail redraws its rows mid-archive (what real Gmail does) ----
  {
    const { ctx, page } = await launch(fakeGmail(6, { archiveDelay: 2000, redraw: true }));
    await page.waitForSelector('tr.natemail-cursor');
    await page.waitForTimeout(300);
    await page.keyboard.press('e');
    await page.waitForTimeout(100);
    check((await state(page)) === '>1  2  3  4  5', 'redraw: row hidden at once: ' + (await state(page)));
    const seen = new Set();
    for (let t = 0; t < 2400; t += 100) { seen.add(await state(page)); await page.waitForTimeout(100); }
    check([...seen].every((s) => !/0/.test(s)), 'it never pops back while Gmail redraws and finishes: ' + [...seen].join(' | '));
    check((await page.$$('tr.zA')).length === 5, 'Gmail removed it for real');
    check(!(await page.$('.natemail-toast--error')), 'no error message');
    check(page.errors.length === 0, 'no page errors ' + page.errors.join('; '));
    await ctx.close();
  }

  // ---- Gmail confirms "archived" but keeps the row: stays hidden, no error ----
  {
    const { ctx, page } = await launch(fakeGmail(6, { keepsRow: true }));
    await page.waitForSelector('tr.natemail-cursor');
    await page.waitForTimeout(300);
    await page.keyboard.press('e');
    await page.waitForTimeout(8600);
    check((await state(page)) === '>1  2  3  4  5', 'confirmed by Gmail: still hidden after 8s: ' + (await state(page)));
    check(!(await page.$('.natemail-toast--error')), 'and no false error');
    check(page.errors.length === 0, 'no page errors ' + page.errors.join('; '));
    await ctx.close();
  }

  // ---- Gmail never archives: row comes back with a message ----
  {
    const { ctx, page } = await launch(fakeGmail(6, { archiveFails: true }));
    await page.waitForSelector('tr.natemail-cursor');
    await page.waitForTimeout(300);
    await page.keyboard.press('e');
    await page.waitForTimeout(100);
    check((await state(page)) === '>1  2  3  4  5', 'row hidden at once');
    await page.waitForTimeout(8300);
    check((await state(page)).replace(/>/g, ' ').trim() === '0  1  2  3  4  5', 'after 8s with no archive, the thread is back: ' + (await state(page)));
    const toast = await page.$eval('.natemail-toast--error', t => t.textContent).catch(() => '');
    check(/hasn't archived/.test(toast), 'and an error says so: ' + toast);
    check(page.errors.length === 0, 'no page errors ' + page.errors.join('; '));
    await ctx.close();
  }

  // ---- Toolbar Archive button (fake Gmail archives instantly here) ----
  {
    const { ctx, page } = await launch();
    await page.waitForSelector('tr.natemail-cursor');
    await page.waitForTimeout(300);
    await page.click('#archive');
    await page.waitForTimeout(300);
    check((await state(page)) === '>1  2  3  4  5', 'Archive button: cursor on the next thread: ' + (await state(page)));
    check(page.errors.length === 0, 'no page errors ' + page.errors.join('; '));
    await ctx.close();
  }
})().catch(e => { console.error('CRASH', e.message); process.exit(1); });
