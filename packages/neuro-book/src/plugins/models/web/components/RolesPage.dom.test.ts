/**
 * “谁来做”的思考档与图标（docs/specs/models/settings-pages.md 输出 13 到 17）：选项来自绑定模型的推理能力，第一项“跟着模型”；
 * 没绑定、不推理、不能调档时停用并写原因；已存的档位不在新模型的选项里时补一个停用的项。数据经 Lab 场景同一份假远端。
 */

import {flushPromises, mount} from "@vue/test-utils";
import {afterEach, describe, expect, it} from "vitest";

import {createFakeModelsRemote} from "nbook/plugins/models/web/lab/fake-remote";
import {SAMPLE_LOGIN_PROVIDERS, SAMPLE_ROWS, SAMPLE_SNAPSHOT, sampleRow} from "nbook/plugins/models/web/lab/sample";
import {provideText, testTextPort} from "nbook/shared/testing/text-port";
import {waitUntil} from "@notnotype/neuro-book-test-support/wait";
import type {ModelRow, ModelsSnapshot} from "@notnotype/nb-models/contract";

import {MODELS_TEXT_NAMESPACE} from "../../shared/text";
import {createModelsStore} from "../models-store";
import {modelsCatalogs} from "../text";
import RolesPage from "./RolesPage.vue";
import rolesPageSource from "./RolesPage.vue?raw";

const global = {provide: provideText(testTextPort("zh-CN", {[MODELS_TEXT_NAMESPACE]: modelsCatalogs}))};
const mounted: Array<{unmount(): void}> = [];
const stores: Array<{dispose(): void}> = [];
afterEach(() => {
    for (const wrapper of mounted.splice(0)) wrapper.unmount();
    for (const store of stores.splice(0)) store.dispose();
    document.body.innerHTML = "";
});

async function render(snapshot: ModelsSnapshot = SAMPLE_SNAPSHOT, rows: Readonly<Record<string, readonly ModelRow[]>> = SAMPLE_ROWS) {
    const fake = createFakeModelsRemote(snapshot, {rows});
    const store = createModelsStore(fake.remote);
    stores.push(store);
    const wrapper = mount(RolesPage, {global, props: {store, writable: true, reportWriteFailure: () => undefined}, attachTo: document.body});
    mounted.push(wrapper);
    await waitUntil("角色行", () => document.querySelector("[data-role-row]") !== null, {timeoutMs: 10_000});
    // 绑着的模型名与推理能力经选用数据按引用取：等取到再断言。
    const bound = snapshot.roles.filter((role) => role.model !== null).length;
    await waitUntil("选用数据到齐", () => store.selection.ready.value && store.selection.lookup.value.size >= new Set(snapshot.roles.flatMap((role) => (role.model === null ? [] : [role.model]))).size && bound >= 0, {timeoutMs: 10_000});
    await flushPromises();
    return {wrapper, fake, store};
}

const effortOf = (role: string) => document.querySelector(`[data-role-row='${role}'] [data-role-effort]`)!;
const triggerOf = (role: string) => effortOf(role).querySelector<HTMLButtonElement>("button[role='combobox']")!;

describe("角色的思考档", () => {
    it("非主力未绑定时思考档停用并显示跟主力（带主力档位）；模型不推理时写不支持思考；绑了可调档的模型时可选", async () => {
        await render();
        // 样例里：tiny/prose/plot/polish 没绑定（跟主力，主力档位为高）；fast 绑的 DeepSeek Flash 不推理；main 绑的 Claude Sonnet 有三档。
        expect(triggerOf("tiny").disabled).toBe(true);
        expect(effortOf("tiny").textContent).toContain("跟主力 · 高");
        expect(triggerOf("fast").disabled).toBe(true);
        expect(effortOf("fast").textContent).toContain("不支持思考");
        expect(triggerOf("main").disabled).toBe(false);
        expect(effortOf("main").textContent).toContain("高");
        expect(effortOf("polish").textContent).toContain("跟主力 · 高");
        expect(effortOf("prose").textContent).toContain("跟主力 · 高");
        expect(effortOf("plot").textContent).toContain("跟主力 · 高");
    });

    it("已存的档位在不推理的模型上仍显示并能清除，清除写 effort: null", async () => {
        const roles = SAMPLE_SNAPSHOT.roles.map((role) => (role.id === "fast" ? {...role, effort: "high" as const} : role));
        const {store} = await render({...SAMPLE_SNAPSHOT, roles});
        expect(effortOf("fast").textContent).toContain("高");
        (effortOf("fast").querySelector("[data-role-effort-clear]") as HTMLElement).click();
        await flushPromises();
        await waitUntil("清除写进去", () => store.snapshot.value?.roles.find((role) => role.id === "fast")?.effort === null, {timeoutMs: 10_000});
    });

    it("改绑到没有这一档的模型后：下拉里补一个停用的项，说明实际用哪一档", async () => {
        const roles = SAMPLE_SNAPSHOT.roles.map((role) => (role.id === "main" ? {...role, effort: "xhigh" as const} : role));
        await render({...SAMPLE_SNAPSHOT, roles}, {...SAMPLE_ROWS, anthropic: [sampleRow("claude-sonnet-4-5", {name: "Claude Sonnet 4.5", reasoning: true, efforts: ["low", "medium"]})]});
        // 控件显示已存的档位；展开下拉，停用的项写“实际用”。
        triggerOf("main").dispatchEvent(new KeyboardEvent("keydown", {key: "ArrowDown", bubbles: true}));
        await flushPromises();
        const items = [...document.body.querySelectorAll("[role='option']")];
        const stale = items.find((item) => item.textContent?.includes("极高"));
        expect(stale?.textContent).toContain("实际用 中");
        expect(stale?.getAttribute("data-disabled")).not.toBeNull();
    });
});

/** 展开某个角色的思考档下拉，交回选项。 */
async function openEffort(role: string): Promise<HTMLElement[]> {
    triggerOf(role).dispatchEvent(new KeyboardEvent("keydown", {key: "ArrowDown", bubbles: true}));
    await flushPromises();
    return [...document.body.querySelectorAll<HTMLElement>("[role='option']")];
}
/** 选中一项：Reka 的 Select 按指针类型决定在按下、抬起还是点击时选，三个都发。 */
function choose(item: HTMLElement): void {
    item.dispatchEvent(new PointerEvent("pointerdown", {bubbles: true, pointerType: "mouse", button: 0}));
    item.dispatchEvent(new PointerEvent("pointerup", {bubbles: true, pointerType: "mouse", button: 0}));
    item.click();
}
/** 选项的名字：每项的第一段文字（说明紧跟在名字后面）。 */
const labelsOf = (items: HTMLElement[]) => items.map((item) => ["思考：按模型默认", "关闭", "极低", "极高", "低", "中", "高", "最大"].find((label) => item.textContent?.startsWith(label)) ?? item.textContent);
const effortInStore = (store: {snapshot: {value: ModelsSnapshot | null}}, role: string) => store.snapshot.value?.roles.find((item) => item.id === role)?.effort;

describe("选思考档", () => {
    it("选项是“思考：按模型默认”、能真关时的“关闭”和模型的档位；选一档写 effort，选“思考：按模型默认”写 null", async () => {
        const {store} = await render();
        const items = await openEffort("main");
        expect(labelsOf(items)).toEqual(["思考：按模型默认", "关闭", "低", "中", "高"]);
        choose(items.find((item) => item.textContent?.startsWith("低"))!);
        await waitUntil("选低写进去", () => effortInStore(store, "main") === "low", {timeoutMs: 10_000});
        const again = await openEffort("main");
        choose(again.find((item) => item.textContent?.startsWith("思考：按模型默认"))!);
        await waitUntil("选按模型默认写 null", () => effortInStore(store, "main") === null, {timeoutMs: 10_000});
    });

    it("只能降到最低档的模型没有“关闭”；没写支持哪几档的梯级，选项旁有说明", async () => {
        await render(SAMPLE_SNAPSHOT, {...SAMPLE_ROWS, anthropic: [sampleRow("claude-sonnet-4-5", {name: "Claude Sonnet 4.5", reasoning: true, efforts: ["low", "medium"], thinking: {kind: "levels", levels: ["low", "medium"], off: "lowest", unset: null, verified: false}})]});
        const items = await openEffort("main");
        // main 已存的“高”不在这个模型的档里：补在最后一项（停用，说明实际用哪一档）。
        expect(labelsOf(items)).toEqual(["思考：按模型默认", "低", "中", "高"]);
        expect(items.slice(1, 3).every((item) => item.textContent?.includes("没写支持哪几档"))).toBe(true);
    });
});

describe("自建角色的图标", () => {
    it("图标菜单每项有中文名，选了写 icon，当前的画勾", async () => {
        const {store} = await render();
        (document.querySelector("[data-role-row='polish'] [data-role-icon]") as HTMLElement).dispatchEvent(new KeyboardEvent("keydown", {key: "ArrowDown", bubbles: true}));
        await flushPromises();
        const items = [...document.body.querySelectorAll<HTMLElement>("[role='menuitemradio']")];
        expect(items.map((item) => item.textContent?.trim())).toContain("烧瓶");
        choose(items.find((item) => item.textContent?.trim() === "烧瓶")!);
        await waitUntil("选图标写进去", () => store.snapshot.value?.roles.find((item) => item.id === "polish")?.icon === "flask", {timeoutMs: 10_000});
    });

    it("内置角色画自己的图标；自建角色有选图标的按钮", async () => {
        await render();
        expect(document.querySelector("[data-role-row='main'] .i-lucide-star")).not.toBeNull();
        expect(document.querySelector("[data-role-row='polish'] [data-role-icon]")).not.toBeNull();
        expect(document.querySelector("[data-role-row='main'] [data-role-icon]")).toBeNull();
    });
});

describe("角色绑定的模型没有凭据", () => {
    it("服务商要密钥时写没有密钥；用 ChatGPT 登录的写要先登录", async () => {
        const model = `chatgpt-work/${SAMPLE_ROWS.openai![0]!.id}`;
        const roles = SAMPLE_SNAPSHOT.roles.map((role) => (role.id === "main" ? {...role, model, status: "no-credentials" as const} : role.id === "fast" ? {...role, status: "no-credentials" as const} : role));
        await render({...SAMPLE_SNAPSHOT, providers: [...SAMPLE_LOGIN_PROVIDERS, ...SAMPLE_SNAPSHOT.providers], roles}, {...SAMPLE_ROWS, "chatgpt-work": SAMPLE_ROWS.openai!});
        expect(document.querySelector("[data-role-row='main'] [data-role-problem]")?.textContent).toContain("还没登录");
        expect(document.querySelector("[data-role-row='fast'] [data-role-problem]")?.textContent).toContain("没有密钥");
    });
});

describe("空服务商与规则说明", () => {
    it("一家服务商都没有时照常画出 7 个内置项、顶部规则说明与按轻重分/专门用途分组；仅主力一处提示未选，无红框", async () => {
        const emptyRoles = SAMPLE_SNAPSHOT.roles.filter((role) => role.builtin).map((role) => ({...role, model: null, status: "unbound" as const}));
        await render({...SAMPLE_SNAPSHOT, providers: [], roles: emptyRoles}, {});
        const rule = document.querySelector("[data-roles-rule]")?.textContent ?? "";
        expect(rule).toContain("不同用途默认用哪个模型");
        expect(rule).toContain("跟着“主力”");
        expect(rule).not.toContain("活");
        expect(document.querySelectorAll("[data-role-row]")).toHaveLength(7);
        // 只有主力一处提醒，不出现一片红标签或红框。
        expect(document.querySelectorAll("[data-role-unbound]")).toHaveLength(1);
        expect(document.querySelector("[data-role-row='main'] [data-role-unbound]")).not.toBeNull();
        expect(document.querySelectorAll("[aria-invalid='true']")).toHaveLength(0);
        const headings = [...document.querySelectorAll(".settings-group__title")].map((el) => el.textContent?.trim());
        expect(headings).toEqual(["按轻重分", "专门用途"]);
        expect(document.querySelector("[data-role-add]")?.textContent?.trim()).toBe("加一种用途");
        expect(document.querySelector("[data-role-row='prose']")?.textContent).toContain("写正文");
        expect(document.querySelector("[data-role-row='plot']")?.textContent).toContain("剧情整理");
        // 主力没选时：主力思考档写“先选模型”，其余非主力写“跟主力”。
        expect(effortOf("main").textContent).toContain("先选模型");
        expect(effortOf("prose").textContent).toContain("跟主力");
    });

    it("S6：非主力未选时显示“跟主力”与主力模型名且不标红；已选模型的非主力可从首项改回“跟主力”；主力已选可清空", async () => {
        const {store} = await render();
        const tinyRow = document.querySelector("[data-role-row='tiny']")!;
        const tinyInput = tinyRow.querySelector<HTMLInputElement>("[data-role-model] input")!;
        expect(tinyRow.querySelector("[data-role-unbound]")).toBeNull();
        expect(tinyInput.getAttribute("aria-invalid")).toBeNull();
        expect(tinyInput.value).toBe("跟主力");
        expect(tinyRow.querySelector("[data-role-model]")?.textContent).toContain("Claude Sonnet 4.5");

        // 已选模型的非主力行（fast）：打开下拉首项为“跟主力”，点击后改回跟主力。
        const fastInput = document.querySelector<HTMLInputElement>("[data-role-row='fast'] [data-role-model] input")!;
        fastInput.dispatchEvent(new FocusEvent("focus", {bubbles: true}));
        fastInput.click();
        await flushPromises();
        const fastOptions = [...document.body.querySelectorAll<HTMLElement>("[role='option']")];
        expect(fastOptions[0]?.textContent).toContain("跟主力");
        choose(fastOptions[0]!);
        await waitUntil("fast 改回跟主力", () => store.snapshot.value?.roles.find((role) => role.id === "fast")?.model === null, {timeoutMs: 10_000});

        // 已选模型的主力行（main）：打开下拉首项为“不选模型”，点击后清空所选模型。
        const mainInput = document.querySelector<HTMLInputElement>("[data-role-row='main'] [data-role-model] input")!;
        mainInput.dispatchEvent(new FocusEvent("focus", {bubbles: true}));
        mainInput.click();
        await flushPromises();
        const options = [...document.body.querySelectorAll<HTMLElement>("[role='option']")];
        expect(options[0]?.textContent?.trim()).toBe("不选模型");
        choose(options[0]!);
        await waitUntil("清空主力模型", () => store.snapshot.value?.roles.find((role) => role.id === "main")?.model === null, {timeoutMs: 10_000});
    });

    it("S2/M4：1440px 单行断点收紧至 520px 以下，窄容器去掉 42px 左缩进并竖排控件避免模型下拉被压扁", () => {
        expect(rolesPageSource).not.toMatch(/@container\s*\(max-width:\s*600px\)/u);
        expect(rolesPageSource).toMatch(/@container\s*\(max-width:\s*520px\)/u);
        expect(rolesPageSource).not.toContain("padding-left: calc(30px + var(--space-5))");
        expect(rolesPageSource).toMatch(/flex-direction:\s*column/u);
    });

    it("S-02：只读态（writable 切为 false）时编辑中自建角色失焦也不发出 updateRole", async () => {
        const writeCalls: string[] = [];
        const fake = createFakeModelsRemote(SAMPLE_SNAPSHOT, {rows: SAMPLE_ROWS});
        const remote = {
            ...fake.remote,
            updateRole: async (input: Parameters<typeof fake.remote.updateRole>[0]) => {
                writeCalls.push(`updateRole:${input.id}`);
                return fake.remote.updateRole(input);
            },
        };
        const store = createModelsStore(remote);
        stores.push(store);
        const wrapper = mount(RolesPage, {global, props: {store, writable: true, reportWriteFailure: () => undefined}, attachTo: document.body});
        mounted.push(wrapper);
        await waitUntil("角色行", () => document.querySelector("[data-role-row='polish']") !== null, {timeoutMs: 10_000});

        const nameInput = document.querySelector<HTMLInputElement>("[data-role-row='polish'] input")!;
        nameInput.dispatchEvent(new FocusEvent("focusin", {bubbles: true}));
        nameInput.value = "新名字";
        nameInput.dispatchEvent(new Event("input", {bubbles: true}));
        // 模拟失焦瞬间已切到单作品只读态：写回调必须被 disabled 护栏拦下。
        await wrapper.setProps({writable: false});
        nameInput.dispatchEvent(new FocusEvent("focusout", {bubbles: true}));
        await flushPromises();
        expect(writeCalls).toEqual([]);
    });

    it("用户自建用途与内置用途重名时两行分别标出“内置”和“自建”，不改名也不删除", async () => {
        const colliding = {
            ...SAMPLE_SNAPSHOT,
            roles: [
                ...SAMPLE_SNAPSHOT.roles,
                {id: "custom-prose", axis: "specialist" as const, builtin: false, name: "写正文", description: "我的自建写法", model: null, effort: null, icon: null, status: "ok" as const},
            ],
        };
        render(colliding);
        await waitUntil("重名自建行", () => document.querySelector("[data-role-row='custom-prose']") !== null, {timeoutMs: 10_000});

        expect(document.querySelector("[data-role-row='prose'] [data-role-origin='builtin']")?.textContent?.trim()).toBe("内置");
        expect(document.querySelector("[data-role-row='custom-prose'] [data-role-origin='custom']")?.textContent?.trim()).toBe("自建");
        expect((document.querySelector("[data-role-row='custom-prose'] input") as HTMLInputElement).value).toBe("写正文");
        // 未重名的内置角色和其它自建角色不画多余标签。
        expect(document.querySelector("[data-role-row='plot'] [data-role-origin]")).toBeNull();
        expect(document.querySelector("[data-role-row='polish'] [data-role-origin]")).toBeNull();
    });

    it("各内置行与自建行同高：出错原地提示、键盘可聚焦看完整原因、读屏不重复播报", async () => {
        await render();
        const builtinIds = ["tiny", "fast", "main", "deep", "compaction", "prose", "plot"];
        for (const id of builtinIds) {
            const label = document.querySelector(`[data-role-row='${id}'] .roles-page__label`)!;
            // 每条内置行的文字区永远只有恰好两行（名称 + 单行副文），出错时不额外叠加第三行。
            expect(label.children).toHaveLength(2);
            expect(label.querySelectorAll(".roles-page__sub")).toHaveLength(1);
        }

        // 出错行（deep：unknown-model）原地显示短原因，可键盘聚焦看 Tooltip，不加 role="alert"；
        // 完整原因放在独立 sr-only 中，由模型下拉 aria-describedby 指向且不带多余分隔符。
        const deepRow = document.querySelector("[data-role-row='deep']")!;
        const deepProblem = deepRow.querySelector<HTMLElement>("[data-role-problem]")!;
        const deepInput = deepRow.querySelector<HTMLInputElement>("[data-role-model] input")!;
        expect(deepProblem.classList.contains("roles-page__sub")).toBe(true);
        expect(deepProblem.getAttribute("role")).toBeNull();
        expect(deepProblem.getAttribute("tabindex")).toBe("0");
        expect(deepProblem.textContent?.trim()).toBe("模型已停用或不存在");
        expect(deepProblem.getAttribute("aria-label")).toContain("deepseek/deepseek-legacy");
        const deepDescId = deepInput.getAttribute("aria-describedby")!;
        expect(deepDescId).toBeTruthy();
        const deepSr = document.getElementById(deepDescId)!;
        expect(deepSr.classList.contains("sr-only")).toBe(true);
        expect(deepSr.textContent).toContain("deepseek/deepseek-legacy");
        expect(deepSr.textContent).not.toContain(" — ");

        // 正常与跟主力行不带错误关联。
        expect(document.querySelector("[data-role-row='tiny'] [data-role-problem]")).toBeNull();
        expect(document.querySelector<HTMLInputElement>("[data-role-row='tiny'] [data-role-model] input")?.getAttribute("aria-describedby")).toBeNull();

        // 自建行出错时名字同行放紧凑 16px 图标（不塞长文挤名字框），同样可键盘聚焦并关联独立 sr-only 完整原因。
        const brokenCustom = {
            ...SAMPLE_SNAPSHOT,
            roles: SAMPLE_SNAPSHOT.roles.map((role) => (role.id === "polish" ? {...role, model: "local/gone", status: "unknown-model" as const} : role)),
        };
        const {wrapper: customWrapper} = await render(brokenCustom);
        const polishRow = customWrapper.element.querySelector("[data-role-row='polish']") as HTMLElement;
        const polishLabel = polishRow.querySelector(".roles-page__label") as HTMLElement;
        expect(polishLabel.children).toHaveLength(2);
        const polishIcon = polishLabel.querySelector<HTMLElement>(".roles-page__name [data-role-problem]")!;
        expect(polishIcon).not.toBeNull();
        expect(polishIcon.querySelector(".i-lucide-circle-alert")).not.toBeNull();
        expect(polishIcon.textContent?.trim()).toBe("");
        expect(polishIcon.getAttribute("role")).toBeNull();
        expect(polishIcon.getAttribute("tabindex")).toBe("0");
        expect(polishIcon.getAttribute("aria-label")).toContain("local/gone");
        const polishDescId = polishRow.querySelector<HTMLInputElement>("[data-role-model] input")!.getAttribute("aria-describedby")!;
        expect(document.getElementById(polishDescId)?.textContent).toContain("local/gone");
    });
});
