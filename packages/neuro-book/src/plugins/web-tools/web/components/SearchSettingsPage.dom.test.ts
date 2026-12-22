/**
 * “上网查资料”一组（docs/specs/web/settings-page.md 输出 1 到 14）：组件经属性拿数据模块，数据模块建在 Lab 场景同一份远程合同替身上
 * （`fake-remote.ts`）；设置项经设置场景的局部宿主写（产品里同一个配置实例，用户层在内存里）。页面与服务端的真实来回在
 * `web-tools/search-store.test.ts` 与 `e2e/web-settings.e2e.ts`。
 */

import {waitUntil} from "@notnotype/neuro-book-test-support/wait";
import {flushPromises, mount} from "@vue/test-utils";
import {afterEach, describe, expect, it} from "vitest";

import {createSettingsHost} from "nbook/plugins/settings/web/lab/settings-host";
import {createFakeWebRemote} from "nbook/plugins/web-tools/web/lab/fake-remote";
import type {FakeWebRemoteOptions} from "nbook/plugins/web-tools/web/lab/fake-remote";
import {settingsCatalogs} from "nbook/plugins/settings/web/text";
import type {DisplayLocale} from "nbook/shared/localized-text";
import type {SettingsService} from "nbook/shared/settings";
import {provideText, testTextPort} from "nbook/shared/testing/text-port";

import type {WebProviderId} from "../../shared/contracts";
import {webSettings} from "../../shared/settings";
import {WEB_TEXT_NAMESPACE, webText} from "../../shared/text";
import {webBrowserPlugin} from "../plugin";
import {createSearchStore} from "../search-store";
import type {SearchStore} from "../search-store";
import {webCatalogs} from "../text";
import SearchSettingsPage from "./SearchSettingsPage.vue";

const KEY = "sk-dom-test-not-real-123456";
const TAVILY_KEY = "tvly-dom-test-not-real-123456";

const S = webSettings.settings;
const mounted: Array<{unmount(): void}> = [];
const stores: Array<{dispose(): void}> = [];
afterEach(() => {
    for (const wrapper of mounted.splice(0)) wrapper.unmount();
    for (const store of stores.splice(0)) store.dispose();
    document.body.innerHTML = "";
});

type Failure = {subject: string; reason: string; uncertain?: boolean};

/** 在给定的数据模块上挂一次页面；同一个数据模块可以挂多次（离开这页再回来）。 */
function mountPage(store: SearchStore, settings: SettingsService, {writable = true, locale = "zh-CN" as DisplayLocale} = {}) {
    const failures: Failure[] = [];
    const wrapper = mount(SearchSettingsPage, {
        global: {provide: provideText(testTextPort(locale, {[WEB_TEXT_NAMESPACE]: webCatalogs, "nbook.settings": settingsCatalogs}))},
        props: {store, settings, writable, reportWriteFailure: (subject: string, failure: {reason: string; uncertain?: boolean}) => failures.push({subject, ...failure})},
        attachTo: document.body,
    });
    mounted.push(wrapper);
    const input = () => wrapper.get<HTMLInputElement>("[data-key-input] input, input[data-key-input]");
    const checkButton = () => wrapper.get<HTMLButtonElement>("[data-search-check]");
    const result = () => wrapper.get("[data-search-check-row] [data-settings-action-status]");
    /** 密钥那一行下面的状态字。 */
    const keyStatus = () => wrapper.get("[data-key-row] [data-settings-action-status]").text();
    const clear = () => wrapper.find<HTMLButtonElement>("[data-key-clear]");
    const option = (provider: WebProviderId) => wrapper.get<HTMLButtonElement>(`[data-search-provider] [data-value="${provider}"]`);
    /** 点“用谁搜”里的一家，等卡片换成它。 */
    const choose = async (provider: WebProviderId): Promise<void> => {
        await option(provider).trigger("click");
        await waitUntil(`卡片换成 ${provider}`, () => wrapper.get("[data-search-detail]").attributes("data-search-detail") === provider || undefined);
        await flushPromises();
    };
    return {wrapper, failures, input, checkButton, result, keyStatus, clear, option, choose};
}

const ALL_SETTINGS = [S.provider, S.deepseekBaseUrl, S.tavilyBaseUrl, S.resultCount, S.blockedSites, S.tavilySearchDepth];

function render(options: FakeWebRemoteOptions = {}, page: {writable?: boolean; locale?: DisplayLocale; values?: Record<string, unknown>} = {}) {
    const fake = createFakeWebRemote(options);
    const store = createSearchStore(fake.remote, () => Date.UTC(2026, 10, 19, 8, 30, 0));
    stores.push(store);
    const host = createSettingsHost({settings: ALL_SETTINGS.map((definition) => ({plugin: "nbook.web", definition})), sections: [], user: {values: page.values ?? {}}, notify: () => undefined, report: () => undefined});
    stores.push(host);
    const settings = host.service("nbook.web");
    return {fake, store, host, settings, ...mountPage(store, settings, page)};
}

async function type(input: {setValue(value: string): Promise<void>; trigger(event: string, options?: object): Promise<void>}, value: string): Promise<void> {
    await input.setValue(value);
    await input.trigger("keydown", {key: "Enter"});
    await flushPromises();
}

const loaded = (page: {input(): {attributes(name: string): string | undefined}}) => waitUntil("状态到了", () => !["读取中", "Loading"].includes(page.input().attributes("placeholder") ?? "") || undefined, {timeoutMs: 10_000});
const VALUES = {tavily: {"nbook.web/provider": "tavily"}};

describe("密钥", () => {
    it("读取中：密钥框写“读取中”且停用，检测停用（输出 2）", async () => {
        const {input, checkButton} = render({neverLoads: true});
        await flushPromises();
        expect(input().attributes("placeholder")).toBe("读取中");
        expect(input().element.disabled).toBe(true);
        expect(checkButton().element.disabled).toBe(true);
    });

    it("填密钥：密码框有名字；回车写入、框清空、显示“已填好”；页面上找不到密钥原文；紧接着失焦不再写（输出 3、10）", async () => {
        const page = render();
        const {wrapper, fake, input} = page;
        await loaded(page);
        expect(input().attributes("type")).toBe("password");
        expect(input().attributes("autocomplete")).toBe("new-password");
        expect(input().attributes("aria-label")).toBe("DeepSeek 的密钥");
        await type(input(), `  ${KEY}  `);
        await input().trigger("focusout");
        await flushPromises();
        expect(fake.calls.filter((call) => call.method === "setKey")).toEqual([{method: "setKey", provider: "deepseek", key: KEY}]);
        expect(input().element.value).toBe("");
        expect(input().attributes("placeholder")).toBe("已填好");
        expect(page.clear().exists()).toBe(true);
        expect(document.body.innerHTML).not.toContain(KEY);
        expect([...document.body.querySelectorAll("*")].some((element) => [...element.attributes].some((attribute) => attribute.value.includes(KEY)))).toBe(false);
        expect(wrapper.text()).not.toContain(KEY);
    });

    it("只失焦也写一次（输出 3）", async () => {
        const page = render();
        await loaded(page);
        await page.input().setValue(KEY);
        await page.input().trigger("focusout");
        await flushPromises();
        expect(page.fake.calls.filter((call) => call.method === "setKey")).toEqual([{method: "setKey", provider: "deepseek", key: KEY}]);
        expect(page.input().attributes("placeholder")).toBe("已填好");
    });

    it("env: 写法：原位提示、框标为无效，不写（输出 4）", async () => {
        const page = render();
        await loaded(page);
        await type(page.input(), "env:DEEPSEEK_API_KEY");
        expect(page.keyStatus()).toContain("不支持环境变量引用");
        expect(page.input().attributes("aria-invalid")).toBe("true");
        expect(page.fake.calls.some((call) => call.method === "setKey")).toBe(false);
    });

    it("清除：按钮名称带服务名；直接写，回到没填，检测停用（输出 5、10）", async () => {
        const page = render({hasKey: true});
        await waitUntil("已填好", () => page.clear().exists() || undefined, {timeoutMs: 10_000});
        expect(page.clear().attributes("aria-label")).toBe("清除 DeepSeek 的密钥");
        await page.clear().trigger("click");
        await flushPromises();
        expect(page.fake.calls.some((call) => call.method === "clearKey")).toBe(true);
        expect(page.input().attributes("placeholder")).toBe("贴到这里");
        expect(page.checkButton().element.disabled).toBe(true);
    });

    it("写失败：交给窗口通知，原因后写“请重新输入”；结果未知时标为不确定（输出 6）", async () => {
        const failed = render();
        failed.fake.failWrites("credentials-unavailable");
        await loaded(failed);
        await type(failed.input(), KEY);
        expect(failed.failures).toEqual([{subject: "DeepSeek 的密钥", reason: "密钥文件读写失败；请重新输入", detail: "Lab 场景：写不进去", uncertain: false}]);

        const unknown = render();
        unknown.fake.failWrites("unknown-outcome");
        await loaded(unknown);
        await type(unknown.input(), KEY);
        expect(unknown.failures).toEqual([{subject: "DeepSeek 的密钥", reason: "可能没有保存，以页面上显示的为准；请重新输入", detail: "Lab 场景：连接断了", uncertain: true}]);

        const english = render({}, {locale: "en-US"});
        english.fake.failWrites("credentials-unavailable");
        await loaded(english);
        await type(english.input(), KEY);
        expect(english.failures).toEqual([{subject: "DeepSeek key", reason: "The key file couldn't be read or written. Please enter it again.", detail: "Lab 场景：写不进去", uncertain: false}]);
    });

    it("只读：网页工具没运行时写一句说明、控件停用；writable 为假时控件停用，“用谁搜”也是（输出 7、11）", async () => {
        const readonly = render({unavailable: true});
        await waitUntil("只读", () => readonly.wrapper.find("[data-search-readonly]").exists() || undefined, {timeoutMs: 10_000});
        expect(readonly.wrapper.get("[data-search-readonly]").text()).toBe("网页工具没有运行，这一页暂时不能修改。");
        expect(readonly.input().element.disabled).toBe(true);
        expect(readonly.checkButton().element.disabled).toBe(true);
        // 没取到状态：不说没填（输出 2）；原因写在顶上。
        expect(readonly.input().attributes("placeholder")).toBe("读取中");
        expect(readonly.option("tavily").element.disabled).toBe(true);

        const locked = render({hasKey: true}, {writable: false});
        await loaded(locked);
        expect(locked.input().element.disabled).toBe(true);
        expect(locked.checkButton().element.disabled).toBe(true);
        expect(locked.clear().element.disabled).toBe(true);
        expect(locked.option("tavily").element.disabled).toBe(true);
    });

    it("密钥文件读不了：顶上写一句，密钥框按没填画、照常可写（输出 2、7）", async () => {
        const {wrapper, input} = render({unreadable: true});
        await waitUntil("提示", () => wrapper.find("[data-search-keys-unreadable]").exists() || undefined, {timeoutMs: 10_000});
        expect(wrapper.get("[data-search-keys-unreadable]").text()).toBe("密钥文件读不了。在下面重新填写密钥会覆盖它。");
        expect(input().element.disabled).toBe(false);
        expect(input().attributes("placeholder")).toBe("贴到这里");
    });

    it("说明：DeepSeek 的密钥下面写两份分开存，Tavily 没有这句（输出 9）", async () => {
        const page = render({hasKey: true, hasTavilyKey: true});
        await loaded(page);
        expect(page.wrapper.get("[data-key-row]").text()).toContain("和服务商里的 DeepSeek 分开存，可以填同一把");
        await page.choose("tavily");
        expect(page.wrapper.get("[data-key-row]").text()).not.toContain("分开存");
    });
});

describe("检测", () => {
    it("进行中写“正在测”并停用；通过带时间；失败按码写原因；没测成写远程失败（输出 8、10）", async () => {
        const running = render({hasKey: true, check: "hang"});
        await waitUntil("已填好", () => !running.checkButton().element.disabled || undefined, {timeoutMs: 10_000});
        expect(running.checkButton().attributes("aria-label")).toBe("测一下 DeepSeek 的密钥");
        await running.checkButton().trigger("click");
        await flushPromises();
        expect(running.checkButton().text()).toBe("正在测");
        expect(running.checkButton().element.disabled).toBe(true);
        // 按钮停用后读屏读不到它的新文字，进行中由结果区（role="status"）播报。
        expect(running.result().text()).toBe("正在测");
        expect(running.result().attributes("role")).toBe("status");

        const passed = render({hasKey: true});
        await waitUntil("已填好", () => !passed.checkButton().element.disabled || undefined, {timeoutMs: 10_000});
        await passed.checkButton().trigger("click");
        await waitUntil("通过", () => passed.result().text().startsWith("连上了") || undefined);

        const failed = render({hasKey: true, check: {ok: false, code: "auth", detail: "bad"}});
        await waitUntil("已填好", () => !failed.checkButton().element.disabled || undefined, {timeoutMs: 10_000});
        expect(failed.wrapper.text()).toContain("会发一次搜索，可能计费");
        await failed.checkButton().trigger("click");
        await waitUntil("失败", () => failed.result().text() === "没通：DeepSeek 不认这把密钥" || undefined);
        // 失败了可以再点。
        expect(failed.checkButton().element.disabled).toBe(false);

        const notRun = render({hasKey: true, check: "unknown"});
        await waitUntil("已填好", () => !notRun.checkButton().element.disabled || undefined, {timeoutMs: 10_000});
        await notRun.checkButton().trigger("click");
        // 检测不保存东西，结果未知时不借写入的说法。
        await waitUntil("没测成", () => notRun.result().text() === "没测成：连接断了，不确定有没有发出去" || undefined);

        const gone = render({hasKey: true, check: "unavailable"});
        await waitUntil("已填好", () => !gone.checkButton().element.disabled || undefined, {timeoutMs: 10_000});
        await gone.checkButton().trigger("click");
        await waitUntil("没测成", () => gone.result().text() === "没测成：网页工具没有运行" || undefined);
    });

    it("第一次填写：框里有输入时就能点；失焦写入后紧接着点，检测排在写入后面（输出 8）", async () => {
        const page = render();
        const {fake, input, checkButton} = page;
        await loaded(page);
        expect(checkButton().element.disabled).toBe(true);
        await input().setValue(KEY);
        expect(checkButton().element.disabled).toBe(false);
        await input().setValue("env:DEEPSEEK_API_KEY");
        expect(checkButton().element.disabled).toBe(true);
        await input().setValue(KEY);
        // 按下按钮时框先失焦写入。
        await input().trigger("focusout");
        await checkButton().trigger("click");
        await waitUntil("检测结束", () => fake.calls.some((call) => call.method === "check") || undefined);
        expect(fake.calls.filter((call) => call.method !== "status")).toEqual([{method: "setKey", provider: "deepseek", key: KEY}, {method: "check", provider: "deepseek", key: KEY}]);
    });

    it("离开这页再回来：进行中的检测与结果还在（输出 8）", async () => {
        const first = render({hasKey: true, check: "hang"});
        await waitUntil("已填好", () => !first.checkButton().element.disabled || undefined, {timeoutMs: 10_000});
        await first.checkButton().trigger("click");
        await flushPromises();
        first.wrapper.unmount();
        mounted.splice(mounted.indexOf(first.wrapper), 1);

        const again = mountPage(first.store, first.settings);
        await flushPromises();
        expect(again.checkButton().text()).toBe("正在测");
        expect(again.checkButton().element.disabled).toBe(true);

        const done = render({hasKey: true});
        await waitUntil("已填好", () => !done.checkButton().element.disabled || undefined, {timeoutMs: 10_000});
        await done.checkButton().trigger("click");
        await waitUntil("通过", () => done.result().text().startsWith("连上了") || undefined);
        done.wrapper.unmount();
        mounted.splice(mounted.indexOf(done.wrapper), 1);
        expect(mountPage(done.store, done.settings).result().text()).toBe("连上了（08:30:00）");
    });

    it("各家互不影响：一家检测中时另一家照常可点；换一家后上一家没交出的输入不算数；写失败的主语是那一家（输出 6、8）", async () => {
        const page = render({hasKey: true, hasTavilyKey: true, check: "hang"});
        await loaded(page);
        await page.checkButton().trigger("click");
        await flushPromises();
        expect(page.checkButton().text()).toBe("正在测");
        await page.choose("tavily");
        expect(page.checkButton().text()).toBe("测一下");
        expect(page.checkButton().element.disabled).toBe(false);

        const fresh = render();
        await loaded(fresh);
        await fresh.input().setValue("env:NOT_SENT");
        await fresh.input().setValue(KEY);
        expect(fresh.checkButton().element.disabled).toBe(false);
        await fresh.choose("tavily");
        expect(fresh.checkButton().element.disabled).toBe(true);
        fresh.fake.failWrites("credentials-unavailable");
        await type(fresh.input(), TAVILY_KEY);
        expect(fresh.failures.at(-1)).toEqual({subject: "Tavily 的密钥", reason: "密钥文件读写失败；请重新输入", detail: "Lab 场景：写不进去", uncertain: false});
    });
});

describe("用谁搜（输出 11）", () => {
    it("选中的是使用中的那家，密钥、检测、接口地址都是它的；各家带 logo；没有密钥时写明搜不了（输出 1、14）", async () => {
        const page = render({hasKey: true}, {values: VALUES.tavily});
        await loaded(page);
        expect(page.wrapper.get("[data-search-detail]").attributes("data-search-detail")).toBe("tavily");
        expect(page.option("tavily").attributes("aria-checked")).toBe("true");
        expect(page.option("deepseek").attributes("aria-checked")).toBe("false");
        expect(page.input().attributes("aria-label")).toBe("Tavily 的密钥");
        expect(page.keyStatus()).toBe("还没填，现在搜不了");
        // logo：两家都在图标表里，画的是图（不是首字母块）；地址表按需加载，等它到。
        await waitUntil("logo 到了", () => page.wrapper.findAll("[data-search-provider] img.provider-logo").length === 2 || undefined, {timeoutMs: 10_000});
    });

    it("这家有密钥时点了就写设置；写失败交窗口通知，主语是“用谁搜”，回到实际在用的那家", async () => {
        const page = render({hasKey: true, hasTavilyKey: true});
        await loaded(page);
        await page.choose("tavily");
        await waitUntil("写进去了", () => page.settings.get(S.provider) === "tavily" || undefined);
        expect(page.settings.inspect(S.provider).user).toMatchObject({value: "tavily"});

        page.host.user.failWrites("unknown-outcome");
        await page.option("deepseek").trigger("click");
        await waitUntil("通知", () => page.failures.length > 0 || undefined);
        expect(page.failures).toEqual([{subject: "用谁搜", reason: "可能没有保存，以设置文件为准", detail: "场景让写入失败", uncertain: true}]);
        expect(page.settings.get(S.provider)).toBe("tavily");
        await waitUntil("回到 Tavily", () => page.option("tavily").attributes("aria-checked") === "true" || undefined);
    });

    it("这家没有密钥而使用中的那家有时先不换，写明现在用的是谁，焦点进密钥框；填好后自动换过去", async () => {
        const page = render({hasKey: true});
        await loaded(page);
        await page.choose("tavily");
        expect(page.settings.get(S.provider)).toBe("deepseek");
        expect(page.keyStatus()).toBe("填好就换成 Tavily，现在用的还是 DeepSeek");
        expect(document.activeElement).toBe(page.input().element);
        await type(page.input(), TAVILY_KEY);
        await waitUntil("自动换过去", () => page.settings.get(S.provider) === "tavily" || undefined);
        expect(page.fake.calls.filter((call) => call.method === "setKey")).toEqual([{method: "setKey", provider: "tavily", key: TAVILY_KEY}]);
        expect(page.option("tavily").attributes("aria-checked")).toBe("true");
    });

    it("等填密钥时选回原来那家、离开这页、清除这家的密钥，都作废", async () => {
        const back = render({hasKey: true});
        await loaded(back);
        await back.choose("tavily");
        await back.choose("deepseek");
        expect(back.settings.inspect(S.provider).user).not.toMatchObject({value: expect.anything()});
        await type(back.input(), KEY);
        expect(back.settings.get(S.provider)).toBe("deepseek");

        const left = render({hasKey: true});
        await loaded(left);
        await left.choose("tavily");
        left.wrapper.unmount();
        mounted.splice(mounted.indexOf(left.wrapper), 1);
        const again = mountPage(left.store, left.settings);
        await loaded(again);
        expect(again.wrapper.get("[data-search-detail]").attributes("data-search-detail")).toBe("deepseek");
        expect(left.settings.get(S.provider)).toBe("deepseek");

        // 等待中写这家的密钥结果未知，重取状态发现其实写进去了（多了“清除”）；再清掉，等待作废、不换。
        const cleared = render({hasKey: true});
        await loaded(cleared);
        await cleared.choose("tavily");
        await cleared.fake.remote.setKey({provider: "tavily", key: TAVILY_KEY});
        cleared.fake.failWrites("unknown-outcome");
        await type(cleared.input(), TAVILY_KEY);
        await waitUntil("重取状态后有了清除", () => cleared.clear().exists() || undefined);
        expect(cleared.settings.get(S.provider)).toBe("deepseek");
        cleared.fake.failWrites(null);
        await cleared.clear().trigger("click");
        await waitUntil("卡片回到使用中的那家", () => cleared.wrapper.get("[data-search-detail]").attributes("data-search-detail") === "deepseek" || undefined);
        expect(cleared.settings.get(S.provider)).toBe("deepseek");
    });

    it("使用中的那家也没有密钥时照常换", async () => {
        const page = render();
        await loaded(page);
        await page.choose("tavily");
        await waitUntil("换过去了", () => page.settings.get(S.provider) === "tavily" || undefined);
        expect(page.keyStatus()).toBe("还没填，现在搜不了");
    });
});

describe("怎么搜（输出 12、13）", () => {
    const countOf = (page: ReturnType<typeof render>) => page.wrapper.get<HTMLInputElement>("[data-search-count] input, input[data-search-count]");
    const blockedOf = (page: ReturnType<typeof render>) => page.wrapper.get<HTMLInputElement>("[data-search-blocked] input, input[data-search-blocked]");
    const urlOf = (page: ReturnType<typeof render>) => page.wrapper.get<HTMLInputElement>("input[data-search-base-url], [data-search-base-url] input");

    it("每次看几条写用户层，范围外原位提示、不写；不去的网站归一化后写，不像域名的不收；失焦也加；写失败交窗口通知（输出 12）", async () => {
        const page = render({hasKey: true});
        await loaded(page);
        await countOf(page).setValue("7");
        await waitUntil("写了条数", () => page.settings.get(S.resultCount) === 7 || undefined);
        await countOf(page).setValue("11");
        await flushPromises();
        expect(page.wrapper.text()).toContain("填 1 到 10 的整数");
        expect(page.settings.get(S.resultCount)).toBe(7);

        await blockedOf(page).setValue("https://Blog.CSDN.net/article/1");
        await blockedOf(page).trigger("keydown", {key: "Enter"});
        await waitUntil("写了网站", () => page.settings.get(S.blockedSites).length === 1 || undefined);
        expect(page.settings.get(S.blockedSites)).toEqual(["blog.csdn.net"]);
        await blockedOf(page).setValue("不是域名");
        await blockedOf(page).trigger("keydown", {key: "Enter"});
        await flushPromises();
        expect(page.wrapper.text()).toContain("“不是域名”不是域名");
        expect(page.settings.get(S.blockedSites)).toEqual(["blog.csdn.net"]);
        await blockedOf(page).setValue("zhihu.com");
        await blockedOf(page).trigger("blur");
        await waitUntil("失焦加了一项", () => page.settings.get(S.blockedSites).length === 2 || undefined);
        expect(page.settings.get(S.blockedSites)).toEqual(["blog.csdn.net", "zhihu.com"]);

        page.host.user.failWrites("unknown-outcome");
        await countOf(page).setValue("3");
        await waitUntil("条数的通知", () => page.failures.length === 1 || undefined);
        await blockedOf(page).setValue("baidu.com");
        await blockedOf(page).trigger("keydown", {key: "Enter"});
        await waitUntil("网站的通知", () => page.failures.length === 2 || undefined);
        expect(page.failures).toEqual([
            {subject: "每次看几条", reason: "可能没有保存，以设置文件为准", detail: "场景让写入失败", uncertain: true},
            {subject: "不去这些网站", reason: "可能没有保存，以设置文件为准", detail: "场景让写入失败", uncertain: true},
        ]);
    });

    it("不去的网站：粘贴几行时拆成几项；多于 100 个原位提示、不写（输出 12）", async () => {
        const page = render({hasKey: true});
        await loaded(page);
        const paste = async (text: string): Promise<void> => {
            const data = new DataTransfer();
            data.setData("text/plain", text);
            blockedOf(page).element.dispatchEvent(new ClipboardEvent("paste", {clipboardData: data, bubbles: true, cancelable: true}));
            await flushPromises();
        };
        await paste("csdn.net\nbaidu.com zhihu.com");
        await waitUntil("写了三项", () => page.settings.get(S.blockedSites).length === 3 || undefined);
        expect(page.settings.get(S.blockedSites)).toEqual(["csdn.net", "baidu.com", "zhihu.com"]);
        await paste(Array.from({length: 98}, (_, index) => `site${String(index)}.example`).join("\n"));
        expect(page.wrapper.text()).toContain("至多 100 个网站");
        expect(page.settings.get(S.blockedSites)).toHaveLength(3);
    });

    it("接口地址：收着时写现在用的地址；回车或失焦写，不是 http(s) 的原位提示不写，清空时去掉用户层的值（输出 13）", async () => {
        const page = render({hasKey: true});
        await loaded(page);
        const toggle = page.wrapper.get("[data-search-advanced]");
        expect(toggle.text()).toContain("https://api.deepseek.com");
        expect(toggle.attributes("aria-expanded")).toBe("false");
        await toggle.trigger("click");
        await waitUntil("展开", () => page.wrapper.find("[data-search-base-url]").exists() || undefined);
        await type(urlOf(page), "ftp://relay.example");
        expect(page.wrapper.text()).toContain("要以 http:// 或 https:// 开头");
        expect(page.settings.inspect(S.deepseekBaseUrl).user).not.toMatchObject({value: expect.anything()});
        await type(urlOf(page), "https://relay.example/deepseek");
        await waitUntil("写了地址", () => page.settings.get(S.deepseekBaseUrl) === "https://relay.example/deepseek" || undefined);
        expect(toggle.text()).toContain("https://relay.example/deepseek");
        await type(urlOf(page), "");
        await waitUntil("回到缺省", () => page.settings.get(S.deepseekBaseUrl) === "https://api.deepseek.com" || undefined);
        // 清空是去掉用户层的值，不是写一份缺省的地址。
        expect(page.settings.inspect(S.deepseekBaseUrl).user).not.toMatchObject({value: expect.anything()});
        await urlOf(page).setValue("https://relay.example/blur");
        await urlOf(page).trigger("focusout");
        await waitUntil("失焦写了地址", () => page.settings.get(S.deepseekBaseUrl) === "https://relay.example/blur" || undefined);
    });

    it("搜得多细只有用 Tavily 时有；改过接口地址的那家默认展开；换一家后上一家的草稿与提示不留（输出 13）", async () => {
        const page = render({hasKey: true, hasTavilyKey: true}, {values: {"nbook.web/tavilyBaseUrl": "https://relay.example/tavily"}});
        await loaded(page);
        expect(page.wrapper.find("[data-search-depth]").exists()).toBe(false);
        await page.choose("tavily");
        await waitUntil("多出搜得多细", () => page.wrapper.find("[data-search-depth]").exists() || undefined);
        expect(page.wrapper.get("[data-search-advanced]").attributes("aria-expanded")).toBe("true");
        await page.wrapper.get('[data-search-depth] [data-value="advanced"]').trigger("click");
        await waitUntil("写了深度", () => page.settings.get(S.tavilySearchDepth) === "advanced" || undefined);
        await type(urlOf(page), "not a url");
        expect(page.wrapper.text()).toContain("要以 http:// 或 https:// 开头");
        await page.choose("deepseek");
        await page.choose("tavily");
        await waitUntil("接口地址还开着", () => page.wrapper.find("[data-search-base-url]").exists() || undefined);
        expect(urlOf(page).element.value).toBe("https://relay.example/tavily");
        expect(page.wrapper.text()).not.toContain("要以 http:// 或 https:// 开头");
    });

    it("草稿跟着外部变化作废：设置从别处改了（还原、设置文件），条数与接口地址换成新值，原位提示清掉（输出 12、13）", async () => {
        const page = render({hasKey: true}, {values: {"nbook.web/resultCount": 7, "nbook.web/deepseekBaseUrl": "https://relay.example/ds"}});
        await loaded(page);
        await countOf(page).setValue("11");
        await flushPromises();
        expect(page.wrapper.text()).toContain("填 1 到 10 的整数");
        expect(await page.settings.update(S.resultCount, undefined, {layer: "user"})).toMatchObject({ok: true});
        await waitUntil("跟着新值", () => countOf(page).element.value === "5" || undefined);
        expect(page.wrapper.text()).not.toContain("填 1 到 10 的整数");

        await blockedOf(page).setValue("不是域名");
        await blockedOf(page).trigger("keydown", {key: "Enter"});
        await flushPromises();
        expect(page.wrapper.text()).toContain("“不是域名”不是域名");
        expect(await page.settings.update(S.blockedSites, ["csdn.net"], {layer: "user"})).toMatchObject({ok: true});
        await waitUntil("提示清掉", () => !page.wrapper.text().includes("“不是域名”不是域名") || undefined);
        expect(page.wrapper.get("[data-search-blocked]").text()).toContain("csdn.net");

        // 带空白的不是网址（输出 13）。
        await type(urlOf(page), "http://a b c");
        expect(page.wrapper.text()).toContain("要以 http:// 或 https:// 开头");
        expect(page.settings.get(S.deepseekBaseUrl)).toBe("https://relay.example/ds");
        expect(await page.settings.update(S.deepseekBaseUrl, undefined, {layer: "user"})).toMatchObject({ok: true});
        await waitUntil("草稿作废", () => !page.wrapper.text().includes("要以 http:// 或 https:// 开头") || undefined);
        expect(urlOf(page).element.value).toBe("");
    });
});

describe("页面声明", () => {
    it("设置窗口里按 DeepSeek、Tavily 或以前的名字都搜得到（“输入与前置条件”）", () => {
        const declaration = webBrowserPlugin.entries[0]!.contributions?.[0]?.declaration as {keywords?: unknown[]; place?: string} | undefined;
        expect(declaration?.place).toBe("skills");
        expect(declaration?.keywords).toEqual(expect.arrayContaining([webText("keywords.deepseek"), webText("keywords.tavily"), webText("keywords.web"), webText("keywords.blocked")]));
    });
});
