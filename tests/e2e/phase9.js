// One selection model for mouse and keyboard: click, Shift+click,
// Ctrl/Cmd+click, hover, and clicking near the bottom of the screen.
const { launch, check } = require('./harness');
const fakeGmail = require('./fakegmail');

(async () => {
  const { ctx, page } = await launch(fakeGmail(30), { fast: false });
  await page.waitForSelector('tr.natemail-cursor');
  await page.waitForTimeout(300);

  const row = (n) => `tr.zA:has([data-thread-id="#thread-f:${1000 + n}"])`;
  const cursor = () => page.$eval('tr.natemail-cursor .xT', (x) => x.textContent.replace('Subject ', ''));
  // Threads Gmail has ticked (what its actions will hit), as numbers.
  const ticked = () => page.$$eval('tr.zA', (rs) => rs.filter((r) => r.querySelector('.cb').getAttribute('aria-checked') === 'true').map((r) => r.querySelector('.xT').textContent.replace('Subject ', '')).join(','));
  const settle = () => page.waitForTimeout(350);
  const opened = () => page.$eval('#pane', (p) => (p.querySelector('h2') || {}).textContent || '');

  // Click, then keyboard continues from there
  await page.click(row(3) + ' .xT');
  await settle();
  check((await cursor()) === '3' && (await ticked()) === '3', 'click thread 3: it has the cursor and is the one selected');
  await page.keyboard.press('j');
  await settle();
  check((await cursor()) === '4', 'then j: cursor on the thread right after it (4): ' + (await cursor()));

  // Shift+click range
  await page.click(row(2) + ' .xT');
  await settle();
  const before = await opened();
  await page.click(row(5) + ' .xT', { modifiers: ['Shift'] });
  await settle();
  check((await ticked()) === '2,3,4,5', 'click 2, Shift+click 5: 2 to 5 selected: ' + (await ticked()));
  check((await opened()) === before, 'Shift+click does not open the thread');
  check((await cursor()) === '5', 'cursor on the Shift+clicked thread');

  // Ctrl+click adds one
  await page.click(row(8) + ' .xT', { modifiers: ['Control'] });
  await settle();
  check((await ticked()) === '2,3,4,5,8', 'Ctrl+click 8: added, the others stay: ' + (await ticked()));
  await page.click(row(4) + ' .xT', { modifiers: ['Control'] });
  await settle();
  check((await ticked()) === '2,3,5,8', 'Ctrl+click 4 again: just that one drops out: ' + (await ticked()));

  // Plain click clears picks; archive hits the clicked thread
  await page.click(row(10) + ' .xT');
  await settle();
  check((await ticked()) === '10', 'plain click 10: only 10 selected now: ' + (await ticked()));
  await page.keyboard.press('e');
  await settle();
  const left = await page.$$eval('tr.zA', (rs) => rs.filter((r) => r.getClientRects().length > 0).map((r) => r.querySelector('.xT').textContent.replace('Subject ', '')));
  check(!left.includes('10') && left.length === 29, 'e hides the clicked thread (10) only, at once');
  check((await cursor()) === '11', 'and the cursor moves to the next one (11): ' + (await cursor()));
  await page.waitForFunction(() => document.querySelectorAll('tr.zA').length === 29, null, { timeout: 12000, polling: 100 });
  const leftAll = await page.$$eval('tr.zA .xT', (xs) => xs.map((x) => x.textContent.replace('Subject ', '')));
  check(!leftAll.includes('10') && leftAll.length === 29, 'once the Undo window closes, Gmail has archived 10 for real');

  // Picks with s, then a click and an immediate e: only the clicked thread goes
  await page.keyboard.press('s'); await page.keyboard.press('j'); await page.keyboard.press('s');
  await settle();
  check((await ticked()) === '11,12', 'picked 11 and 12 with s');
  await page.click(row(15) + ' .xT');
  await page.keyboard.press('e');
  await settle();
  const left2 = await page.$$eval('tr.zA', (rs) => rs.filter((r) => r.getClientRects().length > 0).map((r) => r.querySelector('.xT').textContent.replace('Subject ', '')));
  check(!left2.includes('15') && left2.includes('11') && left2.includes('12') && left2.length === 28, 'click 15 then e at once: 15 hidden, the old picks 11/12 are not');
  await page.waitForFunction(() => document.querySelectorAll('tr.zA').length === 28, null, { timeout: 12000, polling: 100 });
  const left2All = await page.$$eval('tr.zA .xT', (xs) => xs.map((x) => x.textContent.replace('Subject ', '')));
  check(!left2All.includes('15') && left2All.includes('11') && left2All.includes('12') && left2All.length === 28, 'once the window closes, Gmail archived 15 only');

  // Ctrl+click from plain cursor mode keeps the cursor thread too
  await page.click(row(1) + ' .xT');
  await settle();
  await page.click(row(3) + ' .xT', { modifiers: ['Control'] });
  await settle();
  check((await ticked()) === '1,3', 'click 1, Ctrl+click 3: both selected: ' + (await ticked()));
  await page.keyboard.press('Escape');
  await settle();

  // Hover does nothing
  const c0 = await cursor();
  await page.hover(row(6) + ' .xT');
  await page.mouse.move(5, 5);
  await settle();
  check((await cursor()) === c0, 'hover then move away: cursor unchanged (' + c0 + ')');

  // Clicking a thread cut off at the bottom brings it fully into view
  const y = await page.evaluate((sel) => {
    const r = document.querySelector(sel);
    window.scrollTo(0, r.getBoundingClientRect().top + window.scrollY - window.innerHeight + 10);
    return window.innerHeight - 5;
  }, row(20));
  await page.mouse.click(300, y);
  await settle();
  const vis = await page.$eval('tr.natemail-cursor', (r) => { const b = r.getBoundingClientRect(); return { n: r.querySelector('.xT').textContent, top: b.top, bottom: b.bottom, h: innerHeight }; });
  check(vis.n === 'Subject 20' && vis.top >= 0 && vis.bottom <= vis.h, `click a half-hidden thread: it scrolls fully into view (${vis.n}, bottom ${Math.round(vis.bottom)} of ${vis.h})`);

  check(page.errors.length === 0, 'no page errors ' + page.errors.join('; '));
  await ctx.close();
})().catch((e) => { console.error('CRASH', e.message); process.exit(1); });
