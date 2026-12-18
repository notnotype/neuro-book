/**
 * 子路径 `@notnotype/nb-canon/sample`：t16 原型里的星瑕样本（故事种子、三章、十一次写入）与把它换成写入请求的转换。给内核的
 * 样本测试、应用的样本项目脚本与 e2e 共用同一份数据；不进主入口。JSON 用静态导入而不是按路径读文件：打包后的服务端产物旁边没有这个文件，作品模板“示例书《星瑕》”要在发布版里用。
 */

import type {PrototypeSample} from "./convert";
import prototype from "./xingxia-prototype.json";

export {componentDeclarations, IdMap, prototypeTypes, toRequest, typeId, type PrototypeSample, type PrototypeState, type SampleType, type SampleTypes} from "./convert";

/** 原型导出的样本（`xingxia-prototype.json`，原样保留，不手改）。 */
export async function loadXingxiaSample(): Promise<PrototypeSample> {
    // 每次给一份新的：调用方会改写它（换地址、重编号），不能共用同一个对象。
    return structuredClone(prototype) as unknown as PrototypeSample;
}
