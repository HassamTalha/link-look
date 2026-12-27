<h1><img height="34" src="extension/icons/128.png" alt=""> Link Look</h1>

**See how Google and chat apps will show your page, what gets cut off, and what to fix.** A small browser
extension for people who build websites. It works on localhost, so you can check before you publish.

<p align="center"><img src="docs/look.webp" alt="Link Look on a page that is fine, and on a page with three things to fix"></p>

## Why

I put my own site online, and Google showed a plain globe where my logo should be. The icon was an SVG, which
[Google does not use](https://developers.google.com/search/docs/appearance/favicon-in-search). It also cut my
share picture to a small square, and my face was gone. In my own browser, everything looked fine.

Link Look checks the things that only go wrong on somebody else's screen:

| It tells you | Because |
|---|---|
| Whether Google can use your icon | Wrong format, not square, too small or blocked by `robots.txt` all end in a globe |
| What a square preview cuts off | The marks on your picture show the part that is left |
| When tags only exist after JavaScript runs | WhatsApp reads the page as your server sends it, and only its first 300 KB |
| When the share picture will not work | No full address, over 600 KB, too small, or pointing at `localhost` |
| When Google is told to stay away | A forgotten `noindex` or `robots.txt` rule |

Where one line of HTML fixes it, you get the line to copy. **Copy report** gives you the whole list for a ticket.

## Install

It is not in the Chrome Web Store yet. It takes a minute by hand, in Chrome, Edge, Brave or another
Chromium browser, version 116 or newer:

1. [Download the code](https://github.com/HassamTalha/link-look/archive/refs/heads/main.zip) and unzip it.
2. Open `chrome://extensions` and switch on **Developer mode**.
3. Press **Load unpacked** and choose the `extension` folder.

Then open any page and press the Link Look button.

## What it can see

Nothing, until you press the button. Then only the tab you are on. It asks for `activeTab` and `scripting`,
not for access to all websites, so the browser shows no warning when you install it.

It loads your page, your home page, `robots.txt` and the pictures they name, without your cookies. There is no
server behind it, no tracking, and nothing is stored. [Privacy](PRIVACY.md)

## Good to know

- Previews are close, not exact. Google and each app decide for themselves, and Google can take weeks to
  show a new icon.
- For pictures on another server, the browser may not let an extension read the file. Then the format comes
  from the file name, and the weight is left out.
- To choose another picture for Google than for chats, name it in your structured data. Link Look shows it:

  ```html
  <script type="application/ld+json">
    { "@context": "https://schema.org", "@type": "WebPage", "primaryImageOfPage": "https://your-site.example/square.jpg" }
  </script>
  ```

## How it works

No build step and no dependencies: the `extension` folder is what runs.

- [`checks.js`](extension/checks.js) holds the rules, each with a link to where it comes from. No browser calls.
- [`look.js`](extension/look.js) collects what a crawler would find.
- [`popup.js`](extension/popup.js) draws it.

```bash
npm install
npx playwright install chromium
npm test
```

The tests load the real extension into Chromium and press its real button, so they also prove that the small
permissions are enough.

The rules come from [Google](https://developers.google.com/search/docs/appearance/favicon-in-search),
[WhatsApp](https://developers.facebook.com/documentation/business-messaging/whatsapp/link-previews) and
[LinkedIn](https://www.linkedin.com/help/linkedin/answer/a521928). If one of them changes, please open an issue.

Made by [Hassam Talha](https://hassam-talha.web.app). [MIT licence](LICENSE).
