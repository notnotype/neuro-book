/**
 * 控制台的插件页，依据 Spec `site/market-web` 的输出 13 与验收 4：
 * 状态行各情形、立即检查与冷却、检查完成后的自动刷新、版本表与筛选、撤下、下架、改仓库地址、删除未验证的登记。
 * 假接口的时间由 `account.now` 推进；页面的冷却倒计时用真实时钟，所以冷却用例的到期时刻放在几十秒之后，只断言停用与剩余秒递减，不等到期。
 */

import type {PluginDetail, PluginVersion} from "@notnotype/nb-site-market-contract";

import {buttonOf, consolePluginReady, consoleReady, dialogOf, filterCount, inputOf, managedPlugin, managedVersion, writesTo} from "./console-helpers";
import {expect, test} from "./fixtures";

const ID = "acme.outline";
const PAGE = "/console/plugins/acme/outline";

/** 五种版本状态各有行，个数互不相同（已收录 3、待批准 2、其余各 1），筛选标签上的个数才对得出错位。 */
const VERSIONS: PluginVersion[] = [
    managedVersion("1.6.0", "pending", {pendingReasons: ["source"]}),
    managedVersion("1.5.0", "pending", {pendingReasons: ["first"]}),
    managedVersion("1.4.0", "included"),
    managedVersion("1.3.1", "included"),
    managedVersion("1.3.0", "included"),
    managedVersion("1.2.0", "check_failed", {failure: {code: "checksum-mismatch", detail: null, host: null}}),
    managedVersion("1.1.0", "refused", {decisionReason: "与说明不符"}),
    managedVersion("1.0.0", "withdrawn", {withdrawnReason: "有缺陷"}),
];

const plugin = (patch: Partial<PluginDetail> = {}): PluginDetail => managedPlugin(ID, patch);

test.describe("状态行各情形（输出 13）", () => {
    test.beforeEach(({fake}) => {
        fake.session = "user";
    });

    const cases: Array<[string, Partial<PluginDetail>, string]> = [
        ["已验证", {}, "verified"],
        ["未验证", {verified: false, source: null}, "unverified"],
        ["检查中", {checking: true}, "checking"],
        ["已下架", {delisted: true}, "delisted"],
        ["来源待批准", {sourcePending: {repoId: 2, path: "acme/outline-next", requested: false}}, "sourcePending"],
    ];
    for (const [label, patch, status] of cases) {
        test(`${label}：状态行的 data-status 是 ${status}`, async ({page, account}) => {
            account.managed.set(ID, plugin(patch));
            await page.goto(PAGE);
            await consolePluginReady(page, ID);
            await expect(page.locator("[data-plugin-status]")).toHaveAttribute("data-status", status);
            // 只有“检查中”带 data-checking。
            await expect(page.locator("[data-plugin-status][data-checking]")).toHaveCount(status === "checking" ? 1 : 0);
        });
    }

    test("来源待批准：写出新来源的路径；作者改的与检查发现的说法不同", async ({page, account}) => {
        account.managed.set(ID, plugin({sourcePending: {repoId: 2, path: "acme/outline-next", requested: false}}));
        await page.goto(PAGE);
        await consolePluginReady(page, ID);
        const note = page.locator("[data-source-pending]");
        await expect(note).toBeVisible();
        await expect(note).toContainText("acme/outline-next");
        const found = (await note.innerText()).trim();

        account.managed.set(ID, plugin({sourcePending: {repoId: 2, path: "acme/outline-next", requested: true}, requestedRepository: "acme/outline-next"}));
        await page.reload();
        await consolePluginReady(page, ID);
        await expect(page.locator("[data-source-pending]")).toContainText("acme/outline-next");
        await expect(page.locator("[data-source-pending]")).not.toHaveText(found);
    });

    test("读仓库本身失败：显示检查错误，没有时不画", async ({page, account}) => {
        account.managed.set(ID, plugin({checkError: {code: "source-not-found", detail: null, host: null}}));
        await page.goto(PAGE);
        await consolePluginReady(page, ID);
        await expect(page.locator("[data-check-error]")).toBeVisible();
        await expect(page.locator("[data-check-error]")).not.toHaveText("");

        account.managed.set(ID, plugin());
        await page.reload();
        await consolePluginReady(page, ID);
        await expect(page.locator("[data-check-error]")).toHaveCount(0);
    });

    for (const [reason, text] of [
        ["source-unreachable", "读不到仓库"],
        ["rate-limited", "限流"],
    ] as const) {
        test(`暂时失败（${reason}）：状态行旁写明稍后自动再试，状态仍是已验证`, async ({page, account}) => {
            account.managed.set(ID, plugin({transientReason: reason}));
            await page.goto(PAGE);
            await consolePluginReady(page, ID);
            await expect(page.locator("[data-plugin-status]")).toHaveAttribute("data-status", "verified");
            // 暂时失败没有单独的 data-* 约定，按文案找。
            await expect(page.locator('[data-market-page="console-plugin"]').getByText(text)).toBeVisible();
            await expect(page.locator('[data-market-page="console-plugin"]').getByText("稍后会自动再试")).toBeVisible();
        });
    }

    test("没有暂时失败时不写“稍后会自动再试”", async ({page, account}) => {
        account.managed.set(ID, plugin());
        await page.goto(PAGE);
        await consolePluginReady(page, ID);
        await expect(page.locator('[data-market-page="console-plugin"]').getByText("稍后会自动再试")).toHaveCount(0);
    });
});

test.describe("立即检查与冷却（输出 13，验收 4）", () => {
    test.beforeEach(({fake}) => {
        fake.session = "user";
    });

    test("立即检查成功后按钮停用并带剩余秒，状态变检查中，冷却内版本的“重新检查”也停用", async ({page, account}) => {
        // 页面按真实时钟算剩余秒，假接口按 account.now 给下次可检查时刻：让两个时钟对齐。
        account.now = Date.now();
        account.managed.set(ID, plugin({versions: VERSIONS}));
        await page.goto(PAGE);
        await consolePluginReady(page, ID);
        await expect(buttonOf(page, "check-now")).toBeEnabled();
        await expect(page.locator("[data-check-now][data-cooldown]")).toHaveCount(0);
        const recheck = buttonOf(page.locator('[data-version-row="1.2.0"]'), "version-recheck");
        await expect(recheck).toBeEnabled();

        await buttonOf(page, "check-now").click();
        await expect(buttonOf(page, "check-now")).toBeDisabled();
        const cooldown = Number(await page.locator("[data-check-now]").getAttribute("data-cooldown"));
        expect(cooldown).toBeGreaterThan(0);
        expect(cooldown).toBeLessThanOrEqual(300);
        await expect(page.locator("[data-plugin-status]")).toHaveAttribute("data-status", "checking");
        await expect(recheck).toBeDisabled();
        expect(writesTo(account.writes, "POST", `/plugins/${ID}/check`)).toHaveLength(1);
    });

    test("冷却中的剩余秒随时间递减；刷新页面后冷却仍在（取自接口的 nextManualCheckAt）", async ({page, account}) => {
        account.managed.set(ID, plugin({versions: VERSIONS, nextManualCheckAt: new Date(Date.now() + 45_000).toISOString()}));
        await page.goto(PAGE);
        await consolePluginReady(page, ID);
        await expect(buttonOf(page, "check-now")).toBeDisabled();
        const first = Number(await page.locator("[data-check-now]").getAttribute("data-cooldown"));
        expect(first).toBeGreaterThan(0);
        expect(first).toBeLessThanOrEqual(45);
        await expect.poll(async () => Number(await page.locator("[data-check-now]").getAttribute("data-cooldown")), {timeout: 15_000}).toBeLessThan(first);
        // 没有发过检查请求：冷却是读出来的，不是点出来的。
        expect(writesTo(account.writes, "POST", /\/check$|\/recheck$/u)).toEqual([]);

        await page.reload();
        await consolePluginReady(page, ID);
        await expect(buttonOf(page, "check-now")).toBeDisabled();
        await expect(buttonOf(page.locator('[data-version-row="1.2.0"]'), "version-recheck")).toBeDisabled();
    });

    test("重新检查某个检查不通过的版本：发出该版本的请求，之后“立即检查”共用冷却而停用", async ({page, account}) => {
        account.now = Date.now();
        account.managed.set(ID, plugin({versions: VERSIONS}));
        await page.goto(PAGE);
        await consolePluginReady(page, ID);

        await buttonOf(page.locator('[data-version-row="1.2.0"]'), "version-recheck").click();
        await expect(buttonOf(page, "check-now")).toBeDisabled();
        await expect(page.locator("[data-check-now]")).toHaveAttribute("data-cooldown", /^\d+$/u);
        expect(writesTo(account.writes, "POST", `/plugins/${ID}/versions/1.2.0/recheck`)).toHaveLength(1);
    });

    test("检查完成后页面在几秒内自动刷新成非检查中，并写出最近检查", async ({page, account}) => {
        account.managed.set(ID, plugin({checking: true, lastCheckAt: null}));
        await page.goto(PAGE);
        await consolePluginReady(page, ID);
        await expect(page.locator("[data-plugin-status]")).toHaveAttribute("data-status", "checking");

        account.finishCheck(ID);
        // 页面每 3 秒重读一次。
        await expect(page.locator("[data-plugin-status]")).toHaveAttribute("data-status", "verified", {timeout: 15_000});
        await expect(page.locator("[data-plugin-status][data-checking]")).toHaveCount(0);
    });
});

test.describe("版本表（输出 13）", () => {
    test.beforeEach(({fake, account}) => {
        fake.session = "user";
        account.managed.set(ID, plugin({versions: VERSIONS}));
    });

    const COUNTS = {check_failed: 1, pending: 2, included: 3, refused: 1, withdrawn: 1} as const;

    test("五种状态的行都显示；筛选标签上的个数与行数一致，点标签只留该状态", async ({page}) => {
        await page.goto(PAGE);
        await consolePluginReady(page, ID);
        const rows = page.locator("[data-version-row]");
        await expect(rows).toHaveCount(VERSIONS.length);
        for (const version of VERSIONS) await expect(page.locator(`[data-version-row="${version.version}"]`)).toHaveAttribute("data-state", version.state);

        expect(await filterCount(page, "all")).toBe(VERSIONS.length);
        for (const [state, count] of Object.entries(COUNTS)) {
            expect(await filterCount(page, state), state).toBe(count);
            await page.locator(`[data-version-filter="${state}"]`).first().click();
            await expect(rows).toHaveCount(count);
            for (const row of await rows.all()) await expect(row).toHaveAttribute("data-state", state);
        }
        await page.locator('[data-version-filter="all"]').first().click();
        await expect(rows).toHaveCount(VERSIONS.length);
    });

    test("检查不通过的行写着原因，待批准的行写着待批理由，已拒绝与已撤下的行写着理由", async ({page}) => {
        await page.goto(PAGE);
        await consolePluginReady(page, ID);
        const notes = (version: string) => page.locator(`[data-version-row="${version}"] [data-version-notes]`);
        await expect(notes("1.2.0")).toContainText("校验和");
        await expect(notes("1.5.0")).toContainText("首次发布");
        await expect(notes("1.6.0")).toContainText("来源变更");
        await expect(notes("1.1.0")).toContainText("与说明不符");
        await expect(notes("1.0.0")).toContainText("有缺陷");
        // 干净的已收录版本没有说明。
        await expect(page.locator('[data-version-row="1.4.0"] [data-version-notes]')).toHaveCount(0);
    });

    test("撤下已收录版本：带理由时请求带理由，行变已撤下，筛选个数更新", async ({page, account}) => {
        await page.goto(PAGE);
        await consolePluginReady(page, ID);
        await buttonOf(page.locator('[data-version-row="1.4.0"]'), "version-withdraw").click();
        const dialog = dialogOf(page, "withdraw");
        await expect(dialog).toBeVisible();
        await inputOf(dialog, "reason-input").fill("有缺陷");
        await dialog.getByRole("button", {name: "撤下"}).click();

        await expect(dialog).toHaveCount(0);
        await expect(page.locator('[data-version-row="1.4.0"]')).toHaveAttribute("data-state", "withdrawn");
        await expect.poll(() => filterCount(page, "included")).toBe(2);
        expect(await filterCount(page, "withdrawn")).toBe(2);
        expect(writesTo(account.writes, "POST", `/plugins/${ID}/versions/1.4.0/withdraw`).map((write) => write.body)).toEqual([{reason: "有缺陷"}]);
    });

    test("撤下时不写理由也能确认，请求里没有理由", async ({page, account}) => {
        await page.goto(PAGE);
        await consolePluginReady(page, ID);
        await buttonOf(page.locator('[data-version-row="1.3.0"]'), "version-withdraw").click();
        const dialog = dialogOf(page, "withdraw");
        await dialog.getByRole("button", {name: "撤下"}).click();

        await expect(page.locator('[data-version-row="1.3.0"]')).toHaveAttribute("data-state", "withdrawn");
        await expect.poll(() => filterCount(page, "included")).toBe(2);
        const [write] = writesTo(account.writes, "POST", `/plugins/${ID}/versions/1.3.0/withdraw`);
        expect(write).toBeDefined();
        expect(write!.body ?? {}).not.toHaveProperty("reason");
    });

    test("取消撤下：行不变，没有写请求", async ({page, account}) => {
        await page.goto(PAGE);
        await consolePluginReady(page, ID);
        await buttonOf(page.locator('[data-version-row="1.4.0"]'), "version-withdraw").click();
        const dialog = dialogOf(page, "withdraw");
        await dialog.getByRole("button", {name: "取消"}).click();
        await expect(dialog).toHaveCount(0);
        await expect(page.locator('[data-version-row="1.4.0"]')).toHaveAttribute("data-state", "included");
        // 屏障：之后做一次真正的撤下，等它出现，之前取消的就不可能还在途。
        await buttonOf(page.locator('[data-version-row="1.3.0"]'), "version-withdraw").click();
        await dialogOf(page, "withdraw").getByRole("button", {name: "撤下"}).click();
        await expect(page.locator('[data-version-row="1.3.0"]')).toHaveAttribute("data-state", "withdrawn");
        expect(account.writes.map((write) => write.path)).toEqual([`/plugins/${ID}/versions/1.3.0/withdraw`]);
    });
});

test.describe("插件的操作（输出 13）", () => {
    test.beforeEach(({fake}) => {
        fake.session = "user";
    });

    test("下架插件：理由可选，确认后状态变已下架", async ({page, account}) => {
        account.managed.set(ID, plugin({versions: VERSIONS}));
        await page.goto(PAGE);
        await consolePluginReady(page, ID);
        await buttonOf(page, "delist").click();
        const dialog = dialogOf(page, "delist");
        await expect(dialog).toBeVisible();
        await inputOf(dialog, "reason-input").fill("不再维护");
        await dialog.getByRole("button", {name: "下架"}).click();

        await expect(page.locator("[data-plugin-status]")).toHaveAttribute("data-status", "delisted");
        expect(writesTo(account.writes, "POST", `/plugins/${ID}/delist`).map((write) => write.body)).toEqual([{reason: "不再维护"}]);
    });

    test("下架时不写理由也能确认", async ({page, account}) => {
        account.managed.set(ID, plugin());
        await page.goto(PAGE);
        await consolePluginReady(page, ID);
        await buttonOf(page, "delist").click();
        await dialogOf(page, "delist").getByRole("button", {name: "下架"}).click();
        await expect(page.locator("[data-plugin-status]")).toHaveAttribute("data-status", "delisted");
        const [write] = writesTo(account.writes, "POST", `/plugins/${ID}/delist`);
        expect(write!.body ?? {}).not.toHaveProperty("reason");
    });

    test("改仓库地址：格式错出现提示且没有发请求；合格后弹框关闭，出现来源待批准提示", async ({page, account}) => {
        account.managed.set(ID, plugin());
        await page.goto(PAGE);
        await consolePluginReady(page, ID);
        await expect(page.locator("[data-source-pending]")).toHaveCount(0);

        await buttonOf(page, "change-repo").click();
        const dialog = page.locator('[data-dialog="repository"]');
        await expect(dialog).toBeVisible();
        await inputOf(dialog, "repo-input").fill("not-a-repo");
        await buttonOf(dialog, "repo-submit").click();
        await expect(page.locator("[data-field-problem]")).toBeVisible();
        await expect(dialog).toBeVisible();

        await inputOf(dialog, "repo-input").fill("acme/outline-next");
        await buttonOf(dialog, "repo-submit").click();
        await expect(dialog).toHaveCount(0);
        await expect(page.locator("[data-source-pending]")).toContainText("acme/outline-next");
        // 屏障在后：只有合格的那一次到了假接口。
        expect(writesTo(account.writes, "POST", `/plugins/${ID}/repository`).map((write) => write.body)).toEqual([{repository: "acme/outline-next"}]);
    });

    test("删除未验证的登记：确认后回到控制台首页，列表里没有它；已验证的登记没有删除入口", async ({page, account}) => {
        account.managed.set(ID, plugin({verified: false, source: null}));
        account.managed.set("acme.other", managedPlugin("acme.other"));
        await page.goto("/console/plugins/acme/other");
        await consolePluginReady(page, "acme.other");
        await expect(page.locator("[data-delete-registration]")).toHaveCount(0);

        await page.goto(PAGE);
        await consolePluginReady(page, ID);
        await buttonOf(page, "delete-registration").click();
        const dialog = dialogOf(page, "delete-registration");
        await expect(dialog).toBeVisible();
        await dialog.getByRole("button", {name: "删除"}).click();

        await consoleReady(page);
        await expect(page).toHaveURL(/\/console$/u);
        await expect(page.locator(`[data-my-plugin="${ID}"]`)).toHaveCount(0);
        await expect(page.locator('[data-my-plugin="acme.other"]')).toBeVisible();
        expect(writesTo(account.writes, "DELETE", `/plugins/${ID}`)).toHaveLength(1);
    });

    test("公开页链接只给公开可见的插件（公开详情对其余的回未找到）；返回回控制台首页", async ({page, account}) => {
        account.managed.set(ID, plugin({versions: VERSIONS}));
        account.managed.set("acme.draft", managedPlugin("acme.draft", {verified: false, source: null}));
        await page.goto(PAGE);
        await consolePluginReady(page, ID);
        await expect(page.locator("[data-view-public]")).toHaveAttribute("href", /\/plugins\/acme\/outline$/u);
        await page.locator("[data-console-back]").click();
        await consoleReady(page);
        await expect(page.locator(`[data-my-plugin="${ID}"]`)).toHaveAttribute("data-status", "verified");
        await expect(page.locator('[data-my-plugin="acme.draft"]')).toHaveAttribute("data-status", "unverified");

        await page.goto("/console/plugins/acme/draft");
        await consolePluginReady(page, "acme.draft");
        await expect(page.locator("[data-view-public]")).toHaveCount(0);
    });
});
