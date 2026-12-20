// Render deck.html: per-slide 1920x1080 screenshots + 11-page PDF.
// usage: node deck/print.cjs
const path = require('path');
const fs = require('fs');
const { chromium } = (() => { try { return require('playwright-core') } catch { return require(path.join(__dirname, '..', 'video', 'pipeline', 'node_modules', 'playwright-core')) } })();   // npm i in video/pipeline provides it

(async () => {
  const dir = __dirname;
  const html = 'file:///' + path.join(dir, 'deck.html').replace(/\\/g, '/');
  const out = path.join(dir, '_check');
  fs.mkdirSync(out, { recursive: true });
  const browser = await chromium.launch({ channel: 'chrome' });
  try {
    const page = await browser.newPage({ viewport: { width: 1920, height: 1080 } });
    await page.goto(html, { waitUntil: 'load' });
    await page.evaluate(() => document.fonts && document.fonts.ready);
    const slides = await page.$$('section.slide');
    // overflow report: any descendant whose box leaves the slide, or scrollable content
    const report = await page.evaluate(() => [...document.querySelectorAll('section.slide')].map((s, i) => {
      const r = s.getBoundingClientRect();
      const bad = [];
      let maxBottom = 0;
      const small = new Set();
      s.querySelectorAll('*').forEach(el => {
        const b = el.getBoundingClientRect();
        if (b.width === 0 && b.height === 0) return;
        if (!el.closest('.foot')) maxBottom = Math.max(maxBottom, b.bottom - r.top);
        if (b.right - r.left > 1792 && getComputedStyle(el).position !== 'absolute') bad.push('pastMargin:' + el.tagName + '.' + el.className + ':' + Math.round(b.right - r.left));
        const hasText = [...el.childNodes].some(n => n.nodeType === 3 && n.textContent.trim());
        const fs = parseFloat(getComputedStyle(el).fontSize);
        if (hasText && fs < 24) small.add(el.tagName + '.' + el.className + ':' + fs);
        if (b.right > r.right + 1 || b.bottom > r.bottom + 1 || b.left < r.left - 1 || b.top < r.top - 1) bad.push(el.tagName + '.' + el.className);
        if (el.scrollWidth > el.clientWidth + 2 && getComputedStyle(el).overflow === 'hidden') bad.push('clip:' + el.tagName + '.' + el.className);
      });
      return { slide: i + 1, h: Math.round(r.height), contentBottom: Math.round(maxBottom), overFoot: maxBottom > 1000, bad: bad.slice(0, 5), small: [...small] };
    }));
    for (const x of report) console.log(JSON.stringify(x));
    for (let i = 0; i < slides.length; i++) {
      const f = path.join(out, 'p' + String(i + 1).padStart(2, '0') + '.png');
      await slides[i].screenshot({ path: f });
    }
    await page.emulateMedia({ media: 'print' });
    await page.pdf({ path: path.join(dir, 'MEkit-Sponsor-deck.pdf'), width: '1920px', height: '1080px', printBackground: true, margin: { top: 0, right: 0, bottom: 0, left: 0 }, preferCSSPageSize: true });
    console.log('slides:', slides.length);
  } finally {
    await browser.close();
  }
})();
