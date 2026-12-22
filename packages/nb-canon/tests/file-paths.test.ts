import {expect, test} from "bun:test";
import {posix, win32} from "node:path";

import {joinFilePath, parentDir} from "../src/core/file-paths";

test("日志与缓存的路径拼接与 node:path 在各自平台上的结果一致", () => {
    for (const [dir, name] of [["/w/log", "000001.jsonl"], ["/w/log/", "000001.jsonl"], ["/", "a"], ["rel/dir", "x"]] as const) {
        expect(joinFilePath(dir, name)).toBe(posix.join(dir, name));
    }
    for (const [dir, name] of [["C:\\Users\\a\\world\\log", "000001.jsonl"], ["C:\\", "a"]] as const) {
        expect(joinFilePath(dir, name)).toBe(win32.join(dir, name));
    }
    for (const path of ["/w/cache/reductions.jsonl", "/a", "a", "rel/dir/x"]) expect(parentDir(path)).toBe(posix.dirname(path));
    for (const path of ["C:\\Users\\a\\cache\\r.jsonl", "C:\\r.jsonl"]) expect(parentDir(path)).toBe(win32.dirname(path));
});
