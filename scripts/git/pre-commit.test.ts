import {execFileSync} from "node:child_process";
import {chmod, mkdir, readFile, rm, writeFile} from "node:fs/promises";
import {join, resolve} from "node:path";
import {afterEach, describe, expect, it} from "vitest";
import {createTestTmpRoot} from "@notnotype/neuro-book-test-support/tmp";
import {pathsWithWhitespaceErrors, stripWhitespaceErrors} from "#scripts/git/pre-commit";

const hook = resolve(import.meta.dirname, "pre-commit.ts");
const roots: string[] = [];
afterEach(async () => {
    await Promise.all(roots.splice(0).map((root) => rm(root, {recursive: true, force: true})));
});

async function repoWith(files: Record<string, string>): Promise<{root: string; git: (...args: string[]) => string}> {
    const root = await createTestTmpRoot("pre-commit-hook", "pre-commit-hook-test");
    roots.push(root);
    const git = (...args: string[]) => execFileSync("git", ["-c", "user.email=hook-test@example.invalid", "-c", "user.name=Hook Test", ...args], {cwd: root, encoding: "utf8"});
    git("init", "-q", "--initial-branch", "master");
    for (const [path, content] of Object.entries(files)) await writeFile(join(root, path), content, "utf8");
    git("add", ".");
    git("commit", "-q", "-m", "base");
    return {root, git};
}

describe("提交前自动修空白", () => {
    it("去掉行尾空白，文件末尾只留一个换行，保留 CRLF", () => {
        expect(stripWhitespaceErrors("a  \nb\t\n\n\n")).toBe("a\nb\n");
        expect(stripWhitespaceErrors("a \r\nb\r\n\r\n")).toBe("a\r\nb\r\n");
        expect(stripWhitespaceErrors("没有换行 ")).toBe("没有换行");
    });

    it("从 diff --check 的输出里只取问题行的路径", () => {
        expect(pathsWithWhitespaceErrors("docs/a.md:3: trailing whitespace.\n+有空白  \nsrc/b.ts:9: new blank line at EOF.\n")).toEqual(["docs/a.md", "src/b.ts"]);
    });

    it("修好整份暂存的文件并重新暂存；部分暂存的文件不动", async () => {
        const {root, git} = await repoWith({"clean.md": "一\n", "partial.md": "一\n"});
        await writeFile(join(root, "clean.md"), "一  \n二\n\n\n", "utf8");
        await writeFile(join(root, "partial.md"), "一 \n", "utf8");
        git("add", "clean.md", "partial.md");
        await writeFile(join(root, "partial.md"), "一 \n没暂存的一行\n", "utf8");

        execFileSync("bun", [hook], {cwd: root, encoding: "utf8"});

        expect(git("show", ":clean.md")).toBe("一\n二\n");
        expect(await readFile(join(root, "clean.md"), "utf8")).toBe("一\n二\n");
        expect(git("show", ":partial.md")).toBe("一 \n");
        expect(await readFile(join(root, "partial.md"), "utf8")).toBe("一 \n没暂存的一行\n");
    });

    it("按路径提交（git commit -- 路径）时提交修好的内容，真实暂存区也对齐，别的暂存文件不受影响", async () => {
        const {root, git} = await repoWith({"fixed.md": "一\n", "other.md": "甲\n"});
        await mkdir(join(root, "hooks"));
        for (const name of ["pre-commit", "post-commit"]) {
            await writeFile(join(root, "hooks", name), `#!/bin/sh\nexec bun ${resolve(import.meta.dirname, `${name}.ts`)}\n`, "utf8");
            await chmod(join(root, "hooks", name), 0o755);
        }
        git("config", "core.hooksPath", "hooks");
        await writeFile(join(root, "fixed.md"), "一  \n二\n\n", "utf8");
        await writeFile(join(root, "other.md"), "乙\n", "utf8");
        git("add", "fixed.md", "other.md");

        git("commit", "-q", "-m", "only fixed", "--", "fixed.md");

        expect(git("show", "HEAD:fixed.md")).toBe("一\n二\n");
        expect(git("show", ":fixed.md")).toBe("一\n二\n");
        expect(git("show", ":other.md")).toBe("乙\n");
        expect(git("show", "HEAD:other.md")).toBe("甲\n");
    });
});
