import {describe, expect, test} from "bun:test";
import {attributeLive, type AttributionSlice, type AttributionWork} from "./live-attribution.js";

const works: AttributionWork[] = [
    {workId: "w00076-roleplay", tasks: [{taskId: "t05-workflow"}, {taskId: "t17-swarm-panel"}]},
    {workId: "w00022-dev-panel", tasks: [{taskId: "t05-old"}]},
    {workId: "w00090-first", tasks: []},
    {workId: "w00090-second", tasks: []},
];
const slice = (over: Partial<AttributionSlice>): AttributionSlice => ({swarmWorkId: "w00076-roleplay", nodeId: "S2-Canon", branch: null, worktreeName: null, sourceWorkId: null, sourceTaskId: null, ...over});

describe("实时会话归到 Work 与 Task", () => {
    test.each([
        ["短号目录", "/ws/w76-t05-wf", null],
        ["补零目录", "/ws/w00076-t05-wf", null],
        ["只有分支带编号", "/ws/scratch", "refs/heads/notnotype/w76-t05-wf"],
        ["目录只写 Work、分支补 Task", "/ws/w76-wf", "notnotype/w00076-t05-wf"],
    ])("%s 归到同一个 Task", (_name, root, branch) => {
        expect(attributeLive({root, branch}, works)).toMatchObject({rule: "task-number", workId: "w00076-roleplay", taskId: "t05-workflow"});
    });

    test("目录与分支指向不同 Work 时以目录为准，不借分支的 Task", () => {
        expect(attributeLive({root: "/ws/w76-wf", branch: "w22-t05-x"}, works)).toMatchObject({rule: "work-number", workId: "w00076-roleplay", taskId: null});
    });

    test("Task 编号不存在时只归到 Work", () => {
        expect(attributeLive({root: "/ws/w76-t99-x", branch: null}, works)).toMatchObject({rule: "work-number", workId: "w00076-roleplay", taskId: null});
    });

    test.each([
        ["没有编号", "/ws/scratch", "feature/x"],
        ["编号不存在", "/ws/w88-t01-x", null],
        ["同号有两个 Work", "/ws/w90-t01-x", null],
        ["编号后面连着字母", "/ws/w76x-t05", null],
        ["主工作区的 master", null, "master"],
    ])("%s：未归属", (_name, root, branch) => {
        expect(attributeLive({root, branch}, works)).toEqual({rule: "unassigned", workId: null, taskId: null, swarmWorkId: null, nodeId: null});
    });

    test("蜂群登记的分支优先于编号，来源 Task 与蜂群节点都给出", () => {
        const slices = [slice({branch: "notnotype/w22-t05-x", sourceWorkId: "w00022-dev-panel", sourceTaskId: "t05-old"})];
        expect(attributeLive({root: "/ws/w76-t17-x", branch: "refs/heads/notnotype/w22-t05-x"}, works, slices))
            .toEqual({rule: "swarm", workId: "w00022-dev-panel", taskId: "t05-old", swarmWorkId: "w00076-roleplay", nodeId: "S2-Canon"});
    });

    test("登记里的来源 Task 不存在时不照抄", () => {
        expect(attributeLive({root: "/ws/lane", branch: null}, works, [slice({worktreeName: "lane", sourceTaskId: "t77-gone"})]))
            .toMatchObject({rule: "swarm", workId: "w00076-roleplay", taskId: null, nodeId: "S2-Canon"});
    });

    test("同一分支登记在两个节点上时退回按编号认", () => {
        const slices = [slice({branch: "w76-t05-x"}), slice({branch: "w76-t05-x", nodeId: "S5-Sessions"})];
        expect(attributeLive({root: null, branch: "w76-t05-x"}, works, slices)).toMatchObject({rule: "task-number", taskId: "t05-workflow", nodeId: null});
    });
});
