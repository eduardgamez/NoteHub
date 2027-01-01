<p align="center"><img src="public/notehub-mark.svg" width="96" alt="NoteHub logo: an N and an H that share the middle stroke"></p>

<h1 align="center">NoteHub</h1>

Notes, calendar, workouts and an AI assistant in one personal workspace. NoteHub runs in the browser and as an iPhone app. It works without an account: your data stays on your device unless you turn on sync.

**[Open NoteHub](https://eduardgamez.github.io/NoteHub/)**

<table>
  <tr>
    <td align="center"><img src="docs/screenshots/calendar.webp" width="250" alt="Calendar with the events and reminders of the day"><br><b>Calendar</b></td>
    <td align="center"><img src="docs/screenshots/note.webp" width="250" alt="Note with text, a Python block with its result and a checklist"><br><b>Notes</b></td>
    <td align="center"><img src="docs/screenshots/assistant.webp" width="250" alt="Chat where the AI proposes two events to approve or reject"><br><b>AI assistant</b></td>
  </tr>
  <tr>
    <td align="center"><img src="docs/screenshots/workout.webp" width="250" alt="Workout in progress with sets, records and the rest timer"><br><b>Workout</b></td>
    <td align="center"><img src="docs/screenshots/history.webp" width="250" alt="Workout history with weekly volume, calendar and personal records"><br><b>History</b></td>
    <td align="center"><img src="docs/screenshots/exercise.webp" width="250" alt="Bench press with its animation and progress chart"><br><b>Exercises</b></td>
  </tr>
</table>

<sub>All data in the screenshots is invented.</sub>

## Features

- **Notes:** projects and folders with documents made of blocks: text, lists, checklists, tables, images, code and drawing spaces. You can drag blocks to any gap, side by side or stacked, draw over any of them with a pressure-sensitive pen, and undo or redo. Drawings are a separate layer that stays in place when blocks change; the lasso selects them to move, resize, recolor, duplicate or delete them. Hold a project, folder or document to edit it; documents can also move to another folder or project.
- **Code:** highlighting for Python, C, JavaScript, TypeScript and SQL. Python also runs inside the note, with shared variables, tables and charts.
- **Calendar:** day, week and month views with events, reminders and checklists. Events are boxes, and reminders are a bell and a line at their time. Hold one (or right-click it) to edit, move or delete it, or drag it to another day or time. Pinch the day or the week to make its hours taller or shorter. On the iPhone, each event can notify you at its start or some time before.
- **Gym:** routines, an animated exercise library, and workout logging with your previous numbers next to each set. It includes the time between sets, an optional rest timer with sound, body weight in the totals, warm-up, failure and drop sets, weekly totals, personal records by weight or repetitions, and a chart for each exercise. You can import and export your workouts as a Hevy CSV file. You can edit past workouts and turn the whole section off in Settings.
- **AI assistant:** answers from your notes, the drawings and handwriting around your blocks, calendar, workouts and attached files. It proposes changes, and you approve, edit or reject them, one by one or all at once. You can edit or delete the messages you already sent.
- **Search:** finds text in your notes, and also events, reminders, exercises and chats.
- **Sync and backups:** optional sync between devices, offline use, automatic local copies and a download of all your data that can be restored later. Deleted items stay in the trash for 30 days.
- **iPhone app:** notifications, and Live Activities for events, reminders and workouts. Tap an event or reminder there to open it.
- **Appearance:** light, dark or system theme, in Spanish or English. The app starts in Spanish; change it in **Ajustes → Idioma**.

## Run locally

You need Node.js 22 or newer and npm.

```bash
npm install
cp .env.example .env
npm run dev
```

Open `http://localhost:5173`. This starts the web app and the AI server. You can leave the values in `.env` empty: everything except AI and sync works without them.

| Command | What it does |
|---|---|
| `npm run dev:web` | Starts only the web app |
| `npm run dev:api` | Starts only the AI server |
| `npm run build` | Checks the types and builds the web app |
| `npm run preview` | Serves the last build |
| `npm run lint` | Checks the code style |
| `npm test` | Runs the unit tests |
| `npm run test:e2e` | Runs the browser smoke test (build first) |
| `node scripts/readme-screenshots.mjs` | Takes the screenshots of this page again |

## Set up the AI

Choose a provider in **Settings → AI provider**.

**With a subscription.** NoteHub uses the official program with your own account, and your plan's limits apply.

- **Codex (ChatGPT):** install [Codex](https://learn.chatgpt.com/docs/codex/cli) and select **Connect ChatGPT**.
- **Claude:** install [Claude Code](https://code.claude.com/docs) and sign in with `claude auth login`.

This works directly when NoteHub runs on your computer. To use a subscription from the published web app or the iPhone, see [Claude through your computer](docs/CLAUDE_CODE.md) and [ChatGPT on a server](docs/CHATGPT_CLOUD.md).

**With an API key.** Choose OpenAI, Anthropic or Google Gemini, paste the key and select **Save key**. The key is encrypted on that device and is never synced. It passes through the AI server on each request, and the server does not store it. You can also set the keys on the server, in `.env`.

**What the AI can do**

- It can read your notes, project memory, calendar and gym by default. You can turn off each one in Settings.
- Nothing in your notes, calendar or gym changes until you approve it.
- It keeps a short memory about you and updates it on its own. You can read and edit it in **Memory**.
- It can search the web with every provider except an Anthropic API key.

## Sync between devices

Sync uses your own [Supabase](https://supabase.com) project.

1. Create a project and run [`001_workspace_operations.sql`](supabase/migrations/001_workspace_operations.sql) in its SQL editor. It makes each user's data readable only by that user.
2. Add the project's URL and publishable key to `.env`:

   ```dotenv
   VITE_SUPABASE_URL=https://YOUR_PROJECT.supabase.co
   VITE_SUPABASE_PUBLISHABLE_KEY=...
   ```

3. In Supabase, set the address of your web app as the **Site URL** under Authentication.
4. In NoteHub, open **Settings → Account**, select **Sign in** and then **Sign in with an email** and enter your address. Copy the link from the email without opening it, and paste it into NoteHub.
5. Save a password with **Change password** in the same section. On your other devices, sign in with that email and password.

The first device uploads its notes. If the account already has notes, signing in loads them on the new device and adds what that device already had. Changes made offline are sent when the connection returns.

## Publish your own copy

**Web app.** [`pages.yml`](.github/workflows/pages.yml) publishes to GitHub Pages on every push to `main`. In your fork:

1. Select **GitHub Actions** as the source in **Settings → Pages**.
2. Replace `VITE_SUPABASE_URL` in the workflow with your project's URL.
3. Add your publishable key as the `SUPABASE_PUBLISHABLE_KEY` repository secret.
4. If your repository has another name, change `NOTEHUB_BASE_PATH` too.

**AI server.** GitHub Pages cannot run it, so host it separately over HTTPS with `npm run start:api`. Set `NOTEHUB_REQUIRE_AUTH=true` so that only signed-in users can use it, and `NOTEHUB_WEB_ORIGIN` to the address of your web app. Then save the server's address in **Settings → AI server**, or in the `NOTEHUB_API_ORIGIN` repository variable to make it the default. [`render.yaml`](render.yaml) is an example for Render.

**iPad and other devices.** Install the published web app from the browser. In Safari, choose **Share → Add to Home Screen**.

**iPhone app.** You need a Mac with Xcode and an iPhone with iOS 17 or later.

```bash
npm run ios:sync   # builds the web app and copies it into the Xcode project
npm run ios:open   # opens the project in Xcode
```

Choose your own team and bundle identifiers in Xcode before you install it. If you use your own AI server, add `capacitor://localhost` to `NOTEHUB_WEB_ORIGIN`.

## Project layout

```text
src/components/   screens, notes, chat and navigation
src/ai/           AI requests, permissions, memory and proposals
src/gym/          exercise library and workout logic
src/store/        app state and every change to it
src/sync/         sync between tabs and devices
src/lib/          storage, search, layout and ink
src/i18n/         Spanish and English text
src/native/       connection with the iPhone app
src/python/       Python runner
server/           AI server
ios/              Xcode project
public/           icons, service worker, Python worker and exercise animations
supabase/         database migration
scripts/, deploy/ iPhone, AI server and deployment scripts
tests/            browser tests
```

[docs/ARCHITECTURE.md](docs/ARCHITECTURE.md) explains how the parts work together and their known limits. Python is downloaded the first time you run a block, so that first run needs a connection.

## License

The code is under the [MIT license](LICENSE). The exercise animations keep their own licences: most come from [open-exercises-3d](https://github.com/yupipi93/open-exercises-3d) (CC BY-SA 4.0) and the rest from [free-exercise-3d](https://github.com/webmatehq/free-exercise-3d) (CC0); see their [credits](public/exercises/CREDITS.md).
