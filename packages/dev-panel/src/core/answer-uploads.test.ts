import {afterEach, expect, test} from "bun:test";
import {mkdir, readdir, readFile, rm, utimes, writeFile} from "node:fs/promises";
import {dirname, join} from "node:path";
import {createTestTmpRoot} from "@notnotype/neuro-book-test-support/tmp";
import {imageBytes} from "../../tests/fixtures/images.js";
import {attachmentLocalPath} from "./answer-attachments.js";
import {readUpload, removeUploads, stageUpload, sweepUploads, uploadsDir, UPLOAD_TTL_MS} from "./answer-uploads.js";

const cleanups: Array<() => Promise<void>> = [];
afterEach(async () => {
    for (const cleanup of cleanups.splice(0).reverse()) await cleanup();
});

async function tempMain(): Promise<string> {
    const root = await createTestTmpRoot("dev-panel-answer-uploads", "dev-panel answer uploads");
    cleanups.push(async () => rm(root, {recursive: true, force: true}));
    return root;
}

test("暂存的图能按 id 读回；不合格式的 id 读不到；删掉后读不到", async () => {
    const main = await tempMain();
    const meta = await stageUpload(main, {bytes: imageBytes("jpg"), name: "a/b/图.jpeg"});
    expect(meta).toMatchObject({name: "图.jpeg", mime: "image/jpeg", width: 5, height: 2, size: imageBytes("jpg").byteLength});
    expect((await readUpload(main, meta.uploadId))?.bytes).toEqual(imageBytes("jpg"));
    expect(await readUpload(main, "../../etc/passwd")).toBeNull();
    await removeUploads(main, [meta.uploadId]);
    expect(await readUpload(main, meta.uploadId)).toBeNull();
});

test("暂存新图时清掉超过 7 天的与超过一小时的崩溃残留，留下没过期的与刚写的临时文件；已提交答复的图再旧也不动", async () => {
    const main = await tempMain();
    const now = new Date("2026-12-22T12:00:00.000Z");
    const old = await stageUpload(main, {bytes: imageBytes("png"), name: "old.png", now: new Date(now.getTime() - UPLOAD_TTL_MS - 1000)});
    const fresh = await stageUpload(main, {bytes: imageBytes("png"), name: "fresh.png", now: new Date(now.getTime() - UPLOAD_TTL_MS + 60_000)});
    const dir = uploadsDir(main);
    const orphan = join(dir, `${"a".repeat(32)}.bin`);
    const recentTemporary = join(dir, `${"b".repeat(32)}.json.tmp-1-abcd`);
    await writeFile(orphan, imageBytes("png"));
    await writeFile(recentTemporary, "{");
    const hourAgo = new Date(now.getTime() - 2 * 60 * 60 * 1000);
    await utimes(orphan, hourAgo, hourAgo);
    await utimes(recentTemporary, now, now);

    const submitted = join(main, attachmentLocalPath({workId: "w00001-seed", taskId: "t01-seed", artifactId: "review"}, "20260101T000000000Z-1a2b3c4d/1.png"));
    await mkdir(dirname(submitted), {recursive: true});
    await writeFile(submitted, imageBytes("png"));
    await utimes(submitted, new Date("2026-01-01T00:00:00.000Z"), new Date("2026-01-01T00:00:00.000Z"));

    expect(await sweepUploads(main, now)).toEqual([old.uploadId]);
    expect(await readUpload(main, old.uploadId)).toBeNull();
    expect(await readUpload(main, fresh.uploadId)).not.toBeNull();
    expect(new Uint8Array(await readFile(submitted))).toEqual(imageBytes("png"));
    expect((await readdir(dir)).sort()).toEqual([`${"b".repeat(32)}.json.tmp-1-abcd`, `${fresh.uploadId}.bin`, `${fresh.uploadId}.json`].sort());
});

test("不是白名单里的图片在落盘之前拒绝", async () => {
    const main = await tempMain();
    await expect(stageUpload(main, {bytes: imageBytes("bmp"), name: "x.bmp"})).rejects.toMatchObject({code: "invalid_attachment", details: {reason: "unsupported_type"}});
    await expect(readdir(uploadsDir(main))).rejects.toMatchObject({code: "ENOENT"});
});
