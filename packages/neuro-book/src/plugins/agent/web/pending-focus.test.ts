/** 命令要的输入框焦点（pending-focus.ts）：画着就当场给；还没画出来时等挂上再给一次；过了时限、已经给过的不再给。 */

import {expect, test} from "bun:test";

import {createPendingFocus} from "./pending-focus";
import type {FocusHandle} from "./pending-focus";

function place() {
    const given: string[] = [];
    const handle = (name: string): FocusHandle => ({revealAndFocus: () => void given.push(name)});
    let current: FocusHandle | undefined;
    let due: (() => void) | null = null;
    const focus = createPendingFocus({
        current: () => current,
        expire: (run) => {
            due = run;
            return () => (due = null);
        },
    });
    return {focus, given, handle, draw: (next: FocusHandle | undefined) => (current = next), expire: () => due?.(), waiting: () => due !== null};
}

test("对话画着：当场给，之后换实例不再给", () => {
    const {focus, given, handle, draw, waiting} = place();
    draw(handle("画着的"));
    focus.request();
    expect(given).toEqual(["画着的"]);
    expect(waiting()).toBe(false);
    focus.mounted(handle("后来的"));
    expect(given).toEqual(["画着的"]);
});

test("还没画出来：等挂上再给，只给一次；没有揭示通道的实例不算", () => {
    const {focus, given, handle} = place();
    focus.request();
    focus.mounted({});
    expect(given).toEqual([]);
    focus.mounted(handle("消息视图"));
    focus.mounted(handle("又换了一个"));
    expect(given).toEqual(["消息视图"]);
});

test("过了时限才画出来：不抢焦点；没要过的也不给", () => {
    const {focus, given, handle, expire} = place();
    focus.mounted(handle("自己打开的"));
    focus.request();
    expire();
    focus.mounted(handle("很久以后"));
    expect(given).toEqual([]);
});
