import {expect, test as base} from "@playwright/test";

import {fakeNovels, type FakeNovels} from "./fake-api";

/** 每个用例带一份假接口，缺省匿名；要登录时改 `fake.session` 再打开页面。 */
export const test = base.extend<{fake: FakeNovels}>({
    fake: [async ({page}, use) => {
        const fake = await fakeNovels(page);
        await use(fake);
        expect({unexpected: fake.unexpected, contractViolations: fake.contractViolations}).toEqual({unexpected: [], contractViolations: []});
    }, {auto: true}],
});

export {expect};
