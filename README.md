# Fastmail Masked Email on demand

1Password doesn't always show its "Create Masked Email" prompt on email fields. These tools create a Fastmail masked email whenever you want one. They call the Fastmail JMAP API directly, which is the same API 1Password uses.

**API token:** Fastmail → Settings → Privacy & Security → Manage API tokens → New. Give it the **Masked Email** scope only.

## Chrome / Arc / Brave / Edge (desktop)

1. Download `fastmail-masked-email.zip` from the [latest release](https://github.com/RadnoK/fastmail-masked-extension/releases/latest) and unzip it.
2. Open `chrome://extensions`, turn on Developer mode, click **Load unpacked** and select the unzipped folder.
3. Paste your token into the options page. It opens by itself the first time you use the extension.
4. Focus an email field, then click the extension icon. There is no keyboard shortcut by default; you can assign one in `chrome://extensions/shortcuts`.

   The popup lists the masked emails Fastmail already has for the current site (any subdomain, so `accounts.example.com` shows up on `www.example.com`; sites like `alice.github.io` and `bob.github.io` stay separate, per the [Public Suffix List](https://publicsuffix.org/)), including ones 1Password created, each with Copy and Fill field buttons. Below it is a description for a new address, prefilled with the site's domain. Press **Enter** or click **Create & fill** to create a new address: it's filled into the field and copied. If something goes wrong, the popup says what happened and how to fix it.

   You can also right-click a field → **Create Fastmail masked email**. The result then appears in the corner of the page.

The token is stored in `chrome.storage.local` only and is sent only to `api.fastmail.com`. It is never written to a file.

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

## Disclaimer

This is an independent open-source project. It is not affiliated with, endorsed by or sponsored by Fastmail or 1Password.

## Development

```
manifest.json
icons/                 extension icons (icon.svg is the source)
src/
  background.js        service worker: right-click menu, popup messages, filling the page
  fastmail.js          Fastmail Masked Email API (JMAP): session, create, list for a site
  psl.js               Public Suffix List rules (generated, used to group subdomains into one site)
  storage.js           token and last created address in chrome.storage.local
  page.js              function injected into the page to fill the field and show a toast
  popup/               toolbar popup
  options/             settings page (API token)
  ui/theme.css         colors and base styles shared by popup and settings
scripts/update-psl.mjs regenerates src/psl.js from publicsuffix.org
test/                  Playwright test with a stubbed Fastmail API
```

The Public Suffix List is refreshed every Monday by a GitHub Action (`.github/workflows/update-psl.yml`). When the list changed, it commits `src/psl.js`, bumps the patch version and publishes a release. To update it by hand:

```sh
node scripts/update-psl.mjs
```

Run the test:

```sh
cd test && npm i && npx playwright install chromium && node extension.test.mjs ..
```

To release, bump `version` in `manifest.json` and push to `main`. The Release workflow (`.github/workflows/release.yml`) builds the zip and publishes a GitHub release with the commits since the previous one. To build the zip yourself:

```sh
zip -r fastmail-masked-email.zip manifest.json icons src
```

The Test workflow (`.github/workflows/test.yml`) runs it on every pull request and before every release; a failing test stops the release. The test loads the extension in Chromium with a stubbed Fastmail API and checks the popup (site lookup, creating, filling, error states) and the right-click flow.

## License

[MIT](LICENSE). `src/psl.js` contains the [Public Suffix List](https://publicsuffix.org/), which is under the [MPL 2.0](https://mozilla.org/MPL/2.0/).
