import {execFile as execFileCallback} from "node:child_process";
import {mkdir, rm, writeFile} from "node:fs/promises";
import {dirname, join, resolve} from "node:path";
import {promisify} from "node:util";

import {afterAll, beforeAll, describe, expect, it} from "vitest";

import {createTestTmpRoot} from "@notnotype/neuro-book-test-support/tmp";

import {scanUiConventions, uiConventionFailures, uiConventionFindings} from "#scripts/ci/ui-conventions";

const execFile = promisify(execFileCallback);
const REPOSITORY = resolve(import.meta.dirname, "../..");
let tmp = "";
let cases = 0;

beforeAll(async () => {
    tmp = await createTestTmpRoot("scripts", "ui-conventions");
});

afterAll(async () => {
    if (tmp !== "") await rm(tmp, {recursive: true, force: true});
});

const NB_UI = '"@notnotype/nb-ui/components"';
const sfc = (imports: string, template: string): string => `<script setup lang="ts">\n${imports}\n</script>\n\n<template>\n${template}\n</template>\n`;
const REASON = "<!-- 挡页面：确认，删掉收不回 -->";

/** 发现写成“行:规则”，便于整体比较。 */
function found(template: string, imports = `import {ModalDialog, FloatingWindow, Input} from ${NB_UI};`, path = "packages/a/src/A.vue"): string[] {
    return scanUiConventions(path, sfc(imports, template)).map((finding) => `${String(finding.line)}:${finding.rule}`);
}

describe("挡页面要写理由", () => {
    it("紧挨着的一行注释写了五类之一才算", () => {
        expect(found(`${REASON}\n<ModalDialog :open="o" />`)).toEqual([]);
        expect(found(`<ModalDialog :open="o" />`)).toEqual(["6:modal-reason"]);
        expect(found(`<!-- 挡页面：好看，想这样 -->\n<ModalDialog :open="o" />`)).toEqual(["7:modal-reason"]);
        expect(found(`<!-- 挡页面:确认,删掉收不回 -->\n<ModalDialog :open="o" />`)).toEqual(["7:modal-reason"]);
        expect(found(`${REASON}\n<div />\n<ModalDialog :open="o" />`)).toEqual(["8:modal-reason"]);
        expect(found(`<!-- 挡页面：例外 -->\n<ModalDialog :open="o" />`), "类别后面要有理由").toEqual(["7:modal-reason"]);
        expect(found(`<!-- 挡页面：例外， -->\n<ModalDialog :open="o" />`), "逗号后面空着也不算").toEqual(["7:modal-reason"]);
    });

    it("认 as 别名、短横线写法、多行导入、默认与具名混写、整包导入与插件 SDK 的组件入口", () => {
        expect(found(`<Frame :open="o" />`, `import {ModalDialog as Frame} from ${NB_UI};`)).toEqual(["6:modal-reason"]);
        expect(found(`<modal-dialog :open="o" />`)).toEqual(["6:modal-reason"]);
        expect(found(`<ModalDialog :open="o" />`, `import {\n    Button,\n    ModalDialog,\n} from ${NB_UI};`)).toEqual(["9:modal-reason"]);
        expect(found(`<Frame :open="o" />`, `import kit, {ModalDialog as Frame} from ${NB_UI};`)).toEqual(["6:modal-reason"]);
        expect(found(`<ui.ModalDialog :open="o" />`, `import * as ui from ${NB_UI};`)).toEqual(["6:modal-reason"]);
        expect(found(`<ModalDialog :open="o" />`, `import {ModalDialog} from "#sdk/components";`)).toEqual(["6:modal-reason"]);
        expect(found(`<ModalDialog :open="o" />`, `import {ModalDialog} from "@notnotype/nb-plugin-sdk/components";`)).toEqual(["6:modal-reason"]);
        expect(found(`<ModalDialog :open="o" />`, `import type {ModalDialog} from ${NB_UI};`), "只导入类型时模板里的同名标签不是它").toEqual([]);
        expect(found(`<ModalDialog :open="o" />`, `import {type ModalDialog} from ${NB_UI};`), "具名的类型导入也不算").toEqual([]);
    });

    it("注释与字符串里的 import 不算；别的来源的同名组件不认", () => {
        expect(found(`<ModalDialog :open="o" />`, `// import {ModalDialog} from ${NB_UI};`)).toEqual([]);
        expect(found(`<ModalDialog :open="o" />`, `const example = "import {ModalDialog} from '@notnotype/nb-ui/components'";`)).toEqual([]);
        expect(found(`<ModalDialog :open="o" />`, 'import {ModalDialog} from "./wrapper";')).toEqual([]);
        expect(found(`<ui.ModalDialog :open="o" />`, 'import * as ui from "@other/kit";')).toEqual([]);
    });

    it("nb-ui 自己按相对路径默认导入的也认；AlertDialog 的源码本身符合规则", async () => {
        const path = "packages/nb-ui/src/components/feedback/X.vue";
        expect(found(`<ModalDialog :open="o" />`, 'import ModalDialog from "./ModalDialog.vue";', path)).toEqual(["6:modal-reason"]);
        const alert = "packages/nb-ui/src/components/feedback/AlertDialog.vue";
        const {readFile} = await import("node:fs/promises");
        expect(scanUiConventions(alert, await readFile(join(REPOSITORY, alert), "utf8"))).toEqual([]);
    });
});

describe("有输入要绑 dirty", () => {
    it("框里有 nb-ui 的输入或原生输入、没绑 dirty 时报在框上", () => {
        expect(found(`<FloatingWindow :open="o">\n<Input v-model="name" />\n</FloatingWindow>`)).toEqual(["6:dirty"]);
        expect(found(`<FloatingWindow :open="o">\n<Switch v-model="on" />\n</FloatingWindow>`, `import {FloatingWindow, Switch} from ${NB_UI};`), "开关、勾选、单选、滑块也是输入").toEqual(["6:dirty"]);
        expect(found(`<FloatingWindow :open="o">\n<template #footer><textarea /></template>\n</FloatingWindow>`)).toEqual(["6:dirty"]);
        expect(found(`${REASON}\n<ModalDialog :open="o">\n<div><select /></div>\n</ModalDialog>`)).toEqual(["7:dirty"]);
    });

    it("绑了任何值、或 v-bind 展开时不报", () => {
        expect(found(`<FloatingWindow :open="o" :dirty="false">\n<Input />\n</FloatingWindow>`)).toEqual([]);
        expect(found(`<FloatingWindow :open="o" :dirty="changed">\n<Input />\n</FloatingWindow>`)).toEqual([]);
        expect(found(`<FloatingWindow :open="o" dirty>\n<Input />\n</FloatingWindow>`)).toEqual([]);
        expect(found(`<FloatingWindow v-bind="frame">\n<Input />\n</FloatingWindow>`)).toEqual([]);
    });

    it("里面再开的框里的输入归里面那个框", () => {
        expect(found(`<FloatingWindow :open="o">\n<FloatingWindow :open="p">\n<Input />\n</FloatingWindow>\n</FloatingWindow>`)).toEqual(["7:dirty"]);
    });

    it("别的包的同名 Input 不算 nb-ui 的输入", () => {
        expect(found(`<FloatingWindow :open="o">\n<Input />\n</FloatingWindow>`, `import {FloatingWindow} from ${NB_UI};\nimport {Input} from "@other/kit";`)).toEqual([]);
    });
});

describe("挡页面的框里不开窗口", () => {
    it("ModalDialog 的子树里出现 FloatingWindow 时报在窗口上", () => {
        expect(found(`${REASON}\n<ModalDialog :open="o">\n<div>\n<FloatingWindow :open="p" />\n</div>\n</ModalDialog>`)).toEqual(["9:window-in-modal"]);
        expect(found(`<FloatingWindow :open="o">\n${REASON}\n<ModalDialog :open="p" />\n</FloatingWindow>`), "窗口里开模态没有问题").toEqual([]);
    });
});

describe("扫描范围与运行环境", () => {
    /** 在临时目录里搭一个 git 仓库（不提交，扫描读未跟踪文件），写入这些文件。 */
    async function repositoryWith(files: Readonly<Record<string, string>>): Promise<string> {
        cases += 1;
        const root = join(tmp, `case-${String(cases)}`);
        for (const [path, content] of Object.entries(files)) {
            await mkdir(dirname(join(root, path)), {recursive: true});
            await writeFile(join(root, path), content);
        }
        await execFile("git", ["init", "-q"], {cwd: root});
        return root;
    }

    it("查各包 src 下的 .vue，跳过旧应用、Lab 与草稿", async () => {
        const bare = sfc(`import {ModalDialog} from ${NB_UI};`, `<ModalDialog :open="o" />`);
        const root = await repositoryWith({
            "packages/a/src/Product.vue": bare,
            "packages/a/playground/Outside.vue": bare,
            "packages/neuro-book-legacy/src/Old.vue": bare,
            "packages/neuro-book/src/plugins/lab/web/Scene.vue": bare,
            "packages/neuro-book/src/plugins/canon/web/lab/Scene.vue": bare,
            "packages/neuro-book/src/plugins/lab/web/drafts/w1/Draft.vue": bare,
        });
        expect(uiConventionFindings(root).map((finding) => finding.path)).toEqual(["packages/a/src/Product.vue"]);
        // governance:check 把每处违规记成一条失败，写出规则、位置与规范的出处。
        const [failure] = uiConventionFailures(root);
        expect(failure).toMatch(/^弹窗规则 modal-reason：packages\/a\/src\/Product\.vue:6 /u);
        expect(failure).toContain("4.2 同类零件的分工");
    });

    it("NODE_ENV=production 时注释照样保留，写了理由的框不报", async () => {
        const root = await repositoryWith({"packages/a/src/Ok.vue": sfc(`import {ModalDialog} from ${NB_UI};`, `${REASON}\n<ModalDialog :open="o" />`)});
        const {stdout} = await execFile("bun", [join(REPOSITORY, "scripts/ci/ui-conventions.ts"), "packages/a/src/Ok.vue"], {cwd: root, encoding: "utf8", env: {...process.env, NODE_ENV: "production"}});
        expect((JSON.parse(stdout) as {findings: unknown[]}).findings).toEqual([]);
    });
});
