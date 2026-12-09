/**
 * 插件包的解包（archive.ts，docs/specs/runtime/plugin-sources.md 输出 6、验收 4）：真实的临时目录与真实的 zip 字节。
 * 正常的包用 fflate 与 Python 的 `zipfile` 各造一份（两个写入方的头部写法不同）；恶意的包由本文件的手写器逐字段构造，
 * 因为 zip 库不会写出越界路径、说谎的大小或加密标志。每个恶意的包都要整包拒绝，并且目标目录与它的父目录里什么也不留。
 */

import {afterAll, beforeAll, describe, expect, it} from "bun:test";
import {mkdir, readdir, readFile, rm, writeFile} from "node:fs/promises";
import {join} from "node:path";
import {crc32} from "node:zlib";

import {deflateSync, zipSync} from "fflate";
import {createTestTmpRoot} from "@notnotype/neuro-book-test-support/tmp";

import {PackageInvalidError, unpackPackage, unpackPackageFile} from "./archive";

let tmp = "";
let cases = 0;
beforeAll(async () => {
    tmp = await createTestTmpRoot("neuro-book-plugin-archive", "插件包解包");
});
afterAll(async () => {
    if (tmp !== "") await rm(tmp, {recursive: true, force: true});
});

const encoder = new TextEncoder();

interface RawEntry {
    readonly name: string;
    readonly data?: Uint8Array;
    /** 0 存储、8 deflate；缺省 8。 */
    readonly method?: number;
    readonly flags?: number;
    /** 中央目录与本地头里写的大小与 CRC；缺省是真实值，造“说谎的大小”时改它。 */
    readonly declaredSize?: number;
    readonly declaredCrc?: number;
    /** 外部属性（高 16 位是 Unix 的 st_mode）与 `version made by`（高字节 3 是 Unix）。 */
    readonly attributes?: number;
    readonly madeBy?: number;
    /** 已经压缩好的字节；给了就不再压缩 `data`。 */
    readonly packed?: Uint8Array;
}

/** 手写 zip：本地头、内容、中央目录、目录结尾，每个字段都可以改成不合规的值。 */
function rawZip(entries: ReadonlyArray<RawEntry>): Uint8Array {
    const parts: number[] = [];
    const central: number[] = [];
    const u16 = (target: number[], value: number): void => void target.push(value & 0xff, (value >>> 8) & 0xff);
    const u32 = (target: number[], value: number): void => void target.push(value & 0xff, (value >>> 8) & 0xff, (value >>> 16) & 0xff, (value >>> 24) & 0xff);
    for (const entry of entries) {
        const data = entry.data ?? new Uint8Array();
        const method = entry.method ?? 8;
        const packed = entry.packed ?? (method === 8 ? deflateSync(data) : data);
        const name = encoder.encode(entry.name);
        const crc = entry.declaredCrc ?? crc32(data);
        const size = entry.declaredSize ?? data.length;
        const flags = (entry.flags ?? 0) | 0x800;
        const offset = parts.length;
        u32(parts, 0x04034b50);
        u16(parts, 20);
        u16(parts, flags);
        u16(parts, method);
        u32(parts, 0);
        u32(parts, crc);
        u32(parts, packed.length);
        u32(parts, size);
        u16(parts, name.length);
        u16(parts, 0);
        parts.push(...name, ...packed);
        u32(central, 0x02014b50);
        u16(central, entry.madeBy ?? 20);
        u16(central, 20);
        u16(central, flags);
        u16(central, method);
        u32(central, 0);
        u32(central, crc);
        u32(central, packed.length);
        u32(central, size);
        u16(central, name.length);
        u16(central, 0);
        u16(central, 0);
        u16(central, 0);
        u16(central, 0);
        u32(central, entry.attributes ?? 0);
        u32(central, offset);
        central.push(...name);
    }
    const directoryStart = parts.length;
    parts.push(...central);
    u32(parts, 0x06054b50);
    u16(parts, 0);
    u16(parts, 0);
    u16(parts, entries.length);
    u16(parts, entries.length);
    u32(parts, central.length);
    u32(parts, directoryStart);
    u16(parts, 0);
    return Uint8Array.from(parts);
}

const text = (value: string): Uint8Array => encoder.encode(value);

/** 一个干净的工作目录：目标目录 `into` 还不存在，父目录是空的，之后可以断言什么也没留下。 */
async function sandbox(): Promise<{readonly parent: string; readonly into: string}> {
    cases += 1;
    const parent = join(tmp, `case-${String(cases)}`);
    await mkdir(parent, {recursive: true});
    return {parent, into: join(parent, "unpacked")};
}

async function filesUnder(directory: string, prefix = ""): Promise<string[]> {
    const found: string[] = [];
    for (const entry of await readdir(directory, {withFileTypes: true})) {
        if (entry.isDirectory()) found.push(...(await filesUnder(join(directory, entry.name), `${prefix}${entry.name}/`)));
        else found.push(`${prefix}${entry.name}`);
    }
    return found.sort();
}

/** 整包拒绝：抛 `package-invalid`、目标目录没有建、父目录里连临时目录也没有。 */
async function expectRejected(bytes: Uint8Array, detail: RegExp, limits?: {maxFiles: number; maxTotalBytes: number; maxFileBytes: number}): Promise<void> {
    const {parent, into} = await sandbox();
    const error = await unpackPackage(bytes, into, limits === undefined ? {} : {limits}).then(() => null, (reason: unknown) => reason);
    expect(error).toBeInstanceOf(PackageInvalidError);
    expect((error as PackageInvalidError).code).toBe("package-invalid");
    expect((error as PackageInvalidError).message).toMatch(detail);
    expect(await readdir(parent)).toEqual([]);
}

describe("正常的包", () => {
    it("fflate 打的包解开：内容、子目录与文件数都对", async () => {
        const {into} = await sandbox();
        const bytes = zipSync({"package.json": text("{}"), "dist/main.js": text("export {}"), "empty.txt": new Uint8Array()});
        expect(await unpackPackage(bytes, into)).toEqual({files: 3, bytes: 2 + 9});
        expect(await filesUnder(into)).toEqual(["dist/main.js", "empty.txt", "package.json"]);
        expect(await readFile(join(into, "dist", "main.js"), "utf8")).toBe("export {}");
    });

    it("Python zipfile 造的包解开（存储与 deflate、目录条目、中文名）", async () => {
        const {parent, into} = await sandbox();
        const script = join(parent, "make.py");
        const archive = join(parent, "made.zip");
        await writeFile(script, [
            "import sys, zipfile",
            "with zipfile.ZipFile(sys.argv[1], 'w') as z:",
            "    z.writestr('package.json', '{\"a\": 1}', compress_type=zipfile.ZIP_DEFLATED)",
            "    z.writestr(zipfile.ZipInfo('dist/'), '')",
            "    z.writestr('dist/说明.txt', 'x' * 5000, compress_type=zipfile.ZIP_DEFLATED)",
            "    z.writestr('raw.bin', 'stored', compress_type=zipfile.ZIP_STORED)",
        ].join("\n"));
        const made = Bun.spawnSync(["python3", "-I", script, archive]);
        expect(made.exitCode).toBe(0);
        expect(await unpackPackageFile(archive, into)).toMatchObject({files: 3});
        expect(await filesUnder(into)).toEqual(["dist/说明.txt", "package.json", "raw.bin"]);
        expect((await readFile(join(into, "dist", "说明.txt"), "utf8")).length).toBe(5000);
    });

    it("目标可以是调用方建好的空目录；非空目录不被覆盖", async () => {
        const {into} = await sandbox();
        await mkdir(into);
        await unpackPackage(zipSync({"a.txt": text("a")}), into);
        expect(await filesUnder(into)).toEqual(["a.txt"]);
        const again = await sandbox();
        await mkdir(again.into);
        await writeFile(join(again.into, "keep.txt"), "k");
        await expect(unpackPackage(zipSync({"a.txt": text("a")}), again.into)).rejects.toThrow();
        expect(await filesUnder(again.into)).toEqual(["keep.txt"]);
    });
});

describe("恶意的包整包拒绝，不留文件", () => {
    const ok = {name: "package.json", data: text("{}")};

    it("路径越出目录：../x、中间的 ..、绝对路径、盘符、反斜杠", async () => {
        for (const name of ["../escape.txt", "a/../../escape.txt", "/etc/passwd", "C:/x.txt", "a\\b.txt"]) {
            await expectRejected(rawZip([ok, {name, data: text("x")}]), new RegExp(""));
        }
        // 目录条目的名字也不放过。
        await expectRejected(rawZip([ok, {name: "../evil/", method: 0}]), /不能有 \.\./u);
    });

    it("Windows 保留名与不合法的结尾", async () => {
        await expectRejected(rawZip([ok, {name: "nul.txt", data: text("x")}]), /保留名/u);
        await expectRejected(rawZip([ok, {name: "dist/CON", data: text("x")}]), /保留名/u);
        await expectRejected(rawZip([ok, {name: "trailing.", data: text("x")}]), /结尾/u);
    });

    it("大小写撞名、文件与目录同名", async () => {
        await expectRejected(rawZip([ok, {name: "A.txt", data: text("1")}, {name: "a.TXT", data: text("2")}]), /撞名/u);
        await expectRejected(rawZip([ok, {name: "a", data: text("1")}, {name: "a/b.txt", data: text("2")}]), /同名/u);
    });

    it("文件数、单个文件与总量超过上限", async () => {
        const limits = {maxFiles: 3, maxTotalBytes: 4096, maxFileBytes: 100};
        await expectRejected(zipSync({"a": text("1"), "b": text("1"), "c": text("1"), "d": text("1")}), /超过 3 个/u, limits);
        await expectRejected(zipSync({"a": new Uint8Array(101)}), /单个文件的上限/u, limits);
        await expectRejected(zipSync({"a": new Uint8Array(100), "b": new Uint8Array(100)}), /总大小/u, {...limits, maxTotalBytes: 250});
    });

    it("压缩炸弹：包里写的大小说谎，按实际解压出的字节中止", async () => {
        const limits = {maxFiles: 10, maxTotalBytes: 64 * 1024, maxFileBytes: 8 * 1024};
        const bomb = new Uint8Array(4 * 1024 * 1024);
        // 目录里写 10 字节、实际 4 MiB：包本身只有几 KB，写的大小通得过名单检查。
        const lied = rawZip([ok, {name: "bomb.bin", data: bomb, declaredSize: 10}]);
        expect(lied.length).toBeLessThan(limits.maxTotalBytes);
        await expectRejected(lied, /比目录里写的大/u, limits);
        // 写的大小合规、实际超过单个文件上限的变体：写的大小也骗过名单，靠实际字节拦。
        await expectRejected(rawZip([ok, {name: "bomb.bin", data: bomb, declaredSize: 8 * 1024}]), /比目录里写的大|超过单个文件/u, limits);
    });

    it("大小对不上、CRC 对不上", async () => {
        await expectRejected(rawZip([ok, {name: "a.txt", data: text("hello"), declaredSize: 9}]), /大小/u);
        await expectRejected(rawZip([ok, {name: "a.txt", data: text("hello"), declaredCrc: 1}]), /CRC/u);
    });

    it("加密条目、不认识的压缩方式、符号链接", async () => {
        await expectRejected(rawZip([ok, {name: "secret.txt", data: text("x"), flags: 0x1}]), /加密/u);
        await expectRejected(rawZip([ok, {name: "x.txt", data: text("x"), method: 99, packed: text("x")}]), /压缩方式/u);
        await expectRejected(rawZip([ok, {name: "link", data: text("/etc/passwd"), method: 0, madeBy: 3 << 8, attributes: (0o120777 << 16) >>> 0}]), /符号链接/u);
    });

    it("损坏的包：不是 zip、截断、deflate 数据被破坏、本地头与目录对不上", async () => {
        await expectRejected(text("this is not a zip"), /不是 zip/u);
        const good = zipSync({"package.json": text("{}"), "a.txt": text("hello hello hello hello")});
        await expectRejected(good.slice(0, good.length - 30), /损坏|不是 zip/u);
        await expectRejected(new Uint8Array(), /不是 zip/u);
        // 压缩数据被改坏，CRC 与长度都不会对上。
        const damaged = rawZip([ok, {name: "a.txt", data: text("hello hello hello hello hello"), packed: Uint8Array.from([0xff, 0xff, 0xff, 0xff, 0xff])}]);
        await expectRejected(damaged, /损坏|不符|CRC/u);
        // 本地头里的名字与目录里的不同：按本地头解压，所以必须拒绝。
        const swapped = rawZip([ok, {name: "a.txt", data: text("x")}]);
        const at = swapped.indexOf("a".charCodeAt(0));
        swapped[at] = "b".charCodeAt(0);
        await expectRejected(swapped, /对不上/u);
    });

    it("本地头的标志、CRC、展开大小与目录不一致：拒绝，即使按目录解出的内容是对的", async () => {
        const good = zipSync({"package.json": text("{}"), "a.txt": text("content")});
        /** 复制一份，改 a.txt 本地头里偏移 `field` 处的字段。 */
        const tampered = (field: number, write: (view: DataView, at: number) => void): Uint8Array => {
            const copy = good.slice();
            const view = new DataView(copy.buffer);
            const name = text("a.txt");
            for (let at = 0; at + 30 < copy.length; at += 1) {
                if (view.getUint32(at, true) !== 0x04034b50 || view.getUint16(at + 26, true) !== name.length) continue;
                if (copy.subarray(at + 30, at + 30 + name.length).every((byte, index) => byte === name[index])) {
                    write(view, at + field);
                    return copy;
                }
            }
            throw new Error("找不到 a.txt 的本地头");
        };
        await expectRejected(tampered(6, (view, at) => view.setUint16(at, 0x1, true)), /对不上/u);
        await expectRejected(tampered(14, (view, at) => view.setUint32(at, 1, true)), /对不上/u);
        await expectRejected(tampered(22, (view, at) => view.setUint32(at, 1, true)), /对不上/u);
        // 对照：没改过的包能解。
        expect(await unpackPackage(good, (await sandbox()).into)).toEqual({files: 2, bytes: 2 + 7});
    });

    it("没有文件的包", async () => {
        await expectRejected(rawZip([{name: "dist/", method: 0}]), /没有文件/u);
    });
});

describe("排队与中止", () => {
    it("同时解几个包，各自完整；已中止的信号不开始", async () => {
        const first = await sandbox();
        const second = await sandbox();
        const results = await Promise.all([
            unpackPackage(zipSync({"a.txt": text("a")}), first.into),
            unpackPackage(zipSync({"b.txt": text("b")}), second.into),
        ]);
        expect(results.map((result) => result.files)).toEqual([1, 1]);
        const aborted = await sandbox();
        const controller = new AbortController();
        controller.abort();
        await expect(unpackPackage(zipSync({"a.txt": text("a")}), aborted.into, {signal: controller.signal})).rejects.toThrow();
        expect(await readdir(aborted.parent)).toEqual([]);
    });
});
