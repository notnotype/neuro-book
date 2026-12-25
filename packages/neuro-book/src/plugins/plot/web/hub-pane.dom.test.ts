/** 因果景的页签里开着的窗口（docs/specs/plot/causal-net.md 的“因果景的四个页签”）：换页签就收起，填了一半的回来还在。 */
import {mount} from "@vue/test-utils";
import {computed, nextTick, ref} from "vue";
import {afterEach, expect, it} from "vitest";

import {waitUntil} from "@notnotype/neuro-book-test-support/wait";

import {provideText, testTextPort} from "nbook/shared/testing/text-port";

import ForeshadowCreateWindow from "./components/ForeshadowCreateWindow.vue";
import {HUB_TAB_KEY} from "./hub-pane";
import type {CausalHubTab} from "./pages";
import {plotCatalogs} from "./text";

const port = testTextPort("zh-CN", {"nbook.plot": plotCatalogs});
let unmount = (): void => undefined;
afterEach(() => unmount());

const nameInput = (): HTMLInputElement | null => document.body.querySelector<HTMLElement>("[data-ledger-create-dialog]")?.querySelector("input") ?? null;

function open(hosted: boolean) {
    const tab = ref<CausalHubTab>("ledger");
    const text = provideText(port);
    const wrapper = mount(ForeshadowCreateWindow, {
        props: {"open": true, "total": 3, "suggested": 1, "later": false, "submit": async () => null, "onUpdate:open": (value: boolean) => void wrapper.setProps({open: value})},
        global: {provide: hosted ? {...text, [HUB_TAB_KEY as symbol]: computed(() => tab.value)} : text},
        attachTo: document.body,
    });
    unmount = () => wrapper.unmount();
    return {wrapper, tab};
}

it("没填过：换页签就关掉，回来不再冒出来", async () => {
    const {wrapper, tab} = open(true);
    await waitUntil("窗口打开", () => nameInput() !== null);
    tab.value = "secrets";
    await waitUntil("窗口收起", () => nameInput() === null);
    expect(wrapper.emitted("update:open")).toEqual([[false]]);
    tab.value = "ledger";
    await nextTick();
    expect(nameInput()).toBeNull();
});

it("填了一半：换页签收起、不当作放弃，回来字还在；不在枢纽里时照常开着", async () => {
    const {wrapper, tab} = open(true);
    await waitUntil("窗口打开", () => nameInput() !== null);
    nameInput()!.value = "旧船票";
    nameInput()!.dispatchEvent(new Event("input", {bubbles: true}));
    await nextTick();
    tab.value = "goals";
    await waitUntil("窗口收起", () => nameInput() === null);
    expect(wrapper.emitted("update:open")).toBeUndefined();
    tab.value = "ledger";
    await waitUntil("窗口回来", () => nameInput()?.value === "旧船票");
    wrapper.unmount();

    open(false);
    await waitUntil("单独一页里开着", () => nameInput() !== null);
});
