// Run with Node.js 20+ from the project directory.
const test = require("node:test");
const assert = require("node:assert/strict");
const fs = require("node:fs");
const {LIMIT, parse, timestamp, filter, timeRange} = require("../js/log.js");

test("empty, whitespace and oversized input, including UTF-8", async () => {
  for (const input of ["", " \r\n\t"]) await assert.rejects(parse(input), /empty/);
  for (const input of ["a".repeat(LIMIT+1), "é".repeat(LIMIT/2+1)]) {
    await assert.rejects(parse(input), /10 MB/);
  }
});

test("preserves original text, blank line offsets, indentation and mixed newlines", async () => {
  const data = await parse("  plain  \r\n\nplain\r  plain  \n");
  assert.equal(data.total, 3);
  assert.equal(data.groups.length, 2);
  assert.equal(data.original(0), "  plain  ");
  assert.equal(data.original(1), "");
  assert.equal(data.next[0], 3);
  assert.equal(data.original(3), "  plain  ");
  assert.match(timeRange(data, data.groups[0]), /Missing/);
});

test("timestamps group repeats without discarding IDs", async () => {
  const data = await parse("2026-01-01T01:00:00.021Z ERROR id=7\n2026-01-01 01:00:01Z ERROR id=8\n[2026-01-01T03:00:10+02:00] ERROR id=7");
  assert.equal(data.groups.length, 2);
  assert.equal(data.groups[0].count, 2);
  assert.match(timeRange(data, data.groups[0]), /01:00:00.021Z.*03:00:10\+02:00/);
});

test("invalid or ambiguous times are not silently corrected", async () => {
  for (const invalid of ["2025-02-29T10:00:00Z", "25:00:00", "[12:00:00", "10:03:23.99999"]) {
    assert.equal(timestamp(invalid), null);
  }
  for (const other of ["[00:00:02]", "2025-01-01T00:00:02Z", ""]) {
    const data = await parse("[23:59:59] abc\n" + (other ? other + " " : "") + "abc");
    assert.match(timeRange(data, data.groups[0]), /Cannot compare|Missing/);
  }
});

test("level markers, prose, unknown formats and script-like text", async () => {
  const html = "<script>alert('hello')</script>";
  const data = await parse(["INFO: ok","[warn] slow","DEBUG value","[FATAL] no","ERROR failed",
    "No error here", "Error rate fell", "error free", "???",html].join("\n"));
  assert.deepEqual(data.counts, [2,1,1,1,5]);
  assert.equal(data.original(9), html);
});

test("literal case-insensitive search, severity and stable sorting", async () => {
  const data = await parse("INFO one\nDEBUG [x]\nERROR two\nDEBUG [x]");
  const {groups} = data;
  const results = async (...args) => (await filter(data, ...args)).items;
  assert.deepEqual(await results(".*", -1, "first"), []);
  assert.deepEqual(await results("[X]", 3, "first"), [groups[1]]);
  assert.deepEqual(await results("[X]", 0, "first"), []);
  assert.deepEqual(await results("", -1, "first"), groups);
  assert.deepEqual(await results("", -1, "severity"), [groups[2],groups[0],groups[1]]);
  assert.deepEqual(await results("", -1, "frequency"), [groups[1],groups[0],groups[2]]);
});

test("sample file agrees with the embedded Minecraft example", async () => {
  const sample = fs.readFileSync("samples/minecraft.log","utf8").replace(/\r/g,"").trimEnd();
  const embedded = fs.readFileSync("js/sample.js","utf8").replace(/\r/g,"").split("`")[1];
  assert.equal(sample, embedded);
  const data = await parse(sample);
  assert.equal(data.groups.length, 15);
  assert.equal(data.total, 21);
  assert.deepEqual(data.counts,[5,3,8,3,2]);
  const [first] = (await filter(data, "", -1, "frequency")).items;
  assert.equal(first.count,4);
  assert.equal(first.first,8);
  assert.equal(first.last,20); // Line 21, including the blank line at 12.
});

test("rejects misleading words and keeps unusual prefixes literal", async () => {
  const unknown = ["ERROR-free build", "error-free build", "ERROR_CODE=5", "WARNING-light",
    "Error count is low", "Error", "warning", "informational", "[WARN]ing", "debug mode",
    "[docs/path/ERROR] text", "12:00:99 ERROR invalid time", "exception: ERROR", '{"level":"WARN"}',
    "notlevel=ERROR", "status=ERROR", "no ERROR occurred", "level=ERROR_CODE"];
  const data = await parse(unknown.join("\n"));
  assert.equal(data.counts[4],unknown.length);
  unknown.forEach((line,i) => assert.equal(data.original(i),line));
});

test("recognizes explicit level fields, thread markers and common separators", async () => {
  const lines = [" [server thread/ERROR]: disk", "level=fatal disk", "[main] WARN cache",
    "Warning: delay", "level=info boot", "[worker-4] DEBUG retry", "[debug] ready", "INFO | ERROR ignored"];
  const data = await parse(lines.join("\r\n"));
  assert.deepEqual(data.counts,[2,2,2,2,0]);
  lines.forEach((line,i) => assert.equal(data.original(i),line));
});

test("validates calendars, offset boundaries and millisecond precision", () => {
  assert.equal(timestamp("2024-02-29T22:00:00.7Z").time,timestamp("2024-03-01 03:30:00,700+0530").time);
  assert.equal(timestamp("2024-12-31T20:00:00-04:00").time,timestamp("2025-01-01T14:00:00+14:00").time);
  for (const invalid of ["2024-02-30","2025-13-01","2024-00-20","2024-01-00"]) {
    assert.equal(timestamp(invalid + "T09:12:01Z"), null);
  }
  for (const suffix of ["+14:01","+24:00","-15:00","+00:60","-0000","-00:00",".1234Z"]) {
    assert.equal(timestamp("2024-01-01T00:00:00"+suffix),null);
  }
  for (const invalid of ["12:60:00","24:00:00","12:00:60","12:00:00Z","[12:00:00","12:00:00]"]) {
    assert.equal(timestamp(invalid),null);
  }
});

test("does not infer chronology from incomplete or non-monotonic groups", async () => {
  for (const times of [
    ["12:00:00","13:00:00"],["23:59:59","00:00:01"],["01:00:00","23:59:59","00:01:00","02:00:00"],
    ["2026-01-01T10:00:00Z",null,"2026-01-01T11:00:00Z"],
    ["2026-01-01T10:00:00Z","2026-01-01T12:00:00Z","2026-01-01T11:00:00Z"],
    ["2026-01-01T10:00:00Z","2026-01-01T11:00:00+02:00"],
    ["2026-01-01T10:00:00Z","2026-01-01T11:00:00"],
    ["2026-01-01T10:00:00Z","11:00:00","2026-01-01T12:00:00Z"]
  ]) {
    const data = await parse(times.map(t => (t ? t+" " : "")+"WARN retry").join("\n"));
    assert.equal(data.groups.length,1);
    assert.doesNotMatch(timeRange(data,data.groups[0]),/First|Last/);
  }
});

test("dated midnight and offset changes retain the written timestamps", async () => {
  const data = await parse("2024-12-31T23:59:58-04:00 INFO x\n2025-01-01T04:00:00Z INFO x");
  assert.match(timeRange(data,data.groups[0]), /First .*23:59:58-04:00.*Last .*04:00:00Z/);
  const local = await parse("2024-12-31 23:59:58 INFO x\n2025-01-01 00:00:00 INFO x");
  assert.match(timeRange(local,local.groups[0]),/time zone unknown/);
});

test("combined severity counts lines across repeated groups and preserves sort order", async () => {
  const data = await parse("WARN retry\nINFO retry\nWARN retry\nERROR disk\nFATAL retry\nunknown");
  const result = await filter(data,"RETRY","issues","severity");
  assert.equal(result.lines,3);
  assert.deepEqual(result.items.map(g=>g.message),["FATAL retry","WARN retry"]);
  assert.equal((await filter(data,"","issues","first")).lines,4);
  assert.equal((await filter(data,"???","issues","frequency")).lines,0);
  assert.equal((await filter(data,"",-1,"first")).lines,6);
});
