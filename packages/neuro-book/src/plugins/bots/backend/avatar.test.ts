/**
 * 头像路由（docs/specs/bots/bots.md 输出 9、11、12、13 与“时序与寿命”）：真实文件与真实的 Hono 路由，`app.request` 发请求。写入之后的
 * 头像版本用真实的 `avatarState` 算（入口里由 bot 服务调同一个函数，再推 `botsChanged`，那一段在 `bots.test.ts`）。
 */

import {afterAll, beforeAll, describe, expect, test} from "bun:test";
import {chmod, copyFile, mkdir, readdir, readFile, rm, symlink, writeFile} from "node:fs/promises";
import {join} from "node:path";

import {createTestTmpRoot} from "@notnotype/neuro-book-test-support/tmp";
import {waitUntil} from "@notnotype/neuro-book-test-support/wait";

import {AVATAR_MAX_BYTES} from "../shared/contracts";
import {AvatarWrites, avatarState, createAvatarRoutes} from "./avatar";
import {locateBuiltinBots} from "./builtin-root";

let tmp = "";
let counter = 0;
beforeAll(async () => {
    tmp = await createTestTmpRoot("neuro-book-bots", "avatar");
});
afterAll(async () => {
    if (tmp !== "") await rm(tmp, {recursive: true, force: true});
});

const bytes = (...values: number[]): Uint8Array => new Uint8Array(values);
const PNG = bytes(0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a, 1, 2, 3, 4);
const JPEG = bytes(0xff, 0xd8, 0xff, 0xe0, 5, 6);
const WEBP = bytes(0x52, 0x49, 0x46, 0x46, 0, 0, 0, 0, 0x57, 0x45, 0x42, 0x50, 7);
const GIF = bytes(0x47, 0x49, 0x46, 0x38, 0x39, 0x61, 1, 0, 1, 0);

/** 一个状态根下的 bot 目录：`lyra` 有预设头像（真实的内置 WebP），记录里只有 `lyra`。 */
async function scene(options: {readonly loaded?: () => Promise<void>} = {}) {
    counter += 1;
    const root = join(tmp, `s${String(counter)}`, "bots");
    await mkdir(join(root, "lyra"), {recursive: true});
    await copyFile(join(locateBuiltinBots()!, "lyra", "avatar.webp"), join(root, "lyra", "avatar.webp"));
    const preset = new Uint8Array(await readFile(join(root, "lyra", "avatar.webp")));
    const controller = new AbortController();
    const writes = new AvatarWrites();
    const reports: string[] = [];
    const app = createAvatarRoutes({
        root,
        known: (botId) => botId === "lyra",
        loaded: options.loaded ?? (async () => undefined),
        signal: controller.signal,
        writes,
        written: (botId) => avatarState(root, botId),
        report: (code) => void reports.push(code),
    });
    const put = (body: Uint8Array | FormData | string | ReadableStream<Uint8Array>, init: {readonly headers?: Record<string, string>; readonly signal?: AbortSignal; readonly bot?: string} = {}): Promise<Response> => {
        const form = body instanceof Uint8Array ? fileForm(body) : body;
        return Promise.resolve(app.request(`/avatar/${init.bot ?? "lyra"}`, {method: "PUT", body: form, ...(init.headers === undefined ? {} : {headers: init.headers}), ...(init.signal === undefined ? {} : {signal: init.signal}), ...(form instanceof ReadableStream ? {duplex: "half"} : {})} as RequestInit));
    };
    const remove = (init: {readonly headers?: Record<string, string>; readonly bot?: string} = {}): Promise<Response> => Promise.resolve(app.request(`/avatar/${init.bot ?? "lyra"}`, {method: "DELETE", ...(init.headers === undefined ? {} : {headers: init.headers})}));
    const get = async (query = ""): Promise<{readonly status: number; readonly body: Uint8Array; readonly version: string | null}> => {
        const response = await app.request(`/avatar/lyra${query}`);
        return {status: response.status, body: new Uint8Array(await response.arrayBuffer()), version: response.headers.get("etag")?.replaceAll("\"", "") ?? null};
    };
    /** bot 目录里的文件与 `user/bots` 根下的暂存文件。 */
    const files = async (): Promise<{readonly bot: string[]; readonly staged: string[]}> => ({
        bot: (await readdir(join(root, "lyra"))).sort(),
        staged: (await readdir(root)).filter((name) => name.startsWith(".upload-")),
    });
    return {root, app, put, remove, get, files, preset, stop: () => controller.abort(), writes, reports};
}

function fileForm(content: Uint8Array, field = "file"): FormData {
    const form = new FormData();
    // 请求里写的类型与文件名都不可信：故意写成别的。
    form.append(field, new File([content], "avatar.gif", {type: "image/gif"}));
    return form;
}

/**
 * 请求体分两段到：第一段立即给，第二段等 `open()`；`waiting` 在路由读完第一段、要第二段时变真，`done` 在整个请求体交出去之后变真。不带长度，
 * 路由按流读。
 */
async function gatedBody(content: Uint8Array): Promise<{readonly body: ReadableStream<Uint8Array>; readonly type: string; readonly open: () => void; readonly waiting: () => boolean; readonly done: () => boolean}> {
    const encoded = new Response(fileForm(content));
    const type = encoded.headers.get("content-type")!;
    const all = new Uint8Array(await encoded.arrayBuffer());
    let open!: () => void;
    const gate = new Promise<void>((resolve) => {
        open = resolve;
    });
    let waiting = false;
    let done = false;
    const body = new ReadableStream<Uint8Array>({
        start(controller) {
            controller.enqueue(all.subarray(0, 16));
        },
        async pull(controller) {
            waiting = true;
            await gate;
            controller.enqueue(all.subarray(16));
            controller.close();
            done = true;
        },
    });
    return {body, type, open, waiting: () => waiting, done: () => done};
}

const json = async (response: Response): Promise<unknown> => response.json();
const codeOf = async (response: Response): Promise<string> => ((await response.json()) as {error: {code: string}}).error.code;

describe("头像路由", () => {
    test("只给记录里有的 bot：按字节判类型、带 ETag 与 no-cache，同一个 ETag 回 304；没有、不合规则、链接、不是图片、超过上限、跨站的都不给", async () => {
        const root = join(tmp, "get", "bots");
        for (const id of ["lyra", "nova", "vega", "ghost", "huge"]) await mkdir(join(root, id), {recursive: true});
        await copyFile(join(locateBuiltinBots()!, "lyra", "avatar.webp"), join(root, "lyra", "avatar.webp"));
        // 开头是真的 WebP，补到比上限多一个字节。
        const webp = await readFile(join(root, "lyra", "avatar.webp"));
        const huge = new Uint8Array(AVATAR_MAX_BYTES + 1);
        huge.set(webp.subarray(0, Math.min(webp.byteLength, huge.byteLength)));
        await writeFile(join(root, "huge", "avatar.webp"), huge);
        await writeFile(join(tmp, "outside.webp"), "外面的文件");
        await symlink(join(tmp, "outside.webp"), join(root, "nova", "avatar.webp"));
        await writeFile(join(root, "vega", "avatar.png"), "不是图片");
        await copyFile(join(locateBuiltinBots()!, "lyra", "avatar.webp"), join(root, "ghost", "avatar.webp"));
        const app = createAvatarRoutes({root, known: (id) => ["lyra", "nova", "vega", "huge"].includes(id), loaded: async () => undefined, signal: new AbortController().signal, writes: new AvatarWrites(), written: (id) => avatarState(root, id), report: () => undefined});

        const ok = await app.request("/avatar/lyra");
        expect(ok.status).toBe(200);
        expect(ok.headers.get("content-type")).toBe("image/webp");
        expect(ok.headers.get("cache-control")).toBe("no-cache");
        expect(ok.headers.get("x-content-type-options")).toBe("nosniff");
        expect(ok.headers.get("content-security-policy")).toBe("sandbox");
        const etag = ok.headers.get("etag")!;
        expect(new Uint8Array(await ok.arrayBuffer())).toEqual(new Uint8Array(webp));
        expect((await app.request("/avatar/lyra", {headers: {"if-none-match": etag}})).status).toBe(304);

        // ghost 有头像文件，但记录里没有它（目录在、记录不在的不登记）。
        for (const id of ["ghost", "nope", "LYRA", "nova", "vega", "huge"]) expect([id, (await app.request(`/avatar/${id}`)).status]).toEqual([id, 404]);
        expect((await app.request("/avatar/lyra", {headers: {"sec-fetch-site": "cross-site"}})).status).toBe(403);
    });

    test("输出 9：先找用户头像（avatar-user.webp、.png、.jpg）再找预设；找到的第一个决定结果，不合规就 404、不往下找；查询参数不影响结果；头像版本是 ETag 的值", async () => {
        const {root, get, preset} = await scene();
        const presetGot = await get();
        expect(presetGot.body).toEqual(preset);
        expect(await avatarState(root, "lyra")).toEqual({version: presetGot.version, custom: false});

        await writeFile(join(root, "lyra", "avatar-user.jpg"), JPEG);
        await writeFile(join(root, "lyra", "avatar-user.png"), PNG);
        const png = await get();
        expect(png.body).toEqual(PNG);
        expect(await get("?v=whatever")).toEqual(png);
        expect(await avatarState(root, "lyra")).toEqual({version: png.version, custom: true});
        expect(png.version).not.toBe(presetGot.version);

        // 排在最前的用户头像不是图片：不给，也不退到后面的 png 或预设；它仍算用户头像（“恢复预设头像”能删掉它）。
        await writeFile(join(root, "lyra", "avatar-user.webp"), "不是图片");
        expect((await get()).status).toBe(404);
        expect(await avatarState(root, "lyra")).toEqual({version: null, custom: true});
    });

    test("输出 11：PUT 按字节判类型写成 avatar-user.<webp|png|jpg>，同一时刻至多一个用户头像文件；交回的版本就是之后 GET 的 ETag；预设文件不动、不留暂存文件", async () => {
        const {root, put, get, files, preset} = await scene();
        for (const [content, name] of [[PNG, "avatar-user.png"], [JPEG, "avatar-user.jpg"], [WEBP, "avatar-user.webp"], [PNG, "avatar-user.png"]] as const) {
            const response = await put(content);
            expect(response.status).toBe(200);
            const got = await get();
            expect(await json(response)).toEqual({avatar: {version: got.version, custom: true}});
            expect(got.body).toEqual(content);
            expect(await files()).toEqual({bot: [name, "avatar.webp"].sort(), staged: []});
        }
        expect(new Uint8Array(await readFile(join(root, "lyra", "avatar.webp")))).toEqual(preset);
    });

    test("输出 11 的失败：不是 multipart、没有 file 得 400 invalid-upload，超过 1 MiB 得 413 too-large（请求体超上限时不读完），判不出类型得 415，没有的 bot 得 404 unknown-bot，跨站得 403；头像都不变", async () => {
        const {put, get, files} = await scene();
        expect((await put(PNG)).status).toBe(200);
        const before = await get();
        const listing = await files();

        const notForm = await put("就是一段字", {headers: {"content-type": "text/plain"}});
        expect([notForm.status, await codeOf(notForm)]).toEqual([400, "invalid-upload"]);
        const noFile = await put(fileForm(PNG, "image"));
        expect([noFile.status, await codeOf(noFile)]).toEqual([400, "invalid-upload"]);

        // 文件比上限多一个字节：请求体在表单开销的余量之内，按文件大小判。
        const over = new Uint8Array(AVATAR_MAX_BYTES + 1);
        over.set(PNG);
        const tooLarge = await put(over);
        expect([tooLarge.status, await codeOf(tooLarge)]).toEqual([413, "too-large"]);
        // 不带长度的流式请求体：读到超过上限就停，后面的块不再要。
        let pulled = 0;
        const chunk = new Uint8Array(256 * 1024);
        const endless = new ReadableStream<Uint8Array>({
            pull(controller) {
                pulled += 1;
                controller.enqueue(chunk);
            },
        });
        const streamed = await put(endless, {headers: {"content-type": "multipart/form-data; boundary=x"}});
        expect([streamed.status, await codeOf(streamed)]).toEqual([413, "too-large"]);
        expect(pulled * chunk.byteLength).toBeLessThan(AVATAR_MAX_BYTES * 2);

        for (const content of [GIF, bytes(1, 2, 3)]) {
            const unsupported = await put(content);
            expect([unsupported.status, await codeOf(unsupported)]).toEqual([415, "unsupported-type"]);
        }
        const unknown = await put(PNG, {bot: "nova"});
        expect([unknown.status, await codeOf(unknown)]).toEqual([404, "unknown-bot"]);
        const crossSite = await put(WEBP, {headers: {"sec-fetch-site": "cross-site"}});
        expect([crossSite.status, await codeOf(crossSite)]).toEqual([403, "cross-site"]);

        expect(await get()).toEqual(before);
        expect(await files()).toEqual(listing);
    });

    test("输出 11：写不进去得 500 write-failed，用户头像仍是写之前的样子（原来没有的仍没有、原来有的还在），不留暂存文件", async () => {
        const {root, put, get, files} = await scene();
        const directory = join(root, "lyra");
        // bot 目录不能写：改名就位失败。
        await chmod(directory, 0o555);
        try {
            const failed = await put(PNG);
            expect([failed.status, await codeOf(failed)]).toEqual([500, "write-failed"]);
            expect(await files()).toEqual({bot: ["avatar.webp"], staged: []});
        } finally {
            await chmod(directory, 0o755);
        }
        expect((await put(PNG)).status).toBe(200);
        const before = await get();

        // 旧的用户头像删不掉（这里它是个目录）：新文件已经就位也要撤回，头像照旧是写之前的那份。
        await rm(join(directory, "avatar-user.png"));
        await writeFile(join(directory, "avatar-user.jpg"), JPEG);
        const jpeg = await get();
        await mkdir(join(directory, "avatar-user.png"));
        const blocked = await put(WEBP);
        expect([blocked.status, await codeOf(blocked)]).toEqual([500, "write-failed"]);
        expect(await get()).toEqual(jpeg);
        expect((await files()).staged).toEqual([]);
        expect((await files()).bot).not.toContain("avatar-user.webp");
        expect(before.version).not.toBe(jpeg.version);
    });

    test("输出 12：DELETE 删掉用户头像，之后给预设；本来没有也成功；预设也不在时版本为 null；删不掉得 500 write-failed、用户头像照旧；跨站与没有的 bot 不删", async () => {
        const {root, put, remove, get, files, preset} = await scene();
        const presetVersion = (await get()).version;
        const none = await remove();
        expect([none.status, await json(none)]).toEqual([200, {avatar: {version: presetVersion, custom: false}}]);

        expect((await put(PNG)).status).toBe(200);
        const crossSite = await remove({headers: {"sec-fetch-site": "cross-site"}});
        expect([crossSite.status, await codeOf(crossSite)]).toEqual([403, "cross-site"]);
        const unknown = await remove({bot: "nova"});
        expect([unknown.status, await codeOf(unknown)]).toEqual([404, "unknown-bot"]);
        expect((await files()).bot).toContain("avatar-user.png");

        const directory = join(root, "lyra");
        await chmod(directory, 0o555);
        try {
            const failed = await remove();
            expect([failed.status, await codeOf(failed)]).toEqual([500, "write-failed"]);
            expect((await get()).body).toEqual(PNG);
        } finally {
            await chmod(directory, 0o755);
        }

        const removed = await remove();
        expect([removed.status, await json(removed)]).toEqual([200, {avatar: {version: presetVersion, custom: false}}]);
        expect(await get()).toMatchObject({status: 200, body: preset});
        expect(await files()).toEqual({bot: ["avatar.webp"], staged: []});

        // 预设头像也不在：恢复之后没有图可给。
        await rm(join(directory, "avatar.webp"));
        expect((await put(PNG)).status).toBe(200);
        expect(await json(await remove())).toEqual({avatar: {version: null, custom: false}});
        expect((await get()).status).toBe(404);
    });

    test("输出 13：同一个 bot 的写入按到达先后一个一个做，后做的盖掉先做的，各自交回自己那次做完时的结果：A 的请求体还在路上时到的 B、恢复都排在 A 之后", async () => {
        const {put, remove, get, files} = await scene();
        const settled: string[] = [];
        const track = (name: string, response: Promise<Response>): Promise<Response> => response.then((value) => {
            settled.push(name);
            return value;
        });

        const slow = await gatedBody(PNG);
        const first = track("A", put(slow.body, {headers: {"content-type": slow.type}}));
        await waitUntil("A 的请求体读到一半", () => slow.waiting());
        // B 的请求体先整个到：B 只差轮到它。这时才放 A 的后半段，B 若不排队就会抢在 A 前面写完。
        const fast = await gatedBody(WEBP);
        fast.open();
        const second = track("B", put(fast.body, {headers: {"content-type": fast.type}}));
        await waitUntil("B 的请求体读完", () => fast.done());
        slow.open();
        const [a, b] = await Promise.all([first, second]);
        expect(settled).toEqual(["A", "B"]);
        const final = await get();
        expect(final.body).toEqual(WEBP);
        expect(await json(b)).toEqual({avatar: {version: final.version, custom: true}});
        const aVersion = ((await json(a)) as {avatar: {version: string}}).avatar.version;
        expect(aVersion).not.toBe(final.version);
        expect(await files()).toMatchObject({bot: ["avatar-user.webp", "avatar.webp"], staged: []});

        // 换头像在路上时到的“恢复预设头像”：排在它后面，最后是预设。
        settled.length = 0;
        const again = await gatedBody(PNG);
        const third = track("A", put(again.body, {headers: {"content-type": again.type}}));
        await waitUntil("A 的请求体读到一半", () => again.waiting());
        const fourth = track("C", remove());
        again.open();
        const [c3, c4] = await Promise.all([third, fourth]);
        expect(settled).toEqual(["A", "C"]);
        expect(((await json(c3)) as {avatar: {custom: boolean}}).avatar.custom).toBe(true);
        expect(((await json(c4)) as {avatar: {custom: boolean}}).avatar.custom).toBe(false);
        expect(await files()).toEqual({bot: ["avatar.webp"], staged: []});
    });

    test("时序与寿命：停止信号之后到的写入立即得 503 unavailable、不开始；排着队时停止的同样不开始；在途的做完这一次；就位前被取消的不改、不占住队列", async () => {
        const {put, remove, get, files, stop} = await scene();
        // 就位前取消：请求体读到一半时取消，头像不变，后面的写入照常做。
        const cancelled = await gatedBody(PNG);
        const controller = new AbortController();
        const aborted = put(cancelled.body, {headers: {"content-type": cancelled.type}, signal: controller.signal}).catch(() => null);
        await waitUntil("请求体读到一半", () => cancelled.waiting());
        controller.abort();
        cancelled.open();
        await aborted;
        expect(await files()).toEqual({bot: ["avatar.webp"], staged: []});
        expect((await put(JPEG)).status).toBe(200);

        // 在途的 A 做完；排在它后面的 B 在停止之后才轮到，不开始；停止之后到的 DELETE 也不开始。
        const slow = await gatedBody(PNG);
        const first = put(slow.body, {headers: {"content-type": slow.type}});
        await waitUntil("A 的请求体读到一半", () => slow.waiting());
        // B 的请求体整个到了：它已在队里占了位，只差轮到它。
        const queued = await gatedBody(WEBP);
        queued.open();
        const second = put(queued.body, {headers: {"content-type": queued.type}});
        await waitUntil("B 的请求体读完", () => queued.done());
        stop();
        // 停止之后到的直接拒，不排在在途的 A 后面等。
        const late = await remove();
        expect([late.status, await codeOf(late)]).toEqual([503, "unavailable"]);
        slow.open();
        const [a, b] = await Promise.all([first, second]);
        expect(a.status).toBe(200);
        expect([b.status, await codeOf(b)]).toEqual([503, "unavailable"]);
        expect((await get()).body).toEqual(PNG);
        expect(await files()).toEqual({bot: ["avatar-user.png", "avatar.webp"], staged: []});
    });
});
