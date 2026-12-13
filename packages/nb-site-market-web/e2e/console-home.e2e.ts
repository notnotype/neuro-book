/**
 * 控制台首页的发布者名与登记插件，依据 Spec `site/market-web` 的输出 12、13 与验收 4：
 * 占名与名额、本地检查先于请求、服务端失败码显示在输入旁；登记的本地检查、成功后进插件页、失败说明与没有发布者名的提示。
 */

import type {FakeAccount} from "./fake-account";
import {buttonOf, consoleReady, consolePluginReady, inputOf, managedPlugin, writesTo} from "./console-helpers";
import {expect, test} from "./fixtures";

const posts = (account: FakeAccount, path: string) => writesTo(account.writes, "POST", path);

test.describe("发布者名（输出 12）", () => {
    test.beforeEach(({fake}) => {
        fake.session = "user";
    });

    test("占用成功：出现名牌，空位少一个，请求只带名字", async ({page, account}) => {
        account.publishers.length = 0;
        await page.goto("/console");
        await consoleReady(page);
        await expect(page.locator("[data-publisher-card]")).toHaveCount(0);
        await expect(page.locator("[data-publisher-slot]")).toHaveCount(3);

        await inputOf(page, "publisher-input").fill("newname");
        await buttonOf(page, "publisher-claim").click();
        const card = page.locator('[data-publisher-card="newname"]');
        await expect(card).toBeVisible();
        await expect(card).toHaveAttribute("data-state", "active");
        await expect(page.locator("[data-publisher-slot]")).toHaveCount(2);
        expect(posts(account, "/publishers").map((write) => write.body)).toEqual([{name: "newname"}]);
        // 占名成功后输入清空，可以接着占下一个。
        await expect(inputOf(page, "publisher-input")).toHaveValue("");
    });

    test("还有空位时有输入与占用按钮；占满 3 个后名牌是 3 块，没有输入也没有占用按钮", async ({page, account}) => {
        account.publishers.splice(0, account.publishers.length, ...["acme", "muer"].map((name) => ({name, state: "active" as const, createdAt: "2026-08-02T12:00:00.000Z"})));
        await page.goto("/console");
        await consoleReady(page);
        await expect(page.locator("[data-publisher-slot]")).toHaveCount(1);
        await expect(inputOf(page, "publisher-input")).toBeVisible();

        await inputOf(page, "publisher-input").fill("linyu");
        await buttonOf(page, "publisher-claim").click();
        await expect(page.locator("[data-publisher-card]")).toHaveCount(3);
        await expect(page.locator("[data-publisher-slot]")).toHaveCount(0);
        // 占满的那一刻页面已经重画，再断言没有输入。
        await expect(inputOf(page, "publisher-input")).toHaveCount(0);
        await expect(buttonOf(page, "publisher-claim")).toHaveCount(0);
    });

    test("冻结的名牌标为 frozen", async ({page, account}) => {
        account.publishers.splice(0, account.publishers.length, {name: "acme", state: "frozen", createdAt: "2026-08-02T12:00:00.000Z"});
        await page.goto("/console");
        await consoleReady(page);
        await expect(page.locator('[data-publisher-card="acme"]')).toHaveAttribute("data-state", "frozen");
    });

    for (const [label, name] of [
        ["含大写", "Acme"],
        ["保留名 nbook", "nbook"],
    ] as const) {
        test(`本地检查：${label}时出现提示，没有发请求；改成合格的名字后才发出这一次请求`, async ({page, account}) => {
            account.publishers.length = 0;
            await page.goto("/console");
            await consoleReady(page);

            await inputOf(page, "publisher-input").fill(name);
            await buttonOf(page, "publisher-claim").click();
            await expect(page.locator("[data-field-problem]")).toBeVisible();
            await expect(page.locator("[data-publisher-card]")).toHaveCount(0);

            // 屏障：再走一次同一条路径的合格提交，等它的结果出现，之前被拦的名字就不可能在途。
            await inputOf(page, "publisher-input").fill("okname");
            await buttonOf(page, "publisher-claim").click();
            await expect(page.locator('[data-publisher-card="okname"]')).toBeVisible();
            expect(posts(account, "/publishers").map((write) => write.body)).toEqual([{name: "okname"}]);
            await expect(page.locator("[data-field-problem]")).toHaveCount(0);
        });
    }

    test("输入框最多收 64 个字符：超长的名字打不进去，所以“过长”的本地提示走不到", async ({page, account}) => {
        account.publishers.length = 0;
        await page.goto("/console");
        await consoleReady(page);
        await inputOf(page, "publisher-input").fill("a".repeat(65));
        await expect(inputOf(page, "publisher-input")).toHaveValue("a".repeat(64));
    });

    test("服务端回 publisher_taken：失败说明显示在输入旁，没有新名牌，输入保留", async ({page, account}) => {
        account.publishers.length = 0;
        await page.goto("/console");
        await consoleReady(page);

        await inputOf(page, "publisher-input").fill("taken");
        await buttonOf(page, "publisher-claim").click();
        const failure = page.locator("[data-write-error]");
        await expect(failure).toBeVisible();
        await expect(failure).not.toHaveText("");
        await expect(page.locator("[data-publisher-card]")).toHaveCount(0);
        await expect(inputOf(page, "publisher-input")).toHaveValue("taken");
        expect(posts(account, "/publishers")).toHaveLength(1);
    });

    test("服务端回 publisher_limit 与 publisher_taken 的说明不同，按失败码显示", async ({page, account}) => {
        account.publishers.length = 0;
        account.failures.set("POST /publishers", {error: "publisher_limit", times: 1});
        await page.goto("/console");
        await consoleReady(page);

        await inputOf(page, "publisher-input").fill("taken");
        await buttonOf(page, "publisher-claim").click();
        await expect(page.locator("[data-write-error]")).toBeVisible();
        const limitText = (await page.locator("[data-write-error]").innerText()).trim();

        await buttonOf(page, "publisher-claim").click();
        // 第二次请求回 publisher_taken：说明换了文字。
        await expect.poll(async () => (await page.locator("[data-write-error]").innerText()).trim()).not.toBe(limitText);
        expect(posts(account, "/publishers")).toHaveLength(2);
    });
});

test.describe("登记插件（输出 13，验收 4）", () => {
    test.beforeEach(({fake}) => {
        fake.session = "user";
    });

    test("本地检查：发布者不是自己的、id 格式错、仓库格式错都出现提示且没有发请求；合格后才发出一次", async ({page, account}) => {
        await page.goto("/console");
        await consoleReady(page);
        const form = page.locator("[data-register-form]");
        const submit = (id: string, repo: string) => async () => {
            await inputOf(form, "register-id").fill(id);
            await inputOf(form, "register-repo").fill(repo);
            await buttonOf(form, "register-submit").click();
        };

        for (const [id, repo] of [
            ["beta.tool", "acme/tool"],
            ["Acme.Tool", "acme/tool"],
            ["acmetool", "acme/tool"],
            ["acme.tool", "not-a-repo"],
            ["acme.tool", "https://github.com/acme/tool"],
        ] as const) {
            await submit(id, repo)();
            await expect(page.locator("[data-field-problem]")).toBeVisible();
            await expect(page.locator('[data-market-page="console"]')).toBeVisible();
        }

        await submit("acme.tool", "acme/tool")();
        await consolePluginReady(page, "acme.tool");
        expect(posts(account, "/plugins").map((write) => write.body)).toEqual([{id: "acme.tool", repository: "acme/tool"}]);
    });

    test("登记成功进入该插件页，状态是检查中；回到控制台首页，我的插件里多一行", async ({page, account}) => {
        await page.goto("/console");
        await consoleReady(page);
        await expect(page.locator("[data-my-plugin]")).toHaveCount(0);
        await expect(page.locator("[data-console-empty]")).toBeVisible();

        const form = page.locator("[data-register-form]");
        await inputOf(form, "register-id").fill("acme.outline");
        await inputOf(form, "register-repo").fill("acme/outline");
        await buttonOf(form, "register-submit").click();
        await consolePluginReady(page, "acme.outline");
        await expect(page).toHaveURL(/\/console\/plugins\/acme\/outline$/u);
        await expect(page.locator("[data-plugin-status]")).toHaveAttribute("data-status", "checking");
        await expect(page.locator("[data-plugin-status][data-checking]")).toBeVisible();

        await page.locator("[data-console-back]").click();
        await consoleReady(page);
        const row = page.locator('[data-my-plugin="acme.outline"]');
        await expect(row).toBeVisible();
        await expect(row).toHaveAttribute("data-status", "checking");
        await expect(page.locator("[data-console-empty]")).toHaveCount(0);
        expect(posts(account, "/plugins")).toHaveLength(1);

        // 从行进入同一个插件页。
        await buttonOf(row, "my-plugin-open").click();
        await consolePluginReady(page, "acme.outline");
    });

    test("already_registered：显示失败说明，留在控制台首页，输入保留", async ({page, account}) => {
        account.managed.set("acme.outline", managedPlugin("acme.outline"));
        await page.goto("/console");
        await consoleReady(page);

        const form = page.locator("[data-register-form]");
        await inputOf(form, "register-id").fill("acme.outline");
        await inputOf(form, "register-repo").fill("acme/outline");
        await buttonOf(form, "register-submit").click();
        await expect(page.locator("[data-write-error]")).toBeVisible();
        await expect(page.locator("[data-write-error]")).not.toHaveText("");
        await expect(page.locator('[data-market-page="console"]')).toBeVisible();
        await expect(inputOf(form, "register-id")).toHaveValue("acme.outline");
        expect(posts(account, "/plugins")).toHaveLength(1);
        await expect(page.locator("[data-my-plugin]")).toHaveCount(1);
    });

    test("没有发布者名时只有提示，没有登记表单；占了名之后表单出现", async ({page, account}) => {
        account.publishers.length = 0;
        await page.goto("/console");
        await consoleReady(page);
        await expect(page.locator("[data-register-need-publisher]")).toBeVisible();
        await expect(page.locator("[data-register-form]")).toHaveCount(0);

        await inputOf(page, "publisher-input").fill("newname");
        await buttonOf(page, "publisher-claim").click();
        await expect(page.locator('[data-publisher-card="newname"]')).toBeVisible();
        await expect(page.locator("[data-register-form]")).toBeVisible();
        await expect(page.locator("[data-register-need-publisher]")).toHaveCount(0);
    });
});
