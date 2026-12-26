/*
 * BitMonk Creator Studio frontend
 *
 * Deployment configuration:
 * - Leave API_BASE_URL empty when the API is served from the same origin
 *   (recommended: https://airblockfz.com/api/...).
 * - For a separate API host, set it to that HTTPS origin, with no trailing
 *   slash, for example: "https://api.airblockfz.com".
 * - Never put a TikTok client secret or access token in this file.
 */
const CONFIG = Object.freeze({
  API_BASE_URL: 'https://bitmonk-tiktok-api.airblock2026-e39.workers.dev',
  APP_HOME_PATH: "/bitmonk-creator-studio/",
  CALLBACK_PATH: "/bitmonk-creator-studio/oauth/callback.html",
  STATUS_POLL_INTERVAL_MS: 3000,
  STATUS_POLL_MAX_ATTEMPTS: 40
});

const PRIVACY_LABELS = {
  PUBLIC_TO_EVERYONE: "Everyone",
  MUTUAL_FOLLOW_FRIENDS: "Friends",
  FOLLOWER_OF_CREATOR: "Followers",
  SELF_ONLY: "Only me"
};

const state = {
  user: null,
  creatorInfo: null,
  videoFile: null,
  publishId: null,
  pollingTimer: null
};

function apiUrl(path) {
  return `${CONFIG.API_BASE_URL}${path}`;
}

async function apiJson(path, options = {}) {
  const response = await fetch(apiUrl(path), {
    credentials: "include",
    headers: { "Accept": "application/json", ...(options.headers || {}) },
    ...options
  });
  const data = await response.json().catch(() => ({}));
  if (!response.ok) {
    const message = data.message || data.error || `Request failed (${response.status})`;
    throw new Error(message);
  }
  return data;
}

function showNotice(message, type = "success") {
  const notice = document.getElementById("notice");
  if (!notice) return;
  notice.textContent = message;
  notice.className = `notice${type === "error" ? " is-error" : type === "warning" ? " is-warning" : ""}`;
  notice.hidden = false;
  notice.scrollIntoView({ behavior: "smooth", block: "nearest" });
}

function hideNotice() {
  const notice = document.getElementById("notice");
  if (notice) notice.hidden = true;
}

async function startTikTokLogin() {
  hideNotice();
  const buttons = document.querySelectorAll("#headerLoginBtn,#heroLoginBtn,#panelLoginBtn");
  buttons.forEach((button) => { button.disabled = true; });
  try {
    // The backend creates the TikTok authorize URL and stores a one-time
    // OAuth state value in a secure, HttpOnly cookie.
    const data = await apiJson("/api/auth-url");
    if (!data.authorize_url) throw new Error("The server did not return a TikTok login URL.");
    window.location.assign(data.authorize_url);
  } catch (error) {
    showNotice(`TikTok login could not start: ${error.message}. Please try again in a moment.`, "error");
    buttons.forEach((button) => { button.disabled = false; });
  }
}

function formatDuration(seconds) {
  if (!Number.isFinite(seconds)) return "—";
  if (seconds < 60) return `${seconds} seconds`;
  const minutes = Math.round(seconds / 60);
  return `${minutes} minute${minutes === 1 ? "" : "s"}`;
}

function renderAccount() {
  const signedOut = document.getElementById("signedOutState");
  const signedIn = document.getElementById("signedInState");
  const status = document.getElementById("connectionStatus");
  const header = document.getElementById("headerAccount");
  if (!signedOut || !signedIn || !status || !header) return;

  if (!state.user) {
    signedOut.hidden = false;
    signedIn.hidden = true;
    status.className = "status-pill is-offline";
    status.innerHTML = '<span class="dot"></span><span>Not connected</span>';
    header.innerHTML = '<button id="headerLoginBtn" class="btn btn-dark" type="button">Log in with TikTok</button>';
    document.getElementById("headerLoginBtn").addEventListener("click", startTikTokLogin);
    updatePublishButton();
    return;
  }

  signedOut.hidden = true;
  signedIn.hidden = false;
  status.className = "status-pill is-online";
  status.innerHTML = '<span class="dot"></span><span>Connected to TikTok</span>';

  const displayName = state.user.display_name || state.creatorInfo?.creator_nickname || "TikTok creator";
  const username = state.creatorInfo?.creator_username || state.user.username || "";
  document.getElementById("creatorName").textContent = displayName;
  document.getElementById("creatorUsername").textContent = username ? `@${username}` : "TikTok account connected";

  const avatarUrl = state.user.avatar_url || state.creatorInfo?.creator_avatar_url;
  const avatar = document.getElementById("creatorAvatar");
  const fallback = document.getElementById("creatorAvatarFallback");
  if (avatarUrl) {
    avatar.src = avatarUrl;
    avatar.hidden = false;
    fallback.hidden = true;
  } else {
    avatar.hidden = true;
    fallback.hidden = false;
    fallback.textContent = displayName.trim().charAt(0).toUpperCase() || "B";
  }

  const options = state.creatorInfo?.privacy_level_options || [];
  document.getElementById("maxDuration").textContent = formatDuration(state.creatorInfo?.max_video_post_duration_sec);
  document.getElementById("privacySummary").textContent = options.length
    ? options.map((value) => PRIVACY_LABELS[value] || value).join(", ")
    : "Loaded after login";

  header.innerHTML = `<span class="status-pill is-online"><span class="dot"></span><span>${username ? "@" + escapeHtml(username) : "Connected"}</span></span>`;
  applyCreatorRestrictions();
  updatePublishButton();
}

function escapeHtml(value) {
  return String(value).replace(/[&<>"']/g, (char) => ({
    "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#039;"
  }[char]));
}

function applyCreatorRestrictions() {
  const info = state.creatorInfo;
  if (!info) return;

  const select = document.getElementById("privacySelect");
  const options = info.privacy_level_options || [];
  if (select && options.length) {
    const previous = select.value;
    select.innerHTML = options.map((value) =>
      `<option value="${escapeHtml(value)}">${escapeHtml(PRIVACY_LABELS[value] || value)}</option>`
    ).join("");
    select.value = options.includes(previous) ? previous : (options.includes("SELF_ONLY") ? "SELF_ONLY" : options[0]);
  }

  const restrictions = [
    ["allowComment", info.comment_disabled],
    ["allowDuet", info.duet_disabled],
    ["allowStitch", info.stitch_disabled]
  ];
  restrictions.forEach(([id, disabled]) => {
    const input = document.getElementById(id);
    if (!input) return;
    input.disabled = Boolean(disabled);
    if (disabled) input.checked = false;
    input.closest("label").title = disabled ? "Disabled in your TikTok creator settings" : "";
  });
}

async function loadAccount(showErrors = false) {
  try {
    const [me, creator] = await Promise.all([
      apiJson("/api/me"),
      apiJson("/api/creator-info")
    ]);
    state.user = me.user || me;
    state.creatorInfo = creator.creator || creator;
  } catch (error) {
    state.user = null;
    state.creatorInfo = null;
    if (showErrors) showNotice(`Account information could not be loaded: ${error.message}`, "error");
  }
  renderAccount();
}

function formatBytes(bytes) {
  if (bytes < 1024) return `${bytes} B`;
  const units = ["KB", "MB", "GB"];
  let value = bytes / 1024;
  let unit = units[0];
  for (let i = 1; i < units.length && value >= 1024; i += 1) {
    value /= 1024;
    unit = units[i];
  }
  return `${value.toFixed(value >= 10 ? 1 : 2)} ${unit}`;
}

function setVideoFile(file) {
  const input = document.getElementById("videoInput");
  const preview = document.getElementById("videoPreview");
  const empty = document.getElementById("dropEmpty");
  const meta = document.getElementById("fileMeta");

  if (!file) {
    state.videoFile = null;
    if (input) input.value = "";
    if (preview) {
      preview.pause();
      preview.removeAttribute("src");
      preview.load();
      preview.hidden = true;
    }
    if (empty) empty.hidden = false;
    if (meta) meta.hidden = true;
    updatePublishButton();
    return;
  }

  const allowed = /\.(mp4|mov|webm)$/i.test(file.name) || file.type.startsWith("video/");
  if (!allowed) {
    showNotice("Please select an MP4, MOV or WebM video file.", "error");
    return;
  }

  state.videoFile = file;
  hideNotice();
  preview.src = URL.createObjectURL(file);
  preview.hidden = false;
  empty.hidden = true;
  document.getElementById("fileName").textContent = file.name;
  document.getElementById("fileSize").textContent = formatBytes(file.size);
  meta.hidden = false;
  updatePublishButton();
}

function updatePublishButton() {
  const button = document.getElementById("publishBtn");
  const hint = document.getElementById("publishHint");
  const consent = document.getElementById("consentCheckbox");
  if (!button || !hint || !consent) return;

  const ready = Boolean(state.user && state.videoFile && consent.checked);
  button.disabled = !ready;
  if (!state.user) hint.textContent = "Log in with TikTok first, then select a video.";
  else if (!state.videoFile) hint.textContent = "Select a video to continue.";
  else if (!consent.checked) hint.textContent = "Review the post and tick the consent box to enable publishing.";
  else hint.textContent = "Ready. Publishing starts only when you press the button.";
}

function setProgress(percent, text) {
  const wrap = document.getElementById("progressWrap");
  const bar = document.getElementById("progressBar");
  const label = document.getElementById("progressText");
  const value = document.getElementById("progressPercent");
  if (!wrap || !bar || !label || !value) return;
  wrap.hidden = false;
  bar.style.width = `${Math.max(0, Math.min(100, percent))}%`;
  label.textContent = text;
  value.textContent = `${Math.round(percent)}%`;
}

function uploadPublish(formData) {
  return new Promise((resolve, reject) => {
    const xhr = new XMLHttpRequest();
    xhr.open("POST", apiUrl("/api/publish"));
    xhr.withCredentials = true;
    xhr.responseType = "json";
    xhr.upload.addEventListener("progress", (event) => {
      if (event.lengthComputable) {
        setProgress((event.loaded / event.total) * 90, "Uploading your video securely…");
      }
    });
    xhr.addEventListener("load", () => {
      const data = xhr.response || {};
      if (xhr.status >= 200 && xhr.status < 300) resolve(data);
      else reject(new Error(data.message || data.error || `Publish failed (${xhr.status})`));
    });
    xhr.addEventListener("error", () => reject(new Error("Network error while uploading the video.")));
    xhr.send(formData);
  });
}

function statusCopy(status) {
  const normalized = String(status || "").toUpperCase();
  if (normalized === "PUBLISH_COMPLETE") {
    return ["Published successfully", "TikTok has finished processing your video. Open TikTok to view the post on your profile."];
  }
  if (normalized === "SEND_TO_USER_INBOX") {
    return ["Sent to your TikTok inbox", "Open TikTok and finish posting the video from your inbox or drafts."];
  }
  if (normalized.includes("FAIL")) {
    return ["Publishing failed", "TikTok could not publish this video. Review the message below and try again."];
  }
  return ["TikTok is processing your video", "Upload complete. TikTok is processing the post; this can take a few minutes."];
}

function renderPublishStatus(data) {
  const panel = document.getElementById("resultPanel");
  if (!panel) return;
  const [title, message] = statusCopy(data.status);
  document.getElementById("resultTitle").textContent = title;
  document.getElementById("resultMessage").textContent = data.message || message;
  document.getElementById("publishIdText").textContent = state.publishId ? `Publish ID: ${state.publishId}` : "";
  panel.hidden = false;
  panel.scrollIntoView({ behavior: "smooth", block: "nearest" });
}

async function checkPublishStatus() {
  if (!state.publishId) return null;
  const data = await apiJson(`/api/status/${encodeURIComponent(state.publishId)}`);
  renderPublishStatus(data);
  return data;
}

function pollPublishStatus() {
  window.clearTimeout(state.pollingTimer);
  let attempts = 0;
  const poll = async () => {
    attempts += 1;
    try {
      const data = await checkPublishStatus();
      const status = String(data?.status || "").toUpperCase();
      if (["PUBLISH_COMPLETE", "SEND_TO_USER_INBOX"].includes(status) || status.includes("FAIL")) return;
    } catch (error) {
      renderPublishStatus({ status: "PROCESSING", message: `Status check is temporarily unavailable: ${error.message}` });
    }
    if (attempts < CONFIG.STATUS_POLL_MAX_ATTEMPTS) {
      state.pollingTimer = window.setTimeout(poll, CONFIG.STATUS_POLL_INTERVAL_MS);
    }
  };
  state.pollingTimer = window.setTimeout(poll, 1200);
}

async function handlePublish(event) {
  event.preventDefault();
  if (!state.user || !state.videoFile) return;

  const button = document.getElementById("publishBtn");
  const caption = document.getElementById("captionInput").value.trim();
  const privacy = document.getElementById("privacySelect").value;
  const coverSeconds = Number(document.getElementById("coverTimestampInput").value || 0);

  const formData = new FormData();
  formData.append("video", state.videoFile);
  formData.append("title", caption);
  formData.append("privacy_level", privacy);
  formData.append("disable_comment", String(!document.getElementById("allowComment").checked));
  formData.append("disable_duet", String(!document.getElementById("allowDuet").checked));
  formData.append("disable_stitch", String(!document.getElementById("allowStitch").checked));
  formData.append("brand_organic_toggle", String(document.getElementById("brandOrganicToggle").checked));
  formData.append("brand_content_toggle", String(document.getElementById("brandContentToggle").checked));
  formData.append("video_cover_timestamp_ms", String(Math.max(0, Math.round(coverSeconds * 1000))));

  button.disabled = true;
  button.textContent = "Publishing…";
  hideNotice();
  setProgress(2, "Preparing upload…");

  try {
    const data = await uploadPublish(formData);
    state.publishId = data.publish_id || data.publishId;
    if (!state.publishId) throw new Error("The server did not return a publish ID.");
    setProgress(100, "Upload complete. TikTok is processing…");
    renderPublishStatus({ status: data.status || "PROCESSING" });
    pollPublishStatus();
  } catch (error) {
    showNotice(`Publishing failed: ${error.message}`, "error");
    setProgress(0, "Upload stopped");
  } finally {
    button.textContent = "Post to TikTok";
    updatePublishButton();
  }
}

function initStudioPage() {
  if (!document.getElementById("publishForm")) return;

  ["headerLoginBtn", "heroLoginBtn", "panelLoginBtn"].forEach((id) => {
    document.getElementById(id)?.addEventListener("click", startTikTokLogin);
  });

  document.getElementById("refreshAccountBtn")?.addEventListener("click", () => loadAccount(true));
  document.getElementById("logoutBtn")?.addEventListener("click", async () => {
    try { await apiJson("/api/logout", { method: "POST" }); } catch (_) { /* Local state is cleared below. */ }
    state.user = null;
    state.creatorInfo = null;
    renderAccount();
    showNotice("This browser session has been disconnected. You can also revoke access in TikTok settings.", "warning");
  });

  const input = document.getElementById("videoInput");
  const dropZone = document.getElementById("dropZone");
  input.addEventListener("change", () => setVideoFile(input.files[0] || null));
  document.getElementById("removeVideoBtn").addEventListener("click", () => setVideoFile(null));
  ["dragenter", "dragover"].forEach((name) => dropZone.addEventListener(name, (event) => {
    event.preventDefault();
    dropZone.classList.add("is-dragging");
  }));
  ["dragleave", "drop"].forEach((name) => dropZone.addEventListener(name, (event) => {
    event.preventDefault();
    dropZone.classList.remove("is-dragging");
  }));
  dropZone.addEventListener("drop", (event) => setVideoFile(event.dataTransfer.files[0] || null));

  const caption = document.getElementById("captionInput");
  caption.addEventListener("input", () => {
    document.getElementById("captionCount").textContent = `${caption.value.length} / 2200`;
  });
  document.getElementById("consentCheckbox").addEventListener("change", updatePublishButton);
  document.getElementById("publishForm").addEventListener("submit", handlePublish);
  document.getElementById("checkStatusBtn").addEventListener("click", async () => {
    try { await checkPublishStatus(); }
    catch (error) { showNotice(`Status check failed: ${error.message}`, "error"); }
  });
  document.getElementById("newPostBtn").addEventListener("click", () => {
    document.getElementById("resultPanel").hidden = true;
    document.getElementById("progressWrap").hidden = true;
    document.getElementById("consentCheckbox").checked = false;
    setVideoFile(null);
    document.getElementById("studio").scrollIntoView({ behavior: "smooth" });
  });

  const params = new URLSearchParams(window.location.search);
  if (params.get("connected") === "1") {
    showNotice("TikTok account connected. Your creator profile and privacy options are shown in the studio.");
    window.history.replaceState({}, "", window.location.pathname + window.location.hash);
  } else if (params.get("error")) {
    showNotice(`TikTok connection was not completed: ${params.get("error")}`, "error");
    window.history.replaceState({}, "", window.location.pathname + window.location.hash);
  }

  loadAccount(false);
}

async function initCallbackPage() {
  const title = document.getElementById("callbackTitle");
  if (!title) return;
  const message = document.getElementById("callbackMessage");
  const errorBox = document.getElementById("callbackError");
  const spinner = document.getElementById("callbackSpinner");
  const returnLink = document.getElementById("callbackReturn");
  const params = new URLSearchParams(window.location.search);
  const code = params.get("code");
  const oauthState = params.get("state");
  const oauthError = params.get("error_description") || params.get("error");

  // Remove the one-time code from the visible URL as soon as it is read.
  window.history.replaceState({}, "", window.location.pathname);

  try {
    if (oauthError) throw new Error(oauthError);
    if (!code) throw new Error("TikTok did not return an authorization code.");
    const data = await apiJson("/api/exchange", {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ code, state: oauthState })
    });
    title.textContent = "TikTok account connected";
    const username = data.user?.username || data.creator?.creator_username;
    message.textContent = username
      ? `Connected as @${username}. Returning to Creator Studio…`
      : "Connection complete. Returning to Creator Studio…";
    spinner.hidden = true;
    window.setTimeout(() => {
      window.location.assign(`${CONFIG.APP_HOME_PATH}?connected=1#studio`);
    }, 900);
  } catch (error) {
    spinner.hidden = true;
    title.textContent = "Connection could not be completed";
    message.textContent = "No video was uploaded. Return to Creator Studio and try logging in again.";
    errorBox.textContent = error.message;
    errorBox.hidden = false;
    returnLink.href = `${CONFIG.APP_HOME_PATH}#studio`;
    returnLink.hidden = false;
  }
}

document.addEventListener("DOMContentLoaded", () => {
  initStudioPage();
  initCallbackPage();
});
