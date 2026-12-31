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
  const workChecks = [];
  const workFeedback = {
    source: "luna", degree: "partial",
    reason: "你已经找到了总量，还没确定比较的基准。",
    tip: "想想把整个文件看作一份时，哪个量应该放在分母。",
  };
  page.on("pageerror", e => errors.push(e.message));
  await page.setRequestInterception(true);
  page.on("request", r => {
    const url = new URL(r.url());
    if (url.origin !== origin && !["data:", "blob:"].includes(url.protocol)) return r.abort();
    if (url.pathname.startsWith("/api/chat") && r.method() === "POST") { errors.push("Unexpected model request"); return r.abort(); }
    if (url.pathname === "/api/plugins/foundations/call" && r.method() === "POST") {
      const { operation, input } = JSON.parse(r.postData());
      if (operation === "configure" && input.luna) { errors.push("Unexpected automatic diagnosis"); return r.abort(); }
      // Only the on-demand feedback is synthetic. All answer writes use the real host.
      if (operation === "check-work") {
        workChecks.push(input);
        return r.respond({ status: 200, contentType: "application/json", body: JSON.stringify({ result: workFeedback }) });
      }
    }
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

  // A learner can ask about work in progress while automatic diagnosis is off.
  await page.setViewport({ width: 1340, height: 940, isMobile: false });
  await wait("今日安排");
  const beforeWork = fs.readFileSync(file, "utf8");
  const automatic = await page.evaluate(async () => {
    const response = await fetch("/api/plugins/foundations/call", {
      method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify({ operation: "snapshot" }),
    });
    return !!(await response.json()).result.profile.luna;
  });
  assert.equal(automatic, false);
  await click("调整");
  await page.waitForSelector(".fd-luna-toggle");
  assert.equal(await page.$eval(".fd-luna-toggle", el => (el.matches("input") ? el : el.querySelector("input")).checked), false);
  await click("取消");
  await click("学习路线");
  await click("分数与比例");
  await click("挑战变式");
  await page.waitForSelector(".fd-work summary");
  assert.match(await page.$eval(".fd-work summary", el => el.textContent), /写下思路/);
  const prompt = await page.$eval(".fd-question", el => el.getAttribute("aria-label"));
  const [, done, remaining] = prompt.match(/已下载 (\d+) MB，还剩 (\d+) MB/);
  const answerField = ".fd-answers input.fd-input";
  await page.type(answerField, done + "/");
  await page.click(".fd-work summary");
  const work = "我把已下载的和剩下的加起来了，还不确定接下来谁除以谁。";
  await page.type(".fd-work textarea", work);
  assert.equal(workChecks.length, 0);
  await click("帮我看思路");
  await wait(workFeedback.reason);
  await wait(workFeedback.tip);
  assert.equal(workChecks.length, 1);
  assert.equal(workChecks[0].work, work);
  assert.equal(await page.$(".fd-drill .fd-key"), null);
  assert.equal(await page.$eval(".fd-question", el => el.getAttribute("aria-label")), prompt);
  assert.equal(await page.$eval(answerField, el => el.value), done + "/");
  assert.equal(fs.readFileSync(file, "utf8"), beforeWork);
  const total = Number(done) + Number(remaining);
  await page.type(answerField, String(total));
  await click("提交答案");
  await page.waitForSelector(".fd-drill .fd-key");
  const checked = JSON.parse(fs.readFileSync(file, "utf8").slice(beforeWork.length).trim());
  assert.equal(checked.input, done + "/" + total);
  assert.equal(checked.correct, true);
  assert.equal(checked.hinted, true);
  assert.equal(checked.work, work);

  // An exact tenfold mismatch must select a place-value check even offline.
  await click("结束本轮");
  await click("分数与比例");
  await click("挑战变式");
  const nextPrompt = await page.$eval(".fd-question", el => el.getAttribute("aria-label"));
  const [, downloaded, left] = nextPrompt.match(/已下载 (\d+) MB，还剩 (\d+) MB/);
  await page.type(answerField, (10 * Number(downloaded)) + "/" + (Number(downloaded) + Number(left)));
  await click("提交答案");
  await wait("正确值的 10 倍");
  await click("今日计划");
  await click("继续今日学习");
  await wait("针对性巩固");
  await wait("小数位值与数量级");
  await page.waitForSelector(".fd-drill .fd-answers input.fd-input");

  // Read the same saved evidence from the native graph and the study view.
  // The disposable host has no extracted propositions, but the skill map works.
  const beforeGraph = fs.readFileSync(file, "utf8");
  await goto("/");
  const graphAction = '[data-testid="plugin-graph-actions"] button[aria-label="学习图谱"]';
  const graphPanel = '[data-right-panel-entry] .fd-study-graph';
  await page.waitForSelector(graphAction, { visible: true });
  await page.click(graphAction);
  await page.waitForSelector(graphPanel + " .fd-map-center", { visible: true });
  assert.match(await page.$eval(graphPanel, node => node.textContent), /原生图谱暂无命题/);
  await page.select(graphPanel + " select", "algebra");
  assert.equal(await page.$eval(graphPanel + " .fd-map-center h2", el => el.textContent), "方程与代数化简");
  await page.click(graphPanel + " .fd-map-branch:first-child .fd-map-link");
  assert.equal(await page.$eval(graphPanel + " select", el => el.value), "arithmetic");
  assert.deepEqual(await page.$$eval(graphPanel + " .fd-graph-stats strong", items =>
    items.map(el => Number(el.textContent))), [3, 0, 2, 2]);
  assert.ok(!(await page.$eval(graphPanel, node => node.textContent)).includes(work));

  await page.setViewport({ width: 390, height: 800 });
  await goto("/plugins/foundations/today");
  await click("学习图谱");
  const graphDialog = "[data-plugin-ui-dialog] .fd-study-graph";
  await page.waitForSelector(graphDialog + " .fd-map-center", { visible: true });
  assert.ok(await page.$eval(graphDialog, node => node.scrollWidth <= node.clientWidth + 1));
  await page.click('[data-plugin-ui-dialog] button[aria-label="Close dialog"]');
  await page.waitForSelector(graphDialog, { hidden: true });
  await page.setViewport({ width: 1340, height: 940 });
  await click("学习图谱");
  await page.waitForSelector(graphPanel + " .fd-map-center", { visible: true });
  assert.equal(fs.readFileSync(file, "utf8"), beforeGraph);
  assert.deepEqual(errors, []);
  console.log("Foundations browser check passed: daily study, formatted math, code, history, cards, draft, lab, graph, narrow view.");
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
