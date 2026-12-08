# Fastmail Masked Email na żądanie

Oba warianty korzystają bezpośrednio z Fastmail JMAP API (tak samo robi 1Password), więc działają niezależnie od tego, czy 1Password pokaże prompt.

**Token:** Fastmail → Settings → Privacy & Security → Manage API tokens → New, zakres **Masked Email** (wystarczy tylko ten).

## Chrome / Arc / Brave / Edge (macOS)

1. `chrome://extensions` → Developer mode → **Load unpacked** → wybierz ten folder.
2. Wpisz token w opcjach (otwierają się same przy pierwszym użyciu).
3. Użycie (adres powstaje dla domeny bieżącej karty):
   - prawy klik w pole → **Create Fastmail masked email**, albo
   - kliknij pole i naciśnij **⌥⇧E** (możesz zmienić skrót w `chrome://extensions/shortcuts`), albo
   - ikona rozszerzenia.

   Rozszerzenie wpisuje adres w aktywne pole i kopiuje go do schowka. Jeśli żadne pole nie jest aktywne, pokazuje adres w okienku.

## iOS + macOS Safari: Skrót (Shortcuts)

Najpierw jednorazowo sprawdź swoje `accountId`:

```sh
curl -s -H "Authorization: Bearer TWÓJ_TOKEN" https://api.fastmail.com/jmap/session \
  | python3 -c 'import json,sys;print(json.load(sys.stdin)["primaryAccounts"]["https://www.fastmail.com/dev/maskedemail"])'
```

Nowy skrót „Masked Email” z tymi akcjami:

1. **Receive** *URLs, Safari web pages* from **Share Sheet**; If there's no input: **Ask For** *URL*.
2. **Get Details of URL** → *Host*.
3. **Text**:
   ```json
   {"using":["urn:ietf:params:jmap:core","https://www.fastmail.com/dev/maskedemail"],
    "methodCalls":[["MaskedEmail/set",{"accountId":"TWOJE_ACCOUNT_ID",
      "create":{"m":{"state":"enabled","forDomain":"https://[Host]","description":"[Host]"}}},"0"]]}
   ```
   (`[Host]` to zmienna z kroku 2.)
4. **Get Contents of URL** `https://api.fastmail.com/jmap/api/`
   - Method: **POST**
   - Headers: `Authorization` = `Bearer TWÓJ_TOKEN`, `Content-Type` = `application/json`
   - Request Body: **File** → *Text* z kroku 3.
5. **Match Text** `(?<="email":")[^"]+` w *Contents of URL*.
6. **Copy to Clipboard** *Matches*.
7. **Show Notification** *Matches*.

Użycie: na iOS w Safari Share → Masked Email, potem wklej adres w pole. Na Macu w Safari tak samo przez Share, albo przypisz skrót klawiszowy w Details skrótu (wtedy pyta o URL).

Po rejestracji zapisz login w 1Password jak zwykle. Adres jest już w Fastmail z przypisaną domeną.
