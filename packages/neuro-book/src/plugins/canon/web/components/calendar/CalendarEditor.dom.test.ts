/**
 * CalendarEditor（同名 .md，docs/specs/plot/timeline-worldlines-ui.md 输出 21 到 29）：一格一格改、当场看见弄坏哪几句、三项一起存、别处先改了
 * 不盖掉。配置服务是产品里那一份，各层在内存里；会弄坏什么由替身照世界服务的形状回答，真实的计算在 nb-canon 的测试里。
 */

import type {PreviewTime} from "@notnotype/nb-canon/schema";
import type {Calendar} from "@notnotype/nb-time";
import {flushPromises, mount} from "@vue/test-utils";
import {afterEach, describe, expect, it, vi} from "vitest";
import {defineComponent, h, shallowReactive} from "vue";

import {createSettingsPageScene} from "nbook/plugins/settings/web/lab/page-scene";
import type {SettingDefinition} from "nbook/shared/settings";
import {provideText, testTextPort} from "nbook/shared/testing/text-port";

import type {CanonResult} from "../../../shared/contracts";
import type {CalendarDraftSlot} from "../../../shared/reads";
import {canonSettings} from "../../../shared/settings";
import type {StoredTime, UsedDate} from "../../calendar-draft";
import type {CalendarWorld} from "../../calendar-world";
import {canonCatalogs} from "../../text";
import CalendarEditor from "./CalendarEditor.vue";

const {calendar, dayOne, fuzzyWords} = canonSettings.settings;
const STAR: Calendar = {
    version: 1, unit: "minute", hoursPerDay: 24, minutesPerHour: 60,
    months: [{id: "jin", name: "金月", days: 36}, {id: "ye", name: "夜月", days: 37}],
    eras: [{id: "xing", name: "星纪", start: 601}],
};
const LAST: UsedDate = {change: "c1", text: "录下证词", statement: {kind: "date", era: "xing", year: 21, month: "ye", day: 37, quote: "旧历书上的最后一天", basis: {kind: "author"}}};

const cleanup: Array<() => void> = [];
afterEach(() => {
    for (const dispose of cleanup.splice(0)) dispose();
    document.body.innerHTML = "";
});

async function open(values: Record<string, unknown> = {[calendar.key]: STAR}, answer?: () => Promise<CanonResult<PreviewTime>>, written: readonly UsedDate[] = [LAST]) {
    const scene = createSettingsPageScene({plugin: "nbook.canon", settings: [calendar, dayOne, fuzzyWords] as unknown as ReadonlyArray<SettingDefinition<unknown>>, strict: true, layer: "project", project: {values}, projectTitle: "雾港"});
    const preview = vi.fn(async (stored: StoredTime): Promise<PreviewTime> => {
        const days = (stored.calendar as Calendar).months.find((month) => month.id === "ye")?.days ?? 0;
        if (days >= 37) return {ok: true, lines: []};
        const problems = {items: [{kind: "time-invalid", change: "c1", statement: "s1", reason: "day-out-of-range"}], statements: {s1: {change: "c1", title: LAST.text, statement: LAST.statement}}};
        return {ok: true, lines: [{line: "main", added: problems, removed: {items: [], statements: {}}}]} as unknown as PreviewTime;
    });
    const keep: CalendarDraftSlot = shallowReactive({draft: null, asking: false});
    const world: CalendarWorld = {preview: answer ?? (async (stored) => ({ok: true, value: await preview(stored)})), dates: async () => written};
    // 经一层宿主传：test-utils 会把直接给的属性包成深的响应式对象，草稿里的 ref 就被拆开了，产品里不会
    const show = () => {
        const host = mount(defineComponent({setup: () => () => h(CalendarEditor, {settings: scene.settings, world, back: "时间轴", keep})}), {
            global: {provide: provideText(testTextPort("zh-CN", {"nbook.canon": canonCatalogs}))},
            attachTo: document.body,
        });
        let shown = true;
        const hide = (): void => {
            if (shown) host.unmount();
            shown = false;
        };
        cleanup.push(hide);
        return {editor: host.getComponent(CalendarEditor), hide};
    };
    cleanup.push(() => scene.host.dispose());
    const {editor: wrapper, hide} = show();
    await flushPromises();
    const save = () => wrapper.get<HTMLButtonElement>("[data-cal-save]");
    return {
        wrapper, scene, preview, save, keep, show, hide,
        book: () => scene.host.project!.values(),
        status: () => wrapper.get("[data-cal-status]").text(),
        days: async (month: string, value: string) => {
            if (!wrapper.find(`[data-cal-days="${month}"]`).exists()) await wrapper.get(`[data-cal-tile="${month}"]`).trigger("click");
            const holder = wrapper.get(`[data-cal-days="${month}"]`);
            await (holder.element.tagName === "INPUT" ? holder : holder.get("input")).setValue(value);
        },
        shown: () => {
            const holder = wrapper.get("[data-cal-days]").element;
            return (holder instanceof HTMLInputElement ? holder : holder.querySelector("input")!).value;
        },
        press: (selector: string) => wrapper.get(selector).trigger("click"),
        picked: () => wrapper.get("[data-cal-picked]").text(),
        ready: () => vi.waitFor(() => expect(save().element.disabled).toBe(false)),
    };
}

describe("CalendarEditor", () => {
    it("改短一个月：掉出来的日子当场标红并写原话，存之前说会弄坏几处；看过可以照样存，改回上一份也走同样的写入", async () => {
        const page = await open();
        expect(page.wrapper.find("[data-cal-out]").exists()).toBe(false);
        expect(page.save().element.disabled).toBe(true);
        await page.days("ye", "36");
        expect(page.wrapper.find("[data-cal-out]").exists()).toBe(true);
        expect(page.wrapper.get("[data-cal-out-line]").text()).toContain("旧历书上的最后一天");
        await page.ready();
        expect(page.status()).toContain("会弄坏 1 处");
        await page.wrapper.get("[data-cal-hurt]").trigger("click");
        expect(page.wrapper.get("[data-cal-hurts]").text()).toContain("夜月在这一年只有 36 天");
        expect(page.save().text()).toBe("照样保存");
        await page.save().trigger("click");
        await flushPromises();
        expect(page.book()).toMatchObject({[calendar.key]: {months: [{days: 36}, {id: "ye", days: 36}]}});
        const [undo] = page.wrapper.emitted("saved")![0] as [() => Promise<string | null>];
        expect(await undo()).toBeNull();
        expect(page.book()).toEqual({[calendar.key]: STAR});
    });

    it("不合法就存不了，也不去算影响；错写在那一格下面", async () => {
        const page = await open();
        await page.days("jin", "0");
        expect(page.wrapper.get('[data-cal-month="jin"]').text()).toContain("要是 1 以上的整数");
        expect(page.status()).toContain("1 处要改");
        expect(page.save().element.disabled).toBe(true);
        expect(page.preview).not.toHaveBeenCalled();
    });

    it("别处先改了：没动过就跟着换；动过的留着草稿、不让存，选照我改的存才盖过去", async () => {
        const page = await open();
        const outside = {...STAR, months: [STAR.months[0]!, {id: "ye", name: "夜月", days: 40}]};
        await page.scene.settings.update(calendar as never, outside as never, {layer: "project"});
        await flushPromises();
        const value = () => page.wrapper.get('[data-cal-days="ye"]');
        await vi.waitFor(() => expect((value().element as HTMLInputElement).value ?? value().get("input").element.value).toBe("40"));
        await page.days("ye", "38");
        await page.ready();
        await page.scene.settings.update(calendar as never, STAR as never, {layer: "project"});
        await flushPromises();
        expect(page.status()).toContain("别处刚改过历法");
        expect(page.save().element.disabled).toBe(true);
        await page.wrapper.get("[data-cal-rebase]").trigger("click");
        await page.ready();
        await page.save().trigger("click");
        await flushPromises();
        expect(page.book()).toMatchObject({[calendar.key]: {months: [{}, {days: 38}]}});
    });

    it("存着的历法不像样：打开就是源文字，改好以前换不到表单；没存就返回会先问", async () => {
        const page = await open({[calendar.key]: {months: "十二个"}});
        expect(page.wrapper.find("textarea[data-story-time-source]").exists()).toBe(true);
        expect(page.wrapper.find("[data-cal-month]").exists()).toBe(false);
        await page.wrapper.get("textarea").setValue(JSON.stringify({calendar: STAR}));
        await page.wrapper.get("[data-cal-back]").trigger("click");
        expect(page.wrapper.emitted("close")).toBeUndefined();
        await page.wrapper.get("[data-cal-discard]").trigger("click");
        expect(page.wrapper.emitted("close")).toHaveLength(1);
    });

    it("没存就卸载：再打开草稿还在、接着能存；存好或丢掉以后不留", async () => {
        const page = await open();
        expect(page.keep.draft).toBeNull();
        await page.days("ye", "38");
        expect(page.keep.draft).not.toBeNull();
        page.hide();

        const {editor: again} = page.show();
        await flushPromises();
        const value = () => again.get('[data-cal-days="ye"]').element;
        expect(value() instanceof HTMLInputElement ? (value() as HTMLInputElement).value : value().querySelector("input")!.value).toBe("38");
        const save = () => again.get<HTMLButtonElement>("[data-cal-save]");
        await vi.waitFor(() => expect(save().element.disabled).toBe(false));
        await save().trigger("click");
        await flushPromises();
        expect(page.book()).toMatchObject({[calendar.key]: {months: [{}, {days: 38}]}});
        expect(page.keep.draft).toBeNull();
    });

    it("要离开窗口时：有没存的就问接着改还是丢掉，丢掉以后草稿不留", async () => {
        const page = await open();
        await page.days("ye", "38");
        page.keep.asking = true;
        await flushPromises();
        expect(page.keep.asking).toBe(false);
        expect(page.status()).toContain("改了的还没存");
        await page.wrapper.get("[data-cal-discard]").trigger("click");
        expect(page.keep.draft).toBeNull();
    });

    it("影响没算出来：说出来、不让存，再算一次算出来才能存", async () => {
        let broken = true;
        const page = await open(undefined, async () => (broken ? {ok: false, failure: {code: "unavailable"}} as never : {ok: true, value: {ok: true, lines: []} as never}));
        await page.days("ye", "38");
        await vi.waitFor(() => expect(page.wrapper.find("[data-cal-unknown]").exists()).toBe(true));
        expect(page.save().element.disabled).toBe(true);
        broken = false;
        await page.wrapper.get("[data-cal-retry]").trigger("click");
        await page.ready();
        expect(page.status()).toContain("不影响写着的时间");
    });

    it("月末加一天、减一天：能一直按下去；撤销退回原样，重做再来一遍", async () => {
        const page = await open();
        await page.press('[data-cal-tile="jin"]');
        for (let times = 0; times < 3; times += 1) await page.press("[data-cal-grow]");
        expect(page.shown()).toBe("39");
        await page.press("[data-cal-trim]");
        expect(page.shown()).toBe("38");
        for (let times = 0; times < 4; times += 1) await page.press("[data-cal-undo]");
        expect([page.shown(), page.status()]).toEqual(["36", "没有改动"]);
        expect(page.wrapper.get<HTMLButtonElement>("[data-cal-undo]").element.disabled).toBe(true);
        await page.press("[data-cal-redo]");
        expect(page.shown()).toBe("37");
    });

    it("掉出去的日子：留在月末之后，一键扩回去就不再受影响", async () => {
        const page = await open();
        await page.days("ye", "30");
        expect(page.wrapper.get("[data-cal-out]").attributes("data-cal-day")).toBe("37");
        await page.press("[data-cal-fit]");
        expect(page.shown()).toBe("37");
        expect(page.wrapper.find("[data-cal-out]").exists()).toBe(false);
        expect(page.status()).toBe("没有改动");
    });

    it("点一天设成第 1 天，再按第几天跳过去；跨月跨年都翻到那一页", async () => {
        const page = await open();
        await page.press('[data-cal-tile="jin"]');
        await page.press('[data-cal-day="26"]');
        await page.press("[data-cal-make-day-one]");
        expect(page.wrapper.findAll("[data-cal-seal]")).toHaveLength(1);
        await page.press('[data-cal-go-to="42"]');
        expect(page.picked()).toContain("夜月 31 日");
        await page.press("[data-cal-go-ten]");
        expect(page.picked()).toMatch(/22 年 金月 4 日.*第 52 天/u);
        await page.press("[data-cal-home]");
        expect(page.picked()).toContain("金月 26 日");
        await page.ready();
        await page.press("[data-cal-save]");
        await flushPromises();
        expect(page.book()).toMatchObject({[dayOne.key]: {era: "xing", year: 21, month: "jin", day: 26}});
    });

    it("年历：就地增减天数、加一个月；点一个月回到月历看那个月", async () => {
        const page = await open();
        await page.press('[data-testid="cal-year"]');
        expect(page.wrapper.findAll("[data-cal-mini]")).toHaveLength(2);
        await page.press('[data-cal-more="jin"]');
        await page.press("[data-cal-add-mini]");
        expect(page.wrapper.findAll("[data-cal-mini]")).toHaveLength(3);
        await page.press('[data-cal-open="jin"]');
        expect(page.wrapper.get("[data-cal-month]").attributes("data-cal-month")).toBe("jin");
        expect(page.shown()).toBe("37");
    });

    it("源文字与月历是同一份：在那边改的带回来，写坏时换不回去", async () => {
        const page = await open();
        await page.days("jin", "20");
        await page.press('[data-testid="cal-source"]');
        const source = page.wrapper.get<HTMLTextAreaElement>("textarea");
        expect(source.element.value).toContain('"days": 20');
        const good = source.element.value.replace("金月", "朔月");
        await source.setValue("{");
        expect(page.wrapper.get<HTMLButtonElement>('[data-testid="cal-month"]').element.disabled).toBe(true);
        expect(page.save().element.disabled).toBe(true);
        await source.setValue(good);
        await page.press('[data-testid="cal-month"]');
        expect(page.wrapper.get('[data-cal-tile="jin"]').text()).toContain("朔月");
    });

    it("什么都没存过、也没写过日子：先摆出几份历法，挑一份下面就换；写过的作品打开时不摆", async () => {
        expect((await open()).wrapper.find("[data-cal-starter]").exists()).toBe(false);
        const page = await open({}, undefined, []);
        expect(page.wrapper.findAll("[data-cal-template]")).toHaveLength(4);
        await page.press('[data-cal-template="star"]');
        expect(page.wrapper.findAll("[data-cal-tile]")).toHaveLength(10);
        await page.press('[data-cal-template="dynasty"]');
        expect(page.wrapper.findAll("[data-cal-tile]")).toHaveLength(12);
        await page.ready();
        await page.press("[data-cal-save]");
        await flushPromises();
        expect(page.book()).toHaveProperty([calendar.key]);
        await vi.waitFor(() => expect(page.wrapper.find("[data-cal-starter]").exists()).toBe(false));
    });

    it("右边几张卡平时收着只写现状；里面有错时自己打开，底下一点就到出错的地方", async () => {
        const page = await open();
        const fold = () => page.wrapper.get('[data-cal-fold="eras"]');
        expect(fold().text()).toContain("星纪");
        expect(fold().attributes("aria-expanded")).toBe("false");
        await fold().trigger("click");
        await page.wrapper.get(".cal-era-row input").setValue("");
        await fold().trigger("click");
        await page.press("[data-cal-see-problem]");
        await vi.waitFor(() => expect(fold().attributes("aria-expanded")).toBe("true"));
    });
});
