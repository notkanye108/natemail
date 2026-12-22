// A search you typed doesn't strand you: the split bar stays, says where you
// are, and Esc or one click goes back. And the thread you're on is obvious.
const { launch, check } = require('./harness');
const fakeGmail = require('./fakegmail');

const ready = async (page) => {
  await page.waitForSelector('[data-natemail-tab="important"][aria-selected="true"]');
  await page.waitForSelector('tr.natemail-cursor');
  await page.waitForTimeout(400);
};
const hash = (page) => page.evaluate(() => decodeURIComponent(location.hash));

(async () => {
  // ---- Search, then back ----
  {
    const { ctx, page } = await launch(fakeGmail(6));
    await ready(page);
    await page.keyboard.press('Tab'); // onto the second split, to check "back" returns there
    await page.waitForFunction(() => !decodeURIComponent(location.hash).includes('is:important'));
    const split = await hash(page);
    const splitName = await page.textContent('.natemail-tab[aria-selected="true"]');
    check(!(await page.$('.natemail-away')), 'on a split: no search chip');

    await page.evaluate(() => { location.hash = '#search/' + encodeURIComponent('invoice from acme'); });
    await page.waitForSelector('.natemail-away');
    check((await page.textContent('.natemail-away')).includes('Search: invoice from acme'), 'a search shows as a chip in the bar: ' + (await page.textContent('.natemail-away')));
    check((await page.$$('.natemail-tab')).length >= 3 && !(await page.$('.natemail-tab[aria-selected="true"]')), 'the splits are still there, none marked as current');
    check((await page.getAttribute('.natemail-away', 'title')) === `Back to ${splitName} (Esc)`, 'the chip says where it goes back to: ' + (await page.getAttribute('.natemail-away', 'title')));

    await page.keyboard.press('Escape');
    await page.waitForFunction((h) => decodeURIComponent(location.hash) === h, split, { timeout: 3000 })
      .then(() => check(true, 'Esc goes back to the split you were on'))
      .catch(async () => check(false, 'Esc goes back to the split you were on: ' + (await hash(page))));
    await page.waitForFunction(() => !document.querySelector('.natemail-away'));
    check(true, 'and the chip is gone');

    // Click the chip; with a thread from the results open
    await page.evaluate(() => { location.hash = '#search/hello'; });
    await page.waitForSelector('.natemail-away');
    await page.waitForTimeout(300);
    await page.keyboard.press('j');
    await page.waitForTimeout(400);
    check((await page.textContent('.natemail-away')).includes('Search: hello'), 'with a result open, the chip still names the search');
    await page.click('.natemail-away');
    await page.waitForFunction((h) => decodeURIComponent(location.hash) === h, split, { timeout: 3000 })
      .then(() => check(true, 'clicking the chip goes back too'))
      .catch(async () => check(false, 'clicking the chip goes back too: ' + (await hash(page))));

    // Esc keeps its other job first
    await page.evaluate(() => { location.hash = '#search/hello'; });
    await page.waitForSelector('.natemail-away');
    await page.waitForTimeout(400);
    await page.keyboard.press('s');
    await page.waitForSelector('tr.natemail-picked');
    await page.keyboard.press('Escape');
    await page.waitForTimeout(300);
    check(!(await page.$('tr.natemail-picked')) && (await hash(page)) === '#search/hello', 'with threads picked, the first Esc only unpicks');
    await page.keyboard.press('Escape');
    await page.waitForFunction((h) => decodeURIComponent(location.hash) === h, split, { timeout: 3000 })
      .then(() => check(true, 'and the next Esc leaves the search'))
      .catch(() => check(false, 'and the next Esc leaves the search'));

    // Tab from a search goes to a split as well
    await page.evaluate(() => { location.hash = '#search/hello'; });
    await page.waitForSelector('.natemail-away');
    await page.keyboard.press('Tab');
    await page.waitForFunction(() => !document.querySelector('.natemail-away'), null, { timeout: 3000 });
    check(Boolean(await page.$('.natemail-tab[aria-selected="true"]')), 'Tab from a search lands on a split');
    check(page.errors.length === 0, 'no page errors ' + page.errors.join('; '));
    await ctx.close();
  }

  // ---- The thread you're on, and picked threads, look clearly different ----
  {
    const { ctx, page } = await launch(fakeGmail(6));
    await ready(page);
    const look = (sel) => page.$eval(sel, (r) => { const c = getComputedStyle(r); return { bg: c.backgroundColor, outline: c.outlineStyle + ' ' + c.outlineWidth, shadow: c.boxShadow, td: getComputedStyle(r.children[0]).backgroundColor }; });
    const plain = await look('tr.zA:not(.natemail-cursor)');
    const cur = await look('tr.natemail-cursor');
    check(cur.bg === 'rgb(201, 220, 255)' && cur.outline === 'solid 2px' && /6px 0px 0px 0px inset/.test(cur.shadow), 'cursor thread: solid blue fill, outline, thick left bar: ' + JSON.stringify(cur));
    check(cur.bg !== plain.bg && cur.td === 'rgba(0, 0, 0, 0)', 'and nothing in the row covers the fill');
    await page.keyboard.press('j');
    await page.keyboard.press('s');
    await page.keyboard.press('j');
    await page.waitForTimeout(300);
    const picked = await look('tr.natemail-picked:not(.natemail-cursor)');
    check(picked.bg === 'rgb(255, 233, 176)', 'a picked thread is amber, not blue: ' + picked.bg);
    await ctx.close();
  }
})().catch((e) => { console.log('CRASH ' + e.message); process.exit(1); });
