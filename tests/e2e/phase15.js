// The right-hand side: preview as you move, f to forward, the add-on strip
// hidden, and the layout report (which must never contain mail content).
const { launch, check } = require('./harness');
const fakeGmail = require('./fakegmail');

const ready = async (page) => {
  await page.waitForSelector('[data-natemail-tab="important"][aria-selected="true"]');
  await page.waitForSelector('tr.natemail-cursor');
  await page.waitForTimeout(500);
};
const openSubject = (page) => page.$eval('#pane h2.hP', (h) => h.textContent).catch(() => null);
const opened = (page) => page.evaluate(() => window.opened || []);
const cursor = (page) => page.$eval('tr.natemail-cursor .xT', (x) => x.textContent);

(async () => {
  // ---- Preview as you move ----
  {
    const { ctx, page } = await launch(fakeGmail(8));
    await ready(page);
    check((await opened(page)).length === 0, 'opening a list opens no thread by itself');
    await page.keyboard.press('j');
    await page.waitForTimeout(500);
    check((await openSubject(page)) === 'Subject 1' && (await cursor(page)) === 'Subject 1', 'j shows that thread on the right: ' + (await openSubject(page)));
    for (let i = 0; i < 4; i++) await page.keyboard.press('j');
    await page.waitForTimeout(500);
    check((await openSubject(page)) === 'Subject 5', 'after a burst of j, the thread you landed on shows: ' + (await openSubject(page)));
    check(JSON.stringify(await opened(page)) === '["Subject 1","Subject 5"]', 'threads you only passed were not opened: ' + JSON.stringify(await opened(page)));
    await page.keyboard.press('e');
    await page.waitForTimeout(500);
    check((await openSubject(page)) === 'Subject 6' && (await cursor(page)) === 'Subject 6', 'archive shows the next thread: ' + (await openSubject(page)));
    check(JSON.stringify(await page.evaluate(() => window.archiveCalls)) === '[["Subject 5"]]', 'and archived only the one you were on');
    await page.keyboard.press('ArrowUp');
    await page.waitForTimeout(500);
    check((await openSubject(page)) === 'Subject 4', 'arrow keys preview too: ' + (await openSubject(page)));

    // Turn it off from Cmd+K
    await page.keyboard.press('Control+k');
    await page.waitForSelector('.natemail-palette');
    await page.keyboard.type('preview');
    await page.keyboard.press('Enter');
    await page.waitForTimeout(400);
    const before = (await opened(page)).length;
    await page.keyboard.press('k');
    await page.waitForTimeout(500);
    check((await opened(page)).length === before && (await cursor(page)) === 'Subject 3', 'preview off: moving opens nothing');
    check(page.errors.length === 0, 'no page errors ' + page.errors.join('; '));
    await ctx.close();
  }

  // ---- No reading pane: go back to the list and stop, once ----
  {
    const { ctx, page } = await launch(fakeGmail(6, { noPane: true }));
    await ready(page);
    await page.keyboard.press('j');
    await page.waitForFunction(() => [...document.querySelectorAll('.natemail-toast')].some((t) => /reading pane/.test(t.textContent)), null, { timeout: 4000 })
      .then(() => check(true, 'without a reading pane, natemail says what it needs'))
      .catch(() => check(false, 'without a reading pane, natemail says what it needs'));
    await page.waitForTimeout(400);
    check((await page.$$eval('tr.zA', (rs) => rs.filter((r) => r.getClientRects().length > 0).length)) === 6, 'and puts you back on the list');
    const n = (await opened(page)).length;
    await page.keyboard.press('j');
    await page.waitForTimeout(500);
    check((await opened(page)).length === n, 'and stops previewing for now');
    await ctx.close();
  }

  // ---- f: forward, from the list, typing straight away ----
  {
    const { ctx, page } = await launch(fakeGmail(6));
    await ready(page);
    await page.keyboard.press('f');
    await page.keyboard.type('fyi see below');
    await page.waitForSelector('#forward', { timeout: 5000 });
    await page.waitForTimeout(400);
    check((await openSubject(page)) === 'Subject 0', 'f opened the thread you were on');
    const text = await page.$eval('#forward', (b) => b.textContent);
    check(text === 'fyi see below', 'the forward box opened and holds what you typed: "' + text + '"');
    check(!(await page.evaluate(() => window.gmailKeys)).some((k) => 'fyi see below'.includes(k) && k !== 'f' && k.length === 1), 'none of it reached Gmail as shortcuts');
    await ctx.close();
  }
  {
    const { ctx, page } = await launch(fakeGmail(6));
    await ready(page);
    await page.keyboard.press('j');
    await page.waitForTimeout(500);
    await page.keyboard.press('f');
    await page.waitForSelector('#forward', { timeout: 5000 });
    check((await openSubject(page)) === 'Subject 1', 'f with the thread already showing forwards that thread');
    check(page.errors.length === 0, 'no page errors ' + page.errors.join('; '));
    await ctx.close();
  }

  // ---- Add-on strip on the right is hidden with the other side columns ----
  {
    const { ctx, page } = await launch(fakeGmail(6));
    await ready(page);
    const shown = (id) => page.$eval('#' + id, (el) => getComputedStyle(el).display !== 'none');
    await page.waitForFunction(() => document.getElementById('addons').hasAttribute('data-natemail-panel'), null, { timeout: 4000 }).catch(() => {});
    check(!(await shown('addons')), 'the add-on strip on the right is hidden');
    await page.keyboard.press('Shift+L');
    await page.waitForTimeout(300);
    check((await shown('addons')) && (await shown('sidebar')), 'Shift+L shows every side column again');
    await page.keyboard.press('Shift+L');
    await ctx.close();
  }

  // ---- Layout report: structure only, never mail content ----
  {
    const { ctx, page } = await launch(fakeGmail(6));
    await ctx.grantPermissions(['clipboard-read', 'clipboard-write']).catch(() => {});
    await ready(page);
    await page.keyboard.press('j');
    await page.waitForTimeout(500);
    await page.keyboard.press('Control+k');
    await page.waitForSelector('.natemail-palette');
    await page.keyboard.type('layout report');
    await page.keyboard.press('Enter');
    await page.waitForFunction(() => [...document.querySelectorAll('.natemail-toast')].some((t) => /Layout report copied/.test(t.textContent)), null, { timeout: 4000 });
    const report = await page.evaluate(() => navigator.clipboard.readText()).catch(() => '');
    check(report.startsWith('natemail layout report') && report.split('\n').length > 15, 'report copied: ' + report.split('\n').length + ' lines');
    const leaks = ['Subject', '@', 'Datadog', 'Matt Levine', 'Customer', 'Friend', 'is:important', 'chandler', 'gmail.com'].filter((w) => report.includes(w));
    check(leaks.length === 0, 'no senders, subjects, addresses or searches in it' + (leaks.length ? ': LEAKED ' + leaks.join(', ') : ''));
    check(/role=main/.test(report) && /tr.*\.zA/.test(report) && /"Archive"/.test(report), 'it does describe the page: main area, a sample row, Gmail\'s buttons');
    check(/data-natemail-sidebar.*natemail hides this/.test(report) && /data-natemail-panel.*natemail hides this/.test(report), 'and says what natemail hides, with real sizes');
    check(await page.$eval('#sidebar', (el) => getComputedStyle(el).display === 'none'), 'the side columns are still hidden afterwards');
    await ctx.close();
  }
})().catch((e) => { console.log('CRASH ' + e.message); process.exit(1); });
