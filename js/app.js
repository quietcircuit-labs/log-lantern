"use strict";

const $ = id => document.getElementById(id);
const {levels, parse, filter, validateSize, timeRange} = LogLantern;
const number = n => n.toLocaleString();
function element(tag, text, className) {
  const node = document.createElement(tag);
  node.textContent = text;
  if (className) node.className = className;
  return node;
}

let log, matches = [], shown = 0, level = -1;
let matchingLines = 0, detailId = 0;
const downloads = new Set();
let job = 0, request = 0, debounce;

function screen(id) {
  for (const section of ["busy", "viewer", "welcome"]) $(section).hidden = id !== section;
  $("error").textContent = "";
}

// Forget the open log and everything taken from it.
function forget() {
  request++;
  clearTimeout(debounce);
  detailId++;
  $("copy").onclick = $("download").onclick = null;
  for (const url of downloads) URL.revokeObjectURL(url);
  downloads.clear();
  log = null;
  matches = [];
  setLevel(-1);
  $("search").value = $("text").value = $("file").value = "";
  $("sort").value = "frequency";
  for (const id of ["groups","context","filename","overview","range","occurrences","matches","copyStatus"]) {
    $(id).replaceChildren();
  }
}

function reset() {
  job++;
  forget();
  screen("welcome");
  $("browse").focus();
}

// Leave an import that failed or was cancelled. A log that was already open stays open.
function goBack() {
  if (!log) return reset();
  job++;
  screen("viewer");
  $("filename").focus();
}

// Safari does not focus a clicked button, so a dialog would not know where to return when it closes.
document.addEventListener("click", event => {
  event.target.closest("button")?.focus({preventScroll:true});
}, true);

$("clear").onclick = reset;
$("cancel").onclick = goBack;
$("help").onclick = () => $("guide").showModal();
for (const button of document.querySelectorAll(".dismiss")) {
  button.onclick = () => button.closest("dialog").close();
}

async function openLog(name, source) {
  const token = ++job;
  const active = () => token === job;
  screen("busy");
  $("cancel").focus();
  try {
    const text = await source();
    if (!active()) return;
    const data = await parse(text, active);
    if (!active()) return;
    const result = await filter(data, "", -1, "frequency", active);
    if (!active()) return;
    // Replace the open log only now that the new one is ready to show.
    forget();
    log = data;
    $("filename").textContent = name;
    const values = [log.total, log.groups.length, log.counts[0], log.counts[1]];
    ["Nonempty lines", "Unique groups", "Errors", "Warnings"].forEach((label, i) => {
      const block = document.createElement("div");
      block.append(element("dt", label), element("dd", number(values[i]), i >= 2 ? "l" + (i-2) : ""));
      $("overview").append(block);
    });
    show(result);
    screen("viewer");
    $("filename").focus();
  } catch (error) {
    if (!active()) return;
    goBack();
    $("error").textContent = error.message || "Could not open this log. Try another plain text file.";
    $("error").scrollIntoView({block:"nearest"});
  }
}

function readFile(file) {
  openLog(file?.name, async () => {
    if (/\.(?:gz|bz2|xz|zst|zip|7z|rar)$/i.test(file?.name)) {
      throw new Error("This file is compressed. Extract it first, then open the .log or .txt file inside.");
    }
    // Tomcat writes catalina.out and Apache error_log. JSON loggers use .json, .jsonl or .ndjson.
    // Rotated logs have something added to the end, as in server.log.1, app.log-20260120 or server.log.old.
    if (!file || !/[-._](?:log|txt|out|err|json|jsonl|ndjson)(?:[-._](?:old|bak|\d[-._\d]*))?$/i.test(file.name)) {
      throw new Error("Choose one .log or .txt file.");
    }
    validateSize(file.size);
    try {
      const bytes = new Uint8Array(await file.arrayBuffer());
      // Windows PowerShell 5 redirects output as UTF-16. Its byte order mark is never valid UTF-8.
      const encoding = bytes[0] === 0xff && bytes[1] === 0xfe ? "utf-16le" :
        bytes[0] === 0xfe && bytes[1] === 0xff ? "utf-16be" : "utf-8";
      const text = new TextDecoder(encoding, {fatal:true}).decode(bytes);
      if (text.includes("\0")) throw new Error();
      return text;
    } catch {
      throw new Error("Could not read this file. Try a UTF-8 plain text log.");
    }
  });
}
$("browse").onclick = () => $("file").click();
$("file").onchange = event => {
  const file = event.target.files[0];
  event.target.value = "";
  if (file) readFile(file);
};
// Files can land anywhere on the page, not only on the dashed box. An open dialog blocks them.
const droppable = event => event.dataTransfer.types.includes("Files") || $("drop").contains(event.target);
const inDialog = () => Boolean(document.querySelector("dialog[open]"));
window.addEventListener("dragover", event => {
  if (!droppable(event)) return;
  event.preventDefault();
  event.dataTransfer.dropEffect = inDialog() ? "none" : "copy";
  $("drop").classList.toggle("drag", !inDialog());
});
window.addEventListener("dragleave", event => {
  if (!event.relatedTarget) $("drop").classList.remove("drag");
});
window.addEventListener("drop", event => {
  if (!droppable(event)) return;
  event.preventDefault();
  $("drop").classList.remove("drag");
  if (inDialog()) return;
  const files = event.dataTransfer.files;
  readFile(files.length === 1 ? files[0] : null);
});
$("sampleBtn").onclick = () => openLog("minecraft.log", () => sampleLog);
$("openPaste").onclick = () => $("pasteBox").showModal();
$("pasteBox").onclose = () => {
  $("text").value = "";
  $("pasteError").textContent = "";
};
$("analyze").onclick = () => {
  const text = $("text").value;
  try {
    validateSize(text.length);
    validateSize(new Blob([text]).size);
    validateSize(text.trim().length);
  } catch (error) {
    $("pasteError").textContent = error.message;
    return;
  }
  $("pasteBox").close();
  openLog("Pasted log", () => text);
};

const filters = [-1, "issues", 0, 1, 2, 3, 4];
function setLevel(value) {
  level = value;
  [...$("levels").children].forEach((btn, i) => btn.setAttribute("aria-pressed", filters[i] === value));
}
["All", "Errors & warnings", ...levels].forEach((name, i) => {
  const button = element("button", name);
  button.onclick = () => {
    setLevel(filters[i]);
    refresh();
  };
  $("levels").append(button);
});
$("search").oninput = () => {
  clearTimeout(debounce);
  request++;
  debounce = setTimeout(refresh, 100);
};
$("sort").onchange = refresh;
$("reset").onclick = () => {
  setLevel(-1);
  $("search").value = "";
  refresh();
  $("search").focus();
};

async function refresh() {
  if (!log) return;
  clearTimeout(debounce);
  const token = ++request;
  const active = () => token === request;
  $("error").textContent = "";
  $("matches").textContent = "Filtering…";
  $("groups").replaceChildren();
  $("more").hidden = true;
  const result = await filter(log, $("search").value, level, $("sort").value, active);
  if (active()) show(result);
}

function show(result) {
  matches = result.items;
  matchingLines = result.lines;
  shown = 0;
  if (!matches.length) {
    $("groups").append(element("p", "No matching messages. Try a different search or reset the filters."));
  }
  batch();
}

// Move a cut back one place when it would split a UTF-16 surrogate pair, such as an emoji.
const cut = (text, i) => i > 0 && /[\uDC00-\uDFFF]/.test(text[i]) ? i - 1 : i;

function batch() {
  const end = Math.min(shown + 50, matches.length);
  for (; shown < end; shown++) {
    const group = matches[shown];
    const button = document.createElement("button");
    button.className = "group";
    button.setAttribute("aria-haspopup", "dialog");
    const preview = group.message.length > 280 ? group.message.slice(0, cut(group.message, 280)) + "…" : group.message;
    button.append(element("span", levels[group.level], "l"+group.level),
      element("code", preview || "(timestamp only)"), element("strong", number(group.count) + "×"));
    button.onclick = () => showDetails(group);
    $("groups").append(button);
  }
  $("matches").textContent = number(matchingLines) + (matchingLines === 1 ? " matching line" : " matching lines") +
    " · " + number(shown) + " of " + number(matches.length) + (matches.length === 1 ? " group" : " groups");
  $("more").hidden = shown === matches.length;
}
$("more").onclick = () => {
  const index = shown;
  batch();
  $("groups").children[index].focus();
};

// Bound the amount of text laid out at once, even for a one-line 10 MiB file.
function lineText(raw) {
  const code = element("code", "");
  const size = 10000;
  if (raw.length <= size) {
    code.textContent = raw;
    return code;
  }
  const preview = element("span", "");
  const controls = element("span", "", "pages");
  const previous = element("button", "Previous part");
  const next = element("button", "Next part");
  const label = element("span", "");
  label.setAttribute("role","status");
  let start = 0;
  function render(offset) {
    start = offset;
    const end = Math.min(raw.length, start + size);
    preview.textContent = raw.slice(cut(raw, start), cut(raw, end));
    label.textContent = "Part " + number(1 + start/size) + " of " + number(Math.ceil(raw.length/size));
    previous.disabled = start === 0;
    next.disabled = end === raw.length;
  }
  previous.onclick = () => { render(start - size); if (previous.disabled) next.focus(); };
  next.onclick = () => { render(start + size); if (next.disabled) previous.focus(); };
  controls.append(previous,label,next);
  render(0);
  code.append(preview,controls);
  return code;
}

function showDetails(group) {
  const current = ++detailId;
  const selected = new Set();
  const download = $("download");
  download.disabled = true;
  download.textContent = "Download selected (0)";
  download.onclick = () => {
    if (!selected.size) return;
    const lines = [...selected].sort((a,b) => a-b).map(log.original);
    const url = URL.createObjectURL(new Blob([lines.join("\n") + "\n"], {type:"text/plain;charset=utf-8"}));
    downloads.add(url);
    const link = document.createElement("a");
    link.download = "log-lantern-lines.txt";
    link.href = url;
    link.click();
    $("copyStatus").textContent = "Download requested for " + number(lines.length) + (lines.length === 1 ? " line." : " lines.");
    // Safari can ask for permission before it reads the Blob, so allow a minute to answer.
    setTimeout(() => {
      if (downloads.delete(url)) URL.revokeObjectURL(url);
    }, 60000);
  };
  const limit = Math.min(20, group.count);
  $("occurrences").textContent = levels[group.level] + " · Showing " + (group.count === 1 ? "1 occurrence," :
    limit + " of " + number(group.count) + " occurrences, each") + " with up to two lines before and after.";
  $("range").textContent = timeRange(log, group);
  $("copyStatus").textContent = "";
  const context = $("context");
  context.replaceChildren();
  let index = group.first;
  for (let n = 0; n < limit; n++) {
    const block = document.createElement("section");
    block.append(element("h3", "Line " + (index + 1)));
    for (let i = Math.max(0,index-2); i <= Math.min(log.length-1,index+2); i++) {
      const hit = i === index;
      const row = element("div", "", hit ? "line hit" : "line");
      const checkbox = document.createElement("input");
      checkbox.type = "checkbox";
      checkbox.value = String(i);
      checkbox.setAttribute("aria-label", "Select line " + (i+1) + (hit ? ", matching occurrence" : ", context"));
      checkbox.onchange = () => {
        if (checkbox.checked) selected.add(i);
        else selected.delete(i);
        // Adjacent occurrences can show the same context line more than once.
        for (const box of context.querySelectorAll("input")) {
          if (box.value === checkbox.value) box.checked = checkbox.checked;
        }
        download.disabled = !selected.size;
        download.textContent = "Download selected (" + selected.size + ")";
        $("copyStatus").textContent = number(selected.size) + (selected.size === 1 ? " line selected." : " lines selected.");
      };
      const code = lineText(log.original(i));
      code.id = "occurrence-" + n + "-line-" + i;
      checkbox.setAttribute("aria-describedby", code.id);
      row.append(checkbox, element("span", String(i+1)), code);
      block.append(row);
    }
    context.append(block);
    index = log.next[index];
  }
  $("copy").onclick = async () => {
    const raw = log.original(group.first);
    const status = $("copyStatus");
    try {
      await navigator.clipboard.writeText(raw);
      if (detailId !== current) return;
      status.textContent = "First original line copied.";
    } catch {
      if (detailId !== current || !$("details").open || !context.firstChild) return;
      status.textContent = "Clipboard unavailable. The first line is selected. Press Ctrl+C or ⌘C, or use your device’s Copy command.";
      const code = context.querySelector(".hit code");
      if (raw.length > 10000) {
        status.textContent = "Clipboard unavailable. Select text from each part manually or check the line to download the entire original.";
        code.querySelector("button:not(:disabled)")?.focus();
        return;
      }
      const range = document.createRange();
      range.selectNodeContents(code);
      const selection = window.getSelection();
      selection.removeAllRanges();
      selection.addRange(range);
    }
  };
  $("details").showModal();
  $("details").scrollTop = 0;
}
$("backToActions").onclick = () => $("copy").focus();
$("details").onclose = () => {
  if ($("details").open) return;
  detailId++;
  $("context").replaceChildren();
  $("copy").onclick = $("download").onclick = null;
  $("range").textContent = $("occurrences").textContent = $("copyStatus").textContent = "";
};
// Hide the setup note only after initialization and all dependencies are available.
if (typeof sampleLog !== "undefined") document.documentElement.classList.add("app");
