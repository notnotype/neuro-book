/**
 * 选中块的滑动与换内容的淡入（`motion.ts`）：从哪里起、半路再触发从哪里接、减弱动效时留下什么。happy-dom 没有排版与动画，
 * 矩形由元素自己报，`animate` 换成只记参数的替身；真实的中间帧由应用的 e2e 看。
 */
import {mount} from "@vue/test-utils";
import {afterEach, describe, expect, it} from "vitest";
import {defineComponent, h, nextTick, ref} from "vue";

import {playContentEnter, useActiveSlide} from "./motion";

type Played = {readonly frames: Keyframe[]; readonly options: KeyframeAnimationOptions; canceled: boolean};

/** 给元素装上会记录的 `animate`；取消时标记，没取消的算还在放。 */
function recordAnimations(element: HTMLElement): Played[] {
    const played: Played[] = [];
    element.animate = ((frames: Keyframe[], options: KeyframeAnimationOptions) => {
        const entry: Played = {frames, options, canceled: false};
        played.push(entry);
        return {get playState() { return entry.canceled ? "idle" : "running"; }, cancel: () => { entry.canceled = true; }} as unknown as Animation;
    }) as HTMLElement["animate"];
    return played;
}

const TOKENS = {"--motion-base": "140ms", "--motion-move": "280ms", "--ease-layout": "ease-out"};
/** 令牌写成样式表、落到每个元素上：happy-dom 的子元素不继承根上的自定义属性。 */
function setTokens(tokens: Readonly<Record<string, string>>): void {
    document.querySelector("[data-tokens]")?.remove();
    const sheet = document.createElement("style");
    sheet.dataset.tokens = "";
    sheet.textContent = `* {${Object.entries(tokens).map(([name, value]) => `${name}: ${value};`).join("")}}`;
    document.head.append(sheet);
}

afterEach(() => {
    document.querySelector("[data-tokens]")?.remove();
    document.body.replaceChildren();
});

describe("playContentEnter", () => {
    function content(): HTMLElement {
        const element = document.createElement("div");
        document.body.append(element);
        return element;
    }

    it("没有方向只淡入；有方向时另从那一侧挪进来，时长取令牌", () => {
        setTokens(TOKENS);
        const element = content();
        const played = recordAnimations(element);
        playContentEnter(element);
        expect(played.map((entry) => [entry.frames, entry.options.duration])).toEqual([[[{opacity: "0"}, {opacity: 1}], 140]]);
        playContentEnter(element, {y: 1});
        expect(played.at(-1)?.frames[0]).toEqual({transform: "translate(0px, 6px)"});
        expect(played.at(-1)?.options.duration).toBe(280);
        playContentEnter(element, {y: 1, distance: 40});
        expect(played.at(-1)?.frames[0]).toEqual({transform: "translate(0px, 40px)"});
    });

    it("淡入到一半又换了内容：从此刻的透明度接着走，不闪回 0", () => {
        setTokens(TOKENS);
        const element = content();
        const played = recordAnimations(element);
        playContentEnter(element);
        element.style.opacity = "0.6";
        playContentEnter(element);
        expect(played[0]?.canceled).toBe(true);
        expect(played[1]?.frames[0]).toEqual({opacity: "0.6"});
    });

    it("减弱动效（位移时长为 0）：只剩淡入，没有位移", () => {
        setTokens({...TOKENS, "--motion-move": "0ms"});
        const element = content();
        const played = recordAnimations(element);
        playContentEnter(element, {x: -1});
        expect(played).toHaveLength(1);
        expect(played[0]?.frames).toEqual([{opacity: "0"}, {opacity: 1}]);
    });
});

describe("useActiveSlide", () => {
    /** 三项横排，每项 100 宽；选中块的矩形由它所在的项给。`offset` 模拟滑到半路的位移。 */
    function strip(options: {readonly tops?: ReadonlyArray<number>; readonly skip?: () => boolean} = {}) {
        const active = ref<string | null>("a");
        const offset = ref(0);
        const played: Played[] = [];
        const ids = ["a", "b", "c"];
        const wrapper = mount(defineComponent({
            setup() {
                const marker = (): HTMLElement | null => {
                    const element = document.querySelector<HTMLElement>("[data-marker]");
                    if (element === null) return null;
                    const index = ids.indexOf(element.dataset.marker ?? "");
                    element.getBoundingClientRect = () => new DOMRect(index * 100 + offset.value, options.tops?.[index] ?? 0, 100, 30);
                    const own = recordAnimations(element);
                    const animate = element.animate.bind(element);
                    element.animate = ((...args: Parameters<HTMLElement["animate"]>) => {
                        const animation = animate(...args);
                        played.push(...own.splice(0));
                        return animation;
                    }) as HTMLElement["animate"];
                    return element;
                };
                useActiveSlide({active, marker, sameRow: true, skip: options.skip});
                return () => h("div", ids.map((id) => h("p", {key: id}, id === active.value ? [h("i", {"data-marker": id})] : [])));
            },
        }), {attachTo: document.body});
        const select = async (id: string | null): Promise<void> => {
            active.value = id;
            await nextTick();
            await nextTick();
        };
        return {wrapper, select, offset, played};
    }

    it("换项时从旧项的位置滑到新项，时长取令牌", async () => {
        setTokens(TOKENS);
        const {wrapper, select, played} = strip();
        await select("c");
        expect(played).toHaveLength(1);
        expect(played[0]?.frames).toEqual([{transform: "translate(-200px, 0px)", width: "100px"}, {transform: "none", width: "100px"}]);
        expect(played[0]?.options.duration).toBe(280);
        wrapper.unmount();
    });

    it("第一次显示、从没有选中项变成有、减弱动效、宿主要求跳过、换到别的行：直接出现，不滑", async () => {
        setTokens(TOKENS);
        const first = strip();
        expect(first.played).toHaveLength(0);
        await first.select(null);
        await first.select("b");
        expect(first.played).toHaveLength(0);
        first.wrapper.unmount();

        const skipped = strip({skip: () => true});
        await skipped.select("b");
        expect(skipped.played).toHaveLength(0);
        skipped.wrapper.unmount();

        const wrapped = strip({tops: [0, 34, 34]});
        await wrapped.select("b");
        expect(wrapped.played).toHaveLength(0);
        await wrapped.select("c");
        expect(wrapped.played).toHaveLength(1);
        wrapped.wrapper.unmount();

        setTokens({"--motion-move": "0ms"});
        const reduced = strip();
        await reduced.select("b");
        expect(reduced.played).toHaveLength(0);
        reduced.wrapper.unmount();
    });
});
