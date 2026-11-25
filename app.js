(() => {
  "use strict";

  const STORAGE_KEY = "czu-law-lottery-v1";
  const LEGACY_STORAGE_KEY = "czu-law-quiz-lottery-v1";
  const MAX_PARTICIPANTS = 5000;
  const MAX_FILE_SIZE = 12 * 1024 * 1024;
  const MAX_QUESTIONS = 500;
  const MAX_QUESTION_FILE_SIZE = 8 * 1024 * 1024;

  const DEMO_PARTICIPANTS = [
    ["张晨", "20260101", "法学2401班"],
    ["李想", "20260102", "法学2401班"],
    ["王雨桐", "20260103", "法学2402班"],
    ["赵子涵", "20260104", "法学2402班"],
    ["陈思远", "20260105", "法学2403班"],
    ["刘嘉宁", "20260106", "法学2403班"],
    ["周语乔", "20260107", "知识产权2401班"],
    ["孙明哲", "20260108", "知识产权2401班"],
    ["吴佳怡", "20260109", "法学2401班"],
    ["郑清和", "20260110", "法学2402班"],
    ["冯知夏", "20260111", "法学2403班"],
    ["何书言", "20260112", "知识产权2401班"],
    ["高予安", "20260113", "法学2401班"],
    ["林嘉树", "20260114", "法学2402班"],
    ["徐若溪", "20260115", "法学2403班"],
    ["马文博", "20260116", "知识产权2401班"],
    ["胡星澜", "20260117", "法学2401班"],
    ["郭景行", "20260118", "法学2402班"],
    ["罗舒然", "20260119", "法学2403班"],
    ["唐一诺", "20260120", "知识产权2401班"],
    ["秦皓月", "20260121", "法学2401班"],
    ["蒋承宇", "20260122", "法学2402班"],
    ["谢云舟", "20260123", "法学2403班"],
    ["韩清越", "20260124", "知识产权2401班"],
    ["董知微", "20260125", "法学2401班"],
    ["许言蹊", "20260126", "法学2402班"],
    ["曹正声", "20260127", "法学2403班"],
    ["彭思齐", "20260128", "知识产权2401班"],
    ["苏念", "20260129", "法学2401班"],
    ["魏明允", "20260130", "法学2402班"]
  ];

  const HEADER_ALIASES = {
    name: ["姓名", "参赛者", "选手", "学生姓名", "参赛人", "名字", "name", "participant"],
    number: ["学号", "工号", "参赛编号", "编号", "序号", "studentid", "student number", "id", "no"],
    unit: ["班级", "专业", "年级", "单位", "院系", "组织", "班级单位", "class", "department", "organization"]
  };

  const QUESTION_HEADER_ALIASES = {
    number: ["题号", "序号", "编号", "no", "number"],
    prompt: ["题目", "题干", "问题", "question"],
    answer: ["正确答案", "答案", "correctanswer", "answer"]
  };

  const state = {
    participants: [],
    winners: [],
    questions: [],
    dataSource: "demo",
    mode: "ready",
    centerView: "lottery",
    questionIndex: 0,
    revealAnswer: false
  };

  const elements = {};
  const scrollAnimations = new Map();
  let toastTimer = 0;
  let dragDepth = 0;
  let confettiFrame = 0;
  let resizeTimer = 0;
  let confirmHandler = null;
  const reduceMotion = window.matchMedia("(prefers-reduced-motion: reduce)").matches;

  function init() {
    cacheElements();
    loadState();
    bindEvents();
    startClock();
    updateFullscreenButton();
    renderAll();
    refreshIcons(document);
  }

  function cacheElements() {
    const ids = [
      "appShell",
      "eventPhase",
      "clockDate",
      "clockTime",
      "fullscreenButton",
      "participantCount",
      "dataSourceLabel",
      "participantScroll",
      "participantTrack",
      "importButton",
      "templateButton",
      "clearParticipantsButton",
      "fileInput",
      "questionFileInput",
      "stageBody",
      "roundNumber",
      "lotteryPhaseTrack",
      "stageRoundChip",
      "lotteryViewButton",
      "questionsViewButton",
      "questionHeaderMeta",
      "questionBankCountHeader",
      "lotteryFooter",
      "questionFooter",
      "questionPrevButton",
      "questionNextButton",
      "questionRevealButton",
      "questionCounter",
      "eligibleCount",
      "winnerCount",
      "winnerPanelCount",
      "winnerScroll",
      "winnerTrack",
      "exportButton",
      "clearWinnersButton",
      "saveStatus",
      "dropOverlay",
      "toastRegion",
      "confirmDialog",
      "confirmTitle",
      "confirmMessage",
      "confirmCancel",
      "confirmAccept",
      "confettiCanvas"
    ];

    ids.forEach((id) => {
      elements[id] = document.getElementById(id);
    });
  }

  function bindEvents() {
    elements.importButton.addEventListener("click", openFilePicker);
    elements.templateButton.addEventListener("click", downloadTemplate);
    elements.clearParticipantsButton.addEventListener("click", clearParticipants);
    elements.exportButton.addEventListener("click", exportWinners);
    elements.clearWinnersButton.addEventListener("click", clearWinners);
    elements.lotteryViewButton.addEventListener("click", () => switchCenterView("lottery"));
    elements.questionsViewButton.addEventListener("click", () => switchCenterView("questions"));
    elements.questionPrevButton.addEventListener("click", () => moveQuestion(-1));
    elements.questionNextButton.addEventListener("click", () => moveQuestion(1));
    elements.questionRevealButton.addEventListener("click", toggleQuestionAnswer);
    elements.fileInput.addEventListener("change", (event) => {
      const [file] = event.target.files;
      if (file) importFile(file);
      event.target.value = "";
    });
    elements.questionFileInput.addEventListener("change", (event) => {
      const [file] = event.target.files;
      if (file) importQuestionFile(file);
      event.target.value = "";
    });
    elements.fullscreenButton.addEventListener("click", toggleFullscreen);
    document.addEventListener("fullscreenchange", updateFullscreenButton);
    document.addEventListener("keydown", handleGlobalKeydown);

    elements.confirmCancel.addEventListener("click", () => closeConfirm(false));
    elements.confirmAccept.addEventListener("click", () => closeConfirm(true));
    elements.confirmDialog.addEventListener("cancel", (event) => {
      event.preventDefault();
      closeConfirm(false);
    });

    window.addEventListener("dragenter", handleDragEnter);
    window.addEventListener("dragover", handleDragOver);
    window.addEventListener("dragleave", handleDragLeave);
    window.addEventListener("drop", handleDrop);
    window.addEventListener("resize", scheduleListRender);

    elements.stageBody.addEventListener("click", (event) => {
      if (event.target.closest("[data-action='draw']")) {
        startDraw();
        return;
      }

      if (event.target.closest("[data-action='continue']")) {
        continueRound();
        return;
      }

      if (event.target.closest("[data-action='import']")) {
        openFilePicker();
        return;
      }

      if (event.target.closest("[data-action='question-import']")) {
        openQuestionFilePicker();
        return;
      }

      if (event.target.closest("[data-action='question-template']")) {
        downloadQuestionTemplate();
      }
    });
  }

  function loadState() {
    let stored = null;
    try {
      const raw = localStorage.getItem(STORAGE_KEY) || localStorage.getItem(LEGACY_STORAGE_KEY);
      stored = JSON.parse(raw || "null");
    } catch {
      stored = null;
    }

    if (stored && Array.isArray(stored.participants)) {
      state.participants = stored.participants
        .map(normalizeStoredParticipant)
        .filter(Boolean)
        .slice(0, MAX_PARTICIPANTS);
      state.winners = Array.isArray(stored.winners)
        ? stored.winners.map(normalizeStoredWinner).filter(Boolean)
        : [];
      state.questions = Array.isArray(stored.questions)
        ? stored.questions.map(normalizeStoredQuestion).filter(Boolean).slice(0, MAX_QUESTIONS)
        : [];
      state.questionIndex = Math.min(state.questionIndex, Math.max(0, state.questions.length - 1));
      state.dataSource = state.participants.length
        ? stored.dataSource === "excel" ? "excel" : "demo"
        : "empty";
      const winnerKeys = new Set(state.winners.map((winner) => winner.key));
      state.mode = !state.participants.length
        ? "empty"
        : state.participants.some((participant) => !winnerKeys.has(participant.key))
          ? "ready"
          : "exhausted";
      return;
    }

    createDemoState();
  }

  function createDemoState() {
    const now = Date.now();
    state.participants = DEMO_PARTICIPANTS.map(([name, number, unit], index) => ({
      id: `demo-${index + 1}`,
      name,
      number,
      unit,
      key: makeParticipantKey(name, number, unit)
    }));
    state.winners = state.participants.slice(0, 4).map((participant, index) => ({
      ...participant,
      round: index + 1,
      wonAt: new Date(now - (4 - index) * 7 * 60 * 1000).toISOString()
    }));
    state.dataSource = "demo";
    state.mode = "ready";
  }

  function normalizeStoredParticipant(value) {
    if (!value || typeof value !== "object") return null;
    const name = cleanCell(value.name);
    if (!name) return null;
    const number = cleanCell(value.number);
    const unit = cleanCell(value.unit);
    return {
      id: String(value.id || createId()),
      name,
      number,
      unit,
      key: makeParticipantKey(name, number, unit)
    };
  }

  function normalizeStoredWinner(value) {
    const participant = normalizeStoredParticipant(value);
    if (!participant) return null;
    return {
      ...participant,
      id: String(value.id || participant.id),
      round: Math.max(1, Number(value.round) || 1),
      wonAt: Number.isNaN(Date.parse(value.wonAt)) ? new Date().toISOString() : value.wonAt
    };
  }

  function normalizeStoredQuestion(value) {
    if (!value || typeof value !== "object") return null;
    const prompt = cleanCell(value.prompt);
    const options = Array.isArray(value.options)
      ? value.options
        .map((option) => ({
          letter: cleanCell(option?.letter).toUpperCase(),
          text: cleanCell(option?.text)
        }))
        .filter((option) => /^[A-F]$/.test(option.letter) && option.text)
      : [];
    const answer = cleanCell(value.answer).toUpperCase();
    if (!prompt || options.length < 2 || !options.some((option) => option.letter === answer)) {
      return null;
    }
    return {
      id: String(value.id || createId()),
      number: cleanCell(value.number),
      prompt,
      options,
      answer
    };
  }

  function persistState() {
    const payload = {
      version: 1,
      participants: state.participants,
      winners: state.winners,
      dataSource: state.dataSource,
      questions: state.questions
    };

    try {
      localStorage.setItem(STORAGE_KEY, JSON.stringify(payload));
      localStorage.removeItem(LEGACY_STORAGE_KEY);
      setSaveStatus("数据已保存");
    } catch {
      setSaveStatus("本地保存失败");
      showToast("名单较大，浏览器本地存储空间不足。当前页面仍可继续使用。", "error", 5200);
    }
  }

  function setSaveStatus(text) {
    elements.saveStatus.innerHTML = `<i data-lucide="database"></i>${escapeHtml(text)}`;
    refreshIcons(elements.saveStatus);
  }

  function renderAll() {
    renderChrome();
    renderParticipantList();
    renderWinnerList();
    renderStage();
  }

  function renderChrome() {
    const eligible = getEligibleParticipants();
    const displayRound = state.mode === "winner" && state.winners.length
      ? state.winners[state.winners.length - 1].round
      : state.winners.length + 1;

    elements.participantCount.textContent = String(state.participants.length);
    elements.winnerCount.textContent = String(state.winners.length);
    elements.winnerPanelCount.textContent = String(state.winners.length);
    elements.eligibleCount.textContent = String(eligible.length);
    elements.roundNumber.textContent = String(displayRound).padStart(2, "0");
    elements.dataSourceLabel.textContent = {
      excel: "Excel 名单",
      demo: "示例名单",
      empty: "暂无名单"
    }[state.dataSource];
    elements.dataSourceLabel.title = {
      excel: "已导入的 Excel 参与名单",
      demo: "当前为示例名单，导入 Excel 后会自动替换",
      empty: "名单已清空，可重新导入参与名单"
    }[state.dataSource];
    elements.clearParticipantsButton.disabled = state.participants.length === 0 || state.mode === "drawing";
    elements.importButton.disabled = state.mode === "drawing";
    elements.clearWinnersButton.disabled = state.winners.length === 0 || state.mode === "drawing";
    elements.exportButton.disabled = state.winners.length === 0;
    const showingQuestions = state.centerView === "questions";
    elements.lotteryViewButton.classList.toggle("active", !showingQuestions);
    elements.questionsViewButton.classList.toggle("active", showingQuestions);
    elements.lotteryViewButton.setAttribute("aria-selected", String(!showingQuestions));
    elements.questionsViewButton.setAttribute("aria-selected", String(showingQuestions));
    elements.lotteryViewButton.disabled = state.mode === "drawing";
    elements.questionsViewButton.disabled = state.mode === "drawing";

    elements.eventPhase.textContent = showingQuestions
      ? "题库展示"
      : {
        empty: "等待名单",
        ready: "等待抽奖",
        drawing: "正在抽取",
        winner: "幸运揭晓",
        exhausted: "本轮结束"
      }[state.mode];

    const activeStep = state.mode === "drawing"
      ? "draw"
      : ["winner", "exhausted"].includes(state.mode)
        ? "result"
        : "ready";
    const stepOrder = ["ready", "draw", "result"];
    const activeIndex = stepOrder.indexOf(activeStep);
    document.querySelectorAll(".phase-step").forEach((step) => {
      const index = stepOrder.indexOf(step.dataset.step);
      step.classList.toggle("active", index === activeIndex);
      step.classList.toggle("completed", index < activeIndex);
    });
  }

  function renderParticipantList() {
    const winnerKeys = new Set(state.winners.map((winner) => winner.key));
    const items = state.participants.map((participant, index) => ({
      ...participant,
      displayIndex: index + 1,
      isWinner: winnerKeys.has(participant.key)
    }));

    mountScrollingList(
      elements.participantScroll,
      elements.participantTrack,
      items,
      (participant) => `
        <div class="list-row">
          <span class="list-index">${String(participant.displayIndex).padStart(2, "0")}</span>
          <div class="list-copy" title="${escapeAttr(formatParticipantMeta(participant))}">
            <strong>${escapeHtml(participant.name)}</strong>
            <span>${escapeHtml(formatParticipantMeta(participant) || "参赛选手")}</span>
          </div>
          <span class="row-tag ${participant.isWinner ? "is-winner" : "is-pending"}">${participant.isWinner ? "已中奖" : "未中奖"}</span>
        </div>
      `,
      `
        <div class="empty-list">
          <i data-lucide="file-spreadsheet"></i>
          <strong>等待导入参与名单</strong>
          <span>点击下方按钮选择 Excel 文件</span>
        </div>
      `
    );
  }

  function renderWinnerList() {
    const winners = [...state.winners].reverse();
    const minimumRows = Math.max(8, Math.ceil(elements.winnerScroll.clientHeight / 68));
    const placeholderCount = winners.length
      ? Math.max(0, minimumRows - winners.length)
      : 0;
    const items = [
      ...winners.map((winner) => ({ ...winner, rowType: "winner" })),
      ...Array.from({ length: placeholderCount }, (_, index) => ({
        id: `placeholder-${index}`,
        rowType: "placeholder"
      }))
    ];
    mountScrollingList(
      elements.winnerScroll,
      elements.winnerTrack,
      items,
      (winner, index) => winner.rowType === "placeholder"
        ? `
          <div class="list-row list-row-placeholder">
            <span class="list-index">·</span>
            <div class="list-copy">
              <strong>等待揭晓</strong>
              <span>下一位幸运观众</span>
            </div>
          </div>
        `
        : `
          <div class="list-row">
            <span class="list-index">${String(index + 1).padStart(2, "0")}</span>
            <div class="list-copy">
              <strong>${escapeHtml(winner.name)}</strong>
              <span>${escapeHtml(formatWinnerMeta(winner))}</span>
            </div>
            <span class="row-tag">${escapeHtml(formatWinnerTime(winner.wonAt))}</span>
          </div>
        `,
      `
        <div class="empty-list">
          <i data-lucide="trophy"></i>
          <strong>等待揭晓幸运观众</strong>
          <span>中奖名单将在这里循环播放</span>
        </div>
      `
    );
  }

  function mountScrollingList(scrollElement, trackElement, items, rowRenderer, emptyMarkup) {
    const previousAnimation = scrollAnimations.get(trackElement);
    if (previousAnimation) previousAnimation.cancel();
    scrollAnimations.delete(trackElement);

    trackElement.getAnimations().forEach((animation) => animation.cancel());
    trackElement.innerHTML = "";
    trackElement.style.transform = "";
    scrollElement.classList.toggle("is-empty", items.length === 0);

    if (!items.length) {
      trackElement.innerHTML = emptyMarkup;
      refreshIcons(trackElement);
      return;
    }

    const baseCopy = document.createElement("div");
    baseCopy.className = "scroll-copy";
    baseCopy.innerHTML = items.map(rowRenderer).join("");
    trackElement.appendChild(baseCopy);
    refreshIcons(baseCopy);

    if (reduceMotion) return;

    requestAnimationFrame(() => {
      if (!trackElement.isConnected) return;
      const baseHeight = baseCopy.getBoundingClientRect().height;
      if (baseHeight <= 0) return;
      const windowHeight = scrollElement.clientHeight;
      const copiesNeeded = Math.max(2, Math.ceil((windowHeight + baseHeight) / baseHeight) + 1);

      for (let index = 1; index < copiesNeeded; index += 1) {
        const clone = baseCopy.cloneNode(true);
        clone.setAttribute("aria-hidden", "true");
        trackElement.appendChild(clone);
      }

      const secondsPerScreen = Math.max(13, baseHeight / 25);
      const animation = trackElement.animate(
        [
          { transform: "translate3d(0, 0, 0)" },
          { transform: `translate3d(0, -${baseHeight}px, 0)` }
        ],
        {
          duration: secondsPerScreen * 1000,
          iterations: Infinity,
          easing: "linear"
        }
      );
      scrollAnimations.set(trackElement, animation);
    });
  }

  function renderStage() {
    const showingQuestions = state.centerView === "questions";
    elements.lotteryPhaseTrack.hidden = showingQuestions;
    elements.stageRoundChip.hidden = showingQuestions;
    elements.questionHeaderMeta.hidden = !showingQuestions;
    elements.lotteryFooter.hidden = showingQuestions;
    elements.questionFooter.hidden = !showingQuestions || state.questions.length === 0;
    elements.questionBankCountHeader.textContent = String(state.questions.length);

    if (showingQuestions) {
      elements.stageBody.innerHTML = renderQuestionBankView();
      updateQuestionFooter();
      refreshIcons(elements.stageBody);
      return;
    }

    const markup = {
      empty: renderEmptyView,
      ready: renderReadyView,
      drawing: renderDrawingView,
      winner: renderWinnerView,
      exhausted: renderExhaustedView
    }[state.mode]();

    elements.stageBody.innerHTML = markup;
    refreshIcons(elements.stageBody);
  }

  function switchCenterView(view) {
    if (state.mode === "drawing" || !["lottery", "questions"].includes(view)) return;
    state.centerView = view;
    state.revealAnswer = false;
    renderChrome();
    renderStage();
  }

  function renderQuestionBankView() {
    if (!state.questions.length) {
      return `
        <div class="question-stage">
          ${renderQuestionToolbar()}
          <div class="question-empty">
            <p class="stage-kicker">QUESTION BANK</p>
            <h2 class="stage-title" id="stageTitle">导入题库后开始展示</h2>
            <p class="stage-subtitle">题库需包含题目、选项A—F和正确答案，导入前会校验全部数据。</p>
            <div class="draw-medallion" aria-hidden="true"><i data-lucide="book-open"></i></div>
            <div class="question-empty-actions">
              <button class="question-tool-button primary" type="button" data-action="question-import">
                <i data-lucide="file-up"></i>
                导入题库
              </button>
              <button class="question-tool-button" type="button" data-action="question-template">
                <i data-lucide="file-down"></i>
                下载模板
              </button>
            </div>
          </div>
        </div>
      `;
    }

    const question = state.questions[state.questionIndex];
    const answerOption = question.options.find((option) => option.letter === question.answer);
    return `
      <div class="question-stage">
        ${renderQuestionToolbar()}
        <div class="question-display">
          <p class="question-sequence">第 ${escapeHtml(question.number || state.questionIndex + 1)} 题</p>
          <h2 class="question-stage-title" id="stageTitle">${escapeHtml(question.prompt)}</h2>
          <div class="question-option-grid">
            ${question.options.map((option) => `
              <div class="question-option-card ${state.revealAnswer && option.letter === question.answer ? "is-correct" : ""}">
                <span class="question-option-letter">${escapeHtml(option.letter)}</span>
                <span class="question-option-text">${escapeHtml(option.text)}</span>
              </div>
            `).join("")}
          </div>
          <div class="question-answer-panel" ${state.revealAnswer ? "" : "hidden"}>
            <span>正确答案</span>
            <strong>${escapeHtml(question.answer)}</strong>
            <span>${escapeHtml(answerOption?.text || "")}</span>
          </div>
        </div>
      </div>
    `;
  }

  function renderQuestionToolbar() {
    return `
      <div class="question-toolbar">
        <span class="question-toolbar-label"><i data-lucide="library"></i>题库展示 · 共 ${state.questions.length} 题</span>
        <div class="question-toolbar-actions">
          <button class="question-tool-button primary" type="button" data-action="question-import">
            <i data-lucide="file-up"></i>
            导入题库
          </button>
          <button class="question-tool-button" type="button" data-action="question-template">
            <i data-lucide="file-down"></i>
            下载模板
          </button>
        </div>
      </div>
    `;
  }

  function updateQuestionFooter() {
    const count = state.questions.length;
    elements.questionFooter.hidden = state.centerView !== "questions" || count === 0;
    elements.questionPrevButton.disabled = state.questionIndex <= 0;
    elements.questionNextButton.disabled = state.questionIndex >= count - 1;
    elements.questionCounter.textContent = count
      ? `${String(state.questionIndex + 1).padStart(2, "0")} / ${String(count).padStart(2, "0")}`
      : "00 / 00";
    elements.questionRevealButton.innerHTML = `
      <i data-lucide="${state.revealAnswer ? "eye-off" : "eye"}"></i>
      <span>${state.revealAnswer ? "隐藏答案" : "显示答案"}</span>
    `;
    refreshIcons(elements.questionRevealButton);
  }

  function moveQuestion(direction) {
    const nextIndex = state.questionIndex + direction;
    if (nextIndex < 0 || nextIndex >= state.questions.length) return;
    state.questionIndex = nextIndex;
    state.revealAnswer = false;
    renderChrome();
    renderStage();
  }

  function toggleQuestionAnswer() {
    if (!state.questions.length) return;
    state.revealAnswer = !state.revealAnswer;
    renderStage();
  }

  function renderEmptyView() {
    return `
      <div class="stage-view empty-view">
        <p class="stage-kicker">WAITING FOR PARTICIPANTS</p>
        <h2 class="stage-title" id="stageTitle">等待导入参与名单</h2>
        <p class="stage-subtitle">名单已清空，可导入下一轮 Excel 名单后重新开始抽取。</p>
        <div class="draw-medallion" aria-hidden="true"><i data-lucide="file-spreadsheet"></i></div>
        <button class="continue-button" type="button" data-action="import">导入名单</button>
      </div>
    `;
  }

  function renderReadyView() {
    const eligibleCount = getEligibleParticipants().length;
    return `
      <div class="stage-view ready-view">
        <p class="stage-kicker">READY TO DRAW</p>
        <h2 class="stage-title" id="stageTitle">本轮幸运抽奖</h2>
        <p class="stage-subtitle">从 ${eligibleCount} 位尚未中奖的参与者中，抽取本轮幸运观众</p>
        <div class="draw-medallion" aria-hidden="true"><i data-lucide="sparkles"></i></div>
        <button class="draw-button" type="button" data-action="draw">
          <i data-lucide="trophy"></i>
          开始抽奖
        </button>
      </div>
    `;
  }

  function renderDrawingView() {
    const eligibleCount = getEligibleParticipants().length;
    return `
      <div class="stage-view drawing-view">
        <p class="stage-kicker">DRAWING NOW</p>
        <h2 class="stage-title" id="stageTitle">正在寻找本轮幸运观众</h2>
        <div class="rolling-window">
          <div class="rolling-name is-rolling" id="rollingName">抽奖中</div>
        </div>
        <p class="drawing-meta">从 ${eligibleCount} 位未中奖参与者中抽取</p>
        <div class="drawing-pulse" aria-hidden="true"><span></span><span></span><span></span></div>
      </div>
    `;
  }

  function renderWinnerView() {
    const winner = state.winners[state.winners.length - 1];
    if (!winner) return renderReadyView();
    return `
      <div class="stage-view winner-view">
        <div class="winner-halo" aria-hidden="true"></div>
        <div class="winner-content">
          <span class="winner-crown"><i data-lucide="crown"></i></span>
          <p class="stage-kicker">CONGRATULATIONS</p>
          <h2 class="stage-title" id="stageTitle">恭喜中奖</h2>
          <p class="winner-name">${escapeHtml(winner.name)}</p>
          <p class="winner-detail">${escapeHtml(formatParticipantMeta(winner) || "参赛选手")}</p>
          <span class="winner-status-large"><i data-lucide="badge-check"></i>已中奖</span>
          <div>
            <button class="continue-button" type="button" data-action="continue">
              继续下一轮
            </button>
          </div>
        </div>
      </div>
    `;
  }

  function renderExhaustedView() {
    return `
      <div class="stage-view exhausted-view">
        <p class="stage-kicker">ROUND COMPLETE</p>
        <h2 class="stage-title" id="stageTitle">本轮名单已全部抽完</h2>
        <p class="stage-subtitle">当前参与名单中的每位选手均已中奖，可重新导入下一批参与名单。</p>
        <div class="draw-medallion" aria-hidden="true"><i data-lucide="check-check"></i></div>
        <button class="continue-button" type="button" data-action="import">重新导入名单</button>
      </div>
    `;
  }

  async function startDraw() {
    if (state.mode !== "ready") return;
    const eligible = getEligibleParticipants();
    if (!eligible.length) {
      state.mode = "exhausted";
      renderChrome();
      renderStage();
      return;
    }

    const eligibleSnapshot = [...eligible];
    const round = state.winners.length + 1;
    state.mode = "drawing";
    renderChrome();
    renderStage();

    const rollingName = document.getElementById("rollingName");
    const duration = reduceMotion ? 350 : 3050;
    const startTime = performance.now();

    while (performance.now() - startTime < duration) {
      if (state.mode !== "drawing" || !rollingName?.isConnected) return;
      const progress = (performance.now() - startTime) / duration;
      const randomParticipant = eligibleSnapshot[secureRandomInt(eligibleSnapshot.length)];
      rollingName.textContent = randomParticipant.name;
      await sleep(progress < 0.68 ? 58 : progress < 0.88 ? 88 : 130);
    }

    const selected = eligibleSnapshot[secureRandomInt(eligibleSnapshot.length)];
    const winner = {
      ...selected,
      id: createId(),
      round,
      wonAt: new Date().toISOString()
    };

    state.winners.push(winner);
    state.mode = "winner";
    persistState();
    renderAll();
    showToast(`${winner.name} 已中奖`, "success", 3000);
    launchConfetti();
  }

  function continueRound() {
    if (state.mode !== "winner") return;
    if (!getEligibleParticipants().length) {
      state.mode = "exhausted";
      renderChrome();
      renderStage();
      return;
    }
    state.mode = "ready";
    renderChrome();
    renderStage();
  }

  async function clearWinners() {
    if (!state.winners.length || state.mode === "drawing") return;
    const accepted = await askConfirm(
      "清空中奖名单",
      "将清空当前全部中奖记录并重新开始第一轮，参与名单不会被删除。",
      "确认清空"
    );
    if (!accepted) return;

    state.winners = [];
    state.mode = "ready";
    persistState();
    renderAll();
    showToast("中奖名单已清空，已开启新一轮。", "success");
  }

  async function clearParticipants() {
    if (!state.participants.length || state.mode === "drawing") return;
    const accepted = await askConfirm(
      "清空全部名单",
      "将清空参与名单、全部中奖状态和轮次记录。清空后可重新导入名单开始下一轮抽取。",
      "确认清空"
    );
    if (!accepted) return;

    state.participants = [];
    state.winners = [];
    state.dataSource = "empty";
    state.mode = "empty";
    persistState();
    renderAll();
    showToast("参与名单与中奖状态已清空。", "success");
  }

  function getEligibleParticipants() {
    const winnerKeys = new Set(state.winners.map((winner) => winner.key));
    return state.participants.filter((participant) => !winnerKeys.has(participant.key));
  }

  function openFilePicker() {
    if (state.mode === "drawing") {
      showToast("抽奖进行中，请等待本轮结果。", "error");
      return;
    }
    elements.fileInput.click();
  }

  async function importFile(file) {
    if (state.mode === "drawing") {
      showToast("抽奖进行中，暂时不能导入新名单。", "error");
      return;
    }
    if (!file) return;
    if (!/\.(xlsx|xls|csv)$/i.test(file.name)) {
      showToast("请选择 .xlsx、.xls 或 .csv 格式的名单文件。", "error");
      return;
    }
    if (file.size > MAX_FILE_SIZE) {
      showToast("文件超过 12 MB，请精简名单后重试。", "error");
      return;
    }
    if (!window.XLSX) {
      showToast("Excel 解析组件未加载，请刷新页面重试。", "error");
      return;
    }

    elements.importButton.disabled = true;
    try {
      const buffer = await file.arrayBuffer();
      const workbook = window.XLSX.read(buffer, {
        type: "array",
        cellDates: false,
        raw: false
      });
      const participants = parseWorkbook(workbook);

      if (!participants.length) {
        throw new Error("NO_NAMES");
      }

      state.participants = participants.slice(0, MAX_PARTICIPANTS);
      state.winners = [];
      state.dataSource = "excel";
      state.mode = "ready";
      persistState();
      renderAll();
      showToast(
        `已导入 ${state.participants.length} 位参与者，中奖记录已同步清空。`,
        "success",
        4200
      );
    } catch (error) {
      if (error?.message === "NO_NAMES") {
        showToast("未识别到姓名列，请使用模板格式或确保表格中有“姓名”列。", "error", 5200);
      } else {
        showToast("名单读取失败，请确认文件未加密且表格内容完整。", "error", 4800);
      }
    } finally {
      elements.importButton.disabled = false;
    }
  }

  function openQuestionFilePicker() {
    if (state.mode === "drawing") {
      showToast("抽奖进行中，请等待本轮结果。", "error");
      return;
    }
    elements.questionFileInput.click();
  }

  async function importQuestionFile(file) {
    if (!file) return;
    if (!/\.(xlsx|xls|csv)$/i.test(file.name)) {
      showToast("请选择 .xlsx、.xls 或 .csv 格式的题库文件。", "error");
      return;
    }
    if (file.size > MAX_QUESTION_FILE_SIZE) {
      showToast("题库文件超过 8 MB，请精简后重试。", "error");
      return;
    }
    if (!window.XLSX) {
      showToast("Excel 解析组件未加载，请刷新页面重试。", "error");
      return;
    }

    try {
      const buffer = await file.arrayBuffer();
      const workbook = window.XLSX.read(buffer, {
        type: "array",
        cellDates: false,
        raw: false
      });
      const questions = parseQuestionWorkbook(workbook);
      state.questions = questions.slice(0, MAX_QUESTIONS);
      state.questionIndex = 0;
      state.revealAnswer = false;
      state.centerView = "questions";
      persistState();
      renderAll();
      showToast(`题库导入成功，共 ${state.questions.length} 题。`, "success", 3600);
    } catch (error) {
      showToast(error?.message || "题库读取失败，请检查文件格式。", "error", 6500);
    }
  }

  function parseQuestionWorkbook(workbook) {
    const sheetNames = workbook.SheetNames || [];
    let foundQuestionHeader = false;
    let validationError = null;

    for (const sheetName of sheetNames) {
      const sheet = workbook.Sheets[sheetName];
      if (!sheet) continue;
      const rows = window.XLSX.utils.sheet_to_json(sheet, {
        header: 1,
        defval: "",
        raw: false,
        blankrows: false
      });
      const mapping = findQuestionHeaderRow(rows);
      if (!mapping) continue;
      foundQuestionHeader = true;
      try {
        return extractQuestions(rows, mapping, sheetName);
      } catch (error) {
        validationError = error;
      }
    }

    if (!foundQuestionHeader) {
      throw new Error("题库表头不符合要求：必须包含“题目”“正确答案”和至少“选项A”“选项B”列。");
    }
    throw validationError || new Error("题库中没有可用题目。");
  }

  function findQuestionHeaderRow(rows) {
    const scanLimit = Math.min(rows.length, 20);
    for (let rowIndex = 0; rowIndex < scanLimit; rowIndex += 1) {
      const row = Array.isArray(rows[rowIndex]) ? rows[rowIndex] : [];
      const mapping = {
        rowIndex,
        number: null,
        prompt: null,
        answer: null,
        options: {}
      };

      row.forEach((cell, columnIndex) => {
        const normalized = normalizeHeader(cell);
        if (!normalized) return;
        for (const field of ["number", "prompt", "answer"]) {
          if (mapping[field] !== null) continue;
          if (QUESTION_HEADER_ALIASES[field].some((alias) => normalized === normalizeHeader(alias))) {
            mapping[field] = columnIndex;
          }
        }
        const optionMatch = normalized.match(/^(?:选项|option)([a-f])$/);
        if (optionMatch) {
          mapping.options[optionMatch[1].toUpperCase()] = columnIndex;
        }
      });

      if (mapping.prompt !== null && mapping.answer !== null) {
        return mapping;
      }
    }
    return null;
  }

  function extractQuestions(rows, mapping, sheetName) {
    const optionLetters = Object.keys(mapping.options).sort();
    if (optionLetters.length < 2) {
      throw new Error("题库至少需要“选项A”和“选项B”两列。");
    }

    const expectedLetters = Array.from(
      { length: optionLetters.length },
      (_, index) => String.fromCharCode(65 + index)
    );
    if (optionLetters.join("") !== expectedLetters.join("")) {
      throw new Error("题库选项列必须从“选项A”开始连续排列，不能跳号。");
    }

    const questions = [];
    const seenPrompts = new Set();
    const seenNumbers = new Set();

    for (let rowIndex = mapping.rowIndex + 1; rowIndex < rows.length; rowIndex += 1) {
      const row = Array.isArray(rows[rowIndex]) ? rows[rowIndex] : [];
      const prompt = cleanCell(row[mapping.prompt]);
      const rowNumber = rowIndex + 1;
      if (!prompt) {
        const hasContent = Object.values(mapping.options)
          .concat(mapping.number === null ? [] : [mapping.number])
          .concat(mapping.answer === null ? [] : [mapping.answer])
          .some((columnIndex) => cleanCell(row[columnIndex]));
        if (hasContent) {
          throw new Error(`工作表“${sheetName}”第 ${rowNumber} 行缺少题目内容。`);
        }
        continue;
      }

      if (questions.length >= MAX_QUESTIONS) {
        throw new Error(`题库不能超过 ${MAX_QUESTIONS} 题，请拆分后重新导入。`);
      }

      const normalizedPrompt = prompt.toLocaleLowerCase("zh-CN").replace(/\s+/g, "");
      if (seenPrompts.has(normalizedPrompt)) {
        throw new Error(`工作表“${sheetName}”第 ${rowNumber} 行题目重复。`);
      }

      const number = mapping.number === null ? "" : cleanCell(row[mapping.number]);
      if (number && seenNumbers.has(number)) {
        throw new Error(`工作表“${sheetName}”第 ${rowNumber} 行题号重复：${number}。`);
      }

      const options = optionLetters.map((letter) => {
        const text = cleanCell(row[mapping.options[letter]]);
        if (!text) {
          throw new Error(`工作表“${sheetName}”第 ${rowNumber} 行选项${letter}为空。`);
        }
        return { letter, text };
      });

      const answer = cleanCell(row[mapping.answer]).toUpperCase();
      if (!optionLetters.includes(answer)) {
        throw new Error(
          `工作表“${sheetName}”第 ${rowNumber} 行正确答案必须填写 ${optionLetters[0]}—${optionLetters[optionLetters.length - 1]} 中的一个字母。`
        );
      }

      seenPrompts.add(normalizedPrompt);
      if (number) seenNumbers.add(number);
      questions.push({
        id: createId(),
        number,
        prompt,
        options,
        answer
      });
    }

    if (!questions.length) {
      throw new Error("工作表中没有可导入的题目。");
    }
    return questions;
  }

  function downloadQuestionTemplate() {
    if (!window.XLSX) {
      showToast("Excel 组件未加载，请刷新页面重试。", "error");
      return;
    }
    const worksheet = window.XLSX.utils.aoa_to_sheet([
      ["题号", "题目", "选项A", "选项B", "选项C", "选项D", "正确答案"],
      [1, "我国的国家宪法日是哪一天？", "10月1日", "12月4日", "11月8日", "9月30日", "B"],
      [2, "《中华人民共和国民法典》自哪一年起施行？", "2018年", "2019年", "2020年", "2021年", "D"]
    ]);
    worksheet["!cols"] = [
      { wch: 8 },
      { wch: 34 },
      { wch: 18 },
      { wch: 18 },
      { wch: 18 },
      { wch: 18 },
      { wch: 12 }
    ];
    const workbook = window.XLSX.utils.book_new();
    window.XLSX.utils.book_append_sheet(workbook, worksheet, "题库");
    window.XLSX.writeFile(workbook, "辩论赛抽奖题库模板.xlsx");
    showToast("题库模板已下载。", "success");
  }

  function parseWorkbook(workbook) {
    const sheetNames = workbook.SheetNames || [];
    let bestResult = [];

    for (const sheetName of sheetNames) {
      const sheet = workbook.Sheets[sheetName];
      if (!sheet) continue;
      const rows = window.XLSX.utils.sheet_to_json(sheet, {
        header: 1,
        defval: "",
        raw: false,
        blankrows: false
      });
      const result = extractParticipants(rows);
      if (result.length > bestResult.length) bestResult = result;
      if (bestResult.length) break;
    }

    return bestResult;
  }

  function extractParticipants(rows) {
    if (!Array.isArray(rows) || !rows.length) return [];
    const headerMatch = findHeaderRow(rows);
    const participants = [];
    const seen = new Set();
    const seenNames = new Set();
    const startRow = headerMatch ? headerMatch.rowIndex + 1 : 0;
    const mapping = headerMatch || { name: 0, number: null, unit: null };

    for (let rowIndex = startRow; rowIndex < rows.length; rowIndex += 1) {
      const row = Array.isArray(rows[rowIndex]) ? rows[rowIndex] : [];
      const name = cleanCell(row[mapping.name]);
      if (!name || isHeaderWord(name)) continue;
      if (/^[\d\s.,，-]+$/.test(name)) continue;

      const number = mapping.number !== null ? cleanCell(row[mapping.number]) : "";
      const unit = mapping.unit !== null ? cleanCell(row[mapping.unit]) : "";
      const key = makeParticipantKey(name, number, unit);
      const nameKey = name.toLocaleLowerCase("zh-CN");

      if (seen.has(key)) continue;
      if (!number && !unit && seenNames.has(nameKey)) continue;

      seen.add(key);
      seenNames.add(nameKey);
      participants.push({
        id: createId(),
        name,
        number,
        unit,
        key
      });

      if (participants.length >= MAX_PARTICIPANTS) break;
    }

    return participants;
  }

  function findHeaderRow(rows) {
    const scanLimit = Math.min(rows.length, 20);
    for (let rowIndex = 0; rowIndex < scanLimit; rowIndex += 1) {
      const row = Array.isArray(rows[rowIndex]) ? rows[rowIndex] : [];
      const mapping = { name: null, number: null, unit: null };

      row.forEach((cell, columnIndex) => {
        const normalized = normalizeHeader(cell);
        if (!normalized) return;
        for (const field of ["name", "number", "unit"]) {
          if (mapping[field] !== null) continue;
          if (HEADER_ALIASES[field].some((alias) => normalized === normalizeHeader(alias))) {
            mapping[field] = columnIndex;
          }
        }
      });

      if (mapping.name !== null) {
        return { rowIndex, ...mapping };
      }
    }
    return null;
  }

  function normalizeHeader(value) {
    return cleanCell(value)
      .toLocaleLowerCase("zh-CN")
      .replace(/[\s_\-/\\:：()（）【】[\]<>《》]/g, "");
  }

  function isHeaderWord(value) {
    const normalized = normalizeHeader(value);
    return Object.values(HEADER_ALIASES)
      .flat()
      .some((alias) => normalizeHeader(alias) === normalized);
  }

  function downloadTemplate() {
    if (!window.XLSX) {
      showToast("Excel 组件未加载，请刷新页面重试。", "error");
      return;
    }
    const worksheet = window.XLSX.utils.aoa_to_sheet([
      ["序号", "姓名", "学号", "班级/单位"],
      [1, "张晨", "20260101", "法学2401班"],
      [2, "李想", "20260102", "法学2401班"],
      [3, "王雨桐", "20260103", "法学2402班"]
    ]);
    worksheet["!cols"] = [{ wch: 8 }, { wch: 14 }, { wch: 18 }, { wch: 22 }];
    const workbook = window.XLSX.utils.book_new();
    window.XLSX.utils.book_append_sheet(workbook, worksheet, "参与名单");
    window.XLSX.writeFile(workbook, "辩论赛抽奖名单模板.xlsx");
    showToast("Excel 模板已下载。", "success");
  }

  function exportWinners() {
    if (!state.winners.length) {
      showToast("当前还没有中奖记录。", "error");
      return;
    }
    if (!window.XLSX) {
      showToast("Excel 组件未加载，请刷新页面重试。", "error");
      return;
    }

    const header = ["序号", "轮次", "姓名", "学号", "班级/单位", "中奖时间"];
    const rows = state.winners.map((winner, index) => [
      index + 1,
      winner.round,
      winner.name,
      winner.number,
      winner.unit,
      formatExportDate(winner.wonAt)
    ]);
    const worksheet = window.XLSX.utils.aoa_to_sheet([header, ...rows]);
    worksheet["!cols"] = [
      { wch: 8 },
      { wch: 8 },
      { wch: 14 },
      { wch: 18 },
      { wch: 22 },
      { wch: 22 }
    ];
    const workbook = window.XLSX.utils.book_new();
    window.XLSX.utils.book_append_sheet(workbook, worksheet, "中奖名单");
    window.XLSX.writeFile(workbook, `辩论赛中奖名单_${formatFileDate(new Date())}.xlsx`);
    showToast("中奖名单已导出。", "success");
  }

  function handleDragEnter(event) {
    if (!hasFiles(event)) return;
    event.preventDefault();
    dragDepth += 1;
    if (state.mode !== "drawing") {
      elements.dropOverlay.classList.add("is-visible");
      elements.dropOverlay.setAttribute("aria-hidden", "false");
    }
  }

  function handleDragOver(event) {
    if (!hasFiles(event)) return;
    event.preventDefault();
    if (event.dataTransfer) event.dataTransfer.dropEffect = "copy";
  }

  function handleDragLeave(event) {
    if (!hasFiles(event)) return;
    dragDepth = Math.max(0, dragDepth - 1);
    if (dragDepth === 0) hideDropOverlay();
  }

  function handleDrop(event) {
    if (!hasFiles(event)) return;
    event.preventDefault();
    dragDepth = 0;
    hideDropOverlay();
    const [file] = event.dataTransfer.files;
    if (file) importFile(file);
  }

  function hasFiles(event) {
    return Boolean(event.dataTransfer && [...event.dataTransfer.types].includes("Files"));
  }

  function hideDropOverlay() {
    elements.dropOverlay.classList.remove("is-visible");
    elements.dropOverlay.setAttribute("aria-hidden", "true");
  }

  function askConfirm(title, message, acceptLabel) {
    elements.confirmTitle.textContent = title;
    elements.confirmMessage.textContent = message;
    elements.confirmAccept.textContent = acceptLabel;
    refreshIcons(elements.confirmDialog);

    return new Promise((resolve) => {
      confirmHandler = resolve;
      if (typeof elements.confirmDialog.showModal === "function") {
        elements.confirmDialog.showModal();
      } else {
        resolve(window.confirm(message));
      }
    });
  }

  function closeConfirm(accepted) {
    if (elements.confirmDialog.open) elements.confirmDialog.close();
    if (confirmHandler) {
      confirmHandler(accepted);
      confirmHandler = null;
    }
  }

  function handleGlobalKeydown(event) {
    if (event.key !== "Escape") return;
    if (elements.dropOverlay.classList.contains("is-visible")) hideDropOverlay();
  }

  async function toggleFullscreen() {
    try {
      if (!document.fullscreenElement) {
        await document.documentElement.requestFullscreen();
      } else {
        await document.exitFullscreen();
      }
    } catch {
      showToast("当前浏览器未允许进入全屏，可使用 F11。", "error");
    }
  }

  function updateFullscreenButton() {
    const isFullscreen = Boolean(document.fullscreenElement);
    elements.fullscreenButton.innerHTML = `<i data-lucide="${isFullscreen ? "minimize-2" : "maximize-2"}"></i>`;
    elements.fullscreenButton.setAttribute("aria-label", isFullscreen ? "退出全屏" : "进入全屏");
    elements.fullscreenButton.title = isFullscreen ? "退出全屏" : "全屏显示";
    refreshIcons(elements.fullscreenButton);
  }

  function startClock() {
    const update = () => {
      const now = new Date();
      elements.clockDate.textContent = new Intl.DateTimeFormat("zh-CN", {
        year: "numeric",
        month: "2-digit",
        day: "2-digit",
        weekday: "short"
      }).format(now).replace(/\//g, ".");
      elements.clockTime.textContent = now.toLocaleTimeString("zh-CN", {
        hour12: false,
        hour: "2-digit",
        minute: "2-digit"
      });
    };
    update();
    window.setInterval(update, 1000);
  }

  function showToast(message, tone = "info", duration = 3000) {
    window.clearTimeout(toastTimer);
    const toast = document.createElement("div");
    const icon = tone === "error" ? "circle-alert" : tone === "success" ? "circle-check" : "info";
    toast.className = `toast ${tone === "error" ? "is-error" : tone === "success" ? "is-success" : ""}`;
    toast.innerHTML = `
      <span class="toast-icon"><i data-lucide="${icon}"></i></span>
      <span>${escapeHtml(message)}</span>
    `;
    elements.toastRegion.replaceChildren(toast);
    refreshIcons(toast);

    toastTimer = window.setTimeout(() => {
      toast.classList.add("is-leaving");
      window.setTimeout(() => toast.remove(), 220);
    }, duration);
  }

  function launchConfetti() {
    const canvas = elements.confettiCanvas;
    const context = canvas.getContext("2d");
    if (!context || reduceMotion) return;

    const dpr = Math.min(window.devicePixelRatio || 1, 2);
    const width = window.innerWidth;
    const height = window.innerHeight;
    canvas.width = width * dpr;
    canvas.height = height * dpr;
    context.setTransform(dpr, 0, 0, dpr, 0, 0);

    const colors = ["#f4dda2", "#e8c979", "#8ee6f7", "#fff8e8", "#ff9f78"];
    const particles = Array.from({ length: 150 }, () => {
      const angle = -Math.PI / 2 + (Math.random() - 0.5) * 1.9;
      const speed = 4 + Math.random() * 8;
      return {
        x: width * (0.35 + Math.random() * 0.3),
        y: height * (0.28 + Math.random() * 0.18),
        vx: Math.cos(angle) * speed,
        vy: Math.sin(angle) * speed,
        size: 4 + Math.random() * 7,
        rotation: Math.random() * Math.PI,
        rotationSpeed: (Math.random() - 0.5) * 0.23,
        color: colors[Math.floor(Math.random() * colors.length)],
        life: 0.7 + Math.random() * 0.3
      };
    });

    const start = performance.now();
    window.cancelAnimationFrame(confettiFrame);

    const frame = (now) => {
      const elapsed = now - start;
      context.clearRect(0, 0, width, height);

      particles.forEach((particle) => {
        particle.vy += 0.15;
        particle.vx *= 0.992;
        particle.x += particle.vx;
        particle.y += particle.vy;
        particle.rotation += particle.rotationSpeed;

        context.save();
        context.globalAlpha = Math.max(0, 1 - elapsed / 3300) * particle.life;
        context.translate(particle.x, particle.y);
        context.rotate(particle.rotation);
        context.fillStyle = particle.color;
        context.fillRect(-particle.size / 2, -particle.size / 4, particle.size, particle.size / 2);
        context.restore();
      });

      if (elapsed < 3400) {
        confettiFrame = window.requestAnimationFrame(frame);
      } else {
        context.clearRect(0, 0, width, height);
      }
    };

    confettiFrame = window.requestAnimationFrame(frame);
  }

  function scheduleListRender() {
    window.clearTimeout(resizeTimer);
    resizeTimer = window.setTimeout(() => {
      renderParticipantList();
      renderWinnerList();
    }, 180);
  }

  function refreshIcons(root = document) {
    if (window.lucide?.createIcons) {
      window.lucide.createIcons({
        root,
        attrs: {
          "aria-hidden": "true",
          "stroke-width": 1.8
        }
      });
    }
  }

  function makeParticipantKey(name, number, unit) {
    return [cleanCell(name), cleanCell(number), cleanCell(unit)]
      .map((value) => value.toLocaleLowerCase("zh-CN"))
      .join("|");
  }

  function cleanCell(value) {
    if (value === null || value === undefined) return "";
    return String(value)
      .replace(/\u00a0/g, " ")
      .replace(/\s+/g, " ")
      .trim();
  }

  function formatParticipantMeta(participant) {
    return [participant.unit, participant.number].filter(Boolean).join(" · ");
  }

  function formatWinnerMeta(winner) {
    return [winner.unit, `第${String(winner.round).padStart(2, "0")}轮`].filter(Boolean).join(" · ");
  }

  function formatWinnerTime(value) {
    const date = new Date(value);
    if (Number.isNaN(date.getTime())) return "";
    return date.toLocaleTimeString("zh-CN", {
      hour12: false,
      hour: "2-digit",
      minute: "2-digit"
    });
  }

  function formatExportDate(value) {
    const date = new Date(value);
    if (Number.isNaN(date.getTime())) return "";
    return date.toLocaleString("zh-CN", {
      year: "numeric",
      month: "2-digit",
      day: "2-digit",
      hour12: false,
      hour: "2-digit",
      minute: "2-digit",
      second: "2-digit"
    });
  }

  function formatFileDate(date) {
    return [
      date.getFullYear(),
      String(date.getMonth() + 1).padStart(2, "0"),
      String(date.getDate()).padStart(2, "0")
    ].join("");
  }

  function secureRandomInt(max) {
    if (max <= 0) return 0;
    if (!window.crypto?.getRandomValues) return Math.floor(Math.random() * max);
    const range = 0x100000000;
    const limit = range - (range % max);
    const buffer = new Uint32Array(1);
    do {
      window.crypto.getRandomValues(buffer);
    } while (buffer[0] >= limit);
    return buffer[0] % max;
  }

  function createId() {
    if (window.crypto?.randomUUID) return window.crypto.randomUUID();
    return `id-${Date.now()}-${Math.random().toString(16).slice(2)}`;
  }

  function sleep(milliseconds) {
    return new Promise((resolve) => window.setTimeout(resolve, milliseconds));
  }

  function escapeHtml(value) {
    return String(value ?? "")
      .replace(/&/g, "&amp;")
      .replace(/</g, "&lt;")
      .replace(/>/g, "&gt;")
      .replace(/"/g, "&quot;")
      .replace(/'/g, "&#039;");
  }

  function escapeAttr(value) {
    return escapeHtml(value).replace(/`/g, "&#096;");
  }

  init();
})();
