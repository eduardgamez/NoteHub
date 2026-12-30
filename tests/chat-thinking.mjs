import assert from 'node:assert/strict';
import { spawn } from 'node:child_process';
import { chromium } from 'playwright';
// Waiting, thinking and answering in the AI chat: three states told apart, with nothing moving between them.
const shots = process.env.SHOTS;
const server = spawn('node_modules/.bin/vite', ['--host', '127.0.0.1', '--port', '5198', '--strictPort'], { stdio: 'ignore' });
const long = 'Primero miro los eventos de esta semana y los horarios que tienes guardados. Después comparo los huecos libres con lo que sueles entrenar, porque el jueves ya hay una cena y conviene dejar la tarde despejada. Por último compruebo que nada se solape antes de proponértelo.';
let browser;
try {
  browser = await chromium.launch();
  for (let i = 0; ; i++) { try { await fetch('http://127.0.0.1:5198'); break; } catch (error) { if (i >= 40) throw error; await new Promise((resolve) => setTimeout(resolve, 250)); } }
  const check = async (theme, viewport, earlier) => {
    const context = await browser.newContext({ viewport, hasTouch: true, isMobile: viewport.width < 800, locale: 'es-ES', deviceScaleFactor: shots ? 2 : 1 });
    const page = await context.newPage();
    const label = `${theme} ${viewport.width} ${earlier}`;
    await page.route('**/api/**', (route) => route.fulfill({ json: { providers: { codex: true }, models: {} } }));
    await page.addInitScript((theme) => localStorage.setItem('notehub-theme', theme), theme);
    await page.goto('http://127.0.0.1:5198');
    await page.locator('.app-frame').waitFor();
    const say = (role, content) => page.evaluate(async ([role, content]) => { const state = (await import('/src/store/useWorkspace.ts')).useWorkspace.getState(); state.appendChatMessage(window.chat, { id: crypto.randomUUID(), role, content, createdAt: Date.now() }); }, [role, content]);
    const run = (name, ...values) => page.evaluate(async ([name, values]) => { (await import('/src/ai/chatRuns.ts'))[name](window.chat, ...values); }, [name, values]);
    await page.evaluate(async () => { const { useWorkspace } = await import('/src/store/useWorkspace.ts'); window.chat = useWorkspace.getState().createChatSession('global'); useWorkspace.getState().setAiOpen(true); });
    for (let i = 0; i < earlier; i++) await say(i % 2 ? 'assistant' : 'user', `Mensaje anterior número ${i}. `.repeat(6));
    await say('user', '¿Qué tarde de esta semana me va mejor para entrenar pierna?');
    await run('startChatRun');
    await page.locator('.chat-progress').waitFor(); await page.waitForTimeout(500);
    const top = (selector) => page.locator(selector).last().evaluate((element) => Math.round(element.getBoundingClientRect().top));
    const shot = async (name) => { if (shots && !earlier) await page.screenshot({ path: `${shots}/${theme}-${viewport.width}-${name}.png` }); };
    const user = await top('.message.user');
    await shot('espera');
    if (shots) { await run('chatProgress', 'Comparo tus eventos con los horarios que tienes guardados.'); await page.waitForTimeout(300); await shot('corto'); await run('chatProgress', long); await page.waitForTimeout(300); await shot('largo'); }
    if (process.env.BEFORE) { await context.close(); return; }
    const status = await top('.chat-status');
    for (let end = 20; end < long.length + 20; end += 40) {
      await run('chatProgress', long.slice(0, end));
      await page.waitForTimeout(30);
      assert.deepEqual([await top('.message.user'), await top('.chat-status')], [user, status], `${label}: nothing moves while it thinks`);
    }
    const thought = await page.locator('.chat-thought').evaluate((element) => ({ gap: element.getBoundingClientRect().top - element.previousElementSibling.getBoundingClientRect().bottom, end: element.getBoundingClientRect().bottom - element.firstElementChild.getBoundingClientRect().bottom, scrolls: element.scrollHeight > element.clientHeight }));
    assert.ok(thought.gap >= 8 && Math.abs(thought.end) < 2, `${label}: ${JSON.stringify(thought)}`);
    assert.ok(thought.scrolls || viewport.width > 800, `${label}: the start of a long thought can be read`);
    await page.locator('.chat-thought').evaluate((element) => { element.scrollTop = -1000; });
    // The answer takes the place of the thought, and saving the memory afterwards does not push it.
    await page.evaluate(async () => { const { chatProgress } = await import('/src/ai/chatRuns.ts'); const state = (await import('/src/store/useWorkspace.ts')).useWorkspace.getState(); state.appendChatMessage(window.chat, { id: 'answer', role: 'assistant', content: 'El miércoles por la tarde.', createdAt: Date.now() }); chatProgress(window.chat, 'Revisando la memoria personal…'); });
    await page.getByText('El miércoles por la tarde.').waitFor(); await page.waitForTimeout(300);
    assert.equal(await page.locator('.chat-thought').count(), 0);
    assert.deepEqual([await top('.message.user'), await top('.message.assistant')], [user, status], `${label}: the answer starts where the status was`);
    const text = await page.locator('.message.assistant .message-body').last().boundingBox(), saving = await page.locator('.chat-progress.after').boundingBox();
    assert.ok(saving.y >= text.y + text.height, `${label}: the last status goes below the answer`);
    await shot('memoria');
    await run('finishChatRun'); await page.waitForTimeout(200);
    assert.deepEqual([await top('.message.user'), await top('.message.assistant')], [user, status], `${label}: nothing moves at the end`);
    await shot('respuesta');
    await context.close();
  };
  const phone = { width: 402, height: 874 }, desktop = { width: 1280, height: 800 };
  await Promise.all([check('light', phone, 0), check('dark', phone, 0), check('light', phone, 12), check('dark', { width: 320, height: 568 }, 12), check('light', desktop, 12)]);
  console.log('Chat states passed: waiting, thinking and answer are separate and nothing moves between them.');
} finally { await browser?.close(); server.kill('SIGTERM'); }
