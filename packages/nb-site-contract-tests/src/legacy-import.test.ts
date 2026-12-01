/**
 * 旧站数据导入的黑盒合同（docs/specs/site/legacy-import.md 输出 1、2、4 到 8，验收 1、2，Smoke）：用合成的旧站快照
 * （`testing/legacy-snapshot.ts`）跑真实 `nb-site` 进程的 `legacy-precheck` 与 `legacy-import`，导入之后起服务，只经 HTTP 看结果。
 *
 * 本文件测不到、在别处的：
 * - 输出 3、验收 3（导入中途出错时库里没有账号，重跑成功）：要让写入在中途失败，在账号包的 `legacy/write.test.ts`。
 * - 输出 9 的“输出里不含密码哈希与码”、写完按快照核对条数：在账号包的 `commands/legacy-import.test.ts` 与 `legacy/write.test.ts`。
 * - 快照读不了（`snapshot_unreadable`）与不支持的数据（GitHub 身份、邀请码）：在账号包的 `legacy/snapshot.test.ts`、
 *   `legacy/precheck.test.ts`。
 *
 * 时间预算：建快照、跑命令、起进程放在 `beforeAll` 里；用例只发请求。超出 200 毫秒的用例在旁边写明原因。
 */

import {beforeAll, describe, expect, it} from "bun:test";
import {join} from "node:path";
import {Value} from "typebox/value";

import {ErrorBody, IDENTITY_PATHS, LoginResponse, MeResponse, RegisterResponse} from "@notnotype/nb-site-identity-contract";

import {cookieJar, createAdmin, IDENTITY_SITE_ENV, identityRequest, login} from "./testing/identity";
import {legacyHash, writeLegacySnapshot, type LegacySnapshotContent} from "./testing/legacy-snapshot";
import {useSiteSandbox, type CommandResult, type JsonResponse, type SiteProcess} from "./testing/site";

const sandbox = useSiteSandbox("nb-site-contract-tests legacy-import.test.ts");

const SETUP_TIMEOUT_MS = 30_000;
const TERMS_VERSION = "2026-11-20";
const DAY_MS = 86_400_000;
/** 毫秒不为零，旧站的时间写法里带毫秒。 */
const CREATED = Date.UTC(2026, 6, 3, 9, 15, 30, 250);

const PASSWORDS = {
    founder: "founder-PW-r7Kq21",
    alice: "alice-PW-m3Ty88",
    carol: "carol-PW-w9Lp05",
    dave: "dave-PW-b2Hs64",
    member: "member-PW-k4Vd19",
} as const;

/** 旧 id 里最大的一个；id 3、6 是空洞。 */
const MAX_LEGACY_ID = 7;

/**
 * 干净的旧库：一个管理员、一个用了注册码的用户、一个用户名含大写的用户、一个停用的用户、一个没有密码的用户；用完的、停用的、
 * 过期的、还剩两次的、不限次的、还没到过期时间的六个注册码。id 有空洞（用户的 3、6，码的 4）。
 */
async function cleanContent(): Promise<LegacySnapshotContent> {
    return {
        users: [
            {id: 1, username: "Founder", displayName: "创始人", passwordHash: await legacyHash(PASSWORDS.founder), role: "admin", createdAt: CREATED, lastLoginAt: CREATED + DAY_MS},
            {id: 2, username: "alice", displayName: "Alice", passwordHash: await legacyHash(PASSWORDS.alice), createdAt: CREATED + DAY_MS, registrationCodeId: 1},
            {id: 4, username: "Carol_X", passwordHash: await legacyHash(PASSWORDS.carol), createdAt: CREATED + 2 * DAY_MS, registrationCodeId: 5},
            {id: 5, username: "dave", displayName: "Dave", passwordHash: await legacyHash(PASSWORDS.dave), status: "disabled", createdAt: CREATED + 3 * DAY_MS},
            {id: MAX_LEGACY_ID, username: "nopassword", passwordHash: null, createdAt: CREATED + 4 * DAY_MS},
        ],
        registrationCodes: [
            {id: 1, code: "OLD-USED-UP", maxUses: 1, usedCount: 1, createdById: 1, createdAt: CREATED},
            {id: 2, code: "OLD-DISABLED", note: "停用的", maxUses: null, usedCount: 0, disabledAt: CREATED + DAY_MS, createdById: 1, createdAt: CREATED},
            {id: 3, code: "OLD-EXPIRED", maxUses: null, usedCount: 0, expiresAt: Date.UTC(2026, 7, 1), createdById: 1, createdAt: CREATED},
            {id: 5, code: "OLD-TWO-LEFT", maxUses: 3, usedCount: 1, createdById: 1, createdAt: CREATED},
            {id: 6, code: "OLD-OPEN", maxUses: null, usedCount: 0, createdById: 1, createdAt: CREATED},
            {id: 7, code: "OLD-NOT-YET-EXPIRED", maxUses: null, usedCount: 0, expiresAt: Date.UTC(2099, 0, 1), createdById: 1, createdAt: CREATED},
        ],
    };
}

const rejected = (code: string, status: number) => ({status, body: {error: {code}}});

/** 失败的响应：形状合 `ErrorBody`，再比状态码与体。 */
function failure(response: JsonResponse): {readonly status: number; readonly body: unknown} {
    expect(Value.Check(ErrorBody, response.body)).toBe(true);
    return {status: response.status, body: response.body};
}

/** 命令非零退出时把两路输出带进错误，`beforeAll` 里用。 */
function mustSucceed(what: string, result: CommandResult): void {
    if (result.exitCode !== 0) throw new Error(`${what} exited ${String(result.exitCode)}\nstderr:\n${result.stderr}\nstdout:\n${result.stdout}`);
}

describe("合成旧库导入之后（输出 4 到 8，验收 1，Smoke）", () => {
    let precheck: CommandResult;
    let imported: CommandResult;
    let site: SiteProcess;
    let address = 0;
    /** 每次请求一个来源地址：登录与注册按来源限流（`site.accounts` 输出 19），这一组不测限流。 */
    const from = () => `198.51.100.${String(++address)}`;
    let serial = 0;

    beforeAll(async () => {
        const snapshot = join(sandbox.root, "clean-snapshot.db");
        writeLegacySnapshot(snapshot, await cleanContent());
        const dataDir = await sandbox.dataDir();
        precheck = await sandbox.run("legacy-precheck", {dataDir, args: [snapshot]});
        imported = await sandbox.run("legacy-import", {dataDir, args: [snapshot]});
        mustSucceed("legacy-import", imported);
        site = await sandbox.start({dataDir, env: IDENTITY_SITE_ENV});
    }, SETUP_TIMEOUT_MS);

    function register(code: string): Promise<JsonResponse> {
        serial += 1;
        const username = `newcomer${String(serial)}`;
        return identityRequest(site.url, IDENTITY_PATHS.register, {
            method: "POST",
            from: from(),
            body: {username, email: `${username}@example.com`, password: PASSWORDS.member, registrationCode: code, termsVersion: TERMS_VERSION, overseasStorage: true},
        });
    }

    it("干净的旧库：legacy-precheck 与 legacy-import 都以 0 退出（输出 1、2）", () => {
        expect({precheck: precheck.exitCode, imported: imported.exitCode}).toEqual({precheck: 0, imported: 0});
    });

    // 超出 200 毫秒的预算：四次登录各算一次旧格式的哈希（换成新格式时再算一次）。
    it("原密码与不分大小写的用户名都能登录；id 等于旧 id；me 里邮箱待补、受同意门槛约束（输出 4、7，验收 1，Smoke）", async () => {
        for (const [identifier, password, id] of [
            ["carol_x", PASSWORDS.carol, 4],
            ["CAROL_X", PASSWORDS.carol, 4],
            ["Alice", PASSWORDS.alice, 2],
        ] as const) {
            const response = await login(site.url, identifier, password, {from: from()});
            expect({identifier, status: response.status}).toEqual({identifier, status: 200});
            expect(Value.Check(LoginResponse, response.body)).toBe(true);
            expect((response.body as LoginResponse).user).toMatchObject({id, role: "user"});
        }

        const jar = cookieJar();
        const signedIn = await login(site.url, "Carol_X", PASSWORDS.carol, {from: from(), jar});
        expect(signedIn.status).toBe(200);
        const me = await identityRequest(site.url, IDENTITY_PATHS.me, {from: from(), jar});
        expect(me.status).toBe(200);
        expect(Value.Check(MeResponse, me.body)).toBe(true);
        expect(me.body).toMatchObject({id: 4, username: "carol_x", emailPending: true, consentRequired: true, hasPassword: true});
    });

    // 超出 200 毫秒的预算：两次登录各算一次旧格式的哈希。
    it("停用的账号对的密码登录得 account_banned；管理员仍是管理员，id 是旧 id（输出 5、7）", async () => {
        expect(failure(await login(site.url, "dave", PASSWORDS.dave, {from: from()}))).toEqual(rejected("account_banned", 403));
        const founder = await login(site.url, "founder", PASSWORDS.founder, {from: from()});
        expect(founder.status).toBe(200);
        expect((founder.body as LoginResponse).user).toMatchObject({id: 1, role: "admin", displayName: "创始人"});
    });

    // 超出 200 毫秒的预算：每次注册算一次新密码的哈希。
    it("用完的、停用的、过期的注册码注册得 registration_code_invalid；还剩两次的码能用两次、第三次被拒；还没到过期时间的码能用（输出 6）", async () => {
        for (const code of ["OLD-USED-UP", "OLD-DISABLED", "OLD-EXPIRED"]) {
            expect({code, ...failure(await register(code))}).toEqual({code, ...rejected("registration_code_invalid", 422)});
        }
        expect((await register("OLD-TWO-LEFT")).status).toBe(200);
        expect((await register("OLD-TWO-LEFT")).status).toBe(200);
        expect(failure(await register("OLD-TWO-LEFT"))).toEqual(rejected("registration_code_invalid", 422));
        expect((await register("OLD-NOT-YET-EXPIRED")).status).toBe(200);
    });

    // 超出 200 毫秒的预算：注册算一次新密码的哈希。
    it("导入之后新注册的账号 id 大于所有旧 id（输出 7）", async () => {
        const response = await register("OLD-OPEN");
        expect(response.status).toBe(200);
        expect(Value.Check(RegisterResponse, response.body)).toBe(true);
        expect((response.body as RegisterResponse).user.id).toBeGreaterThan(MAX_LEGACY_ID);
    });

    it("占位邮箱加正确的密码登录得 invalid_credentials（输出 8）", async () => {
        expect(failure(await login(site.url, "u2@placeholder.invalid", PASSWORDS.alice, {from: from()}))).toEqual(rejected("invalid_credentials", 401));
    });
});

describe("导入的前提（输出 1、2，验收 2）", () => {
    let notEmpty: CommandResult;
    let dirtyPrecheck: CommandResult;
    let dirtyImport: CommandResult;
    let cleanAfterDirty: CommandResult;

    beforeAll(async () => {
        const clean = join(sandbox.root, "clean-snapshot-2.db");
        writeLegacySnapshot(clean, await cleanContent());

        const withAdmin = await sandbox.dataDir();
        await createAdmin(sandbox, withAdmin, ["already", "already@example.com"], "already-PW-s8Fn37");
        notEmpty = await sandbox.run("legacy-import", {dataDir: withAdmin, args: [clean]});

        // 旧站允许 `Bob` 与 `bob` 并存、允许 `-`；新站的用户名规则与小写唯一都不收（`site.accounts` 字段规则）。
        const dirty = join(sandbox.root, "dirty-snapshot.db");
        const hash = await legacyHash(PASSWORDS.member);
        writeLegacySnapshot(dirty, {
            users: [
                {id: 1, username: "Bob", passwordHash: hash, createdAt: CREATED},
                {id: 2, username: "bob", passwordHash: hash, createdAt: CREATED},
                {id: 3, username: "bad-name", passwordHash: hash, createdAt: CREATED},
                {id: 4, username: "fine_name", passwordHash: hash, createdAt: CREATED},
            ],
        });
        const dataDir = await sandbox.dataDir();
        dirtyPrecheck = await sandbox.run("legacy-precheck", {dataDir, args: [dirty]});
        dirtyImport = await sandbox.run("legacy-import", {dataDir, args: [dirty]});
        // 被拒的导入之后库里没有账号：同一个数据目录照样能导入干净的旧库，不得 target_not_empty。
        cleanAfterDirty = await sandbox.run("legacy-import", {dataDir, args: [clean]});
    }, SETUP_TIMEOUT_MS);

    it("库里已有账号（先跑过 create-admin）时导入得 target_not_empty（输出 2）", () => {
        expect({exitCode: notEmpty.exitCode, code: notEmpty.failure?.code}).toEqual({exitCode: 1, code: "target_not_empty"});
    });

    it("旧库里有 Bob 与 bob、一个含 - 的用户名：legacy-precheck 以非零码退出并列出这三个用户名（输出 1，验收 2）", () => {
        expect(dirtyPrecheck.exitCode).not.toBe(0);
        expect(dirtyPrecheck.failure?.code).toBe("precheck_failed");
        const listed = dirtyPrecheck.logs.filter((line) => line.event === "legacy_import.issue").map((line) => line.username);
        expect([...new Set(listed)].sort()).toEqual(["Bob", "bad-name", "bob"]);
    });

    it("同一个旧库导入得 precheck_failed，库里没有账号：随后同一个数据目录能导入干净的旧库（输出 2，验收 2）", () => {
        expect({exitCode: dirtyImport.exitCode, code: dirtyImport.failure?.code}).toEqual({exitCode: 1, code: "precheck_failed"});
        expect(cleanAfterDirty.exitCode).toBe(0);
    });
});
