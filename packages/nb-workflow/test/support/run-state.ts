import type { WorkflowRunState } from "../../src/index";

/** 一份最小的运行状态，直接喂给 Backend。 */
export function sampleRunState(
    runId: string,
    overrides: Partial<WorkflowRunState> = {},
): WorkflowRunState {
    const createdAt = "2026-12-19T08:00:00.000Z";
    return {
        runId,
        definition: {
            key: "sample",
            version: "1",
            manifestHash: "sha256:sample",
        },
        input: { kind: "inline", value: null },
        extensionContext: {},
        status: "running",
        cancelRequestedAt: null,
        budget: null,
        checkpoint: null,
        pendingAsks: [],
        pendingWaits: [],
        logs: [],
        progress: null,
        journal: [],
        revision: 0,
        createdAt,
        updatedAt: createdAt,
        ...overrides,
    };
}
