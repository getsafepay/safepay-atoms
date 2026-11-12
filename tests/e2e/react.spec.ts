import { expect, test, Page, Frame } from '@playwright/test';
import { createLiveSession, createTracker, INSUFFICIENT_FUNDS_AMOUNT, LiveSession } from './live-session';
import { LIVE_DECLINE_CARDS, REGRESSION_CARDS, TestCard } from './test-cards';
import {
  DECLINE_CASES,
  expectOnlyCallback,
  LIVE_SETTLE_MS,
  MOCK_SETTLE_MS,
  needsNewerDrops,
  NEEDS_NEWER_DROPS_REASON,
  sendDeclineFromMockedDrops,
} from './decline-cases';

const useRealDrops = process.env.USE_REAL_DROPS === '1';
const dropsEnv = (process.env.DROPS_ENV || 'sandbox').toLowerCase();

const waitForFrameUrl = async (page: Page, substring: string): Promise<Frame> => {
  const existing = page.frames().find((f) => f.url().includes(substring) && f.url() !== 'about:blank');
  if (existing) return existing;
  const navigated = page.waitForEvent('framenavigated', (f) => f.url().includes(substring));
  const attached = page.waitForEvent('frameattached', (f) => f.url().includes(substring));
  return Promise.race([navigated, attached]);
};

const createMockDropsPage = (label: string) => `
<!doctype html>
<html>
  <body>
    <div id="stub-${label}">Mocked ${label}</div>
    <script>
      (function () {
        const resolveExactOrigin = (value) => {
          if (!value) return null;
          try {
            const origin = new URL(value, window.location.href).origin;
            return origin === 'null' ? null : origin;
          } catch { return null; }
        };
        const parentOrigin =
          resolveExactOrigin(new URL(window.location.href).searchParams.get('parentOrigin')) ||
          resolveExactOrigin(document.referrer);
        const sendEvent = (name, detail) => {
          if (!parentOrigin) return;
          window.parent.postMessage({ type: 'safepay-inframe-event', name, detail }, parentOrigin);
        };
        window.__messageLog = { received: [], counts: {}, lastProps: null, lastPropMessageId: null, parentOrigin };
        sendEvent('safepay-inframe__ready');
        window.addEventListener('message', (event) => {
          const data = event.data || {};
          if (!parentOrigin || event.origin !== parentOrigin) return;
          if (!data.type) return;
          const id = data.messageId || 'no-id';
          window.__messageLog.received.push(data);
          window.__messageLog.counts[id] = (window.__messageLog.counts[id] || 0) + 1;
          if (data.type === 'safepay-property-update') {
            window.__messageLog.lastProps = data.properties;
            window.__messageLog.lastPropMessageId = id;
          }
          if (data.messageId) {
            sendEvent('safepay-inframe__ack', { messageId: data.messageId, status: 'ok' });
          }
          sendEvent('safepay-inframe__messages-processed');
        });
      })();
    </script>
  </body>
</html>`;

const renderHost = async (page: Page) => {
  await page.goto('/');
  await page.waitForFunction(() => (window as any).__reactHostReady === true);
};

test.describe('Safepay React components (CardCapture + PayerAuthentication)', () => {
  test('reports a CardCapture startup failure when Drops loads without sending ready', async ({ page }) => {
    test.skip(useRealDrops, 'Runs only with mocked drops');
    test.skip(!process.env.BETTER_STACK_CHECKOUT_RUM_TOKEN, 'Requires a stub RUM application token');
    // Expose the bootstrap queue through a stub script so this test can check the event
    // payload without sending data to Better Stack.
    await page.route('https://betterstack.net/b.js?*', (route) => route.fulfill({
      contentType: 'application/javascript',
      headers: { 'access-control-allow-origin': '*' },
      body: 'window.safepayRumEvents = window.betterstack.q;',
    }));
    // Load the iframe successfully and withhold ready to exercise the pre-dispatch timeout.
    await page.route('**/cardlink*', (route) => route.fulfill({ contentType: 'text/html', body: '<p>Never sends ready</p>' }));
    await page.clock.install();
    await renderHost(page);
    await page.evaluate(() => {
      const host = window as any;
      // Simulate a merchant tag and verify that Safepay's failure goes to its own iframe.
      host.__merchantRum = [];
      host.betterstack = (...args: unknown[]) => host.__merchantRum.push(args);
      host.__reactHost.setCardProps({
        environment: 'sandbox',
        authToken: 'not-for-telemetry',
        tracker: 'track_588224f3-5beb-423a-b1ff-aaabedc04855',
      });
    });
    const frame = page.frameLocator('iframe[src*="/cardlink"]');
    await expect(frame.getByText('Never sends ready')).toBeAttached();
    const src = await page.locator('iframe[src*="/cardlink"]').getAttribute('src');
    const attemptId = new URL(src!).searchParams.get('attempt_id');
    expect(attemptId).toMatch(/^[A-Za-z0-9_-]{21}$/);

    await expect(page.locator('iframe[title="Safepay checkout diagnostics"]')).toHaveCount(0);
    const scriptRequest = page.waitForRequest((request) => request.url() ===
      `https://betterstack.net/b.js?t=${encodeURIComponent(process.env.BETTER_STACK_CHECKOUT_RUM_TOKEN!)}`);
    await page.clock.runFor(11000);
    await scriptRequest;
    const rum = await (await page.locator('iframe[title="Safepay checkout diagnostics"]').elementHandle()).contentFrame();
    if (!rum) throw new Error('Safepay RUM frame was not created');
    await rum.waitForFunction(() => (window as any).safepayRumEvents);
    const events = await rum.evaluate(() => (window as any).safepayRumEvents);
    expect(events).toEqual([['config', { crossDomainCookie: false }], ['init', { autoPageview: false, environment: 'sandbox' }], ['track', 'cardcapture_startup_timeout', {
      source: 'atoms',
      attempt_id: attemptId,
      environment: 'sandbox',
      tracker: 'track_588224f3-5beb-423a-b1ff-aaabedc04855',
      last_step: 'iframe_loaded',
    }]]);
    expect(await page.evaluate(() => (window as any).__merchantRum)).toEqual([]);
  });

  test('renders components and creates iframes when credentials are set', async ({ page }) => {
    await renderHost(page);

    await page.evaluate(() => {
      (window as any).__reactHost.setCardProps({ environment: 'sandbox', authToken: 'tok', tracker: 'trk' });
      (window as any).__reactHost.setPayerAuthProps({ environment: 'sandbox', authToken: 'tok', tracker: 'trk', user: '' });
    });

    await expect(page.locator('iframe[src*="/drops/cardlink"]')).toHaveCount(1);
    await expect(page.locator('iframe[src*="/drops/authlink"]')).toHaveCount(1);
  });

  test('passes updated props to drops iframes', async ({ page }) => {
    test.skip(useRealDrops, 'Runs only with mocked drops');

    const tracker = 'trk_react';
    const authToken = 'secret_react';
    const user = 'user_react';

    const fulfillMock = async (route: any) => {
      const url = route.request().url();
      await route.fulfill({
        status: 200, contentType: 'text/html',
        body: createMockDropsPage(url.includes('authlink') ? 'authlink' : 'cardlink'),
      });
    };
    await page.route('**/cardlink*', fulfillMock);
    await page.route('**/authlink*', fulfillMock);

    await renderHost(page);

    await page.evaluate(
      ({ tracker, authToken, user }) => {
        (window as any).__reactHost.setCardProps({ environment: 'sandbox', authToken, tracker });
        (window as any).__reactHost.setPayerAuthProps({ environment: 'sandbox', authToken, tracker, user });
      },
      { tracker, authToken, user }
    );

    await page.waitForSelector('iframe[src*="/drops/cardlink"]', { state: 'attached' });
    await page.waitForSelector('iframe[src*="/drops/authlink"]', { state: 'attached' });

    const cardFrame = await waitForFrameUrl(page, '/drops/cardlink');
    const authFrame = await waitForFrameUrl(page, '/drops/authlink');

    await cardFrame.waitForFunction(() => Boolean((window as any).__messageLog?.lastPropMessageId));
    await authFrame.waitForFunction(() => Boolean((window as any).__messageLog?.lastPropMessageId));

    const cardProps = await cardFrame.evaluate(() => (window as any).__messageLog.lastProps);
    const authProps = await authFrame.evaluate(() => (window as any).__messageLog.lastProps);

    expect(cardProps).toMatchObject({ environment: 'sandbox', tracker, authToken, validationEvent: 'submit' });
    expect(authProps).toMatchObject({ environment: 'sandbox', tracker, authToken, user });
  });

  test('onProceedToAuthentication callback fires and modal shows', async ({ page }) => {
    test.skip(useRealDrops, 'Runs only with mocked drops');

    await page.route('**/cardlink*', async (r) =>
      r.fulfill({ status: 200, contentType: 'text/html', body: createMockDropsPage('cardlink') })
    );
    await page.route('**/authlink*', async (r) =>
      r.fulfill({ status: 200, contentType: 'text/html', body: createMockDropsPage('authlink') })
    );

    await renderHost(page);

    await page.evaluate(() => {
      (window as any).__reactHost.setCardProps({ environment: 'sandbox', authToken: 'tok', tracker: 'trk' });
      (window as any).__reactHost.setPayerAuthProps({ environment: 'sandbox', authToken: 'tok', tracker: 'trk', user: '' });
    });

    const cardFrame = await waitForFrameUrl(page, '/drops/cardlink');
    await cardFrame.waitForFunction(() => Boolean((window as any).__messageLog?.lastPropMessageId));

    await cardFrame.evaluate(() => {
      const parentOrigin = new URL(
        new URL(window.location.href).searchParams.get('parentOrigin') || document.referrer
      ).origin;
      window.parent.postMessage(
        { type: 'safepay-inframe-event', name: 'safepay-inframe__proceed__authentication',
          detail: { accessToken: 'ddc_token', deviceDataCollectionURL: 'https://example.test/ddc' } },
        parentOrigin
      );
    });

    await expect(page.locator('#threeds-modal')).toHaveClass(/show/);
    await page.waitForFunction(() => Boolean((window as any).__atomsCallbacks.proceedToAuthentication));

    const authFrame = page.frame({ url: /\/drops\/authlink/ });
    if (!authFrame) throw new Error('authlink frame not found');
    await authFrame.waitForFunction(() => Boolean((window as any).__messageLog?.lastPropMessageId));

    const authProps = await authFrame.evaluate(() => (window as any).__messageLog.lastProps);
    expect(authProps?.deviceDataCollectionJWT).toBe('ddc_token');
    expect(authProps?.deviceDataCollectionURL).toBe('https://example.test/ddc');

    await authFrame.evaluate(() => {
      const parentOrigin = new URL(
        new URL(window.location.href).searchParams.get('parentOrigin') || document.referrer
      ).origin;
      window.parent.postMessage(
        { type: 'safepay-inframe-event', name: 'safepay-inframe__cardinal-3ds__success', detail: { status: 'ok' } },
        parentOrigin
      );
    });

    await expect(page.locator('#threeds-modal')).toHaveClass(/hide/);
    await page.waitForFunction(() => Boolean((window as any).__atomsCallbacks.success));
  });

  for (const c of DECLINE_CASES) {
    test(c.title, async ({ page }) => {
      test.skip(useRealDrops, 'Runs only with mocked drops');

      await page.route('**/cardlink*', async (r) =>
        r.fulfill({ status: 200, contentType: 'text/html', body: createMockDropsPage('cardlink') })
      );
      await page.route('**/authlink*', async (r) =>
        r.fulfill({ status: 200, contentType: 'text/html', body: createMockDropsPage('authlink') })
      );

      await renderHost(page);

      await page.evaluate((declinedHandler) => {
        (window as any).__reactHost.setCardProps({ environment: 'sandbox', authToken: 'tok', tracker: 'trk' });
        (window as any).__reactHost.setPayerAuthProps({
          environment: 'sandbox',
          authToken: 'tok',
          tracker: 'trk',
          user: '',
          declinedHandler,
        });
      }, c.declinedHandler);

      await page.waitForSelector('iframe[src*="/drops/authlink"]', { state: 'attached' });

      await sendDeclineFromMockedDrops(page, c);
      await expectOnlyCallback(page, c, { timeout: 5_000, settleMs: MOCK_SETTLE_MS });
    });
  }
});

// Points both components at a live tracker, enters the card and submits it.
const submitLiveCard = async (
  page: Page,
  session: LiveSession,
  tracker: string,
  card: TestCard,
  { declinedHandler = false }: { declinedHandler?: boolean } = {}
) => {
  await page.evaluate(
    ({ authToken, tracker, user, env, declinedHandler }) => {
      (window as any).__reactHost.setCardProps({ environment: env, authToken, tracker });
      (window as any).__reactHost.setPayerAuthProps({ environment: env, authToken, tracker, user, declinedHandler });
    },
    { authToken: session.authToken, tracker, user: session.user, env: session.env, declinedHandler }
  );

  const cardFrame = await waitForFrameUrl(page, 'cardlink');
  await cardFrame.waitForLoadState('domcontentloaded');

  await cardFrame.getByPlaceholder(/Card number/i).fill(card.number);
  await cardFrame.getByPlaceholder(/^MM$/i).fill(card.expiry.mm);
  await cardFrame.getByPlaceholder(/^YY$/i).fill(card.expiry.yy);
  await cardFrame.getByPlaceholder(/CVV/i).fill(card.cvv);

  await page.evaluate(() => (window as any).__reactHost.submitCard());
};

// Waits for the step-up challenge and answers it with the Cardinal test code.
const completeLiveChallenge = async (page: Page) => {
  await page.waitForFunction(
    () => Boolean((window as any).__atomsCallbacks.proceedToAuthentication),
    { timeout: 20_000 }
  );
  await expect(page.locator('#threeds-modal')).toHaveClass(/show/);

  const challengeFrame = page
    .frameLocator('iframe').nth(1)
    .frameLocator('#threeds_challenge_iframe')
    .frameLocator('iframe');

  await challengeFrame.getByPlaceholder('Enter Code Here').waitFor({ state: 'visible', timeout: 60_000 });
  await challengeFrame.getByPlaceholder('Enter Code Here').fill('1234');
  await challengeFrame.getByRole('button', { name: 'SUBMIT' }).click();
};

const waitForCallback = (page: Page, name: string, timeout: number) =>
  page.waitForFunction((name) => Boolean((window as any).__atomsCallbacks[name]), name, { timeout });

test.describe(`live regression against ${dropsEnv} drops (React components)`, () => {
  test.skip(!useRealDrops, 'Opt-in: set USE_REAL_DROPS=1 and X_SFPY_MERCHANT_SECRET to run against a live backend');

  let session: LiveSession;

  test.beforeAll(async () => {
    session = await createLiveSession();
  });

  for (const card of REGRESSION_CARDS) {
    test(`${card.scenario}: ${card.description}`, async ({ page }) => {
      if (card.flow === 'step-up') test.setTimeout(120_000);

      const tracker = await createTracker(session);

      await renderHost(page);
      await submitLiveCard(page, session, tracker, card);

      if (card.flow === 'frictionless') {
        await waitForCallback(page, card.outcome === 'proceed' ? 'frictionless' : 'unavailable', 20_000);
      } else {
        await completeLiveChallenge(page);
        await waitForCallback(page, card.outcome === 'proceed' ? 'success' : 'failure', 30_000);
      }
    });
  }
});

// Authentication succeeds, then the issuer declines the authorization with
// response code 51 (insufficient funds).
test.describe(`live declines against ${dropsEnv} drops (React components)`, () => {
  test.skip(!useRealDrops, 'Opt-in: set USE_REAL_DROPS=1 and X_SFPY_MERCHANT_SECRET to run against a live backend');

  let session: LiveSession;

  test.beforeAll(async () => {
    session = await createLiveSession();
  });

  for (const c of DECLINE_CASES) {
    test(c.title, async ({ page }) => {
      test.fixme(needsNewerDrops(c), NEEDS_NEWER_DROPS_REASON);
      if (c.flow === 'step-up') test.setTimeout(120_000);

      const tracker = await createTracker(session, { amount: INSUFFICIENT_FUNDS_AMOUNT });

      await renderHost(page);
      await submitLiveCard(page, session, tracker, LIVE_DECLINE_CARDS[c.flow], { declinedHandler: c.declinedHandler });
      if (c.flow === 'step-up') await completeLiveChallenge(page);

      await expectOnlyCallback(page, c, { timeout: 30_000, settleMs: LIVE_SETTLE_MS, tracker });
    });
  }
});
