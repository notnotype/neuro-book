/** 历法草稿的撤销与重做（docs/specs/plot/timeline-worldlines-ui.md 输出 21）。 */

import {describe, expect, it} from "bun:test";
import {nextTick, ref} from "vue";

import {useDraftHistory} from "./draft-history";

describe("撤销与重做", () => {
    it("一次改动一步，连着打字算一步；撤销以后又改，重做就没有了", async () => {
        let at = 0, typing = false;
        const draft = ref<{days: string} | null>({days: "36"});
        const history = useDraftHistory(draft, () => typing, () => at);
        const change = async (days: string): Promise<void> => {
            draft.value!.days = days;
            await nextTick();
        };
        await change("37");
        typing = true;
        at = 5000;
        await change("3");
        at = 5200;
        await change("30");
        history.undo();
        await nextTick();
        expect(draft.value).toEqual({days: "37"});
        history.redo();
        await nextTick();
        expect(draft.value).toEqual({days: "30"});
        history.undo();
        history.undo();
        await nextTick();
        expect([draft.value, history.canUndo.value]).toEqual([{days: "36"}, false]);
        await change("40");
        expect([history.canUndo.value, history.canRedo.value]).toEqual([true, false]);
        history.reset();
        expect(history.canUndo.value).toBe(false);
    });
});
