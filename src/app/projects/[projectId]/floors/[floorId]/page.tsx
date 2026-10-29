import { EditorRoute } from "@/components/editor/editor-route";

/**
 * The editor is fully client-driven (browser-local project store), so this
 * page renders the same loading skeleton for every project/floor URL; the
 * client resolves the route params and data after mount.
 *
 * Deliberately does not touch `params`: awaiting or unwrapping them here
 * suspends prerendering, and under Next 16.4.x + cacheComponents the
 * resulting postponed (`$~`) boundary never swaps in on full document
 * loads (vercel/next.js#94170) — the editor would never mount on reload.
 */
export default function FloorEditorPage() {
  return <EditorRoute />;
}
