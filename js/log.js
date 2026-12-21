"use strict";

const LogLantern = (() => {
  const LIMIT = 10 * 1024 * 1024;
  const levels = ["Error", "Warning", "Info", "Debug", "Unrecognized"];
  const aliases = {ERROR: 0, FATAL: 0, WARN: 1, WARNING: 1, INFO: 2, DEBUG: 3};
  const marker = /^(?:\[(?:[^\]\/\r\n]{1,120}\/)?(ERROR|FATAL|WARN(?:ING)?|INFO|DEBUG)\](?=$|[\s:|])|level=(ERROR|FATAL|WARN(?:ING)?|INFO|DEBUG)(?=$|\s)|(ERROR|FATAL|WARN(?:ING)?|INFO|DEBUG)(?=$|[\s:|]))/i;
  const stamp = /^(\[)?((?:(\d{4})-(\d\d)-(\d\d)[T ])?(\d\d):(\d\d):(\d\d)(?:[.,](\d{1,3}))?(Z|[+-]\d\d:?\d\d)?)(\])?(?=\s|$)/;

  function validateSize(bytes) {
    if (bytes > LIMIT) throw new Error("This log exceeds 10 MB. Try a smaller file or paste a shorter section.");
    if (!bytes) throw new Error("This log is empty. Choose a file or paste some text.");
  }

  function timestamp(line) {
    const m = stamp.exec(line);
    if (!m || Boolean(m[1]) !== Boolean(m[11])) return null;
    const [, , label, year, month, day, h, min, sec, fraction = "", zone] = m;
    if (+h > 23 || +min > 59 || +sec > 59 || (!year && zone)) return null;
    let time = ((+h * 60 + +min) * 60 + +sec) * 1000 + Number(fraction.padEnd(3, "0"));
    if (year) {
      const date = new Date(Date.UTC(+year, +month - 1, +day));
      if (date.getUTCFullYear() !== +year || date.getUTCMonth() !== +month - 1 ||
          date.getUTCDate() !== +day) return null;
      time += date.getTime();
      if (zone && zone !== "Z") {
        const hours = +zone.slice(1, 3), minutes = +zone.slice(-2);
        if (hours > 14 || minutes > 59 || (hours === 14 && minutes) ||
            zone === "-00:00" || zone === "-0000") return null;
        time -= (zone[0] === "-" ? -1 : 1) * (hours * 60 + minutes) * 60000;
      }
    }
    return {label, length: m[0].length, time, kind: zone ? "absolute" : year ? "local" : "clock"};
  }

  function classify(message) {
    // Some Java loggers put the thread name before the level.
    let line = message.trimStart();
    if (line[0] === "[") line = line.replace(/^\[(?:main|Server thread|Render thread|worker-\d+)\]\s+/i, "");
    const match = marker.exec(line);
    if (!match) return 4;
    if (match[1] || match[2]) return aliases[(match[1] || match[2]).toUpperCase()];
    // A bare lower-case word in prose is weak evidence without punctuation.
    const word = match[3];
    const separator = line[word.length];
    if (word !== word.toUpperCase() && separator !== ":" && separator !== "|") return 4;
    return aliases[word.toUpperCase()];
  }

  // Yield between batches so a large import can paint progress and be cancelled.
  const pause = () => new Promise(resolve => setTimeout(resolve, 0));

  async function parse(text, active = () => true) {
    validateSize(text.length);
    validateSize(new Blob([text]).size);
    // Store positions, not millions of separate strings, for short, repetitive logs.
    // Most logs only use LF. Use the native delimiter scan for that common case.
    const newline = text.includes("\r") ? /\r\n?|\n/g : null;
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
      const line = raw.trimStart();
      if (line) {
        const stamp = line[0] === "[" || (line[0] >= "0" && line[0] <= "9") ? timestamp(line) : null;
        const message = stamp ? line.slice(stamp.length).trimStart() : raw;
        let group = byMessage.get(message);
        if (!group) {
          group = {message, first: index, last: index, count: 0, level: classify(message)};
          if (stamp) {
            group.kind = stamp.kind;
            group.lastTime = stamp.time;
          }
          byMessage.set(message, group);
          groups.push(group);
        } else {
          hasRepeats = true;
          // A reversal or missing time anywhere in the group invalidates its range.
          if (group.kind && group.kind !== "mixed") {
            if (!stamp || stamp.kind !== group.kind || stamp.time < group.lastTime) group.kind = "mixed";
            else group.lastTime = stamp.time;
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
    const first = timestamp(log.original(group.first).trimStart());
    const last = timestamp(log.original(group.last).trimStart());
    if (!first || !last) return "Missing or unrecognized timestamp on the first or last line.";
    if (group.kind === "mixed") {
      return "Cannot compare these times. An occurrence has a missing, mixed or backwards timestamp.";
    }
    if (group.kind === "clock") return "Time only · Dates are missing. A range across midnight cannot be determined.";
    const note = group.kind === "local" ? " (local clock, time zone unknown)" : "";
    if (group.count === 1) return "Timestamp · " + first.label + note;
    return "First · " + first.label + "   Last · " + last.label + note;
  }

  return {LIMIT, levels, validateSize, timestamp, classify, parse, filter, timeRange};
})();

if (typeof module !== "undefined") module.exports = LogLantern;
