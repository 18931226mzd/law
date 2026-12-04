(() => {
  "use strict";

  const TOKEN_KEY = "debate-participant-token";
  const TEST_CODE_KEY = "debate-test-code-override";
  const state = {
    token: "", code: null, questions: [], total: 0, answers: {}, index: 0,
    endsAt: null, submitted: false, score: 0, winnerRound: null,
    allCorrect: false, eligible: false,
    phase: "loading", busy: false, timer: 0, statusTimer: 0, toastTimer: 0,
    overrideCode: null, logoLastTap: 0
  };
  const $ = (id) => document.getElementById(id);
  const app = $("app");
  const escapeHtml = (value) => String(value ?? "").replace(/[&<>"']/g, (char) => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;" }[char]));
  const codeText = (code) => String(code).padStart(4, "0");

  document.addEventListener("DOMContentLoaded", init);

  async function init() {
    state.token = getToken();
    state.overrideCode = readCodeOverride();
    bindCodeEditor();
    try {
      const client = DebateDB.getClient();
      if (!client) return renderConfigError();
      await enter();
      if (state.phase === "result") startStatusPolling();
    } catch (error) {
      const message = DebateDB.friendlyError(error);
      if (message === "答题尚未开始或已结束。") renderWaiting(message);
      else renderFatal(message);
    }
  }

  function getToken() {
    let token = localStorage.getItem(TOKEN_KEY);
    if (!token) {
      token = crypto.randomUUID ? crypto.randomUUID() : randomToken();
      localStorage.setItem(TOKEN_KEY, token);
    }
    return token;
  }

  function randomToken() {
    const bytes = crypto.getRandomValues(new Uint8Array(16));
    bytes[6] = (bytes[6] & 15) | 64;
    bytes[8] = (bytes[8] & 63) | 128;
    const hex = [...bytes].map((byte) => byte.toString(16).padStart(2, "0")).join("");
    return `${hex.slice(0, 8)}-${hex.slice(8, 12)}-${hex.slice(12, 16)}-${hex.slice(16, 20)}-${hex.slice(20)}`;
  }

  function readCodeOverride() {
    const value = localStorage.getItem(TEST_CODE_KEY);
    return /^\d{4}$/.test(value || "") ? Number(value) : null;
  }

  function bindCodeEditor() {
    const emblem = $("mobileEmblem");
    const overlay = $("codeEditor");
    const input = $("codeEditorInput");
    const activate = (event) => {
      event.preventDefault();
      const now = performance.now();
      if (now - state.logoLastTap <= 380) {
        state.logoLastTap = 0;
        openCodeEditor();
        return;
      }
      state.logoLastTap = now;
    };
    emblem.addEventListener("pointerup", activate);
    emblem.addEventListener("dblclick", (event) => {
      event.preventDefault();
      openCodeEditor();
    });
    $("codeEditorCancel").addEventListener("click", closeCodeEditor);
    overlay.addEventListener("click", (event) => {
      if (event.target === overlay) closeCodeEditor();
    });
    input.addEventListener("input", () => {
      input.value = input.value.replace(/\D/g, "").slice(0, 4);
    });
    $("codeEditorForm").addEventListener("submit", saveCodeOverride);
  }

  function openCodeEditor() {
    if (!$("codeEditor").hidden) return;
    const value = state.overrideCode ?? state.code;
    $("codeEditorInput").value = /^\d{4}$/.test(String(value || "")) ? codeText(value) : "";
    $("codeEditor").hidden = false;
    document.body.classList.add("is-code-editor-open");
    requestAnimationFrame(() => {
      $("codeEditorInput").focus();
      $("codeEditorInput").select();
    });
  }

  function closeCodeEditor() {
    $("codeEditor").hidden = true;
    document.body.classList.remove("is-code-editor-open");
  }

  async function saveCodeOverride(event) {
    event.preventDefault();
    const value = $("codeEditorInput").value;
    if (!/^\d{4}$/.test(value)) {
      $("codeEditorInput").focus();
      return;
    }
    state.overrideCode = Number(value);
    localStorage.setItem(TEST_CODE_KEY, value);
    closeCodeEditor();
    if (!state.code || ["loading", "waiting"].includes(state.phase)) return;
    const changed = await applyStoredCodeOverride(true);
    if (changed) rerenderCurrentPhase();
  }

  async function applyStoredCodeOverride(showError = false) {
    const override = readCodeOverride();
    if (override === null) return false;
    if (Number(state.code) === override) return true;
    if (!state.code) return false;
    try {
      const { data, error } = await DebateDB.getClient().rpc("debate_change_my_code", {
        p_token: state.token,
        p_new_code: override
      });
      if (error) throw error;
      state.code = Number(data?.code ?? override);
      state.overrideCode = override;
      return true;
    } catch (error) {
      if (showError) toast(DebateDB.friendlyError(error), true, 5000);
      return false;
    }
  }

  function rerenderCurrentPhase() {
    if (state.phase === "answering") renderQuestion();
    else if (state.phase === "result") renderResult();
    else if (state.phase === "ready") renderReady();
  }

  async function enter() {
    const client = DebateDB.getClient();
    const previous = await client.rpc("debate_my_status", { p_token: state.token });
    if (!previous.error && previous.data) {
      applyStatus(previous.data);
      await applyStoredCodeOverride();
      if (state.submitted) return renderResult();
    }
    const { data, error } = await client.rpc("debate_join_activity", { p_token: state.token });
    if (error) throw error;
    state.code = data.code;
    state.endsAt = data.ends_at;
    state.submitted = data.submitted;
    await applyStoredCodeOverride();
    if (state.submitted) {
      const status = await client.rpc("debate_my_status", { p_token: state.token });
      if (!status.error) applyStatus(status.data);
      state.phase = "result";
      return renderResult();
    }
    const questionData = await client.rpc("debate_get_questions", { p_token: state.token });
    if (questionData.error) throw questionData.error;
    state.questions = questionData.data.questions || [];
    state.answers = {};
    state.index = 0;
    state.phase = "ready";
    setPill("答题进行中", true);
    renderReady();
    startTimer();
  }

  function applyStatus(data) {
    state.code = data.code;
    state.submitted = data.submitted;
    state.score = Number(data.score || 0);
    state.total = Number(data.total || 0);
    state.winnerRound = data.winner_round || null;
    state.allCorrect = data.all_correct === undefined
      ? state.total > 0 && state.submitted && state.score >= state.total
      : Boolean(data.all_correct);
    state.eligible = data.eligible === undefined
      ? state.allCorrect && !state.winnerRound
      : Boolean(data.eligible);
  }

  function renderReady() {
    setPill("答题进行中", true);
    app.innerHTML = `
      <section class="card hero">
        <div class="hero-icon">✓</div>
        <h2>你的参与编号</h2>
        <p>请截图保存或记下四位编号，抽奖以大屏显示的编号为准。</p>
        <div class="code-label">我的编号</div>
        <div class="participant-code">${codeText(state.code)}</div>
        <div class="code-tip">本编号仅用于本轮现场抽奖</div>
        <button class="primary-button" id="beginAnswerButton" type="button">进入答题 · ${state.questions.length} 道题</button>
      </section>`;
    $("beginAnswerButton").addEventListener("click", () => {
      state.phase = "answering";
      renderQuestion();
      startTimer();
    });
  }

  function renderQuestion() {
    const question = state.questions[state.index];
    if (!question) return submitAnswers();
    const selected = state.answers[question.id];
    app.innerHTML = `
      <div class="answer-header"><span>我的编号 <strong>${codeText(state.code)}</strong></span><span class="timer" id="timer">--:--</span></div>
      <div class="progress-track"><div class="progress-fill" style="width:${((state.index + 1) / state.questions.length) * 100}%"></div></div>
      <section class="card question-card">
        <div class="question-meta"><span>第 ${state.index + 1} / ${state.questions.length} 题</span><strong>请选择一个答案</strong></div>
        <h2 class="question-title">${escapeHtml(question.prompt)}</h2>
        <div class="options">${question.options.map((option) => `
          <button class="option ${selected === option.letter ? "is-selected" : ""}" type="button" data-letter="${escapeHtml(option.letter)}">
            <span class="option-letter">${escapeHtml(option.letter)}</span><span>${escapeHtml(option.text)}</span>
          </button>`).join("")}</div>
      </section>
      <div class="answer-actions">
        <button class="secondary-button" id="prevQuestionButton" type="button" ${state.index === 0 ? "disabled" : ""}>上一题</button>
        <button class="primary-button" id="nextQuestionButton" type="button">${state.index === state.questions.length - 1 ? "提交答案" : "下一题"}</button>
      </div>`;
    app.querySelectorAll("[data-letter]").forEach((button) => button.addEventListener("click", () => {
      state.answers[question.id] = button.dataset.letter;
      renderQuestion();
    }));
    $("prevQuestionButton").addEventListener("click", () => { if (state.index > 0) { state.index -= 1; renderQuestion(); } });
    $("nextQuestionButton").addEventListener("click", () => {
      if (!state.answers[question.id]) return toast("请先选择一个答案", true);
      if (state.index < state.questions.length - 1) { state.index += 1; renderQuestion(); }
      else submitAnswers();
    });
    updateTimer();
  }

  function startTimer() {
    clearInterval(state.timer);
    updateTimer();
    state.timer = setInterval(updateTimer, 1000);
  }

  function updateTimer() {
    const element = $("timer");
    if (!element || !state.endsAt) return;
    const seconds = Math.max(0, Math.ceil((new Date(state.endsAt) - Date.now()) / 1000));
    element.textContent = `${String(Math.floor(seconds / 60)).padStart(2, "0")}:${String(seconds % 60).padStart(2, "0")}`;
    element.classList.toggle("is-urgent", seconds <= 15);
    if (seconds <= 0) {
      clearInterval(state.timer);
      if (state.phase === "answering") {
        state.busy = false;
        toast("答题时间已结束", true);
        checkStatus();
      }
    }
  }

  async function submitAnswers() {
    if (state.busy) return;
    if (Object.keys(state.answers).length !== state.questions.length) return toast("请完成全部题目后再提交", true);
    state.busy = true;
    $("nextQuestionButton").disabled = true;
    $("nextQuestionButton").textContent = "提交中…";
    clearInterval(state.timer);
    try {
      const { data, error } = await DebateDB.getClient().rpc("debate_submit_answers", { p_token: state.token, p_answers: state.answers });
      if (error) throw error;
      state.code = data.code;
      state.score = Number(data.score || 0);
      state.total = Number(data.total || state.questions.length || 0);
      state.allCorrect = state.total > 0 && state.score >= state.total;
      state.eligible = state.allCorrect;
      state.submitted = true;
      state.phase = "result";
      renderResult();
      startStatusPolling();
    } catch (error) {
      toast(DebateDB.friendlyError(error), true, 5000);
      if (DebateDB.friendlyError(error).includes("结束") || DebateDB.friendlyError(error).includes("开始")) {
        state.phase = "result";
        checkStatus();
      } else {
        state.busy = false;
        state.phase = "answering";
        renderQuestion();
      }
    }
  }

  function renderResult() {
    clearInterval(state.timer);
    state.phase = "result";
    const win = Boolean(state.winnerRound);
    const total = Number(state.total || state.questions.length || 0);
    const allCorrect = state.allCorrect || (total > 0 && Number(state.score) >= total);
    const guaranteedEntry = Number(state.code) === 1226;
    const missed = !allCorrect && !guaranteedEntry;
    setPill(win ? "已中奖" : missed ? "未中奖" : "等待抽奖", win);
    const iconClass = win ? "win" : missed ? "miss" : "wait";
    const icon = win ? "★" : missed ? "✕" : "✓";
    const title = win ? "恭喜您，已中奖"
      : missed ? "很遗憾未全部答对，谢谢您的参与"
        : "答题提交成功";
    const message = win
      ? `你获得第 ${escapeHtml(String(state.winnerRound))} 轮幸运奖项，请以大屏显示的编号为准。`
      : missed
        ? `你答对 ${state.score} / ${total || "—"} 题，仅全部答对的参与者可参与抽奖。`
        : guaranteedEntry && !allCorrect
          ? "答案已提交，请保持此页面，中奖结果将自动更新。"
          : "答案已提交且全部答对，请保持此页面，中奖结果将自动更新。";
    const statusText = win ? "已中奖" : missed ? "未参与抽奖" : "等待抽奖";
    app.innerHTML = `
      <section class="card result-card ${win ? "is-win" : missed ? "is-miss" : ""}">
        <div class="result-icon ${iconClass}">${icon}</div>
        <h2 class="${missed ? "is-long" : ""}">${title}</h2>
        <p>${message}</p>
        <div class="result-code">${codeText(state.code)}</div>
        <div class="score-row"><div><span>答对题数</span><strong>${state.score} / ${total || "—"}</strong></div><div><span>中奖状态</span><strong>${statusText}</strong></div></div>
        <button class="secondary-button" id="refreshStatusButton" type="button">刷新中奖结果</button>
        <p class="status-note">请勿清除浏览器数据或更换手机，否则无法查询本机参与记录。</p>
      </section>`;
    $("refreshStatusButton").addEventListener("click", checkStatus);
  }

  async function checkStatus() {
    if (state.busy) return;
    state.busy = true;
    try {
      const { data, error } = await DebateDB.getClient().rpc("debate_my_status", { p_token: state.token });
      if (error) throw error;
      const changed = Number(data.code) !== Number(state.code) || data.submitted !== state.submitted || Number(data.score) !== state.score || (data.winner_round || null) !== state.winnerRound;
      applyStatus(data);
      if (data.submitted) {
        if (changed || state.phase !== "result") renderResult();
        if (state.phase === "result") startStatusPolling();
      } else {
        state.busy = false;
        await enter();
      }
    } catch (error) {
      toast(DebateDB.friendlyError(error), true);
    } finally {
      state.busy = false;
    }
  }

  function startStatusPolling() {
    clearInterval(state.statusTimer);
    state.statusTimer = setInterval(() => { if (!document.hidden) checkStatus(); }, 4000);
  }

  function renderWaiting(message = "现场答题尚未开始，请稍候再刷新。") {
    setPill("等待开始", false);
    app.innerHTML = `
      <section class="card hero">
        <div class="hero-icon">◷</div><h2>答题尚未开始</h2>
        <p>${escapeHtml(message)}<br>请保持此页面，主持人开始后点击下方按钮进入。</p>
        <button class="primary-button" id="retryButton" type="button">重新进入</button>
      </section>`;
    $("retryButton").addEventListener("click", () => { state.busy = false; enter().catch((error) => renderWaiting(DebateDB.friendlyError(error))); });
  }

  function renderFatal(message) {
    setPill("连接异常", false);
    app.innerHTML = `
      <section class="card hero"><div class="hero-icon">!</div><h2>暂时无法进入</h2><p>${escapeHtml(message)}</p>
      <button class="primary-button" id="retryButton" type="button">重试</button></section>`;
    $("retryButton").addEventListener("click", () => location.reload());
  }

  function renderConfigError() {
    setPill("未配置", false);
    app.innerHTML = `<section class="card hero"><div class="hero-icon">!</div><h2>活动尚未配置</h2><p>请联系现场工作人员检查网站 Supabase 配置。</p></section>`;
  }

  function setPill(text, live) {
    $("livePill").textContent = text;
    $("livePill").classList.toggle("is-live", live);
  }

  function toast(message, error = false) {
    clearTimeout(state.toastTimer);
    $("toast").textContent = message;
    $("toast").className = `toast show${error ? " error" : ""}`;
    state.toastTimer = setTimeout(() => { $("toast").className = "toast"; }, 3500);
  }
})();
