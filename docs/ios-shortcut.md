# The iOS “Save to memex” Shortcut

The installed web app can't add itself to the iPhone's share sheet; only a native app can. A Shortcut can: **Save to memex** appears under Share in Safari and every other app, sends what you shared to memex-api with an access token, and shows memex's answer as a notification. Built 2026-12-11.

## Install it (on the iPhone)

1. memex → account menu → **Settings…** → **iOS Shortcut** → **Make the token**, then **Copy**. It's shown once.
2. Tap **Get “Save to memex”**. Safari opens (from the installed app, through `x-safari-https:`) and asks to download it: **Download**, then the **↓** in the address bar, then **Save to memex**. Shortcuts opens: **Set Up Shortcut**, paste the token, **Add Shortcut**.
3. Anywhere: **Share** → **Save to memex** (under **View More** in Safari, **More** in other apps, the first time; **Edit Actions…** puts it in your favourites).
4. The first time for a web page and the first time for text, iOS asks to let it send to `memex-api.joyfulsystems.workers.dev`: **Always Allow**. The first run also asks to show notifications: **Allow**.

Run from the Shortcuts app with nothing shared, it saves what's on the clipboard.

What you'll see: “Saved to memex: <title>”, “Already in memex: <title>” (the link was saved before; nothing changes), “Saved to your Journal” (text), or “Not saved: …” with the reason (a revoked or mistyped token says to make a new one).

## What it does

The Shortcut (`public/shortcuts/Save to memex.shortcut`, built by `scripts/ios-shortcut.mjs`) is four actions:

1. **Text**: the token. It's empty in the file; adding the Shortcut asks for it (an import question), so no token is ever in the repo or the download
2. **Get Contents of URL**: `POST https://memex-api.joyfulsystems.workers.dev/api/share`, header `Authorization: Bearer <token>`, JSON `{ "text": <Shortcut Input>, "client": "iOS Shortcut" }`
3. **Get Dictionary Value**: `message`
4. **Show Notification**: that message

It accepts URLs, Safari web pages, text and rich text (a Safari page arrives as its URL).

`POST /api/share` (`api/src/share.ts`) reads what was shared the way the iPhone app's share sheet does (core `parseSharedContent`): one URL with at most a short line around it is a link, and the line is kept as the link's note; anything else is text. A link goes through the same capture service as the browser extension (`createCaptureService`), so de-duplication is the extension's: the same page saved again, under another URL form, or from another client comes back as the link already saved, with “Already in memex”. Text becomes a jot in the Journal. Both carry `captured_by: 'share'` and `captured_client: 'iOS Shortcut'`. Every answer, errors included, has a one-line `message`.

## The token

It's an ordinary access token, the extension's kind (`api_tokens`, migration `20260906120000_add_api_tokens.sql`): per user, 256 random bits (`mx_…`), stored only as its SHA-256 hash, named (“iOS Shortcut”), with its last use, revoked by deleting it. Settings → **Access tokens** lists every one with Revoke in its •••. No database change was needed. Like the extension's, it can save links and jots, look a URL up, undo a capture and list spaces and tags; it can't read anything else and isn't an agent token (`docs/mcp.md`).

The token lives in the Shortcut on the phone (and in iCloud, if Shortcuts syncs). Revoke it and make a new one if the phone is lost; the Shortcut then says “Not saved: memex didn't accept the token” until you edit its Text action.

## Building the Shortcut file

```bash
node scripts/ios-shortcut.mjs            # → public/shortcuts/Save to memex.shortcut (signed)
node scripts/ios-shortcut.mjs --unsigned /tmp/w.plist   # the workflow as XML, to read
node scripts/ios-shortcut.mjs --api http://<mac>:8788 --out /tmp/test.shortcut   # a copy for a local memex-api
```

iOS only imports signed Shortcuts. Signing (`shortcuts sign --mode anyone`) runs on a Mac signed in to iCloud; the signed file carries Apple's certificate chain, whose leaf names only an opaque id. The script refuses to write a file holding this Mac's names for its owner (iCloud and git email, full name, login); read the output anyway before committing: `strings -n 6 "public/shortcuts/Save to memex.shortcut" | head -40`. Rebuild it only when the actions change; an existing install keeps working with the old file.

## Why these choices

- **A downloaded file, not an iCloud link.** `shortcuts://import-shortcut?url=` takes only iCloud links, and making one publishes the Shortcut from Ryan's iCloud. The signed file is served by the app itself.
- **Safari, not the installed app, downloads it.** A link to the file inside the installed app replaced the app with a file viewer that had no way back (reopening the icon came back to it); the browser sheet it opens other sites in can't download; the share sheet offers only Save to Files. `x-safari-https:` hands the link to Safari and leaves the app where it was.
- **The import question** keeps the token out of the file, and pasting it once is the whole setup.

## Checked (2026-12-11)

- `api/src/index.test.ts`: link, “already saved” (no write), note kept, text → jot, wrong token / empty / bad JSON all answer with a `message`, client names.
- Production, made-up data and a throwaway token `[test] iOS Shortcut` (made with the service role, kept only in a mode-600 file, never printed): new link 201 “Saved to memex”, the same link with and without the note 200 “Already in memex”, text 201 “Saved to your Journal”, wrong token 401; rows had `captured_by: share`, `captured_client: iOS Shortcut`, the token's `last_used_at` moved. Then the signed Shortcut in the iOS 26.4 simulator: downloaded from Safari, imported (import question shown, token pasted), run with the clipboard (“Saved to your Journal”) and from Safari's share sheet on the saved page (“Already in memex: example.com”). Afterwards the two `[test]` jots, the `[test]` link and the token were deleted by id.
- Not checked on a real iPhone: the notification and privacy prompts on device, sharing from apps other than Safari (X, YouTube, Notes), iCloud sync of the Shortcut.
