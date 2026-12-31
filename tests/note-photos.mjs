import assert from 'node:assert/strict';
import { spawn } from 'node:child_process';
import { chromium } from 'playwright';

const server = spawn('npm', ['run', 'dev:web', '--', '--host', '127.0.0.1', '--port', '5196', '--strictPort'], { stdio: 'ignore', detached: true });
let browser;
try {
  browser = await chromium.launch();
  const page = await browser.newPage({ viewport: { width: 1440, height: 1100 } });
  await page.route('**/api/**', (route) => route.fulfill({ json: { providers: {}, models: {} } }));
  for (let attempt = 0; ; attempt++) {
    try { await page.goto('http://127.0.0.1:5196'); break; }
    catch (error) { if (attempt >= 20) throw error; await new Promise((resolve) => setTimeout(resolve, 250)); }
  }
  await page.locator('.app-frame').waitFor();
  await page.evaluate(async () => {
    const { useWorkspace } = await import('/src/store/useWorkspace.ts');
    const state = useWorkspace.getState();
    const note = state.notes.sensitivity;
    useWorkspace.setState({ activeNoteId: note.id, activeProjectId: note.projectId, activeView: 'note', aiOpen: false, sidebarOpen: false, notes: { ...state.notes, [note.id]: { ...note, strokes: [], blocks: note.blocks.filter((block) => block.isTitle) } } });
  });

  /** A noisy picture, so that it weighs as much as a camera photo. */
  const picture = async (width, height, type, clear = false) => Buffer.from(await page.evaluate(([width, height, type, clear]) => {
    const canvas = document.createElement('canvas'); canvas.width = width; canvas.height = height;
    const context = canvas.getContext('2d');
    const pixels = context.createImageData(width, height);
    for (let index = 0; index < pixels.data.length; index += 4) {
      const shade = (index / 4 % width) / width * 200;
      for (let channel = 0; channel < 3; channel++) pixels.data[index + channel] = shade + Math.random() * 40;
      pixels.data[index + 3] = 255;
    }
    context.putImageData(pixels, 0, 0);
    if (clear) context.clearRect(0, 0, width / 2, height);
    return canvas.toDataURL(type, .95).split(',')[1];
  }, [width, height, type, clear]), 'base64');
  const add = async (name, mimeType, buffer) => {
    await page.locator('input[type="file"][accept="image/*"]').setInputFiles({ name, mimeType, buffer });
    const added = await page.evaluate(async (name) => {
      const { useWorkspace } = await import('/src/store/useWorkspace.ts');
      const find = () => useWorkspace.getState().notes.sensitivity.blocks.find((block) => block.caption === name)?.content;
      for (let attempt = 0; !find() && attempt < 100; attempt++) await new Promise((resolve) => setTimeout(resolve, 100));
      const content = find();
      const image = new Image(); image.src = content; await image.decode().catch(() => {});
      return { content, width: image.naturalWidth, height: image.naturalHeight };
    }, name);
    return { ...added, bytes: Buffer.from(added.content.split(',')[1], 'base64') };
  };

  const photo = await picture(4032, 3024, 'image/jpeg');
  const light = await add('foto.jpg', 'image/jpeg', photo);
  assert.deepEqual([light.width, light.height], [2400, 1800]);
  assert.ok(light.bytes.length < photo.length / 2);

  const small = await picture(400, 300, 'image/jpeg');
  assert.ok((await add('pequena.jpg', 'image/jpeg', small)).bytes.equals(small), 'a light picture is not touched');

  const clear = await add('transparente.png', 'image/png', await picture(3000, 1000, 'image/png', true));
  assert.match(clear.content, /^data:image\/png/);
  assert.deepEqual([clear.width, clear.height], [2400, 800]);

  const gif = Buffer.concat([Buffer.from('R0lGODlhAQABAIAAAAAAAP///yH5BAEAAAAALAAAAAABAAEAAAIBRAA7', 'base64'), Buffer.alloc(500_000)]);
  assert.ok((await add('animado.gif', 'image/gif', gif)).bytes.equals(gif), 'an animation is not touched');

  const unreadable = Buffer.alloc(500_000, 7);
  assert.ok((await add('rara.heic', 'image/heic', unreadable)).bytes.equals(unreadable), 'an unreadable picture is kept');
  console.log('note photos: ok');
} finally {
  await browser?.close();
  process.kill(-server.pid);
}
