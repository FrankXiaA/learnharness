import { isSessionKindId, randomHex, type ChatKind } from "@/src/core";

// Only the most recent navigation in this window can seed an empty composer.
// The URL carries a nonce, never the lesson or learner's history. This is
// separate from opening-prompt, whose entries represent an explicit Send.
let pending: { id: string; mode: ChatKind; text: string; signal: AbortSignal } | undefined;

export function pluginDraftPath(mode: ChatKind, text: string, signal: AbortSignal): string {
	if (!isSessionKindId(mode) || typeof text !== "string") throw new Error("Invalid session draft");
	const id = randomHex(16);
	pending = { id, mode, text, signal };
	const query = new URLSearchParams(mode === "teach" || mode === "practice" ? { mode } : { kind: mode });
	query.set("draft", id);
	return `/chat/new?${query}`;
}

export function takePluginDraft(id: string, mode: ChatKind): string | undefined {
	if (pending?.id !== id || pending.mode !== mode) return;
	const draft = pending;
	pending = undefined;
	if (!draft.signal.aborted) return draft.text;
}
