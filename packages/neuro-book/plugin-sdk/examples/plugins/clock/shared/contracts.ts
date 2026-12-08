/**
 * `example.clock` 对其它插件公开的合同。
 *
 * 别的插件在运行时只引用这个文件（`src/architecture.test.ts` 检查）：要用报时服务，就从这里拿服务键 `clockKey`，
 * 写进自己入口的 `dependencies`。不从 `backend/` 拿，是因为那会把 clock 的实现连同它的依赖一起拉进对方的代码，对方
 * 也会跟着 clock 的内部改动而改动。
 */

import {definePlugin, defineServiceKey} from "@notnotype/nb-plugin-sdk";
import type {ServiceKey} from "@notnotype/nb-plugin-sdk";

/**
 * 插件的身份：id、版本，以及它在哪些运行位置有入口。`definePlugin` 绑定插件 id，入口与贡献都从它取；放在合同模块里，
 * 插件描述（`plugin.ts`）与各侧的入口模块都引用这里，互相之间不引用。报时只在服务端有入口。
 *
 * id 是 `<发布者>.<名字>` 两段：发布者 `example` 与名字 `clock` 在这个插件目录的 `package.json` 里写（`publisher`、`name`），
 * 构建预设读它们拼出 id，并核对它与这里写的是同一个；不一致时构建失败，免得清单与代码各说各的。名字 `clock` 不带 `nbook-`：
 * 带这个前缀的是发布插件的仓库名（朗读插件的仓库叫 `nbook-tts`，id 是 `<发布者>.tts`），插件 id 一旦发出去就不能改，仓库名
 * 以后可以换，所以前缀不进 id；`nbooke create nbook-tts` 会自动去掉它，`package.json` 的 `name` 自己写成 `nbook-…` 时构建给
 * 警告。示例的目录名也不带前缀：示例都在本仓库里，不是单独的仓库，约定管不到它们。发布者 `example` 只给示例用，真正
 * 发布的插件换成自己的发布者（`my`、`local` 同样只在本机用）。命名与发布前的规范见 SDK 包里的 `GUIDELINES.md`。
 */
export const plugin = definePlugin({id: "example.clock", version: "0.1.0", locations: ["server"]});

/** `until` 的结果：到点为 `ok: true`；clock 的入口停止时还没到点为 `stopped`。 */
export type UntilResult = {readonly ok: true} | {readonly ok: false; readonly code: "stopped"};

/**
 * 报时服务。它是本地服务（只在同一个实例里用），但用它的可能是第三方插件，所以按数据面的约束写：方法都返回
 * Promise，参数与结果是普通数据，失败以结构化结果返回，不抛（docs/specs/runtime/plugin-api.md 的“远程形态约束”）。
 * 这样以后插件移出宿主进程时，只换传输，不改接口。
 */
export interface ClockService {
    /** 当前时间，毫秒。 */
    now(): Promise<number>;
    /** 等到时刻 `at`（毫秒）。已经过了的时刻立即返回 `ok: true`。 */
    until(at: number): Promise<UntilResult>;
}

/**
 * 服务键。服务按 id 识别（docs/adr/0025-service-keys-by-id.md），id 写成“提供它的插件 id + `/` + 名字”，并且只在
 * 提供方的这个文件里定义一次：别处再定义同一个 id 就是同一个键，两份定义一旦写得不一样就会互相冒充。
 */
export const clockKey: ServiceKey<ClockService> = defineServiceKey<ClockService>("example.clock/clock");
