// Synthetic input only. Generate logs inside a fresh browser tab, with no fixtures on disk.
const {chromium, firefox, webkit} = require("playwright");
const {pathToFileURL} = require("node:url");
const {resolve} = require("node:path");
const assert = require("node:assert/strict");

async function run() {
  const channel = process.argv[2] || "chrome";
  const browser = channel === "webkit" ? await webkit.launch() : channel === "firefox" ? await firefox.launch() :
    await chromium.launch(channel === "chromium" ? {} : {channel});
  console.log(channel, browser.version());
  const problems = [];
  try {
    for (const name of ["Minecraft", "stack", "repeated", "short", "unique", "long"]) {
      const page = await browser.newPage({locale:"en-US"});
      page.on("pageerror", error => problems.push(error.message));
      page.on("request", req => {
        if (!req.url().startsWith("file:")) problems.push(req.url());
      });
      await page.goto(pathToFileURL(resolve("index.html")).href);
      const result = await page.evaluate(async name => {
        const size = 10485760;
        let body, expected;
        if (name === "Minecraft") {
          body = (sampleLog + "\n").repeat(100);
          expected = [2100,15,500,300];
        } else if (name === "stack") {
          body = "ERROR disk\n  at save(file:8)\n  at main(file:2)\n\n".repeat(40000);
          expected = [120000,3,40000,0];
        } else if (name === "repeated") {
          body = ("2026-01-01T00:00:00Z WARN drive".padEnd(63) + "\n").repeat(size/64);
          expected = [size/64,1,0,size/64];
        } else if (name === "short") {
          body = "x\n".repeat(size/2);
          expected = [size/2,1,0,0];
        } else if (name === "unique") {
          const rows = [];
          for (let i=0;i<size/10;i++) rows.push("id" + String(i).padStart(7,"0") + "\n");
          body = rows.join("");
          expected = [size/10,size/10,0,0];
        } else {
          body = "INFO " + "x".repeat(size-5);
          expected = [1,1,0,0];
        }
        const file = new File([body], name + ".log");
        const start = performance.now();
        const poll = async check => {
          while (!check()) {
            if (performance.now() - start > 60000 || document.querySelector("#error").textContent)
              throw Error("Import or search failed for " + name);
            await new Promise(done => setTimeout(done, 10));
          }
        };
        readFile(file);
        await poll(() => !document.querySelector("#viewer").hidden);
        const loaded = performance.now();
        const actual = [...document.querySelectorAll("dd")].map(el => Number(el.textContent.replaceAll(",","")));
        const rendered = document.querySelectorAll(".group").length;
        document.querySelector(".group").click();
        const details = document.querySelectorAll(".hit").length;
        document.querySelector("#details").close();
        const input = document.querySelector("#search");
        input.value = "no such group";
        input.dispatchEvent(new Event("input"));
        await poll(() => document.querySelector("#groups").textContent.includes("No matching"));
        document.querySelector("#clear").click();
        return {bytes:file.size, actual, expected, rendered, details,
          loadMs:Math.round(loaded-start), cleared:log === null && !matches.length};
      }, name);
      console.log(name, result.bytes, "bytes", result.actual, result.loadMs, "ms");
      assert.deepEqual(result.actual,result.expected);
      assert.equal(result.rendered,Math.min(50,result.expected[1]));
      assert.equal(result.details, name === "unique" || name === "long" ? 1 : 20);
      assert(result.cleared);
      await page.close();
    }
    assert.deepEqual(problems,[]);
  } finally {
    await browser.close();
  }
}
run().catch(error => { console.error(error); process.exitCode = 1; });
