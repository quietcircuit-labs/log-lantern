// Run with Node.js 20+ from the project directory.
const test = require("node:test");
const assert = require("node:assert/strict");
const fs = require("node:fs");
const {LIMIT, levels, parse, timestamp, filter, timeRange} = require("../js/log.js");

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
  for (const invalid of ["2025-02-29T10:00:00Z", "25:00:00", "[12:00:00", "10:03:23.1234567890"]) {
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
  for (const suffix of ["+14:01","+24:00","-15:00","+00:60","-0000","-00:00",".1234567890Z"]) {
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

test("fractional seconds accept 1 to 9 digits and keep sub-millisecond order", async () => {
  for (const frac of ["1","12","123","1234","123456","123456789"]) {
    assert.ok(timestamp("2026-01-01T00:00:00."+frac+"Z"), frac);
  }
  assert.equal(timestamp("2026-01-01T00:00:00.1234567890Z"), null); // ten digits stays unknown
  // Different widths that name the same instant compare equal.
  assert.equal(timestamp("2026-01-01T00:00:00.9Z").time, timestamp("2026-01-01T00:00:00.900000000Z").time);
  // A reversal within the same millisecond is still a reversal.
  const back = await parse("2026-01-01T00:00:00.123456789Z INFO x\n2026-01-01T00:00:00.123456788Z INFO x");
  assert.equal(back.groups.length, 1);
  assert.doesNotMatch(timeRange(back, back.groups[0]), /First/);
  const fwd = await parse("2026-01-01T00:00:00.123456788Z INFO x\n2026-01-01T00:00:00.123456789Z INFO x");
  assert.match(timeRange(fwd, fwd.groups[0]), /First/);
});

test("level inside time brackets is kept visible and recognised", async () => {
  const paper = await parse("[18:42:01 WARN]: Can't keep up!\n[18:42:09 WARN]: Can't keep up!");
  assert.equal(paper.groups.length, 1);
  assert.equal(paper.groups[0].message, "[WARN]: Can't keep up!");
  assert.equal(paper.groups[0].level, 1);
  const serilog = await parse("[17:30:00 ERR] Payment failed");
  assert.equal(serilog.groups[0].message, "[ERR] Payment failed");
  assert.equal(serilog.groups[0].level, 0);
});

test("Forge and hyphenated month-name dates, slash dates and space zones", async () => {
  const forge = await parse("[21Dec2026 18:42:01.123] [Server thread/ERROR] [x/]: Boom\n[21Dec2026 18:42:02.456] [Server thread/ERROR] [x/]: Boom");
  assert.equal(forge.groups.length, 1);
  assert.equal(forge.groups[0].level, 0);
  assert.equal(timestamp("20-Jan-2026 17:30:00.123").kind, "local");
  assert.equal(timestamp("21Foo2026 10:00:00"), null);
  assert.equal(timestamp("29-Feb-2025 10:00:00"), null);
  const nginx = await parse("2026/01/20 17:30:00 [error] 1234#0: x\n2026/01/20 17:30:09 [error] 1234#0: x");
  assert.equal(nginx.groups.length, 1);
  assert.equal(nginx.groups[0].level, 0);
  assert.equal(timestamp("2026/01/20 17:30:00").kind, "local");
  assert.equal(timestamp("2026-01-20 17:30:00 +01:00 [ERR] x").kind, "absolute");
  assert.equal(timestamp("2026-01-20 17:30:00 UTC").kind, "absolute");
  assert.equal(timestamp("2026-01-20 17:30:00 -1000 coins").kind, "local"); // amount, not a zone
  assert.equal(timestamp("[2026-01-20 17:30:00 +0000]").kind, "absolute"); // gunicorn, in brackets
});

test("any short bracketed thread prefix before a level is stripped", async () => {
  for (const thread of ["http-nio-8080-exec-1","pool-1-thread-2","main","worker-4"]) {
    const data = await parse("18:42:01.123 ["+thread+"] ERROR boom");
    assert.equal(data.groups[0].level, 0, thread);
  }
  assert.equal((await parse("[docs/path/ERROR] text")).groups[0].level, 4);
});

test("missing level words and explicit-only short forms", async () => {
  for (const [line, level] of [["CRITICAL:root:x",0],["SEVERE: x",0],["2026-01-20 17:30:00 TRACE x",3]]) {
    assert.equal((await parse(line)).groups[0].level, level, line);
  }
  for (const [line, level] of [["[ERR] x",0],["[FTL] x",0],["[VRB] x",3],["[WRN] x",1],["level=DBG x",3],["app.CRIT: x",0],["[NOTICE] x",2]]) {
    assert.equal((await parse(line)).groups[0].level, level, line);
  }
  for (const line of ["ERR x","CRIT x","FTL drive online","VRB x","ALERT the team","EMERGENCY exit","NOTICE the gap","INF minus one","DBG x","TRC x"]) {
    assert.equal((await parse(line)).groups[0].level, 4, line);
  }
});

test("logfmt time= and ts=, quoted or not", async () => {
  const slog = await parse("time=2026-01-20T17:30:00.000Z level=ERROR msg=x");
  assert.equal(slog.groups[0].level, 0);
  assert.equal(slog.groups[0].message, "level=ERROR msg=x");
  const logrus = await parse('time="2026-01-20T17:30:00Z" level=warning msg="Slow"');
  assert.equal(logrus.groups[0].level, 1);
  const ts = await parse("ts=2026-01-20T17:30:00.123Z level=info msg=Up");
  assert.equal(ts.groups[0].level, 2);
});

test("Monolog channel.LEVEL: and the Python - name - LEVEL - layout", async () => {
  const monolog = await parse("[2026-01-20 17:30:00] production.ERROR: Boom");
  assert.equal(monolog.groups[0].level, 0);
  assert.equal(monolog.groups[0].message, "production.ERROR: Boom");
  const python = await parse("2026-01-20 17:30:00,123 - app - ERROR - text");
  assert.equal(python.groups[0].level, 0);
  assert.equal(python.groups[0].message, "- app - ERROR - text");
  const hyphen = await parse("2026-01-20 17:30:00,123 - my-app - ERROR - text");
  assert.equal(hyphen.groups[0].level, 0);
  assert.equal((await parse("2026-01-20 17:30:00,123 - ERROR - text")).groups[0].level, 0);
  assert.equal((await parse("example.info: down")).groups[0].level, 4); // lowercase channel level
});

test("ANSI colour codes are ignored for timestamp, level and message", async () => {
  const esc = "\u001b";
  const a = esc+"[31m2026-01-20T17:30:00Z"+esc+"[0m "+esc+"[31mERROR"+esc+"[0m Boom";
  const data = await parse(a);
  assert.equal(data.groups[0].level, 0);
  assert.equal(data.groups[0].message, "ERROR Boom");
  assert.equal(data.original(0), a);
});

test(".NET 4-letter level prefixes and env_logger/Bedrock brackets", async () => {
  for (const [line, level] of [["fail: MyApp.Program[0]",0],["crit: MyApp.Program[12]",0],["dbug: MyApp.Program[0]",3],["trce: MyApp.Program[0]",3]]) {
    assert.equal((await parse(line)).groups[0].level, level, line);
  }
  for (const line of ["fail: the build broke","FAIL: MyApp[0]","crit: hit for 12 damage"]) {
    assert.equal((await parse(line)).groups[0].level, 4, line);
  }
  const env = await parse("[2026-01-20T17:30:00Z ERROR my_app::db] Boom");
  assert.equal(env.groups[0].level, 0);
  assert.equal(env.groups[0].message, "[ERROR my_app::db] Boom");
  const padded = await parse("[2026-01-20T17:30:00Z INFO  my_app] Server listening");
  assert.equal(padded.groups[0].level, 2);
  assert.equal(padded.groups[0].message, "[INFO  my_app] Server listening");
  const bedrock = await parse("[2026-01-20 17:30:00:123 INFO] Starting Server");
  assert.equal(bedrock.groups[0].level, 2);
  assert.equal(bedrock.groups[0].message, "[INFO] Starting Server");
});

test("new rules do not create false alarms", async () => {
  const unknown = ["[note] Alert the team","[12, -4] information desk","2026/13/40 10:00:00 ERROR x",
    "[18:42:01 HELLO]: x","[Error handling] overview","[warning signs] text","[Info desk] open",
    "[ERRORS] x","[ERROR-42] x","[INFO_X] x","example.info: down","server.debug: off",
    "12:34:56:78 ERROR x","2026-01/20 10:00:00 ERROR x","Notice the difference","Critical thinking helps",
    "Severe weather expected","Trace the call","Alert the team","Emergency exit"];
  const data = await parse(unknown.join("\n"));
  assert.equal(data.counts[4], unknown.length);
  unknown.forEach((line, i) => assert.equal(data.original(i), line));
});

test("CR-only and mixed newline styles preserve original lines", async () => {
  const cr = await parse("a\rb\rc\r");
  assert.equal(cr.total, 3);
  assert.equal(cr.original(0), "a");
  assert.equal(cr.original(2), "c");
  const mixed = await parse("a\r\nb\nc\rd\n");
  assert.equal(mixed.total, 4);
  for (const [i, want] of [["a"],["b"],["c"],["d"]].entries()) {
    assert.equal(mixed.original(i), want[0]);
  }
});

// Real layouts of common tools, one table row each.
const E = "Error", W = "Warning", I = "Info", D = "Debug", U = "Unrecognized";

// [level, line, the same line at another time, message that both share (left out when there is no time)]
const layouts = {
  "Apache error log": [
    [E, "[Tue Dec 22 10:15:30.123456 2026] [core:error] [pid 7:tid 9] [client 192.0.2.15:5] AH00124: Too many redirects",
      "[Wed Dec 23 10:15:31.654321 2026] [core:error] [pid 7:tid 9] [client 192.0.2.15:5] AH00124: Too many redirects",
      "[core:error] [pid 7:tid 9] [client 192.0.2.15:5] AH00124: Too many redirects"],
    [I, "[Tue Dec 22 10:15:30.123456 2026] [mpm_prefork:notice] [pid 7] AH00163: Apache configured",
      "[Tue Dec 22 10:15:31.123456 2026] [mpm_prefork:notice] [pid 7] AH00163: Apache configured", "[mpm_prefork:notice] [pid 7] AH00163: Apache configured"],
    [D, "[Tue Dec 22 10:15:30.123456 2026] [rewrite:trace3] [pid 7] x", "[Tue Dec 22 10:15:31.123456 2026] [rewrite:trace3] [pid 7] x", "[rewrite:trace3] [pid 7] x"],
    [E, "[Tue Dec  1 10:15:30 2026] [error] File does not exist", "[Tue Dec  1 10:15:31 2026] [error] File does not exist", "[error] File does not exist"],
  ],
  "java.util.logging": [
    [U, "Dec 22, 2026 10:15:30 AM com.example.MyApp main", "Dec 22, 2026  1:05:03 PM com.example.MyApp main", "com.example.MyApp main"],
    [E, "SEVERE: Disk full", "SEVERE: Disk full"], [D, "FINE: x", "FINE: x"], [D, "CONFIG: x", "CONFIG: x"],
    [D, "22-Dec-2026 10:15:30.123 FINER [main] org.apache.X y", "22-Dec-2026 10:15:31.123 FINER [main] org.apache.X y", "FINER [main] org.apache.X y"],
    [D, "10:15:30 [FINEST] x", "10:15:31 [FINEST] x", "[FINEST] x"],
  ],
  "journalctl and syslog": [
    [U, "Dec 22 10:15:30 myhost sshd[1234]: Accepted publickey for deploy", "Dec 22 10:15:31 myhost sshd[1234]: Accepted publickey for deploy",
      "myhost sshd[1234]: Accepted publickey for deploy"],
    [E, "Dec  5 10:15:30 myhost app[12]: ERROR Boom", "Dec 05 10:15:31.123456 myhost app[12]: ERROR Boom", "myhost app[12]: ERROR Boom"],
    [E, "Dec 22 10:15:30 myhost app[12]:  ERROR Boom", "Dec 22 10:15:31 myhost app[12]:  ERROR Boom", "myhost app[12]:  ERROR Boom"],
    [W, "2026-12-22T10:15:30.123456+01:00 my-host systemd-logind[1]: [warn] Slow", "2026-12-22T10:15:31.123456+01:00 my-host systemd-logind[1]: [warn] Slow", "my-host systemd-logind[1]: [warn] Slow"],
    [E, "Dec 22 10:15:30 myhost k3s[8]: time=\"2026-12-22T10:15:30Z\" level=error msg=Boom", "Dec 22 10:15:31 myhost k3s[8]: time=\"2026-12-22T10:15:31Z\" level=error msg=Boom",
      "myhost k3s[8]: level=error msg=Boom"],
  ],
  "Kubernetes klog": [
    [E, "E1222 10:15:30.123456    1234 file.go:12] Boom", "E1222 10:15:31.123456    1234 file.go:12] Boom", "E 1234 file.go:12] Boom"],
    [I, "I1025 00:15:15.525108       1 httplog.go:79] GET /api", "I1025 00:15:16.525108       1 httplog.go:79] GET /api", "I 1 httplog.go:79] GET /api"],
    [W, "W0101 00:00:00.000000       1 a_b.go:1] x", "W0101 00:00:01.000000       1 a_b.go:1] x", "W 1 a_b.go:1] x"],
    [E, "F0101 00:00:00.000000       1 a.go:1] x", "F0101 00:00:01.000000       1 a.go:1] x", "F 1 a.go:1] x"],
  ],
  "container prefixes": [
    [E, "2026-12-22T10:15:30.123456789Z stderr F ERROR Boom", "2026-12-22T10:15:31.1Z stderr F ERROR Boom", "stderr F ERROR Boom"],
    [U, "2026-12-22T10:15:30.123456789Z stdout F Started", "2026-12-22T10:15:31.123456789Z stdout F Started", "stdout F Started"],
    [U, "2026-12-22T10:15:30.123456789Z stdout P     at app.js:3", "2026-12-22T10:15:31.123456789Z stdout P     at app.js:3", "stdout P     at app.js:3"],
    [W, "2026-12-22T10:15:30.123456789Z stdout F 2026-12-22 10:15:30,123 WARNING x", "2026-12-22T10:15:31.123456789Z stdout F 2026-12-22 10:15:31,123 WARNING x", "stdout F WARNING x"],
    [W, "2026-12-22T10:15:30.123456789Z [10:15:30] [Server thread/WARN]: Slow", "2026-12-22T10:15:31.123456789Z [10:15:31] [Server thread/WARN]: Slow", "[Server thread/WARN]: Slow"],
    [W, "2026-12-22T10:15:30.123456789Z [10:15:30 WARN]: Slow", "2026-12-22T10:15:31.123456789Z [10:15:31 WARN]: Slow", "[WARN]: Slow"],
    [E, "2026-12-22T10:15:30.123456789Z stderr F E1222 10:15:30.123456       1 a.go:1] x", "2026-12-22T10:15:31.123456789Z stderr F E1222 10:15:31.123456       1 a.go:1] x", "stderr F E 1 a.go:1] x"],
    [E, '2026-12-22T10:15:30.123456789Z {"level":50,"time":1797934530123,"msg":"x"}', '2026-12-22T10:15:31.123456789Z {"level":50,"time":1797934531123,"msg":"x"}', '{"level":50,"msg":"x"}'],
  ],
  "Docker Compose": [
    [W, "mc-1  | [10:15:30] [Server thread/WARN]: Slow", "mc-1  | [10:15:31] [Server thread/WARN]: Slow", "mc-1  | [Server thread/WARN]: Slow"],
    [W, "mc-1     | [10:15:30 WARN]: Slow", "mc-1     | [10:15:31 WARN]: Slow", "mc-1     | [WARN]: Slow"],
    [W, "mc-1  | 2026-12-22T10:15:30.123456789Z [10:15:30 WARN]: Slow", "mc-1  | 2026-12-22T10:15:31.123456789Z [10:15:31 WARN]: Slow", "mc-1  | [WARN]: Slow"],
    [E, "db-1  | 2026-12-22 10:15:30.123 UTC [12] ERROR:  x", "db-1  | 2026-12-22 10:15:31.123 UTC [12] ERROR:  x", "db-1  | [12] ERROR:  x"],
    [E, 'api-1  | {"level":50,"time":1797934530123,"msg":"x","ts":1797934530}', 'api-1  | {"level":50,"time":1797934531123,"msg":"x","ts":1797934530}', 'api-1  | {"level":50,"msg":"x","ts":1797934530}'],
    [E, 'traefik-1  | time="2026-12-22T10:15:30Z" level=error msg=x', 'traefik-1  | time="2026-12-22T10:15:31Z" level=error msg=x', "traefik-1  | level=error msg=x"],
    [E, "php-1  | [22-Dec-2026 10:15:30] NOTICE: PHP message: PHP Fatal error:  x", "php-1  | [22-Dec-2026 10:15:31] NOTICE: PHP message: PHP Fatal error:  x", "php-1  | NOTICE: PHP message: PHP Fatal error:  x"],
    [E, "app-1  | ERROR x", "app-1  | ERROR x"], [U, "app-1  | Started", "app-1  | Started"],
    [U, "app-1  | 2026-12-22T10:15:30Z 2026-12-24 18:00:00 is the deadline", "app-1  | 2026-12-22T10:15:31Z 2026-12-24 18:00:00 is the deadline", "app-1  | 2026-12-24 18:00:00 is the deadline"],
  ],
  "JSON lines": [
    [I, '{"level":30,"time":1797934530123,"pid":42,"hostname":"app-1","msg":"Up"}', '{"level":30,"time":1797934531123,"pid":42,"hostname":"app-1","msg":"Up"}', '{"level":30,"pid":42,"hostname":"app-1","msg":"Up"}'],
    [E, '{"level":60,"time":1797934530123,"msg":"x"}', '{"level":60,"time":1797934531123,"msg":"x"}', '{"level":60,"msg":"x"}'], [D, '{"level":10,"msg":"x"}', '{"level":10,"msg":"x"}'],
    [I, '{"level":"info","message":"User logged in"}', '{"level":"info","message":"User logged in"}'],
    [E, '{"level":"error","message":"Boom","timestamp":"2026-12-22T10:15:30.123Z"}', '{"level":"error","message":"Boom","timestamp":"2026-12-22T10:15:31.123Z"}', '{"level":"error","message":"Boom"}'],
    [I, '{"time":"2026-12-22T10:15:30.123456789+01:00","level":"INFO","msg":"hello","count":3}', '{"time":"2026-12-22T10:15:31.1+01:00","level":"INFO","msg":"hello","count":3}', '{"level":"INFO","msg":"hello","count":3}'],
    [E, '{"level":"error","ts":1797934530.1234567,"caller":"app/main.go:12","msg":"Boom"}', '{"level":"error","ts":1797934531,"caller":"app/main.go:12","msg":"Boom"}', '{"level":"error","caller":"app/main.go:12","msg":"Boom"}'],
    [W, '{"time": "2026-12-22 10:15:30,123", "levelname": "WARNING", "message": "x"}', '{"time": "2026-12-22 10:15:31,123", "levelname": "WARNING", "message": "x"}', '{"levelname": "WARNING", "message": "x"}'],
    [I, '{"name":"app","hostname":"h","pid":4,"level":30,"msg":"Up","time":"2026-12-22T10:15:30.123Z","v":0}', '{"name":"app","hostname":"h","pid":4,"level":30,"msg":"Up","time":"2026-12-22T10:15:31.123Z","v":0}', '{"name":"app","hostname":"h","pid":4,"level":30,"msg":"Up","v":0}'],
    [W, '{"EventId":0,"LogLevel":"Warning","Category":"App","Message":"Slow","State":{"{OriginalFormat}":"Slow"}}', '{"EventId":0,"LogLevel":"Warning","Category":"App","Message":"Slow","State":{"{OriginalFormat}":"Slow"}}'],
    [E, '{"@t":"2026-12-22T10:15:30.1234567Z","@mt":"Failed {Id}","@l":"Error","Id":42}', '{"@t":"2026-12-22T10:15:31.1234567Z","@mt":"Failed {Id}","@l":"Error","Id":42}', '{"@mt":"Failed {Id}","@l":"Error","Id":42}'],
    [I, '{"@t":"2026-12-22T10:15:30.1234567Z","@mt":"Up"}', '{"@t":"2026-12-22T10:15:31.1234567Z","@mt":"Up"}', '{"@mt":"Up"}'],
    [I, '{"@mt":"Up","Last":{"@l":"Error"}}', '{"@mt":"Up","Last":{"@l":"Error"}}'],
    [D, '{"time":"2026-12-22T10:15:30Z","level":"DEBUG-4","msg":"x"}', '{"time":"2026-12-22T10:15:31Z","level":"DEBUG-4","msg":"x"}', '{"level":"DEBUG-4","msg":"x"}'],
    [E, '{"event": "Payment failed", "level": "error", "timestamp": "2026-12-22T10:15:30.123456Z"}', '{"event": "Payment failed", "level": "error", "timestamp": "2026-12-22T10:15:31.123456Z"}', '{"event": "Payment failed", "level": "error"}'],
    [E, '{"Timestamp":"2026-12-22T10:15:30.1234567+01:00","Level":"Error","MessageTemplate":"Failed {Id}","Properties":{"Id":42}}', '{"Timestamp":"2026-12-22T10:15:31.1234567+01:00","Level":"Error","MessageTemplate":"Failed {Id}","Properties":{"Id":42}}', '{"Level":"Error","MessageTemplate":"Failed {Id}","Properties":{"Id":42}}'],
    [U, '{"message": "Server started"}', '{"message": "Server started"}'],
    [E, '{"msg":"x","level":50,"time":1797934530123}  ', '{"msg":"x","level":50,"time":1797934531123}  ', '{"msg":"x","level":50}  '],
    // Only the record's own fields count, not nested objects or text that looks like a field.
    [E, '{"req":{"time":1797934530123,"level":"info"},"level":50,"time":1797934530999,"msg":"x"}', '{"req":{"time":1797934530123,"level":"info"},"level":50,"time":1797934531999,"msg":"x"}', '{"req":{"time":1797934530123,"level":"info"},"level":50,"msg":"x"}'],
    [I, '{"time":"2026-12-22T10:15:30.123456789Z","level":"INFO","msg":"x","ts":1797934530}', '{"time":"2026-12-22T10:15:31.123456789Z","level":"INFO","msg":"x","ts":1797934530}', '{"level":"INFO","msg":"x","ts":1797934530}'],
    [I, '{"message":"\\"level\\":\\"error\\", {[","level":"info"}', '{"message":"\\"level\\":\\"error\\", {[","level":"info"}'],
  ],
  "PHP": [
    [E, "[22-Dec-2026 10:15:30 UTC] PHP Fatal error:  Uncaught Error", "[22-Dec-2026 10:15:31 UTC] PHP Fatal error:  Uncaught Error", "PHP Fatal error:  Uncaught Error"],
    [E, "[22-Dec-2026 10:15:30 UTC] PHP Parse error:  x", "[22-Dec-2026 10:15:31 UTC] PHP Parse error:  x", "PHP Parse error:  x"],
    [W, "[22-Dec-2026 10:15:30 Europe/Berlin] PHP Warning:  Undefined variable $x", "[22-Dec-2026 10:15:31 Europe/Berlin] PHP Warning:  Undefined variable $x", "PHP Warning:  Undefined variable $x"],
    [I, "[22-Dec-2026 10:15:30 America/Argentina/Buenos_Aires] PHP Deprecated:  x", "[22-Dec-2026 10:15:31 America/Argentina/Buenos_Aires] PHP Deprecated:  x", "PHP Deprecated:  x"],
    [I, "[22-Dec-2026 10:15:30] NOTICE: fpm is running, pid 1", "[22-Dec-2026 10:15:31] NOTICE: fpm is running, pid 1", "NOTICE: fpm is running, pid 1"], [E, "ALERT: x", "ALERT: x"],
    // FPM reports whatever PHP says as a notice. The inner level is the real one.
    [E, "[22-Dec-2026 10:15:30] NOTICE: PHP message: PHP Fatal error:  Uncaught Error", "[22-Dec-2026 10:15:31] NOTICE: PHP message: PHP Fatal error:  Uncaught Error", "NOTICE: PHP message: PHP Fatal error:  Uncaught Error"],
    [U, "NOTICE: PHP message: Payment lost", "NOTICE: PHP message: Payment lost"], [E, "PHP message: PHP Fatal error:  x", "PHP message: PHP Fatal error:  x"],
  ],
  "a level where PHP writes its time zone": [
    [W, "[20-Jan-2026 17:30:00 WARN] x", "[20-Jan-2026 17:30:01 WARN] x", "[WARN] x"], [E, "[20Jan2026 17:30:00.123 ERR]: x", "[20Jan2026 17:30:01.123 ERR]: x", "[ERR]: x"],
  ],
  "PostgreSQL": [
    [I, "2026-12-22 10:15:30.123 UTC [12] LOG:  checkpoint starting: time", "2026-12-22 10:15:31.123 UTC [12] LOG:  checkpoint starting: time", "[12] LOG:  checkpoint starting: time"],
    [E, "2026-12-22 10:15:30.123 CET [12] ERROR:  relation \"x\" does not exist", "2026-12-22 10:15:31.123 CET [12] ERROR:  relation \"x\" does not exist", "[12] ERROR:  relation \"x\" does not exist"],
    [E, "2026-12-22 10:15:30.123 +03 [12] app@shop PANIC:  x", "2026-12-22 10:15:31.123 +03 [12] app@shop PANIC:  x", "[12] app@shop PANIC:  x"],
    [U, "2026-12-22 10:15:30.123 EST [12] STATEMENT:  SELECT 1", "2026-12-22 10:15:31.123 EST [12] STATEMENT:  SELECT 1", "[12] STATEMENT:  SELECT 1"],
  ],
  "logfmt of Prometheus, Grafana and Loki": [
    [I, 'ts=2026-12-22T10:15:30.123Z caller=main.go:12 level=info msg="Server started"', 'ts=2026-12-22T10:15:31.123Z caller=main.go:12 level=info msg="Server started"', 'caller=main.go:12 level=info msg="Server started"'],
    [I, 'logger=settings t=2026-12-22T10:15:30.123456789Z level=info msg="Settings loaded"', 'logger=settings t=2026-12-22T10:15:31.12Z level=info msg="Settings loaded"', 'logger=settings level=info msg="Settings loaded"'],
    [W, 'logger=context userId=1 orgId=1 uname= t=2026-12-22T10:15:30+01:00 level=warn msg="Slow query"', 'logger=context userId=1 orgId=1 uname= t=2026-12-22T10:15:31+01:00 level=warn msg="Slow query"', 'logger=context userId=1 orgId=1 uname= level=warn msg="Slow query"'],
    [E, "app=shop time=2026-12-22T10:15:30Z level=error msg=Boom", "app=shop time=2026-12-22T10:15:31Z level=error msg=Boom", "app=shop level=error msg=Boom"],
    [E, 'level=error ts=2026-12-22T10:15:30.123456789Z caller=main.go:12 msg="Boom"', 'level=error ts=2026-12-22T10:15:31Z caller=main.go:12 msg="Boom"', 'level=error caller=main.go:12 msg="Boom"'],
  ],
  "GitHub Actions": [
    [E, "2026-12-22T10:15:30.1234567Z ##[error]Process completed with exit code 1.", "2026-12-22T10:15:31.1234567Z ##[error]Process completed with exit code 1.", "##[error]Process completed with exit code 1."],
    [W, "##[warning]x", "##[warning]x"], [I, "##[notice]x", "##[notice]x"], [D, "##[debug]x", "##[debug]x"], [U, "##[group]Run npm test", "##[group]Run npm test"],
  ],
  "Android logcat": [
    [E, "12-22 10:15:30.123  1234  5678 E AndroidRuntime: FATAL EXCEPTION: main", "12-22 10:15:31.123  1234  5678 E AndroidRuntime: FATAL EXCEPTION: main", "1234  5678 E AndroidRuntime: FATAL EXCEPTION: main"],
    [D, "12-22 10:15:30.123  1234  5678 D MyApp: x", "12-22 10:15:31.123  1234  5678 D MyApp: x", "1234  5678 D MyApp: x"],
    [D, "12-22 10:15:30.123 12345 12345 V Test    : x", "12-22 10:15:31.123 12345 12345 V Test    : x", "12345 12345 V Test    : x"],
  ],
  "Unreal Engine": [
    [W, "[2026.12.22-10.15.30:123][  0]LogNet: Warning: Slow", "[2026.12.22-10.15.31:456][999]LogNet: Warning: Slow", "LogNet: Warning: Slow"],
    [E, "[2026.12.22-10.15.30:123][ 12]LogWindows: Error: Boom", "[2026.12.22-10.15.31:123][ 13]LogWindows: Error: Boom", "LogWindows: Error: Boom"],
    [I, "[2026.12.22-10.15.30:123][  0]LogInit: Display: Up", "[2026.12.22-10.15.31:123][  1]LogInit: Display: Up", "LogInit: Display: Up"], [D, "LogAI: VeryVerbose: x", "LogAI: VeryVerbose: x"],
    // A line at the normal level does not name it.
    [U, "ark-1  | [2026.12.22-10.15.30:123][  0]LogNet: Join succeeded", "ark-1  | [2026.12.22-10.15.31:123][  1]LogNet: Join succeeded", "ark-1  | LogNet: Join succeeded"],
  ],
  "7 Days to Die": [
    [I, "2026-12-22T10:15:30 0.123 INF Started", "2026-12-22T10:15:31 1.456 INF Started", "INF Started"], [W, "2026-12-22T10:15:30 12.345 WRN x", "2026-12-22T10:15:31 13.345 WRN x", "WRN x"],
    [E, "7dtd  | 2026-12-22T10:15:30 12.345 ERR x", "7dtd  | 2026-12-22T10:15:31 13.345 ERR x", "7dtd  | ERR x"], [E, "2026-12-22T10:15:30 12345.678 EXC Boom", "2026-12-22T10:15:31 12346.678 EXC Boom", "EXC Boom"],
  ],
  "Source engine": [
    [U, "L 12/22/2026 - 10:15:30: World triggered \"Round_Start\"", "L 12/23/2026 - 10:15:30: World triggered \"Round_Start\"", "L World triggered \"Round_Start\""],
  ],
  "Valheim": [
    [U, "12/22/2026 10:15:30: Got handshake", "12/22/2026 10:15:31: Got handshake", "Got handshake"],
    [U, "Dec 22 10:15:30 supervisord: valheim-server 12/22/2026 10:15:30: Got handshake", "Dec 22 10:15:31 supervisord: valheim-server 12/22/2026 10:15:31: Got handshake", "supervisord: valheim-server Got handshake"],
    [W, "[Warning: Unity Log] 12/22/2026 10:15:30: Slow", "[Warning: Unity Log] 12/22/2026 10:15:31: Slow", "[Warning: Unity Log] Slow"],
    [I, "Dec 22 10:15:30 /supervisord: valheim-server [Info   : Unity Log] 12/22/2026 10:15:30: Up", "Dec 22 10:15:31 /supervisord: valheim-server [Info   : Unity Log] 12/22/2026 10:15:31: Up", "/supervisord: valheim-server [Info   : Unity Log] Up"],
    // Three times in a row: Docker, syslog and the game.
    [U, "vh-1  | 2026-12-22T10:15:30.123456789Z Dec 22 10:15:30 supervisord: valheim-server 12/22/2026 10:15:30: Up", "vh-1  | 2026-12-22T10:15:31.123456789Z Dec 22 10:15:31 supervisord: valheim-server 12/22/2026 10:15:31: Up", "vh-1  | supervisord: valheim-server Up"],
  ],
  "BepInEx": [
    [E, "[Error  :   BepInEx] Boom", "[Error  :   BepInEx] Boom"], [W, "[Warning:My.Long.Mod Name] x", "[Warning:My.Long.Mod Name] x"], [I, "[Message:   BepInEx] Ready", "[Message:   BepInEx] Ready"],
    [I, "[Info   : Unity Log] x", "[Info   : Unity Log] x"], [D, "[Debug  :  HarmonyX]", "[Debug  :  HarmonyX]"], [E, "[Fatal  :     MyMod] x", "[Fatal  :     MyMod] x"],
  ],
  "Luanti and TShock": [
    [E, "2026-12-22 10:15:30: ERROR[Main]: Boom", "2026-12-22 10:15:31: ERROR[Main]: Boom", "ERROR[Main]: Boom"], [I, "2026-12-22 10:15:30: ACTION[Server]: Steve joins", "2026-12-22 10:15:31: ACTION[Server]: Steve joins", "ACTION[Server]: Steve joins"],
    [E, "2026-12-22 10:15:30 - Utils: ERROR: Boom", "2026-12-22 10:15:31 - Utils: ERROR: Boom", "- Utils: ERROR: Boom"],
  ],
  "a colon after the time": [
    [E, "2026-12-22 10:15:30,123:ERROR:app:x", "2026-12-22 10:15:31,123:ERROR:app:x", "ERROR:app:x"], [W, "[2026-12-22 10:15:30]: WARNING x", "[2026-12-22 10:15:31]: WARNING x", "WARNING x"],
    [U, "2026-12-22T10:15:30Z: x", "2026-12-22T10:15:31Z: x", "x"], [U, "2026/12/22 10:15:30:", "2026/12/22 10:15:31:", ""],
  ],
  "a short level right after a time": [
    [E, "10:15:30 ERR x", "10:15:31 ERR x", "ERR x"], [W, "2026-12-22T10:15:30Z WRN x", "2026-12-22T10:15:31Z WRN x", "WRN x"], [D, "web-1  | 10:15:30 DBG x", "web-1  | 10:15:31 DBG x", "web-1  | DBG x"],
    [E, "2026-12-22 10:15:30,123 ERRO x", "2026-12-22 10:15:31,123 ERRO x", "ERRO x"], [D, "2026-12-22 10:15:30,123 DEBG x", "2026-12-22 10:15:31,123 DEBG x", "DEBG x"], [E, "Dec 22 10:15:30 myhost app[12]: FTL: x", "Dec 22 10:15:31 myhost app[12]: FTL: x", "myhost app[12]: FTL: x"],
    [U, "10:15:30 [Steve] ERR x", "10:15:31 [Steve] ERR x", "[Steve] ERR x"], [U, "10:15:30 CRIT hit for 50", "10:15:31 CRIT hit for 50", "CRIT hit for 50"],
  ],
  "smaller ones": [
    [E, "time=\"2026-12-22T10:15:30Z\" level=panic msg=x", "time=\"2026-12-22T10:15:31Z\" level=panic msg=x", "level=panic msg=x"],
    [I, "time=2026-12-22T10:15:30.123Z level=INFO+2 msg=x", "time=2026-12-22T10:15:31.123Z level=INFO+2 msg=x", "level=INFO+2 msg=x"], [D, "level=DEBUG-4 msg=x", "level=DEBUG-4 msg=x"],
    [E, "nginx: [emerg] bind() to 0.0.0.0:80 failed", "nginx: [emerg] bind() to 0.0.0.0:80 failed"],
    [E, "ERRO[0012] Boom", "ERRO[0012] Boom"], [W, "WARN[10000] x", "WARN[10000] x"], [W, "\x1b[33mWARN\x1b[0m[0000] x", "\x1b[33mWARN\x1b[0m[0000] x", "WARN[0000] x"],
    [W, "2026-12-22 10:15:30.123 | WARNING  | app.db:save:42 - x", "2026-12-22 10:15:31.123 | WARNING  | app.db:save:42 - x", "| WARNING  | app.db:save:42 - x"],
    [I, "2026-12-22 10:15:30.123 +00:00 | SUCCESS  | app.db:save:42 - x", "2026-12-22 10:15:31.123 +00:00 | SUCCESS  | app.db:save:42 - x", "| SUCCESS  | app.db:save:42 - x"],
    [W, "2026-12-22T10:15:30.123Z main WARN No terminal", "2026-12-22T10:15:31.123Z main WARN No terminal", "main WARN No terminal"],
    [W, "2026-12-22 10:15:30,123 main WARN No terminal", "2026-12-22 10:15:31,123 main WARN No terminal", "main WARN No terminal"],
    [E, "npm ERR! code E404", "npm ERR! code E404"], [E, "npm error code E404", "npm error code E404"], [W, "npm WARN deprecated x", "npm WARN deprecated x"], [D, "npm verb cli x", "npm verb cli x"],
    [U, "[22/Dec/2026 10:15:30] \"GET /items HTTP/1.1\" 200 1234", "[22/Dec/2026 10:15:31] \"GET /items HTTP/1.1\" 200 1234", "\"GET /items HTTP/1.1\" 200 1234"],
    [I, "I, [2026-12-22T10:15:30.123456 #1234]  INFO -- : Started", "I, [2026-12-22T10:15:31.123456 #1234]  INFO -- : Started", "I, [#1234]  INFO -- : Started"],
    [U, "A, [2026-12-22T10:15:30.123456 #1]   ANY -- : x", "A, [2026-12-22T10:15:31.123456 #1]   ANY -- : x", "A, [#1]   ANY -- : x"],
    [E, "E, [2026-12-22T10:15:30.123456 #12] ERROR -- : Boom", "E, [2026-12-22T10:15:31.123456 #12] ERROR -- : Boom", "E, [#12] ERROR -- : Boom"],
  ],
};
for (const [name, rows] of Object.entries(layouts)) test("layout: " + name, async () => {
  for (const [level, first, second, message] of rows) {
    const data = await parse(first + "\n" + second);
    assert.deepEqual(data.groups.map(g => [levels[g.level], g.message]), [[level, message ?? first]]);
    assert.deepEqual([data.original(0), data.original(1)], [first, second]);
  }
});

test("similar text is not mistaken for one of these layouts", async () => {
  const unknown = [
    '{"level":"WARN"}', '{"level":30,"name":"Steve"}', '{"level":35,"msg":"x"}', '{"level":"hard","message":"x"}', '{"user":{"level":"error"},"message":"x"}', '{"level":"error","message":"cut off',
    '{"message":"x","player":{"time":1797934530123}}', '{"@mt":"x","@l":"Custom"}', '{"level":"INFO+x","msg":"x"}', '{"x\\"level":"error","msg":"x"}',
    '{"msg":"x","level":"WARN", bad}', '{"msg":"x","time":"2026-01-20T17:30:00Z", bad}', '{"level":"error","msg":"x"}{"level":"info","msg":"y"}', "[18:42:09 UTC [main/INFO] x", "npm errors are common", "npm install failed", "npm ERR", "pnpm ERR! x", "[22/Dec-2026 25:15:30] x", '{"time":"yesterday","msg":"x"}', '{"time":179793453012,"msg":"x"}', "{ERROR}", "{",
    "[docs:guide:error] x", "[note:errors] x", "[core:error7] x", "[Tue Dec 22 10:15:30 2026 [error] x",
    "Dec 22, 2026 13:15:30 PM x", "Dec 22, 2026 0:15:30 AM x", "Dec 32, 2026 10:15:30 AM x", "Dec 22, 2026 10:15:30 x", "Dec 32 10:15:30 h a[1]: ERROR x", "0050-01-20 10:15:30 ERROR x", "2026-13-20 10:15:30 ERROR x", "Decimal 22 10:15:30 x", "May 2026 was slow",
    "E1322 10:15:30.123456       1 a.go:1] x", "E1222 10:15:30.123456 no source file", "E1222 is a part number", "Info at a.go:1] x", "E 1234 of 5678", "I 5 apples",
    "PHP Warning signs", "PHP errors: 3", "LOG:  x", "PANIC:  x", "[12] LOG: x", "[abc] LOG:  x", "FINE weather today", "FINE, thanks", "fine: 50 euros", "CONFIG files", "config: x",
    "stdout FATAL", "stdout X ERROR x", "std F ERROR x", "hello world: ERROR x", "please see app [1]: ERROR x", "nginx: [emergency] x", "nginx: started", "WARN[0] x", "WARN[later] x", "maintenance WARN x", "the main ERROR x",
    "SUCCESS: saved", "| warning | x", "| ERROR x |", "|ERROR| x", "# [error] x", "##[errors] x", "NOTICE the gap", "NOTICE:x", "notice: x", "ALERT the team", "12-22 10:15:30.123 E AndroidRuntime: x", "12-22 10:15:30.123  1234  5678 X Tag: x", "10 20 I am here: x", "10 20 E", "13-22 10:15:30.123  1234  5678  E Tag: x",
    "Steve | 10:15:30 x", "Steve | ERROR x", "a  |ERROR x", "a b  | ERROR x", "a  | b  | c  | ERROR x",
    "E, [soon #12] ERROR -- : x", "level=INFO+x", "level=panicked", "level=INFO+", "2026-12-22T10:15:30.123456789Zx stdout F ERROR x",
    "[2026.12.22-10.15.30:123]LogNet: Warning: x", "[2026.12.22] notes", "LogNet: Warning signs", "Logging: Error: x", "Display: x", "L 12/22/2026 10:15:30 x", "12/22/2026 10:15:30 x", "L shaped",
    "[Info: x] y", "[Warning: spoilers] x", "[Warning: contains spoilers] x", "[Error: ENOENT: no such file] {", "[Error  :   BepInEx]x", "MESSAGE: x", "ERROR[Main]: x", "- Utils: ERROR: x", "2026-12-22: ERROR: x",
    "supervisord: ERROR x", "my supervisord: app ERROR x", "10:15:30: x", "12:30:45:ab:cd:ef x", "[20Jan2026 17:30:00.123 CHAT]: x", "2026-12-22 10:15:30:12 x", "EXC x", "DEBG x", "INF",
  ];
  const data = await parse(unknown.join("\n"));
  assert.deepEqual(data.groups.filter(g => g.level !== 4).map(g => g.message), []);
  assert.deepEqual(data.groups.map(g => g.message), unknown);
});

test("only a time goes, and only a container or system header is followed by a second one", async () => {
  for (const [line, message] of [
    ["2026-12-22T10:15:30 12.345 EUR paid", "12.345 EUR paid"], ["2026-12-22 10:15:30 12.345 INF shares", "12.345 INF shares"], ["2026-12-22T10:15:30.123 12.345 INF x", "12.345 INF x"],
    ["2026-12-22 10:15:30 2026-12-24 18:00:00 is the deadline", "2026-12-24 18:00:00 is the deadline"],
    ["2026-12-22T10:15:30.123Z 12:00:00 ERROR x", "12:00:00 ERROR x"], ["[10:15:30] [09:00:00] backup", "[09:00:00] backup"],
    ["2026-12-22 10:15:30.123 HTTP [12] took 3 s", "HTTP [12] took 3 s"], ["2026-12-22 10:15:30.123 WARN [12] ERROR:  x", "WARN [12] ERROR:  x"], ["[22-Dec-2026 10:15:30] CET x", "CET x"],
  ]) assert.equal((await parse(line)).groups[0].message, message);
});

test("impossible dates in these layouts stay in the text", () => {
  for (const line of ["[Tue Foo 22 10:15:30 2026] x", "[Tue Feb 30 10:15:30 2026] x", "[Tue Dec 22 24:15:30 2026] x", "Feb 29, 2026 10:15:30 AM x", "Dec 22, 2026 13:15:30 PM x", "Dec 22, 2026  0:15:30 AM x",
    "Feb 30 10:15:30 x", "Dec 22 10:60:30 x", "E0230 10:15:30.123456       1 a.go:1] x", "02-30 10:15:30.123  1234  5678 E Tag: x", "13-01 10:15:30.123  1234  5678 E Tag: x", "E, [2026-02-30T10:15:30.123456 #12] ERROR -- : x", "[30-Feb-2026 10:15:30 Europe/Berlin] x", "[20-Jan-2026 17:30:00 Steve] x",
    "[2026.02.30-10.15.30:123][  0]LogNet: x", "[2026.12.22-24.15.30:123][  0]LogNet: x", "L 02/30/2026 - 10:15:30: x", "22/12/2026 10:15:30: x"]) {
    assert.equal(timestamp(line), null, line);
  }
});

test("the level of each occurrence counts for its own line, not the group's first line", async () => {
  const first = await parse("ERR x\n10:00:00 ERR x");
  assert.deepEqual(first.groups.map(g => [g.message, g.level, g.count]), [["ERR x", 4, 1], ["ERR x", 0, 1]]);
  const second = await parse("10:00:00 ERR x\nERR x");
  assert.deepEqual(second.groups.map(g => [g.message, g.level, g.count]), [["ERR x", 0, 1], ["ERR x", 4, 1]]);
  const steady = await parse("2026-01-01T10:00:00Z WARN retry\nWARN retry\n2026-01-01T11:00:00Z WARN retry");
  assert.equal(steady.groups.length, 1); // A level that cannot change keeps one group.
});

test("a header before the time is stripped and the level read", async () => {
  for (const [line, level, message] of [
    ["stdout F 12:00:00 ERR x", 0, "stdout F ERR x"],
    ["web-1  | stdout F 12:00:00 ERR x", 0, "web-1  | stdout F ERR x"],
    ["myhost app[12]: 10:15:30 ERR x", 0, "myhost app[12]: ERR x"],
    ["stdout F 2026-12-22 10:15:30,123 WARNING x", 1, "stdout F WARNING x"],
  ]) {
    const data = await parse(line + "\n" + line);
    assert.equal(data.groups.length, 1, line);
    assert.equal(data.groups[0].level, level, line);
    assert.equal(data.groups[0].message, message, line);
  }
  for (const line of ["stdout FATAL", "std F ERROR x", "please see app [1]: ERROR x", "the main ERROR x"]) {
    assert.equal((await parse(line)).groups[0].level, 4, line);
  }
});

test("quoted logfmt values with escaped quotes still expose level and time", async () => {
  const line = 'msg="say \\"hi\\"" level=ERROR time=2026-01-01T00:00:00Z';
  const data = await parse(line + "\n" + line.replace("00:00:00", "00:00:01"));
  assert.equal(data.groups.length, 1);
  assert.equal(data.groups[0].level, 0);
  assert.equal(data.groups[0].message, 'msg="say \\"hi\\"" level=ERROR ');
});

test("quoted logfmt values with escaped control characters expose level and time", async () => {
  for (const escape of ["\\n", "\\t", "\\r", "\\\\"]) {
    const line = `msg="before${escape}after" level=ERROR time=2026-01-01T00:00:00Z`;
    const data = await parse(line + "\n" + line.replace("00:00:00", "00:00:01"));
    assert.equal(data.groups.length, 1, escape);
    assert.equal(data.groups[0].level, 0, escape);
    assert.equal(data.groups[0].message, `msg="before${escape}after" level=ERROR `, escape);
  }
});

test("more than six logfmt fields in front of time= or level= still parse", async () => {
  const line = "a=1 b=2 c=3 d=4 e=5 f=6 g=7 time=2026-01-20T17:30:00Z level=error msg=x";
  const data = await parse(line);
  assert.equal(data.groups[0].level, 0);
  assert.equal(data.groups[0].message, "a=1 b=2 c=3 d=4 e=5 f=6 g=7 level=error msg=x");
  const levelFirst = await parse("a=1 b=2 c=3 d=4 e=5 f=6 g=7 level=warn msg=x");
  assert.equal(levelFirst.groups[0].level, 1);
});

test("syslog days with one space and a single digit are recognized", async () => {
  const data = await parse("Dec 5 10:15:30 host app[1]: ERROR x\nDec 5 10:15:31 host app[1]: ERROR x");
  assert.equal(data.groups.length, 1);
  assert.equal(data.groups[0].level, 0);
  assert.equal(data.groups[0].message, "host app[1]: ERROR x");
  assert.equal(data.groups[0].kind, "yearless");
  assert.equal(timestamp("Dec 32 10:15:30 host app[1]: x"), null);
});

test("a leading byte order mark does not split or mark the first line", async () => {
  const data = await parse("\uFEFFINFO x\nINFO x\nINFO x");
  assert.equal(data.groups.length, 1);
  assert.equal(data.groups[0].message, "INFO x");
  assert.equal(data.groups[0].count, 3);
  assert.equal(data.groups[0].level, 2);
  assert.equal(data.original(0), "\uFEFFINFO x");
});

test("dates without a year, named zones, 12-hour clocks and epoch times", async () => {
  const range = async (first, last) => {
    const data = await parse(first + "\n" + last);
    assert.equal(data.groups.length, 1);
    return timeRange(data, data.groups[0]);
  };
  assert.match(await range("Dec 22 10:15:30 h a[1]: x", "Dec 22 10:15:31 h a[1]: x"), /Years are missing/);
  assert.match(await range("Dec 31 23:59:59 h a[1]: x", "Jan  1 00:00:01 h a[1]: x"), /Cannot compare/);
  assert.match(await range("Feb 29 10:00:00 x", "Mar  1 10:00:00 x"), /Years are missing/);
  assert.match(await range("Dec 22 10:15:30 x", "2026-12-22 10:15:31 x"), /Cannot compare/);
  assert.match(await range("Dec 22, 2026 11:59:59 AM x", "Dec 22, 2026 12:00:00 PM x"), /First .*11:59:59 AM.*Last .*12:00:00 PM.*time zone unknown/);
  assert.match(await range("Dec 22, 2026 12:00:00 AM x", "Dec 22, 2026  1:00:00 AM x"), /First/);
  assert.match(await range("Dec 22, 2026  1:00:00 PM x", "Dec 22, 2026 11:00:00 AM x"), /Cannot compare/);
  assert.match(await range("[Tue Dec 22 10:15:30.1 2026] x", "[Tue Dec 22 10:15:30.2 2026] x"), /First · Tue Dec 22 10:15:30.1 2026   Last/);
  // The offset of a named zone is not known here, so it only compares with itself.
  assert.match(await range("[22-Dec-2026 10:15:30 Europe/Berlin] x", "[22-Dec-2026 10:15:31 Europe/Berlin] x"), /Berlin.*offset unknown/);
  assert.match(await range("[22-Dec-2026 10:15:30 Europe/Berlin] x", "[22-Dec-2026 10:15:31 Asia/Tokyo] x"), /Cannot compare/);
  assert.match(await range("2026-12-22 10:15:30.123 +03 [1] LOG:  x", "2026-12-22 07:15:30.124 UTC [1] LOG:  x"), /First/);
  // Epoch numbers are shown as the UTC time they stand for.
  assert.match(await range('{"level":30,"time":1797934530123,"msg":"x"}', '{"level":30,"time":1797934530124,"msg":"x"}'), /2026-12-22T10:15:30.123Z .*2026-12-22T10:15:30.124Z/);
  assert.match(await range('{"ts":1797934530.1234567,"msg":"x"}', '{"ts":1797934530.1234566,"msg":"x"}'), /Cannot compare/);
  assert.equal(timestamp('{"time":1797934530123,"msg":"x"}').time, timestamp("2026-12-22T11:15:30.123+01:00").time);
});

test("nine-digit ISO fractions alone do not trigger recursive timestamp stripping", async () => {
  const data = await parse(
    "2026-12-22T10:15:30.123456789Z 2026-12-24 18:00:00 is the deadline\n" +
    "2026-12-22T10:15:31.123456789Z 2026-12-25 18:00:00 is the deadline"
  );
  assert.equal(data.groups[0].message, "2026-12-24 18:00:00 is the deadline");
  assert.equal((await filter(data, "2026-12-24", -1, "first")).items.length, 1);
});

test("PostgreSQL timestamps without fractions keep named zones and levels", async () => {
  const line = "2026-01-01 10:15:30 EST [12] ERROR:  x";
  const data = await parse(line);
  assert.equal(timestamp(line).kind, "EST");
  assert.equal(data.groups[0].message, "[12] ERROR:  x");
  assert.equal(data.groups[0].level, 0);
});

test("Unreal frame numbers remain recognized after 999", async () => {
  const data = await parse(
    "[2026.12.22-10.15.30:123][999]LogNet: Warning: Slow\n" +
    "[2026.12.22-10.15.31:456][1000]LogNet: Warning: Slow"
  );
  assert.equal(data.groups.length, 1);
  assert.equal(data.groups[0].count, 2);
  assert.equal(data.groups[0].level, 1);
});

test("epoch fields with more than nine fractional digits stay in the message", async () => {
  const line = "time=1797934530.1234567890 level=ERROR msg=x";
  const data = await parse(line);
  assert.equal(data.groups[0].message, line);
  assert.equal(data.groups[0].level, 0);
});

test("duplicate top-level JSON time and level keys are not trusted", async () => {
  const duplicateLevel = await parse('{"level":"INFO","level":"ERROR","msg":"x"}');
  assert.equal(duplicateLevel.groups[0].level, 4);

  const duplicateTime = await parse(
    '{"time":"2026-12-22T10:15:30Z","time":"2026-12-22T10:15:31Z","level":"ERROR","msg":"x"}'
  );
  assert.equal(duplicateTime.groups[0].message,
    '{"time":"2026-12-22T10:15:30Z","time":"2026-12-22T10:15:31Z","level":"ERROR","msg":"x"}');
  assert.equal(duplicateTime.groups[0].level, 0);

  const nested = await parse('{"req":{"level":"INFO","level":"ERROR"},"level":"ERROR","msg":"x"}');
  assert.equal(nested.groups[0].level, 0);
});

test("colon-form ANSI SGR colors are ignored", async () => {
  const data = await parse("\x1b[38:5:196mERROR\x1b[0m Boom");
  assert.equal(data.groups[0].level, 0);
  assert.equal(data.groups[0].message, "ERROR Boom");
});

test("refresh guards a missing log before filtering", () => {
  const source = fs.readFileSync("js/app.js", "utf8");
  assert.match(source, /async function refresh\(\) \{\s*if \(!log\) return;/);
});
