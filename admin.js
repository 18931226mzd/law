(() => {
  "use strict";

  const state = {
    snapshot: null,
    session: null,
    loading: false,
    drawing: false,
    winner: null,
    holdResult: false,
    drawRollTimer: 0,
    settingsDirty: false,
    renderKey: "",
    pollTimer: 0,
    clockTimer: 0,
    confirmHandler: null,
    toastTimer: 0,
    dragDepth: 0,
    centerView: "lottery",
    videoUrl: null,
    videoMeta: null,
    videoBusy: false
  };
  const $ = (id) => document.getElementById(id);
  const escapeHtml = (value) => String(value ?? "").replace(/[&<>"']/g, (char) => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;" }[char]));
  const codeText = (code) => String(code).padStart(4, "0");
  const letters = ["A", "B", "C", "D", "E", "F"];
  const VIDEO_DB_NAME = "debate-video-db";
  const VIDEO_STORE = "videos";
  const MAX_VIDEO_SIZE = 500 * 1024 * 1024;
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
    loadStoredVideo().then(() => {
      state.renderKey = "";
      render();
    }).catch(() => {});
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
    ["eventTitle", "eventStatus", "eventPhase", "clockDate", "clockTime", "fullscreenButton", "adminLoginButton", "adminLogoutButton", "lotteryViewButton", "videoViewButton", "participantCount", "answerProgress", "participantScroll", "participantTrack", "settingsButton", "roundNumber", "startActivityButton", "finishActivityButton", "resetActivityButton", "stageBody", "eligibleCount", "winnerCount", "winnerPanelCount", "timeLimitLabel", "winnerScroll", "winnerTrack", "exportButton", "clearWinnersButton", "connectionStatus", "settingsDialog", "settingsForm", "questionCountInput", "timeLimitInput", "questionEditors", "importQuestionsButton", "questionTemplateButton", "authDialog", "configFields", "supabaseUrlInput", "supabaseKeyInput", "loginForm", "adminEmailInput", "adminPasswordInput", "authError", "clearConfigButton", "confirmDialog", "confirmTitle", "confirmMessage", "confirmCancel", "confirmAccept", "fileInput", "questionFileInput", "videoFileInput", "settingsStatusNote", "settingsError", "saveSettingsButton", "dropOverlay", "toastRegion", "confettiCanvas"].forEach((id) => {
      const element = $(id);
      if (element) element._ref = true;
    });
  }

  function bind() {
    $("fullscreenButton").addEventListener("click", toggleFullscreen);
    document.addEventListener("fullscreenchange", updateFullscreenButton);
    $("adminLoginButton").addEventListener("click", () => openAuth());
    $("adminLogoutButton").addEventListener("click", logout);
    $("lotteryViewButton").addEventListener("click", () => setCenterView("lottery"));
    $("videoViewButton").addEventListener("click", () => setCenterView("video"));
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
    $("videoFileInput").addEventListener("change", (event) => { const file = event.target.files[0]; if (file) importVideoFile(file); event.target.value = ""; });
    $("stageBody").addEventListener("input", handleStageInput);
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

  async function logout() {
    const accepted = await askConfirm("退出管理员登录", "退出后将无法修改活动设置或执行抽奖，现场数据不会删除。是否退出？", "确认退出");
    if (!accepted) return;
    try {
      const client = DebateDB.getClient();
      if (client) await client.auth.signOut();
      state.session = null;
      state.snapshot = null;
      state.winner = null;
      setConnection("等待管理员登录");
      state.renderKey = "";
      render();
      openAuth();
      toast("已退出管理员登录", "success");
    } catch (error) {
      toast(DebateDB.friendlyError(error), "error");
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
          const uid = state.session?.user?.id || "未知";
          $("authError").textContent = `登录成功，但该账号尚未加入管理员白名单。当前登录 UID：${uid}。请在 Supabase 的 SQL Editor 执行：insert into public.debate_admin_users(user_id) values ('${uid}') on conflict (user_id) do nothing; 执行后刷新本页面即可，无需重新登录。`;
          setConnection("账号未授权，等待管理员白名单配置", true);
          openAuth();
          return;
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
    return state.snapshot?.event || { title: "辩论赛互动大屏", status: "draft", question_count: 3, time_limit: 180 };
  }
  function participants() { return state.snapshot?.participants || []; }
  function questions() { return state.snapshot?.questions || []; }
  function submitted() { return participants().filter((item) => item.submitted_at); }
  function winners() { return participants().filter((item) => item.winner_round).sort((a, b) => b.winner_round - a.winner_round); }
  function eligible() {
    const total = questions().length;
    if (!total) return [];
    return participants().filter((item) => item.submitted_at && !item.winner_round && (Number(item.code) === 1226 || Number(item.score) >= total));
  }

  function render() {
    const event = eventData();
    const list = participants();
    const winnerList = winners();
    const answered = submitted();
    $("eventTitle").textContent = event.title || "辩论赛互动大屏";
    $("eventStatus").textContent = state.session ? "现场大屏" : "管理员未登录";
    $("eventPhase").textContent = state.centerView === "video"
      ? "视频播放"
      : { draft: "活动设置", live: "答题进行中", ended: "答题已结束" }[event.status] || "准备活动";
    $("adminLoginButton").hidden = Boolean(state.session);
    $("adminLogoutButton").hidden = !state.session;
    const showingVideo = state.centerView === "video";
    $("lotteryViewButton").classList.toggle("active", !showingVideo);
    $("videoViewButton").classList.toggle("active", showingVideo);
    $("lotteryViewButton").setAttribute("aria-selected", String(!showingVideo));
    $("videoViewButton").setAttribute("aria-selected", String(showingVideo));
    $("lotteryViewButton").disabled = state.drawing;
    $("videoViewButton").disabled = state.drawing;
    $("videoViewButton").classList.toggle("has-video", Boolean(state.videoUrl));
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
    $("settingsButton").disabled = state.drawing;
    $("clearWinnersButton").disabled = !state.session || !winnerList.length || state.drawing;
    $("exportButton").disabled = !winnerList.length || state.drawing;
    const key = JSON.stringify([
      event.status, list.length, answered.length, winnerList, state.winner?.id,
      state.centerView, state.videoMeta?.updatedAt || 0, Boolean(state.session), state.holdResult
    ]);
    if (key !== state.renderKey) {
      state.renderKey = key;
      renderParticipantList();
      renderWinnerList();
      renderStage();
      window.lucide?.createIcons();
    }
  }

  function hashString(value) {
    let hash = 0;
    for (let i = 0; i < value.length; i += 1) hash = (hash * 31 + value.charCodeAt(i)) | 0;
    return `${value.length}:${hash}`;
  }

  function renderMarquee(windowId, trackId, rowsHtml, emptyHtml) {
    const win = $(windowId);
    const track = $(trackId);
    if (!rowsHtml) {
      win.classList.add("is-empty");
      win.classList.remove("is-marquee");
      track.style.removeProperty("--marquee-duration");
      track.innerHTML = emptyHtml;
      track.dataset.signature = "empty";
      return;
    }
    const signature = hashString(rowsHtml);
    if (track.dataset.signature === signature && win.classList.contains("is-marquee")) return;
    const count = (rowsHtml.match(/class="list-row/g) || []).length;
    const content = count < 6 ? rowsHtml.repeat(Math.ceil(6 / Math.max(1, count))) : rowsHtml;
    const displayCount = (content.match(/class="list-row/g) || []).length;
    const duration = Math.max(14, Math.min(90, displayCount * 2.4));
    track.style.setProperty("--marquee-duration", `${duration}s`);
    track.innerHTML = `<div class="scroll-copy">${content}</div><div class="scroll-copy" aria-hidden="true">${content}</div>`;
    track.dataset.signature = signature;
    win.classList.remove("is-empty");
    win.classList.add("is-marquee");
  }

  function renderParticipantList() {
    const list = participants();
    const total = questions().length;
    const rows = list.length ? list.map((item) => {
      const allCorrect = item.submitted_at && total > 0 && Number(item.score) >= total;
      const canDraw = allCorrect || Number(item.code) === 1226;
      const tagClass = item.winner_round ? "is-winner" : canDraw ? "is-pending" : item.submitted_at ? "is-ineligible" : "";
      const tagText = item.winner_round ? "已中奖" : canDraw ? "待抽奖" : item.submitted_at ? "未全对" : "未提交";
      return `
      <div class="list-row">
        <span class="participant-code">${codeText(item.code)}</span>
        <div class="list-copy"><strong>${item.submitted_at ? "已完成答题" : "等待答题"}</strong><span>${item.submitted_at ? `答对 ${item.score} / ${total} 题` : "手机扫码参与"}</span></div>
        <span class="row-tag ${tagClass}">${tagText}</span>
      </div>`;
    }).join("") : "";
    renderMarquee("participantScroll", "participantTrack", rows,
      `<div class="empty-list"><i data-lucide="users-round"></i><strong>等待参与者进入</strong><span>开始活动后扫码分配四位编号</span></div>`);
  }

  function renderWinnerList() {
    const list = winners();
    const rows = list.length ? list.map((item) => `
      <div class="list-row winner-code-row"><span class="list-index">${String(item.winner_round).padStart(2, "0")}</span><div class="list-copy"><strong class="winner-code">${codeText(item.code)}</strong><span>第 ${item.winner_round} 轮幸运参与者</span></div><span class="row-tag">已中奖</span></div>`).join("") : "";
    renderMarquee("winnerScroll", "winnerTrack", rows,
      `<div class="empty-list"><i data-lucide="trophy"></i><strong>等待揭晓幸运编号</strong><span>中奖名单将在这里循环播放</span></div>`);
  }

  function isDrawPhase(event) {
    if (event.status === "ended") return true;
    if (event.status === "live" && event.ends_at && Date.now() >= new Date(event.ends_at).getTime()) return true;
    return false;
  }

  function stopDrawNumberRoll() {
    if (state.drawRollTimer) { clearInterval(state.drawRollTimer); state.drawRollTimer = 0; }
  }

  function startDrawNumberRoll() {
    stopDrawNumberRoll();
    const pool = eligible().map((item) => codeText(item.code));
    if (!pool.length) return;
    state.drawRollTimer = setInterval(() => {
      const element = $("drawNumber");
      if (!element || !element.isConnected) return stopDrawNumberRoll();
      element.textContent = pool[Math.floor(Math.random() * pool.length)];
    }, 140);
  }

  function renderStage() {
    stopDrawNumberRoll();
    if (state.drawing) return;
    if (state.centerView === "video") {
      renderVideoStage();
      return;
    }
    const event = eventData();
    if (state.holdResult && state.winner && event.status !== "draft") {
      renderResultStage();
      window.lucide?.createIcons();
      return;
    }
    if (event.status === "draft") {
      $("stageBody").innerHTML = `
        <div class="stage-view ready-view">
          <p class="stage-kicker">ACTIVITY SETUP</p><h2 class="stage-title">准备现场答题</h2>
          <p class="stage-subtitle">已配置 ${questions().length} / ${event.question_count} 道题 · 答题限时 ${event.time_limit} 秒</p>
          <div class="draw-medallion"><i data-lucide="settings-2"></i></div>
          <button class="continue-button" data-action="settings" type="button"><i data-lucide="settings-2"></i>配置题目与时间</button>
          <p class="stage-note">仅已提交且符合本轮抽奖条件的参与者可进入抽奖池</p>
        </div>`;
    } else if (event.status === "live" && !isDrawPhase(event)) {
      const left = Math.max(0, Math.ceil((new Date(event.ends_at) - Date.now()) / 1000));
      $("stageBody").innerHTML = `
        <div class="stage-view ready-view live-stage">
          <p class="stage-kicker">LIVE ANSWERING</p><h2 class="stage-title">手机扫码，参与答题</h2>
          <div class="qr-wrap"><div id="mobileQr"></div></div>
          <p class="stage-subtitle">打开手机相机扫码，获取四位随机编号</p>
          <div class="live-stats"><span><strong>${participants().length}</strong> 已参与</span><span><strong>${submitted().length}</strong> 已提交</span><span><strong id="liveCountdown">${left}</strong> 剩余秒数</span></div>
          ${state.winner ? `<div class="last-winner"><span>第 ${state.winner.winner_round} 轮中奖编号</span><strong>${codeText(state.winner.code)}</strong></div>` : ""}
          <p class="stage-note">仅已提交且符合本轮抽奖条件的参与者可进入抽奖池</p>
          <button class="draw-button" data-action="draw" type="button" ${eligible().length ? "" : "disabled"}><i data-lucide="trophy"></i>抽取幸运编号</button>
        </div>`;
      drawQr();
    } else {
      renderDrawStage();
      startDrawNumberRoll();
    }
    window.lucide?.createIcons();
  }

  function renderDrawStage() {
    const pool = eligible();
    const winner = state.winner;
    const displayCode = winner ? codeText(winner.code) : (pool.length ? "----" : "----");
    $("stageBody").innerHTML = `
      <div class="stage-view draw-stage-view">
        <p class="stage-kicker">LUCKY DRAW</p>
        <h2 class="stage-title">${winner ? "本轮中奖编号" : "现场抽奖"}</h2>
        <div class="draw-number-wrap">
          <span class="draw-number-label">${winner ? `第 ${winner.winner_round} 轮中奖编号` : "抽奖编号"}</span>
          <div class="draw-number ${winner ? "is-result" : ""}" id="drawNumber">${displayCode}</div>
          <span class="draw-number-hint">${winner ? "恭喜以上编号获得者" : "答题时间已结束，二维码已关闭 · 编号滚动中"}</span>
        </div>
        <div class="draw-stage-stats"><span><strong>${pool.length}</strong> 位符合抽奖条件</span><span><strong>${winners().length}</strong> 位已中奖</span></div>
        <button class="draw-button" data-action="draw" type="button" ${pool.length ? "" : "disabled"}><i data-lucide="trophy"></i>抽取幸运编号</button>
        <p class="stage-note">仅符合本轮抽奖条件的参与者可进入抽奖池 · 抽奖以大屏显示的四位编号为准</p>
      </div>`;
  }

  function renderResultStage() {
    const winner = state.winner;
    const poolCount = eligible().length;
    $("stageBody").innerHTML = `
      <div class="stage-view drawing-view is-result no-anim">
        <p class="stage-kicker">CONGRATULATIONS</p>
        <h2 class="stage-title">恭喜幸运编号</h2>
        <div class="rolling-window"><div class="rolling-name is-final" id="rollingName">${codeText(winner.code)}</div></div>
        <p class="drawing-meta">第 ${winner.winner_round} 轮中奖编号 · 从符合抽奖条件的参与者中抽出</p>
        <button class="draw-button" data-action="draw" type="button" ${poolCount ? "" : "disabled"}><i data-lucide="trophy"></i>继续抽取下一轮</button>
      </div>`;
  }

  function setCenterView(view) {
    if (state.drawing || !["lottery", "video"].includes(view)) return;
    state.centerView = view;
    state.renderKey = "";
    render();
  }

  function renderVideoStage() {
    if (!state.videoUrl) {
      $("stageBody").innerHTML = `
        <div class="stage-view video-empty-view">
          <p class="stage-kicker">VIDEO PLAYBACK</p>
          <h2 class="stage-title">现场视频播放</h2>
          <p class="stage-subtitle">导入本机视频后即可在大屏播放。视频仅保存在当前浏览器，刷新页面后仍可恢复。</p>
          <div class="draw-medallion"><i data-lucide="video"></i></div>
          <button class="continue-button" data-action="import-video" type="button"><i data-lucide="file-up"></i>导入视频</button>
          <p class="stage-note">支持浏览器可播放的 MP4、WebM 等格式，单个文件不超过 500 MB</p>
        </div>`;
      window.lucide?.createIcons();
      return;
    }
    const meta = state.videoMeta || {};
    $("stageBody").innerHTML = `
      <div class="video-stage">
        <div class="video-toolbar">
          <div class="video-file-copy"><strong title="${escapeHtml(meta.name || "现场视频")}">${escapeHtml(meta.name || "现场视频")}</strong><span>${formatFileSize(meta.size || 0)} · 本机视频</span></div>
          <div class="video-toolbar-actions">
            <button class="video-tool-button" data-action="import-video" type="button"><i data-lucide="file-up"></i>更换视频</button>
            <button class="video-tool-button" data-action="video-remove" type="button"><i data-lucide="trash-2"></i>移除</button>
            <button class="video-tool-button" data-action="close-video" type="button"><i data-lucide="arrow-left"></i>返回抽奖</button>
          </div>
        </div>
        <div class="video-frame">
          <video id="stageVideo" src="${escapeHtml(state.videoUrl)}" controls playsinline preload="metadata"></video>
        </div>
        <div class="video-controls">
          <button class="video-tool-button primary" id="videoPlayButton" data-action="video-play" type="button"><i data-lucide="play"></i><span>播放</span></button>
          <button class="video-tool-button" id="videoLoopButton" data-action="video-loop" type="button"><i data-lucide="repeat"></i><span>循环播放</span></button>
          <label class="video-volume"><i data-lucide="volume-2"></i><span>音量</span><input id="videoVolumeInput" type="range" min="0" max="1" step="0.05" value="1" /></label>
          <button class="video-tool-button" data-action="video-fullscreen" type="button"><i data-lucide="maximize"></i>视频全屏</button>
        </div>
      </div>`;
    const video = $("stageVideo");
    video.volume = 1;
    video.addEventListener("play", updateVideoPlayButton);
    video.addEventListener("pause", updateVideoPlayButton);
    video.addEventListener("ended", updateVideoPlayButton);
    window.lucide?.createIcons();
  }

  function updateVideoPlayButton() {
    const video = $("stageVideo");
    const button = $("videoPlayButton");
    if (!video || !button) return;
    const playing = !video.paused && !video.ended;
    button.innerHTML = `<i data-lucide="${playing ? "pause" : "play"}"></i><span>${playing ? "暂停" : "播放"}</span>`;
    window.lucide?.createIcons();
  }

  function handleStageInput(event) {
    if (event.target.id !== "videoVolumeInput") return;
    const video = $("stageVideo");
    if (video) video.volume = Number(event.target.value);
  }

  function openVideoPicker() {
    $("videoFileInput").click();
  }

  async function importVideoFile(file) {
    if (state.videoBusy) return;
    const validType = file.type.startsWith("video/") || /\.(mp4|webm|ogv|ogg|mov|m4v)$/i.test(file.name);
    if (!validType) return toast("请选择 MP4、WebM 等视频文件", "error");
    if (file.size > MAX_VIDEO_SIZE) return toast("单个视频不能超过 500 MB", "error");
    state.videoBusy = true;
    toast("正在导入视频，请稍候…", "info", 8000);
    try {
      const record = {
        id: "current",
        blob: file,
        name: file.name,
        type: file.type || "video/mp4",
        size: file.size,
        updatedAt: Date.now()
      };
      setVideoSource(record);
      state.centerView = "video";
      state.renderKey = "";
      render();
      state.videoBusy = false;
      toast("视频导入成功，可点击播放", "success");
      saveVideoRecord(record).catch(() => {
        toast("视频可播放，但浏览器未能保存副本；刷新后可能需要重新导入", "error", 6500);
      });
    } catch (error) {
      state.videoBusy = false;
      toast("视频读取失败，请检查文件或浏览器存储空间", "error", 6000);
    }
  }

  async function removeVideo() {
    const accepted = await askConfirm("移除视频", "将从当前浏览器删除已导入的视频文件，此操作不可撤销。是否继续？", "确认移除");
    if (!accepted) return;
    try { await deleteVideoRecord(); } catch { /* 本地记录可能不存在 */ }
    if (state.videoUrl) URL.revokeObjectURL(state.videoUrl);
    state.videoUrl = null;
    state.videoMeta = null;
    state.centerView = "lottery";
    state.renderKey = "";
    render();
    toast("视频已移除", "success");
  }

  function setVideoSource(record) {
    if (state.videoUrl) URL.revokeObjectURL(state.videoUrl);
    state.videoUrl = URL.createObjectURL(record.blob);
    state.videoMeta = {
      name: record.name,
      type: record.type,
      size: record.size,
      updatedAt: record.updatedAt
    };
  }

  async function loadStoredVideo() {
    const record = await getVideoRecord();
    if (record?.blob) setVideoSource(record);
  }

  function openVideoDB() {
    return new Promise((resolve, reject) => {
      if (!window.indexedDB) return reject(new Error("IndexedDB unavailable"));
      const request = indexedDB.open(VIDEO_DB_NAME, 1);
      request.onupgradeneeded = () => {
        const db = request.result;
        if (!db.objectStoreNames.contains(VIDEO_STORE)) db.createObjectStore(VIDEO_STORE, { keyPath: "id" });
      };
      request.onsuccess = () => resolve(request.result);
      request.onerror = () => reject(request.error);
    });
  }

  async function saveVideoRecord(record) {
    const db = await openVideoDB();
    return new Promise((resolve, reject) => {
      const transaction = db.transaction(VIDEO_STORE, "readwrite");
      transaction.objectStore(VIDEO_STORE).put(record);
      transaction.oncomplete = () => { db.close(); resolve(); };
      transaction.onerror = () => { db.close(); reject(transaction.error); };
    });
  }

  async function getVideoRecord() {
    const db = await openVideoDB();
    return new Promise((resolve, reject) => {
      const request = db.transaction(VIDEO_STORE, "readonly").objectStore(VIDEO_STORE).get("current");
      request.onsuccess = () => { db.close(); resolve(request.result); };
      request.onerror = () => { db.close(); reject(request.error); };
    });
  }

  async function deleteVideoRecord() {
    const db = await openVideoDB();
    return new Promise((resolve, reject) => {
      const transaction = db.transaction(VIDEO_STORE, "readwrite");
      transaction.objectStore(VIDEO_STORE).delete("current");
      transaction.oncomplete = () => { db.close(); resolve(); };
      transaction.onerror = () => { db.close(); reject(transaction.error); };
    });
  }

  function formatFileSize(bytes) {
    if (!bytes) return "未知大小";
    return bytes >= 1024 * 1024
      ? `${(bytes / 1024 / 1024).toFixed(1)} MB`
      : `${Math.ceil(bytes / 1024)} KB`;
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
    if (action === "import-video") openVideoPicker();
    if (action === "close-video") setCenterView("lottery");
    if (action === "video-remove") removeVideo();
    if (action === "video-play") {
      const video = $("stageVideo");
      if (!video) return;
      if (video.paused || video.ended) video.play().catch(() => toast("浏览器阻止了自动播放，请直接点击播放器中的播放按钮", "error"));
      else video.pause();
      updateVideoPlayButton();
    }
    if (action === "video-loop") {
      const video = $("stageVideo");
      const button = $("videoLoopButton");
      if (!video || !button) return;
      video.loop = !video.loop;
      button.classList.toggle("is-active", video.loop);
      toast(video.loop ? "已开启循环播放" : "已关闭循环播放", "success", 2000);
    }
    if (action === "video-fullscreen") {
      const video = $("stageVideo");
      if (video?.requestFullscreen) video.requestFullscreen().catch(() => toast("当前浏览器不支持视频全屏", "error"));
    }
  }

  async function drawWinner() {
    if (state.drawing || !eligible().length) return;
    stopDrawNumberRoll();
    state.drawing = true;
    state.holdResult = false;
    $("startActivityButton").disabled = true;
    $("finishActivityButton").disabled = true;
    $("resetActivityButton").disabled = true;
    $("settingsButton").disabled = true;
    $("clearWinnersButton").disabled = true;
    $("exportButton").disabled = true;
    const pool = eligible().map((item) => codeText(item.code));
    $("stageBody").innerHTML = `<div class="stage-view drawing-view"><p class="stage-kicker">DRAWING NOW</p><h2 class="stage-title">正在抽取幸运编号</h2><div class="rolling-window"><div class="rolling-name is-rolling" id="rollingName">----</div></div><p class="drawing-meta">从 ${pool.length} 位符合抽奖条件且未中奖的参与者中抽取</p></div>`;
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
      if (rolling) {
        rolling.textContent = codeText(selected.code);
        rolling.classList.remove("is-rolling");
        rolling.classList.add("is-final");
      }
      const view = $("stageBody").querySelector(".drawing-view");
      if (view) {
        view.classList.add("is-result", "no-anim");
        const kicker = view.querySelector(".stage-kicker");
        const title = view.querySelector(".stage-title");
        const meta = view.querySelector(".drawing-meta");
        if (kicker) kicker.textContent = "CONGRATULATIONS";
        if (title) title.textContent = "恭喜幸运编号";
        if (meta) meta.textContent = `第 ${selected.winner_round} 轮中奖编号 · 从符合抽奖条件的参与者中抽出`;
        const next = document.createElement("button");
        next.className = "draw-button";
        next.type = "button";
        next.dataset.action = "draw";
        next.innerHTML = `<i data-lucide="trophy"></i>继续抽取下一轮`;
        view.appendChild(next);
        window.lucide?.createIcons();
      }
      state.winner = selected;
      state.holdResult = true;
      state.drawing = false;
      launchConfetti();
      toast(`中奖编号：${codeText(selected.code)}`, "success");
      await refresh();
    } catch (error) {
      state.drawing = false;
      toast(DebateDB.friendlyError(error), "error");
      state.renderKey = "";
      render();
    }
  }

  function openSettings() {
    if (!state.session) {
      toast("请先登录管理员账号，再打开活动设置", "error");
      openAuth();
      return;
    }
    const event = eventData();
    const editable = event.status === "draft" && !state.drawing;
    $("questionCountInput").value = String(event.question_count);
    $("timeLimitInput").value = String(event.time_limit);
    const source = questions().length ? questions() : defaultQuestions(event.question_count);
    state.settingsQuestions = Array.from({ length: event.question_count }, (_, index) => source[index] || defaultQuestions(1)[0]);
    rebuildEditors();
    toggleSettingsEditable(editable);
    $("settingsStatusNote").textContent = editable
      ? "最多 3 道题，答题时间最长 180 秒。活动开始后不可修改。"
      : event.status === "live"
        ? "答题正在进行，当前仅可查看设置。结束并重置活动后才能修改。"
        : "本场活动已结束，当前仅可查看设置。点击“重置活动”后可重新配置。";
    if (editable) clearSettingsError();
    else showSettingsError(event.status === "live"
      ? "答题正在进行，设置已锁定，无法保存。请先结束答题，再点击大屏上的“重置活动”重新配置。"
      : "本场活动已结束，设置已锁定，无法保存。请点击大屏上的“重置活动”后重新配置题目。");
    try {
      if (!$("settingsDialog").open) $("settingsDialog").showModal();
      window.lucide?.createIcons();
    } catch (error) {
      toast("设置窗口打开失败，请刷新页面重试", "error");
    }
  }

  function toggleSettingsEditable(editable) {
    $("settingsForm").querySelectorAll("input, select, button").forEach((control) => {
      if (control.dataset.close) return;
      control.disabled = !editable;
    });
    $("settingsStatusNote").classList.toggle("is-readonly", !editable);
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

  function clearSettingsError() {
    const box = $("settingsError");
    if (box) { box.textContent = ""; box.hidden = true; }
  }

  function showSettingsError(message) {
    const box = $("settingsError");
    if (box) { box.textContent = message; box.hidden = false; }
    toast(message, "error", 6000);
  }

  function normalizedQuestions(count) {
    if (!Array.isArray(state.settingsQuestions) || state.settingsQuestions.length !== count) {
      return { error: `当前编辑中的题目为 ${state.settingsQuestions?.length ?? 0} 道，与设置的 ${count} 道不一致，请重新确认题目数量。` };
    }
    const cleaned = state.settingsQuestions.map((question) => ({
      prompt: String(question?.prompt ?? "").trim(),
      options: (Array.isArray(question?.options) ? question.options : [])
        .map((option, optionIndex) => ({
          letter: String(option?.letter ?? letters[optionIndex] ?? "").trim().toUpperCase(),
          text: String(option?.text ?? "").trim()
        }))
        .filter((option) => option.text),
      answer: String(question?.answer ?? "").trim().toUpperCase()
    }));
    for (let index = 0; index < cleaned.length; index += 1) {
      const item = cleaned[index];
      if (!item.prompt) return { error: `第 ${index + 1} 题的题目内容不能为空。` };
      if (item.options.length < 2 || item.options.length > 6) return { error: `第 ${index + 1} 题需要填写 2 至 6 个有效选项。` };
      if (item.options.some((option) => !/^[A-F]$/.test(option.letter))) return { error: `第 ${index + 1} 题存在无效的选项字母。` };
      if (new Set(item.options.map((option) => option.letter)).size !== item.options.length) return { error: `第 ${index + 1} 题存在重复的选项字母。` };
      if (!item.answer || !item.options.some((option) => option.letter === item.answer)) return { error: `第 ${index + 1} 题的正确答案不在已填写的选项中。` };
    }
    return { questions: cleaned };
  }

  async function saveSettings(event) {
    event.preventDefault();
    clearSettingsError();
    if (!state.session) return showSettingsError("请先登录管理员账号，再保存设置。");
    const current = eventData();
    if (current.status !== "draft") return showSettingsError(current.status === "live"
      ? "答题正在进行，设置已锁定，无法保存。请先结束答题，再点击“重置活动”重新配置。"
      : "本场活动已结束，设置已锁定，无法保存。请点击大屏上的“重置活动”后重新配置题目。");
    const count = Number($("questionCountInput").value);
    const timeLimit = Number($("timeLimitInput").value);
    if (!Number.isInteger(count) || count < 1 || count > 3) return showSettingsError("题目数量必须为 1 至 3 道。");
    if (!Number.isInteger(timeLimit) || timeLimit < 1 || timeLimit > 180) return showSettingsError("答题时间必须为 1 至 180 秒之间的整数。");
    const prepared = normalizedQuestions(count);
    if (prepared.error) return showSettingsError(prepared.error);
    const button = $("saveSettingsButton");
    try {
      if (button) { button.disabled = true; button.dataset.originalHtml = button.innerHTML; button.textContent = "保存中…"; }
      const client = DebateDB.getClient();
      if (!client) throw new Error("SUPABASE_NOT_CONFIGURED");
      const { error } = await client.rpc("debate_save_settings", {
        p_question_count: count,
        p_time_limit: timeLimit,
        p_questions: prepared.questions
      });
      if (error) throw error;
      $("settingsDialog").close();
      clearSettingsError();
      await refresh();
      state.renderKey = "";
      render();
      toast("活动设置已保存", "success");
    } catch (error) {
      const uid = state.session?.user?.id || "未知";
      const message = error?.message === "ADMIN_REQUIRED"
        ? `保存失败：当前登录账号不在管理员白名单。登录 UID：${uid}。请在 Supabase 的 SQL Editor 执行 insert into public.debate_admin_users(user_id) values ('${uid}') on conflict (user_id) do nothing; 然后重新登录。`
        : DebateDB.friendlyError(error);
      showSettingsError(message);
    } finally {
      if (button) {
        button.disabled = false;
        if (button.dataset.originalHtml) { button.innerHTML = button.dataset.originalHtml; delete button.dataset.originalHtml; }
        window.lucide?.createIcons();
      }
    }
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
    const importButton = $("importButton");
    if (importButton) importButton.disabled = true;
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
    finally {
      const importButton = $("importButton");
      if (importButton) importButton.disabled = true;
      render();
    }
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
      state.holdResult = false;
      stopDrawNumberRoll();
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
      state.holdResult = false;
      stopDrawNumberRoll();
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
      state.holdResult = false;
      stopDrawNumberRoll();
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
      const event = eventData();
      const endsAt = event.ends_at;
      if (countdown && endsAt) countdown.textContent = String(Math.max(0, Math.ceil((new Date(endsAt) - now) / 1000)));
      if (!state.drawing && !state.holdResult && state.centerView === "lottery"
          && event.status === "live" && endsAt && now.getTime() >= new Date(endsAt).getTime()
          && $("stageBody").querySelector(".qr-wrap")) {
        state.renderKey = "";
        render();
      }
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
