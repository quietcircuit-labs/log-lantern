# Log Lantern

A free, offline log viewer for people learning to code, developers debugging an app, and game server operators sorting through noisy output. Find repeated messages, then read the exact lines around them.

## Run it

1. On GitHub, select **Code → Download ZIP**.
2. Extract the **whole** ZIP into a folder. Keep `style.css` and the `assets` and `js` folders alongside `index.html`.
3. Double-click **index.html** to open it in a current desktop browser on Windows, macOS or Linux.

No installation, server, Node.js, account or internet connection is needed to use the app.

## Try the sample

Select **Load sample log** or open [samples/minecraft.log](samples/minecraft.log) with **Browse files**. This is a fictional Minecraft-style server session with 21 nonempty lines, 15 message groups, five errors and three warnings.

The first group shows four failures saving chunk `[12, -4]`. Open it. At line 9, look just below the failure for a clue about disk space. A similar failure for chunk `[15, -4]` has its own group. The different coordinates matter.

Choose **Errors & warnings**. The sample now shows **8 matching lines in 3 groups**. Search for `chunk` to narrow that to five lines in two groups.

## Explore your own log

- Drop one file anywhere on the page, use **Browse files**, or choose **Paste text → Open log**. A file dropped while a log is open replaces it once it has loaded. If the new file can't be opened, or you cancel, the open log stays. **Clear log** returns you to the start.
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

- Plain text `.log` or `.txt` files, or pasted text. Names such as `catalina.out`, `error_log` and `app.jsonl` work too, and so do rotated ones such as `server.log.1`, `app.log-20260120` and `server.log.old`. Drop them on the page if the file picker hides them. Extract compressed logs such as `latest.log.gz` first.
- The **10 MB** limit is 10 × 1024 × 1024 bytes (10 MiB). It applies to the file and to its text measured in UTF-8.
- Files are read as UTF-8, or as UTF-16 when they start with a byte order mark, like files saved with `>` in Windows PowerShell 5. Convert other encodings to UTF-8 first. Files with invalid text or NUL characters are rejected to avoid silently changing their contents.
- Leading timestamps include `2026-01-20T17:30:00.123Z`, `2026-01-20 17:30:00 +01:00`, `[17:30:00]` and the layouts in the table below. A recognized prefix must end at whitespace or the end of the line, or after a date like `2026-01-20` at a colon. A time further along, as in web access logs that start with an address, stays in the text. One to nine fractional digits are supported. Numeric offsets are limited to ±14:00. Impossible dates and unknown offsets such as `-00:00` are left in the text. Month names must be English. Dates like `01/20/2026` count only in the layouts of the table, with the month first. Seconds or milliseconds since 1970 count only in fields like `ts=` and in JSON, and are shown as UTC.
- Grouping strips a recognized timestamp and its surrounding separator whitespace. Everything else, including case, numbers, IDs, levels, thread names and trailing spaces, matters. Docker, Kubernetes, supervisor and syslog put a name, time or header of their own in front of the program's line. Names and headers stay and the program's own time is stripped too. In JSON and `key=value` lines the time field is left out. The frame number of Unreal Engine and the seconds that 7 Days to Die counts from its start go with the time. Terminal color codes are ignored. Search covers the grouped message. Unrecognized text stays visible.
- The viewer checks every occurrence in a group, even beyond the first 20. A range requires dated, nondecreasing timestamps of the same kind. Explicit offsets are applied for comparisons. Local dates without offsets are shown as written with a time-zone warning. A named zone such as `Europe/Berlin` compares only with itself. Mixed, invalid, missing or backwards times cannot establish a reliable range. Neither can times without a date or dates without a year, which keep their original times in the lines. The viewer never supplies a missing date or year, or assumes a midnight rollover.
- Leading markers include `ERROR`, `FATAL`, `CRITICAL` and `SEVERE` (counted as Error), `WARN`, `WARNING`, `INFO`, `DEBUG`, `TRACE` (counted as Debug), `[ERROR]` and `[Server thread/WARN]`. Short forms such as `ERR`, `WRN` and `NOTICE` need an explicit position, like `[ERR]`, `level=warn` or a layout from the table. The short forms `ERR`, `ERRO`, `EXC`, `FTL`, `WRN`, `INF`, `DBG`, `DEBG`, `TRC` and `VRB` also count right after a time. The first marker decides, except after PHP-FPM's `NOTICE: PHP message:`, where the inner one counts. Bare words need uppercase or explicit punctuation. Phrases like `ERROR-free` stay unrecognized. A sentence starting with a standalone uppercase marker can still be mistaken for a log level. Unusual formats may go unrecognized. So do the ordinary lines of Unreal Engine, which name no level.
- JSON logs need one record per line. The level counts when the record also has a message, so `{"level":"WARN"}` on its own stays unrecognized.
- Stack traces and other multiline events are separate lines. The viewer finds patterns. It cannot establish the root cause or fix an issue.
- The browser keeps the log and its index in memory. Parsing yields between batches, but many unique messages, millions of short lines, or very long lines can still be slow on limited hardware. Group previews stop at 280 characters. Lines longer than 10,000 UTF-16 code units are shown in navigable parts in details. Copy and download use the full original line. Split a slow log into smaller sections.

### Layouts it knows

| From | For example |
| --- | --- |
| Minecraft servers, clients and proxies | `[17:30:00] [Server thread/WARN]: x`<br>`[17:30:00 WARN]: x`<br>`[20Jan2026 17:30:00.123] [main/INFO] [x/]: x`<br>`[2026-01-20 17:30:00:123 INFO] x` |
| Unreal Engine, 7 Days to Die, the Source engine, Valheim, BepInEx mods, Luanti and Terraria's TShock | `[2026.01.20-17.30.00:123][  0]LogNet: Warning: x`<br>`2026-01-20T17:30:00 12.345 ERR x`<br>`L 01/20/2026 - 17:30:00: x`<br>`01/20/2026 17:30:00: x`<br>`[Warning:   BepInEx] x`<br>`2026-01-20 17:30:00: ERROR[Main]: x`<br>`2026-01-20 17:30:00 - Utils: ERROR: x` |
| Java | `17:30:00.123 [main] ERROR App - x`<br>`20-Jan-2026 17:30:00.123 SEVERE [main] App x`<br>`Jan 20, 2026 5:30:00 PM App main` |
| Python | `2026-01-20 17:30:00,123 - app - ERROR - x`<br>`2026-01-20 17:30:00,123:ERROR:x`<br>`ERROR:app:x`<br>`2026-01-20 17:30:00.123 \| WARNING  \| app:main:1 - x` |
| .NET | `[17:30:00 ERR] x`<br>`fail: App.Program[0]` |
| Go and Rust | `time=2026-01-20T17:30:00Z level=ERROR msg=x`<br>`[2026-01-20T17:30:00Z ERROR app] x`<br>`E0120 17:30:00.123456 1 main.go:12] x` |
| PHP and Ruby | `[20-Jan-2026 17:30:00 UTC] PHP Warning: x`<br>`[2026-01-20 17:30:00] production.ERROR: x`<br>`E, [2026-01-20T17:30:00.123456 #1] ERROR -- : x` |
| nginx, Apache and PostgreSQL | `2026/01/20 17:30:00 [error] 1#1: x`<br>`[Tue Jan 20 17:30:00.123456 2026] [core:error] x`<br>`2026-01-20 17:30:00.123 UTC [1] ERROR:  x` |
| JSON loggers | `{"level":50,"time":1768930200123,"msg":"x"}`<br>`{"level":"error","message":"x","timestamp":"2026-01-20T17:30:00.123Z"}` |
| Containers, systems and tools | `mc-1  \| [17:30:00] [Server thread/WARN]: x`<br>`2026-01-20T17:30:00.123456789Z stderr F ERROR x`<br>`Jan 20 17:30:00 host app[1]: ERROR x`<br>`Jan 20 17:30:00 supervisord: app ERROR x`<br>`01-20 17:30:00.123  1234  5678 E Tag: x`<br>`##[error]x`<br>`npm error x` |

## Development

Plain HTML, CSS and JavaScript. [js/log.js](js/log.js) parses and filters logs, [js/app.js](js/app.js) handles the interface, and [js/sample.js](js/sample.js) embeds the sample so it works from disk. See [CONTRIBUTING.md](CONTRIBUTING.md) for test commands and how to propose changes.

## Reporting a bug

Use the [bug report template](.github/ISSUE_TEMPLATE/bug_report.md) with a short, invented example. Never paste a private log into an issue. Include the browser, version, operating system, steps, expected result and actual result.

## License

[MIT](LICENSE).
