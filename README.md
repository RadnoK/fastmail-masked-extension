# Fastmail Masked Email on demand

1Password doesn't always show its "Create Masked Email" prompt on email fields. These tools create a Fastmail masked email whenever you want one. They call the Fastmail JMAP API directly, which is the same API 1Password uses.

**API token:** Fastmail → Settings → Privacy & Security → Manage API tokens → New. Give it the **Masked Email** scope only.

## Chrome / Arc / Brave / Edge (desktop)

1. Download `fastmail-masked-email.zip` from the [latest release](https://github.com/RadnoK/fastmail-masked-extension/releases/latest) and unzip it.
2. Open `chrome://extensions`, turn on Developer mode, click **Load unpacked** and select the unzipped folder.
3. Paste your token into the options page. It opens by itself the first time you use the extension.
4. Create a masked email for the current tab's domain in any of these ways:
   - right-click a field → **Create Fastmail masked email**
   - focus a field and press **⌥⇧E** / **Alt+Shift+E** (change it in `chrome://extensions/shortcuts`)
   - click the extension icon

   The extension fills the focused field, copies the address to your clipboard and shows a confirmation in the corner of the page. While it works, the icon shows `…`; if something fails, it shows `!` (hover for details).

The token is stored in `chrome.storage.local` only. It is never written to a file.

## iOS + Safari on macOS: Apple Shortcut

Get your `accountId` once:

```sh
curl -s -H "Authorization: Bearer YOUR_TOKEN" https://api.fastmail.com/jmap/session \
  | python3 -c 'import json,sys;print(json.load(sys.stdin)["primaryAccounts"]["https://www.fastmail.com/dev/maskedemail"])'
```

Then create a new shortcut called "Masked Email" with these actions:

1. **Receive** *URLs, Safari web pages* from **Share Sheet**. If there's no input: **Ask For** *URL*.
2. **Get Details of URL** → *Host*.
3. **Text**:
   ```json
   {"using":["urn:ietf:params:jmap:core","https://www.fastmail.com/dev/maskedemail"],
    "methodCalls":[["MaskedEmail/set",{"accountId":"YOUR_ACCOUNT_ID",
      "create":{"m":{"state":"enabled","forDomain":"https://[Host]","description":"[Host]"}}},"0"]]}
   ```
   (`[Host]` is the variable from step 2.)
4. **Get Contents of URL** `https://api.fastmail.com/jmap/api/`
   - Method: **POST**
   - Headers: `Authorization` = `Bearer YOUR_TOKEN`, `Content-Type` = `application/json`
   - Request Body: **File** → the *Text* from step 3
5. **Match Text** `(?<="email":")[^"]+` in *Contents of URL*.
6. **Copy to Clipboard** *Matches*.
7. **Show Notification** *Matches*.

To use it on iOS, tap Share → Masked Email in Safari, then paste the address into the field. On a Mac, use Share in Safari the same way, or give the shortcut a keyboard shortcut in its Details (it will then ask for a URL).

> Your token is stored inside the shortcut. Don't share or export the shortcut.

After you sign up, save the login in 1Password as usual. The masked email already exists in Fastmail and is linked to the site's domain.

## Development

```sh
cd test && npm i && npx playwright install chromium && node extension.test.mjs ..
```

The test loads the extension in Chromium with a stubbed Fastmail API and checks the fill and error paths.

## License

[MIT](LICENSE)
