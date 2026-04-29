# WhatsApp sidecar

Wraps Baileys to give AgentCanvas WhatsApp send/receive capability without using
Meta's Cloud API. Runs as a separate Node.js process; the Tauri main process
talks to it over `http://127.0.0.1:51234`.

## Run in dev

```bash
cd src-tauri/sidecars/whatsapp
npm install
npm run dev
```

Leave it running in its own terminal. The Tauri app will detect it on the
configured port (default 51234, configurable in Settings).

## Build Windows sidecar executable

From repo root:

```bash
npm run build:sidecar
```

The build now uses `esbuild` to bundle the sidecar into a CJS file first,
then runs `pkg` on that bundle. This avoids ESM loading issues from Baileys in
packaged runtime.

This generates:

- `src-tauri/sidecars/whatsapp/dist/sidecar-bundle.cjs`
- `src-tauri/whatsapp-sidecar.cjs`
- `src-tauri/whatsapp-node.exe` (copied from your local Node runtime)

When creating a desktop installer, Tauri runs `npm run build:tauri` before
bundling, which includes this sidecar build step automatically.

On first connect:
1. AgentCanvas → Settings → WhatsApp → click **Connect**
2. The sidecar emits a QR code; the Settings panel polls `/qr` and renders it
3. WhatsApp on your phone → Settings → Linked Devices → Link a Device → scan
4. Status flips to `connected as <your jid>`

Auth state persists at `~/.agentcanvas/whatsapp/`. Delete that folder to force a
fresh QR scan.

## API (for reference)

| Method | Path | Purpose |
|---|---|---|
| GET  | `/status` | `{connected, user, qrPending, inboxSize}` |
| GET  | `/qr` | latest QR string (404 if none pending) |
| POST | `/login` | starts connection (no body) |
| POST | `/logout` | wipes session |
| POST | `/send` | `{jid, text}` |
| GET  | `/messages/inbox?since=ms&limit=N&jid=...` | recent received messages |

JID format:
- Individual: `1234567890@s.whatsapp.net`
- Group: `<id>@g.us`

## Auto-start in packaged desktop app (Windows)

AgentCanvas now tries to auto-start a local sidecar process on app launch:

1. Probe `http://127.0.0.1:<port>/status`
2. If not running, spawn bundled `whatsapp-node.exe whatsapp-sidecar.cjs`
3. If unavailable, fall back to bundled `whatsapp-sidecar.exe`
4. In debug/dev only, fall back to `node index.js`

`tauri.conf.json` includes these files as bundle resources.

## Caveats

- **ToS**: Baileys uses WhatsApp's reverse-engineered protocol. WhatsApp can ban
  the linked phone number. Use for personal / small-scale work.
- **Phone online**: like any WhatsApp Web session, your phone must be reachable
  (within ~14 days of last activity) for messages to flow.
- **Binary required for installer auto-start**: the packaged app auto-start path
  expects `whatsapp-sidecar.exe` to be bundled as a resource.
