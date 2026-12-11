// Typing guard (keys typed while a text box opens) and hiding the sidebar.
const { launch, check } = require('./harness');
(async () => {
  const { ctx, page } = await launch();
  await page.waitForSelector('tr.natemail-cursor');
  const cursor = () => page.$eval('tr.natemail-cursor .xT', x => x.textContent);
  const settle = () => page.waitForTimeout(250);

  // Sidebar hidden by default
  await page.waitForFunction(() => getComputedStyle(document.getElementById('sidebar')).display === 'none', null, { timeout: 3000 }).catch(() => {});
  check(await page.$eval('#sidebar', s => getComputedStyle(s).display) === 'none', 'sidebar is hidden by default');
  await page.keyboard.press('Shift+L');
  await page.waitForFunction(() => getComputedStyle(document.getElementById('sidebar')).display !== 'none');
  check(true, 'Shift+L shows it');
  await page.keyboard.press('Shift+L');
  await page.waitForFunction(() => getComputedStyle(document.getElementById('sidebar')).display === 'none');
  check(true, 'Shift+L hides it again');

  // Compose: type straight away, before Gmail's box exists
  await page.keyboard.press('c');
  await page.keyboard.type('hello leslie, see you');
  await page.waitForSelector('#compose');
  await settle();
  check(await page.$eval('#compose', b => b.textContent) === 'hello leslie, see you', 'everything typed during the delay lands in the compose box: "' + await page.$eval('#compose', b => b.textContent) + '"');
  check(!(await page.evaluate(() => window.labelMenuOpened)), "the l's never opened Gmail's label menu");
  check(await cursor() === 'Subject 0', 'j/k/s/e in the text never moved or archived anything');
  check(await page.$$eval('tr.zA', r => r.length) === 6, 'no thread archived');
  await page.keyboard.type(' later');
  check(await page.$eval('#compose', b => b.textContent) === 'hello leslie, see you later', 'typing continues normally once the box is open');
  await page.evaluate(() => document.getElementById('compose').remove());
  await page.evaluate(() => document.activeElement.blur());

  // Backspace while held
  await page.keyboard.press('c');
  await page.keyboard.type('hix');
  await page.keyboard.press('Backspace');
  await page.waitForSelector('#compose');
  await settle();
  check(await page.$eval('#compose', b => b.textContent) === 'hi', 'Backspace while waiting removes a held letter');
  await page.evaluate(() => document.getElementById('compose').remove());
  await page.evaluate(() => document.activeElement.blur());

  // Reply with a thread open
  await page.keyboard.press('Enter');
  await page.waitForSelector('h2.hP');
  await page.evaluate(() => document.activeElement.blur());
  await page.keyboard.press('r');
  await page.keyboard.type('thanks all');
  await page.waitForSelector('#reply');
  await settle();
  check(await page.$eval('#reply', b => b.textContent) === 'thanks all', 'reply: typed text lands in the reply box');
  await page.evaluate(() => document.getElementById('reply').remove());
  await page.evaluate(() => document.activeElement.blur());

  // Fast Gmail (box already there): nothing is held
  await page.evaluate(() => (window.boxDelay = 0));
  await page.keyboard.press('c');
  await page.waitForSelector('#compose');
  await page.keyboard.type('quick');
  check(await page.$eval('#compose', b => b.textContent) === 'quick', 'fast Gmail: typing works directly');
  await page.evaluate(() => document.getElementById('compose').remove());
  await page.evaluate(() => document.activeElement.blur());

  // No text box ever opens: held keys are dropped with a message, shortcuts work after
  await page.evaluate(() => (window.boxDelay = 99999));
  await page.keyboard.press('c');
  await page.keyboard.type('zz');
  const t = await (await page.waitForSelector('.natemail-toast:has-text("No text box opened")', { timeout: 12000 })).textContent();
  check(t.includes('zz'), 'if no box opens, natemail says what it dropped');
  const before = await cursor();
  await page.keyboard.press('j');
  await settle();
  check(await cursor() !== before, 'shortcuts work again afterwards');

  // r with no thread open isn't held (j right after still moves)
  await page.evaluate(() => (location.hash = '#inbox'));
  await page.evaluate(() => { document.getElementById('pane').innerHTML = ''; });
  await settle();
  const c0 = await cursor();
  await page.keyboard.press('r');
  await page.keyboard.press('j');
  await settle();
  check(await cursor() !== c0, 'r in the list (no thread open) does not hold the next key');

  check(page.errors.length === 0, 'no page errors ' + page.errors.join('; '));
  await ctx.close();
})().catch(e => { console.error('CRASH', e.message); process.exit(1); });
