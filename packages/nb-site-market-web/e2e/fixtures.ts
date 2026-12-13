import {expect, test as base} from "@playwright/test";

import {installFakeAccount, type FakeAccount} from "./fake-account";
import {installFakeMarket, type FakeMarket, type FakeMarketOptions} from "./fake-api";

/**
 * 每个用例带一份假接口，缺省匿名、没有精选。要登录或预置精选时，先改 `fake`（`fake.session`、`fake.featured`）再打开页面。
 * 用例结束时断言页面没有发出没准备的请求，也没有收到对不上合同的回应。
 */
export const test = base.extend<{fake: FakeMarket; fakeOptions: FakeMarketOptions; account: FakeAccount; accountOptions: Parameters<typeof installFakeAccount>[2]}>({
    accountOptions: [{}, {option: true}],
    /** 作者与管理员接口：用例里用到 `account` 才安装；登录态由 `fake.session` 决定（`user` 或 `admin`）。 */
    account: async ({page, fake, accountOptions}, use) => {
        await use(await installFakeAccount(page, fake, accountOptions));
    },
    fakeOptions: [{}, {option: true}],
    fake: [async ({page, fakeOptions}, use) => {
        const fake = await installFakeMarket(page, fakeOptions);
        await use(fake);
        expect({unexpected: fake.unexpected, contractViolations: fake.contractViolations}).toEqual({unexpected: [], contractViolations: []});
    }, {auto: true}],
});

export {expect};
