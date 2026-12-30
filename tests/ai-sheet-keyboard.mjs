import assert from 'node:assert/strict';
import { spawn } from 'node:child_process';
import { chromium } from 'playwright';
// The AI sheet on an iPhone: it leaves room above, and the keyboard only takes space from the conversation.
const shots = process.env.SHOTS;
const server = spawn('npm', ['run', 'dev:web', '--', '--host', '127.0.0.1', '--port', '5197', '--strictPort'], { stdio: 'ignore' });
const phones = [
  { name: 'zoom', width: 320, height: 568, top: 20, bottom: 0, keyboard: 253 },
  { name: 'se', width: 375, height: 667, top: 20, bottom: 0, keyboard: 260 },
  { name: 'pro', width: 402, height: 874, top: 62, bottom: 34, keyboard: 336 },
  { name: 'max', width: 440, height: 956, top: 62, bottom: 34, keyboard: 346 },
];
let browser;
try {
  browser = await chromium.launch();
  for (let i = 0; ; i++) { try { await fetch('http://127.0.0.1:5197'); break; } catch (error) { if (i >= 40) throw error; await new Promise((resolve) => setTimeout(resolve, 250)); } }
  const check = async (phone, native) => {
    const context = await browser.newContext({ viewport: { width: phone.width, height: phone.height }, hasTouch: true, isMobile: true, locale: 'es-ES', deviceScaleFactor: shots ? 2 : 1 });
    const page = await context.newPage();
    await page.route('**/api/**', (route) => route.fulfill({ json: { providers: { codex: { connected: true } }, models: {} } }));
    if (native) await page.addInitScript(() => {
      // Just enough of the iPhone app: its platform name and a bridge that records the page lock.
      window.locks = [];
      localStorage.setItem('notehub-api-origin', location.origin);
      window.webkit = { messageHandlers: { bridge: { postMessage() {} } } };
      window.Capacitor = { PluginHeaders: [{ name: 'NoteHubNative', methods: ['permission', 'openSettings', 'sync', 'refreshActivity', 'syncWorkout', 'pendingActions', 'acknowledge', 'pendingNavigation', 'acknowledgeNavigation', 'authGet', 'authSet', 'authRemove', 'keyboardLock', 'setTheme'].map((name) => ({ name, rtype: 'promise' })).concat([{ name: 'addListener', rtype: 'callback' }]) }],
        nativePromise: async (_, method, options) => { if (method === 'keyboardLock') window.locks.push(options.locked); return method === 'pendingActions' ? { actions: [] } : {}; }, nativeCallback: async () => 'id' };
    });
    await page.goto('http://127.0.0.1:5197');
    await page.locator('.app-frame').waitFor();
    await page.addStyleTag({ content: `:root { --safe-t: ${phone.top}px; --safe-b: ${phone.bottom}px; }` });
    const keyboard = async (height) => {
      await page.evaluate(([height, native]) => {
        if (native) { window.dispatchEvent(new CustomEvent('notehub-keyboard', { detail: { height } })); return; }
        Object.defineProperty(window.visualViewport, 'height', { configurable: true, get: () => window.innerHeight - height });
        window.visualViewport.dispatchEvent(new Event('resize'));
      }, [height, native]);
      await page.waitForTimeout(height ? 350 : 750);
    };
    const keyboardOnFocus = async () => { await page.waitForFunction(() => window.focuses === 1); await keyboard(phone.keyboard); };
    const box = (selector) => page.locator(selector).evaluate((element) => { const { top, bottom } = element.getBoundingClientRect(); return { top, bottom }; });
    const shot = async (name) => { if (shots && native) await page.screenshot({ path: `${shots}/${phone.name}-${name}.png` }); };
    const label = `${phone.name} ${native ? 'app' : 'web'}`;

    await page.getByRole('button', { name: 'Abrir la IA', exact: true }).tap();
    await page.locator('.provider-empty button').first().waitFor({ timeout: 8000 });
    await page.waitForTimeout(350);
    const panel = await box('.ai-panel'), toolbar = await box('.ai-chat-toolbar');
    assert.ok(panel.top >= phone.top + 36 && panel.top <= phone.top + 50, `${label}: gap above ${panel.top}`);
    assert.equal(panel.bottom, phone.height);
    await shot('abierto');

    await page.locator('.ai-composer textarea').focus();
    await keyboard(phone.keyboard);
    const line = phone.height - phone.keyboard;
    assert.deepEqual(await box('.ai-panel'), panel, `${label}: the sheet stays`);
    assert.deepEqual(await box('.ai-chat-toolbar'), toolbar, `${label}: the header stays`);
    assert.ok(Math.abs(line - 12 - (await box('.ai-composer')).bottom) < 1, `${label}: the field sits on the keyboard`);
    const greeting = await page.locator('.ai-thread').evaluate((thread) => ({ top: thread.scrollTop, height: thread.clientHeight, content: thread.scrollHeight }));
    assert.ok(greeting.height > 100 && greeting.top === 0, `${label}: ${JSON.stringify(greeting)}`);
    if (phone.width > 320) assert.ok(greeting.content <= greeting.height + 1, `${label}: the greeting fits`);
    await shot('teclado');
    // The clip keeps the field focused, and the keyboard returns if the file picker took it down.
    const field = page.locator('.ai-composer textarea');
    await field.fill('Texto a medias');
    await field.evaluate((element) => { window.focuses = 0; element.addEventListener('focus', () => { window.focuses++; }); });
    for (const choose of [true, false]) {
      const chooser = page.waitForEvent('filechooser');
      await page.getByRole('button', { name: 'Adjuntar archivos', exact: true }).tap();
      const picker = await chooser;
      assert.ok(await field.evaluate((element) => document.activeElement === element && !window.focuses), `${label}: the clip keeps the focus`);
      await keyboard(0);
      const back = keyboardOnFocus();
      if (choose) await picker.setFiles({ name: 'nota.txt', mimeType: 'text/plain', buffer: Buffer.from('hola') });
      else await page.locator('.ai-composer-wrap input[type=file]').dispatchEvent('cancel');
      await back;
      await page.waitForTimeout(900);
      assert.deepEqual(await field.evaluate((element) => [document.activeElement === element, element.value, window.focuses]), [true, 'Texto a medias', 1], `${label}: the keyboard comes back once`);
      assert.ok(Math.abs(line - 12 - (await box('.ai-composer')).bottom) < 1, `${label}: the field is on the keyboard again`);
      await field.evaluate(() => { window.focuses = 0; });
    }
    await page.getByRole('button', { name: 'Quitar nota.txt' }).tap();
    await field.fill('');
    // The lists that open from the header end above the keyboard.
    await page.evaluate(async () => { const state = (await import('/src/store/useWorkspace.ts')).useWorkspace.getState(); for (let i = 0; i < 20; i++) { const id = state.createChatSession('global'); state.appendChatMessage(id, { id: `m${i}`, role: 'user', content: `Mensaje ${i}`, createdAt: Date.now() }); } });
    await page.getByRole('button', { name: 'Chats anteriores', exact: true }).tap();
    await page.waitForTimeout(200);
    assert.ok((await box('.ai-chat-history')).bottom <= line, `${label}: the chat list ends above the keyboard`);
    await page.getByRole('button', { name: 'Chats anteriores', exact: true }).tap();
    await keyboard(0);
    assert.ok(Math.abs(phone.height - phone.bottom - 12 - (await box('.ai-composer')).bottom) < 1, `${label}: the field comes back`);

    await page.evaluate(async () => { const state = (await import('/src/store/useWorkspace.ts')).useWorkspace.getState(); const id = state.createChatSession('global'); for (let i = 0; i < 12; i++) state.appendChatMessage(id, { id: `c${i}`, role: i % 2 ? 'assistant' : 'user', content: `Mensaje número ${i} de la conversación. `.repeat(4), createdAt: Date.now() }); });
    await page.locator('.message').nth(11).waitFor(); await page.waitForTimeout(400);
    await page.locator('.ai-composer textarea').focus();
    const lastVisible = async () => (await box('.message:last-child')).bottom <= (await box('.ai-composer-wrap')).top + 1;
    for (let round = 0; round < 2; round++) {
      await keyboard(phone.keyboard); assert.ok(await lastVisible(), `${label}: last message with the keyboard ${await page.locator('.ai-thread').evaluate((t) => [t.scrollTop, t.clientHeight, t.scrollHeight].join())}`);
      if (!round) await shot('conversacion');
      await keyboard(0); assert.ok(await lastVisible(), `${label}: last message without it`);
    }
    // Reading further up is respected.
    await page.locator('.ai-thread').evaluate((thread) => { thread.scrollTop = 40; }); await page.waitForTimeout(100);
    await keyboard(phone.keyboard);
    assert.equal(await page.locator('.ai-thread').evaluate((thread) => thread.scrollTop), 40);
    if (native) {
      assert.equal(await page.evaluate(() => window.locks.at(-1)), true);
      await page.evaluate(async () => (await import('/src/store/useWorkspace.ts')).useWorkspace.getState().setAiOpen(false));
      await page.locator('.ai-panel').waitFor({ state: 'detached' });
      assert.equal(await page.evaluate(() => window.locks.at(-1)), false);
    }
    await context.close();
  };
  await Promise.all(phones.flatMap((phone) => [check(phone, true), check(phone, false)]));
  console.log('AI sheet passed: room above, still header, field on the keyboard and last message in sight.');
} finally { await browser?.close(); server.kill('SIGTERM'); }
