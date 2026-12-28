import {afterEach, describe, expect, test} from "bun:test";
import {computeMarksNumbering, resolveMarkColor, validateMarksDocument, type MarksDocument} from "../src/core/marks.js";
import {cleanupFixtures, createFixture, git, type CliEnvelope, type Fixture} from "./git-fixture.js";

afterEach(async () => {
    await cleanupFixtures();
});

const TASK_DIR = ".agents/works/w00001-seed/tasks/t01-seed";
const DIR = `${TASK_DIR}/artifacts/board`;

const CATS = [
    {id: "g", name: "绿", color: "#0b7a53", title: "做得到", summary: "照稿子重做"},
    {id: "r", name: "红", color: "red", title: "不照搬", summary: "给了改法"},
];

function validDoc(extra: Partial<MarksDocument> = {}): MarksDocument {
    return {
        categories: CATS,
        marks: [
            {category: "g", box: {x: 10, y: 10, w: 30, h: 20}, label: "主区白纸", reason: "对比清晰", suggestion: "照做"},
            {category: "r", box: {x: 60, y: 70, w: 20, h: 15}, label: "昼夜按钮重复", reason: "标题栏已有", suggestion: "不放第二个"},
        ],
        ...extra,
    };
}

async function committed(fixture: Fixture, result: {json: CliEnvelope | null}): Promise<string[]> {
    const sha = (result.json?.data as {commit: {sha: string}}).commit.sha;
    return (await git(fixture.main, "-c", "core.quotepath=off", "diff-tree", "--no-commit-id", "--name-only", "-r", sha)).split("\n").filter(Boolean).sort();
}

describe("Agent 标注文件校验与连续编号（t27 阶段 3）", () => {
    test("validateMarksDocument 接收合规文档，解析预设颜色，并逐条收集全部不合规项", () => {
        expect([resolveMarkColor("#0B7A53"), resolveMarkColor("red"), resolveMarkColor("javascript:alert(1)")]).toEqual(["#0b7a53", "#c2203f", null]);
        const ok = validateMarksDocument(validDoc(), "marks/chat.marks.json");
        expect([ok.document !== null, ok.problems]).toEqual([true, []]);

        const bad = validateMarksDocument({
            extraRoot: true,
            numbering: "weird",
            categories: [
                {id: "g", name: "绿", color: "#0b7a53"},
                {id: "g", name: "", color: "not-a-color", badKey: 1},
            ],
            marks: [
                {category: "missing", box: {x: 80, y: 10, w: 30, h: 10}, label: "", nope: 2},
                {category: "g", box: null, label: "缺框"},
            ],
        }, "marks/broken.marks.json");
        expect(bad.document).toBeNull();
        const codes = bad.problems.map((p) => p.code);
        expect(codes).toEqual(expect.arrayContaining([
            "unknown_field",
            "invalid_numbering",
            "duplicate_category",
            "empty_text",
            "invalid_color",
            "unknown_category",
            "invalid_box",
            "missing_box",
        ]));
        expect(bad.problems.length).toBeGreaterThanOrEqual(8);
    });

    test("computeMarksNumbering 整页跨图连续编号，parallel 对照图复用上一张起点且全局不重计", () => {
        const draftWhy: MarksDocument = {
            categories: [{id: "g", name: "绿", color: "#0b7a53", title: "做得到"}],
            marks: [
                {category: "g", box: {x: 10, y: 10, w: 20, h: 20}, label: "主区"},
                {category: "g", box: {x: 40, y: 10, w: 20, h: 20}, label: "顶栏"},
            ],
        };
        const realWhy: MarksDocument = {
            categories: [{id: "g", name: "绿", color: "#0b7a53"}],
            numbering: "parallel",
            marks: [
                {category: "g", box: {x: 10, y: 10, w: 20, h: 20}, label: "灰米色糊一起"},
                {category: "g", box: {x: 40, y: 10, w: 20, h: 20}, label: "散在正中"},
            ],
        };
        const chat = validDoc();

        const res = computeMarksNumbering([
            {file: "marks/why-draft.marks.json", document: draftWhy},
            {file: "marks/why-real.marks.json", document: realWhy},
            {file: "marks/chat.marks.json", document: chat},
        ]);
        expect(res.figures.map((fig) => fig.marks.map((m) => m.key))).toEqual([
            ["绿1", "绿2"],
            ["绿1", "绿2"],
            ["绿3", "红1"],
        ]);
        expect(res.categories.map((cat) => [cat.id, cat.count])).toEqual([
            ["g", 3],
            ["r", 1],
        ]);
    });
});

describe("发布集成：data-nbdev-marks 自动入文件集与逐条报错（t27 阶段 3）", () => {
    test("合规 marks.json 自动随 publish 进文件集与提交，不触发 unreferenced 警告", async () => {
        const fixture = await createFixture("marks-publish-ok");
        await fixture.write(`${DIR}/img/chat.png`, "png");
        await fixture.write(`${DIR}/marks/chat.marks.json`, JSON.stringify(validDoc(), null, 2));
        await fixture.write(
            `${DIR}/index.html`,
            '<!doctype html><title>对比板</title><figure data-nbdev-marks="marks/chat.marks.json"><img src="img/chat.png" alt="聊天"></figure>',
        );

        const res = await fixture.cli(["artifact", "publish", "w00001", "t01", "board", "--kind", "design", "--as", "bob", "--json"]);
        expect([res.exitCode, res.json?.errors]).toEqual([0, []]);
        expect(res.json?.warnings.some((w) => w.code === "unreferenced_files_not_committed")).toBe(false);
        expect(await committed(fixture, res)).toEqual([
            `${DIR}/img/chat.png`,
            `${DIR}/index.html`,
            `${DIR}/marks/chat.marks.json`,
            `${DIR}/versions/v1.json`,
        ]);
    });

    test("marks.json 缺失、JSON 语法错或内容不合规时，发布退出码 2（invalid_marks）并在 stderr 逐条列出问题", async () => {
        const fixture = await createFixture("marks-publish-invalid");
        await fixture.write(`${DIR}/img/a.png`, "png");
        await fixture.write(`${DIR}/marks/bad.marks.json`, JSON.stringify({
            categories: [{id: "g", name: "绿", color: "invalid-color"}],
            marks: [
                {category: "nope", box: {x: 90, y: 10, w: 25, h: 10}, label: ""},
            ],
        }));
        await fixture.write(`${DIR}/marks/broken.json`, "{not valid json");
        await fixture.write(
            `${DIR}/index.html`,
            [
                "<!doctype html><title>坏板子</title>",
                '<figure data-nbdev-marks="marks/bad.marks.json"><img src="img/a.png" alt="a"></figure>',
                '<figure data-nbdev-marks="marks/broken.json"><img src="img/a.png" alt="b"></figure>',
                '<figure data-nbdev-marks="marks/missing.marks.json"><img src="img/a.png" alt="c"></figure>',
                '<figure data-nbdev-marks="../escape.json"><img src="img/a.png" alt="d"></figure>',
            ].join("\n"),
        );

        const human = await fixture.cli(["artifact", "publish", "w00001", "t01", "board", "--kind", "design", "--as", "bob"]);
        expect(human.exitCode).toBe(2);
        expect(human.stderr).toContain("[invalid_marks]");
        expect(human.stderr).toContain("marks/bad.marks.json (categories[0].color)");
        expect(human.stderr).toContain("marks/bad.marks.json (marks[0].box)");
        expect(human.stderr).toContain("marks/broken.json");
        expect(human.stderr).toContain("marks/missing.marks.json");
        expect(human.stderr).toContain("../escape.json");

        const jsonRes = await fixture.cli(["artifact", "publish", "w00001", "t01", "board", "--kind", "design", "--as", "bob", "--json"]);
        expect(jsonRes.exitCode).toBe(2);
        expect(jsonRes.json?.errors[0]?.code).toBe("invalid_marks");
        const problems = (jsonRes.json?.errors[0]?.details as {problems: Array<{code: string}>}).problems;
        expect(problems.map((p) => p.code)).toEqual(expect.arrayContaining([
            "invalid_color",
            "unknown_category",
            "invalid_box",
            "empty_text",
            "marks_invalid_json",
            "marks_missing",
            "marks_outside_artifact",
        ]));
    });
});
