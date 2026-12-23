// Optional development check. Uses an isolated browser profile and synthetic logs.
const {chromium, firefox, webkit} = require("playwright");
const assert = require("node:assert/strict");
const {pathToFileURL} = require("node:url");
const path = require("node:path");

async function test() {
  const channel = process.argv[2] || "chrome";
  const browser = channel === "webkit" ? await webkit.launch() : channel === "firefox" ? await firefox.launch() :
    await chromium.launch(channel === "chromium" ? {} : {channel});
  console.log(channel, browser.version());
  try {
    const page = await browser.newPage({reducedMotion:"reduce", locale:"en-US"});
    page.setDefaultTimeout(8000);
    const errors = [], external = [], files = new Set();
    page.on("request", req => {
      const url = new URL(req.url());
      if (url.protocol !== "file:") external.push(url.protocol);
      else files.add(path.basename(url.pathname));
    });
    page.on("pageerror", error => errors.push(error.message));
    page.on("console", msg => { if (msg.type() === "error") errors.push(msg.text()); });
    await page.addInitScript(() => {
      Object.defineProperty(navigator,"clipboard",{value:undefined,configurable:true});
    });
    await page.addInitScript(() => {
      window.cspProblems = [];
      document.addEventListener("securitypolicyviolation", e => window.cspProblems.push(e.violatedDirective));
    });
    await page.goto(pathToFileURL(path.resolve("index.html")).href);
    const key = k => page.keyboard.press(k);
    const text = sel => page.locator(sel).innerText();
    const visible = sel => page.locator(sel).first().waitFor({state:"visible"});
    const focused = async sel => assert.equal(await page.locator(sel).first().evaluate(el => el === document.activeElement), true, sel);
    const noOverflow = async () => assert(await page.evaluate(() =>
      document.documentElement.scrollWidth <= innerWidth &&
      [...document.querySelectorAll("dialog[open]")].every(d => d.scrollWidth <= d.clientWidth)));
    const file = (name, data) => page.setInputFiles("#file", {name, mimeType:"text/plain", buffer:Buffer.from(data)});
    // Drag [name, text] files over an element, away, back and drop them. Returns the drop box highlight after each step.
    const drop = (sel, ...files) => page.locator(sel).evaluate((el, files) => {
      const dataTransfer = new DataTransfer();
      for (const [name, data] of files) dataTransfer.items.add(new File([data], name));
      return ["dragover","dragleave","dragover","drop"].map(type => {
        el.dispatchEvent(new DragEvent(type, {dataTransfer, bubbles:true, cancelable:true}));
        return document.querySelector("#drop").classList.contains("drag");
      });
    }, files);
    const opened = name => page.locator("#filename").getByText(name, {exact:true}).waitFor();
    const clear = async () => {
      await page.click("#clear");
      await focused("#browse");
      assert.equal(await text("#groups"), "");
      assert.equal(await page.inputValue("#search"), "");
    };

    const accessible = sel => page.locator(sel).ariaSnapshot();
    assert.match(await accessible("nav"),/button "Quick guide"/);
    await key("Tab"); await focused("#help"); await key("Enter");
    await visible("#guide"); await key("Escape");
    await key("Tab"); await focused("#browse");
    assert(await page.locator("#browse").evaluate(el => getComputedStyle(el).outlineWidth === "3px"));
    const chooserEvent = page.waitForEvent("filechooser");
    await page.waitForTimeout(150); // Allow the browser to enable file picker interception.
    await key("Enter");
    const chooser = await chooserEvent;
    await chooser.setFiles("samples/minecraft.log");
    await visible(".group"); await focused("#filename");
    assert.deepEqual(await page.locator("dd").allTextContents(), ["21","15","5","3"]);
    await key("Tab"); await focused("#clear"); await key("Tab"); await focused("#search");
    await page.keyboard.type(".*[");
    await page.getByText(/No matching messages/).waitFor();
    await key("Tab"); await focused("#sort"); await key("ArrowDown");
    assert.equal(await page.inputValue("#sort"),"first");
    for (let i=0;i<8;i++) await key("Tab");
    await focused("#reset"); await key("Enter"); await focused("#search");
    assert.match(await text(".group:first-child"), /Starting minecraft/);
    for (let i=0;i<4;i++) await key("Tab");
    await focused("#levels button:nth-child(3)"); await key("Space");
    assert.equal(await page.locator(".group").count(),2);
    for (let i=0;i<6;i++) await key("Tab");
    await focused(".group"); await key("Enter");
    await visible("#details");
    assert.deepEqual(await page.locator(".hit span").allTextContents(),["9","14","18","21"]);
    assert.match(await text("#range"), /Dates are missing/);
    assert.match(await text("#context"),/No space left/);
    await key("Tab"); await focused("#copy"); await key("Enter");
    assert.match(await text("#copyStatus"),/Clipboard unavailable/);
    assert.equal(await page.evaluate(() => String(getSelection())),await page.locator(".hit code").first().innerText());
    await key("Escape"); await focused(".group");
    await key("Shift+Tab"); await key("Enter"); await key("Shift+Tab"); await focused("#clear"); await key("Enter");
    await focused("#browse"); await key("Tab"); await key("Enter"); await focused("#text");
    await key("Tab"); await key("Enter"); assert.match(await text("#pasteError"), /empty/);
    await key("Shift+Tab"); await page.keyboard.insertText("INFO x\nWARN y\nWARN y"); await key("Tab"); await key("Enter");
    await visible(".group"); assert.equal(await text("#filename"), "Pasted log");
    await clear();
    await key("Tab"); await key("Tab"); await focused("#sampleBtn"); await key("Enter");
    await visible(".group"); assert.equal(await page.locator(".group").count(),15);
    await page.selectOption("#sort","severity");
    for (const [i,n] of [15,3,2,1,8,2,2].entries()) {
      await page.locator("#levels button").nth(i).click();
      assert.equal(await page.locator(".group").count(),n);
    }
    await clear();
    await key("Tab"); await key("Tab"); await key("Enter"); await visible(".group");
    for (let i=0;i<5;i++) await key("Tab");
    await focused("#levels button:nth-child(2)");
    await key("Enter");
    assert.match(await text("#matches"),/8 matching lines .*3 of 3 groups/);
    assert.match(await accessible("#levels"),/Errors & warnings/);
    await page.fill("#search","chunk");
    await page.getByText(/5 matching lines/).waitFor();
    await page.locator(".group").first().press("Enter");
    assert.match(await accessible("#details"),/checkbox "Select line 9, matching occurrence"/);
    assert.match(await text("#privacyHint"),/passwords.*tokens.*email/);
    assert(await page.isDisabled("#download"));
    await key("Tab"); await focused("#copy");
    await key("Tab"); await focused("#context input");
    await key("Tab"); await key("Tab"); await key("Space"); // line 9
    await key("Shift+Tab"); await key("Space"); // line 8
    await key("Shift+Tab"); await key("Shift+Tab"); await focused("#download");
    const getDownload = async () => {
      const [d] = await Promise.all([page.waitForEvent("download"), key("Enter")]);
      assert.equal(d.suggestedFilename(),"log-lantern-lines.txt");
      return require("node:fs").readFileSync(await d.path(),"utf8");
    };
    const original = require("node:fs").readFileSync("samples/minecraft.log","utf8").split(/\r?\n/);
    assert.equal(await getDownload(),original.slice(7,9).join("\n") + "\n");
    await key("Escape"); await clear();

    await file("adjacent.txt","δ before\r\nWARN retry\r\nWARN retry\r\n   after  ");
    await page.locator(".group").first().click();
    await page.locator(".hit input").first().check();
    assert.equal(await page.locator("#context input:checked").count(),2);
    await page.locator("#context input").first().check();
    await page.locator("#context input").last().check();
    await page.focus("#download");
    assert.equal(await getDownload(),"δ before\nWARN retry\n   after  \n");
    await key("Escape"); await clear();
    assert.deepEqual(await page.evaluate(() => [
      log, matches.length, downloads.size, document.querySelector("#file").files.length,
      document.querySelector("#text").value, document.querySelector("#context").textContent,
      document.querySelector("#filename").textContent, document.body.textContent.includes("δ before")
    ]),[null,0,0,0,"","","",false]);

    const long = "x".repeat(9999) + "🌙" + "y".repeat(10000);
    await file("long.txt",long);
    await page.locator(".group").first().click();
    const part = page.locator(".hit code > span:first-child");
    const first = await part.textContent();
    assert.equal(first,"x".repeat(9999)); // The moon would not fit whole.
    await page.getByText("Next part").press("Enter");
    const second = await part.textContent();
    await key("Enter");
    assert.equal(first + second + await part.textContent(),long);
    await focused(".pages button:first-child");
    await page.click("#copy");
    assert.match(await text("#copyStatus"),/manually/);
    await page.locator(".hit input").check();
    await page.focus("#download");
    assert.equal(await getDownload(),long + "\n");
    // Safari can ask before it saves, so the link has to outlive the click.
    await page.waitForTimeout(1200);
    assert.equal(await page.evaluate(() => downloads.size),1);
    await key("Escape"); await clear();
    // Safari does not focus a clicked button by itself, and a closing dialog has to return to one.
    for (const button of ["#help","#openPaste"]) {
      await page.click(button); await key("Escape"); await focused(button);
    }
    console.log("PASS matching lines, accessible names, selection, download content, clear, long Unicode lines");
    console.log("PASS keyboard, guide, sample, filters, context, manual copy, paste and clear");

    // Fake the clipboard for both success and a delayed rejection after closing.
    await page.evaluate(() => {
      Object.defineProperty(navigator, "clipboard", {value:{writeText:async raw => { window.copied = raw; }}});
    });
    await file("copy.log","  [12:00:00] INFO original  \nERROR other");
    await page.locator(".group").first().click();
    await page.click("#copy");
    assert.equal(await page.evaluate(()=>window.copied),"  [12:00:00] INFO original  ");
    assert.match(await text("#copyStatus"),/copied/);
    await page.evaluate(() => {
      navigator.clipboard.writeText = () => new Promise((_,reject) => {window.blockCopy = reject;});
    });
    await page.click("#copy");
    await key("Escape");
    await page.locator(".group").last().click();
    await page.evaluate(() => window.blockCopy(Error("denied")));
    assert.equal(await text("#copyStatus"),"");
    await key("Escape"); await clear();

    await file("blank.log"," \n\t"); await visible("#error"); assert.match(await text("#error"),/empty/);
    await file("bad.csv","abc"); assert.match(await text("#error"),/choose/i);
    await file("binary.txt","\0test"); await page.getByText(/Could not read/).waitFor();
    for (const bytes of [[0xff,0xff],[0xff,0xfe,0x41],[0xff,0xfe,0,0]]) {
      await file("invalid.log",Buffer.from(bytes));
      await page.getByText(/Could not read/).waitFor();
    }
    await file("big.log",Buffer.alloc(10485761,65)); assert.match(await text("#error"),/10 MB/);
    const html = '<img src="https://example.invalid/x"><script>throw Error()</script>';
    await drop("#drop",["raw.txt",html + "\nordinary\nordinary"]);
    await visible(".group");
    await page.locator(".group").last().click();
    assert.equal(await text(".hit code"),html);
    assert.equal(await page.locator("#viewer img,#context img,#context script").count(),0);
    for (const width of [320,390,768,1280]) {
      await page.setViewportSize({width,height:730});
      await noOverflow();
    }
    await key("Escape"); await clear();
    await file("many.txt",Array.from({length:125},(_,i) => "INFO id=" + i).join("\n"));
    await visible(".group");
    assert.equal(await page.locator(".group").count(),50);
    await page.locator("#more").press("Enter"); await focused(".group:nth-child(51)"); assert.equal(await page.locator(".group").count(),100);
    await clear();
    console.log("PASS invalid files, simulated drop, literal HTML, responsive width and pagination");

    // A file can land anywhere. One that fails to open leaves the open log and its filters alone.
    assert.deepEqual(await drop("header",["one.log","ERROR one\nERROR one\nWARN two"]),[true,false,true,false]);
    await opened("one.log");
    await page.fill("#search","one");
    await page.getByText("2 matching lines · 1 of 1 group").waitFor();
    await page.locator("#levels button").nth(2).click();
    for (const [message, ...files] of [
      [/Choose one/,["photo.png","x"]], [/Choose one/,["a.log","x"],["b.log","x"]], [/Extract it first/,["latest.log.gz","x"]],
      [/empty/,["empty.log",""]], [/Could not read/,["binary.log","\0"]]
    ]) {
      await drop("#viewer",...files);
      await page.locator("#error").getByText(message).waitFor();
      await focused("#filename");
      assert.deepEqual([await text("#filename"),await page.inputValue("#search"),await text("#levels [aria-pressed=true]"),
        await page.locator(".group").count()],["one.log","one","Error",1]);
    }
    await page.selectOption("#sort","first");
    assert.equal(await text("#error"),"");
    await drop("#viewer",["two.log","WARN two"]);
    await opened("two.log");
    assert.deepEqual(await page.locator("dd").allTextContents(),["1","1","0","1"]);
    assert.deepEqual([await page.inputValue("#search"),await text("#levels [aria-pressed=true]"),await page.inputValue("#sort"),
      await page.locator(".group").count()],["","All","frequency",1]);
    await page.click(".group");
    assert.match(await text("#occurrences"),/Showing 1 occurrence, with/);
    const jobs = await page.evaluate(() => job);
    assert.deepEqual(await drop("#details",["three.log","INFO x"]),[false,false,false,false]);
    assert.equal(await page.evaluate(() => job),jobs); // An open dialog blocks drops.
    await key("Escape"); await focused(".group");

    const utf16 = Buffer.from("\ufeffERROR δ","utf16le");
    for (const [name, data] of [["server.log.1","ERROR δ"],["app.log-20260120","ERROR δ"],["server.log.old","ERROR δ"],["catalina.out","ERROR δ"],
      ["error_log","ERROR δ"],["app.jsonl","ERROR δ"],["le.log",utf16],
      ["be.log",Buffer.from(utf16).swap16()]]) {
      await file(name,data); await opened(name);
      assert.equal(await text(".group code"),"ERROR δ");
    }
    await file("emoji.log","INFO " + "x".repeat(274) + "🌙 tail"); await opened("emoji.log");
    assert.equal(await text(".group code"),"INFO " + "x".repeat(274) + "…");
    await clear();
    await page.locator(".brand img").dragTo(page.locator("#drop")); // The logo is not a log file.
    assert.equal(await text("#error"),"");
    console.log("PASS drop anywhere, failed imports, rotated names, UTF-16 and emoji previews");

    const line = "2026-09-04T12:31:10Z INFO " + "a".repeat(37) + "\n";
    assert.equal(line.length,64);
    const full = line.repeat(163840);
    await file("full.log", full);
    await visible(".group");
    assert.equal(await text(".group strong"), (163840).toLocaleString("en-US") + "×");
    await page.click(".group");
    assert.equal(await page.locator(".hit").count(),20);
    await key("Escape"); await clear();
    // Hold the read open to make this deterministic on fast machines.
    await page.evaluate(() => {
      File.prototype.arrayBuffer = () => new Promise(resolve => { window.finishRead = resolve; });
    });
    await file("cancel.log","INFO delayed");
    await focused("#cancel"); await key("Enter");
    await visible("#browse");
    await page.evaluate(() => window.finishRead(new TextEncoder().encode("INFO delayed").buffer));
    await visible("#browse");
    // Cancelling goes back to a log that was already open.
    await page.click("#sampleBtn"); await opened("minecraft.log");
    await page.fill("#search","chunk"); await page.getByText(/7 matching lines/).waitFor();
    await file("cancel.log","INFO delayed");
    await focused("#cancel"); await key("Enter"); await focused("#filename");
    await page.evaluate(() => window.finishRead(new TextEncoder().encode("INFO delayed").buffer));
    assert.deepEqual([await text("#filename"),await page.inputValue("#search"),await page.locator(".group").count()],["minecraft.log","chunk",4]);

    // Themes such as Windows High Contrast remove the background colors.
    await page.emulateMedia({forcedColors:"active"});
    if (await page.evaluate(() => matchMedia("(forced-colors:active)").matches)) {
      const style = (sel, name) => page.locator(sel).first().evaluate((el, name) => getComputedStyle(el)[name], name);
      assert.notEqual(await style("#levels [aria-pressed=true]","backgroundColor"),await style("#levels [aria-pressed=false]","backgroundColor"));
      await page.locator(".group").first().click();
      assert.deepEqual([await style(".hit","outlineStyle"),await style(".line:not(.hit)","outlineStyle")],["solid","none"]);
      await key("Escape");
    }

    // The page explains itself when its other files are missing, as inside a ZIP, or scripts are off.
    assert.equal(await page.isVisible("#setup"),false);
    const alone = await browser.newPage();
    await alone.setContent(require("node:fs").readFileSync("index.html","utf8"));
    assert(await alone.isVisible("#setup"));
    for (const missing of ["log.js", "sample.js"]) {
      const partial = await browser.newPage();
      await partial.route("**/" + missing, route => route.abort());
      await partial.goto(page.url());
      assert(await partial.isVisible("#setup"), missing);
      await partial.close();
    }
    const plain = await browser.newPage({javaScriptEnabled:false});
    await plain.goto(page.url());
    assert.deepEqual([await plain.isVisible("noscript"),await plain.isVisible("#setup")],[true,true]);
    console.log("PASS cancel over an open log, high contrast, missing files and disabled scripts");

    const resources =await page.evaluate(() => performance.getEntriesByType("resource").map(e=>e.name));
    assert(resources.every(url => /^(file|blob):/.test(url)));
    assert.deepEqual(await page.evaluate(()=>window.cspProblems),[]);
    console.log("Resource timing entries", resources.length);
    assert.deepEqual(errors,[]);
    assert.deepEqual(external,[]);
    console.log("PASS 10 MiB, detail limit, cancel, no page errors or external requests. Local requests:",[...files]);
  } finally {
    await browser.close();
  }
}
test().catch(error => { console.error(error); process.exitCode = 1; });
