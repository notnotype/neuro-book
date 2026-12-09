#!/usr/bin/env bun
/**
 * `tsc-native`：用 TypeScript 7（Go 写的原生编译器）跑 tsc，参数原样转交，退出码原样交回。
 *
 * 为什么单独一个 workspace：TypeScript 7 没有 TS 6 那套编程接口，vue-tsc、架构测试、nb-workflow 的运行时代码
 * 都要 `import "typescript"` 拿 TS 6，所以包名 `typescript` 留给 TS 6；TS 7 的命令名也是 `tsc`，和 TS 6 装在
 * 同一个 `node_modules/.bin` 里时谁生效取决于安装顺序。这里只依赖 TS 7、从本目录解析它，`tsc` 命令只链接进本
 * workspace，别的包看到的 `tsc` 不变。
 *
 * 只用于 `--noEmit` 的类型检查。`.vue` 程序仍用 vue-tsc（它接不上 TS 7）；要产出文件的构建仍用 TS 6 的 tsc。
 * vue-tsc 支持 TS 7 后，或者全部编程接口的使用方都换成 `@typescript/typescript6` 后，可以去掉这一层。
 */

import {createRequire} from "node:module";
import {dirname, join} from "node:path";

const require = createRequire(import.meta.url);
const manifest = require.resolve("typescript/package.json");
const {version} = require(manifest) as {readonly version: string};
if (!version.startsWith("7.")) {
    console.error(`tsc-native：解析到的 typescript 是 ${version}，不是 7.x；先在仓库根运行 bun install`);
    process.exit(2);
}
const child = Bun.spawn([process.execPath, join(dirname(manifest), "bin", "tsc"), ...process.argv.slice(2)], {stdio: ["inherit", "inherit", "inherit"]});
process.exit(await child.exited);
