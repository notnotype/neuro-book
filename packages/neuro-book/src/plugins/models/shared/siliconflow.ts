/**
 * 硅基流动（SiliconFlow）识别与排序规则：
 * 硅基流动中国站上 `Pro/` 前缀模型仅扣除充值现金余额、不能使用赠送代金券，非 `Pro/` 模型优先消耗赠送代金券。
 * 在模板为 `siliconflow` 或接口地址为 `api.siliconflow.cn` 时，列表始终把非 `Pro/` 模型排在 `Pro/` 之前，
 * 并由界面给 `Pro/` 模型展示克制的扣费提示。
 */

const SILICONFLOW_TEMPLATE = "siliconflow";
const SILICONFLOW_CN_HOST = "api.siliconflow.cn";

/** 是否指向硅基流动中国站：有生效地址时优先按域名判定（避免基于模板改了国际站或第三方中转时误伤），无地址时回退模板判断。 */
export function isSiliconFlowEndpoint(template: string | null | undefined, baseUrl: string | null | undefined): boolean {
    if (typeof baseUrl === "string" && baseUrl.trim() !== "") {
        try {
            return new URL(baseUrl.trim()).hostname.toLowerCase().replace(/\.$/u, "") === SILICONFLOW_CN_HOST;
        } catch {
            return false;
        }
    }
    return template === SILICONFLOW_TEMPLATE;
}

/** 是否为硅基流动 `Pro/` 前缀模型（仅扣充值余额，不可用赠送代金券）。 */
export function isSiliconFlowProModel(id: string): boolean {
    return /^pro\//iu.test(id);
}

/** 硅基流动场景下稳定排序：非 `Pro/` 在前，`Pro/` 在后，各组内保持原序。 */
export function orderSiliconFlowModels<T extends {readonly id: string}>(rows: readonly T[], siliconFlow: boolean): readonly T[] {
    if (!siliconFlow || rows.length <= 1) return rows;
    const regular: T[] = [];
    const pro: T[] = [];
    for (const row of rows) {
        if (isSiliconFlowProModel(row.id)) pro.push(row);
        else regular.push(row);
    }
    return pro.length === 0 || regular.length === 0 ? rows : [...regular, ...pro];
}
