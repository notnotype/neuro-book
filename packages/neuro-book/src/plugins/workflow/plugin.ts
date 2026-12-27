import type {PluginDescriptor} from "nbook/manifest";
import {PRODUCT_VERSION} from "nbook/shared/product";

/**
 * 工作流宿主（docs/specs/workflow/host.md）：别的服务端插件登记一条分步或单步流式的流程，由它持久受控运行。
 * 只有服务端入口：模型服务与任务清单只在服务端；项目子进程在书关闭后会退出，而流程可能还在运行或等待人工拍板。
 */
export const descriptor: PluginDescriptor = {
    id: "nbook.workflow",
    version: PRODUCT_VERSION,
    locations: ["server"],
};
