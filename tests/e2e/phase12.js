// Hidden app strip, Compose in the tab bar, opening on Important, b = meeting.
const { launch, check } = require('./harness');
(async () => {
  const { ctx, page } = await launch();
  // Stand-in for Google Calendar (this test never talks to Google).
  await ctx.route('https://calendar.google.com/**', (r) => r.fulfill({ contentType: 'text/html', body: '<title>Calendar</title>' }));
  const openedCalendar = async (popup) => {
    const p = await popup;
    await p.waitForURL(/calendar\.google\.com/);
    return p;
  };
  await page.waitForSelector('tr.natemail-cursor');
  const shown = (id) => page.$eval('#' + id, (el) => getComputedStyle(el).display !== 'none');

  // Opens on Important
  await page.waitForSelector('[data-natemail-tab="important"][aria-selected="true"]');
  check(decodeURIComponent(page.url()).includes('#search/in:inbox (is:important)'), 'Gmail opens on the Important split');

  // App strip and sidebar hidden, Shift+L brings both back
  await page.waitForFunction(() => document.getElementById('rail').hasAttribute('data-natemail-rail'));
  check(!(await shown('rail')) && !(await shown('sidebar')), 'app icon strip and sidebar are hidden');
  check(await page.$eval('#sidebar', (s) => s.hasAttribute('data-natemail-sidebar')), 'labels column found by its contents (no Gmail class name needed)');
  check(await page.$eval('#leftcol', (s) => !s.hasAttribute('data-natemail-sidebar')), 'labels column finder stops before swallowing the app strip');
  check(await page.$eval('.natemail-compose', (b) => getComputedStyle(b).backgroundColor) === 'rgb(194, 231, 255)', 'Compose button is light blue');
  await page.keyboard.press('Shift+L');
  await page.waitForFunction(() => getComputedStyle(document.getElementById('rail')).display !== 'none');
  check(await shown('sidebar'), 'Shift+L shows both again');
  await page.keyboard.press('Shift+L');
  await page.waitForFunction(() => getComputedStyle(document.getElementById('rail')).display === 'none');
  check(true, 'Shift+L hides both again');

  // Compose button at the end of the tab bar clicks Gmail's own (hidden) Compose
  const last = await page.$eval('.natemail-tabs', (b) => b.lastElementChild.textContent);
  check(last.includes('Compose'), 'Compose sits at the end of the tab bar');
  await page.evaluate(() => {
    window.composeClicks = 0;
    document.getElementById('gmail-compose').addEventListener('click', () => window.composeClicks++);
  });
  await page.click('.natemail-compose');
  await page.waitForFunction(() => window.composeClicks === 1);
  check(true, "it clicks Gmail's own Compose");

  // b: meeting from the cursor row (list only)
  await page.keyboard.press('Escape');
  await page.keyboard.press('j'); await page.keyboard.press('j'); // row 2: Support + CEO
  let popup = ctx.waitForEvent('page');
  await page.keyboard.press('b');
  let cal = await openedCalendar(popup);
  let url = new URL(cal.url());
  check(url.hostname === 'calendar.google.com' && url.searchParams.get('action') === 'TEMPLATE', 'b opens Google Calendar new-event page');
  check(url.searchParams.get('add') === 'help@pylon.example,ceo@customer.com', 'guests are everyone on the thread: ' + url.searchParams.get('add'));
  check(url.searchParams.get('text') === 'Subject 2', 'title is the subject: ' + url.searchParams.get('text'));
  check((url.searchParams.get('details') || '').endsWith('#all/' + (1002).toString(16)), 'description links back to the thread: ' + url.searchParams.get('details'));
  check(!(await page.evaluate(() => gmailKeys)).includes('b'), "Gmail's own b (snooze) never fires");
  await cal.close();

  // b with the thread open: includes people only shown in the thread, minus me
  await page.keyboard.press('Enter');
  await page.waitForSelector('h2.hP');
  await page.evaluate(() => document.getElementById('pane').insertAdjacentHTML('beforeend', '<span email="cc.person@other.com">cc</span>'));
  popup = ctx.waitForEvent('page');
  await page.keyboard.press('b');
  cal = await openedCalendar(popup);
  url = new URL(cal.url());
  const guests = url.searchParams.get('add').split(',');
  check(guests.join(',') === 'help@pylon.example,ceo@customer.com,cc.person@other.com', 'open thread: its own people plus Cc, nobody from other threads, not you: ' + guests);
  await cal.close();

  check(page.errors.length === 0, 'no page errors ' + page.errors.join('; '));
  await ctx.close();
})().catch(e => { console.error('CRASH', e.message); process.exit(1); });
