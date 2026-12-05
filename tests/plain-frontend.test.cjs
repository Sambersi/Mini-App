'use strict';

const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('fs');
const path = require('path');
const express = require('express');
const { createPlainFrontendRouter } = require('../src/http/plainFrontend');
const { findChrome, openBrowser } = require('./helpers/chrome.cjs');
const frontend = path.resolve(__dirname, '../app/frontend/plain');

async function serve(t) {
  const app = express();
  app.use(express.json());
  app.get('/api/v2/user/1234', (req, res) => res.json({ username: 'Тестовый игрок', numeric_id: 42, balance: '9007199254740993', card_balance: 120, account_level: 4, df_balance: 100, topStatus: 'Player' }));
  app.get('/api/fortune/tickets/1234', (req, res) => res.json({ tickets: 2 }));
  let nextIsMega = false;
  const sectors = ['100', '250', '500', '750', '1000', '2000', '3000', '5000'];
  app.get('/api/v2/bonus/status/1234', (req, res) => res.json({
    spin: nextIsMega ? '2' : '1', availableIn: 0, progress: nextIsMega ? 2 : 1,
    megaEvery: 3, intervalSeconds: 10, nextIsMega, version: '1', sectors,
  }));
  app.post('/api/v2/bonus/spin', (req, res) => {
    const mega = nextIsMega;
    nextIsMega = !mega;
    res.json({ spin: mega ? '3' : '2', progress: mega ? 0 : 2, availableIn: 0, megaEvery: 3,
      intervalSeconds: 10, nextIsMega, version: '1', sectors, isMega: mega, amount: '250', sector: 1,
      resultSectors: sectors, nominal: '250' });
  });
  app.get('/api/admin/check/1234', (req, res) => res.json({ isAdmin: true }));
  app.post('/api/admin/session', (req, res) => res.status(req.body.password === 'fixture' ? 200 : 401).json({ token: 'fixture-session' }));
  app.get('/api/admin/tech/overview', (req, res) => res.json({ players: '1', balances: [], apiMemoryBytes: 1048576 }));
  app.post('/api/admin/tech/promos/preview', (req, res) => res.sendFile(path.resolve(__dirname, '../images/promo_fat.png')));
  app.post('/api/admin/tech/promos', (req, res) => res.status(req.body.template === 'fat' ? 201 : 400).json({ success: true }));
  app.post('/api/v2/promo', (req, res) => res.json({ prizeAmount: '250', prizeType: 'balance' }));
  app.get('/api/v2/links', (req, res) => res.json({ privacyPolicy: 'https://fixture.example/privacy' }));
  app.get('/api/admin/logs/double', (req, res) => res.json({
    pages: 1, rows: [{ round_id: 'fixture-round', start_ts: 1700000000000, status: 'finished', participants_count: 1 }],
  }));
  app.get('/api/admin/logs/double/round/fixture-round', (req, res) => res.json({
    round: { start_ts: 1700000000000 }, bets: [], chats: [], participants: [],
  }));
  app.get('/api/admin/logs/finance', (req, res) => res.json({ rows: [], pages: 1 }));
  app.get('/api/admin/logs/journals', (req, res) => res.json([
    { id: 'messages', label: 'Сообщения', hasTime: true, fields: { message_text: 'Текст' } },
  ]));
  app.get('/api/admin/logs/journals/messages', (req, res) => {
    const page = Number(req.query.page);
    const message = req.query.value ?? (page === 1 ? '<b>Первая запись</b>' : 'Вторая запись');
    res.json({ rows: [{ ts: 1700000000000, message_text: message }], page, hasNext: page === 1 });
  });
  app.use('/v2', createPlainFrontendRouter(frontend));
  app.use((req, res) => res.type('html').send('<html>React fallback</html>'));
  const server = app.listen(0, '127.0.0.1');
  await new Promise(resolve => server.once('listening', resolve));
  t.after(() => new Promise(resolve => server.close(resolve)));
  return 'http://127.0.0.1:' + server.address().port;
}

test('all active Mini App pages exclude dependent scripts from Rocket Loader and version local CSS/JS', () => {
  const pages = ['index.html', ...['profile', 'referrals', 'donate', 'play', 'more', 'admin', 'market'].map(name => 'pages/' + name + '/index.html')];
  for (const file of pages) {
    const html = fs.readFileSync(path.join(frontend, file), 'utf8');
    for (const tag of html.match(/<script\b[^>]*src=[^>]*>/g) || []) {
      assert.match(tag, /data-cfasync="false"\s+src=/, file);
    }
    for (const match of html.matchAll(/(?:src|href)="([^"#]+\.(?:css|js)(?:\?[^"#]*)?)"/g)) {
      if (match[1].startsWith('https:')) continue;
      assert.match(match[1], /\?v=/, file);
      const asset = path.resolve(path.dirname(path.join(frontend, file)), match[1].split('?')[0]);
      assert.ok(fs.existsSync(asset), file + ': missing asset ' + match[1]);
    }
  }
});

test('CSS has self-hosted fonts, valid WOFF2 assets and licenses, without blocking external imports', () => {
  const css = fs.readFileSync(path.join(frontend, 'style.css'), 'utf8');
  assert.doesNotMatch(css, /@import|fonts\.googleapis\.com|fonts\.gstatic\.com/);
  const fonts = [...css.matchAll(/url\((\.\/fonts\/[^)]+\.woff2)\)/g)];
  assert.equal(fonts.length, 12);
  for (const font of fonts) {
    assert.equal(fs.readFileSync(path.join(frontend, font[1])).subarray(0, 4).toString(), 'wOF2');
  }
  for (const name of ['montserrat', 'unbounded', 'daysone']) {
    assert.match(fs.readFileSync(path.join(frontend, 'fonts', name + '-OFL.txt'), 'utf8'), /SIL OPEN FONT LICENSE/i);
  }
});

test('static responses have correct MIME types and missing Mini App assets cannot return React HTML', async t => {
  const base = await serve(t);
  const html = await fetch(base + '/v2/');
  assert.equal(html.status, 200);
  assert.match(html.headers.get('cache-control'), /no-cache.*no-transform/);
  const css = await fetch(base + '/v2/style.css?v=test');
  assert.match(css.headers.get('content-type'), /text\/css/);
  const js = await fetch(base + '/v2/bind.js?v=test');
  assert.match(js.headers.get('content-type'), /javascript/);
  for (const name of ['missing.css', 'missing.js']) {
    const response = await fetch(base + '/v2/' + name);
    assert.equal(response.status, 404);
    assert.deepEqual(await response.json(), { error: 'Mini App resource not found' });
  }
});

test('desktop browser renders and loads profile when Google Fonts, Rocket Loader and Telegram SDK are unavailable',
  { skip: !findChrome(), timeout: 30000 }, async t => {
    const base = await serve(t);
    const browser = await openBrowser({
      blockedUrls: ['*fonts.googleapis.com*', '*fonts.gstatic.com*', '*cloudflare*', '*telegram.org/js/*'],
      viewport: { width: 1024, height: 490, mobile: false },
    });
    t.after(() => browser.close());
    const launch = new URLSearchParams({ user: JSON.stringify({ id: 1234 }) });
    await browser.navigate(base + '/v2/#tgWebAppData=' + encodeURIComponent(String(launch)));
    await browser.waitFor('document.getElementById("nickname")?.textContent === "Тестовый игрок"');
    assert.equal(await browser.evaluate('getComputedStyle(document.body).backgroundColor'), 'rgb(24, 15, 42)');
    assert.equal(await browser.evaluate('getComputedStyle(document.querySelector(".profile-card")).display'), 'flex');
    assert.equal(await browser.evaluate('document.getElementById("ticket-count").textContent'), '2');
    assert.equal(await browser.evaluate('document.querySelector(".bottom-nav").getBoundingClientRect().bottom <= innerHeight'), true);
    assert.equal(await browser.evaluate('document.querySelector(".scroll-content").scrollHeight > document.querySelector(".scroll-content").clientHeight'), true);
    await browser.evaluate('document.querySelector(".profile-card__help").click()');
    assert.equal(await browser.evaluate('document.getElementById("modalOverlay").classList.contains("active")'), true);
    await browser.evaluate('document.getElementById("modalClose").click()');
    assert.equal(await browser.evaluate('document.getElementById("modalOverlay").classList.contains("active")'), false);
    assert.equal(browser.events.filter(e => e.method === 'Runtime.exceptionThrown').length, 0);
  });


test('mobile player profile preserves exact balances and opens the journal with working filters and pagination',
  { skip: !findChrome(), timeout: 30000 }, async t => {
    const base = await serve(t);
    const browser = await openBrowser({
      blockedUrls: ['*telegram.org/js/*'],
      initScript: 'window.Telegram={WebApp:{ready(){},expand(){},initData:"fixture",openLink(url){window.policyOpened=url},initDataUnsafe:{user:{id:1234}}}};',
    });
    t.after(() => browser.close());
    await browser.navigate(base + '/v2/pages/profile/');
    await browser.waitFor('document.getElementById("nickname")?.textContent === "Тестовый игрок"');
    assert.equal(await browser.evaluate('document.getElementById("pf-amount").textContent.replace(/\\s/g, "")'), '9007199254740993');
    assert.equal(await browser.evaluate('!!document.getElementById("card-amount")'), false);
    await browser.waitFor('document.getElementById("ticket-count").textContent === "2"');
    assert.equal(await browser.evaluate('document.getElementById("ticket-count").textContent'), '2');
    const widths = await browser.evaluate('[...document.querySelectorAll(".profile-card,.currency-card,.bonus-shell,.action-card:not(.hidden),.bottom-nav")].map(node=>node.getBoundingClientRect().width)');
    assert.equal(new Set(widths).size, 1);
    assert.ok(await browser.evaluate(`(() => {
      const promo = document.querySelector('.profile-admin .action-card__title');
      const channel = document.querySelector('#channel-open').closest('.action-card').querySelector('.action-card__title');
      return Math.abs(promo.getBoundingClientRect().left - channel.getBoundingClientRect().left) < 1;
    })()`));
    assert.ok(await browser.evaluate(`(() => {
      const card = document.querySelector('[aria-labelledby="fortune-title"] .bonus-card');
      const bounds = card.getBoundingClientRect();
      const button = card.querySelector('button').getBoundingClientRect();
      return Math.abs((button.left - bounds.left) - (bounds.right - button.right)) < 1;
    })()`));
    await browser.waitFor('document.getElementById("bonus-btn")?.textContent === "Забрать бонус"');
    assert.equal(await browser.evaluate('document.querySelectorAll("#bonus-preview .wheel-label").length'), 8);
    assert.equal(await browser.evaluate('getComputedStyle(document.getElementById("bonus-preview")).animationName'), 'wheelSpin');
    assert.equal(await browser.evaluate('document.querySelectorAll("#bonus-progress span").length'), 5);
    assert.equal(await browser.evaluate('document.querySelectorAll("#bonus-progress .bonus-card__progress-bar--filled").length'), 2);
    for (const title of ['Бонусное колесо', 'Мегаколесо']) {
      if (title === 'Мегаколесо') {
        assert.equal(await browser.evaluate('document.querySelectorAll("#bonus-progress .bonus-card__progress-bar--filled").length'), 5);
        assert.match(await browser.evaluate('getComputedStyle(document.getElementById("bonus-btn")).backgroundImage'), /linear-gradient/);
        assert.ok(await browser.evaluate(`(() => {
          const button = document.getElementById('bonus-btn');
          const card = button.closest('.bonus-card');
          const fortune = document.querySelector('[aria-labelledby="fortune-title"] .bonus-card');
          const bottomGap = (container, control) => container.getBoundingClientRect().bottom - control.getBoundingClientRect().bottom;
          const bonusGap = bottomGap(card, button);
          const fortuneGap = bottomGap(fortune, fortune.querySelector('button'));
          return Math.abs(bonusGap - 20) <= 1 && Math.abs(fortuneGap - bonusGap) < 1;
        })()`));
      }
      await browser.evaluate('document.getElementById("bonus-btn").click()');
      assert.equal(await browser.evaluate('document.getElementById("wheel-title").textContent'), title);
      assert.equal(await browser.evaluate('document.querySelectorAll("#bonus-preview .wheel-peg").length'), 0);
      assert.equal(await browser.evaluate('document.querySelectorAll("#wheel-disc .wheel-peg").length'), title === 'Мегаколесо' ? 0 : 8);
      if (title === 'Бонусное колесо') {
        await browser.waitFor('Math.abs(parseFloat(document.getElementById("wheel-arrow").style.transform.slice(7))) > 1');
        assert.equal(await browser.evaluate('document.getElementById("bonus-dialog").classList.contains("is-spin")'), false);
      }
      await browser.evaluate('document.getElementById("wheel-spin").click()');
      if (title === 'Бонусное колесо') {
        await browser.waitFor('Math.abs(parseFloat(document.getElementById("wheel-arrow").style.transform.slice(7))) > 1');
      } else {
        await browser.waitFor('document.querySelectorAll(".wheel-lamp").length === 15 && !!document.querySelector(".wheel-lamp.is-lit")');
        assert.equal(await browser.evaluate('document.querySelectorAll("#bonus-progress .bonus-card__progress-bar--filled").length'), 5);
      }
      await browser.waitFor('!document.getElementById("wheel-reward").classList.contains("hidden")');
      assert.equal(await browser.evaluate('document.querySelectorAll(".wheel-lamp.is-lit").length'), 0);
      assert.equal(await browser.evaluate(`(() => {
        const angle = parseFloat(document.getElementById('wheel-disc').style.transform.slice(7));
        return (angle % 360 + 360) % 360;
      })()`), 315);
      assert.equal(await browser.evaluate('document.getElementById("wheel-amount").textContent'), '250');
      assert.equal(await browser.evaluate('getComputedStyle(document.querySelector(".wheel-reward__pf")).color'), 'rgb(239, 255, 58)');
      await browser.evaluate('document.getElementById("wheel-done").click()');
    }
    assert.equal(await browser.evaluate('document.querySelectorAll("#bonus-progress .bonus-card__progress-bar--filled").length'), 0);
    assert.equal(await browser.evaluate('document.getElementById("bonus-btn").classList.contains("bonus-card__btn--mega")'), false);
    for (const tab of ['market', 'donate', 'play', 'profile', 'more']) {
      await browser.evaluate(`document.querySelector('.bottom-nav a[href*="/${tab}/"]').click()`);
      await browser.waitFor(`location.pathname.includes('/${tab}/') && document.readyState === 'complete'`);
    }
    await browser.waitFor('!document.getElementById("more-tech").classList.contains("hidden") && !document.getElementById("more-links").classList.contains("hidden")');
    assert.equal(await browser.evaluate('document.querySelectorAll(".more-list > details").length'), 4);
    await browser.evaluate('document.querySelector("#referrals summary").click()');
    assert.equal(await browser.evaluate('document.getElementById("referrals").open && location.pathname.includes("/more/")'), true);
    assert.equal(await browser.evaluate('document.querySelector(".bottom-nav a").getAttribute("href")'), '../market/');
    await browser.evaluate('document.querySelector("#settings summary").click(); document.querySelector("#wheel-sound-enabled").click()');
    assert.equal(await browser.evaluate('localStorage.getItem("fbot-wheel-sound")'), 'off');
    await browser.evaluate('document.querySelector("#wheel-sound-enabled").click()');
    assert.equal(await browser.evaluate('localStorage.getItem("fbot-wheel-sound")'), 'on');
    assert.equal(await browser.evaluate('document.getElementById("privacy-link").href'), 'https://fixture.example/privacy');
    await browser.evaluate('document.getElementById("privacy-link").click()');
    assert.equal(await browser.evaluate('window.policyOpened'), 'https://fixture.example/privacy');
    assert.equal(await browser.evaluate('location.pathname.includes("/more/")'), true);
    await browser.evaluate('document.querySelector("#promo summary").click()');
    assert.equal(await browser.evaluate(`(() => {
      const button = document.getElementById('promo-submit');
      const panel = document.getElementById('more-links');
      const bounds = button.getBoundingClientRect();
      return button.disabled && bounds.height >= 44 && bounds.bottom <= panel.getBoundingClientRect().bottom;
    })()`), true);
    await browser.evaluate(`(() => {
      const input = document.getElementById('promo-code');
      input.value = 'код';
      input.dispatchEvent(new Event('input'));
    })()`);
    assert.equal(await browser.evaluate('document.getElementById("promo-submit").classList.contains("promo-submit--ready")'), true);
    await browser.evaluate('document.getElementById("promo-submit").click()');
    await browser.waitFor('document.getElementById("promo-result").textContent.includes("250 PF")');
    assert.equal(await browser.evaluate('document.getElementById("promo-submit").disabled'), true);
    await browser.evaluate('document.getElementById("more-tech").click()');
    await browser.waitFor('document.readyState === "complete" && !!document.getElementById("tech-password")');
    await browser.evaluate('document.getElementById("tech-password").value = "fixture"; document.getElementById("tech-login").requestSubmit()');
    await browser.waitFor('document.getElementById("tech-content").textContent.includes("Статистика")');
    await browser.evaluate('document.querySelector("[data-tech=manage]").click()');
    await browser.waitFor('Array.from(document.querySelectorAll("#tech-content button")).some(button => button.textContent === "Создать промокод")');
    await browser.evaluate(`(() => {
      Array.from(document.querySelectorAll("#tech-content button")).find(button => button.textContent === "Создать промокод").click();
      const form = document.querySelector("#tech-detail-body form");
      Object.assign(form.elements.name, { value: 'FIXTURE' });
      form.elements.count.value = '2';
      form.elements.amount.value = '250';
      form.elements.template.value = 'fat';
      form.requestSubmit();
    })()`);
    await browser.waitFor('document.querySelector(".tech-promo-image")?.naturalWidth > 0');
    await browser.evaluate('document.querySelector("#tech-detail-footer button").click()');
    await browser.waitFor('document.getElementById("tech-status").textContent.includes("Промокод создан")');
    await browser.evaluate('document.querySelector("[data-tech=logs]").click()');
    await browser.waitFor('document.getElementById("logs-body")?.textContent.includes("Нет записей")');
    await browser.evaluate('document.getElementById("mode-double").click()');
    await browser.waitFor('!!document.querySelector("[data-round]")');
    await browser.evaluate('document.querySelector("[data-round]").click()');
    await browser.waitFor('document.getElementById("tech-detail-body").textContent.includes("Ставок")');
    assert.equal(await browser.evaluate('document.getElementById("tech-detail").getBoundingClientRect().height > 100'), true);
    await browser.evaluate('document.getElementById("tech-detail-close").click()');
    assert.equal(await browser.evaluate('!!document.querySelector("[data-round]")'), true);
    await browser.evaluate('document.getElementById("mode-journals").click()');
    await browser.waitFor('document.getElementById("logs-body")?.textContent.includes("<b>Первая запись</b>")');
    assert.equal(await browser.evaluate('!!document.querySelector("#logs-body b")'), false);
    await browser.evaluate('document.getElementById("logs-next").click()');
    await browser.waitFor('document.getElementById("logs-body")?.textContent.includes("Вторая запись")');
    await browser.evaluate(`(() => {
      document.getElementById('journal-field').value = 'message_text';
      document.getElementById('journal-value').value = 'Поиск';
      document.getElementById('journal-filters').requestSubmit();
    })()`);
    await browser.waitFor('document.getElementById("logs-body")?.textContent.includes("Поиск")');
    assert.equal(browser.events.filter(e => e.method === 'Runtime.exceptionThrown').length, 0);
  });
