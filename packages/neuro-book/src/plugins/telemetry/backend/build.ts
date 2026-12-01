/**
 * 产品装配遥测时用的两个常量（docs/specs/telemetry/client.md 的“发行构建”、输出 15）：这份构建是不是发行构建，生产写入口的地址。
 * 都不读环境变量：环境变量会被子进程继承、也能被别人设上，只能用来关（`NBOOK_TELEMETRY=off`，见 `gate.ts`），不能用来开或改地址。
 */

/**
 * 发行构建的标记：发出去的应用包只由 `scripts/pack-app.ts` 打出，它在 `Bun.build` 上把这个标识符换成 `true`（`RELEASE_BUILD_DEFINE`）。
 * 开发服务、`build:server`、`build:e2e` 与测试都不经 `pack-app`，标识符没有定义，`typeof` 得 `"undefined"`，这里取 `false`。
 * 声明成全局标识符而不是 `process.env.X`：后者在没被替换的构建里会读到真实的环境变量。
 */
declare const NBOOK_RELEASE_BUILD: boolean | undefined;

/** `pack-app` 交给 `Bun.build` 的 `define`；键与上面声明的标识符相同，`build.test.ts` 按真实的打包核对。 */
export const RELEASE_BUILD_DEFINE: Readonly<Record<string, string>> = {NBOOK_RELEASE_BUILD: "true"};

export const RELEASE_BUILD: boolean = typeof NBOOK_RELEASE_BUILD === "boolean" && NBOOK_RELEASE_BUILD;

/**
 * 生产写入口的地址（只有协议、主机与端口，路径取合同包的 `INGEST_PATHS`）。空时关卡回 `no-address`，发行构建也不发。
 * 这个地址打进发出去的版本，以后换地址时没升级的旧版本仍发往这里，所以官方站一直留着这个主机名（w00037 t13）。
 *
 * 发布流水线起的发行构建会出网：`release:prepare` 读这一行（`scripts/release/telemetry-smoke.ts`），非空时核对
 * `release.yml` 的每个冒烟作业都设了 `NBOOK_TELEMETRY=off`（变量名是跨版本的合同，见 `nbook/shared/telemetry-env`）。这一行保持
 * `export const PRODUCTION_INGEST_ORIGIN = "<地址>";` 的写法，检查按它读。
 */
export const PRODUCTION_INGEST_ORIGIN = "https://telemetry.neurobook.net";
