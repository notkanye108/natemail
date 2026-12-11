// Smoothness: how much work natemail does per key press in a long inbox,
// and that rapid keys are never dropped.
const { launch, check } = require('./harness');
const fakeGmail = require('./fakegmail');

(async () => {
  const { ctx, page } = await launch(fakeGmail(120));
  await page.waitForSelector('tr.natemail-cursor');
  await page.waitForTimeout(400);

  // Count what natemail makes Gmail do: checkbox clicks (each one makes real
  // Gmail redraw its toolbar) and full scans of the list. The content script
  // runs in an isolated world, so the test can't wrap its functions; scans
  // are counted through natemail's perf log instead (localStorage flag on,
  // "scan:" lines counted from the console).
  const scanLogs = [];
  page.on('console', (m) => { if (m.text().startsWith('[natemail] scan:')) scanLogs.push(m.text()); });
  await page.evaluate(() => {
    window.cbClicks = 0;
    document.addEventListener('click', (e) => { if (!e.isTrusted && e.target.closest('.cb')) window.cbClicks++; }, true);
    localStorage.setItem('natemail:perf', '1');
  });

  const cursor = () => page.$eval('tr.natemail-cursor .xT', (x) => x.textContent);
  const ticked = () => page.$$eval('tr.zA', (rs) => rs.filter((r) => r.querySelector('.cb').getAttribute('aria-checked') === 'true').map((r) => r.querySelector('.xT').textContent));

  // 40 j presses as fast as Playwright can send them.
  const scansBefore = scanLogs.length;
  for (let i = 0; i < 40; i++) await page.keyboard.press('j');
  const atOnce = await cursor();
  const work = { cbClicks: await page.evaluate(() => window.cbClicks), scans: scanLogs.length - scansBefore };
  console.log(`INFO 40 x j: ${work.cbClicks} checkbox clicks, ${work.scans} list scans`);
  check(atOnce === 'Subject 40', 'no key dropped: cursor on Subject 40 right away: ' + atOnce);
  check(work.cbClicks <= 2, `Gmail checkboxes clicked at most twice during the burst (was ${work.cbClicks})`);
  check(work.scans <= 5, `list scans during the burst (was ${work.scans}) — the row cache should absorb nearly all of them`);

  await page.waitForTimeout(400);
  check(JSON.stringify(await ticked()) === '[]', 'moving ticks nothing in Gmail (the tick waits until an action needs it): ' + JSON.stringify(await ticked()));

  // Key straight after moving: the archive must hit the cursor thread only.
  await page.keyboard.press('j');
  await page.keyboard.press('e');
  await page.waitForTimeout(400);
  const visible = await page.$$eval('tr.zA', (rs) => rs.filter((r) => r.getClientRects().length > 0).map((r) => r.querySelector('.xT').textContent));
  check(!visible.includes('Subject 41') && visible.includes('Subject 40'), 'j then e at once: Subject 41 hidden right away, Subject 40 untouched');
  await page.waitForFunction(() => document.querySelectorAll('tr.zA').length === 119, null, { timeout: 12000, polling: 100 });
  const gone = await page.$$eval('tr.zA .xT', (xs) => xs.map((x) => x.textContent));
  check(!gone.includes('Subject 41') && gone.includes('Subject 40') && gone.length === 119, 'after the Undo window, Gmail archived Subject 41 only');

  // Mouse on Gmail's toolbar right after moving: ticks are up to date first.
  // (After archiving 41 the cursor is on 42, so j moves to 43.)
  check((await cursor()) === 'Subject 42', 'after archiving, the cursor is on the next thread: ' + (await cursor()));
  await page.keyboard.press('j');
  await page.click('#archive');
  await page.waitForTimeout(400);
  const gone2 = await page.$$eval('tr.zA .xT', (xs) => xs.map((x) => x.textContent));
  const missing = ['Subject 40', 'Subject 42', 'Subject 43', 'Subject 44'].filter((s) => !gone2.includes(s));
  check(JSON.stringify(missing) === '["Subject 43"]' && gone2.length === 118, 'j then toolbar Archive at once: archives Subject 43 only; missing: ' + missing.join(', ') + ' (' + gone2.length + ' rows)');

  check(page.errors.length === 0, 'no page errors ' + page.errors.join('; '));
  await ctx.close();
})().catch((e) => { console.error('CRASH', e.message); process.exit(1); });
