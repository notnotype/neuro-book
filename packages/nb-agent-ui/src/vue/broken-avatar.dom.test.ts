import {mount} from "@vue/test-utils";
import {afterEach, describe, expect, it} from "vitest";
import {defineComponent, h, nextTick, ref} from "vue";

import {useBrokenAvatar, useBrokenAvatars} from "./broken-avatar";

/** 挂一个只有 `<img>` 的单头像组件；`address` 是它此刻的地址，没有可用地址时画一个占位。 */
function mountOne(address: ReturnType<typeof ref<string | null>>) {
    return mount(defineComponent({
        setup() {
            const avatar = useBrokenAvatar(() => address.value);
            return () => (avatar.src.value === null ? h("span", {"data-fallback": ""}) : h("img", {src: avatar.src.value, onError: avatar.onError}));
        },
    }), {attachTo: document.body});
}

const fail = (view: ReturnType<typeof mountOne>) => view.get("img").element.dispatchEvent(new Event("error"));

describe("头像读不出来时退回（验收 61）", () => {
    afterEach(() => { document.body.innerHTML = ""; });

    it("出错后退回占位，地址换了重新取，换回出错的那个地址也重新取", async () => {
        const address = ref<string | null>("/a.webp");
        const view = mountOne(address);
        fail(view);
        await nextTick();
        expect(view.find("img").exists()).toBe(false);
        expect(view.find("[data-fallback]").exists()).toBe(true);
        address.value = "/b.webp";
        await nextTick();
        expect(view.get("img").attributes("src")).toBe("/b.webp");
        address.value = "/a.webp";
        await nextTick();
        expect(view.get("img").attributes("src")).toBe("/a.webp");
        view.unmount();
    });

    it("出错事件晚于地址换掉才到：事件里的地址不是此刻的地址，不记", async () => {
        const address = ref<string | null>("/b.webp");
        let avatar!: ReturnType<typeof useBrokenAvatar>;
        const view = mount(defineComponent({setup() { avatar = useBrokenAvatar(() => address.value); return () => h("i"); }}));
        const errorOf = (src: string): Event => {
            // 一个写着给定地址的 `<img>`：旧地址的加载在地址换成 b 之后才报错时，事件里就是旧地址。
            const image = document.createElement("img");
            image.setAttribute("src", src);
            const event = new Event("error");
            Object.defineProperty(event, "target", {value: image});
            return event;
        };
        avatar.onError(errorOf("/a.webp"));
        expect(avatar.src.value).toBe("/b.webp");
        // 旧地址的失败没被记下：之后换回 a，照样重新取。
        address.value = "/a.webp";
        await nextTick();
        expect(avatar.src.value).toBe("/a.webp");
        address.value = "/b.webp";
        await nextTick();
        avatar.onError(errorOf("/b.webp"));
        expect(avatar.src.value).toBeNull();
        view.unmount();
    });

    it("没有地址时不画图；多个头像各记各的", async () => {
        const sources = ref<Array<[string, string | undefined]>>([["x", "/x.webp"], ["y", "/y.webp"], ["z", undefined]]);
        const view = mount(defineComponent({
            setup() {
                const avatars = useBrokenAvatars(() => sources.value);
                return () => h("div", sources.value.map(([key, src]) => {
                    const usable = avatars.usable(key, src);
                    return usable === null ? h("span", {"data-fallback": key}) : h("img", {"data-key": key, src: usable, onError: (event: Event) => avatars.onError(key, event)});
                }));
            },
        }), {attachTo: document.body});
        view.get('img[data-key="x"]').element.dispatchEvent(new Event("error"));
        await nextTick();
        expect(view.findAll("[data-fallback]").map((node) => node.attributes("data-fallback"))).toEqual(["x", "z"]);
        expect(view.get('img[data-key="y"]').attributes("src")).toBe("/y.webp");
        view.unmount();
    });
});
