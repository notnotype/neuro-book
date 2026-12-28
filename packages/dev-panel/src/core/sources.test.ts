import {afterEach, describe, expect, test} from "bun:test";
import {chmod, mkdir, readFile, writeFile} from "node:fs/promises";
import {join} from "node:path";
import {cleanupFixtures, createFixture, git, taskReadme} from "../../tests/git-fixture.js";
import {setRecordStatus} from "./operations.js";
import {claimTask, emptyRegistry, writeRegistry} from "./registry.js";
import {listCheckouts, locateRepository} from "./repo.js";
import {chooseExecutionCheckout, createBranchChangesCache, findBranchRecordChanges, refreshUncommittedRecords} from "./sources.js";
import {readProjectStatus} from "./status.js";

afterEach(cleanupFixtures);

describe("过渡期：判定没迁的 Work", () => {
    test("面板的缓存：结果与现算一致；HEAD 变了重算已提交的部分；未提交的部分在后台刷新之前不变", async () => {
        const fixture = await createFixture("sources-cache");
        const worktree = await fixture.addWorktree("w00001-line", "feat/w00001");
        const cache = createBranchChangesCache();
        const keys = async () => [...(await findBranchRecordChanges(fixture.main, await listCheckouts(fixture.main), {cache})).changes.keys()];
        expect(await keys()).toEqual([]);
        await fixture.write(".agents/works/w00001-seed/tasks/t01-seed/README.md", taskReadme("t01-seed", "status: active\n"), worktree);
        const uncommittedCodes = async () => (await findBranchRecordChanges(fixture.main, await listCheckouts(fixture.main), {cache})).warnings.map((warning) => warning.code);
        expect(await uncommittedCodes()).toEqual([]);
        expect(await refreshUncommittedRecords(await listCheckouts(fixture.main), cache)).toBe(true);
        expect(await uncommittedCodes()).toEqual(["uncommitted_branch_records"]);
        await fixture.commit("branch maintains record", worktree);
        expect(await keys()).toEqual(["w00001-seed"]);
        expect([...(await findBranchRecordChanges(fixture.main, await listCheckouts(fixture.main))).changes.keys()]).toEqual(["w00001-seed"]);
    });

    test("分支上较新的 Work 标 branch，只在 master 上的 Task 标 master，未分出的 Work 标 master", async () => {
        const fixture = await createFixture("sources-branch");
        await fixture.addWork("w00002-long", ["t01-old"]);
        await fixture.commit("w00002 placeholder");
        const worktree = await fixture.addWorktree("w00002-long", "feat/w00002-long");
        await fixture.write(".agents/works/w00002-long/tasks/t01-old/README.md", taskReadme("t01-old", "status: active\n"), worktree);
        await fixture.write(".agents/works/w00002-long/tasks/t02-branch/README.md", taskReadme("t02-branch", "status: done\n"), worktree);
        await fixture.commit("branch records", worktree);
        await fixture.write(".agents/works/w00002-long/tasks/t03-master/README.md", taskReadme("t03-master", "status: planned\n"));
        await fixture.commit("master-only task");

        const {status} = await readProjectStatus(await locateRepository(fixture.main));
        const work = status.works.find((candidate) => candidate.workId === "w00002-long")!;
        expect(work).toMatchObject({source: "branch", branch: "feat/w00002-long", checkout: worktree, executionRule: "name"});
        const sources = Object.fromEntries(work.tasks.map((task) => [task.taskId, [task.source, task.status.value]]));
        expect(sources).toEqual({"t01-old": ["branch", "active"], "t02-branch": ["branch", "done"], "t03-master": ["master", "planned"]});
        expect(status.works.find((candidate) => candidate.workId === "w00001-seed")?.source).toBe("master");
    });

    test("分支按 t05 把记录恢复成 master 的版本后，回到 master 来源（master 自分出以来又改过也一样）", async () => {
        const fixture = await createFixture("sources-restored");
        const worktree = await fixture.addWorktree("w00009-feature", "feat/w00009");
        await fixture.write(".agents/works/w00001-seed/README.md", "---\nschema: nbook.work/v1\nworkId: w00001-seed\nissueId: null\n---\n\n# v2\n", worktree);
        await fixture.commit("branch edits record", worktree);
        await fixture.write(".agents/works/w00001-seed/README.md", "---\nschema: nbook.work/v1\nworkId: w00001-seed\nissueId: null\n---\n\n# v3\n");
        await fixture.addWork("w00003-master-new", ["t01-a"]);
        await fixture.commit("master moves on");
        let result = await findBranchRecordChanges(fixture.main, await listCheckouts(fixture.main));
        expect([...result.changes.keys()]).toEqual(["w00001-seed"]);

        await git(worktree, "checkout", "master", "--", ".agents/works");
        await fixture.commit("restore records to master", worktree);
        result = await findBranchRecordChanges(fixture.main, await listCheckouts(fixture.main));
        expect(result.changes.size).toBe(0);
    });

    test("按 t05 迁移（先合进 master、再把分支恢复成 master 版本）之后，master 再改记录仍是 master 来源，写入不被拒", async () => {
        const fixture = await createFixture("sources-migrated");
        const worktree = await fixture.addWorktree("w00001-line", "feat/w00001");
        const branchVersion = taskReadme("t01-seed", "status: active\n");
        await fixture.write(".agents/works/w00001-seed/tasks/t01-seed/README.md", branchVersion, worktree);
        await fixture.commit("branch maintains record", worktree);
        expect([...(await findBranchRecordChanges(fixture.main, await listCheckouts(fixture.main))).changes.keys()]).toEqual(["w00001-seed"]);

        await fixture.write(".agents/works/w00001-seed/tasks/t01-seed/README.md", branchVersion);
        await fixture.commit("migrate record to master");
        await git(worktree, "checkout", "master", "--", ".agents/works");
        await fixture.commit("restore records to master", worktree);
        await fixture.write(".agents/works/w00001-seed/tasks/t01-seed/README.md", taskReadme("t01-seed", "status: done\n"));
        await fixture.commit("master edits the migrated record again");
        expect((await findBranchRecordChanges(fixture.main, await listCheckouts(fixture.main))).changes.size).toBe(0);

        const context = await locateRepository(fixture.main);
        const {status} = await readProjectStatus(context, {workRef: "w00001"});
        expect(status.works[0]).toMatchObject({source: "master"});
        const changed = await setRecordStatus(context, {workRef: "w00001", taskRef: "t01", status: "shelved"});
        expect(changed.commit).toMatchObject({committed: true});
    });

    test("只有未提交的分支记录改动不算没迁，只警告；works 根下的规则文件不算 Work", async () => {
        const fixture = await createFixture("sources-uncommitted");
        await fixture.write(".agents/works/README.md", "规则\n");
        await fixture.commit("rules");
        const worktree = await fixture.addWorktree("w00010-x", "feat/w00010");
        await fixture.write(".agents/works/README.md", "规则改了\n", worktree);
        await fixture.commit("rule change on branch", worktree);
        await fixture.write(".agents/works/w00001-seed/tasks/t01-seed/README.md", taskReadme("t01-seed", "status: active\n"), worktree);
        const result = await findBranchRecordChanges(fixture.main, await listCheckouts(fixture.main));
        expect(result.changes.size).toBe(0);
        expect(result.warnings).toEqual([expect.objectContaining({code: "uncommitted_branch_records", details: expect.objectContaining({workIds: ["w00001-seed"]})})]);
    });

    test("只有解决合并冲突那一下改了记录的分支，也认作在分支上维护", async () => {
        const fixture = await createFixture("sources-merge-edit");
        const worktree = await fixture.addWorktree("w00001-line", "feat/w00001");
        await fixture.write("feature.txt", "x\n", worktree);
        await fixture.commit("unrelated work on branch", worktree);
        await fixture.write("other.txt", "y\n");
        await fixture.commit("master moves on");
        await git(worktree, "merge", "--quiet", "--no-ff", "--no-commit", "master");
        await fixture.write(".agents/works/w00001-seed/tasks/t01-seed/README.md", taskReadme("t01-seed", "status: active\n"), worktree);
        await fixture.commit("merge with record edit", worktree);
        const result = await findBranchRecordChanges(fixture.main, await listCheckouts(fixture.main), {workId: "w00001-seed"});
        expect([...result.changes.keys()]).toEqual(["w00001-seed"]);
        await expect(setRecordStatus(await locateRepository(fixture.main), {workRef: "w00001", taskRef: "t01", status: "shelved"})).rejects.toMatchObject({code: "branch_maintained_record"});
    });

    test("写一个 Work 的记录：不进别的 worktree 跑 git，也不为没动过它的分支做 diff", async () => {
        const fixture = await createFixture("sources-write-cost");
        await fixture.addWork("w00002-other", ["t01-a"]);
        await fixture.commit("second work");
        const idle = await fixture.addWorktree("w00003-idle", "feat/idle");
        const other = await fixture.addWorktree("w00002-other", "feat/w00002");
        await fixture.write(".agents/works/w00002-other/tasks/t01-a/README.md", taskReadme("t01-a", "status: active\n"), other);
        await fixture.commit("branch maintains the other work", other);
        const bin = join(fixture.root, "logging-git");
        const log = join(fixture.root, "git.log");
        const realGit = Bun.which("git")!;
        await mkdir(bin, {recursive: true});
        await writeFile(join(bin, "git"), `#!/bin/sh\necho "$*" >> "${log}"\nexec ${realGit} "$@"\n`);
        await chmod(join(bin, "git"), 0o755);
        const context = await locateRepository(fixture.main);
        const path = process.env.PATH;
        process.env.PATH = `${bin}:${path}`;
        try {
            await setRecordStatus(context, {workRef: "w00001", taskRef: "t01", status: "shelved"});
        } finally {
            process.env.PATH = path;
        }
        const calls = (await readFile(log, "utf8")).split("\n");
        expect(calls.some((call) => call.includes(" commit "))).toBe(true);
        expect(calls.filter((call) => [idle, other].some((root) => call.includes(`-C ${root} `)) || / diff --name-only /u.test(call))).toEqual([]);
    });

    test("读不出的 worktree 单独跳过（HEAD 未出生、与 master 无共同祖先）；没有 master 分支报 master_not_found", async () => {
        const fixture = await createFixture("sources-skip");
        await git(fixture.main, "worktree", "add", "--quiet", "--orphan", "-b", "unborn", join(fixture.main, ".worktree/unborn"));
        const unrelated = join(fixture.main, ".worktree/unrelated");
        await git(fixture.main, "worktree", "add", "--quiet", "--orphan", "-b", "unrelated", unrelated);
        await fixture.write("other-history.txt", "x\n", unrelated);
        await fixture.commit("unrelated root", unrelated);
        // 没有共同祖先、但提交里根本没有记录的那种用不着读，也就没有警告。
        await fixture.write(".agents/works/w00001-seed/README.md", "x\n", unrelated);
        await fixture.commit("unrelated records", unrelated);

        const result = await findBranchRecordChanges(fixture.main, await listCheckouts(fixture.main));
        expect(result.changes.size).toBe(0);
        expect(result.warnings.map((warning) => [warning.code, warning.details?.reason]).sort()).toEqual([["worktree_skipped", "git_failed"], ["worktree_skipped", "unborn_head"]]);
        const context = await locateRepository(fixture.main);
        expect((await readProjectStatus(context)).status.works.map((work) => work.workId)).toEqual(["w00001-seed"]);

        await git(fixture.main, "branch", "-m", "master", "main");
        await expect(readProjectStatus(context)).rejects.toMatchObject({code: "master_not_found"});
    });

    test("整个 Work 目录未跟踪时，Work 与 Task 都标 uncommitted", async () => {
        const fixture = await createFixture("sources-untracked-work");
        await fixture.addWork("w00002-untracked", ["t01-a"]);
        const {status} = await readProjectStatus(await locateRepository(fixture.main), {workRef: "w00002"});
        expect([status.works[0]?.uncommitted, status.works[0]?.tasks[0]?.uncommitted]).toEqual([true, true]);
    });

    test("执行 worktree：目录名优先于最近改动，时间相同按路径排序", async () => {
        const fixture = await createFixture("sources-choose");
        const taskWorktree = await fixture.addWorktree("w00002-t03-slice", "feat/w00002-t03");
        const lineWorktree = await fixture.addWorktree("w00002-mainline", "feat/w00002");
        const otherA = await fixture.addWorktree("a-copy", "copy-a");
        const otherB = await fixture.addWorktree("b-copy", "copy-b");
        const checkouts = await listCheckouts(fixture.main);
        const pick = (roots: string[]) => checkouts.filter((checkout) => roots.includes(checkout.root));

        const byName = await chooseExecutionCheckout(fixture.main, "w00002-x", pick([taskWorktree, lineWorktree, otherA]), emptyRegistry());
        expect(byName).toMatchObject({rule: "name", chosen: {root: lineWorktree}});
        expect(byName.others.map((other) => other.root)).toEqual([otherA, taskWorktree].sort());

        const tie = await chooseExecutionCheckout(fixture.main, "w00001-seed", pick([otherB, otherA]), emptyRegistry());
        expect(tie).toMatchObject({rule: "recent", chosen: {root: otherA}});
    });

    test("没迁的 Work 里经 nbdev 领号新建（登记表 claimed）的 Task 算 master 来源", async () => {
        const fixture = await createFixture("sources-claimed");
        const worktree = await fixture.addWorktree("w00001-line", "feat/w00001");
        await fixture.write(".agents/works/w00001-seed/tasks/t01-seed/README.md", taskReadme("t01-seed", "status: active\n"), worktree);
        await fixture.commit("branch edit", worktree);
        await fixture.write(".agents/works/w00001-seed/tasks/t02-new/README.md", taskReadme("t02-new", "status: planned\n"));
        await fixture.commit("nbdev task on master");
        await git(worktree, "merge", "--quiet", "--no-edit", "master");
        const registry = emptyRegistry();
        claimTask(registry, "w00001-seed", "t02-new", "2026-10-12T00:00:00.000Z");
        await writeRegistry(fixture.main, registry);

        const {status} = await readProjectStatus(await locateRepository(fixture.main), {workRef: "w00001"});
        expect(status.works[0]?.tasks.map((task) => [task.taskId, task.source])).toEqual([["t01-seed", "branch"], ["t02-new", "master"]]);
        expect(JSON.parse(await readFile(join(fixture.main, ".local/agent/registry.json"), "utf8")).schema).toBe("nbdev.registry/v1");
    });
});
