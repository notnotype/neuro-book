import {expect, test as base, type Page} from "@playwright/test";

import {installFakeAccount, type FakeAccount} from "./fake-account";
import {installFakeAdmin, type FakeAdmin} from "./fake-admin";
import {installFakeMarket, type FakeMarket, type FakeMarketOptions} from "./fake-api";

/** 假接口有意回的 4xx（401 未登录、403 条款待补与被封、404、409 占用与重复登记、429 等）与 503 在控制台里是一行“加载资源失败”，不算页面的问题；别的状态码与别的错误都算。 */
const EXPECTED_RESOURCE_FAILURE = /^Failed to load resource: the server responded with a status of (?:4\d\d|503)\b/u;

/**
 * 每个用例带一份假接口，缺省匿名、没有精选。要登录或预置精选时，先改 `fake`（`fake.session`、`fake.featured`）再打开页面。
 * 用例结束时断言页面没有发出没准备的请求，也没有收到对不上合同的回应，控制台没有页面自己的错误与警告。
 */
export const test = base.extend<{fake: FakeMarket; fakeOptions: FakeMarketOptions; consoleProblems: string[]; account: FakeAccount; accountOptions: Parameters<typeof installFakeAccount>[2]; admin: FakeAdmin; adminOptions: Parameters<typeof installFakeAdmin>[2]}>({
    adminOptions: [{}, {option: true}],
    /** 管理员接口：用例里用到 `admin` 才安装（依赖 `account`：控制台与插件页的作者接口也要在）；要登录成管理员写 `fake.session = "admin"`，种子用 `adminOptions` 传。 */
    admin: async ({page, fake, account, adminOptions}, use) => {
        void account;
        await use(await installFakeAdmin(page, fake, adminOptions));
    },
    accountOptions: [{}, {option: true}],
    /** 作者与管理员接口：用例里用到 `account` 才安装；登录态由 `fake.session` 决定（`user` 或 `admin`）。 */
    account: async ({page, fake, accountOptions}, use) => {
        await use(await installFakeAccount(page, fake, accountOptions));
    },
    fakeOptions: [{}, {option: true}],
    consoleProblems: [async ({page}, use) => {
        const problems: string[] = [];
        page.on("pageerror", (error) => problems.push(`pageerror: ${error.message}`));
        page.on("console", (message) => {
            if (message.type() !== "error" && message.type() !== "warning") return;
            if (EXPECTED_RESOURCE_FAILURE.test(message.text())) return;
            problems.push(`${message.type()}: ${message.text()}`);
        });
        await use(problems);
        expect(problems).toEqual([]);
    }, {auto: true}],
    fake: [async ({page, fakeOptions}, use) => {
        const fake = await installFakeMarket(page, fakeOptions);
        await use(fake);
        expect({unexpected: fake.unexpected, contractViolations: fake.contractViolations}).toEqual({unexpected: [], contractViolations: []});
    }, {auto: true}],
});

export {expect};

/** 页面能不能横着滚。 */
export const overflows = (page: Page): Promise<boolean> => page.evaluate(() => document.documentElement.scrollWidth > document.documentElement.clientWidth);

/** 列表接口的请求（`GET /catalog/plugins?…`），详情（`/catalog/plugins/<id>`）不混进来。 */
export const listRequests = (fake: FakeMarket): string[] => fake.requests.filter((request) => request.startsWith("GET /catalog/plugins?"));

/** 到了某一页：页根可见，页面过渡落定（过渡期间页面上有新旧两份内容，卡片、块的选择器会同时命中）。 */
export async function arrived(page: Page, name: "home" | "categories" | "plugins" | "plugin-detail" | "publisher" | "not-found" | "console" | "console-plugin" | "admin"): Promise<void> {
    await expect(page.locator(`[data-market-page="${name}"]`)).toBeVisible();
    await expect(page.locator("[data-nb-site-transitioning]")).toHaveCount(0);
}
