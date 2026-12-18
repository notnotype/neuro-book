/**
 * 一轮真实 nb-harness 内核运行的日志事件（`raw.log({afterSeq: 0})` 的原样结果）：用户提问、思考、两次工具调用（其中 web_search
 * 查不到、报错）、带 Markdown 粗体的最终回复与用量。“内核日志回放”场景把事件按先后交给 nb-agent-ui 的 `createKernelTranscript`，
 * 看真实日志画成什么样。本文件由 `packages/neuro-book/scripts/record-lab-agent-replay.ts` 生成，不手改；重录与适配器的喂法见
 * 那个脚本的文件头与 `packages/nb-agent-ui/src/kernel-transcript.test.ts`。
 */

export const harnessReplayEvents: readonly unknown[] = [
  {
    "id": "4de464c29ae6",
    "seq": 1,
    "at": 1792660096000,
    "parent": null,
    "scope": "path",
    "kind": "ctrl",
    "type": "sessionCreated",
    "version": 1,
    "source": "kernel",
    "data": {
      "initial": {}
    }
  },
  {
    "id": "1e80b5de0dfb",
    "seq": 2,
    "at": 1792660096000,
    "parent": null,
    "scope": "session",
    "kind": "ctrl",
    "type": "profileChanged",
    "version": 1,
    "source": "kernel",
    "data": {
      "profile": "test.profile",
      "hash": "4f704cf55bb1b8a0293885fdb1a06b04247fe29022919b7e61820604075521d6",
      "from": null,
      "reason": "created",
      "manifest": [
        {
          "id": "test.profile",
          "version": "1",
          "plugin": null
        }
      ]
    }
  },
  {
    "id": "8dc00c4d2e6a",
    "seq": 3,
    "at": 1792660096000,
    "parent": null,
    "scope": "session",
    "kind": "ctrl",
    "type": "wakeGate",
    "version": 1,
    "source": "kernel",
    "data": {
      "open": true,
      "cause": "created"
    }
  },
  {
    "id": "6ad556c38fd5",
    "seq": 4,
    "at": 1792660097000,
    "parent": null,
    "scope": "session",
    "kind": "ctrl",
    "type": "inputQueued",
    "version": 1,
    "source": "kernel",
    "data": {
      "id": "08e95ecdd146",
      "input": {
        "text": "第三章里谁听见了第十二下钟声？"
      },
      "mode": "followup",
      "commandId": "cmd-1"
    }
  },
  {
    "id": "e5dfb367eb09",
    "seq": 5,
    "at": 1792660097000,
    "parent": "4de464c29ae6",
    "scope": "path",
    "kind": "ctrl",
    "type": "runStarted",
    "version": 1,
    "source": "kernel",
    "data": {
      "runId": "3a5c7dc7944d",
      "kind": "chat"
    }
  },
  {
    "id": "9a6272a90555",
    "seq": 6,
    "at": 1792660097000,
    "parent": null,
    "scope": "session",
    "kind": "ctrl",
    "type": "inputConsumed",
    "version": 1,
    "source": "kernel",
    "data": {
      "id": "08e95ecdd146",
      "runId": "3a5c7dc7944d"
    }
  },
  {
    "id": "b09114665257",
    "seq": 7,
    "at": 1792660097000,
    "parent": "e5dfb367eb09",
    "scope": "path",
    "kind": "ctrl",
    "type": "turnStarted",
    "version": 1,
    "source": "kernel",
    "data": {
      "turnId": "66eebe06f4c4",
      "inputId": "08e95ecdd146"
    }
  },
  {
    "id": "959f08519e16",
    "seq": 8,
    "at": 1792660097000,
    "parent": "b09114665257",
    "scope": "path",
    "kind": "conv",
    "type": "input",
    "version": 1,
    "source": "kernel",
    "position": {
      "kind": "attachment",
      "turn": "66eebe06f4c4"
    },
    "data": {
      "text": "第三章里谁听见了第十二下钟声？",
      "queued": "08e95ecdd146",
      "commandId": "cmd-1"
    }
  },
  {
    "id": "f0f4f77db2af",
    "seq": 9,
    "at": 1792660097000,
    "parent": null,
    "scope": "session",
    "kind": "ctrl",
    "type": "commandAccepted",
    "version": 1,
    "source": "kernel",
    "data": {
      "commandId": "cmd-1",
      "name": "send",
      "value": {
        "inputId": "08e95ecdd146",
        "runId": "3a5c7dc7944d",
        "placement": "taken"
      },
      "argsHash": "5c5b6fc641d8a019c278bd1ca1294a6a8fbccd0b7a8d0320d02884b2bdbf775a"
    }
  },
  {
    "id": "c77c5276f204",
    "seq": 10,
    "at": 1792660097000,
    "parent": "959f08519e16",
    "scope": "path",
    "kind": "ctrl",
    "type": "toolsAnnounced",
    "version": 1,
    "source": "kernel",
    "data": {
      "tools": [
        {
          "id": "lab.read",
          "version": "1"
        },
        {
          "id": "lab.web_search",
          "version": "1"
        }
      ]
    }
  },
  {
    "id": "f6430799a08f",
    "seq": 11,
    "at": 1792660097000,
    "parent": "c77c5276f204",
    "scope": "path",
    "kind": "ctrl",
    "type": "modelStarted",
    "version": 1,
    "source": "kernel",
    "data": {
      "request": 1,
      "purpose": "turn",
      "model": "test/model",
      "hash": "2fc1018d994115f62cd433403eec6d409dc356414f034f8149f22ed2f0e859b7",
      "now": 1792660097000,
      "invocation": "dda9de83c5d4",
      "modifiedBy": []
    }
  },
  {
    "id": "c1c5188d4758",
    "seq": 12,
    "at": 1792660097000,
    "parent": "f6430799a08f",
    "scope": "path",
    "kind": "conv",
    "type": "assistant",
    "version": 1,
    "source": "kernel",
    "data": {
      "request": 1,
      "content": [
        {
          "kind": "thinking",
          "text": "先读第三章，再查一下钟声的说法。",
          "signature": "sig-1"
        }
      ],
      "toolCalls": [
        {
          "id": "call-1-1",
          "tool": "lab.read",
          "args": {
            "path": "/正文/第三章 雨夜.md"
          }
        },
        {
          "id": "call-1-2",
          "tool": "lab.web_search",
          "args": {
            "query": "钟楼 报时 十二下"
          }
        }
      ],
      "stopReason": "tool",
      "usage": {
        "input": 1200,
        "output": 80,
        "cacheRead": 0,
        "cacheWrite": 0,
        "cost": null,
        "complete": true
      },
      "model": "test/model"
    }
  },
  {
    "id": "05080127447a",
    "seq": 13,
    "at": 1792660097000,
    "parent": "c1c5188d4758",
    "scope": "path",
    "kind": "ctrl",
    "type": "toolStarted",
    "version": 1,
    "source": "kernel",
    "data": {
      "callId": "call-1-1",
      "tool": "lab.read",
      "args": {
        "path": "/正文/第三章 雨夜.md"
      },
      "invocation": "7556fd804756",
      "approval": {
        "by": "test-policy"
      }
    }
  },
  {
    "id": "cd7fecb30a15",
    "seq": 14,
    "at": 1792660097000,
    "parent": "05080127447a",
    "scope": "path",
    "kind": "ctrl",
    "type": "toolStarted",
    "version": 1,
    "source": "kernel",
    "data": {
      "callId": "call-1-2",
      "tool": "lab.web_search",
      "args": {
        "query": "钟楼 报时 十二下"
      },
      "invocation": "d4ebb3b9cb2c",
      "approval": {
        "by": "test-policy"
      }
    }
  },
  {
    "id": "01f61f2eceed",
    "seq": 15,
    "at": 1792660099000,
    "parent": "cd7fecb30a15",
    "scope": "path",
    "kind": "conv",
    "type": "toolResult",
    "version": 1,
    "source": "kernel",
    "data": {
      "callId": "call-1-1",
      "tool": "lab.read",
      "text": "第三章 雨夜\n\n钟声敲到第十二下，雨还没有停。（/正文/第三章 雨夜.md）",
      "status": "ok"
    }
  },
  {
    "id": "d9c0b3612fac",
    "seq": 16,
    "at": 1792660099000,
    "parent": "01f61f2eceed",
    "scope": "path",
    "kind": "conv",
    "type": "toolResult",
    "version": 1,
    "source": "kernel",
    "data": {
      "callId": "call-1-2",
      "tool": "lab.web_search",
      "text": "没有找到相关内容",
      "status": "error",
      "code": "lab-not-found"
    }
  },
  {
    "id": "dc74b297b7a4",
    "seq": 17,
    "at": 1792660099000,
    "parent": "d9c0b3612fac",
    "scope": "path",
    "kind": "ctrl",
    "type": "modelStarted",
    "version": 1,
    "source": "kernel",
    "data": {
      "request": 2,
      "purpose": "turn",
      "model": "test/model",
      "hash": "dab3e4eb8a56083612f290a27d101e59f03b5a33f5906dde58c00ff17ca4d028",
      "now": 1792660099000,
      "invocation": "499498bc5cb6",
      "modifiedBy": []
    }
  },
  {
    "id": "ad8095ab4030",
    "seq": 18,
    "at": 1792660099000,
    "parent": "dc74b297b7a4",
    "scope": "path",
    "kind": "conv",
    "type": "assistant",
    "version": 1,
    "source": "kernel",
    "data": {
      "request": 2,
      "content": [
        {
          "kind": "text",
          "text": "第三章里只有**林默**听见了第十二下钟声：他在钟表铺里数着，旁人都以为只敲了十一下。"
        }
      ],
      "toolCalls": [],
      "stopReason": "stop",
      "usage": {
        "input": 1500,
        "output": 60,
        "cacheRead": 1100,
        "cacheWrite": 0,
        "cost": null,
        "complete": true
      },
      "model": "test/model"
    }
  },
  {
    "id": "8c47f63bbfd2",
    "seq": 19,
    "at": 1792660099000,
    "parent": "ad8095ab4030",
    "scope": "path",
    "kind": "ctrl",
    "type": "turnEnded",
    "version": 1,
    "source": "kernel",
    "data": {
      "turnId": "66eebe06f4c4",
      "reason": "completed"
    }
  },
  {
    "id": "29648e705f6d",
    "seq": 20,
    "at": 1792660099000,
    "parent": "8c47f63bbfd2",
    "scope": "path",
    "kind": "ctrl",
    "type": "runEnded",
    "version": 1,
    "source": "kernel",
    "data": {
      "runId": "3a5c7dc7944d",
      "reason": "completed"
    }
  }
];
