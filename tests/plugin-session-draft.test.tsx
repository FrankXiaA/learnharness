import assert from "node:assert/strict";
import { test } from "node:test";
import React from "react";
import { NewSession } from "../components/new-session.tsx";
import { PluginFrontendManager } from "../components/plugin-manager.ts";
import { pluginDraftPath, takePluginDraft } from "../components/plugin-session-draft.ts";
import type { PluginFrontendContext } from "../src/core/index.ts";
import { mountPluginChrome, pluginInfo } from "./helpers/plugin-chrome.tsx";

test("plugin navigation passes only a one-use reference to a draft of the intended kind", async () => {
	let app!: PluginFrontendContext["app"];
	const paths: string[] = [];
	const manager = new PluginFrontendManager({
		navigate: path => { paths.push(path); },
		pathname: () => "/plugins/fixture/overview",
		importModule: async () => ({ activate(context) { app = context.app; } }),
		fetch: async () => { throw new Error("draft navigation must not make a request"); },
	});
	manager.reconcile([pluginInfo()]);
	await new Promise(resolve => setImmediate(resolve));
	const text = "题目 #123? private=true";
	app.openDraft!("fixture:tutor", text);
	assert.match(paths[0]!, /^\/chat\/new\?kind=fixture%3Atutor&draft=[a-f0-9]{32}$/);
	const id = new URL(paths[0]!, "http://fixture").searchParams.get("draft")!;
	assert.equal(takePluginDraft(id, "practice"), undefined);
	assert.equal(takePluginDraft(id, "fixture:tutor"), text);
	assert.equal(takePluginDraft(id, "fixture:tutor"), undefined);
	assert.throws(() => app.openDraft!("x:y&mode=practice", text), /Invalid session draft/);
	app.openDraft!("practice", text);
	assert.match(paths[1]!, /^\/chat\/new\?mode=practice&draft=[a-f0-9]{32}$/);
	manager.dispose();
	assert.equal(takePluginDraft(new URL(paths[1]!, "http://fixture").searchParams.get("draft")!, "practice"), undefined);
	app.openDraft!("practice", text);
	assert.equal(paths.length, 2);
});

test("plugin draft populates the real composer once without creating or sending a chat", async () => {
	const path = pluginDraftPath("practice", "一个问题", new AbortController().signal);
	const draftId = new URL(path, "http://fixture").searchParams.get("draft")!;
	const destination = <NewSession initialConfigured mode="practice" draftId={draftId} />;
	const writes: string[] = [];
	const globals = { React, ResizeObserver: class { observe() {} unobserve() {} disconnect() {} } };
	const saved = Object.keys(globals).map(key => [key, Object.getOwnPropertyDescriptor(globalThis, key)] as const);
	Object.assign(globalThis, globals);
	let fixture: Awaited<ReturnType<typeof mountPluginChrome>> | undefined;
	try {
		fixture = await mountPluginChrome({ activate() {} }, destination, {
			strictMode: true, pathname: "/chat/new",
			prepareDom(dom) {
				Object.defineProperty(dom.window, "location", { configurable: true, value: new URL(path, "http://fixture") });
				Object.defineProperty(dom.window.HTMLElement.prototype, "getAnimations", { configurable: true, value: () => [] });
			},
			fetch: async (input, init) => {
				if (init?.method === "POST") writes.push(String(input));
				return new Response(null, { status: 404 });
			},
		});
		const field = () => fixture!.document.querySelector("[data-attachment-composer] [data-file-path-input]")!;
		assert.equal(field().textContent, "一个问题");
		assert.equal(field().closest("form")!.querySelector("button[type=submit]")!.hasAttribute("disabled"), false);
		await fixture.render(null);
		await fixture.render(destination);
		assert.equal(field().textContent, "");
		assert.deepEqual(writes, []);
	} finally {
		await fixture?.close();
		for (const [key, descriptor] of saved) {
			if (descriptor) Object.defineProperty(globalThis, key, descriptor);
			else Reflect.deleteProperty(globalThis, key);
		}
	}
});
