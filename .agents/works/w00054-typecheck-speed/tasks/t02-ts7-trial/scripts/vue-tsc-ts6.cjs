/**
 * 让根目录的 vue-tsc 改用“当前包解析到的 typescript”（TS 6）做检查，只用于对比，不改依赖与 lockfile。
 *
 * vue-tsc 缺省按自己所在位置解析 `typescript/lib/tsc`，提升到根 node_modules 后拿到的是根上的 5.9.3，
 * 不是包声明的 6.x。`run(tscPath)` 是它自己导出的入口。
 *
 * 用法（在包目录里）：node <本文件> --noEmit -p tsconfig.web.json
 */
"use strict";

const {createRequire} = require("node:module");
const {join} = require("node:path");

const fromPackage = createRequire(join(process.cwd(), "package.json"));
const fromHere = createRequire(__filename);
fromHere("vue-tsc").run(fromPackage.resolve("typescript/lib/tsc"));
