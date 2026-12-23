"use strict";

const LogLantern = (() => {
  const LIMIT = 10 * 1024 * 1024;
  const levels = ["Error", "Warning", "Info", "Debug", "Unrecognized"];

  // Every pattern below is anchored and its runs are capped or cannot overlap, so a crafted line
  // stays quick to read.
  const atStart = (patterns, flags) => new RegExp("^(?:" + [].concat(patterns).join("|") + ")", flags);

  // Full words may stand alone. Short forms need an explicit position, such as brackets or level=.
  // Everything else in levelOf counts only inside JSON or the layout of one product.
  const FULL = "ERROR|FATAL|CRITICAL|SEVERE|WARN(?:ING)?|INFO|DEBUG|TRACE";
  const WORD = FULL + "|ERR|CRIT|ALERT|EMERG(?:ENCY)?|PANIC|FTL|WRN|NOTICE|INF|DBG|TRC|VRB";
  const levelOf = {};
  [
    "ERROR FATAL CRITICAL SEVERE ERR CRIT ALERT EMERG EMERGENCY PANIC FTL EXC DPANIC FAIL PARSE PANI FATA ERRO ERR! E F",
    "WARN WARNING WRN W",
    "INFO NOTICE SUCCESS INF INFORMATION LOG STRICT DEPRECATED HTTP TIMING MESSAGE DISPLAY ACTION I",
    "DEBUG TRACE DBG TRC VRB VERBOSE VERYVERBOSE CONFIG FINE FINER FINEST DBUG TRCE DEBU DEBG TRAC VERB SILLY SILL D V"
  ].forEach((words, level) => { for (const word of words.split(" ")) levelOf[word] = level; });

  // Up to twelve key=value fields in front of the one that is looked for. Quoted values may
  // escape any character with a backslash, as Go's slog does.
  const PAIRS = "(?:[\\w.]{1,40}=(?:\"(?:\\\\[\\s\\S]|[^\"\\\\]){0,200}\"|[^\\s\"]{0,200}) ){0,12}";

  // Levels at the start of a line. Here the punctuation is evidence enough in any letter case.
  const END = "(?=[\\s:|]|$)";
  const LOOSE = atStart([
    "\\[[ \\t]{0,9}(" + WORD + ")[ \\t]{0,9}\\]" + END, // [WARN] and [INFO ]
    "\\[[^[\\]/]{1,120}/(" + WORD + ")[ \\t]{0,9}\\]" + END, // [Server thread/WARN]
    PAIRS + "level=(" + WORD + ")(?:[+-]\\d{1,3})?(?!\\S)", // level=warn and Go's level=INFO+2
    "(" + FULL + ")(?=[:|])" // Warning: x
  ], "i");
  // Here the case has to match too, because ordinary sentences can look similar.
  const STRICT = atStart([
    "(" + FULL + ")" + END,
    "\\[(" + FULL + ")[ \\t]{1,9}[^\\s\\]]{1,120}\\]" + END, // Rust: [INFO  my_app::db]
    "[\\w-]{1,60}\\.(" + WORD + ")(?=[:|])", // PHP: production.ERROR:
    "- (?:.{0,120}? - )?(" + FULL + ")(?= - |$)", // Python: - my_app - ERROR - x
    "\\| (" + FULL + "|SUCCESS) {1,9}\\|(?!\\S)", // Python's loguru: | WARNING  | app:save:42 - x
    "(fail|crit|dbug|trce): [^\\s[]{1,200}\\[\\d{1,10}\\](?!\\S)", // .NET: fail: MyApp.Program[0]
    "\\[[\\w-]{1,60}:(?:(emerg|alert|crit|error|warn|notice|info|debug)|(trace)[1-8])\\](?!\\S)", // Apache: [core:error]
    "nginx: \\[(emerg|alert|crit|error|warn|notice|info|debug)\\] ",
    "##\\[(error|warning|notice|debug)\\]", // GitHub Actions
    "(NOTICE|ALERT):(?! PHP message:)(?!\\S)", // PHP-FPM
    "PHP (?:(?:Recoverable )?([Ff]atal|Parse) error|(Warning|Notice|Deprecated)|(Strict) Standards): ",
    "\\[\\d{1,10}\\] (?:[^\\s@]{1,63}@[^\\s@]{1,63} )?(DEBUG|LOG|INFO|NOTICE|WARNING|ERROR|FATAL|PANIC): {2}", // PostgreSQL
    "([IWEF]) +\\d{1,10} [^\\s:\\]]{1,120}:\\d{1,10}\\] ", // Kubernetes: E 1234 file.go:12]
    "\\d{1,10} +\\d{1,10} ([VDIWEF]) [^\\s:]{1,64} *: ", // Android: 1234  5678 E MyTag: x
    "\\[(CONFIG|FINE|FINER|FINEST)\\](?!\\S)", "(CONFIG|FINE|FINER|FINEST)(?=:(?!\\S)| \\[)", // Java
    "[DIWEFA], \\[#\\d{1,10}\\] +(DEBUG|INFO|WARN|ERROR|FATAL) -- ", // Ruby: E, [#12] ERROR -- : x
    "npm (ERR!|error|WARN|warn|notice|http|timing|info|verb|verbose|sill|silly) ",
    "(PANI|FATA|ERRO|WARN|INFO|DEBU|TRAC)\\[\\d{4,10}\\] ", // Go's logrus in a terminal: WARN[0012]
    "(?:main|ServerMain) (FATAL|ERROR|WARN|INFO|DEBUG|TRACE) ", // Log4j about itself
    "Log[A-Z]\\w{0,60}: (Fatal|Error|Warning|Display|Verbose|VeryVerbose):(?!\\S)", // Unreal Engine: LogNet: Warning: x
    "\\[(Fatal|Error|Warning|Message|Info|Debug) {0,3}:(?:[^\\]]{10}|[^\\s\\]][^\\]]{10,79})\\](?!\\S)" // BepInEx pads both: [Info   :   BepInEx] x
  ]);
  // These are clear enough only right after a time.
  const TIMED = atStart([
    "(ERRO?|EXC|FTL|WRN|INF|DE?BG|TRC|VRB)" + END, // 7 Days to Die, supervisor and zerolog: ERR x
    "(ERROR|WARNING|ACTION|INFO|VERBOSE|TRACE)\\[[^\\]]{1,60}\\]:(?!\\S)", // Luanti: ERROR[Main]: x
    "- [^\\s:]{1,60}: (ERROR|WARNING|INFO|VERBOSE):(?!\\S)" // Terraria's TShock: - Utils: ERROR: x
  ]);
  // What may stand before the level: the container's name from Docker Compose ("web-1  | "), the
  // headers of Kubernetes ("stdout F "), PHP-FPM, supervisor ("supervisord: app ") and syslog
  // ("host app[12]: "), then a thread name in brackets.
  const HEADER = /^(?:[\w.-]{1,64} {2,64}\| |std(?:out|err) [FP] |(?:NOTICE: )?PHP message: |\/?supervisord: [\w.:-]{1,64} |(?:[\w.:-]{1,64} )?[^\s:[\]]{1,64}\[\d{1,10}\]: ){1,2}/;
  const THREAD = /^\[[^\]]{1,120}\]\s+/;
  // What may stand before the time: a container's name, or BepInEx's mark on lines of the game itself.
  const NAME = /^(?:[\w.-]{1,64} {2,64}\| |\[\w{4,7} {0,3}: Unity Log\] )/;

  // Fields of the usual JSON loggers, one record per line.
  const JSON_TIME_KEYS = /"(time|ts|timestamp|datetime|asctime|@t|@timestamp)"\s*:/gi;
  const JSON_LEVEL_KEYS = /"(level|log\.level|level_?name|loglevel|severity|@l)"\s*:/gi;
  const JSON_TIME = /"(?:time|ts|timestamp|datetime|asctime|@t|@timestamp)"\s*:\s*(?:"([^"\\]{8,40})"|(\d{10}(?:\d{3})?(?:\.\d{1,9})?))(?=\s*([,}]))/gi;
  const JSON_LEVEL = new RegExp("\"(?:level|log\\.level|level_?name|loglevel|severity|@l)\"\\s*:\\s*(?:\"(" + WORD +
    "|DPANIC|INFORMATION|LOG|VERBOSE|SILLY)(?:[+-]\\d{1,3})?\"|([1-6])0)(?=\\s*[,}])", "gi");
  const JSON_TEXT = /"(?:msg|message|messagetemplate|event|@mt?)"\s*:\s*"/gi;

  // Times. The fraction may have 1 to 9 digits. Bedrock puts a colon before exactly three.
  const MONTHS = {JAN: 1, FEB: 2, MAR: 3, APR: 4, MAY: 5, JUN: 6, JUL: 7, AUG: 8, SEP: 9, OCT: 10, NOV: 11, DEC: 12};
  // 2026-01-20T17:30:00.123Z, 2026/01/20 17:30:00, 20-Jan-2026 17:30:00, 21Dec2026 18:42:01.123 or 17:30:00
  const NUMERIC = /^(?:(\d{4})([-/])(\d\d)\2(\d\d)[T ]|(\d{1,2})([-/]?)([A-Za-z]{3})\6(\d{4}) )?(\d\d):(\d\d):(\d\d)(?:[.,](\d{1,9})|:(\d{3}))?(Z|[+-]\d\d:?\d\d)?/;
  // A zone after a space. "-1000" could be an amount, so it counts only before the closing bracket.
  const ZONE = /^ (?:(UTC|GMT|[+-]\d\d:\d\d)(?=[\s\]]|$)|([+-]\d{4})(?=\]))/;
  // PHP and PostgreSQL can print the name of a zone. PostgreSQL also prints offsets like +03.
  const PHP_ZONE = atStart(" (?!(?:" + WORD + ")\\])([A-Z]{2,5}|[A-Z][A-Za-z_]{1,30}(?:/[\\w+-]{1,30}){1,2})(?=\\])");
  const POSTGRES_ZONE = /^ (?!(?:ERROR|FATAL|WARN|INFO|DEBUG|TRACE) )([A-Z]{2,5}|[+-]\d\d)(?= \[\d{1,10}\] (?:[^\s@]{1,63}@[^\s@]{1,63} )?[A-Z]{3,9}: {2})/;
  // 7 Days to Die adds the seconds since it was started: 2026-01-20T17:30:00 12.345 INF x
  const UPTIME = /^ \d{1,9}\.\d{3}(?= (?:ERR|EXC|WRN|INF) )/;
  // time=2026-01-20T17:30:00Z or ts="…", also after a few other fields
  const FIELD = atStart("(" + PAIRS + ")(?:time|ts|t)=(?:\"([^\"]{8,40})\"|(\\S{8,40}))(?!\\S)");

  // Layouts with the month first, a 12-hour clock or no year. "keep" is a mark in front of the time
  // that has to stay in the message.
  const MONTH = "(?<month>Jan|Feb|Mar|Apr|May|Jun|Jul|Aug|Sep|Oct|Nov|Dec)";
  const CLOCK = "(?<hour>\\d\\d):(?<min>\\d\\d):(?<sec>\\d\\d)(?:\\.(?<fraction>\\d{1,9}))?";
  // Apache: [Tue Dec 22 10:15:30.123456 2026]
  const APACHE = atStart("\\[(?<label>(?:Mon|Tue|Wed|Thu|Fri|Sat|Sun) " + MONTH + " (?<day>[ \\d]\\d) " + CLOCK + " (?<year>\\d{4}))\\](?!\\S)");
  // Unreal Engine: [2026.01.20-17.30.00:123][  0]LogNet: x. The number counts frames and goes with the time.
  const UNREAL = atStart("\\[(?<label>(?<year>\\d{4})\\.(?<month>\\d\\d)\\.(?<day>\\d\\d)-(?<hour>\\d\\d)\\.(?<min>\\d\\d)\\.(?<sec>\\d\\d):(?<fraction>\\d{3}))\\]\\[[ \\d]{2}\\d{1,4}\\]");
  // Source engine: L 01/20/2026 - 17:30:00: x, and Valheim: 01/20/2026 17:30:00: x
  const SLASHED = atStart("(?:(?<keep>L) )?(?<label>(?<month>\\d\\d)/(?<day>\\d\\d)/(?<year>\\d{4})(?: -)? " + CLOCK + "):(?!\\S)");
  // Java's own logger: Dec 22, 2026  9:05:03 AM
  const JAVA = atStart("(?<label>" + MONTH + " (?<day>\\d\\d), (?<year>\\d{4}) (?<hour>[ \\d]?\\d):(?<min>\\d\\d):(?<sec>\\d\\d) (?<half>[AP])M)(?!\\S)");
  // syslog and journalctl: Dec  5 10:15:30, and unpadded Dec 5 10:15:30
  const SYSLOG = atStart("(?<label>" + MONTH + " (?<day> ?\\d{1,2}) " + CLOCK + ")(?!\\S)");
  // Kubernetes: E1222 10:15:30.123456    1234 file.go:12]
  const KLOG = atStart("(?<keep>[IWEF])(?<label>(?<month>\\d\\d)(?<day>\\d\\d) " + CLOCK + ")(?= +\\d{1,10} [^\\s:\\]]{1,120}:\\d{1,10}\\] )");
  // Android: 12-22 10:15:30.123  1234  5678 E MyTag: x
  const ANDROID = atStart("(?<label>(?<month>\\d\\d)-(?<day>\\d\\d) " + CLOCK + ")(?= +\\d{1,10} +\\d{1,10} [VDIWEF] )");
  // Ruby: E, [2026-12-22T10:15:30.123456 #12]
  const RUBY = atStart("(?<keep>[DIWEFA], \\[)(?<label>(?<year>\\d{4})-(?<month>\\d\\d)-(?<day>\\d\\d)T" + CLOCK + ") (?=#\\d{1,10}\\] )");

  // Color codes from a terminal.
  const COLOR = /\x1b\[[0-9;:]{0,64}[mK]/g;

  function validateSize(bytes) {
    if (bytes > LIMIT) throw new Error("This log exceeds 10 MB. Try a smaller file or paste a shorter section.");
    if (!bytes) throw new Error("This log is empty. Choose a file or paste some text.");
  }

  // Check every component. A date or year that the layout does not have is NaN. Returns milliseconds,
  // the nanoseconds left over, and the kind of time: only times of the same kind can be compared.
  function moment(year, month, day, hour, min, sec, fraction, zone) {
    if (hour > 23 || min > 59 || sec > 59) return null;
    let time = ((hour * 60 + min) * 60 + sec) * 1000, nano = 0, kind = "clock";
    if (day >= 0) {
      // syslog, Kubernetes and Android leave out the year. 2000 had a 29 February.
      const full = year >= 0 ? year : 2000, date = new Date(Date.UTC(full, month - 1, day));
      // An impossible date rolls over to one with another day or year.
      if (date.getUTCFullYear() !== full || date.getUTCDate() !== day) return null;
      time += date.getTime();
      kind = year >= 0 ? "local" : "yearless";
    }
    if (zone) {
      if (kind !== "local") return null;
      kind = "absolute";
      const back = zone[0] === "-";
      if (back || zone[0] === "+") {
        const minutes = +zone.slice(3).replace(":", ""), offset = zone.slice(1, 3) * 60 + minutes;
        if (minutes > 59 || offset > 14 * 60 || (back && !offset)) return null;
        time -= (back ? -offset : offset) * 60000;
      // The offset of a named zone is not known here, so times in it compare only with each other.
      } else if (zone !== "Z" && zone !== "UTC" && zone !== "GMT") kind = zone;
    }
    if (fraction) {
      const all = +fraction.padEnd(9, "0");
      nano = all % 1e6;
      time += (all - nano) / 1e6;
    }
    return {time, nano, kind};
  }

  function numericTime(line) {
    const open = line[0] === "[", text = open ? line.slice(1) : line, m = NUMERIC.exec(text);
    if (!m) return null;
    const [all, year, , month, day, day2, , name, year2, hour, min, sec, fraction, millis, offset] = m;
    let end = all.length, zone = offset;
    if (!zone && (day || day2) && text[end] === " ") {
      const rest = text.slice(end);
      const named = ZONE.exec(rest) || (open ? day2 && PHP_ZONE.exec(rest) :
        day && (POSTGRES_ZONE.exec(rest) || (!fraction && text[10] === "T" && UPTIME.exec(rest))));
      if (named) { zone = named[1] || named[2]; end += named[0].length; }
    }
    const closed = open && text[end] === "]";
    let skip = closed ? end + 1 : end;
    // After a date in digits a colon may follow: 2026-01-20 17:30:00: x
    if (text[skip] === ":" && day && !(text[skip + 1] >= "0" && text[skip + 1] <= "9")) skip++;
    else if (text[skip] && text[skip].trim()) return null;
    // Paper and others keep the level in the same brackets: [18:42:01 WARN]: x
    const keep = open && !closed ? "[" : "";
    if (keep && matchLevel(keep + text.slice(end).trimStart()) < 0) return null;
    const t = moment(+(year || year2), name ? MONTHS[name.toUpperCase()] : +month, +(day || day2), +hour, +min, +sec, fraction || millis, zone);
    return t && {...t, label: text.slice(0, end), length: line.length - text.length + skip, keep};
  }

  function namedTime(line) {
    if (line.length < 15) return null;
    const layout = line[0] === "[" ? line[5] === "." ? UNREAL : APACHE :
      line[1] === "," ? RUBY : line[1] === " " || line[2] === "/" ? SLASHED : line[2] === "-" ? ANDROID :
      line[3] === " " ? line[6] === "," ? JAVA : SYSLOG : line[5] === " " ? KLOG : null;
    const m = layout && layout.exec(line);
    if (!m) return null;
    const {label, keep = "", year, month, day, hour, min, sec, fraction, half} = m.groups;
    if (half && (hour < 1 || hour > 12)) return null;
    const t = moment(+year, MONTHS[month.toUpperCase()] || +month, +day, half ? hour % 12 + (half === "P" ? 12 : 0) : +hour, +min, +sec, fraction);
    return t && {...t, label, length: m[0].length, keep: keep && keep.padEnd(2)};
  }

  // The time in a field, as written or as seconds or milliseconds since 1970. In both of those the
  // first ten digits are whole seconds.
  function valueTime(text) {
    if (/^\d{10}(?:\d{3})?(?:\.\d{1,9})?$/.test(text)) {
      const digits = text.replace(".", ""), fraction = digits.slice(10, 19);
      text = new Date(digits.slice(0, 10) * 1000).toISOString().slice(0, 19) + (fraction && "." + fraction) + "Z";
    }
    const t = leadingTime(text);
    return t && !t.keep && t.length === text.length ? t : null;
  }

  function fieldTime(line) {
    const m = FIELD.exec(line), t = m && valueTime(m[2] || m[3]);
    return t && {...t, length: m[0].length, keep: m[1]};
  }

  function readJson(line) {
    try { return JSON.parse(line); } catch { return null; }
  }

  // The first match among a JSON record's own fields. Nested objects and text in strings do not count.
  function jsonField(line, pattern, unique = false) {
    if (!line.trimEnd().endsWith("}")) return null;
    let depth = 0, i = 0, quoted = false, first = null;
    const seen = new Set();
    pattern.lastIndex = 0;
    for (let m; (m = pattern.exec(line));) {
      for (; i < m.index; i++) {
        const c = line[i];
        if (c === "\\") i++;
        else if (c === "\"") quoted = !quoted;
        else if (quoted) continue;
        else if (c === "{" || c === "[") depth++;
        else if (c === "}" || c === "]") depth--;
      }
      if (depth === 1 && !quoted) {
        if (unique) {
          const key = m[1].toLowerCase();
          if (seen.has(key)) return false;
          seen.add(key);
        }
        if (!first) first = m;
        if (!unique) return first;
      }
    }
    return first;
  }

  function jsonTime(line) {
    if (jsonField(line, JSON_TIME_KEYS, true) === false) return null;
    const m = jsonField(line, JSON_TIME), t = m && valueTime(m[1] || m[2]);
    if (!t || !readJson(line)) return null;
    // One comma goes with the field: the one after it, or the one before a last field.
    const end = m.index + m[0].length, before = line.slice(0, m.index), last = m[3] === "}";
    return {...t, length: last ? end : line.indexOf(",", end) + 1, keep: last ? before.replace(/,\s*$/, "") : before};
  }

  function leadingTime(line) {
    const first = line[0];
    if (first >= "0" && first <= "9") return line[2] === "/" || (line[2] === "-" && line[5] === " ") ? namedTime(line) : numericTime(line);
    if (first === "[") return line[4] === " " || line[5] === "." ? namedTime(line) : numericTime(line);
    if (first === "{") return jsonTime(line);
    if (first >= "a" && first <= "z") return fieldTime(line);
    return first >= "A" && first <= "W" ? namedTime(line) : null;
  }

  // The time of a line: its text, how much of the line to skip, what to keep from the skipped part,
  // and the values to compare.
  function timestamp(line, named = true) {
    const t = leadingTime(line);
    if (t) return t;
    // A container name or a system header can stand before the program's own time, as in
    // "web-1  | stdout F 12:00:00 ERR x" or "myhost app[12]: 10:15:30 ERR x".
    for (const prefix of [named && NAME, HEADER]) {
      if (!prefix) continue;
      const m = prefix.exec(line), own = m && leadingTime(line.slice(m[0].length));
      if (own) return {...own, length: m[0].length + own.length, keep: m[0] + own.keep};
    }
    return null;
  }

  const without = (line, stamp) => stamp.keep + line.slice(stamp.length).trimStart();

  // The message without its time. Docker, Kubernetes and syslog put their own time and header in
  // front of the program's line. What follows is read like any other line.
  function untimed(line, stamp) {
    const rest = without(line, stamp);
    if ((stamp.kind !== "absolute" && stamp.kind !== "yearless") || stamp.keep.includes("{")) return rest;
    const header = HEADER.exec(rest), from = header ? header[0].length : 0;
    const inner = rest.slice(from), own = timestamp(inner);
    // A nested game logger can put its header after its own clock, or in the same brackets as its level.
    const nestedMessage = own && without(inner, own);
    const nested = own && (own.keep || THREAD.exec(nestedMessage) ||
      /^\[(?:[^\]]{1,80}\/)?(?:ERROR|FATAL|CRITICAL|SEVERE|WARN(?:ING)?|INFO|DEBUG|TRACE)[ \t]{0,9}\](?=[:|]|\s|$)/i.test(nestedMessage));
    const docker = stamp.label.length > 29 && /\.\d{9}(?:Z|[+-]\d\d:\d\d)$/.test(stamp.label) &&
      (stamp.keep || header || nested);
    // A container's name does not come with a time.
    if (!docker && (!header || header[0].endsWith("| "))) return rest;
    if (!own) return rest;
    // Docker's time can stand in front of the one from syslog, and that in front of the program's.
    return rest.slice(0, from) + (docker && own.kind === "yearless" ? untimed(inner, own) : without(inner, own));
  }

  function matchLevel(line, timed) {
    const m = LOOSE.exec(line) || STRICT.exec(line) || (timed && TIMED.exec(line));
    return m ? levelOf[m.find((word, i) => i && word).toUpperCase()] : -1;
  }

  // A JSON line is a log record when a message stands next to its level. Numbers are those of pino
  // and bunyan. Serilog leaves the level out for Information.
  function jsonLevel(line) {
    if (jsonField(line, JSON_LEVEL_KEYS, true) === false) return -1;
    const text = jsonField(line, JSON_TEXT), m = text && jsonField(line, JSON_LEVEL), record = text && readJson(line);
    if (!record) return -1;
    if (m) return m[1] ? levelOf[m[1].toUpperCase()] : [3, 3, 2, 1, 0, 0][m[2] - 1];
    return text[0][1] === "@" && !("@l" in record) ? 2 : -1;
  }

  function classify(message, timed) {
    let line = message.trimStart(), level = -1;
    for (const prefix of [null, HEADER, THREAD]) {
      const m = prefix && prefix.exec(line);
      if (prefix && !m) continue;
      if (m) line = line.slice(m[0].length).trimStart();
      level = line[0] === "{" ? jsonLevel(line) : matchLevel(line, timed && prefix !== THREAD);
      if (level >= 0) return level;
    }
    return 4;
  }

  // Yield between batches so a large import can paint progress and be cancelled.
  const pause = () => new Promise(resolve => setTimeout(resolve, 0));

  async function parse(text, active = () => true) {
    validateSize(text.length);
    validateSize(new Blob([text]).size);
    // Store positions, not millions of separate strings, for short, repetitive logs.
    // Most logs only use LF. Use the native delimiter scan for that common case.
    const newline = text.includes("\r") ? /\r\n?|\n/g : null;
    // Look for color codes and names in front of the time only in files that can have them.
    const colored = text.includes("\x1b"), named = text.includes("|") || text.includes(" Unity Log] ");
    let capacity = 1;
    if (newline) {
      for (let i = 0; i < text.length; i++) {
        if (text[i] === "\n" || (text[i] === "\r" && text[i+1] !== "\n")) capacity++;
      }
    } else {
      for (let i = text.indexOf("\n"); i >= 0; i = text.indexOf("\n", i+1)) capacity++;
    }
    const starts = new Uint32Array(capacity);
    const next = new Uint32Array(capacity);
    const groups = [], counts = levels.map(() => 0);
    let hasRepeats = false;
    const byMessage = new Map();
    let start = 0, total = 0, length = 0;
    let deadline = performance.now() + 14;
    while (start < text.length) {
      const end = newline ? newline.exec(text)?.index ?? -1 : text.indexOf("\n", start);
      const raw = text.slice(start, end < 0 ? text.length : end);
      const index = length++;
      starts[index] = start;
      start = end < 0 ? text.length : newline ? newline.lastIndex : end+1;
      const plain = colored ? raw.replace(COLOR, "") : raw, line = plain.trimStart();
      if (line) {
        // A byte order mark is part of the file, not of the first line.
        const stamp = timestamp(line, named), message = stamp ? untimed(line, stamp) : plain.replace(/^\uFEFF/, "");
        // The level can depend on the timestamp, so a group is the message and its level together.
        const level = classify(message, stamp), key = message + "\u0000" + level;
        let group = byMessage.get(key);
        if (!group) {
          group = {message, first: index, last: index, count: 0, level};
          if (stamp) {
            group.kind = stamp.kind;
            group.lastTime = stamp.time;
            group.lastNano = stamp.nano;
          }
          byMessage.set(key, group);
          groups.push(group);
        } else {
          hasRepeats = true;
          // A reversal or missing time anywhere in the group invalidates its range.
          if (group.kind && group.kind !== "mixed") {
            if (!stamp || stamp.kind !== group.kind || (stamp.time - group.lastTime || stamp.nano - group.lastNano) < 0) {
              group.kind = "mixed";
            } else {
              group.lastTime = stamp.time;
              group.lastNano = stamp.nano;
            }
          }
          next[group.last] = index;
          group.last = index;
        }
        group.count++;
        counts[group.level]++;
        total++;
      }
      if (length % 4096 === 0 && performance.now() >= deadline) {
        await pause();
        if (!active()) return null;
        deadline = performance.now() + 14;
      }
    }
    validateSize(total);
    byMessage.clear();
    function original(i) {
      let end = i+1 < length ? starts[i+1] : text.length;
      if (text[end-1] === "\n") end--;
      if (text[end-1] === "\r") end--;
      return text.slice(starts[i], end);
    }
    return {groups, counts, total, original, next, length, hasRepeats};
  }

  // Order by buckets. Equal ranks retain their order in the source file.
  async function filter(log, query, level, order, active = () => true) {
    const {groups, total, hasRepeats} = log;
    if (!query && level === -1 && (order === "first" || (order === "frequency" && !hasRepeats))) {
      return {items:groups, lines:total};
    }
    let lines = 0, matched = 0;
    const needle = query.toLowerCase();
    const buckets = new Map();
    let deadline = performance.now() + 14;
    for (let i = 0; i < groups.length; i++) {
      if (i % 4096 === 0 && performance.now() >= deadline) {
        await pause();
        if (!active()) return null;
        deadline = performance.now() + 14;
      }
      const g = groups[i];
      if (level === "issues" ? g.level > 1 : level !== -1 && g.level !== level) continue;
      if (needle && !g.message.toLowerCase().includes(needle)) continue;
      lines += g.count;
      matched++;
      const rank = order === "frequency" ? -g.count : order === "severity" ? g.level : 0;
      if (!buckets.has(rank)) buckets.set(rank, []);
      buckets.get(rank).push(g);
    }
    if (buckets.size === 1) return {items:buckets.values().next().value, lines};
    const items = new Array(matched);
    let pos = 0;
    for (const rank of [...buckets.keys()].sort((a,b) => a-b)) {
      for (const group of buckets.get(rank)) {
        items[pos++] = group;
        if (pos % 16384 === 0 && performance.now() >= deadline) {
          await pause();
          if (!active()) return null;
          deadline = performance.now() + 14;
        }
      }
    }
    return {items, lines};
  }

  function timeRange(log, group) {
    const [first, last] = [group.first, group.last].map(i => timestamp(log.original(i).replace(COLOR, "").trimStart()));
    if (!first || !last) return "Missing or unrecognized timestamp on the first or last line.";
    if (group.kind === "mixed") {
      return "Cannot compare these times. An occurrence has a missing, mixed or backwards timestamp.";
    }
    if (group.kind === "clock") return "Time only · Dates are missing. A range across midnight cannot be determined.";
    if (group.kind === "yearless") return "Month and day only · Years are missing. A range across New Year cannot be determined.";
    const note = group.kind === "absolute" ? "" : group.kind === "local" ? " (local clock, time zone unknown)" : " (local clock, UTC offset unknown)";
    if (group.count === 1) return "Timestamp · " + first.label + note;
    return "First · " + first.label + "   Last · " + last.label + note;
  }

  return {LIMIT, levels, validateSize, timestamp, classify, parse, filter, timeRange};
})();

if (typeof module !== "undefined") module.exports = LogLantern;
