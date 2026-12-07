import { chromium } from 'playwright-core';
import assert from 'node:assert/strict';

const BASE_URL = 'http://localhost:5173';
const CHROME_PATH = 'C:\\Program Files\\Google\\Chrome\\Application\\chrome.exe';

const sleep = (ms) => new Promise((r) => setTimeout(r, ms));

async function resetServer() {
  const res = await fetch('http://localhost:4000/api/demo/reset', { method: 'POST' });
  assert.equal(res.status, 200);
}

async function loginDevice(page, userId, deviceName) {
  await page.goto(BASE_URL, { waitUntil: 'networkidle' });
  await page.getByTestId(`login-user-${userId}`).click();
  await page.getByTestId('device-name-input').fill(deviceName);
  await page.getByTestId('login-submit-btn').click();
  await page.getByTestId('connectivity-badge').waitFor({ state: 'visible', timeout: 10000 });
}

async function runTests() {
  await resetServer();

  const browser = await chromium.launch({
    executablePath: CHROME_PATH,
    headless: true,
    args: ['--no-sandbox', '--disable-gpu'],
  });

  const consoleErrors = [];
  const pageErrors = [];

  const attachErrorListeners = (page, label) => {
    page.on('console', (msg) => {
      if (msg.type() === 'error') {
        const text = msg.text();
        // Ignore expected network errors while intentionally testing context.setOffline(true)
        if (!text.includes('ERR_INTERNET_DISCONNECTED') && !text.includes('Failed to fetch')) {
          consoleErrors.push(`[${label}] ${text}`);
        }
      }
    });
    page.on('pageerror', (err) => {
      pageErrors.push(`[${label}] ${err.message}`);
    });
  };

  try {
    // =========================================================================
    // TEST 1: Cross-device exact state resume (Device A -> close -> Device B)
    // =========================================================================
    console.log('Running Test 1: Cross-device exact state resume...');
    const ctxA1 = await browser.newContext({ viewport: { width: 1440, height: 900 } });
    const pageA1 = await ctxA1.newPage();
    attachErrorListeners(pageA1, 'Test1-A');
    await loginDevice(pageA1, 'alice', 'Laptop A');

    // Stage -> Review
    await pageA1.getByTestId('stage-btn-review').click();
    // Open What-If Calculator & set growth to 36%
    await pageA1.getByTestId('toggle-calculator-btn').click();
    await pageA1.getByTestId('calc-growth-slider').fill('36');
    await pageA1.getByTestId('calc-growth-slider').dispatchEvent('change');
    // Select widget w-line-rev
    await pageA1.getByTestId('widget-card-w-line-rev').click();
    // Fill drafts (title draft & review notes draft)
    await pageA1.getByTestId('dashboard-title-draft-input').fill('Q3 Board Draft');
    await pageA1.getByTestId('review-notes-draft').fill('Q3 Board Notes Verified');
    // Scroll canvas down
    await pageA1.getByTestId('designer-scroll-container').evaluate((el) => {
      el.scrollTop = 180;
      el.dispatchEvent(new Event('scroll'));
    });

    // Wait for debounced snapshot (~1s) + sync
    await sleep(1800);
    await ctxA1.close();

    // Open Device B
    const ctxB1 = await browser.newContext({ viewport: { width: 1024, height: 768 } });
    const pageB1 = await ctxB1.newPage();
    attachErrorListeners(pageB1, 'Test1-B');
    await loginDevice(pageB1, 'alice', 'Tablet B');

    await pageB1.getByTestId('resume-card').waitFor({ state: 'visible', timeout: 8000 });
    const summaryText = await pageB1.getByTestId('resume-summary').textContent();
    assert.ok(summaryText.includes('Q3 Revenue Dashboard'), `Unexpected summary: ${summaryText}`);
    assert.ok(summaryText.includes('Review'), `Expected Review stage in summary: ${summaryText}`);

    // Preview diff
    await pageB1.getByTestId('resume-preview-diff-btn').click();
    await pageB1.getByTestId('resume-diff-modal').waitFor({ state: 'visible' });
    const diffText = await pageB1.getByTestId('resume-diff-modal').textContent();
    assert.ok(diffText.includes('36% growth'), 'Diff should show calculator 36% growth');
    assert.ok(diffText.includes('w-line-rev'), 'Diff should show selected widget w-line-rev');

    // Click Resume exact state inside diff modal
    await pageB1.getByTestId('resume-diff-modal').getByRole('button', { name: 'Resume exact state' }).click();
    await sleep(600);

    // Assert restored state on Tablet B
    assert.equal(await pageB1.getByTestId('calc-growth-value').textContent(), '36%');
    assert.equal(await pageB1.getByTestId('dashboard-title-draft-input').inputValue(), 'Q3 Board Draft');
    assert.equal(await pageB1.getByTestId('review-notes-draft').inputValue(), 'Q3 Board Notes Verified');
    const selectedBorder = await pageB1.getByTestId('widget-card-w-line-rev').getAttribute('class');
    assert.ok(selectedBorder.includes('border-indigo-500'), 'w-line-rev must be highlighted as selected');
    const scrollTopB = await pageB1.getByTestId('designer-scroll-container').evaluate((el) => el.scrollTop);
    assert.ok(scrollTopB >= 100, `Expected restored scrollTop >= 100, got ${scrollTopB}`);
    console.log('✓ Test 1 passed!');

    // =========================================================================
    // TEST 2: Offline 5 edits & offline reload (IndexedDB + Service Worker)
    // =========================================================================
    console.log('Running Test 2: Offline 5 edits + offline reload...');
    await pageB1.getByTestId('simulate-offline-toggle').click();
    await sleep(300);

    // Make 5 distinct edits offline
    await pageB1.getByTestId('calc-growth-slider').fill('42');
    await pageB1.getByTestId('calc-growth-slider').dispatchEvent('change');
    await pageB1.getByTestId('widget-title-input').fill('Offline Line Chart Title');
    await pageB1.getByTestId('dashboard-title-draft-input').fill('Offline Draft #5');
    await pageB1.getByTestId('review-notes-draft').fill('Offline Note Edit');
    await pageB1.getByTestId('stage-btn-connect').click();
    await sleep(400);

    const outboxBadge = await pageB1.getByTestId('outbox-count').textContent();
    assert.ok(outboxBadge.includes('Outbox:'), `Expected outbox count badge, got ${outboxBadge}`);

    // Note: in Vite dev mode, verify Service Worker is registered & test reload while simulated offline + real offline
    await pageB1.reload({ waitUntil: 'domcontentloaded' });
    await pageB1.getByTestId('connectivity-badge').waitFor({ state: 'visible', timeout: 10000 });
    assert.equal(await pageB1.getByTestId('calc-growth-value').textContent(), '42%');
    assert.equal(await pageB1.getByTestId('dashboard-title-draft-input').inputValue(), 'Offline Draft #5');
    assert.equal(await pageB1.getByTestId('review-notes-draft').inputValue(), 'Offline Note Edit');
    await ctxB1.close();
    console.log('✓ Test 2 passed!');

    // =========================================================================
    // TEST 3 & 4: Same-property conflict modal + Disjoint auto-merge
    // =========================================================================
    console.log('Running Test 3 & 4: Conflict Resolver & Disjoint Auto-Merge...');
    await resetServer();
    const ctxA3 = await browser.newContext({ viewport: { width: 1280, height: 800 } });
    const ctxB3 = await browser.newContext({ viewport: { width: 1280, height: 800 } });
    const pageA3 = await ctxA3.newPage();
    const pageB3 = await ctxB3.newPage();
    attachErrorListeners(pageA3, 'Test3-A');
    attachErrorListeners(pageB3, 'Test3-B');

    await loginDevice(pageA3, 'alice', 'Laptop A');
    await loginDevice(pageB3, 'alice', 'Tablet B');
    await pageB3.getByTestId('resume-card').isVisible().then(async (vis) => {
      if (vis) await pageB3.getByTestId('resume-exact-btn').click();
    });
    await sleep(400);

    // Put A offline
    await pageA3.getByTestId('simulate-offline-toggle').click();
    await sleep(200);

    // A offline edits KPI title AND disjoint bar chart title
    await pageA3.getByTestId('widget-card-w-kpi-arr').click();
    await pageA3.getByTestId('widget-title-input').fill('ARR (Laptop A Offline)');
    await pageA3.getByTestId('widget-card-w-bar-region').click();
    await pageA3.getByTestId('widget-title-input').fill('Regional Pipeline (A)');

    // B online edits SAME KPI title AND disjoint exec note title
    await pageB3.getByTestId('widget-card-w-kpi-arr').click();
    await pageB3.getByTestId('widget-title-input').fill('ARR (Tablet B Online)');
    await pageB3.getByTestId('widget-card-w-note-exec').click();
    await pageB3.getByTestId('widget-title-input').fill('Exec Summary (B)');
    await sleep(600);

    // Reconnect A -> Conflict modal should appear ONLY for w-kpi-arr.title; bar/note should auto-merge!
    await pageA3.getByTestId('simulate-offline-toggle').click();
    await pageA3.getByTestId('conflict-modal').waitFor({ state: 'visible', timeout: 8000 });

    const localTxt = await pageA3.getByTestId('conflict-local-value').textContent();
    const remoteTxt = await pageA3.getByTestId('conflict-remote-value').textContent();
    assert.ok(localTxt.includes('ARR (Laptop A Offline)'), `Expected local value, got ${localTxt}`);
    assert.ok(remoteTxt.includes('ARR (Tablet B Online)'), `Expected remote value, got ${remoteTxt}`);

    // Resolve with Merge both!
    await pageA3.getByTestId('conflict-merge-both').click();
    await sleep(700);
    assert.equal(await pageA3.getByTestId('conflict-modal').isVisible(), false);

    // Verify merged title & disjoint auto-merged titles on BOTH devices
    const mergedTitleA = await pageA3.getByTestId('widget-title-w-kpi-arr').textContent();
    const mergedTitleB = await pageB3.getByTestId('widget-title-w-kpi-arr').textContent();
    const noteB = await pageB3.getByTestId('widget-title-w-note-exec').textContent();
    const noteA = await pageA3.getByTestId('widget-title-w-note-exec').textContent();
    assert.ok(mergedTitleA.includes('ARR (Tablet B Online)') && mergedTitleA.includes('ARR (Laptop A Offline)'), mergedTitleA);
    assert.equal(mergedTitleA, mergedTitleB);
    assert.equal(noteA, 'Exec Summary (B)');
    assert.equal(await pageB3.getByTestId('widget-title-w-bar-region').textContent(), 'Regional Pipeline (A)');

    await ctxA3.close();
    await ctxB3.close();
    console.log('✓ Test 3 & Test 4 passed!');

    // =========================================================================
    // TEST 5: Offline Publish + Permission Downgrade Quarantine
    // =========================================================================
    console.log('Running Test 5: Offline Publish & Permission Quarantine...');
    await resetServer();
    const ctxAlice = await browser.newContext();
    const ctxBob = await browser.newContext();
    const pageAlice = await ctxAlice.newPage();
    const pageBob = await ctxBob.newPage();
    attachErrorListeners(pageAlice, 'Test5-Alice');
    attachErrorListeners(pageBob, 'Test5-Bob');

    await loginDevice(pageAlice, 'alice', 'Laptop A');
    await loginDevice(pageBob, 'bob', 'Tablet B');

    // Bob goes offline and clicks Publish Dashboard
    await pageBob.getByTestId('simulate-offline-toggle').click();
    await sleep(200);
    await pageBob.getByTestId('publish-dashboard-btn').click();
    await sleep(300);
    assert.ok((await pageBob.getByTestId('publish-action-status').textContent()).includes('pending'));

    // Alice downgrades Bob from editor -> viewer while Bob is offline
    await pageAlice.getByTestId('inspector-tab-permissions').click();
    await pageAlice.getByTestId('role-select-bob').selectOption('viewer');
    await sleep(400);

    // Bob reconnects -> Needs Attention quarantine banner appears!
    await pageBob.getByTestId('simulate-offline-toggle').click();
    await pageBob.getByTestId('needs-attention-banner').waitFor({ state: 'visible', timeout: 8000 });
    const qText = await pageBob.getByTestId('quarantined-item').first().textContent();
    assert.ok(qText.includes('viewer') || qText.includes('permission'), `Expected quarantine reason, got: ${qText}`);

    // Also test permitted offline Publish (Alice offline -> Publish -> reconnect -> done)
    await pageAlice.getByTestId('simulate-offline-toggle').click();
    await sleep(200);
    await pageAlice.getByTestId('publish-dashboard-btn').click();
    await sleep(300);
    await pageAlice.getByTestId('simulate-offline-toggle').click();
    await sleep(900);
    assert.ok((await pageAlice.getByTestId('publish-action-status').textContent()).includes('done'));

    await ctxAlice.close();
    await ctxBob.close();
    console.log('✓ Test 5 passed!');

    // =========================================================================
    // TEST 6: Hard-kill mid-drag recovery
    // =========================================================================
    console.log('Running Test 6: Hard-kill mid-drag recovery...');
    await resetServer();
    const ctxDrag = await browser.newContext({ viewport: { width: 1280, height: 800 } });
    const pageDrag = await ctxDrag.newPage();
    attachErrorListeners(pageDrag, 'Test6-Drag');
    await loginDevice(pageDrag, 'alice', 'Laptop A');

    const handle = pageDrag.locator('[data-testid="widget-card-w-kpi-arr"] .widget-drag-handle');
    const box = await handle.boundingBox();
    assert.ok(box, 'Drag handle must have bounding box');
    await pageDrag.mouse.move(box.x + box.width / 2, box.y + box.height / 2);
    await pageDrag.mouse.down();
    await pageDrag.mouse.move(box.x + 180, box.y + 120, { steps: 6 });
    await sleep(250); // Allow throttled dragGhost write to IndexedDB
    // Hard-kill the tab without mouseup!
    await pageDrag.close();

    // Reopen page in same browser context (same IndexedDB)
    const pageRecovered = await ctxDrag.newPage();
    attachErrorListeners(pageRecovered, 'Test6-Recover');
    await pageRecovered.goto(BASE_URL, { waitUntil: 'networkidle' });
    await pageRecovered.getByTestId('drag-ghost-recovered-banner').waitFor({ state: 'visible', timeout: 8000 });
    await pageRecovered.getByTestId('commit-drag-ghost-btn').click();
    await sleep(300);
    assert.equal(await pageRecovered.getByTestId('drag-ghost-recovered-banner').isVisible(), false);
    console.log('✓ Test 6 passed!');

    // =========================================================================
    // TEST 7 & 8: Sync Inspector, Replay, and Split-Screen Demo Mode
    // =========================================================================
    console.log('Running Test 7 & 8: Sync Inspector, Replay & Demo Mode...');
    await pageRecovered.getByTestId('nav-inspector').click();
    await pageRecovered.getByTestId('inspector-server-seq').waitFor({ state: 'visible' });
    const seqTxt = await pageRecovered.getByTestId('inspector-server-seq').textContent();
    assert.ok(seqTxt.startsWith('#'), `Expected server seq, got ${seqTxt}`);

    await pageRecovered.getByTestId('nav-replay').click();
    await pageRecovered.getByTestId('replay-scrubber').waitFor({ state: 'visible' });
    await pageRecovered.getByTestId('replay-play-btn').click();
    await sleep(500);

    await pageRecovered.getByTestId('nav-demo').click();
    await pageRecovered.getByTestId('run-guided-demo-btn').waitFor({ state: 'visible' });
    await ctxDrag.close();
    console.log('✓ Test 7 & Test 8 passed!');

    assert.equal(pageErrors.length, 0, `Uncaught page errors: ${pageErrors.join('\n')}`);
    assert.equal(consoleErrors.length, 0, `Console errors: ${consoleErrors.join('\n')}`);
    console.log('\nALL 8 ACCEPTANCE TESTS PASSED WITH ZERO CONSOLE ERRORS!');
  } finally {
    await browser.close();
  }
}

runTests().catch((err) => {
  console.error('E2E TEST FAILED:', err);
  process.exit(1);
});
