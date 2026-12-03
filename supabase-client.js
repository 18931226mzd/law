(() => {
  "use strict";

  function readConfig() {
    let local = {};
    try { local = JSON.parse(localStorage.getItem("debate-supabase-config") || "{}"); } catch { /* ignore */ }
    const config = window.DEBATE_CONFIG || {};
    return {
      supabaseUrl: config.supabaseUrl || local.supabaseUrl || "",
      supabaseAnonKey: config.supabaseAnonKey || local.supabaseAnonKey || ""
    };
  }

  function saveConfig(config) {
    localStorage.setItem("debate-supabase-config", JSON.stringify(config));
  }

  function getClient() {
    const config = readConfig();
    if (!config.supabaseUrl || !config.supabaseAnonKey) return null;
    if (!window.supabase?.createClient) throw new Error("Supabase 组件未加载，请刷新页面。");
    if (!getClient.instance) {
      getClient.instance = window.supabase.createClient(config.supabaseUrl, config.supabaseAnonKey, {
        auth: { persistSession: true, autoRefreshToken: true, detectSessionInUrl: false }
      });
    }
    return getClient.instance;
  }

  function clearConfig() {
    localStorage.removeItem("debate-supabase-config");
    delete getClient.instance;
  }

  function friendlyError(error) {
    const message = error?.message || String(error || "操作失败");
    const map = {
      ADMIN_REQUIRED: "请先使用管理员账号登录。",
      ACTIVITY_NOT_OPEN: "答题尚未开始或已结束。",
      ALREADY_SUBMITTED: "你已经提交过答案，不能重复提交。",
      PARTICIPANT_NOT_FOUND: "参与记录不存在，请重新进入答题。",
      TOKEN_REQUIRED: "参与凭证无效，请刷新页面。",
      EVENT_NOT_DRAFT: "活动已开始，不能修改设置。",
      QUESTIONS_NOT_READY: "题目尚未配置完整。",
      NO_ELIGIBLE_PARTICIPANTS: "暂无可抽取的已答题参与者。",
      ANSWERS_COUNT_MISMATCH: "答案数量与题目数量不一致。",
      QUESTION_COUNT_INVALID: "题目数量必须是 1 至 3 道。",
      TIME_LIMIT_INVALID: "答题时间必须在 1 至 180 秒之间。",
      CODE_SPACE_EXHAUSTED: "可用编号已满，请联系工作人员。",
      EVENT_NOT_LIVE: "活动尚未开始或已结束。"
    };
    return map[message] || message;
  }

  window.DebateDB = { readConfig, saveConfig, getClient, clearConfig, friendlyError };
})();
