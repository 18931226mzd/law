(() => {
  "use strict";

  const state = {
    snapshot: null,
    session: null,
    loading: false,
    drawing: false,
    winner: null,
    settingsDirty: false,
    renderKey: "",
    pollTimer: 0,
    clockTimer: 0,
    confirmHandler: null,
    toastTimer: 0,
    dragDepth: 0
  };
  const $ = (id) => document.getElementById(id);
  const escapeHtml = (value) => String(value ?? "").replace(/[&<>"']/g, (char) => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;" }[char]));
  const codeText = (code) => String(code).padStart(4, "0");
  const letters = ["A", "B", "C", "D", "E", "F"];
  const reduceMotion = matchMedia("(prefers-reduced-motion: reduce)").matches;

  document.addEventListener("DOMContentLoaded", init);

  async function init() {
    if (matchMedia("(max-width: 767px)").matches) {
      location.replace("mobile.html");
      return;
    }
    cache();
    bind();
    startClock();
    const config = DebateDB.readConfig();
    $("supabaseUrlInput").value = config.supabaseUrl;
    $("supabaseKeyInput").value = config.supabaseAnonKey;
    const client = DebateDB.getClient();
    if (!client) {
      openAuth();
      setConnection("待配置 Supabase", true);
      render();
      return;
    }
    const { data } = await client.auth.getSession();
    state.session = data.session;
    if (!state.session) {
      setConnection("等待管理员登录");
      openAuth();
    }
    await refresh();
    state.pollTimer = setInterval(refresh, 3000);
  }

  function cache() {
    ["eventTitle", "eventStatus", "eventPhase", "clockDate", "clockTime", "fullscreenButton", "participantCount", "answerProgress", "participantScroll", "participantTrack", "settingsButton", "importButton", "roundNumber", "startActivityButton", "finishActivityButton", "resetActivityButton", "stageBody", "eligibleCount", "winnerCount", "winnerPanelCount", "timeLimitLabel", "winnerScroll", "winnerTrack", "exportButton", "clearWinnersButton", "connectionStatus", "settingsDialog", "settingsForm", "questionCountInput", "timeLimitInput", "questionEditors", "importQuestionsButton", "questionTemplateButton", "authDialog", "configFields", "supabaseUrlInput", "supabaseKeyInput", "loginForm", "adminEmailInput", "adminPasswordInput", "authError", "clearConfigButton", "confirmDialog", "confirmTitle", "confirmMessage", "confirmCancel", "confirmAccept", "fileInput", "questionFileInput", "dropOverlay", "toastRegion", "confettiCanvas"].forEach((id) => { $(id)._ref = true; });
  }

  function bind() {
    $("fullscreenButton").addEventListener("click", toggleFullscreen);
    document.addEventListener("fullscreenchange", updateFullscreenButton);
    $("settingsButton").addEventListener("click", openSettings);
    $("importQuestionsButton").addEventListener("click", () => $("questionFileInput").click());
    $("questionTemplateButton").addEventListener("click", downloadQuestionTemplate);
    $("questionCountInput").addEventListener("change", rebuildEditors);
    $("settingsForm").addEventListener("submit", saveSettings);
    $("loginForm").addEventListener("submit", login);
    $("clearConfigButton").addEventListener("click", () => { DebateDB.clearConfig(); location.reload(); });
    $("startActivityButton").addEventListener("click", startActivity);
    $("finishActivityButton").addEventListener("click", finishActivity);
    $("resetActivityButton").addEventListener("click", resetActivity);
    $("clearWinnersButton").addEventListener("click", clearWinners);
    $("exportButton").addEventListener("click", exportWinners);
    $("questionFileInput").addEventListener("change", (event) => { const file = event.target.files[0]; if (file) importQuestions(file); event.target.value = ""; });
    document.querySelectorAll("[data-close]").forEach((button) => button.addEventListener("click", () => $(button.dataset.close).close()));
    $("confirmCancel").addEventListener("click", () => closeConfirm(false));
    $("confirmAccept").addEventListener("click", () => closeConfirm(true));
    $("confirmDialog").addEventListener("cancel", (event) => { event.preventDefault(); closeConfirm(false); });
    $("stageBody").addEventListener("click", handleStageAction);
    document.addEventListener("visibilitychange", () => { if (!document.hidden) refresh(); });
    window.addEventListener("focus", refresh);
  }

  async function login(event) {
    event.preventDefault();
    const config = { supabaseUrl: $("supabaseUrlInput").value.trim(), supabaseAnonKey: $("supabaseKeyInput").value.trim() };
    if (!/^https:\/\//.test(config.supabaseUrl) || !config.supabaseAnonKey) {
      $("authError").textContent = "请填写有效的 Supabase Project URL 和 anon public key。";
      return;
    }
    DebateDB.clearConfig();
    DebateDB.saveConfig(config);
    const client = DebateDB.getClient();
    $("authError").textContent = "";
    try {
      const { data, error } = await client.auth.signInWithPassword({ email: $("adminEmailInput").value.trim(), password: $("adminPasswordInput").value });
      if (error) throw error;
      state.session = data.session;
      $("authDialog").close();
      await refresh();
      if (!state.pollTimer) state.pollTimer = setInterval(refresh, 3000);
      toast("管理员登录成功", "success");
    } catch (error) {
      $("authError").textContent = DebateDB.friendlyError(error);
    }
  }

  async function refresh() {
    if (state.loading || !state.session || state.drawing || !DebateDB.getClient()) return;
    state.loading = true;
    try {
      const client = DebateDB.getClient();
      const { data, error } = await client.rpc("debate_admin_snapshot");
      if (error) {
        if (error.message === "ADMIN_REQUIRED") {
          toast("当前账号不是管理员，请使用授权账号登录", "error");
          await client.auth.signOut();
          state.session = null;
          openAuth();
        }
        throw error;
      }
      state.snapshot = data;
      setConnection("云端数据已同步");
      render();
    } catch (error) {
      setConnection("同步失败：" + DebateDB.friendlyError(error), true);
    } finally {
      state.loading = false;
    }
  }

  function eventData() {
    return state.snapshot?.event || { title: "辩论赛互动大屏", status: "draft", question_count: 3, time_limit: 120 };
  }
  function participants() { return state.snapshot?.participants || []; }
  function questions() { return state.snapshot?.questions || []; }
  function submitted() { return participants().filter((item) => item.submitted_at); }
  function winners() { return participants().filter((item) => item.winner_round).sort((a, b) => b.winner_round - a.winner_round); }
  function eligible() { return participants().filter((item) => item.submitted_at && !item.winner_round); }

  function render() {
    const event = eventData();
    const list = participants();
    const winnerList = winners();
    const answered = submitted();
    $("eventTitle").textContent = event.title || "辩论赛互动大屏";
    $("eventStatus").textContent = state.session ? "现场大屏" : "管理员未登录";
    $("eventPhase").textContent = { draft: "活动设置", live: "答题进行中", ended: "答题已结束" }[event.status] || "准备活动";
    $("participantCount").textContent = list.length;
    $("answerProgress").textContent = `已答 ${answered.length} / ${list.length}`;
    $("eligibleCount").textContent = eligible().length;
    $("winnerCount").textContent = winnerList.length;
    $("winnerPanelCount").textContent = winnerList.length;
    $("timeLimitLabel").innerHTML = `${event.time_limit || 0}<small>秒</small>`;
    $("roundNumber").textContent = String(winnerList.length + 1).padStart(2, "0");
    $("startActivityButton").hidden = event.status !== "draft";
    $("finishActivityButton").hidden = event.status !== "live";
    $("resetActivityButton").hidden = event.status === "draft";
    $("startActivityButton").disabled = !state.session || state.drawing;
    $("finishActivityButton").disabled = !state.session || state.drawing;
    $("resetActivityButton").disabled = !state.session || state.drawing;
    $("settingsButton").disabled = !state.session || event.status !== "draft" || state.drawing;
    $("clearWinnersButton").disabled = !state.session || !winnerList.length || state.drawing;
    $("exportButton").disabled = !winnerList.length || state.drawing;
    const key = JSON.stringify([event.status, list.length, answered.length, winnerList, state.winner?.id]);
    if (key !== state.renderKey) {
      state.renderKey = key;
      renderParticipantList();
      renderWinnerList();
      renderStage();
      window.lucide?.createIcons();
    }
  }

  function renderParticipantList() {
    const list = participants();
    $("participantTrack").innerHTML = list.length ? list.map((item) => `
      <div class="list-row">
        <span class="participant-code">${codeText(item.code)}</span>
        <div class="list-copy"><strong>${item.submitted_at ? "已完成答题" : "等待答题"}</strong><span>${item.submitted_at ? `答对 ${item.score} / ${questions().length} 题` : "手机扫码参与"}</span></div>
        <span class="row-tag ${item.winner_round ? "is-winner" : item.submitted_at ? "is-pending" : ""}">${item.winner_round ? "已中奖" : item.submitted_at ? "待抽奖" : "未提交"}</span>
      </div>`).join("") : `<div class="empty-list"><i data-lucide="users-round"></i><strong>等待参与者进入</strong><span>开始活动后扫码分配四位编号</span></div>`;
  }

  function renderWinnerList() {
    const list = winners();
    $("winnerTrack").innerHTML = list.length ? list.map((item) => `
      <div class="list-row winner-code-row"><span class="list-index">${String(item.winner_round).padStart(2, "0")}</span><div class="list-copy"><strong class="winner-code">${codeText(item.code)}</strong><span>第 ${item.winner_round} 轮幸运参与者</span></div><span class="row-tag">已中奖</span></div>`).join("") : `<div class="empty-list"><i data-lucide="trophy"></i><strong>等待揭晓幸运编号</strong><span>中奖名单将在这里循环播放</span></div>`;
  }

  function renderStage() {
    if (state.drawing) return;
    const event = eventData();
    if (event.status === "draft") {
      $("stageBody").innerHTML = `
        <div class="stage-view ready-view">
          <p class="stage-kicker">ACTIVITY SETUP</p><h2 class="stage-title">准备现场答题</h2>
          <p class="stage-subtitle">已配置 ${questions().length} / ${event.question_count} 道题 · 答题限时 ${event.time_limit} 秒</p>
          <div class="draw-medallion"><i data-lucide="settings-2"></i></div>
          <button class="continue-button" data-action="settings" type="button"><i data-lucide="settings-2"></i>配置题目与时间</button>
          <p class="stage-note">可先导入参与名单，开始活动后由手机扫码加入</p>
        </div>`;
    } else if (event.status === "live") {
      const left = Math.max(0, Math.ceil((new Date(event.ends_at) - Date.now()) / 1000));
      $("stageBody").innerHTML = `
        <div class="stage-view ready-view live-stage">
          <p class="stage-kicker">LIVE ANSWERING</p><h2 class="stage-title">手机扫码，参与答题</h2>
          <div class="qr-wrap"><div id="mobileQr"></div></div>
          <p class="stage-subtitle">打开手机相机扫码，获取四位随机编号</p>
          <div class="live-stats"><span><strong>${participants().length}</strong> 已参与</span><span><strong>${submitted().length}</strong> 已提交</span><span><strong id="liveCountdown">${left}</strong> 剩余秒数</span></div>
          ${state.winner ? `<div class="last-winner"><span>第 ${state.winner.winner_round} 轮中奖编号</span><strong>${codeText(state.winner.code)}</strong></div>` : ""}
          <button class="draw-button" data-action="draw" type="button" ${eligible().length ? "" : "disabled"}><i data-lucide="trophy"></i>抽取幸运编号</button>
        </div>`;
      drawQr();
    } else {
      $("stageBody").innerHTML = `
        <div class="stage-view ready-view">
          <p class="stage-kicker">ACTIVITY COMPLETE</p><h2 class="stage-title">答题已结束</h2>
          <p class="stage-subtitle">手机端可继续查看本人是否中奖</p>
          ${state.winner ? `<div class="winner-content"><span class="winner-crown"><i data-lucide="crown"></i></span><p class="stage-kicker">CONGRATULATIONS</p><p class="winner-name">${codeText(state.winner.code)}</p><span class="winner-status-large">第 ${state.winner.winner_round} 轮中奖编号</span></div>` : `<div class="draw-medallion"><i data-lucide="badge-check"></i></div>`}
          <button class="continue-button" data-action="status-help" type="button"><i data-lucide="smartphone"></i>手机查看中奖结果</button>
        </div>`;
    }
    window.lucide?.createIcons();
  }

  function drawQr() {
    const target = $("mobileQr");
    if (!target || !window.QRCode) return;
    const url = new URL("mobile.html", location.href);
    url.searchParams.set("event", "debate");
    target.innerHTML = "";
    new QRCode(target, { text: url.href, width: 172, height: 172, colorDark: "#071a32", colorLight: "#ffffff", correctLevel: QRCode.CorrectLevel.M });
  }

  async function handleStageAction(event) {
    const action = event.target.closest("[data-action]")?.dataset.action;
    if (!action) return;
    if (action === "settings") openSettings();
    if (action === "draw") drawWinner();
    if (action === "status-help") toast("参与者可在原手机答题页刷新查看中奖结果，无需重新扫码。", "info", 5000);
  }

  async function drawWinner() {
    if (state.drawing || !eligible().length) return;
    state.drawing = true;
    $("startActivityButton").disabled = true;
    $("finishActivityButton").disabled = true;
    $("resetActivityButton").disabled = true;
    $("settingsButton").disabled = true;
    $("clearWinnersButton").disabled = true;
    $("exportButton").disabled = true;
    const pool = eligible().map((item) => codeText(item.code));
    $("stageBody").innerHTML = `<div class="stage-view drawing-view"><p class="stage-kicker">DRAWING NOW</p><h2 class="stage-title">正在抽取幸运编号</h2><div class="rolling-window"><div class="rolling-name is-rolling" id="rollingName">----</div></div><p class="drawing-meta">从 ${pool.length} 位已答题且未中奖的参与者中抽取</p></div>`;
    try {
      const { data, error } = await DebateDB.getClient().rpc("debate_draw_winner");
      if (error) throw error;
      const selected = data;
      const rolling = $("rollingName");
      const duration = reduceMotion ? 300 : 3000;
      const start = performance.now();
      while (performance.now() - start < duration) {
        if (!rolling?.isConnected) break;
        rolling.textContent = pool[Math.floor(Math.random() * pool.length)];
        await new Promise((resolve) => setTimeout(resolve, 70));
      }
      state.winner = selected;
      state.drawing = false;
      await refresh();
      state.renderKey = "";
      render();
      launchConfetti();
      toast(`中奖编号：${codeText(selected.code)}`, "success");
    } catch (error) {
      state.drawing = false;
      toast(DebateDB.friendlyError(error), "error");
      state.renderKey = "";
      render();
    }
  }

  function openSettings() {
    if (!state.session) return openAuth();
    if (eventData().status !== "draft") return toast("活动开始或结束后不能修改设置", "error");
    const event = eventData();
    $("questionCountInput").value = String(event.question_count);
    $("timeLimitInput").value = String(event.time_limit);
    const source = questions().length ? questions() : defaultQuestions(event.question_count);
    state.settingsQuestions = Array.from({ length: event.question_count }, (_, index) => source[index] || defaultQuestions(1)[0]);
    rebuildEditors();
    $("settingsDialog").showModal();
  }

  function defaultQuestion(index) {
    return { prompt: "", options: letters.slice(0, 4).map((letter) => ({ letter, text: "" })), answer: "A" };
  }
  function defaultQuestions(count) { return Array.from({ length: count }, defaultQuestion); }

  function rebuildEditors() {
    const count = Number($("questionCountInput").value);
    if (!Array.isArray(state.settingsQuestions)) state.settingsQuestions = [];
    while (state.settingsQuestions.length < count) state.settingsQuestions.push(defaultQuestion());
    state.settingsQuestions = state.settingsQuestions.slice(0, count);
    $("questionEditors").innerHTML = state.settingsQuestions.map((question, index) => `
      <fieldset class="question-editor"><legend>第 ${index + 1} 题</legend>
        <label class="field-label">题目内容<input data-q="${index}" data-field="prompt" value="${escapeHtml(question.prompt || "")}" maxlength="300" required /></label>
        <div class="option-editor-grid">${question.options.map((option, optionIndex) => `<label><span>选项 ${option.letter}</span><input data-q="${index}" data-option="${optionIndex}" value="${escapeHtml(option.text || "")}" maxlength="160" required /></label>`).join("")}</div>
        <label class="field-label">正确答案<select data-q="${index}" data-field="answer">${question.options.map((option) => `<option value="${option.letter}" ${question.answer === option.letter ? "selected" : ""}>${option.letter}</option>`).join("")}</select></label>
      </fieldset>`).join("");
  }

  $("questionEditors").addEventListener("input", (event) => {
    const input = event.target;
    const index = Number(input.dataset.q);
    if (!Number.isInteger(index) || !state.settingsQuestions[index]) return;
    if (input.dataset.field === "prompt") state.settingsQuestions[index].prompt = input.value;
    if (input.dataset.field === "answer") state.settingsQuestions[index].answer = input.value;
    if (input.dataset.option !== undefined) state.settingsQuestions[index].options[Number(input.dataset.option)].text = input.value;
  });

  async function saveSettings(event) {
    event.preventDefault();
    const count = Number($("questionCountInput").value);
    const timeLimit = Number($("timeLimitInput").value);
    if (count < 1 || count > 3) return toast("题目数量必须为 1 至 3 道", "error");
    if (!Number.isInteger(timeLimit) || timeLimit < 1 || timeLimit > 180) return toast("答题时间必须为 1 至 180 秒", "error");
    for (const question of state.settingsQuestions) {
      if (!question.prompt.trim() || question.options.some((option) => !option.text.trim())) return toast("请完整填写每道题、所有选项和正确答案", "error");
    }
    try {
      const { error } = await DebateDB.getClient().rpc("debate_save_settings", { p_question_count: count, p_time_limit: timeLimit, p_questions: state.settingsQuestions });
      if (error) throw error;
      $("settingsDialog").close();
      await refresh();
      state.renderKey = "";
      render();
      toast("活动设置已保存", "success");
    } catch (error) { toast(DebateDB.friendlyError(error), "error"); }
  }

  async function importQuestions(file) {
    if (file.size > 8 * 1024 * 1024) return toast("题库文件不能超过 8 MB", "error");
    try {
      const workbook = XLSX.read(await file.arrayBuffer(), { type: "array", cellDates: false, raw: false });
      const rows = XLSX.utils.sheet_to_json(workbook.Sheets[workbook.SheetNames[0]], { header: 1, defval: "", raw: false });
      let headerIndex = -1;
      let mapping = {};
      for (let i = 0; i < Math.min(rows.length, 20); i += 1) {
        const normalized = rows[i].map((cell) => String(cell).trim());
        if (normalized.includes("题目") && normalized.includes("正确答案") && normalized.includes("选项A") && normalized.includes("选项B")) {
          headerIndex = i;
          mapping = { prompt: normalized.indexOf("题目"), answer: normalized.indexOf("正确答案"), options: {} };
          letters.forEach((letter) => { const at = normalized.indexOf("选项" + letter); if (at >= 0) mapping.options[letter] = at; });
          break;
        }
      }
      if (headerIndex < 0) throw new Error("未找到有效表头，请使用下载的题库模板");
      const parsed = [];
      for (let i = headerIndex + 1; i < rows.length && parsed.length < 3; i += 1) {
        const prompt = String(rows[i][mapping.prompt] || "").trim();
        if (!prompt) continue;
        const optionLetters = Object.keys(mapping.options);
        const options = optionLetters.map((letter) => ({ letter, text: String(rows[i][mapping.options[letter]] || "").trim() }));
        const answer = String(rows[i][mapping.answer] || "").trim().toUpperCase();
        if (options.some((option) => !option.text) || !optionLetters.includes(answer)) throw new Error(`第 ${i + 1} 行选项或正确答案不完整`);
        parsed.push({ prompt, options, answer });
      }
      if (!parsed.length) throw new Error("题库中没有可用题目");
      state.settingsQuestions = parsed;
      $("questionCountInput").value = String(parsed.length);
      rebuildEditors();
      toast(`已读取 ${parsed.length} 道题，请保存设置`, "success");
    } catch (error) { toast(error.message || "题库读取失败", "error", 5000); }
  }

  function downloadQuestionTemplate() {
    const sheet = XLSX.utils.aoa_to_sheet([
      ["题目", "选项A", "选项B", "选项C", "选项D", "正确答案"],
      ["我国的国家宪法日是哪一天？", "10月1日", "12月4日", "11月8日", "9月30日", "B"],
      ["《中华人民共和国民法典》自哪一年起施行？", "2018年", "2019年", "2020年", "2021年", "D"]
    ]);
    sheet["!cols"] = [{ wch: 40 }, { wch: 18 }, { wch: 18 }, { wch: 18 }, { wch: 18 }, { wch: 12 }];
    const book = XLSX.utils.book_new();
    XLSX.utils.book_append_sheet(book, sheet, "题库");
    XLSX.writeFile(book, "辩论赛答题题库模板.xlsx");
  }

  async function importParticipants(file) {
    if (eventData().status !== "draft") return toast("活动开始后不能替换名单", "error");
    if (file.size > 12 * 1024 * 1024) return toast("名单文件不能超过 12 MB", "error");
    $("importButton").disabled = true;
    try {
      const workbook = XLSX.read(await file.arrayBuffer(), { type: "array", cellDates: false, raw: false });
      let result = [];
      for (const name of workbook.SheetNames) {
        result = parseParticipants(XLSX.utils.sheet_to_json(workbook.Sheets[name], { header: 1, defval: "", raw: false }));
        if (result.length) break;
      }
      if (!result.length) throw new Error("未识别到姓名列，请使用包含“姓名”的表头");
      if (result.length > 5000) throw new Error("单次最多导入 5000 人");
      const accepted = await askConfirm("导入参与名单", `将导入 ${result.length} 位参与者并分配四位编号。已有参与者和中奖记录会被清空，是否继续？`, "确认导入");
      if (!accepted) return;
      const { error } = await DebateDB.getClient().rpc("debate_import_participants", { p_participants: result });
      if (error) throw error;
      await refresh();
      state.renderKey = "";
      render();
      toast(`已导入 ${result.length} 位参与者`, "success");
    } catch (error) { toast(DebateDB.friendlyError(error), "error", 5200); }
    finally { $("importButton").disabled = true; render(); }
  }

  function parseParticipants(rows) {
    let header = -1;
    let nameAt = 0, numberAt = -1, unitAt = -1;
    const aliases = { name: ["姓名", "参赛者", "名字"], number: ["学号", "工号", "编号", "参赛编号"], unit: ["班级", "单位", "班级/单位", "专业"] };
    for (let i = 0; i < Math.min(rows.length, 20); i += 1) {
      const cells = rows[i].map((cell) => String(cell).trim());
      const found = aliases.name.find((alias) => cells.includes(alias));
      if (found) {
        header = i; nameAt = cells.indexOf(found);
        numberAt = cells.findIndex((cell) => aliases.number.includes(cell));
        unitAt = cells.findIndex((cell) => aliases.unit.includes(cell));
        break;
      }
    }
    const start = header >= 0 ? header + 1 : 0;
    const output = [];
    for (let i = start; i < rows.length; i += 1) {
      const row = rows[i] || [];
      const name = String(row[nameAt] || "").trim();
      if (!name || aliases.name.includes(name) || /^[\d\s.,，-]+$/.test(name)) continue;
      output.push({ name, number: numberAt >= 0 ? String(row[numberAt] || "").trim() : "", unit: unitAt >= 0 ? String(row[unitAt] || "").trim() : "" });
    }
    return output;
  }

  async function startActivity() {
    if (!questions().length) return toast("请先在活动设置中配置题目", "error");
    const accepted = await askConfirm("开始现场答题", `开始后将开放手机答题 ${eventData().time_limit} 秒，并清空已有参与和中奖记录。是否开始？`, "开始活动");
    if (!accepted) return;
    try {
      const { error } = await DebateDB.getClient().rpc("debate_start_activity");
      if (error) throw error;
      state.winner = null;
      await refresh();
      state.renderKey = "";
      render();
      toast("活动已开始，请参与者扫码答题", "success");
    } catch (error) { toast(DebateDB.friendlyError(error), "error"); }
  }

  async function finishActivity() {
    const accepted = await askConfirm("结束答题", "结束后手机端不能继续提交答案，但仍可查看中奖结果。是否结束？", "结束答题");
    if (!accepted) return;
    try {
      const { error } = await DebateDB.getClient().rpc("debate_finish_activity");
      if (error) throw error;
      await refresh();
      state.renderKey = "";
      render();
      toast("答题已结束", "success");
    } catch (error) { toast(DebateDB.friendlyError(error), "error"); }
  }

  async function resetActivity() {
    const accepted = await askConfirm("重置活动", "将删除本场全部参与记录、中奖记录和题目，恢复为草稿状态。此操作不可撤销！", "确认重置");
    if (!accepted) return;
    try {
      const { error } = await DebateDB.getClient().rpc("debate_reset_activity");
      if (error) throw error;
      state.winner = null;
      await refresh();
      state.renderKey = "";
      render();
      toast("活动已重置", "success");
    } catch (error) { toast(DebateDB.friendlyError(error), "error"); }
  }

  async function clearWinners() {
    const accepted = await askConfirm("清空中奖状态", "所有参与者将恢复为可抽奖状态，答题记录保留。是否继续？", "确认清空");
    if (!accepted) return;
    try {
      const { error } = await DebateDB.getClient().rpc("debate_clear_winners");
      if (error) throw error;
      state.winner = null;
      await refresh();
      state.renderKey = "";
      render();
      toast("中奖状态已清空", "success");
    } catch (error) { toast(DebateDB.friendlyError(error), "error"); }
  }

  function exportWinners() {
    const list = winners().sort((a, b) => a.winner_round - b.winner_round);
    if (!list.length) return;
    const sheet = XLSX.utils.aoa_to_sheet([["轮次", "抽奖编号", "姓名", "学号", "班级/单位", "答对题数"], ...list.map((item) => [item.winner_round, codeText(item.code), item.name, item.number, item.unit, item.score])]);
    sheet["!cols"] = [{ wch: 8 }, { wch: 12 }, { wch: 16 }, { wch: 18 }, { wch: 22 }, { wch: 12 }];
    const book = XLSX.utils.book_new();
    XLSX.utils.book_append_sheet(book, sheet, "中奖名单");
    XLSX.writeFile(book, `辩论赛中奖名单_${new Date().toISOString().slice(0, 10)}.xlsx`);
  }

  function openAuth() {
    $("configFields").hidden = Boolean(DebateDB.readConfig().supabaseUrl && DebateDB.readConfig().supabaseAnonKey);
    if (!$("authDialog").open) $("authDialog").showModal();
  }

  function askConfirm(title, message, acceptText = "确认") {
    $("confirmTitle").textContent = title;
    $("confirmMessage").textContent = message;
    $("confirmAccept").textContent = acceptText;
    $("confirmDialog").showModal();
    return new Promise((resolve) => { state.confirmHandler = resolve; });
  }
  function closeConfirm(accepted) {
    $("confirmDialog").close();
    const handler = state.confirmHandler;
    state.confirmHandler = null;
    if (handler) handler(accepted);
  }

  function toast(message, type = "info", duration = 3800) {
    clearTimeout(state.toastTimer);
    $("toastRegion").innerHTML = `<div class="toast ${type}">${escapeHtml(message)}</div>`;
    window.lucide?.createIcons();
    state.toastTimer = setTimeout(() => { $("toastRegion").innerHTML = ""; }, duration);
  }
  function setConnection(text, error = false) {
    $("connectionStatus").textContent = text;
    $("connectionStatus").style.color = error ? "#ff8f8f" : "";
  }
  function startClock() {
    const update = () => {
      const now = new Date();
      $("clockDate").textContent = new Intl.DateTimeFormat("zh-CN", { year: "numeric", month: "2-digit", day: "2-digit", weekday: "short" }).format(now);
      $("clockTime").textContent = now.toLocaleTimeString("zh-CN", { hour12: false });
      const countdown = $("liveCountdown");
      const endsAt = eventData().ends_at;
      if (countdown && endsAt) countdown.textContent = String(Math.max(0, Math.ceil((new Date(endsAt) - now) / 1000)));
    };
    update();
    state.clockTimer = setInterval(update, 1000);
  }
  async function toggleFullscreen() {
    try { if (document.fullscreenElement) await document.exitFullscreen(); else await document.documentElement.requestFullscreen(); } catch { toast("当前浏览器不支持全屏", "error"); }
  }
  function updateFullscreenButton() {
    $("fullscreenButton").innerHTML = `<i data-lucide="${document.fullscreenElement ? "minimize-2" : "maximize-2"}"></i>`;
    window.lucide?.createIcons();
  }
  function handleDragEnter(event) { event.preventDefault(); state.dragDepth += 1; $("dropOverlay").classList.add("is-visible"); }
  function handleDragOver(event) { event.preventDefault(); }
  function handleDragLeave(event) { event.preventDefault(); state.dragDepth = Math.max(0, state.dragDepth - 1); if (!state.dragDepth) $("dropOverlay").classList.remove("is-visible"); }
  function handleDrop(event) {
    event.preventDefault(); state.dragDepth = 0; $("dropOverlay").classList.remove("is-visible");
    const file = event.dataTransfer?.files?.[0];
    if (!file) return;
    if (/\.(xlsx|xls|csv)$/i.test(file.name)) importParticipants(file);
  }
  function launchConfetti() {
    const canvas = $("confettiCanvas");
    const context = canvas.getContext("2d");
    if (!context || reduceMotion) return;
    canvas.width = innerWidth; canvas.height = innerHeight;
    const pieces = Array.from({ length: 140 }, () => ({ x: Math.random() * canvas.width, y: -Math.random() * canvas.height, vx: (Math.random() - .5) * 3, vy: 2 + Math.random() * 4, color: ["#e9c46a", "#ffffff", "#6ea8fe"][Math.floor(Math.random() * 3)], size: 3 + Math.random() * 5 }));
    const start = performance.now();
    const frame = (time) => {
      context.clearRect(0, 0, canvas.width, canvas.height);
      pieces.forEach((piece) => { piece.x += piece.vx; piece.y += piece.vy; context.fillStyle = piece.color; context.fillRect(piece.x, piece.y, piece.size, piece.size * .5); });
      if (time - start < 4200) requestAnimationFrame(frame); else context.clearRect(0, 0, canvas.width, canvas.height);
    };
    requestAnimationFrame(frame);
  }
})();
