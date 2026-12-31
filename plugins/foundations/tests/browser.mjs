/** Real host, disposable data, no API keys and no hosted model calls. */
import assert from "node:assert/strict";
import { spawn, spawnSync } from "node:child_process";
import { once } from "node:events";
import fs from "node:fs";
import { createRequire } from "node:module";
import net from "node:net";
import os from "node:os";
import path from "node:path";
import { setTimeout as delay } from "node:timers/promises";
import puppeteer from "puppeteer-core";
import { stopOwnedSmokeServer } from "../../../scripts/lib/owned-smoke-lifetime.mjs";

const root = path.resolve(import.meta.dirname, "../../..");
const windows = process.platform === "win32";
const chrome = process.env.CHROME_PATH ?? (windows ? "C:/Program Files/Google/Chrome/Application/chrome.exe"
  : process.platform === "darwin" ? "/Applications/Google Chrome.app/Contents/MacOS/Google Chrome" : "/usr/bin/google-chrome");
assert.ok(fs.existsSync(chrome), "Set CHROME_PATH to your Chrome executable");
const home = fs.mkdtempSync(path.join(os.tmpdir(), "lh-foundations-"));
const data = path.join(home, "data");
const file = path.join(data, "core-plugin-data", "foundations", "attempts.jsonl");
const require = createRequire(import.meta.url);
const { getFontAxes } = require("next/dist/compiled/@next/font/dist/google/get-font-axes.js");
const { getGoogleFontsUrl } = require("next/dist/compiled/@next/font/dist/google/get-google-fonts-url.js");
const fonts = Object.fromEntries(["JetBrains Mono", "Source Sans 3"].map(family => [
  getGoogleFontsUrl(family, getFontAxes(family, ["variable"], ["normal"]), "swap"),
  "@font-face { font-family:'" + family + "';src:local('Arial');font-weight:100 900; }",
]));
let browser, server, logs = "", page;
try {
  const env = {
    ...Object.fromEntries(["PATH", "SystemRoot", "ComSpec", "PATHEXT", "WINDIR"].filter(k => process.env[k]).map(k => [k, process.env[k]])),
    TMP: home, TEMP: home, TMPDIR: home, HOME: home, USERPROFILE: home, LH_DATA_DIR: data, LH_IGNORE_ENV_KEYS: "1",
    NODE_ENV: "development", NEXT_TELEMETRY_DISABLED: "1", NEXT_FONT_GOOGLE_MOCKED_RESPONSES: path.join(home, "fonts.cjs"),
    LH_AUTH_FILE: path.join(home, "auth.json"),
  };
  fs.writeFileSync(env.NEXT_FONT_GOOGLE_MOCKED_RESPONSES, "module.exports=" + JSON.stringify(fonts));
  fs.writeFileSync(env.LH_AUTH_FILE, "{}");
  const socket = net.createServer().listen(0, "127.0.0.1");
  await once(socket, "listening");
  const port = socket.address().port;
  await new Promise(resolve => socket.close(resolve));
  const origin = "http://127.0.0.1:" + port;
  const standalone = process.env.FOUNDATIONS_STANDALONE === "1";
  if (standalone) Object.assign(env, { PORT: String(port), HOSTNAME: "127.0.0.1", NODE_ENV: "production" });
  server = spawn(process.execPath, standalone ? [".next/standalone/server.js"] :
    ["node_modules/next/dist/bin/next", "dev", "-H", "127.0.0.1", "-p", String(port)],
    { cwd: root, env, windowsHide: true, detached: !windows, stdio: ["ignore", "pipe", "pipe"] });
  for (const stream of [server.stdout, server.stderr]) stream.on("data", chunk => { logs = (logs + chunk).slice(-6000); });
  const deadline = Date.now() + 60_000;
  while (!logs.includes("Ready in")) {
    if (server.exitCode !== null || Date.now() > deadline) throw Error("Dev server did not start");
    await delay(100);
  }
  browser = await puppeteer.launch({ executablePath: chrome, headless: true, userDataDir: path.join(home, "browser"),
    args: ["--disable-background-networking", "--disable-sync", "--no-first-run"] });
  page = await browser.newPage();
  page.setDefaultTimeout(35_000);
  await page.setViewport({ width: 1340, height: 940 });
  const errors = [];
  page.on("pageerror", e => errors.push(e.message));
  await page.setRequestInterception(true);
  page.on("request", r => {
    const url = new URL(r.url());
    if (url.origin !== origin && !["data:", "blob:"].includes(url.protocol)) return r.abort();
    if (url.pathname.startsWith("/api/chat") && r.method() === "POST") { errors.push("Unexpected model request"); return r.abort(); }
    return r.continue();
  });
  const goto = route => page.goto(origin + route, { waitUntil: "domcontentloaded", timeout: 120_000 });
  const wait = text => page.waitForFunction(t => document.querySelector(".lh-foundations")?.innerText.includes(t), {}, text);
  const click = async text => {
    await wait(text);
    await page.evaluate(t => {
      const b = [...document.querySelectorAll(".lh-foundations button")].find(b => b.textContent.includes(t) && !b.disabled);
      if (!b) throw Error("Missing button " + t);
      b.click();
    }, text);
  };
  await goto("/");
  const plugin = await page.evaluate(async () => {
    const response = await fetch("/api/plugins/foundations", {
      method: "PUT", headers: { "Content-Type": "application/json" }, body: JSON.stringify({ enabled: true }),
    });
    if (!response.ok) throw Error(await response.text());
    return (await response.json()).plugins.find(p => p.id === "foundations");
  });
  assert.equal(plugin.status, "active", JSON.stringify(plugin));
  await goto("/plugins/foundations/today");
  await wait("开始今日学习");
  assert.doesNotMatch(await page.$eval(".fd-hero", node => node.textContent), /log 与 ln|对数/);
  await click("选择练习主题");
  await wait("数学基础");
  await click("今日计划");
  assert.equal(fs.existsSync(file), false);
  if (process.env.FOUNDATIONS_SCREENSHOT) await page.screenshot({ path: process.env.FOUNDATIONS_SCREENSHOT });
  await click("开始今日学习");
  await page.waitForSelector(".fd-drill .fd-input");
  await page.waitForSelector(".fd-question .katex");
  await click("看提示");
  await page.type(".fd-drill .fd-input", "999999");
  await click("提交答案");
  await wait("需要巩固");
  await page.waitForSelector(".fd-key .katex");
  const saved = JSON.parse(fs.readFileSync(file, "utf8").trim());
  assert.equal(saved.hinted, true);
  assert.equal(saved.correct, false);
  assert.equal(saved.skillId, "arithmetic");
  await click("加练一道变式");
  await page.waitForSelector(".fd-question .katex");
  assert.ok(!saved.prompt.includes("$"));
  assert.notEqual(await page.$eval(".fd-question", node => node.getAttribute("aria-label")), saved.prompt);
  await page.reload({ waitUntil: "domcontentloaded" });
  await wait("继续今日学习");
  await click("继续今日学习");
  await wait("方程与代数化简");
  await click("暂停学习");
  await click("复习与错题");
  await wait("10 分钟");
  await page.click(".fd-mistake summary");
  await page.waitForSelector(".fd-mistake .fd-question .katex");
  await click("实验室");
  await page.waitForSelector(".fd-lab-cells");
  await click("学习路线");
  await click("积分与累积");
  await page.waitForSelector(".fd-example .katex-display .katex");
  if (process.env.FOUNDATIONS_MATH_SCREENSHOT) {
    await page.evaluate(() => document.fonts.ready);
    await page.screenshot({ path: process.env.FOUNDATIONS_MATH_SCREENSHOT });
  }
  await click("开始练习 · 5 题");
  await page.waitForSelector(".fd-question .katex-display .katex");
  assert.ok(await page.$(".fd-question .mop"));
  await click("学习路线");
  await click("矩阵乘法与转置");
  await click("开始练习 · 5 题");
  await page.waitForSelector(".fd-question .katex .mtable");
  await page.setViewport({ width: 390, height: 800 });
  assert.ok(await page.$eval(".lh-foundations", e => e.scrollWidth <= e.clientWidth + 1));
  await page.setViewport({ width: 1340, height: 940 });
  await click("学习路线");
  await click("指针与间接访问");
  await click("开始练习 · 5 题");
  await wait("**q");
  assert.equal(await page.$(".fd-question .katex"), null);
  await click("学习路线");
  await click("分数与比例");
  await click("辨析概念");
  await page.waitForSelector(".fd-choice .katex .mfrac");
  assert.equal(await page.$$eval(".fd-choice input", els => els.every(e => e.value.includes("/") && !e.value.includes("$"))), true);
  await click("学习路线");
  await click("自然对数");
  await click("辨析概念");
  await page.waitForSelector(".fd-choice");
  await page.click(".fd-choice");
  await click("提交答案");
  await wait("正确答案");
  await click("今日计划");
  await click("调整");
  await page.$eval("input[type=number]", input => { input.value = "75"; });
  await click("保存计划");
  await wait("75 分钟");
  // A manual card created in the native library appears in the same flow.
  await page.evaluate(async () => {
    const send = async (path, method, payload) => {
      const response = await fetch("/api/plugins/flashcards" + path, {
        method, headers: { "Content-Type": "application/json" }, body: JSON.stringify(payload),
      });
      if (!response.ok) throw Error(await response.text());
      return (await response.json()).result;
    };
    await send("", "PUT", { enabled: true });
    const call = (operation, input) => send("/call", "POST", { operation, input });
    const { decks } = await call("create-deck", { name: "测试" });
    await call("create-card", { deckId: decks.at(-1).id, name: "测试卡片", question: "化简 $\\frac{6}{9}$。", answer: "$$\n\\frac{2}{3}\n$$", requestId: "test-manual-1" });
  });
  await goto("/");
  const sidebar = '[data-testid="sidebar-actions"] button';
  await page.waitForFunction(s => [...document.querySelectorAll(s)].some(b => b.textContent.includes("开始今日学习")), {}, sidebar);
  await page.evaluate(s => [...document.querySelectorAll(s)].find(b => b.textContent.includes("开始今日学习")).click(), sidebar);
  await wait("化简");
  await page.waitForSelector(".fd-question .katex .mfrac");
  assert.equal(await page.$(".lh-foundations .fd-example"), null);
  await click("显示答案");
  await wait("记得");
  await page.waitForSelector(".fd-example .katex-display .mfrac");
  assert.equal(await page.$(".lh-foundations .katex-error"), null);
  await click("记得");
  await wait("方程与代数化简");
  await click("暂时不会");
  await wait("需要巩固");
  await click("加练一道变式");
  await click("暂时不会");
  await wait("需要巩固");
  await click("请 AI 讲解");
  await page.waitForFunction(() => {
    const el = document.querySelector("[data-attachment-composer] [data-file-path-input]");
    return (el?.value ?? el?.textContent)?.includes("【基础训练 · algebra】");
  });
  assert.ok(!page.url().includes("algebra"));
  await goto("/plugins/foundations/today");
  await wait("继续今日学习");
  assert.match(await page.$eval(".fd-summary", node => node.textContent), /1卡片评分/);
  assert.equal(fs.readFileSync(file, "utf8").trim().split("\n").length, 4);
  await click("继续今日学习");
  await wait("方程两边同时除以");
  await click("显示答案");
  await wait("除数不为零");
  await click("忘记");
  await wait("指数与根式");
  await click("暂停学习");
  assert.match(await page.$eval(".fd-summary", node => node.textContent), /2卡片评分/);
  assert.equal(fs.readFileSync(file, "utf8").trim().split("\n").length, 4);
  if (process.env.FOUNDATIONS_SESSION_SCREENSHOT) await page.screenshot({ path: process.env.FOUNDATIONS_SESSION_SCREENSHOT });
  await page.setViewport({ width: 412, height: 820, isMobile: true });
  await wait("今日安排");
  assert.ok(await page.$eval(".lh-foundations", element => element.scrollWidth <= element.clientWidth + 1));
  assert.deepEqual(errors, []);
  console.log("Foundations browser check passed: daily study, formatted math, code, history, cards, draft, lab, narrow view.");
} catch (error) {
  console.error(logs);
  if (page && !page.isClosed()) console.error((await page.evaluate(() => document.body.innerText)).slice(-1400));
  throw error;
} finally {
  await browser?.close();
  if (server?.pid && server.exitCode === null) {
    if (windows) spawnSync("taskkill", ["/pid", String(server.pid), "/t", "/f"], { windowsHide: true });
    else await stopOwnedSmokeServer(server);
  }
  fs.rmSync(home, { force: true, recursive: true, maxRetries: 4, retryDelay: 250 });
}
