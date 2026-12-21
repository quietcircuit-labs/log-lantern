# Log Lantern

A free, offline log viewer for people learning to code, developers debugging an app, and game server operators sorting through noisy output. Find repeated messages, then read the exact lines around them.

## Run it

1. On GitHub, select **Code → Download ZIP**.
2. Extract the **whole** ZIP into a folder. Keep the `assets` and `js` folders alongside `index.html`.
3. Double-click **index.html** to open it in a current desktop browser on Windows, macOS or Linux.

No installation, server, Node.js, account or internet connection is needed to use the app.

## Try the sample

Select **Load sample log** or open [samples/minecraft.log](samples/minecraft.log) with **Browse files**. This is a fictional Minecraft-style server session with 21 nonempty lines, 15 message groups, five errors and three warnings.

The first group shows four failures saving chunk `[12, -4]`. Open it. At line 9, look just below the failure for a clue about disk space. A similar failure for chunk `[15, -4]` has its own group. The different coordinates matter.

Choose **Errors & warnings**. The sample now shows **8 matching lines in 3 groups**. Search for `chunk` to narrow that to five lines in two groups.

## Explore your own log

- **Clear log** returns you to the start. Drop one file onto the dashed area, use **Browse files**, or choose **Paste text → Open log**.
- Review the line and group totals. Severity counts are for lines, including repeats. They depend on recognizable markers and can miss problems.
- Search message text as you type. Search ignores case and treats punctuation literally. Combine it with All, Errors & warnings, Error, Warning, Info, Debug or Unrecognized. The matching line count includes repeats across all matching groups, including groups beyond the current page. **Reset filters** clears both search and severity.
- Sort by frequency (default), first appearance or severity. Ties keep their original order. Use **Show more** for another 50 groups.
- Open a group to inspect the first 20 occurrences, their original line numbers, up to two lines on each side and any comparable first and last timestamps. Blank lines count towards line numbers. **Copy first line** copies one original line, including its timestamp. If blocked, the app selects a short line for manual copying. For a long line you can manually select a part or download the entire line.
- Use Tab and Shift+Tab to move, Enter or Space on buttons, arrow keys in the sort menu, and Escape to close a dialog. **Quick guide** explains common log terms.

## Download selected lines

1. Open a group. Check the individual lines you want to keep, including any surrounding context. With a keyboard, Tab moves between checkboxes and Space toggles a line.
2. Review your selection for private information. Overlapping context can show the same line twice. Checking it in one place checks it everywhere in that dialog.
3. Choose **Download selected** near the top of the dialog. The button at the bottom takes you back to the copy and download controls.

The file is named `log-lantern-lines.txt`. It contains each selected source line once in file order, including its full text and any original timestamp. No line numbers or labels are added. The file uses UTF-8 with a newline after each line (LF). The selection is limited to the displayed occurrences and context in one group and resets when you close the dialog.

## Privacy

The viewer reads text in the browser. It has no upload endpoint, remote assets, analytics, ads, account system or persistent log store. Scripts, styles and artwork are bundled. The page's content security policy disables script-initiated connections with `connect-src 'none'`. Log text is displayed as text, even when it looks like HTML.

Clear the log or close the tab when finished. The app holds the text, line positions and message groups in tab memory. Clear resets the viewer, search, selected lines and input controls, releases temporary download URLs, and drops references to the current log. An in-progress read can finish after cancellation and is discarded. Reclaiming memory is up to the browser. Clearing cannot securely erase memory, delete source files or downloads, or clear the operating system clipboard. Browsers, extensions and clipboard managers have their own privacy behavior.

**Check before copying, downloading or sharing.** Remove passwords, tokens, email addresses, IP addresses, names and other sensitive details. The app does no automatic redaction. Use made-up examples for public issues.

To check network activity locally, open the browser's developer tools, select Network, reload the file and try the sample. The page should request only local files. Avoid sharing network captures of private logs.

## Formats and limits

- Plain UTF-8 `.log` or `.txt`, or pasted text. The **10 MB** limit is 10 × 1024 × 1024 bytes (10 MiB). Pasted size is measured in UTF-8. Convert compressed, binary or differently encoded logs to UTF-8 first. Files with invalid UTF-8 or NUL characters are rejected to avoid silently changing their contents.
- Leading timestamps include `2026-01-20T17:30:00.123Z`, `2026-01-20 17:30:00+01:00` and `[17:30:00]`. A recognized prefix must end at whitespace or the end of the line. Up to three fractional digits are supported. Numeric offsets are limited to ±14:00. Unknown offsets such as `-00:00` are left in the text.
- Grouping strips a recognized timestamp and its surrounding separator whitespace. Everything else, including case, numbers, IDs, thread names and trailing spaces, matters. Search covers the grouped message. Unrecognized text stays visible.
- The viewer checks every occurrence in a group, even beyond the first 20. A range requires dated, nondecreasing timestamps of the same kind. Explicit offsets are applied for comparisons. Local dates without offsets are shown as written with a time-zone warning. Mixed, invalid, missing or backwards times cannot establish a reliable range. Clock-only logs keep their original times in the lines. The viewer never supplies a missing date or assumes a midnight rollover.
- Leading markers include `ERROR`, `FATAL` (counted as Error), `WARN`, `WARNING`, `INFO`, `DEBUG`, `[ERROR]` and `[Server thread/WARN]`. The viewer also understands explicit fields like `level=warn` and some thread prefixes like `[main] INFO`. Bare words need uppercase or explicit punctuation. Phrases like `ERROR-free` stay unrecognized. A sentence starting with a standalone uppercase marker can still be mistaken for a log level. Unusual formats and JSON fields may go unrecognized.
- Stack traces and other multiline events are separate lines. The viewer finds patterns. It cannot establish the root cause or fix an issue.
- The browser keeps the log and its index in memory. Parsing yields between batches, but many unique messages, millions of short lines, or very long lines can still be slow on limited hardware. Group previews stop at 280 characters. Lines longer than 10,000 UTF-16 code units are shown in navigable parts in details. Copy and download use the full original line. Split a slow log into smaller sections.

## Development

Plain HTML, CSS and JavaScript. [js/log.js](js/log.js) parses and filters logs, [js/app.js](js/app.js) handles the interface, and [js/sample.js](js/sample.js) embeds the sample so it works from disk. See [CONTRIBUTING.md](CONTRIBUTING.md) for test commands and how to propose changes.

## Reporting a bug

Use the [bug report template](.github/ISSUE_TEMPLATE/bug_report.md) with a short, invented example. Never paste a private log into an issue. Include the browser, version, operating system, steps, expected result and actual result.

## License

[MIT](LICENSE).
