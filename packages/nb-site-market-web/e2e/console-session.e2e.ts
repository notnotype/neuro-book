/**
 * 控制台的会话边界，依据 Spec `site/market-web` 的输出 10、11 与验收 6：
 * 匿名整页跳登录并带回路径、登录回来仍匿名不死循环、条款待补与被封不跳登录、服务不可达可重试、写操作中途 401 保留输入。
 */

import {buttonOf, consoleReady, inputOf, nextOf, stubLogin} from "./console-helpers";
import {expect, test} from "./fixtures";

test.describe("会话边界（输出 10、11，验收 6）", () => {
    test("匿名进控制台整页跳到登录页，next 是原路径加查询串的整体编码", async ({page}) => {
        const logins = await stubLogin(page);
        await page.goto("/console/plugins/acme/outline?tab=versions&x=1");
        await expect.poll(() => logins.length).toBe(1);
        expect(nextOf(logins[0]!)).toBe("/console/plugins/acme/outline?tab=versions&x=1");
        // 整体编码：查询串里的 `&` 不能漏成登录页自己的参数。
        expect(new URL(logins[0]!).searchParams.has("x")).toBe(false);
        await expect(page.locator("[data-login-stub]")).toBeVisible();
    });

    test("管理区同样跳登录并带回路径", async ({page}) => {
        const logins = await stubLogin(page);
        await page.goto("/admin/plugins?from=test");
        await expect.poll(() => logins.length).toBe(1);
        expect(nextOf(logins[0]!)).toBe("/admin/plugins?from=test");
    });

    test("登录回来仍然匿名时停在“登录没有生效”，不再跳登录；点重新登录才再去登录页", async ({page}) => {
        const logins = await stubLogin(page);
        await page.goto("/console");
        await expect.poll(() => logins.length).toBe(1);
        // 等登录页桩真的落下，再发起第二次进入：请求刚被拦下时跳转还在途，第二次 goto 会被它打断。
        await expect(page.locator("[data-login-stub]")).toBeVisible();

        // 同一个标签页再次进入控制台：登录页没有真的让 /me 变成已登录。
        await page.goto("/console");
        await expect(page.locator("[data-gate-loop]")).toBeVisible();
        await expect(page.locator('[data-market-account="console"]')).not.toHaveAttribute("data-gate", "open");
        // 门在显示说明之后才断言没有再跳：说明已经画出，页面的判断早已做完。
        expect(logins).toHaveLength(1);
        await expect(page).toHaveURL(/\/console$/u);

        await buttonOf(page, "gate-login").click();
        await expect.poll(() => logins.length).toBe(2);
        expect(nextOf(logins[1]!)).toBe("/console");
    });

    for (const [session, label] of [
        ["consent_required", "条款待补"],
        ["banned", "被封"],
    ] as const) {
        test(`${label}：不跳登录，门是“现在不能使用”，会话状态行显示`, async ({page, fake}) => {
            const logins = await stubLogin(page);
            fake.session = session;
            await page.goto("/console");
            await expect(page.locator("[data-gate-blocked]")).toBeVisible();
            await expect(page.locator('[data-market-account="console"]')).toHaveAttribute("data-gate", session);
            await expect(page.locator("[data-session]").first()).toHaveAttribute("data-session", session);
            await expect(page.locator("[data-market-session-rail]")).toBeVisible();
            // 没有控制台内容，也没有跳走：会话落定之后再核对登录页没被请求过。
            await expect(page.locator('[data-console-block="publishers"]')).toHaveCount(0);
            expect(logins).toEqual([]);
        });
    }

    test("服务读不到登录状态时给重试，恢复后点重试进入控制台", async ({page, fake}) => {
        const logins = await stubLogin(page);
        fake.session = "unavailable";
        await page.goto("/console");
        await expect(page.locator("[data-gate-unavailable]")).toBeVisible();
        await expect(buttonOf(page, "gate-retry")).toBeVisible();
        expect(logins).toEqual([]);

        fake.session = "user";
        await buttonOf(page, "gate-retry").click();
        await consoleReady(page);
        await expect(page.locator("[data-gate-unavailable]")).toHaveCount(0);
    });

    test("写操作中途 401：保留已填的输入，就地提示登录已过期并给重新登录，不整页跳走", async ({page, fake, account}) => {
        const logins = await stubLogin(page);
        fake.session = "user";
        account.publishers.length = 0;
        account.failures.set("POST /publishers", {error: "unauthenticated"});
        await page.goto("/console");
        await consoleReady(page);

        await inputOf(page, "publisher-input").fill("newname");
        await buttonOf(page, "publisher-claim").click();
        await expect(page.locator("[data-session-expired]")).toBeVisible();
        await expect(buttonOf(page, "reauth")).toBeVisible();
        await expect(inputOf(page, "publisher-input")).toHaveValue("newname");
        await expect(page).toHaveURL(/\/console$/u);
        expect(logins).toEqual([]);
        expect(account.writes.map((write) => `${write.method} ${write.path}`)).toEqual(["POST /publishers"]);

        await buttonOf(page, "reauth").click();
        await expect.poll(() => logins.length).toBe(1);
        expect(nextOf(logins[0]!)).toBe("/console");
    });
});
