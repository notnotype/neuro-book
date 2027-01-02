/**
 * NeuroBook 题目三（改了再写：只重写一段、只写到某一条、没头绪时给方向）
 * 席位 乙 · 全功能真实交互脚本
 */
(function () {
  "use strict";

  const B = window.NBBase;
  const D = window.NBData;
  const T3D = window.NBTopic3Data;
  if (!B || !D || !T3D) return;

  // 保存原始章节快照，便于演示条无污染切换场面
  const ORIGINAL_CHAPTERS = JSON.parse(JSON.stringify(D.chapters));

  const esc = (s) =>
    String(s).replace(/[&<>"']/g, (c) => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;" }[c]));

  /* ── 句级中文新旧对照（让没变的句子保持平常墨色，删红增绿清晰雅致） ── */
  function splitClauses(text) {
    const parts = text.match(/[^，。！？；：“”\n]+[，。！？；：“”\n]*|[，。！？；：“”\n]+/g);
    return parts || [text];
  }

  function diffTextHtml(oldText, newText) {
    const a = splitClauses(oldText || "");
    const b = splitClauses(newText || "");
    const n = a.length;
    const m = b.length;
    const dp = Array.from({ length: n + 1 }, () => new Array(m + 1).fill(0));
    for (let i = n - 1; i >= 0; i--) {
      for (let j = m - 1; j >= 0; j--) {
        dp[i][j] = a[i] === b[j] ? dp[i + 1][j + 1] + 1 : Math.max(dp[i + 1][j], dp[i][j + 1]);
      }
    }
    let i = 0;
    let j = 0;
    const out = [];
    while (i < n || j < m) {
      if (i < n && j < m && a[i] === b[j]) {
        out.push(esc(a[i]));
        i++;
        j++;
      } else if (i < n && (j === m || dp[i + 1][j] >= dp[i][j + 1])) {
        out.push(`<span class="t3-diff-del">${esc(a[i])}</span>`);
        i++;
      } else {
        out.push(`<span class="t3-diff-add">${esc(b[j])}</span>`);
        j++;
      }
    }
    return out.join("");
  }

  function renderDiffParagraphs(oldParas, newParas) {
    const maxLen = Math.max(oldParas.length, newParas.length);
    const html = [];
    for (let k = 0; k < maxLen; k++) {
      const o = oldParas[k] || "";
      const n = newParas[k] || "";
      if (o && n) {
        html.push(`<p>${diffTextHtml(o, n)}</p>`);
      } else if (o) {
        html.push(`<p><span class="t3-diff-del">${esc(o)}</span></p>`);
      } else if (n) {
        html.push(`<p><span class="t3-diff-add">${esc(n)}</span></p>`);
      }
    }
    return html.join("");
  }

  /* ── 轻提示条（演示用：如点“去设置”） ── */
  const toastEl = document.createElement("div");
  toastEl.className = "t3-toast";
  document.body.appendChild(toastEl);
  let toastTimer = null;
  function showToast(msg) {
    clearTimeout(toastTimer);
    toastEl.textContent = msg;
    toastEl.classList.add("is-open");
    toastTimer = setTimeout(() => toastEl.classList.remove("is-open"), 2600);
  }

  /* ── 题目三全局状态 ── */
  const T3 = {
    activeScene: "normal",

    // 1) 改了节拍局部重写
    modifiedByChapter: {}, // chapterId -> { [beatId]: { oldText, newText, oldQuote } }
    editingBeatId: null,
    rewriteSession: null, // { chapterId, phase, blocks, proseDirty, beatDirty, controllers }
    rewriteUndo: null, // { chapterId, prevProse, prevBeats, timer }
    inlineConflict: false, // 模拟正文已有未收的行内改稿
    conflictBannerOpen: false,

    // 2) 只写到某一条
    cutBeatId: null,
    cutWordOverride: null,
    cutNoteOpen: false,
    cutNoteText: "",
    partialWrite: {
      phase: "idle", // idle | writing | done | stopped | error
      streamText: "",
      draft: null,
      error: null,
      controller: null,
      overshootMsg: null,
      untilBeatIndex: -1,
      untilBeatNum: 0,
      count: 0,
    },

    // 3) 没头绪时给几个方向
    dir: {
      open: false,
      phase: "idle", // idle | loading | ready | error
      items: [],
      batchCursor: 0,
      hintText: "",
      error: null,
      confirmItemId: null, // 粗纲非空时展开“接在后面 / 替换”
      undoDraft: null,
      timer: null,
      sourceNote: "结合第 3 章与未收伏笔",
    },
  };

  function getModMap(chapterId) {
    const id = String(chapterId || B.getActiveChapter().id);
    if (!T3.modifiedByChapter[id]) T3.modifiedByChapter[id] = {};
    return T3.modifiedByChapter[id];
  }

  function getModifiedList(ch) {
    const map = getModMap(ch.id);
    return ch.beats.filter((b) => map[b.id]).map((b, idx) => ({ beat: b, index: ch.beats.indexOf(b), record: map[b.id] }));
  }

  function clearPartialWrite() {
    if (T3.partialWrite.controller) {
      T3.partialWrite.controller.stop();
      T3.partialWrite.controller = null;
    }
    T3.partialWrite = {
      phase: "idle",
      streamText: "",
      draft: null,
      error: null,
      controller: null,
      overshootMsg: null,
      untilBeatIndex: -1,
      untilBeatNum: 0,
      count: 0,
    };
    B.setStreamingText("", false);
    const after = B.slots.proseAfter;
    if (after) after.innerHTML = "";
  }

  function stopRewriteControllers() {
    if (!T3.rewriteSession) return;
    (T3.rewriteSession.controllers || []).forEach((c) => c && c.stop && c.stop());
    T3.rewriteSession.controllers = [];
  }

  function clearRewriteSession() {
    stopRewriteControllers();
    T3.rewriteSession = null;
    T3.conflictBannerOpen = false;
    B.slots.proseTop.innerHTML = "";
  }

  function resetAllChaptersFromSnapshot() {
    clearPartialWrite();
    clearRewriteSession();
    T3.modifiedByChapter = {};
    T3.editingBeatId = null;
    T3.cutBeatId = null;
    T3.cutWordOverride = null;
    T3.cutNoteOpen = false;
    T3.cutNoteText = "";
    T3.inlineConflict = false;
    T3.conflictBannerOpen = false;
    T3.rewriteUndo = null;
    T3.dir.open = false;
    T3.dir.phase = "idle";
    T3.dir.confirmItemId = null;
    T3.dir.undoDraft = null;
    if (T3.dir.timer) clearTimeout(T3.dir.timer);
    B.mockModel.setStatus("ready");

    const fresh = JSON.parse(JSON.stringify(ORIGINAL_CHAPTERS));
    D.chapters.length = 0;
    fresh.forEach((c) => D.chapters.push(c));
  }

  /* ── 根据节拍 quote 估算正文段落区间（核心逻辑：无起止段号时按相邻拍推算） ── */
  function estimateParagraphRange(ch, beat) {
    const paras = ch.prose || [];
    if (!paras.length) return null;
    const q = (beat.quote || "").trim();
    let hit = -1;
    if (q) {
      hit = paras.findIndex((p) => p.includes(q));
      if (hit === -1 && q.length > 8) {
        const shortQ = q.slice(0, 8);
        hit = paras.findIndex((p) => p.includes(shortQ));
      }
    }
    if (hit === -1) return null; // 原句失联！

    const beatIdx = ch.beats.findIndex((b) => b.id === beat.id);
    // 找下一条已写拍的原句段落作为上界参考
    let nextHit = paras.length;
    for (let k = beatIdx + 1; k < ch.beats.length; k++) {
      const nq = (ch.beats[k].quote || "").trim();
      if (!nq) continue;
      const idx = paras.findIndex((p, pi) => pi > hit && p.includes(nq.slice(0, Math.min(10, nq.length))));
      if (idx !== -1) {
        nextHit = idx;
        break;
      }
    }
    const endIdx = Math.max(hit, Math.min(paras.length - 1, Math.min(hit + 2, nextHit - 1)));
    return { startIdx: hit, endIdx };
  }

  function buildVariantsForBeat(beat, oldParas, customHint) {
    const preset = T3D.rewriteVariants[beat.id];
    if (preset && preset.length && !customHint) {
      return JSON.parse(JSON.stringify(preset));
    }
    // 通用真实感重写生成（覆盖 15 条节拍或用户自定义文字与微调要求）
    const baseText = oldParas.join("\n\n");
    const newBeatLine = beat.text;
    const v1Paras = oldParas.slice();
    if (customHint) {
      if (preset && preset[1]) {
        const p2 = preset[1].paragraphs.slice();
        p2[p2.length - 1] = p2[p2.length - 1].replace(/。$/, "") + `（按「${customHint}」收紧语气）。`;
        return [{ label: "微调版", note: `按要求：${customHint}`, paragraphs: p2, newQuote: p2[0].slice(0, 22) }];
      }
      v1Paras[v1Paras.length - 1] = `她顿了顿，顺着「${newBeatLine}」的心思压低了声音，${customHint}。`;
      return [{ label: "微调版", note: `按要求：${customHint}`, paragraphs: v1Paras, newQuote: v1Paras[0].slice(0, 20) }];
    }
    if (beat.id === "m7") {
      return T3D.rewriteVariants.b3_3.map((v) => ({ ...v, paragraphs: v.paragraphs.slice() }));
    }
    if (beat.id === "m11") {
      return T3D.rewriteVariants.b3_5.map((v) => ({ ...v, paragraphs: v.paragraphs.slice() }));
    }
    const first = oldParas[0] || "";
    const rewrittenFirst = first.length > 26
      ? first.slice(0, 14) + `停了半拍，终究按「${newBeatLine}」换了做法，` + first.slice(-14)
      : `她停了半拍，按「${newBeatLine}」改变了原本的打算。`;
    const alt = oldParas.slice();
    alt[0] = rewrittenFirst;
    return [
      { label: "第 1 版", note: "按新节拍改写", paragraphs: alt, newQuote: rewrittenFirst.slice(0, 20) },
      { label: "第 2 版", note: "换一版：动作更轻", paragraphs: [rewrittenFirst.replace("停了半拍", "微微垂下眼"), ...oldParas.slice(1)], newQuote: rewrittenFirst.slice(0, 18) },
    ];
  }

  /* ── 发起局部重写（先圈选范围，检查与行内编辑器互斥） ── */
  function startBeatRewriteScope(targetBeatId) {
    const ch = B.getActiveChapter();
    if (T3.inlineConflict) {
      T3.conflictBannerOpen = true;
      renderAll();
      return;
    }
    clearPartialWrite();
    const modList = getModifiedList(ch);
    const selected = targetBeatId
      ? modList.filter((m) => m.beat.id === targetBeatId)
      : modList;
    if (!selected.length) return;

    const blocks = [];
    let hasMissing = false;

    for (const item of selected) {
      const range = estimateParagraphRange(ch, item.beat);
      if (!range) {
        hasMissing = true;
        blocks.push({
          id: "blk_" + item.beat.id,
          beatIds: [item.beat.id],
          beatNums: [item.index + 1],
          beatSummary: item.beat.text,
          startIdx: -1,
          endIdx: -1,
          missing: true,
          variants: [],
          variantIdx: 0,
          streamText: "",
          diffState: null,
          cut: false,
          extraHint: "",
          refineOpen: false,
          errorMsg: null,
          errorSettings: null,
        });
      } else {
        // 如果与上一个块区间重叠或紧挨，自动归拢成一个连续重写块
        const prev = blocks[blocks.length - 1];
        if (prev && !prev.missing && range.startIdx <= prev.endIdx + 1) {
          prev.endIdx = Math.max(prev.endIdx, range.endIdx);
          prev.beatIds.push(item.beat.id);
          prev.beatNums.push(item.index + 1);
          prev.beatSummary += "；" + item.beat.text;
        } else {
          blocks.push({
            id: "blk_" + item.beat.id,
            beatIds: [item.beat.id],
            beatNums: [item.index + 1],
            beatSummary: item.beat.text,
            startIdx: range.startIdx,
            endIdx: range.endIdx,
            missing: false,
            variants: [],
            variantIdx: 0,
            streamText: "",
            diffState: null,
            cut: false,
            extraHint: "",
            refineOpen: false,
            errorMsg: null,
            errorSettings: null,
          });
        }
      }
    }

    T3.rewriteSession = {
      chapterId: ch.id,
      phase: hasMissing && blocks.every((b) => b.missing) ? "missing_quote" : "scope",
      blocks,
      proseDirty: false,
      beatDirty: false,
      controllers: [],
    };
    renderAll();

    // 自动滚动到第一个圈选块
    setTimeout(() => {
      const firstZone = document.querySelector(".t3-zone");
      if (firstZone) firstZone.scrollIntoView({ behavior: "smooth", block: "center" });
    }, 40);
  }

  /* ── 执行流式局部重写 ── */
  function runRewriteStream(blockId, opts) {
    const sess = T3.rewriteSession;
    const ch = B.getActiveChapter();
    if (!sess) return;
    const o = opts || {};

    const targets = blockId ? sess.blocks.filter((b) => b.id === blockId) : sess.blocks.filter((b) => !b.missing);
    if (!targets.length) return;

    // 校验 4000 字上限
    const totalChars = targets.reduce((sum, blk) => {
      const txt = ch.prose.slice(blk.startIdx, blk.endIdx + 1).join("");
      return sum + txt.length;
    }, 0);
    if (totalChars > 4000) {
      showToast("圈选范围超过单次局部重写上限（4,000 字），请少选几段。");
      return;
    }

    // 检查假模型状态
    const status = B.mockModel.getStatus();
    if (status !== "ready") {
      const errMap = {
        unconfigured: { msg: "还没接模型，去设置里配好后再重写。", settings: "roles" },
        quota: { msg: "当前模型额度已用完，更换模型或检查余额后再试。", settings: "providers" },
        network: { msg: "暂时连不上模型服务，圈选范围已保留，可稍后再试。", settings: null },
        "rate-limit": { msg: "模型那边此刻太忙，稍等几秒再试一次。", settings: null },
      };
      const info = errMap[status] || errMap.network;
      targets.forEach((blk) => {
        blk.errorMsg = info.msg;
        blk.errorSettings = info.settings;
      });
      sess.phase = "error";
      renderAll();
      return;
    }

    stopRewriteControllers();
    sess.phase = "streaming";
    sess.proseDirty = false;
    sess.beatDirty = false;

    let remaining = targets.length;
    targets.forEach((blk) => {
      blk.errorMsg = null;
      blk.errorSettings = null;
      blk.cut = false;
      blk.diffState = null;
      blk.refineOpen = false;
      blk.streamText = "";

      const oldParas = ch.prose.slice(blk.startIdx, blk.endIdx + 1);
      const firstBeat = ch.beats.find((b) => b.id === blk.beatIds[0]) || { id: "", text: blk.beatSummary };

      if (o.nextVariant && blk.variants.length > 0) {
        blk.variantIdx = (blk.variantIdx + 1) % blk.variants.length;
      } else if (o.refineHint) {
        const added = buildVariantsForBeat(firstBeat, oldParas, o.refineHint)[0];
        blk.variants.push(added);
        blk.variantIdx = blk.variants.length - 1;
      } else {
        blk.variants = buildVariantsForBeat(firstBeat, oldParas, blk.extraHint.trim());
        blk.variantIdx = 0;
      }

      const targetVariant = blk.variants[blk.variantIdx];
      const fullText = targetVariant.paragraphs.join("\n\n");
      let pos = 0;
      let stopped = false;
      let timer = null;

      function tick() {
        if (stopped) return;
        const step = Math.min(fullText.length - pos, 4 + Math.floor(Math.random() * 5));
        pos += step;
        blk.streamText = fullText.slice(0, pos);
        updateStreamDomForBlock(blk);
        if (pos >= fullText.length) {
          stopped = true;
          remaining--;
          if (remaining <= 0) {
            sess.phase = "diff";
            renderAll();
          }
          return;
        }
        timer = setTimeout(tick, 16);
      }

      timer = setTimeout(tick, 140);
      sess.controllers.push({
        stop() {
          if (stopped) return;
          stopped = true;
          clearTimeout(timer);
          if (blk.streamText) {
            blk.cut = true;
            const cutParas = blk.streamText.split(/\n\n+/).filter(Boolean);
            blk.variants[blk.variantIdx] = {
              label: "半截改稿",
              note: "中途停下",
              paragraphs: cutParas,
              newQuote: (cutParas[0] || "").slice(0, 20),
            };
          }
        },
        rush() {
          if (stopped) return;
          stopped = true;
          clearTimeout(timer);
          blk.streamText = fullText;
          remaining--;
          if (remaining <= 0) {
            sess.phase = "diff";
            renderAll();
          }
        },
      });
    });

    renderAll();
  }

  function stopRewriteNow() {
    const sess = T3.rewriteSession;
    if (!sess || sess.phase !== "streaming") return;
    stopRewriteControllers();
    sess.phase = "diff";
    renderAll();
  }

  function updateStreamDomForBlock(blk) {
    const el = document.querySelector(`[data-t3-stream="${blk.id}"]`);
    if (!el) return;
    const paras = blk.streamText.split(/\n\n+/);
    el.innerHTML = paras.map((p) => `<p>${esc(p)}</p>`).join("");
  }

  /* ── 收下改动（支持逐处收下或全部收下，绿笔化为平常墨色并支持单步撤回） ── */
  function acceptRewriteBlocks(singleBlockId) {
    const sess = T3.rewriteSession;
    const ch = B.getActiveChapter();
    if (!sess) return;

    const prevProse = ch.prose.slice();
    const prevBeats = JSON.parse(JSON.stringify(ch.beats));
    const modMap = getModMap(ch.id);

    if (singleBlockId) {
      const blk = sess.blocks.find((b) => b.id === singleBlockId);
      if (blk) blk.diffState = "accepted";
      // 若还有未决定的块，只先标记这一块；全部决定后统一落盘
      const hasPending = sess.blocks.some((b) => !b.missing && !b.diffState);
      if (hasPending) {
        renderAll();
        return;
      }
    } else {
      sess.blocks.forEach((b) => {
        if (!b.missing && !b.diffState) b.diffState = "accepted";
      });
    }

    // 按从后往前顺序替换正文，避免段落下标偏移
    const accepted = sess.blocks
      .filter((b) => !b.missing && b.diffState === "accepted")
      .sort((a, b) => b.startIdx - a.startIdx);

    if (accepted.length > 0) {
      accepted.forEach((blk) => {
        const v = blk.variants[blk.variantIdx];
        if (!v) return;
        ch.prose.splice(blk.startIdx, blk.endIdx - blk.startIdx + 1, ...v.paragraphs);
        blk.beatIds.forEach((bid) => {
          const beat = ch.beats.find((x) => x.id === bid);
          if (beat && v.newQuote) beat.quote = v.newQuote;
          delete modMap[bid];
        });
      });
      ch.wordCount = ch.prose.join("").replace(/\s+/g, "").length;
      if (T3.rewriteUndo && T3.rewriteUndo.timer) clearTimeout(T3.rewriteUndo.timer);
      T3.rewriteUndo = {
        chapterId: ch.id,
        prevProse,
        prevBeats,
        timer: setTimeout(() => {
          T3.rewriteUndo = null;
          renderDockEnhancements();
        }, 8000),
      };
    }

    clearRewriteSession();
    B.setProseParagraphs(ch.prose);
    refreshBaseDirectoryAndBeats();
    renderAll();
  }

  function rejectRewriteBlock(singleBlockId) {
    const sess = T3.rewriteSession;
    if (!sess) return;
    if (singleBlockId && sess.blocks.length > 1) {
      const blk = sess.blocks.find((b) => b.id === singleBlockId);
      if (blk) blk.diffState = "rejected";
      const hasPending = sess.blocks.some((b) => !b.missing && !b.diffState);
      if (!hasPending) {
        acceptRewriteBlocks(null);
      } else {
        renderAll();
      }
      return;
    }
    clearRewriteSession();
    B.setProseParagraphs(B.getActiveChapter().prose);
    renderAll();
  }

  /* ── 只写到某一条：折算目标字数 & 启动流式写作 ── */
  function computeCutInfo(ch) {
    if (!T3.cutBeatId) return null;
    const targetIdx = ch.beats.findIndex((b) => b.id === T3.cutBeatId);
    if (targetIdx === -1 || ch.beats[targetIdx].written) return null;

    const firstUnwrittenIdx = ch.beats.findIndex((b) => !b.written);
    if (firstUnwrittenIdx === -1 || targetIdx < firstUnwrittenIdx) return null;

    const slice = ch.beats.slice(firstUnwrittenIdx, targetIdx + 1).filter((b) => !b.written);
    const totalBeats = Math.max(1, ch.beats.length);
    const chapterTarget = ch.targetWords || 2400;
    const autoWords = Math.max(400, Math.round((chapterTarget * (slice.length / totalBeats)) / 100) * 100);
    return {
      firstIdx: firstUnwrittenIdx,
      targetIdx,
      startNum: firstUnwrittenIdx + 1,
      endNum: targetIdx + 1,
      count: slice.length,
      autoWords,
      words: T3.cutWordOverride || autoWords,
      beatIds: slice.map((b) => b.id),
    };
  }

  function startPartialWrite(versionIndex) {
    const ch = B.getActiveChapter();
    const info = computeCutInfo(ch);
    if (!info) return;

    clearRewriteSession();
    if (T3.partialWrite.controller) T3.partialWrite.controller.stop();

    T3.partialWrite = {
      phase: "writing",
      streamText: "",
      draft: null,
      error: null,
      controller: null,
      overshootMsg: null,
      untilBeatIndex: info.targetIdx,
      untilBeatNum: info.endNum,
      count: info.count,
    };
    B.slots.proseAfter.innerHTML = "";
    renderAll();

    const ctrl = B.mockModel.streamProse({
      chapterId: ch.id,
      versionIndex,
      untilBeatIndex: info.targetIdx,
      instruction: T3.cutNoteText.trim() || undefined,
      onChunk(text) {
        T3.partialWrite.streamText = text;
        B.setStreamingText(text, true);
        const scroll = document.getElementById("paper-scroll");
        if (scroll) scroll.scrollTop = scroll.scrollHeight;
      },
      onDone(draft) {
        T3.partialWrite.phase = "done";
        T3.partialWrite.draft = draft;
        T3.partialWrite.controller = null;
        B.setStreamingText(draft.text, false);
        renderAll();
      },
      onStop(partial) {
        T3.partialWrite.phase = "stopped";
        T3.partialWrite.draft = partial;
        T3.partialWrite.controller = null;
        B.setStreamingText(partial.text, false);
        renderAll();
      },
      onError(err) {
        T3.partialWrite.phase = "error";
        T3.partialWrite.error = err;
        T3.partialWrite.controller = null;
        B.setStreamingText("", false);
        renderAll();
      },
    });
    T3.partialWrite.controller = ctrl;
  }

  function acceptPartialWrite() {
    const ch = B.getActiveChapter();
    const pw = T3.partialWrite;
    const info = computeCutInfo(ch);
    if (!pw.draft || !pw.draft.paragraphs.length) return;

    ch.prose = ch.prose.concat(pw.draft.paragraphs);
    ch.wordCount = ch.prose.join("").replace(/\s+/g, "").length;

    // 自动把本轮涵盖的未写拍标为已写，剩余留白
    if (info) {
      const doneCount = pw.phase === "stopped" ? Math.max(1, info.count - 1) : info.count;
      let marked = 0;
      for (let i = info.firstIdx; i <= info.targetIdx; i++) {
        if (!ch.beats[i].written && marked < doneCount) {
          ch.beats[i].written = true;
          ch.beats[i].quote = (pw.draft.paragraphs[Math.min(marked, pw.draft.paragraphs.length - 1)] || "").slice(0, 22);
          marked++;
        }
      }
    }

    T3.cutBeatId = null;
    T3.cutWordOverride = null;
    T3.cutNoteOpen = false;
    T3.cutNoteText = "";
    clearPartialWrite();
    B.setProseParagraphs(ch.prose);
    refreshBaseDirectoryAndBeats();
    renderAll();
  }

  /* ── 没头绪时给几个方向 ── */
  function requestDirections(isRefresh) {
    const ch = B.getActiveChapter();
    if (T3.dir.timer) clearTimeout(T3.dir.timer);

    T3.dir.open = true;
    T3.dir.phase = "loading";
    T3.dir.error = null;
    T3.dir.confirmItemId = null;
    renderDirectionsArea();

    const hint = T3.dir.hintText.trim();
    const status = B.mockModel.getStatus();
    if (status !== "ready") {
      T3.dir.timer = setTimeout(() => {
        T3.dir.phase = "error";
        T3.dir.error =
          status === "unconfigured"
            ? { message: "还没接模型，去设置里接好就能给你出几个方向。", settings: "roles" }
            : { message: "暂时没连上模型，请稍后再试一次。", settings: null };
        renderDirectionsArea();
      }, 320);
      return;
    }

    // 根据偏好词或换一批次数挑出对应真实方向组
    let batchKey = "default";
    if (/日常|慢|轻松|不揭|平静|缓/.test(hint)) {
      batchKey = "daily";
    } else if (/紧张|冲突|危机|巡检|摊牌|快/.test(hint)) {
      batchKey = "tense";
    } else if (isRefresh) {
      T3.dir.batchCursor = (T3.dir.batchCursor + 1) % 3;
      batchKey = ["default", "daily", "tense"][T3.dir.batchCursor];
    }

    T3.dir.sourceNote =
      ch.id === "1"
        ? "结合书名与开书简介"
        : hint
        ? `按「${hint}」结合前文与伏笔`
        : "结合第 3 章与未收伏笔";

    // 同步调用底稿 mockModel.suggestDirections 保证真实走模型接口
    let cancelled = false;
    T3.dir.timer = {
      cancel() {
        cancelled = true;
      },
    };
    B.mockModel.suggestDirections(ch.id, hint, (res) => {
      if (cancelled) return;
      if (!res.ok) {
        T3.dir.phase = "error";
        T3.dir.error = { message: res.message || "生成方向失败，请再试一次。", settings: res.code === "unconfigured" ? "roles" : null };
        renderDirectionsArea();
        return;
      }
      const list = T3D.directionBatches[batchKey] || res.directions;
      T3.dir.items = JSON.parse(JSON.stringify(list));
      T3.dir.phase = "ready";
      renderDirectionsArea();
    });
  }

  function applyDirectionToDraft(item, mode) {
    const ch = B.getActiveChapter();
    const existing = (ch.draft || "").trim();
    if (existing && !mode) {
      // 粗纲已有手写字：绝不静默覆盖，行内展开“接在后面 / 替换粗纲”
      T3.dir.confirmItemId = T3.dir.confirmItemId === item.id ? null : item.id;
      renderDirectionsArea();
      return;
    }

    T3.dir.undoDraft = ch.draft || "";
    const textToInsert = `${item.title}。${item.summary}`;
    if (mode === "append" && existing) {
      ch.draft = `${existing}\n\n${textToInsert}`;
    } else {
      ch.draft = textToInsert;
    }
    T3.dir.confirmItemId = null;
    T3.dir.open = false;

    const textarea = document.getElementById("cp-draft-input");
    if (textarea) {
      textarea.value = ch.draft;
      textarea.classList.remove("t3-draft-flash");
      void textarea.offsetWidth;
      textarea.classList.add("t3-draft-flash");
      textarea.focus();
    }
    renderDirectionsArea();
    renderDockEnhancements();
  }

  /* ==========================================================================
     渲染同步：在不改变底稿结构的前提下增强节拍页、稿纸、粗纲下方与右岛底栏
     ========================================================================== */
  function refreshBaseDirectoryAndBeats() {
    // 借由重新选择当前章的轻量刷新，保持底稿目录圆环和节拍列表一致
    const ch = B.getActiveChapter();
    const curTab = B.state.plotTab;
    // 更新目录里该章字数和圆环
    const activeDir = document.querySelector(`.dir-ch[data-select-chapter="${ch.id}"]`);
    if (activeDir) {
      const done = ch.beats.filter((b) => b.written).length;
      const total = ch.beats.length;
      const left = total - done;
      const meta = activeDir.querySelector(".dir-ch-meta");
      if (meta && total > 0) {
        const pct = done / total;
        const circ = 2 * Math.PI * 4.5;
        const dash = `${(circ * pct).toFixed(1)} ${circ.toFixed(1)}`;
        meta.innerHTML = `
          <span>${ch.wordCount > 0 ? `${ch.wordCount} 字` : "细纲"}</span>
          <span style="display:inline-flex;align-items:center;gap:4px">
            <svg class="dir-ring" viewBox="0 0 12 12"><circle cx="6" cy="6" r="4.5" fill="none" stroke="var(--border-strong)" stroke-width="1.6"/><circle cx="6" cy="6" r="4.5" fill="none" stroke="var(--accent-main)" stroke-width="1.6" stroke-dasharray="${dash}" transform="rotate(-90 6 6)"/></svg>
            <span>${left === 0 ? "节拍都写了" : `${left} 条未写`}</span>
          </span>`;
      }
      const mini = activeDir.querySelector(".dir-ch-beats");
      if (mini && total > 0) {
        mini.innerHTML = ch.beats
          .map((b) => `<div class="dir-beat-mini"><span class="dir-beat-dot ${b.written ? "is-done" : ""}"></span><span>${esc(b.text)}</span></div>`)
          .join("");
      }
    }
    // 重绘节拍页卡片（使用底稿相同结构）
    if (curTab === "beats") {
      rebuildBeatsPaneDom();
    }
  }

  function personById(id) {
    return D.people.find((p) => p.id === id);
  }

  function rebuildBeatsPaneDom() {
    const ch = B.getActiveChapter();
    const beatsPane = document.getElementById("pane-beats");
    if (!beatsPane) return;

    const chapterNotesHtml = (ch.chapterNotes || [])
      .map((n) => `<div class="cp-note-box" style="margin:8px 14px 4px"><b>整章注释</b>${esc(n.text)}</div>`)
      .join("");

    const beatsBody =
      ch.beats.length === 0
        ? `<div class="cp-empty-beats">
          ${
            ch.prose.length > 0
              ? `这一章已经手写了 <b>${ch.wordCount}</b> 字正文，还没有节拍。<br/>可以从正文补出节拍，或直接在下方手记一条。`
              : `这一章还没有节拍。可以先在「粗纲」页写几句想法再拆，或直接在下方记一条。`
          }
        </div>`
        : `<ul class="cp-beats-list">
          ${ch.beats
            .map((b) => {
              const ppl = (b.people || [])
                .map((pid) => {
                  const p = personById(pid);
                  return p
                    ? `<span class="cp-person-pill"><span class="cp-seal" style="background:var(${p.colorVar})">${esc(p.short)}</span>${esc(p.name)}</span>`
                    : "";
                })
                .join("");
              const chips = (b.chips || []).map((c) => `<span class="cp-chip cp-chip--${esc(c.kind)}">${esc(c.text)}</span>`).join("");
              const notesHtml = (b.notes || []).map((n) => `<div class="cp-note-box"><b>注释</b>${esc(n.text)}</div>`).join("");
              return `
              <li class="cp-beat ${b.highlight ? "is-highlight" : ""}" data-beat-id="${esc(b.id)}">
                <div class="cp-beat-line">
                  <span class="cp-beat-dot ${b.written ? "is-written" : ""}" title="${b.written ? "已写进正文" : "未写"}"></span>
                  <span class="cp-beat-text">${esc(b.text)}</span>
                </div>
                ${ppl || chips ? `<div class="cp-beat-tags">${ppl}${chips}</div>` : ""}
                ${notesHtml}
              </li>`;
            })
            .join("")}
        </ul>`;

    beatsPane.innerHTML = `
      <section class="cp-card">
        <header class="cp-sheet-head">
          <span class="cp-sheet-title"><span class="cp-sheet-num">${esc(ch.num)}</span>${esc(ch.title)} <span style="opacity:.45;font-size:11px">▾</span></span>
          <span class="cp-sheet-count">${ch.beats.length} 条</span>
        </header>
        ${chapterNotesHtml}
        ${beatsBody}
        <div class="cp-card-foot-actions">
          <button type="button" class="cp-inline-link" id="btn-add-beat">＋ 记一条</button>
          <button type="button" class="cp-inline-link" id="btn-add-note">✎ 记一句作者注释</button>
        </div>
      </section>`;
  }

  function enhanceBeatsList() {
    const ch = B.getActiveChapter();
    const listEl = document.querySelector("#pane-beats .cp-beats-list");
    if (!listEl) return;

    // 先清掉之前插入的停笔分界线与行尾动作
    listEl.querySelectorAll(".t3-cut-marker").forEach((n) => n.remove());
    const modMap = getModMap(ch.id);
    const cutInfo = computeCutInfo(ch);

    ch.beats.forEach((beat, idx) => {
      const li = listEl.querySelector(`li[data-beat-id="${beat.id}"]`);
      if (!li) return;

      li.classList.remove("t3-beat-modified", "t3-beat-in-cut", "t3-beat-beyond-cut");
      li.querySelectorAll(".t3-beat-action, .t3-beat-mod-btn").forEach((n) => n.remove());

      const isMod = Boolean(modMap[beat.id]);
      if (isMod) li.classList.add("t3-beat-modified");

      if (cutInfo) {
        if (!beat.written && idx >= cutInfo.firstIdx && idx <= cutInfo.targetIdx) {
          li.classList.add("t3-beat-in-cut");
        } else if (!beat.written && idx > cutInfo.targetIdx) {
          li.classList.add("t3-beat-beyond-cut");
        }
      }

      const line = li.querySelector(".cp-beat-line");
      const textSpan = li.querySelector(".cp-beat-text");
      if (textSpan) {
        if (T3.editingBeatId === beat.id) {
          const ta = document.createElement("textarea");
          ta.className = "t3-beat-editor";
          ta.rows = Math.max(1, Math.ceil(beat.text.length / 20));
          ta.value = beat.text;
          textSpan.replaceWith(ta);
          ta.focus();
          ta.setSelectionRange(ta.value.length, ta.value.length);

          const commitEdit = () => {
            const next = ta.value.trim();
            T3.editingBeatId = null;
            if (next && next !== beat.text) {
              if (beat.written) {
                if (!modMap[beat.id]) {
                  modMap[beat.id] = { oldText: beat.text, newText: next, oldQuote: beat.quote };
                } else {
                  modMap[beat.id].newText = next;
                }
                // 如果正在流式重写，实时触发节拍变动提醒
                if (T3.rewriteSession && T3.rewriteSession.phase === "streaming") {
                  T3.rewriteSession.beatDirty = true;
                }
              }
              beat.text = next;
            }
            refreshBaseDirectoryAndBeats();
            renderAll();
          };

          ta.addEventListener("keydown", (ev) => {
            if (ev.key === "Enter" && !ev.shiftKey) {
              ev.preventDefault();
              commitEdit();
            } else if (ev.key === "Escape") {
              T3.editingBeatId = null;
              refreshBaseDirectoryAndBeats();
              renderAll();
            }
          });
          ta.addEventListener("blur", commitEdit);
        } else {
          textSpan.classList.add("t3-editable");
          textSpan.title = beat.written ? "点击修改这条节拍；改完可只重写对应段落" : "点击修改这条节拍";
          textSpan.onclick = (ev) => {
            ev.stopPropagation();
            T3.editingBeatId = beat.id;
            enhanceBeatsList();
          };
        }
      }

      // 行内动作：已改节拍把「重写这段」放到下方标签排最右端（0 遮字！）；未改节拍悬停才显轻动作
      if (T3.editingBeatId !== beat.id) {
        if (beat.written && isMod) {
          let tagsRow = li.querySelector(".cp-beat-tags");
          if (!tagsRow) {
            tagsRow = document.createElement("div");
            tagsRow.className = "cp-beat-tags";
            const lineEl = li.querySelector(".cp-beat-line");
            if (lineEl) lineEl.after(tagsRow);
            else li.appendChild(tagsRow);
          }
          const btn = document.createElement("button");
          btn.type = "button";
          btn.className = "t3-beat-mod-btn";
          btn.textContent = "重写这段";
          btn.title = "在稿纸上圈出受影响的段落并局部重写";
          btn.onclick = (ev) => {
            ev.stopPropagation();
            startBeatRewriteScope(beat.id);
          };
          tagsRow.appendChild(btn);
        } else if (beat.written) {
          const btn = document.createElement("button");
          btn.type = "button";
          btn.className = "t3-beat-action";
          btn.textContent = "改这句";
          btn.onclick = (ev) => {
            ev.stopPropagation();
            T3.editingBeatId = beat.id;
            enhanceBeatsList();
          };
          li.appendChild(btn);
        } else {
          // 未写节拍：支持「写到这里」
          const isCurrentCut = cutInfo && cutInfo.targetIdx === idx;
          const btn = document.createElement("button");
          btn.type = "button";
          btn.className = "t3-beat-action t3-beat-action--cut";
          btn.textContent = isCurrentCut ? "取消停笔" : "写到这里";
          btn.onclick = (ev) => {
            ev.stopPropagation();
            if (isCurrentCut) {
              T3.cutBeatId = null;
              T3.cutWordOverride = null;
              T3.cutNoteOpen = false;
            } else {
              clearRewriteSession();
              T3.cutBeatId = beat.id;
              T3.cutWordOverride = null;
            }
            renderAll();
          };
          li.appendChild(btn);
        }
      }

      // 停笔分界线：紧落于选中的截止未写拍下方（单行舒展，绝不折行）
      if (cutInfo && cutInfo.targetIdx === idx) {
        const marker = document.createElement("li");
        marker.className = "t3-cut-marker";
        const rangeLabel = cutInfo.count === 1 ? `只写第 ${cutInfo.endNum} 条` : `写到第 ${cutInfo.endNum} 条停笔`;
        marker.innerHTML = `
          <div class="t3-cut-row">
            <span class="t3-cut-label">
              <span>${esc(rangeLabel)}</span>
              <button type="button" class="t3-cut-words-btn" data-act="cycle-words" title="点一下切换预期字数">约 ${cutInfo.words.toLocaleString()} 字</button>
            </span>
            <span class="t3-cut-ops">
              <button type="button" class="t3-text-link t3-text-link--accent" data-act="toggle-note">${T3.cutNoteOpen ? "收起" : "交代一句"}</button>
              <button type="button" class="t3-text-link" data-act="clear-cut">取消</button>
            </span>
          </div>
          ${
            T3.cutNoteOpen
              ? `<div class="t3-cut-note-wrap"><input class="t3-mini-input" type="text" data-act="cut-note-input" value="${esc(T3.cutNoteText)}" placeholder="只管这一次开写，比如：对话硬一点、节奏紧凑些…" /></div>`
              : ""
          }`;
        marker.querySelector('[data-act="cycle-words"]').onclick = () => {
          const base = cutInfo.autoWords;
          const choices = [Math.max(400, base - 300), base, base + 400];
          const curIdx = choices.indexOf(cutInfo.words);
          T3.cutWordOverride = choices[(curIdx + 1) % choices.length];
          renderAll();
        };
        marker.querySelector('[data-act="toggle-note"]').onclick = () => {
          T3.cutNoteOpen = !T3.cutNoteOpen;
          renderAll();
          const inp = document.querySelector('[data-act="cut-note-input"]');
          if (inp) inp.focus();
        };
        marker.querySelector('[data-act="clear-cut"]').onclick = () => {
          T3.cutBeatId = null;
          T3.cutWordOverride = null;
          T3.cutNoteOpen = false;
          T3.cutNoteText = "";
          clearPartialWrite();
          renderAll();
        };
        const noteInp = marker.querySelector('[data-act="cut-note-input"]');
        if (noteInp) {
          noteInp.addEventListener("input", (e) => {
            T3.cutNoteText = e.target.value;
          });
          noteInp.addEventListener("keydown", (e) => {
            if (e.key === "Enter") {
              e.preventDefault();
              startPartialWrite();
            }
          });
        }
        li.after(marker);
      }
    });
  }

  /* ── 稿纸渲染：圈选范围 / 绿笔对照 / 原句失联 / 行内改稿互斥示例 / 局部写完尾签 ── */
  const ENTITY_NAMES = ["星瑕", "星瑾", "蛋糕店", "那张卡", "认知滤镜", "滤镜", "代身魔偶", "魔偶", "旧城西巷修表铺", "周姨", "林澄", "彗"];
  function decoratePlainPara(raw, notes) {
    let html = esc(raw);
    html = html.replace(/“([^”]+)”/g, '<span class="nb-mark-speech">“$1”</span>');
    const nameRe = new RegExp(`(${ENTITY_NAMES.join("|")})`, "g");
    html = html.replace(nameRe, '<span class="nb-mark-name">$1</span>');
    let sub = "";
    if (notes && notes.length) {
      for (const n of notes) {
        if (raw.includes(n.match)) sub += `<span class="nb-mark-sub">${esc(n.label)}</span>`;
      }
    }
    return `${html}${sub}`;
  }

  function renderProseEnhancements() {
    const ch = B.getActiveChapter();
    const article = document.getElementById("prose-article");
    const proseTop = B.slots.proseTop;
    const proseAfter = B.slots.proseAfter;

    // 1) 「只写到某一条」流式写出时自动隐藏空章占位语；写完后正文尾端极轻状态签（平常墨色）
    const pw = T3.partialWrite;
    const hasStream = pw.phase === "writing" || pw.phase === "done" || pw.phase === "stopped";
    article.classList.toggle("t3-hide-empty", hasStream);
    if (pw.phase === "done" || pw.phase === "stopped") {
      const wc = pw.draft ? pw.draft.wordCount : 0;
      const tailLabel =
        pw.phase === "stopped"
          ? `已停在半截（原定写到第 ${pw.untilBeatNum} 条）· ${wc} 字`
          : `刚写完到第 ${pw.untilBeatNum} 条 · ${wc} 字（剩余节拍未动）`;
      proseAfter.innerHTML = `<div class="t3-partial-tail"><span>${esc(tailLabel)}</span><span>点右下角「用这一版」收进正文</span></div>`;
    } else {
      proseAfter.innerHTML = "";
    }

    // 2) 行内改稿互斥演示（正文第 1 段挂着一处未收下的行内改稿）
    const sess = T3.rewriteSession;
    if (!sess || sess.chapterId !== ch.id) {
      proseTop.innerHTML = "";
      article.classList.remove("t3-picking-mode");
      if (T3.inlineConflict && ch.prose.length > 0) {
        article.contentEditable = "false";
        const firstOld = ch.prose[0];
        const firstNew = firstOld.replace("奶油从纸托边缘塌下去一小块", "奶油顺着纸托塌了一角，在晨光里泛出一点潮意");
        const restHtml = ch.prose
          .slice(1)
          .map((p, idx) => `<p data-p-idx="${idx + 1}">${decoratePlainPara(p, ch.proseNotes)}</p>`)
          .join("");
        article.innerHTML = `
          <div class="t3-zone is-diff is-inline-demo" id="t3-inline-demo-zone">
            <div class="t3-zone-top">
              <span class="t3-zone-meta"><span class="t3-zone-dot" style="background:var(--status-warning)"></span><span>行内改稿 · 尚未收下（第 1 段）</span></span>
              <span>同一篇正文一次只留一轮未收改稿</span>
            </div>
            ${renderDiffParagraphs([firstOld], [firstNew])}
            <div class="t3-zone-bar">
              <div class="t3-zone-bar-left"><span class="t3-bar-status">行内编辑器改写</span></div>
              <div class="t3-zone-bar-right">
                <button type="button" class="cp-btn-ghost" data-act="inline-reject">退回</button>
                <button type="button" class="cp-btn-primary" data-act="inline-accept">收下这处</button>
              </div>
            </div>
          </div>
          ${restHtml}`;
        article.querySelector('[data-act="inline-reject"]').onclick = () => {
          T3.inlineConflict = false;
          T3.conflictBannerOpen = false;
          B.setProseParagraphs(ch.prose);
          renderAll();
        };
        article.querySelector('[data-act="inline-accept"]').onclick = () => {
          ch.prose[0] = firstNew;
          T3.inlineConflict = false;
          T3.conflictBannerOpen = false;
          B.setProseParagraphs(ch.prose);
          renderAll();
        };
      } else {
        article.contentEditable = "true";
      }
      return;
    }

    // 3) 处于「改了节拍局部重写」会话（原句失联 / 圈选范围 / 流式重写 / 绿笔对照 / 失败）
    article.contentEditable = "false";

    // 原句失联：顶部温和提示 + 正文段落可直接点击圈选
    if (sess.phase === "missing_quote") {
      const firstBlk = sess.blocks[0];
      proseTop.innerHTML = `
        <div class="t3-prose-banner">
          <span class="t3-prose-banner-msg">
            <span class="cp-dock-dot is-warn"></span>
            <span>没找到第 ${firstBlk.beatNums.join("、")} 条节拍的原句，请在下面正文里直接点选要重写的段落</span>
          </span>
          <button type="button" class="cp-btn-ghost" id="t3-cancel-missing">取消</button>
        </div>`;
      proseTop.querySelector("#t3-cancel-missing").onclick = () => {
        clearRewriteSession();
        B.setProseParagraphs(ch.prose);
        renderAll();
      };
      article.classList.add("t3-picking-mode");
      article.innerHTML = ch.prose
        .map((p, idx) => `<p class="t3-pickable" data-pick-idx="${idx}" title="点击选中这一段作为重写范围">${decoratePlainPara(p, ch.proseNotes)}</p>`)
        .join("");
      article.querySelectorAll("[data-pick-idx]").forEach((pEl) => {
        pEl.onclick = () => {
          const idx = Number(pEl.getAttribute("data-pick-idx"));
          firstBlk.missing = false;
          firstBlk.startIdx = idx;
          firstBlk.endIdx = Math.min(ch.prose.length - 1, idx + 1);
          sess.phase = "scope";
          proseTop.innerHTML = "";
          renderAll();
        };
      });
      return;
    }

    proseTop.innerHTML = "";
    article.classList.toggle("t3-picking-mode", sess.phase === "scope");

    // 按段落序号组装正文与圈选/对照块
    const validBlocks = sess.blocks.filter((b) => !b.missing).sort((a, b) => a.startIdx - b.startIdx);
    const out = [];
    let pIdx = 0;

    while (pIdx < ch.prose.length) {
      const blk = validBlocks.find((b) => b.startIdx === pIdx);
      if (!blk) {
        const isAdjacent =
          sess.phase === "scope" &&
          validBlocks.some((b) => pIdx === b.startIdx - 1 || pIdx === b.endIdx + 1);
        out.push(
          `<p class="${isAdjacent ? "t3-pickable" : ""}" data-plain-idx="${pIdx}" ${
            isAdjacent ? 'title="点一下把这段纳入重写范围"' : ""
          }>${decoratePlainPara(ch.prose[pIdx], ch.proseNotes)}</p>`
        );
        pIdx++;
        continue;
      }

      const oldParas = ch.prose.slice(blk.startIdx, blk.endIdx + 1);
      const charCount = oldParas.join("").length;
      const rangeText =
        blk.startIdx === blk.endIdx
          ? `第 ${blk.startIdx + 1} 段`
          : `第 ${blk.startIdx + 1}–${blk.endIdx + 1} 段`;
      const beatLabel = `对应第 ${blk.beatNums.join("、")} 条已改节拍`;
      const isDiff = sess.phase === "diff";
      const isStreaming = sess.phase === "streaming";
      const isError = sess.phase === "error" || Boolean(blk.errorMsg);
      const isMulti = validBlocks.length > 1;
      const blkNo = validBlocks.indexOf(blk) + 1;

      const zoneClasses = [
        "t3-zone",
        isDiff ? "is-diff" : "",
        isStreaming ? "is-streaming" : "",
        isError ? "is-error" : "",
      ]
        .filter(Boolean)
        .join(" ");

      // 顶部细眉
      let topRightHtml = "";
      if (sess.phase === "scope" || isError) {
        const canExpandUp = blk.startIdx > 0 && !validBlocks.some((o) => o !== blk && o.endIdx === blk.startIdx - 1);
        const canExpandDown =
          blk.endIdx < ch.prose.length - 1 && !validBlocks.some((o) => o !== blk && o.startIdx === blk.endIdx + 1);
        const canShrink = blk.endIdx > blk.startIdx;
        topRightHtml = `
          <span class="t3-zone-adjust">
            <button type="button" class="t3-adj-btn" data-adj="up" data-blk="${blk.id}" ${canExpandUp ? "" : "disabled"}>↑ 多带一段</button>
            <button type="button" class="t3-adj-btn" data-adj="down" data-blk="${blk.id}" ${canExpandDown ? "" : "disabled"}>↓ 多带一段</button>
            ${canShrink ? `<button type="button" class="t3-adj-btn" data-adj="shrink" data-blk="${blk.id}">少带末段</button>` : ""}
          </span>`;
      } else if (isDiff) {
        const v = blk.variants[blk.variantIdx];
        const statusTag = blk.cut
          ? "已停在半截"
          : blk.diffState === "accepted"
          ? "已标记收下"
          : blk.diffState === "rejected"
          ? "已标记不要"
          : v
          ? v.note
          : "新旧对照";
        topRightHtml = `<span>${esc(statusTag)}</span>`;
      } else if (isStreaming) {
        topRightHtml = `<span>旧段落保留参照</span>`;
      }

      // 块内正文主体
      let bodyHtml = "";
      if (isDiff && blk.variants[blk.variantIdx]) {
        const v = blk.variants[blk.variantIdx];
        if (blk.diffState === "accepted") {
          bodyHtml = v.paragraphs.map((p) => `<p>${decoratePlainPara(p, ch.proseNotes)}</p>`).join("");
        } else if (blk.diffState === "rejected") {
          bodyHtml = oldParas.map((p) => `<p style="opacity:.65">${decoratePlainPara(p, ch.proseNotes)}</p>`).join("");
        } else {
          bodyHtml = renderDiffParagraphs(oldParas, v.paragraphs);
        }
      } else if (isStreaming) {
        bodyHtml = `
          <div class="t3-zone-old is-dimmed">${oldParas.map((p) => `<p>${decoratePlainPara(p, ch.proseNotes)}</p>`).join("")}</div>
          <div class="t3-zone-stream" data-t3-stream="${blk.id}">${
            blk.streamText ? blk.streamText.split(/\n\n+/).map((p) => `<p>${esc(p)}</p>`).join("") : "<p>…</p>"
          }</div>`;
      } else {
        bodyHtml = oldParas.map((p) => `<p>${decoratePlainPara(p, ch.proseNotes)}</p>`).join("");
      }

      // 底缘单行操作签（固定 40px 高，全部带中文标签，绝不用底部大框！）
      let barHtml = "";
      if (isError && blk.errorMsg) {
        barHtml = `
          <div class="t3-zone-bar">
            <div class="t3-zone-bar-left">
              <span class="t3-bar-status t3-bar-status--danger">${esc(blk.errorMsg)}</span>
            </div>
            <div class="t3-zone-bar-right">
              <button type="button" class="cp-btn-ghost" data-bar="cancel">取消</button>
              ${
                blk.errorSettings
                  ? `<button type="button" class="cp-btn-primary" data-bar="goto-settings">去设置</button>`
                  : `<button type="button" class="cp-btn-primary" data-bar="retry" data-blk="${blk.id}">再试一次</button>`
              }
            </div>
          </div>`;
      } else if (sess.phase === "scope") {
        // 多处时，只有最后一块或单块放总启动，前面块给轻范围提示
        const showMainTrigger = !isMulti || blkNo === validBlocks.length;
        barHtml = showMainTrigger
          ? `
          <div class="t3-zone-bar">
            <div class="t3-zone-bar-left">
              <input type="text" class="t3-bar-input" data-bar="hint-input" data-blk="${blk.id}" value="${esc(blk.extraHint)}" placeholder="顺手交代一句再改（可不填）…" />
            </div>
            <div class="t3-zone-bar-right">
              <button type="button" class="cp-btn-ghost" data-bar="cancel">取消</button>
              <button type="button" class="cp-btn-primary" data-bar="start-rewrite">${isMulti ? `按新节拍重写这 ${validBlocks.length} 处` : "按新节拍重写"}</button>
            </div>
          </div>`
          : "";
      } else if (isStreaming) {
        const dirtyMsg = sess.proseDirty
          ? "正文刚被改过，这份重写可能对不上"
          : sess.beatDirty
          ? "节拍又有新改动，这份重写还是按刚才那版"
          : "正在按新节拍重写这一段…";
        barHtml = `
          <div class="t3-zone-bar">
            <div class="t3-zone-bar-left">
              <span class="t3-bar-status ${sess.proseDirty || sess.beatDirty ? "t3-bar-status--warn" : ""}">${esc(dirtyMsg)}</span>
            </div>
            <div class="t3-zone-bar-right">
              ${
                sess.proseDirty || sess.beatDirty
                  ? `<button type="button" class="cp-btn-secondary" data-bar="restart">按最新重来</button>`
                  : `<button type="button" class="cp-btn-ghost" data-bar="sim-edit" title="演示：生成中改了一下正文">模拟改正文</button>`
              }
              <button type="button" class="cp-btn-secondary" data-bar="stop">停下</button>
            </div>
          </div>`;
      } else if (isDiff) {
        if (blk.refineOpen) {
          barHtml = `
            <div class="t3-zone-bar">
              <div class="t3-zone-bar-left">
                <input type="text" class="t3-bar-input" data-bar="refine-input" data-blk="${blk.id}" placeholder="照这版再说一句怎么改，回车直接重写…" />
              </div>
              <div class="t3-zone-bar-right">
                <button type="button" class="cp-btn-ghost" data-bar="refine-close" data-blk="${blk.id}">返回</button>
                <button type="button" class="cp-btn-primary" data-bar="refine-go" data-blk="${blk.id}">重写</button>
              </div>
            </div>`;
        } else {
          const vCount = blk.variants.length;
          const pagerHtml =
            vCount > 1
              ? `<span class="t3-ver-pager">
                  <button type="button" data-bar="prev-v" data-blk="${blk.id}" title="上一版">‹</button>
                  <span>${blk.variantIdx + 1}/${vCount}</span>
                  <button type="button" data-bar="next-v" data-blk="${blk.id}" title="下一版">›</button>
                </span>`
              : "";
          barHtml = `
            <div class="t3-zone-bar">
              <div class="t3-zone-bar-left">
                ${pagerHtml}
                <button type="button" class="cp-btn-ghost" data-bar="another-v" data-blk="${blk.id}">换一版</button>
                <button type="button" class="cp-btn-ghost" data-bar="refine-open" data-blk="${blk.id}">再说一句改</button>
              </div>
              <div class="t3-zone-bar-right">
                <button type="button" class="cp-btn-ghost" data-bar="reject" data-blk="${blk.id}">${isMulti ? "不要这处" : "退回"}</button>
                <button type="button" class="${isMulti ? "cp-btn-secondary" : "cp-btn-primary"}" data-bar="accept" data-blk="${blk.id}">${isMulti ? "收下这处" : blk.cut ? "收下这半截" : "收下改动"}</button>
              </div>
            </div>`;
        }
      }

      const prefix = isMulti ? `第 ${blkNo} 处 · ` : "";
      const metaText = `${prefix}${rangeText}（约 ${charCount} 字）· ${beatLabel}`;

      out.push(`
        <div class="${zoneClasses}" data-zone-blk="${blk.id}">
          <div class="t3-zone-top">
            <span class="t3-zone-meta"><span class="t3-zone-dot"></span><span>${esc(metaText)}</span></span>
            ${topRightHtml}
          </div>
          ${bodyHtml}
          ${barHtml}
        </div>`);

      pIdx = blk.endIdx + 1;
    }

    article.innerHTML = out.join("");
    bindProseZoneEvents(article, ch, sess, validBlocks);
  }

  function bindProseZoneEvents(article, ch, sess, validBlocks) {
    // 圈选模式下点击相邻正文段直接并入范围
    if (sess.phase === "scope") {
      article.querySelectorAll("p.t3-pickable[data-plain-idx]").forEach((pEl) => {
        pEl.onclick = () => {
          const idx = Number(pEl.getAttribute("data-plain-idx"));
          const adj = validBlocks.find((b) => idx === b.startIdx - 1 || idx === b.endIdx + 1);
          if (!adj) return;
          if (idx === adj.startIdx - 1) adj.startIdx = idx;
          else if (idx === adj.endIdx + 1) adj.endIdx = idx;
          renderAll();
        };
      });
    }

    // 上下扩缩段按钮
    article.querySelectorAll("[data-adj]").forEach((btn) => {
      btn.onclick = () => {
        const act = btn.getAttribute("data-adj");
        const blk = validBlocks.find((b) => b.id === btn.getAttribute("data-blk"));
        if (!blk) return;
        if (act === "up" && blk.startIdx > 0) blk.startIdx--;
        if (act === "down" && blk.endIdx < ch.prose.length - 1) blk.endIdx++;
        if (act === "shrink" && blk.endIdx > blk.startIdx) blk.endIdx--;
        renderAll();
      };
    });

    // 顺手交代输入
    article.querySelectorAll('[data-bar="hint-input"]').forEach((inp) => {
      const blk = validBlocks.find((b) => b.id === inp.getAttribute("data-blk"));
      inp.addEventListener("input", (e) => {
        if (blk) blk.extraHint = e.target.value;
      });
      inp.addEventListener("keydown", (e) => {
        if (e.key === "Enter") {
          e.preventDefault();
          runRewriteStream(null);
        }
      });
    });

    // 动作按钮
    article.querySelectorAll("[data-bar]").forEach((el) => {
      const act = el.getAttribute("data-bar");
      if (act === "hint-input" || act === "refine-input") return;
      const blkId = el.getAttribute("data-blk");
      const blk = validBlocks.find((b) => b.id === blkId);

      el.onclick = () => {
        if (act === "cancel") {
          clearRewriteSession();
          B.setProseParagraphs(ch.prose);
          renderAll();
        } else if (act === "start-rewrite" || act === "retry" || act === "restart") {
          runRewriteStream(null);
        } else if (act === "stop") {
          stopRewriteNow();
        } else if (act === "sim-edit") {
          sess.proseDirty = true;
          renderAll();
        } else if (act === "goto-settings") {
          showToast("已模拟打开「模型与角色设置」：演示条中把模型切回正常即可继续。");
          B.mockModel.setStatus("ready");
        } else if (act === "accept") {
          acceptRewriteBlocks(validBlocks.length > 1 ? blkId : null);
        } else if (act === "reject") {
          rejectRewriteBlock(validBlocks.length > 1 ? blkId : null);
        } else if (act === "another-v" && blk) {
          runRewriteStream(blk.id, { nextVariant: true });
        } else if (act === "prev-v" && blk) {
          blk.variantIdx = (blk.variantIdx - 1 + blk.variants.length) % blk.variants.length;
          renderAll();
        } else if (act === "next-v" && blk) {
          blk.variantIdx = (blk.variantIdx + 1) % blk.variants.length;
          renderAll();
        } else if (act === "refine-open" && blk) {
          blk.refineOpen = true;
          renderAll();
          const rInp = article.querySelector(`[data-bar="refine-input"][data-blk="${blk.id}"]`);
          if (rInp) rInp.focus();
        } else if (act === "refine-close" && blk) {
          blk.refineOpen = false;
          renderAll();
        } else if (act === "refine-go" && blk) {
          const rInp = article.querySelector(`[data-bar="refine-input"][data-blk="${blk.id}"]`);
          const val = rInp ? rInp.value.trim() : "";
          if (!val) {
            if (rInp) rInp.focus();
            return;
          }
          runRewriteStream(blk.id, { refineHint: val });
        }
      };
    });

    article.querySelectorAll('[data-bar="refine-input"]').forEach((inp) => {
      const blkId = inp.getAttribute("data-blk");
      inp.addEventListener("keydown", (e) => {
        if (e.key === "Enter") {
          e.preventDefault();
          const val = inp.value.trim();
          if (val) runRewriteStream(blkId, { refineHint: val });
        } else if (e.key === "Escape") {
          const blk = validBlocks.find((b) => b.id === blkId);
          if (blk) {
            blk.refineOpen = false;
            renderAll();
          }
        }
      });
    });
  }

  /* ── 粗纲页下方：「没头绪时给几个方向」 ── */
  function renderDirectionsArea() {
    const slot = B.slots.plotCardBelow;
    if (!slot) return;

    if (B.state.plotTab !== "draft") {
      // 节拍页时如果触发了行内改稿冲突，在卡片下方给极轻提示
      if (B.state.plotTab === "beats" && T3.conflictBannerOpen && T3.inlineConflict) {
        slot.innerHTML = `
          <div class="t3-conflict-banner">
            <div>正文第 1 段还有一处未收下的行内改稿，先收下或退回，再按新节拍重写。</div>
            <div class="t3-conflict-actions">
              <button type="button" class="cp-btn-ghost" id="t3-cf-view">去看那处改稿</button>
              <button type="button" class="cp-btn-secondary" id="t3-cf-drop">退回行内改稿并继续</button>
            </div>
          </div>`;
        slot.querySelector("#t3-cf-view").onclick = () => {
          const z = document.getElementById("t3-inline-demo-zone");
          if (z) z.scrollIntoView({ behavior: "smooth", block: "center" });
        };
        slot.querySelector("#t3-cf-drop").onclick = () => {
          T3.inlineConflict = false;
          T3.conflictBannerOpen = false;
          startBeatRewriteScope(null);
        };
        return;
      }
      slot.innerHTML = "";
      return;
    }

    const ch = B.getActiveChapter();
    const hasDraft = Boolean((ch.draft || "").trim());

    if (!T3.dir.open) {
      slot.innerHTML = `
        <div class="t3-dir-nudge">
          <span class="t3-dir-nudge-text">${
            hasDraft ? "写到这卡住了？可以接着给你几个走向" : "还没想好怎么开头？顺着前文和伏笔挑个方向"
          }</span>
          <button type="button" class="cp-btn-secondary" id="t3-btn-directions">
            <svg class="ico ico-xs" viewBox="0 0 24 24"><path d="m12 3-1.9 5.8a2 2 0 0 1-1.3 1.3L3 12l5.8 1.9a2 2 0 0 1 1.3 1.3L12 21l1.9-5.8a2 2 0 0 1 1.3-1.3L21 12l-5.8-1.9a2 2 0 0 1-1.3-1.3Z"/></svg>
            <span>给几个方向</span>
          </button>
        </div>`;
      slot.querySelector("#t3-btn-directions").onclick = () => requestDirections(false);
      return;
    }

    // 展开状态：与粗纲卡平级的白纸卡（绝不套娃）
    let innerHtml = "";
    if (T3.dir.phase === "loading") {
      innerHtml = `
        <div class="t3-dir-state-box">
          <div>正在结合上一章结尾、未收伏笔和到期事项想几个走向…</div>
          <div class="t3-ink-bar"></div>
          <button type="button" class="cp-btn-secondary" id="t3-dir-stop">停下</button>
        </div>`;
    } else if (T3.dir.phase === "error") {
      const err = T3.dir.error || { message: "暂时没想出方向，请再试一次。", settings: null };
      innerHtml = `
        <div class="t3-dir-state-box">
          <div style="color:var(--status-danger)">${esc(err.message)}</div>
          <div style="display:flex;gap:8px">
            ${
              err.settings
                ? `<button type="button" class="cp-btn-primary" id="t3-dir-settings">去设置</button>`
                : `<button type="button" class="cp-btn-primary" id="t3-dir-retry">再试一次</button>`
            }
            <button type="button" class="cp-btn-ghost" id="t3-dir-close-err">收起</button>
          </div>
        </div>`;
    } else {
      const itemsHtml = T3.dir.items
        .map((it) => {
          const confirming = hasDraft && T3.dir.confirmItemId === it.id;
          const actsHtml = confirming
            ? `<button type="button" class="t3-dir-use-btn" data-dir-apply="${it.id}" data-mode="append">接在后面</button>
               <button type="button" class="t3-dir-replace-btn" data-dir-apply="${it.id}" data-mode="replace">替换粗纲</button>`
            : `<button type="button" class="t3-dir-use-btn" data-dir-pick="${it.id}">用这个</button>`;
          return `
            <li class="t3-dir-item">
              <div class="t3-dir-item-top">
                <span class="t3-dir-item-title">${esc(it.title)}</span>
                <span class="t3-dir-item-acts">${actsHtml}</span>
              </div>
              <div class="t3-dir-item-summary">${esc(it.summary)}</div>
              ${it.hooks && it.hooks.length ? `<div class="t3-dir-item-hooks">${esc(it.hooks.join(" · "))}</div>` : ""}
            </li>`;
        })
        .join("");

      innerHtml = `
        <ul class="t3-dir-list">${itemsHtml}</ul>
        <div class="t3-dir-refine">
          <input type="text" class="t3-mini-input" id="t3-dir-hint" value="${esc(T3.dir.hintText)}" placeholder="换个味道？比如“偏日常一点、先不揭秘密”" />
          <button type="button" class="cp-btn-secondary" id="t3-dir-refresh" style="height:30px;flex:none">换一批</button>
        </div>`;
    }

    slot.innerHTML = `
      <section class="cp-card t3-dir-card">
        <header class="cp-sheet-head">
          <span class="cp-sheet-title">几个走向 <span class="t3-dir-head-sub">${esc(T3.dir.sourceNote)}</span></span>
          <button type="button" class="t3-text-link" id="t3-dir-close">收起</button>
        </header>
        ${innerHtml}
      </section>`;

    slot.querySelector("#t3-dir-close").onclick = () => {
      if (T3.dir.timer && T3.dir.timer.cancel) T3.dir.timer.cancel();
      T3.dir.open = false;
      renderDirectionsArea();
    };
    const stopBtn = slot.querySelector("#t3-dir-stop");
    if (stopBtn) {
      stopBtn.onclick = () => {
        if (T3.dir.timer && T3.dir.timer.cancel) T3.dir.timer.cancel();
        T3.dir.open = false;
        renderDirectionsArea();
      };
    }
    const retryBtn = slot.querySelector("#t3-dir-retry");
    if (retryBtn) retryBtn.onclick = () => requestDirections(false);
    const setBtn = slot.querySelector("#t3-dir-settings");
    if (setBtn) {
      setBtn.onclick = () => {
        B.mockModel.setStatus("ready");
        showToast("已模拟配好模型，现在可以重新获取方向。");
        requestDirections(false);
      };
    }
    const closeErr = slot.querySelector("#t3-dir-close-err");
    if (closeErr) {
      closeErr.onclick = () => {
        T3.dir.open = false;
        renderDirectionsArea();
      };
    }
    slot.querySelectorAll("[data-dir-pick]").forEach((btn) => {
      btn.onclick = () => {
        const it = T3.dir.items.find((x) => x.id === btn.getAttribute("data-dir-pick"));
        if (it) applyDirectionToDraft(it, null);
      };
    });
    slot.querySelectorAll("[data-dir-apply]").forEach((btn) => {
      btn.onclick = () => {
        const it = T3.dir.items.find((x) => x.id === btn.getAttribute("data-dir-apply"));
        if (it) applyDirectionToDraft(it, btn.getAttribute("data-mode"));
      };
    });
    const hintInp = slot.querySelector("#t3-dir-hint");
    if (hintInp) {
      hintInp.addEventListener("input", (e) => {
        T3.dir.hintText = e.target.value;
      });
      hintInp.addEventListener("keydown", (e) => {
        if (e.key === "Enter") {
          e.preventDefault();
          requestDirections(true);
        }
      });
    }
    const refBtn = slot.querySelector("#t3-dir-refresh");
    if (refBtn) refBtn.onclick = () => requestDirections(true);
  }

  /* ── 右岛固定 46px 底栏：保持高度不变、一屏一主按钮 ── */
  function renderDockEnhancements() {
    const ch = B.getActiveChapter();
    const dock = B.slots.plotDock;
    if (!dock) return;

    // 1) 粗纲页底栏：支持填入方向后的单步「撤回」
    if (B.state.plotTab === "draft") {
      if (T3.dir.undoDraft !== null) {
        dock.innerHTML = `
          <span class="cp-dock-state">
            <span class="cp-dock-dot"></span>
            <span>已填入方向</span>
            <button type="button" class="t3-text-link t3-text-link--accent" id="t3-undo-draft">撤回</button>
          </span>
          <div class="cp-dock-actions">
            <button type="button" class="cp-btn-secondary" id="btn-split-beats">拆出节拍</button>
          </div>`;
        dock.querySelector("#t3-undo-draft").onclick = () => {
          ch.draft = T3.dir.undoDraft;
          T3.dir.undoDraft = null;
          const ta = document.getElementById("cp-draft-input");
          if (ta) ta.value = ch.draft;
          renderDirectionsArea();
          renderDockEnhancements();
        };
        dock.querySelector("#btn-split-beats").onclick = () => showToast("粗纲已准备好，点拆出节拍后可进入节拍页写正文。");
        return;
      }
      dock.innerHTML = `
        <span class="cp-dock-state"><span class="cp-dock-dot"></span><span>${ch.draft ? "已存" : "粗纲还没写"}</span></span>
        <div class="cp-dock-actions">
          <button type="button" class="cp-btn-secondary" id="btn-split-beats">拆出节拍</button>
        </div>`;
      dock.querySelector("#btn-split-beats").onclick = () => showToast(ch.draft ? "已演示：将按粗纲拆出本章节拍。" : "先写几句粗纲，或点上方「给几个方向」。");
      return;
    }

    if (B.state.plotTab !== "beats") return;

    const modList = getModifiedList(ch);
    const sess = T3.rewriteSession && T3.rewriteSession.chapterId === ch.id ? T3.rewriteSession : null;
    const cutInfo = computeCutInfo(ch);
    const pw = T3.partialWrite;

    // 2) 正在局部重写/新旧对照（严格守住“一屏至多一个实心主按钮”！）
    if (sess) {
      const validBlocks = sess.blocks.filter((b) => !b.missing);
      if (sess.phase === "diff" && validBlocks.length > 1) {
        dock.innerHTML = `
          <span class="cp-dock-state"><span class="cp-dock-dot"></span><span>${validBlocks.length} 处新旧对照</span></span>
          <div class="cp-dock-actions">
            <button type="button" class="cp-btn-ghost" id="t3-dock-reject-all">全部退回</button>
            <button type="button" class="cp-btn-primary" id="t3-dock-accept-all">全部收下</button>
          </div>`;
        dock.querySelector("#t3-dock-reject-all").onclick = () => rejectRewriteBlock(null);
        dock.querySelector("#t3-dock-accept-all").onclick = () => acceptRewriteBlocks(null);
        return;
      }
      if (sess.phase === "diff") {
        dock.innerHTML = `
          <span class="cp-dock-state"><span class="cp-dock-dot"></span><span>稿纸正在对照改动</span></span>
          <div class="cp-dock-actions">
            <button type="button" class="cp-btn-ghost" id="t3-dock-reject-one">退回</button>
          </div>`;
        dock.querySelector("#t3-dock-reject-one").onclick = () => rejectRewriteBlock(null);
        return;
      }
      if (sess.phase === "streaming") {
        dock.innerHTML = `
          <span class="cp-dock-state"><span class="cp-dock-dot is-busy"></span><span>正在重写对应段落…</span></span>
          <div class="cp-dock-actions">
            <button type="button" class="cp-btn-secondary" id="t3-dock-stop-rw">停下</button>
          </div>`;
        dock.querySelector("#t3-dock-stop-rw").onclick = stopRewriteNow;
        return;
      }
      if (sess.phase === "scope" || sess.phase === "error") {
        dock.innerHTML = `
          <span class="cp-dock-state"><span class="cp-dock-dot ${sess.phase === "error" ? "is-danger" : "is-busy"}"></span><span>${
            sess.phase === "error" ? "重写未完成" : "已在稿纸圈出范围"
          }</span></span>
          <div class="cp-dock-actions">
            <button type="button" class="cp-btn-ghost" id="t3-dock-cancel-rw">取消</button>
          </div>`;
        dock.querySelector("#t3-dock-cancel-rw").onclick = () => {
          clearRewriteSession();
          B.setProseParagraphs(ch.prose);
          renderAll();
        };
        return;
      }
    }

    // 3) 刚收下局部重写，给 8 秒单步撤回
    if (T3.rewriteUndo && T3.rewriteUndo.chapterId === ch.id && modList.length === 0 && !cutInfo) {
      dock.innerHTML = `
        <span class="cp-dock-state">
          <span class="cp-dock-dot"></span>
          <span>已按新节拍改好</span>
          <button type="button" class="t3-text-link t3-text-link--accent" id="t3-undo-rw">撤回</button>
        </span>
        <div class="cp-dock-actions">
          <button type="button" class="cp-btn-secondary" id="t3-dock-continue">继续写正文</button>
        </div>`;
      dock.querySelector("#t3-undo-rw").onclick = () => {
        const u = T3.rewriteUndo;
        if (!u) return;
        clearTimeout(u.timer);
        ch.prose = u.prevProse;
        ch.beats = u.prevBeats;
        ch.wordCount = ch.prose.join("").replace(/\s+/g, "").length;
        T3.rewriteUndo = null;
        B.setProseParagraphs(ch.prose);
        refreshBaseDirectoryAndBeats();
        renderAll();
      };
      dock.querySelector("#t3-dock-continue").onclick = () => showToast("常规整章续写由题目一承接。");
      return;
    }

    // 4) 有已改的已写节拍（单条或多条自动归拢，0 弹窗！）
    if (modList.length > 0) {
      const n = modList.length;
      dock.innerHTML = `
        <span class="cp-dock-state">
          <span class="cp-dock-dot is-warn"></span>
          <span>${n} 条已改 · 正文未同步</span>
        </span>
        <div class="cp-dock-actions">
          <button type="button" class="cp-btn-ghost" id="t3-ignore-mod" title="只改节拍记录，不动正文">不动正文</button>
          <button type="button" class="cp-btn-primary" id="t3-start-mod-rw">${n === 1 ? "重写这段" : `重写这 ${n} 处`}</button>
        </div>`;
      dock.querySelector("#t3-ignore-mod").onclick = () => {
        T3.modifiedByChapter[ch.id] = {};
        renderAll();
        showToast("已保留节拍修改，正文保持原样。");
      };
      dock.querySelector("#t3-start-mod-rw").onclick = () => startBeatRewriteScope(null);
      return;
    }

    // 5) 「只写到某一条」流程状态（选定停笔 / 正在写 / 写完 / 停在半截 / 失败）
    if (pw.phase === "writing") {
      dock.innerHTML = `
        <span class="cp-dock-state"><span class="cp-dock-dot is-busy"></span><span>正在写到第 ${pw.untilBeatNum} 条…</span></span>
        <div class="cp-dock-actions">
          <button type="button" class="cp-btn-secondary" id="t3-pw-stop">停下</button>
        </div>`;
      dock.querySelector("#t3-pw-stop").onclick = () => pw.controller && pw.controller.stop();
      return;
    }
    if (pw.phase === "done" || pw.phase === "stopped") {
      dock.innerHTML = `
        <span class="cp-dock-state"><span class="cp-dock-dot ${pw.phase === "stopped" ? "is-warn" : ""}"></span><span>${
          pw.phase === "stopped" ? "已停在半截" : `已写到第 ${pw.untilBeatNum} 条`
        }</span></span>
        <div class="cp-dock-actions">
          <button type="button" class="cp-btn-ghost" id="t3-pw-reject">退回</button>
          <button type="button" class="cp-btn-secondary" id="t3-pw-again">再写一版</button>
          <button type="button" class="cp-btn-primary" id="t3-pw-accept">${pw.phase === "stopped" ? "用这半截" : "用这一版"}</button>
        </div>`;
      dock.querySelector("#t3-pw-reject").onclick = () => {
        clearPartialWrite();
        renderAll();
      };
      dock.querySelector("#t3-pw-again").onclick = () => startPartialWrite();
      dock.querySelector("#t3-pw-accept").onclick = acceptPartialWrite;
      return;
    }
    if (pw.phase === "error" && pw.error) {
      dock.innerHTML = `
        <span class="cp-dock-state"><span class="cp-dock-dot is-danger"></span><span>${esc(
          pw.error.code === "no-model" ? "还没接模型" : "写正文失败"
        )}</span></span>
        <div class="cp-dock-actions">
          ${
            pw.error.settings
              ? `<button type="button" class="cp-btn-primary" id="t3-pw-settings">去设置</button>`
              : `<button type="button" class="cp-btn-primary" id="t3-pw-retry">再试一次</button>`
          }
        </div>`;
      const sBtn = dock.querySelector("#t3-pw-settings");
      if (sBtn) {
        sBtn.onclick = () => {
          B.mockModel.setStatus("ready");
          showToast("已模拟接好模型，点按钮即可开写。");
          pw.phase = "idle";
          renderAll();
        };
      }
      const rBtn = dock.querySelector("#t3-pw-retry");
      if (rBtn) rBtn.onclick = () => startPartialWrite();
      return;
    }

    if (cutInfo) {
      dock.innerHTML = `
        <span class="cp-dock-state"><span class="cp-dock-dot is-busy"></span><span>只写 ${cutInfo.count} 条 · 约 ${cutInfo.words.toLocaleString()} 字</span></span>
        <div class="cp-dock-actions">
          <button type="button" class="cp-btn-primary" id="t3-btn-write-cut">
            <svg class="ico ico-xs" viewBox="0 0 24 24"><path d="m12 3-1.9 5.8a2 2 0 0 1-1.3 1.3L3 12l5.8 1.9a2 2 0 0 1 1.3 1.3L12 21l1.9-5.8a2 2 0 0 1 1.3-1.3L21 12l-5.8-1.9a2 2 0 0 1-1.3-1.3Z"/></svg>
            <span>写到第 ${cutInfo.endNum} 条</span>
          </button>
        </div>`;
      dock.querySelector("#t3-btn-write-cut").onclick = () => startPartialWrite();
      return;
    }

    // 6) 默认：原样保留底稿 1 步写整章路径
    const total = ch.beats.length;
    const done = ch.beats.filter((b) => b.written).length;
    const left = total - done;
    let statusText = `${total} 条 · 正文已有 ${done} 条`;
    let dotClass = "";
    let btnLabel = ch.prose.length > 0 ? "继续写正文" : "写正文";
    if (total === 0 && ch.prose.length > 0) {
      statusText = `正文已有 ${ch.wordCount} 字 · 无节拍`;
      dotClass = "is-warn";
      btnLabel = "从正文补节拍";
    } else if (total > 0 && left === 0) {
      statusText = `节拍都写进正文了`;
    }
    dock.innerHTML = `
      <span class="cp-dock-state"><span class="cp-dock-dot ${dotClass}"></span><span>${esc(statusText)}</span></span>
      <div class="cp-dock-actions">
        <button type="button" class="cp-btn-primary" id="btn-write-prose">
          <svg class="ico ico-xs" viewBox="0 0 24 24"><path d="m12 3-1.9 5.8a2 2 0 0 1-1.3 1.3L3 12l5.8 1.9a2 2 0 0 1 1.3 1.3L12 21l1.9-5.8a2 2 0 0 1 1.3-1.3L21 12l-5.8-1.9a2 2 0 0 1-1.3-1.3Z"/></svg>
          <span>${esc(btnLabel)}</span>
        </button>
      </div>`;
    dock.querySelector("#btn-write-prose").onclick = () => {
      if (total === 0 && ch.prose.length > 0) {
        showToast("手写章补节拍在题目二里处理；点上方「粗纲」可试给方向。");
        return;
      }
      // 点整章常规写正文也真能流式跑！
      const lastUnwritten = [...ch.beats].reverse().find((b) => !b.written);
      if (!lastUnwritten) {
        showToast("本章节拍都已写完；点任意节拍改一句可试「只重写那一段」。");
        return;
      }
      T3.cutBeatId = lastUnwritten.id;
      startPartialWrite();
    };
  }

  function renderAll() {
    enhanceBeatsList();
    renderProseEnhancements();
    renderDirectionsArea();
    renderDockEnhancements();
    syncDemoBarActive();
  }

  /* ── 订阅底稿事件 ── */
  B.on("chapter-change", () => {
    clearPartialWrite();
    clearRewriteSession();
    T3.editingBeatId = null;
    T3.cutBeatId = null;
    T3.cutWordOverride = null;
    T3.dir.open = false;
    T3.dir.confirmItemId = null;
    T3.dir.undoDraft = null;
    renderAll();
  });

  B.on("plot-tab-change", () => {
    renderAll();
  });

  // 点底边半圆拉手：切换一处演示行内改稿（便于亲手验证互斥）
  B.on("handle-toggle", (open) => {
    if (open) {
      if (B.getActiveChapter().prose.length > 0 && !T3.rewriteSession) {
        T3.inlineConflict = true;
        renderAll();
        showToast("已打开一处未收下的行内改稿（可用于测试与节拍局部重写的互斥）。");
      } else {
        showToast("行内编辑器入口保持底稿原位。");
      }
    } else if (T3.inlineConflict) {
      T3.inlineConflict = false;
      T3.conflictBannerOpen = false;
      B.setProseParagraphs(B.getActiveChapter().prose);
      renderAll();
    }
  });

  // 监听粗纲手打字，实时更新下方引导文案
  document.addEventListener("input", (e) => {
    if (e.target && e.target.id === "cp-draft-input") {
      if (!T3.dir.open) renderDirectionsArea();
    }
  });

  /* ==========================================================================
     角落演示条（最底细栏正中，虚线工程感，明显不是产品的一部分）
     ========================================================================== */
  const PRIMARY_SCENES = [
    { id: "normal", label: "平时" },
    { id: "scope", label: "改拍圈段" },
    { id: "diff", label: "绿笔对照" },
    { id: "cut3", label: "只写到第3条" },
    { id: "directions", label: "没头绪给方向" },
    { id: "running", label: "正在跑" },
    { id: "fail", label: "失败/无模型" },
  ];

  const EXTRA_SCENES = [
    { id: "many15", label: "很多条（15 条改第 7、11 条）" },
    { id: "missing", label: "原句失联（手选段落）" },
    { id: "conflict", label: "与行内改稿互斥" },
    { id: "draft_half", label: "粗纲写到半截（防误覆盖）" },
    { id: "handwritten", label: "手写的章（第 4 章）" },
    { id: "fail_net", label: "断网失败（可重试）" },
  ];

  function applyScene(sceneId) {
    T3.activeScene = sceneId;
    resetAllChaptersFromSnapshot();

    if (sceneId === "normal") {
      B.selectChapter("3");
      B.selectPlotTab("beats");
    } else if (sceneId === "scope") {
      B.selectChapter("3");
      B.selectPlotTab("beats");
      const ch = B.getActiveChapter();
      const b2 = ch.beats.find((b) => b.id === "b3_2");
      const oldT = b2.text;
      b2.text = "星瑾盯着银行卡犹豫片刻，没推回去，只冷着脸塞进书包夹层说以后记账还";
      getModMap("3")[b2.id] = { oldText: oldT, newText: b2.text, oldQuote: b2.quote };
      refreshBaseDirectoryAndBeats();
      startBeatRewriteScope(b2.id);
    } else if (sceneId === "diff") {
      B.selectChapter("3");
      B.selectPlotTab("beats");
      const ch = B.getActiveChapter();
      const b2 = ch.beats.find((b) => b.id === "b3_2");
      const oldT = b2.text;
      b2.text = "星瑾盯着银行卡犹豫片刻，没推回去，只冷着脸塞进书包夹层说以后记账还";
      getModMap("3")[b2.id] = { oldText: oldT, newText: b2.text, oldQuote: b2.quote };
      refreshBaseDirectoryAndBeats();
      startBeatRewriteScope(b2.id);
      runRewriteStream(null);
      if (T3.rewriteSession) {
        T3.rewriteSession.controllers.forEach((c) => c.rush && c.rush());
      }
    } else if (sceneId === "cut3") {
      const ch3 = D.chapters.find((c) => c.id === "3");
      ch3.prose = [];
      ch3.wordCount = 0;
      ch3.beats = JSON.parse(JSON.stringify(T3D.ch3UnwrittenBeats));
      B.selectChapter("3");
      B.selectPlotTab("beats");
      T3.cutBeatId = "u3_3";
      renderAll();
    } else if (sceneId === "directions") {
      B.selectChapter("5");
      B.selectPlotTab("draft");
      T3.dir.open = true;
      T3.dir.phase = "ready";
      T3.dir.items = JSON.parse(JSON.stringify(T3D.directionBatches.default));
      T3.dir.sourceNote = "结合第 3 章与未收伏笔";
      renderAll();
    } else if (sceneId === "draft_half") {
      const ch5 = D.chapters.find((c) => c.id === "5");
      ch5.draft = "傍晚又开始下小雨，星瑕刚把买来的热粥端上桌，手机就收到了彗发来的加密消息。";
      B.selectChapter("5");
      B.selectPlotTab("draft");
      T3.dir.open = true;
      T3.dir.phase = "ready";
      T3.dir.items = JSON.parse(JSON.stringify(T3D.directionBatches.default));
      T3.dir.confirmItemId = "dir_1";
      T3.dir.sourceNote = "结合已有开头与未收伏笔";
      renderAll();
    } else if (sceneId === "running") {
      B.selectChapter("3");
      B.selectPlotTab("beats");
      const ch = B.getActiveChapter();
      const b2 = ch.beats.find((b) => b.id === "b3_2");
      const oldT = b2.text;
      b2.text = "星瑾盯着银行卡犹豫片刻，没推回去，只冷着脸塞进书包夹层说以后记账还";
      getModMap("3")[b2.id] = { oldText: oldT, newText: b2.text, oldQuote: b2.quote };
      refreshBaseDirectoryAndBeats();
      startBeatRewriteScope(b2.id);
      // 慢速流式方便观看和点「停下」
      runRewriteStream(null);
    } else if (sceneId === "fail" || sceneId === "fail_net") {
      B.selectChapter("3");
      B.selectPlotTab("beats");
      const ch = B.getActiveChapter();
      const b2 = ch.beats.find((b) => b.id === "b3_2");
      const oldT = b2.text;
      b2.text = "星瑾盯着银行卡犹豫片刻，没推回去，只冷着脸塞进书包夹层说以后记账还";
      getModMap("3")[b2.id] = { oldText: oldT, newText: b2.text, oldQuote: b2.quote };
      refreshBaseDirectoryAndBeats();
      startBeatRewriteScope(b2.id);
      B.mockModel.setStatus(sceneId === "fail" ? "unconfigured" : "network");
      runRewriteStream(null);
    } else if (sceneId === "many15") {
      const ch3 = D.chapters.find((c) => c.id === "3");
      ch3.beats = JSON.parse(JSON.stringify(T3D.manyBeats15));
      B.selectChapter("3");
      B.selectPlotTab("beats");
      const m7 = ch3.beats[6];
      const m11 = ch3.beats[10];
      const old7 = m7.text;
      const old11 = m11.text;
      m7.text = "星瑾翻出木盒里的旧魔偶，没立刻发作，合上盖子冷冷质问哥哥进过房间";
      m11.text = "星瑕反锁房门松开滤镜，发现信封里除了修表铺收据还有半枚断表冠";
      getModMap("3")[m7.id] = { oldText: old7, newText: m7.text, oldQuote: m7.quote };
      getModMap("3")[m11.id] = { oldText: old11, newText: m11.text, oldQuote: m11.quote };
      refreshBaseDirectoryAndBeats();
      renderAll();
      setTimeout(() => {
        const el = document.querySelector('li[data-beat-id="m7"]');
        if (el) el.scrollIntoView({ behavior: "smooth", block: "center" });
      }, 60);
    } else if (sceneId === "missing") {
      B.selectChapter("3");
      B.selectPlotTab("beats");
      const ch = B.getActiveChapter();
      const b2 = ch.beats.find((b) => b.id === "b3_2");
      const oldT = b2.text;
      b2.quote = "这句已经被作者大改得完全找不到了";
      b2.text = "星瑾把银行卡收进了书包夹层";
      getModMap("3")[b2.id] = { oldText: oldT, newText: b2.text, oldQuote: b2.quote };
      refreshBaseDirectoryAndBeats();
      startBeatRewriteScope(b2.id);
    } else if (sceneId === "conflict") {
      B.selectChapter("3");
      B.selectPlotTab("beats");
      const ch = B.getActiveChapter();
      const b2 = ch.beats.find((b) => b.id === "b3_2");
      const oldT = b2.text;
      b2.text = "星瑾把银行卡塞进书包夹层说以后还";
      getModMap("3")[b2.id] = { oldText: oldT, newText: b2.text, oldQuote: b2.quote };
      T3.inlineConflict = true;
      T3.conflictBannerOpen = true;
      refreshBaseDirectoryAndBeats();
      renderAll();
    } else if (sceneId === "handwritten") {
      B.selectChapter("4");
      B.selectPlotTab("beats");
    }

    syncDemoBarActive();
  }

  function buildDemoDock() {
    const dock = document.createElement("div");
    dock.className = "t3-demo-dock";
    dock.id = "t3-demo-dock";
    dock.setAttribute("aria-label", "演示场面切换（非产品界面）");

    dock.innerHTML = `
      <span class="t3-demo-tag">演示</span>
      ${PRIMARY_SCENES.map((s) => `<button type="button" class="t3-demo-btn" data-scene="${s.id}">${s.label}</button>`).join("")}
      <div class="t3-demo-more-wrap">
        <button type="button" class="t3-demo-btn" id="t3-demo-more-btn">更多 ▾</button>
        <div class="t3-demo-popover" id="t3-demo-popover">
          ${EXTRA_SCENES.map((s) => `<button type="button" class="t3-demo-pop-item" data-scene="${s.id}">${s.label}</button>`).join("")}
        </div>
      </div>
      <button type="button" class="t3-demo-btn" id="t3-demo-theme" title="切换亮色 / 暗色">暗色</button>`;

    document.body.appendChild(dock);

    const pop = dock.querySelector("#t3-demo-popover");
    dock.querySelector("#t3-demo-more-btn").onclick = (e) => {
      e.stopPropagation();
      pop.classList.toggle("is-open");
    };
    document.addEventListener("click", () => pop.classList.remove("is-open"));

    dock.querySelectorAll("[data-scene]").forEach((btn) => {
      btn.onclick = (e) => {
        e.stopPropagation();
        pop.classList.remove("is-open");
        applyScene(btn.getAttribute("data-scene"));
      };
    });

    const themeBtn = dock.querySelector("#t3-demo-theme");
    themeBtn.onclick = () => {
      B.setAppearance(B.state.appearance === "light" ? "dark" : "light");
      themeBtn.textContent = B.state.appearance === "dark" ? "亮色" : "暗色";
    };
    B.on("appearance-change", (mode) => {
      themeBtn.textContent = mode === "dark" ? "亮色" : "暗色";
    });
  }

  function syncDemoBarActive() {
    document.querySelectorAll("#t3-demo-dock [data-scene]").forEach((btn) => {
      btn.classList.toggle("is-active", btn.getAttribute("data-scene") === T3.activeScene);
    });
  }

  buildDemoDock();

  // 支持 URL 参数直达演示场面：?scene=diff&theme=dark
  const qs = new URLSearchParams(location.search);
  const initScene = qs.get("scene");
  if (initScene) {
    applyScene(initScene);
  } else {
    renderAll();
  }

  // 暴露调试钩子，便于自动截图校验
  window.NBTopic3 = { applyScene, state: T3, startBeatRewriteScope, runRewriteStream, startPartialWrite, requestDirections };
})();
