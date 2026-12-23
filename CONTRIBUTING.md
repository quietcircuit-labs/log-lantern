# Contributing to Log Lantern

Open an issue with a small fictional example, what you expected and what happened. Never attach real logs, credentials or personal details.

1. Fork the repository, clone your fork and make a branch for one change.
2. Open `index.html` directly in a browser. Keep the app offline, dependency-free and usable from a local file. Render untrusted input with text nodes. Keep the sample and its embedded copy in sync.
3. Add a regression case for parsing or grouping changes. Test keyboard access and narrow windows when changing the UI.
4. Open a pull request explaining the change, checks run and any remaining limitations.

## Automated checks

From the repository root, with Node.js 20 or later installed for development only, run the parser suite with no packages.

```sh
node --test tests/parser.test.cjs
```

The optional browser and stress suites use Playwright. Use installed Chrome or Edge, or install the isolated Playwright engines for testing. Installing the testing library needs internet access. The viewer itself never needs it.

```sh
npm install --no-save --package-lock=false playwright
node tests/browser.cjs chrome
node tests/browser.cjs msedge
npx playwright install chromium firefox webkit
node tests/browser.cjs chromium
node tests/browser.cjs firefox
node tests/browser.cjs webkit
node tests/stress.cjs chromium
```

Run `node tests/stress.cjs` with any of the same browser names. The stress suite creates synthetic logs in memory, including repeated, unique and very long lines up to 10 MiB. The timings depend on hardware and load. Both suites use temporary headless profiles. Playwright WebKit is a separate engine build and does not test Safari itself.

The browser suite tests selection and actual download contents with fictional data. It drops files on different parts of the page and checks that a failed or cancelled import leaves the open log alone. It simulates a missing clipboard, successful copying and delayed failure without changing your clipboard. High contrast is checked in the browsers that can emulate it. It also inspects page requests, resource timings and content security policy events. Some browsers omit local file resources from these reports. Empty event lists alone cannot establish that the app is private.

## Manual checks

- Load the sample via the button and file picker. Confirm 21 nonempty lines and 15 groups. Check lines 9, 14, 18 and 21 in the most frequent group.
- Filter to Errors & warnings and confirm eight lines in three groups. Try pasting text, clearing the viewer, entering a search with no results and resetting filters.
- Drag a made-up file over the page and away again, then drop it beside the dashed box. Drop another while a log is open, then one that is not a log.
- Open `index.html` from inside the ZIP without extracting it. It should tell you to extract the whole ZIP.
- Use the keyboard from start to finish. Check focus after closing dialogs. Try a narrow window and reduced motion. With a screen reader, check the dialog titles, occurrence labels, changing result counts and download reminder.
- With a harmless test line and permission to change your clipboard, verify normal copying. Retest with clipboard access blocked.
- Inspect the Network panel while reloading and using the app. Verify all page requests stay local.
