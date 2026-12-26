const COMMUNITY_FILE_DELETE_CLASS = "rounded-lg hover:bg-red-100 cursor-pointer";
const COMMUNITY_COMMENT_FILE_DELETE_CLASS = "size-4 min-size-4 max-size-4 rounded-lg hover:bg-red-100 cursor-pointer";
const COMMUNITY_PAGE_SIZE = 10;
const COMMUNITY_CARD_PAGE_SIZE = 5;
const COMMUNITY_CARD_FETCH_ATTEMPTS = 3;
const COMMUNITY_CARD_RETRY_BASE_MS = 180;
const COMMUNITY_PARTIAL_RETRY_MS = 16e3;
const COMMUNITY_PARTIAL_RECOVERY_MS = 45e3;
const COMMUNITY_CACHE_PENDING_GAP_MS = 1e3;
const COMMUNITY_CACHE_PENDING_FOLLOWUPS = 32;
const COMMUNITY_CARD_MAX_CONCURRENCY = 3;
const COMMUNITY_PAGE_CACHE_TTL_MS = 9e4;
const COMMUNITY_COMMENT_DELETE_TOMBSTONE_MS = 3e5;
const COMMUNITY_TABBED_URLS = ["all", "free", "rcommunity", "notebook", "mine", "commented"];
const COMMUNITY_BOARD_CARD_KEYS = ["free", "notebook", "rcommunity"];
let header_title = "";
let header_subtitle = communityT("\uCEE4\uBBA4\uB2C8\uD2F0");
const communityArticlePageCache = {};
const communityArticlePrefetching = {};
const communityCardLastGood = {};
const communitySidebarRequests = {};
let communityLocaleEpoch = 0;
function communityDisplayLocale() {
  return window.WebRI18n && window.WebRI18n.language || "ko";
}
function communityT(source, vars = {}) {
  const i18n = window.WebRI18n;
  const translated = i18n && typeof i18n.t === "function" ? i18n.t(source, vars) : source;
  const template = typeof translated === "string" && translated ? translated : source;
  return template.replace(/\{([A-Za-z0-9_]+)\}/g, (match, key) => Object.hasOwn(vars, key) ? String(vars[key]) : match);
}
function communityUILocaleSignature() {
  return communityDisplayLocale() + "|" + communityT("\uC790\uC720\uAC8C\uC2DC\uD310");
}
const communityState = {
  page_num: 1,
  displayLocale: communityDisplayLocale(),
  uiLocaleSignature: "",
  article_counter: 0,
  toggle_page: false,
  toggle_click_submit: false,
  articleData: null,
  commentData: null,
  commentUpper: [],
  articleEditor: null,
  commentEditors: {},
  articleFile: null,
  articleFiles: [],
  commentFiles: {},
  deletedCommentIDs: {},
  listScrollBound: false,
  searchText: "",
  searchScope: "title",
  sourceGroup: "",
  cardPages: { free: 1, notebook: 1, rcommunity: 1 },
  cardCounters: { free: 0, notebook: 0, rcommunity: 0 }
};
function getCommunityMode() {
  if (typeof mode === "undefined" || mode == null || mode === "None") {
    return "";
  }
  return String(mode).trim().toLowerCase();
}
function normalizeCommunityRoute() {
  if (typeof sub === "undefined") {
    sub = "";
  }
  if (sub == null || sub === "None" || String(sub).trim().toLowerCase() === "undefined" || String(sub).trim().toLowerCase() === "null") {
    sub = "";
  }
  if (typeof orderID !== "undefined" && (orderID === "None" || orderID === "")) {
    orderID = null;
  }
  if (typeof url === "undefined" || url == null || url === "None" || url === "") {
    url = "free";
  }
  try {
    const pathname = window.location && window.location.pathname ? window.location.pathname : "";
    const query = new URLSearchParams(window.location && window.location.search ? window.location.search : "");
    if (pathname === "/community" || pathname === "/community/") {
      url = "all";
    }
    const initialSourceGroup = normalizeRCommunitySourceGroup(query.get("source_group") || query.get("source_filter") || sourceTypeToRCommunitySourceGroup(query.get("source_type") || ""));
    if (initialSourceGroup) {
      url = "rcommunity";
      communityState.sourceGroup = initialSourceGroup;
    }
    communityState.searchScope = normalizeCommunitySearchScope(query.get("search_scope") || query.get("scope") || communityState.searchScope);
    communityState.searchText = String(query.get("q") || query.get("search") || "").trim();
  } catch (e) {
  }
  header_title = getCommunityHeaderTitle(url);
  header_subtitle = communityT("\uCEE4\uBBA4\uB2C8\uD2F0");
  init_url = getCommunityBaseUrl(url);
}
function getCommunityBaseUrl(boardUrl) {
  if (boardUrl == null || boardUrl === "" || boardUrl === "None" || boardUrl === "all" || boardUrl === "free" || boardUrl === "mine" || boardUrl === "commented") {
    return "/community/";
  }
  return "/community/" + boardUrl + "/";
}
function syncCommunityReadContext(article) {
  const rawCategory = String(article && (article.category_url || article.article_category_url) || "").trim().toLowerCase();
  const knownCategory = ["free", "visitor", "rblogger", "rproject", "rcommunity", "notebook"].includes(rawCategory) ? rawCategory : "free";
  url = knownCategory;
  sub = "";
  if (typeof window !== "undefined") {
    window.url = knownCategory;
    window.sub = "";
  }
  header_title = getCommunityHeaderTitle(knownCategory);
  init_url = getCommunityBaseUrl(knownCategory);
}
function getCommunityHeaderTitle(boardUrl) {
  if (boardUrl === "all") {
    return communityT("\uCEE4\uBBA4\uB2C8\uD2F0");
  }
  if (boardUrl === "free") {
    return communityT("\uC790\uC720 \uAC8C\uC2DC\uD310 / \uBB3B\uACE0 \uB2F5\uD558\uAE30");
  }
  if (boardUrl === "rblogger") {
    return "R-Blogger";
  }
  if (boardUrl === "rproject") {
    return communityT("R Project 소식");
  }
  if (boardUrl === "notebook") {
    return "Web-R Notebook";
  }
  if (boardUrl === "rcommunity") {
    return "R Community";
  }
  if (boardUrl === "mine") {
    return communityT("\uB0B4\uAC00 \uC4F4 \uAE00");
  }
  if (boardUrl === "commented") {
    return communityT("\uB0B4\uAC00 \uB313\uAE00\uC744 \uC4F4 \uAE00");
  }
  if (boardUrl === "visitor") {
    return communityT("\uAC00\uC785 \uC778\uC0AC / \uBC29\uBA85\uB85D");
  }
  return communityT("\uCEE4\uBBA4\uB2C8\uD2F0");
}
function isTabbedCommunityUrl(boardUrl = url) {
  return COMMUNITY_TABBED_URLS.includes(boardUrl);
}
function getSidebarTag() {
  return normalizedCommunityTag();
}
function sleepCommunitySidebar(ms) {
  return new Promise((resolve) => setTimeout(resolve, ms));
}
function isCommunitySidebarPending(data) {
  return !!(data && typeof data === "object" && data.pending === true);
}
function isCommunityArticleListPending(data) {
  return !data || typeof data !== "object" || data.ok === false || data.pending === true;
}
function isCommunityArticleListPartial(data) {
  return !!(data && typeof data === "object" && !isCommunityArticleListPending(data) && (data.partial === true || data.complete === false));
}
function isCommunityArticleListIncomplete(data) {
  return isCommunityArticleListPending(data) || isCommunityArticleListPartial(data);
}
function isCommunityArticleListRetryablePartial(data) {
  return !!(data && data.ok === true && data.partial === true && data.complete === false &&
    Array.isArray(data.unavailable_sections) && data.unavailable_sections.length === 1 &&
    data.unavailable_sections[0] === "article-feed" && data.list && typeof data.list === "object" &&
    !Array.isArray(data.list) && data.count && Number.isSafeInteger(data.count.cnt) && data.count.cnt >= 0);
}
function isCommunityArticleListCachePending(data) {
  return !!(data && !Array.isArray(data) && data.ok === false && data.pending === true &&
    data.message === "게시글 목록을 일시적으로 불러오지 못했습니다. 잠시 후 다시 시도해 주세요." &&
    Object.keys(data).sort().join(",") === "count,list,message,ok,pending" &&
    data.count && !Array.isArray(data.count) && data.count.cnt === 0 && Object.keys(data.count).join(",") === "cnt" &&
    data.list && typeof data.list === "object" && !Array.isArray(data.list) && Object.keys(data.list).length === 0);
}
function communityArticleListPendingMessage(data) {
  const message = data && typeof data.message === "string" ? data.message.trim() : "";
  if (message === "게시글 목록을 일시적으로 불러오지 못했습니다. 잠시 후 다시 시도해 주세요.") {
    return communityT(message);
  }
  return message || communityT("\uAC8C\uC2DC\uAE00 \uBAA9\uB85D\uC744 \uC77C\uC2DC\uC801\uC73C\uB85C \uBD88\uB7EC\uC624\uC9C0 \uBABB\uD588\uC2B5\uB2C8\uB2E4. \uC7A0\uC2DC \uD6C4 \uB2E4\uC2DC \uC2DC\uB3C4\uD574 \uC8FC\uC138\uC694.");
}
function communityArticleListPartialMessage(data) {
  const message = data && typeof data.message === "string" ? data.message.trim() : "";
  if (message === "일부 커뮤니티 자료를 일시적으로 불러오지 못했습니다.") {
    return communityT(message);
  }
  return message || communityT("\uD655\uC778\uB41C \uAC8C\uC2DC\uAE00\uB9CC \uBCF4\uC5EC\uB4DC\uB9BD\uB2C8\uB2E4. \uC804\uCCB4 \uBAA9\uB85D\uC740 \uC7A0\uC2DC \uD6C4 \uB2E4\uC2DC \uD655\uC778\uD574 \uC8FC\uC138\uC694.");
}
function communitySidebarRows(data, limit) {
  if (isCommunitySidebarPending(data)) {
    return [];
  }
  const rows = Object.values(data || {}).filter((item) => item && typeof item === "object" && item.pending !== true);
  const maxItems = Number(limit || 0);
  return maxItems > 0 ? rows.slice(0, maxItems) : rows;
}
function communitySidebarOwnerKey(includeViewer = true) {
  const scope = [getSidebarTag(), normalizedCommunityTagSub(), communityLocaleEpoch,
    communityDisplayLocale(), getCommunityMode(), window.location.pathname, communitySearchText(),
    communitySearchScope(), communitySourceGroup(), typeof gv_username === "undefined" ? "" : String(gv_username || "")];
  return JSON.stringify(includeViewer ? [...scope, String(window.gv_role || ""), !!window.gv_is_admin] : scope);
}
function currentCommunitySidebar(state) {
  return communitySidebarRequests[state.id] === state && !state.cancelled &&
    state.key === communitySidebarOwnerKey() && document.getElementById(state.id) === state.target;
}
function handoffCommunitySidebarViewer(state) {
  if (communitySidebarRequests[state.id] !== state || state.cancelled || state.expired ||
      document.getElementById(state.id) !== state.target || state.scope !== communitySidebarOwnerKey(false) ||
      state.key === communitySidebarOwnerKey()) return false;
  state.key = communitySidebarOwnerKey();
  state.controller.abort();
  return true;
}
function cancelCommunitySidebar(state) {
  if (!state) return;
  state.cancelled = true;
  state.controller.abort();
  window.clearTimeout(state.timer);
  window.clearInterval(state.ownerTimer);
  window.clearTimeout(state.retryTimer);
  if (state.retryResolve) state.retryResolve();
  if (state.cancelResolve) state.cancelResolve({ ok: false, sidebar_cancelled: true });
  if (document.getElementById(state.id) === state.target) state.target.setAttribute("aria-busy", "false");
}
window.addEventListener("pagehide", () => Object.values(communitySidebarRequests).forEach(cancelCommunitySidebar));
window.addEventListener("popstate", () => Object.values(communitySidebarRequests).forEach(cancelCommunitySidebar));
function completeCommunitySidebarPayload(data) {
  return !!(data && typeof data === "object" && !Array.isArray(data) &&
    Object.entries(data).every(([key, row]) => /^\d+$/.test(key) && row && typeof row === "object" &&
      !Array.isArray(row) && !row.pending && row.ok !== false));
}
async function fetchCommunitySidebarJSON(endpoint, requestData, state, retryCount = 2) {
  for (let attempt = 0; attempt <= retryCount && currentCommunitySidebar(state) && !state.expired; attempt += 1) {
    try {
      state.controller = new AbortController();
      const owner = state.key;
      const response = await fetch(endpoint, {
        method: "POST",
        headers: { "X-CSRFToken": getCookie("csrftoken") },
        body: requestData,
        signal: state.controller.signal
      });
      if ((!currentCommunitySidebar(state) && !handoffCommunitySidebarViewer(state)) || state.expired) break;
      if (response.status === 401 || response.status === 403) {
        return { ok: false, sidebar_error: true, access_denied: true };
      }
      const data = await response.json().catch(() => null);
      if ((!currentCommunitySidebar(state) && !handoffCommunitySidebarViewer(state)) || state.expired) break;
      // The header resolves identity after neutral first paint. Never commit a prior viewer response.
      if (owner !== state.key) continue;
      const cacheStatus = String(response.headers.get("X-WebR-Cache") || "").toLowerCase();
      if (response.ok && cacheStatus !== "pending" && completeCommunitySidebarPayload(data)) return data;
    } catch (error) {
      if ((!currentCommunitySidebar(state) && !handoffCommunitySidebarViewer(state)) || state.expired) break;
    }
    if (attempt < retryCount && currentCommunitySidebar(state) && !state.expired) {
      await new Promise((resolve) => {
        state.retryResolve = resolve;
        state.retryTimer = window.setTimeout(resolve, COMMUNITY_SIDEBAR_RETRY_DELAY_MS);
      });
      state.retryResolve = null;
      state.retryTimer = null;
    }
  }
  return { ok: false, sidebar_error: true };
}
async function loadCommunitySidebarWidget(endpoint, id, title, renderItem, empty) {
  const target = document.getElementById(id);
  if (!target) return;
  const previous = communitySidebarRequests[id];
  if (previous && previous.running && currentCommunitySidebar(previous)) return previous.promise;
  cancelCommunitySidebar(previous);
  const state = { id, target, key: communitySidebarOwnerKey(), scope: communitySidebarOwnerKey(false), controller: new AbortController(),
    timer: null, ownerTimer: null, retryTimer: null, retryResolve: null, cancelResolve: null,
    cancelled: false, expired: false, running: true };
  communitySidebarRequests[id] = state;
  target.setAttribute("aria-busy", "true");
  ReactDOM.render(React.createElement("div", { role: "status", "aria-label": communityT("불러오는 중입니다.") },
    React.createElement(Div_sidelist_skeleton, { title })), target);
  const requestData = new FormData();
  requestData.append("tag", getSidebarTag());
  requestData.append("url", getSidebarTag());
  state.ownerTimer = window.setInterval(() => {
    if (!currentCommunitySidebar(state) && !handoffCommunitySidebarViewer(state)) cancelCommunitySidebar(state);
  }, 100);
  state.promise = Promise.race([
    fetchCommunitySidebarJSON(endpoint, requestData, state),
    new Promise((resolve) => { state.cancelResolve = resolve; }),
    new Promise((resolve) => { state.timer = window.setTimeout(() => {
      state.expired = true;
      state.controller.abort();
      resolve({ ok: false, sidebar_error: true });
    }, COMMUNITY_PARTIAL_RECOVERY_MS); })
  ]).then((data) => {
    if (!currentCommunitySidebar(state)) return;
    target.setAttribute("aria-busy", "false");
    ReactDOM.render(React.createElement(SidebarCard, { title, data, empty, limit: COMMUNITY_SIDEBAR_ITEM_LIMIT,
      renderItem, onRetry: () => {
        if (currentCommunitySidebar(state) && !state.running) void loadCommunitySidebarWidget(endpoint, id, title, renderItem, empty);
      } }), target);
  }).finally(() => {
    state.running = false;
    state.controller.abort();
    window.clearTimeout(state.timer);
    window.clearInterval(state.ownerTimer);
    window.clearTimeout(state.retryTimer);
    if (state.retryResolve) state.retryResolve();
  });
  return state.promise;
}
function resetListPagination() {
  communityState.page_num = 1;
  communityState.article_counter = 0;
  communityState.toggle_page = false;
  communityState.cardPages = { free: 1, notebook: 1, rcommunity: 1 };
  communityState.cardCounters = { free: 0, notebook: 0, rcommunity: 0 };
}
// UI ownership is not authorization: every server request retains fresh rights checks.
const COMMUNITY_ACTION_WINDOW_MS = 45000;
const communityActions = new Map();
const communityCommentCreateIDs = new Map();
const communityCommentPendingReceipts = new Map();
const communityArticlePendingReceipts = new Map();
function communityViewerOwnerKey() {
  return JSON.stringify([typeof gv_username === "undefined" ? "" : String(gv_username || ""),
    String(window.gv_role || ""), !!window.gv_is_admin]);
}
function communityDraftOwnerKey() {
  return JSON.stringify([location.pathname, typeof orderID === "undefined" ? "" : String(orderID || ""),
    typeof url === "undefined" ? "" : String(url || ""), communityViewerOwnerKey()]);
}
function communityActionOwnerKey() {
  return communityDraftOwnerKey() + "|" + communityLocaleEpoch + "|" + getCommunityMode();
}
function currentCommunityAction(state) {
  return !!state && communityActions.get(state.scope) === state && !state.cancelled &&
    performance.now() < state.deadline &&
    state.owner === communityActionOwnerKey() && (!state.target || document.getElementById(state.target.id) === state.target);
}
function cancelCommunityAction(state, expired = false) {
  if (!state || state.cancelled) return;
  state.expired = expired;
  state.cancelled = true;
  state.controller.abort();
  state.cancelReject?.(new DOMException("Action retired", "AbortError"));
}
function beginCommunityAction(scope, target) {
  const previous = communityActions.get(scope);
  if (previous && currentCommunityAction(previous)) return null;
  if (previous) { cancelCommunityAction(previous); finishCommunityAction(previous); }
  const state = { scope, target, owner: communityActionOwnerKey(), draftOwner: communityDraftOwnerKey(), viewer: communityViewerOwnerKey(),
    controller: new AbortController(), cancelled: false, expired: false, acknowledged: false,
    deadline: performance.now() + COMMUNITY_ACTION_WINDOW_MS };
  state.cancelPromise = new Promise((_, reject) => { state.cancelReject = reject; });
  state.cancelPromise.catch(() => {});
  communityActions.set(scope, state);
  state.timer = window.setTimeout(() => cancelCommunityAction(state, true), COMMUNITY_ACTION_WINDOW_MS);
  state.ownerTimer = window.setInterval(() => {
    if (!currentCommunityAction(state)) {
      if (state.viewer !== communityViewerOwnerKey() && state.target && document.getElementById(state.target.id) === state.target)
        retireCommunityActionRights();
      cancelCommunityAction(state);
    }
  }, 100);
  return state;
}
function finishCommunityAction(state) {
  window.clearTimeout(state.timer);
  window.clearInterval(state.ownerTimer);
  if (communityActions.get(state.scope) === state) communityActions.delete(state.scope);
}
function communityActionStillOwned(state) {
  return state.owner === communityActionOwnerKey() && (!state.target || document.getElementById(state.target.id) === state.target);
}
function communityActionMessage(state, text) {
  if (!communityActionStillOwned(state) || !state.target?.parentElement) return;
  const id = state.target.id + "_action_status";
  let status = document.getElementById(id);
  if (!status) {
    status = document.createElement("p"); status.id = id;
    status.setAttribute("data-webr-community-action-status", state.scope);
    status.setAttribute("role", "alert"); status.setAttribute("aria-live", "polite");
    status.className = "mt-2 text-sm text-gray-600";
    state.target.insertAdjacentElement("afterend", status);
  }
  status.textContent = text;
}
function retireCommunityActionRights() {
  communityActions.forEach((state) => cancelCommunityAction(state));
  communityCommentCreateIDs.clear();
  communityCommentPendingReceipts.clear();
  communityArticlePendingReceipts.clear();
  communityState.deletedCommentIDs = {};
  communityState.commentEditors = {}; communityState.commentFiles = {};
  clearCommunityDetailBody();
  const main = document.getElementById("div_main");
  if (main) ReactDOM.render(React.createElement("p", { role: "alert", class: "py-4 text-sm text-gray-600" },
    communityT("현재 계정으로 처리할 수 없습니다. 로그인과 접근 권한을 확인해 주세요.")), main);
}
async function communityActionJSON(state, endpoint, body) {
  if (!currentCommunityAction(state)) throw new DOMException("Action retired", "AbortError");
  const result = await Promise.race([state.cancelPromise, (async () => {
    const response = await fetch(endpoint, { method: "POST", headers: { "X-CSRFToken": getCookie("csrftoken") },
      body, signal: state.controller.signal });
    if (!currentCommunityAction(state)) throw new DOMException("Action retired", "AbortError");
    if ([401, 403, 404, 410].includes(response.status)) { retireCommunityActionRights(); throw new Error("Access denied"); }
    if (!response.ok) throw new Error("HTTP " + response.status);
    const data = await response.json();
    if (!currentCommunityAction(state)) throw new DOMException("Action retired", "AbortError");
    if (data?.access_denied === true || data?.denied === true || data?.withdrawn === true) {
      retireCommunityActionRights(); throw new Error("Access denied");
    }
    return data;
  })()]);
  return result;
}
function communityActionFailure(state) {
  return state.acknowledged ? communityT("내용은 저장되었습니다. 첨부 파일의 저장 상태를 확인하지 못했습니다. 현재 내용을 확인해 주세요.") :
    communityT("저장 상태를 확인하지 못했습니다. 입력 내용은 유지됩니다. 현재 내용을 확인한 뒤 같은 화면에서 다시 시도해 주세요.");
}
function communityCommentRequestID(editorKey, content, secret) {
  const key = communityDraftOwnerKey() + "|" + editorKey;
  const signature = JSON.stringify([content, secret]);
  const previous = communityCommentCreateIDs.get(key);
  if (previous && previous.signature !== signature) throw new Error(communityT("이전 댓글의 저장 상태를 먼저 확인해 주세요. 입력 내용은 유지됩니다."));
  const id = previous?.id || globalThis.crypto?.randomUUID?.();
  if (!id) throw new Error(communityT("요청 ID를 생성할 수 없습니다. 보안 연결에서 다시 시도해 주세요."));
  communityCommentCreateIDs.set(key, { id, signature });
  return id;
}
window.addEventListener("pagehide", () => {
  communityActions.forEach((state) => cancelCommunityAction(state));
  communityCommentPendingReceipts.clear();
  communityArticlePendingReceipts.clear();
  communityState.commentData = null;
  communityState.deletedCommentIDs = {};
});
function resetEditorState() {
  communityState.toggle_click_submit = false;
  communityState.articleEditor = null;
  communityState.articleData = null;
  communityState.articleFile = null;
  communityState.articleFiles = [];
  communityState.commentEditors = {};
  communityState.commentFiles = {};
  communityState.commentData = null;
  communityState.commentUpper = [];
}
function getEditorPlugins() {
  return [];
}
function createArticleEditorFallback(textarea) {
  return {
    getHTML: () => textarea ? textarea.value : "",
    setHTML: (html) => {
      if (textarea) {
        textarea.value = html || "";
      }
    }
  };
}
function createArticleEditorFallbackInHost(host, initialHTML = "") {
  if (!host) {
    return null;
  }
  host.innerHTML = "";
  const textarea = document.createElement("textarea");
  textarea.id = "txt_content";
  textarea.name = "txt_content";
  textarea.className = "w-full min-h-[500px] rounded-lg border border-gray-300 p-4 text-sm";
  textarea.setAttribute("rows", "18");
  textarea.setAttribute("placeholder", communityT("\uB0B4\uC6A9\uC744 \uC785\uB825\uD574\uC8FC\uC138\uC694."));
  textarea.value = initialHTML || "";
  host.appendChild(textarea);
  return createArticleEditorFallback(textarea);
}
function getArticleStorageKey() {
  const board = typeof url === "undefined" || url == null || url === "" || url === "None" ? "free" : url;
  const currentMode = getCommunityMode() || "write";
  const articleID = typeof orderID === "undefined" || orderID == null || orderID === "" || orderID === "None" ? "new" : orderID;
  return ["web-r", "community", board, currentMode, articleID, communityDraftOwnerKey()].join(":");
}
async function mountSolidArticleEditor(initialHTML = null) {
  const host = document.getElementById("div_editor");
  if (!host) {
    return null;
  }
  const editorOptions = {
    placeholder: communityT("\uB0B4\uC6A9\uC744 \uC785\uB825\uD574\uC8FC\uC138\uC694."),
    storageKey: getArticleStorageKey(),
    textareaID: "txt_content",
    textareaName: "txt_content",
    restoreDraft: getCommunityMode() !== "edit",
    ribbonExpanded: false
  };
  if (typeof initialHTML === "string") {
    editorOptions.html = initialHTML;
  }
  if (window.WebRSolidEditor && typeof window.WebRSolidEditor.mountHost === "function") {
    return await window.WebRSolidEditor.mountHost(host, editorOptions);
  }
  return createArticleEditorFallbackInHost(host, typeof initialHTML === "string" ? initialHTML : "");
}
function getArticleEditorHTML() {
  const currentEditor = communityState.articleEditor;
  if (window.WebRSolidEditor && typeof window.WebRSolidEditor.getHTML === "function") {
    return window.WebRSolidEditor.getHTML(currentEditor);
  }
  if (!currentEditor) {
    const textarea2 = document.getElementById("txt_content");
    return textarea2 ? textarea2.value : "";
  }
  if (typeof currentEditor.__hostMirrorNow === "function") {
    return currentEditor.__hostMirrorNow(true);
  }
  if (typeof currentEditor.getHTML === "function") {
    return currentEditor.getHTML();
  }
  const textarea = document.getElementById("txt_content");
  return textarea ? textarea.value : "";
}
function setArticleEditorHTML(html) {
  const currentEditor = communityState.articleEditor;
  if (window.WebRSolidEditor && typeof window.WebRSolidEditor.setHTML === "function") {
    if (window.WebRSolidEditor.setHTML(currentEditor, html)) {
      return;
    }
  }
  if (currentEditor && typeof currentEditor.setHTML === "function") {
    currentEditor.setHTML(html || "");
    if (typeof currentEditor.__hostMirrorNow === "function") {
      currentEditor.__hostMirrorNow(true);
    }
    return;
  }
  const textarea = document.getElementById("txt_content");
  if (textarea) {
    textarea.value = html || "";
  }
}
function isArticleContentEmpty(html) {
  if (window.WebRSolidEditor && typeof window.WebRSolidEditor.isEmpty === "function") {
    return window.WebRSolidEditor.isEmpty(html);
  }
  const raw = String(html || "").trim();
  if (!raw) {
    return true;
  }
  if (/<(img|video|audio|iframe|table|pre|code|figure|hr|math|svg)\b/i.test(raw)) {
    return false;
  }
  return raw.replace(/<br\s*\/?>/gi, "").replace(/&nbsp;/gi, " ").replace(/<[^>]*>/g, "").trim() === "";
}
function getFileHref(raw) {
  raw = String(raw || "").trim();
  if (!raw) {
    return "";
  }
  if (raw.startsWith("http://") || raw.startsWith("https://")) {
    return raw;
  }
  const normalizedPath = raw.startsWith("/") ? raw : "/" + raw;
  return window.location.protocol + "//" + window.location.host + normalizedPath;
}
function normalizeAttachmentList(data) {
  const fromArray = Array.isArray(data && data.attachments) ? data.attachments : [];
  const attachments = fromArray.map((item) => {
    const fileURL = item.file_url || item.url_file || "";
    const fileName = item.file_name || item.origin_file_name || fileURL;
    return {
      uuid: item.uuid || "",
      file_url: fileURL,
      url_file: fileURL,
      file_name: fileName,
      origin_file_name: fileName
    };
  }).filter((item) => item.file_url || item.file_name);
  if (attachments.length === 0 && data && data.file_url) {
    attachments.push({
      uuid: data.uuid_file || "",
      file_url: data.file_url,
      url_file: data.file_url,
      file_name: data.file_name || data.file_url,
      origin_file_name: data.file_name || data.file_url
    });
  }
  return attachments;
}
function queuedArticleFiles() {
  return communityState.articleFiles || [];
}
function queuedCommentFiles(commentId) {
  const key = commentId == null ? "new" : String(commentId);
  return communityState.commentFiles && communityState.commentFiles[key] || [];
}
function appendQueuedFiles(currentFiles, fileList) {
  const files = Array.from(fileList || []).filter(Boolean);
  const next = currentFiles ? currentFiles.slice() : [];
  files.forEach((file) => {
    const duplicate = next.some((item) => item.name === file.name && item.size === file.size && item.lastModified === file.lastModified);
    if (!duplicate) {
      next.push(file);
    }
  });
  return next;
}
function queueArticleFiles(fileList) {
  communityState.articleFiles = appendQueuedFiles(queuedArticleFiles(), fileList);
  communityState.articleFile = null;
  renderArticleAttachmentControl();
}
function queueCommentFiles(commentId, fileList) {
  const key = commentId == null ? "new" : String(commentId);
  communityState.commentFiles[key] = appendQueuedFiles(queuedCommentFiles(key), fileList);
  renderCommentAttachmentControl(key);
}
function removeQueuedArticleFile(index) {
  communityState.articleFiles = queuedArticleFiles().filter((_, i) => i !== index);
  renderArticleAttachmentControl();
}
function removeQueuedCommentFile(commentId, index) {
  const key = commentId == null ? "new" : String(commentId);
  communityState.commentFiles[key] = queuedCommentFiles(key).filter((_, i) => i !== index);
  renderCommentAttachmentControl(key);
}
function clearQueuedArticleFiles() {
  communityState.articleFiles = [];
  communityState.articleFile = null;
  renderArticleAttachmentControl();
}
function clearQueuedCommentFiles(commentId) {
  const key = commentId == null ? "new" : String(commentId);
  communityState.commentFiles[key] = [];
  renderCommentAttachmentControl(key);
}
function AttachmentDropZone(props) {
  const target = props.target || "article";
  const commentId = props.commentId == null ? "new" : String(props.commentId);
  const inputId = target === "article" ? "id_file_upload" : "id_file_upload_" + commentId;
  const files = target === "article" ? queuedArticleFiles() : queuedCommentFiles(commentId);
  const existing = props.existing || [];
  const compact = !!props.compact;
  const onFiles = (fileList) => {
    if (target === "article") {
      queueArticleFiles(fileList);
    } else {
      queueCommentFiles(commentId, fileList);
    }
  };
  const onDrop = (event) => {
    event.preventDefault();
    event.stopPropagation();
    onFiles(event.dataTransfer ? event.dataTransfer.files : []);
  };
  const onDragOver = (event) => {
    event.preventDefault();
    event.stopPropagation();
  };
  const onRemove = (index) => {
    if (target === "article") {
      removeQueuedArticleFile(index);
    } else {
      removeQueuedCommentFile(commentId, index);
    }
  };
  return /* @__PURE__ */ React.createElement(
    "div",
    {
      class: (compact ? "p-3" : "p-4") + " w-full rounded-lg border border-dashed border-blue-300 bg-blue-50/40",
      onDrop,
      onDragOver
    },
    /* @__PURE__ */ React.createElement(
      "input",
      {
        type: "file",
        name: inputId,
        id: inputId,
        accept: "*",
        class: "hidden",
        multiple: true,
        onChange: (event) => {
          onFiles(event.target.files);
          event.target.value = "";
        }
      }
    ),
    /* @__PURE__ */ React.createElement("div", { class: "flex flex-col items-start gap-3 md:flex-row md:items-center md:justify-between" }, /* @__PURE__ */ React.createElement("div", { class: "text-sm text-gray-700" }, /* @__PURE__ */ React.createElement("p", { class: "font-semibold" }, communityT("\uD30C\uC77C\uC744 \uB04C\uC5B4\uB2E4 \uB193\uAC70\uB098 \uC120\uD0DD\uD574\uC8FC\uC138\uC694.")), /* @__PURE__ */ React.createElement("p", { class: "text-xs text-gray-500" }, communityT("\uC5EC\uB7EC \uD30C\uC77C\uC744 \uD55C \uBC88\uC5D0 \uCCA8\uBD80\uD560 \uC218 \uC788\uC2B5\uB2C8\uB2E4."))), /* @__PURE__ */ React.createElement(
      "button",
      {
        type: "button",
        class: "flex flex-row justify-center items-center py-1.5 px-4 text-white bg-blue-700 font-medium rounded-lg text-center text-sm w-fit hover:bg-blue-800 focus:ring-4 focus:outline-none focus:ring-blue-300",
        onClick: () => {
          const input = document.getElementById(inputId);
          if (input)
            input.click();
        }
      },
      /* @__PURE__ */ React.createElement("img", { src: "https://cdn.jsdelivr.net/gh/statground/web-R_CDN@f3e464e95616fa13712baa6adbbb0b6cda7ee821/images/svg/file_upload.svg", class: "w-4 h-4 mr-2" }),
      communityT("\uD30C\uC77C \uC120\uD0DD")
    )),
    existing.length > 0 && /* @__PURE__ */ React.createElement("div", { class: "mt-3 space-y-1" }, existing.map((file, index) => /* @__PURE__ */ React.createElement(
      "a",
      {
        key: "existing_" + index,
        href: getFileHref(file.file_url || file.url_file),
        target: "_blank",
        class: "block w-fit text-xs text-gray-600 hover:underline"
      },
      communityT("\uAE30\uC874 \uCCA8\uBD80: "),
      file.file_name || file.origin_file_name || file.file_url
    ))),
    files.length > 0 && /* @__PURE__ */ React.createElement("div", { class: "mt-3 flex flex-col gap-2" }, files.map((file, index) => /* @__PURE__ */ React.createElement("div", { key: file.name + "_" + index, class: "flex flex-row justify-between items-center gap-2 rounded-md bg-white border border-blue-100 px-3 py-2 text-sm" }, /* @__PURE__ */ React.createElement("span", { class: "truncate" }, file.name), /* @__PURE__ */ React.createElement("button", { type: "button", class: "text-xs text-red-600 hover:underline", onClick: () => onRemove(index) }, communityT("\uC0AD\uC81C")))))
  );
}
function renderArticleAttachmentControl() {
  const host = document.getElementById("div_article_file_control");
  if (!host) {
    return;
  }
  const existing = communityState.articleData ? normalizeAttachmentList(communityState.articleData) : [];
  ReactDOM.render(/* @__PURE__ */ React.createElement(AttachmentDropZone, { target: "article", existing }), host);
}
function renderCommentAttachmentControl(commentId) {
  const key = commentId == null ? "new" : String(commentId);
  ["div_comment_file_control_" + key, "div_comment_edit_file_control_" + key].forEach((hostID) => {
    const host = document.getElementById(hostID);
    if (!host) {
      return;
    }
    ReactDOM.render(/* @__PURE__ */ React.createElement(AttachmentDropZone, { target: "comment", commentId: key, compact: true }), host);
  });
}
async function uploadQueuedFiles(files, options = {}) {
  const uploadFiles = Array.from(files || []).filter(Boolean);
  for (let index = 0; index < uploadFiles.length; index += 1) {
    const formData = new FormData();
    formData.append("file_input", uploadFiles[index]);
    formData.append("host", window.location.href.toString());
    formData.append("note", options.note || "Article");
    formData.append("active", 1);
    formData.append("attachment_scope", options.scope || "");
    formData.append("attachment_order", index);
    if (options.articleUUID) {
      formData.append("uuid_article", options.articleUUID);
    }
    if (options.commentUUID) {
      formData.append("uuid_comment", options.commentUUID);
    }
    const result = await communityActionJSON(options.state, "/blank/ajax_file_upload/", formData);
    if (!result || result.error || result.checker === "ERROR" || result.ok === false) throw new Error("Upload not acknowledged");
    // Remove only this acknowledged file; later queued files and failed uploads stay.
    if (options.scope === "article") communityState.articleFiles = queuedArticleFiles().filter((file) => file !== uploadFiles[index]);
    else if (options.scope === "comment") {
      Object.keys(communityState.commentFiles).forEach((key) => {
        communityState.commentFiles[key] = queuedCommentFiles(key).filter((file) => file !== uploadFiles[index]);
      });
    }
  }
}
function createCommentEditorFallbackInHost(host, commentId, initialHTML = "") {
  if (!host) {
    return null;
  }
  const existing = findCommentFallbackTextarea(host, commentId);
  if (existing) {
    if (!existing.value && initialHTML) {
      existing.value = initialHTML;
    }
    return createArticleEditorFallback(existing);
  }
  host.classList.add("webr-comment-editor-host");
  const textarea = document.createElement("textarea");
  textarea.id = "txt_content_comment_" + commentId + "_fallback";
  textarea.name = "txt_content_comment_" + commentId + "_fallback";
  textarea.setAttribute("data-comment-editor-fallback", "1");
  textarea.className = "w-full min-h-[220px] rounded-lg border border-gray-300 p-3 text-sm";
  textarea.setAttribute("rows", "8");
  textarea.setAttribute("placeholder", communityT("\uB313\uAE00\uC744 \uC785\uB825\uD574\uC8FC\uC138\uC694."));
  textarea.value = initialHTML || "";
  host.insertBefore(textarea, host.firstChild);
  return createArticleEditorFallback(textarea);
}
function findCommentFallbackTextarea(host, commentId = null) {
  if (!host) {
    return null;
  }
  const key = commentId == null ? "" : String(commentId);
  const textareas = Array.from(host.querySelectorAll("textarea"));
  return textareas.find((textarea) => {
    if (textarea.getAttribute("data-comment-editor-fallback") === "1") {
      return true;
    }
    if (!key) {
      return false;
    }
    return textarea.parentElement === host && (textarea.id === "txt_content_comment_" + key || textarea.id === "txt_content_comment_" + key + "_fallback");
  }) || null;
}
function getCommentSolidSlot(host, commentId) {
  if (!host) {
    return null;
  }
  const key = commentId == null ? "new" : String(commentId);
  let slot = Array.from(host.children).find((child) => child && child.getAttribute && child.getAttribute("data-comment-editor-solid-slot") === key);
  if (!slot) {
    slot = document.createElement("div");
    slot.className = "w-full";
    slot.setAttribute("data-comment-editor-solid-slot", key);
    host.appendChild(slot);
  }
  return slot;
}
function commentEditorHostHasSolidUI(host) {
  if (!host) {
    return false;
  }
  const candidates = Array.from(host.querySelectorAll(".lre-root, .lre-app, .solid-embedded-editor-host, .lre-editor, [contenteditable='true'], .ProseMirror"));
  return candidates.some((element) => {
    const style = window.getComputedStyle ? window.getComputedStyle(element) : null;
    if (style && (style.display === "none" || style.visibility === "hidden")) {
      return false;
    }
    const rect = element.getBoundingClientRect ? element.getBoundingClientRect() : null;
    return !rect || rect.width > 20 && rect.height > 40;
  });
}
function promoteSolidCommentEditor(commentId, host, solidHost, mounted) {
  const key = commentId == null ? "new" : String(commentId);
  if (!host || !solidHost || !mounted || mounted.failed || !commentEditorHostHasSolidUI(solidHost)) {
    return false;
  }
  solidHost.classList.forEach((className) => host.classList.add(className));
  host.classList.add("webr-comment-editor-host");
  const fallback = findCommentFallbackTextarea(host, key);
  if (fallback && fallback.parentNode) {
    const fallbackHTML = fallback.value || "";
    if (window.WebRSolidEditor && typeof window.WebRSolidEditor.setHTML === "function") {
      window.WebRSolidEditor.setHTML(mounted, fallbackHTML);
    }
    fallback.parentNode.removeChild(fallback);
  }
  communityState.commentEditors[key] = mounted;
  return true;
}
function scheduleSolidCommentEditorPromotion(commentId, host, solidHost, mounted, owns = () => true) {
  const promote = () => owns() && promoteSolidCommentEditor(commentId, host, solidHost, mounted);
  if (typeof requestAnimationFrame === "function") {
    requestAnimationFrame(promote);
  }
  [80, 200, 500, 1000, 1800].forEach((delay) => setTimeout(promote, delay));
}
function commentEditorHostHasInput(host, requireVisible = true) {
  if (!host) {
    return false;
  }
  const candidates = Array.from(host.querySelectorAll("textarea, [contenteditable='true'], [role='textbox'], .ProseMirror"));
  if (!requireVisible) {
    return candidates.length > 0;
  }
  return candidates.some((element) => {
    const style = window.getComputedStyle ? window.getComputedStyle(element) : null;
    if (style && (style.display === "none" || style.visibility === "hidden")) {
      return false;
    }
    const rect = element.getBoundingClientRect ? element.getBoundingClientRect() : null;
    return !rect || rect.width > 20 && rect.height > 40;
  });
}
function recoverCommentEditorIfMissing(commentId, hostID = null, initialHTML = "") {
  const key = commentId == null ? "new" : String(commentId);
  const defaultHostID = key === "new" ? "div_community_read_comment_new_form" : "div_community_read_comment_new_" + key + "_form";
  const host = document.getElementById(hostID || defaultHostID);
  if (!host || commentEditorHostHasInput(host)) {
    return null;
  }
  return createCommentEditorFallbackInHost(host, key, initialHTML || "");
}
function ensureCommentEditorInput(commentId, hostID = null, initialHTML = "") {
  const key = commentId == null ? "new" : String(commentId);
  const defaultHostID = key === "new" ? "div_community_read_comment_new_form" : "div_community_read_comment_new_" + key + "_form";
  const host = document.getElementById(hostID || defaultHostID);
  if (!host) {
    return null;
  }
  if (commentEditorHostHasSolidUI(host)) {
    return communityState.commentEditors[key] || null;
  }
  if (commentEditorHostHasInput(host)) {
    return communityState.commentEditors[key] || null;
  }
  const fallback = createCommentEditorFallbackInHost(host, key, initialHTML || "");
  if (fallback) {
    communityState.commentEditors[key] = fallback;
  }
  return fallback;
}
function scheduleCommentEditorRecovery(commentId, hostID = null, initialHTML = "", owns = () => true) {
  const key = commentId == null ? "new" : String(commentId);
  const recover = () => {
    if (owns()) ensureCommentEditorInput(key, hostID, initialHTML);
  };
  if (typeof requestAnimationFrame === "function") {
    requestAnimationFrame(recover);
  }
  [40, 120, 300, 600, 1200, 2400].forEach((delay) => setTimeout(recover, delay));
  const startedAt = Date.now();
  const intervalID = setInterval(() => {
    recover();
    if (Date.now() - startedAt > 4e3) {
      clearInterval(intervalID);
    }
  }, 250);
}
function getCommentStorageKey(commentId) {
  const board = typeof url === "undefined" || url == null || url === "" || url === "None" ? "free" : url;
  const articleID = typeof orderID === "undefined" || orderID == null || orderID === "" || orderID === "None" ? "new" : orderID;
  return ["web-r", "community", board, "comment", articleID, commentId || "new", communityDraftOwnerKey()].join(":");
}
let communityEditorMountEpoch = 0;
window.addEventListener("pagehide", () => { communityEditorMountEpoch++; });
async function mountSolidCommentEditor(commentId, initialHTML = "", hostID = null) {
  const key = commentId == null ? "new" : String(commentId);
  const defaultHostID = key === "new" ? "div_community_read_comment_new_form" : "div_community_read_comment_new_" + key + "_form";
  const host = document.getElementById(hostID || defaultHostID);
  if (!host) {
    return null;
  }
  const scope = () => JSON.stringify([communityActionOwnerKey(), location.search, document.documentElement.lang, communityEditorMountEpoch]);
  const owner = scope();
  const owns = () => owner === scope() && document.getElementById(host.id) === host && host.isConnected;
  const deadline = Date.now() + 15000;
  const textareaID = "txt_content_comment_" + key;
  const editorOptions = {
    placeholder: communityT("\uB313\uAE00\uC744 \uC785\uB825\uD574\uC8FC\uC138\uC694."),
    storageKey: getCommentStorageKey(key),
    textareaID,
    textareaName: textareaID,
    restoreDraft: !hostID,
    toolbarSize: "mini",
    ribbonExpanded: false,
    minHeight: "220px"
  };
  if (typeof initialHTML === "string") {
    editorOptions.html = initialHTML;
  }
  const fallbackEditor = ensureCommentEditorInput(key, hostID, initialHTML || "") || createCommentEditorFallbackInHost(host, key, initialHTML || "");
  if (fallbackEditor) communityState.commentEditors[key] = fallbackEditor;
  const fallbackInput = findCommentFallbackTextarea(host, key);
  const obsolete = () => {
    if (fallbackInput) { fallbackInput.value = ""; fallbackInput.remove(); }
    return null;
  };
  if (window.WebRSolidEdit && typeof window.WebRSolidEdit.ensureEditorAssets === "function") {
    const ready = await window.WebRSolidEdit.ensureEditorAssets({deadline});
    if (!owns()) return obsolete();
    if (!ready) return fallbackEditor;
  }
  if (!owns()) return obsolete();
  const remaining = deadline - Date.now();
  if (remaining <= 0) return fallbackEditor;
  editorOptions.timeoutMs = remaining;
  if (window.WebRSolidEditor && typeof window.WebRSolidEditor.mountHost === "function") {
    const solidHost = getCommentSolidSlot(host, key);
    try {
      const mounted = await window.WebRSolidEditor.mountHost(solidHost, editorOptions);
      if (!owns()) {
        if (mounted && window.WebRSolidEditor.destroy) window.WebRSolidEditor.destroy(mounted);
        solidHost.remove();
        return obsolete();
      }
      if (mounted && !mounted.failed && promoteSolidCommentEditor(key, host, solidHost, mounted)) {
        scheduleCommentEditorRecovery(key, hostID, initialHTML || "", owns);
        return mounted;
      }
      if (mounted && !mounted.failed) {
        scheduleSolidCommentEditorPromotion(key, host, solidHost, mounted, owns);
      } else if (mounted && mounted.failed && solidHost.parentNode) {
        solidHost.parentNode.removeChild(solidHost);
      }
    } catch (error) {
      console.error("[mountSolidCommentEditor] solid editor mount failed", error);
      if (solidHost && solidHost.parentNode) {
        solidHost.parentNode.removeChild(solidHost);
      }
    }
  }
  scheduleCommentEditorRecovery(key, hostID, initialHTML || "", owns);
  return fallbackEditor || ensureCommentEditorInput(key, hostID, initialHTML || "") || createCommentEditorFallbackInHost(host, key, initialHTML || "");
}
function getCommentEditorHTML(currentEditor) {
  if (currentEditor && window.WebRSolidEditor && typeof window.WebRSolidEditor.getHTML === "function") {
    const html = window.WebRSolidEditor.getHTML(currentEditor);
    if (typeof html === "string") {
      return html;
    }
  }
  if (currentEditor && typeof currentEditor.__hostMirrorNow === "function") {
    return currentEditor.__hostMirrorNow(true);
  }
  if (currentEditor && typeof currentEditor.getHTML === "function") {
    return currentEditor.getHTML();
  }
  const textarea = document.querySelector("textarea[id^='txt_content_comment_']");
  if (textarea) {
    return textarea.value || "";
  }
  return "";
}
function setCommentEditorHTML(currentEditor, html) {
  if (window.WebRSolidEditor && typeof window.WebRSolidEditor.setHTML === "function") {
    if (window.WebRSolidEditor.setHTML(currentEditor, html)) {
      return;
    }
  }
  if (currentEditor && typeof currentEditor.setHTML === "function") {
    currentEditor.setHTML(html || "");
  }
}
function isCommentContentEmpty(html) {
  return isArticleContentEmpty(html);
}
async function compressImage(blob, maxWidth = 1200, maxHeight = 1200, quality = 0.8, maxSizeKB = 500) {
  let currentQuality = quality;
  let dataUrl = await _compressImageOnce(blob, maxWidth, maxHeight, currentQuality);
  const calcSizeKB = (base64) => {
    const commaIndex = base64.indexOf(",");
    const base64Str = commaIndex >= 0 ? base64.substring(commaIndex + 1) : base64;
    const byteLength = Math.ceil(base64Str.length * 3 / 4);
    return byteLength / 1024;
  };
  let sizeKB = calcSizeKB(dataUrl);
  while (sizeKB > maxSizeKB && currentQuality > 0.3) {
    currentQuality = parseFloat((currentQuality - 0.1).toFixed(2));
    if (currentQuality <= 0.3) {
      currentQuality = 0.3;
    }
    dataUrl = await _compressImageOnce(blob, maxWidth, maxHeight, currentQuality);
    sizeKB = calcSizeKB(dataUrl);
  }
  return dataUrl;
}
function _compressImageOnce(blob, maxWidth, maxHeight, quality) {
  return new Promise((resolve, reject) => {
    try {
      const reader = new FileReader();
      reader.onload = function(e) {
        const img = new Image();
        img.onload = function() {
          let width = img.width;
          let height = img.height;
          const widthRatio = maxWidth / width;
          const heightRatio = maxHeight / height;
          const ratio = Math.min(widthRatio, heightRatio, 1);
          const targetWidth = Math.round(width * ratio);
          const targetHeight = Math.round(height * ratio);
          const canvas = document.createElement("canvas");
          const ctx = canvas.getContext("2d");
          canvas.width = targetWidth;
          canvas.height = targetHeight;
          ctx.clearRect(0, 0, targetWidth, targetHeight);
          ctx.drawImage(img, 0, 0, targetWidth, targetHeight);
          let mimeType = blob.type;
          if (mimeType !== "image/png" && mimeType !== "image/jpeg") {
            mimeType = "image/jpeg";
          }
          if (mimeType === "image/png") {
            resolve(canvas.toDataURL("image/png"));
          } else {
            resolve(canvas.toDataURL("image/jpeg", quality));
          }
        };
        img.onerror = function(err) {
          reject(err);
        };
        img.src = e.target.result;
      };
      reader.onerror = function(err) {
        reject(err);
      };
      reader.readAsDataURL(blob);
    } catch (err) {
      reject(err);
    }
  });
}
const class_span_btn_default = "flex flex-row justify-center items-center w-fit h-[20px] px-1.5 rounded-xl";
const webr_status_badge_base = "inline-flex h-[24px] min-w-[44px] items-center justify-center rounded-md px-2 text-[12px] font-extrabold leading-none";
const webr_status_badge_tones = {
  new: "bg-red-50 text-red-600",
  secret: "bg-slate-100 text-slate-700",
  my: "bg-blue-50 text-blue-700"
};
function WebRStatusBadge(props) {
  return /* @__PURE__ */ React.createElement("span", { class: `${webr_status_badge_base} ${webr_status_badge_tones[props.tone] || webr_status_badge_tones.secret}` }, props.label);
}
function Span_btn_user(props) {
  const roles = {
    "\uAD00\uB9AC\uC790": "yellow",
    "\uAE30\uC5C5\uD68C\uC6D0": "red",
    "VIP\uD68C\uC6D0": "blue",
    "\uC815\uD68C\uC6D0": "green",
    "\uC900\uD68C\uC6D0": "gray"
  };
  const role = roles[props.role] || "gray";
  return /* @__PURE__ */ React.createElement("span", { class: `${class_span_btn_default} text-xs bg-${role}-100 text-${role}-800` }, /* @__PURE__ */ React.createElement("img", { src: "https://cdn.jsdelivr.net/gh/statground/web-R_CDN@f3e464e95616fa13712baa6adbbb0b6cda7ee821/images/svg/board_user.svg", class: "w-3 h-3 mr-1" }), props.user_nickname);
}
function Span_btn_date(props) {
  return /* @__PURE__ */ React.createElement("span", { class: `${class_span_btn_default} text-xs bg-blue-100 text-blue-800` }, /* @__PURE__ */ React.createElement("img", { src: `https://cdn.jsdelivr.net/gh/statground/web-R_CDN@f3e464e95616fa13712baa6adbbb0b6cda7ee821/images/svg/calendar_${Number(props.date.split("-")[2].substr(0, 2))}.svg`, class: "w-3 h-3 mr-1" }), props.date);
}
function Span_btn_article_read(props) {
  return props.cnt_read > 0 && /* @__PURE__ */ React.createElement("span", { class: `${class_span_btn_default} text-xs bg-gray-100 text-blue-800` }, /* @__PURE__ */ React.createElement("img", { src: "https://cdn.jsdelivr.net/gh/statground/web-R_CDN@f3e464e95616fa13712baa6adbbb0b6cda7ee821/images/svg/eye.svg", class: "w-3 h-3 mr-1" }), props.cnt_read.toString().replace(/\B(?<!\.\d*)(?=(\d{3})+(?!\d))/g, ","));
}
function Span_btn_article_comment(props) {
  return props.cnt_comment > 0 && /* @__PURE__ */ React.createElement("span", { class: `${class_span_btn_default} text-xs bg-purple-100 text-blue-800` }, /* @__PURE__ */ React.createElement("img", { src: "https://cdn.jsdelivr.net/gh/statground/web-R_CDN@f3e464e95616fa13712baa6adbbb0b6cda7ee821/images/svg/comment.svg", class: "w-3 h-3 mr-1" }), props.cnt_comment.toString().replace(/\B(?<!\.\d*)(?=(\d{3})+(?!\d))/g, ","));
}
function Span_btn_article_new(props) {
  return props.toggle === 1 && /* @__PURE__ */ React.createElement(WebRStatusBadge, { tone: "new", label: "NEW" });
}
function Span_btn_article_secret(props) {
  return props.toggle === 1 && /* @__PURE__ */ React.createElement(WebRStatusBadge, { tone: "secret", label: "SECRET" });
}
function Span_btn_comment_secret(props) {
  return props.toggle === 1 && /* @__PURE__ */ React.createElement(WebRStatusBadge, { tone: "secret", label: "SECRET" });
}
function Span_btn_my_article(props) {
  return props.toggle === "writer" && /* @__PURE__ */ React.createElement(WebRStatusBadge, { tone: "my", label: "MY" });
}
function Span_btn_my_comment(props) {
  return props.toggle === "writer" && /* @__PURE__ */ React.createElement(WebRStatusBadge, { tone: "my", label: "MY" });
}
function Div_box_header(props) {
  return /* @__PURE__ */ React.createElement("div", { class: "flex w-full items-center justify-between gap-2 border-b border-slate-200 pb-2" }, /* @__PURE__ */ React.createElement("p", { class: "text-base font-bold text-slate-950" }, props.title), props.count != null && /* @__PURE__ */ React.createElement("span", { class: "rounded-full bg-slate-100 px-2 py-0.5 text-xs font-semibold text-slate-600" }, props.count));
}
function Div_sidelist_skeleton(props) {
  return /* @__PURE__ */ React.createElement("div", { id: props.id, class: "w-full" }, /* @__PURE__ */ React.createElement("div", { class: SIDEBAR_CARD_CLASS }, /* @__PURE__ */ React.createElement(Div_box_header, { title: props.title }), /* @__PURE__ */ React.createElement("div", { class: "space-y-3 animate-pulse" }, /* @__PURE__ */ React.createElement("div", { class: "h-4 bg-slate-200 rounded-full w-11/12" }), /* @__PURE__ */ React.createElement("div", { class: "h-3 bg-slate-100 rounded-full w-8/12" }), /* @__PURE__ */ React.createElement("div", { class: "h-4 bg-slate-200 rounded-full w-10/12" }), /* @__PURE__ */ React.createElement("div", { class: "h-3 bg-slate-100 rounded-full w-7/12" }))));
}
function Div_article_list_skeleton() {
  return /* @__PURE__ */ React.createElement("div", { class: "flex flex-col justify-center items-center w-full space-y-2 animate-pulse" }, /* @__PURE__ */ React.createElement("div", { class: "h-5 bg-gray-200 rounded-full w-full" }), /* @__PURE__ */ React.createElement("div", { class: "h-5 bg-gray-200 rounded-full w-full" }), /* @__PURE__ */ React.createElement("div", { class: "h-5 bg-gray-200 rounded-full w-full" }), /* @__PURE__ */ React.createElement("div", { class: "h-5 bg-gray-200 rounded-full w-full" }), /* @__PURE__ */ React.createElement("div", { class: "h-5 bg-gray-200 rounded-full w-full" }));
}
function TabButton({ active, onClick, children }) {
  const base = "px-3 py-1.5 text-xs font-bold rounded-full transition-all select-none";
  const activeCls = " bg-blue-600 text-white shadow-sm";
  const inActiveCls = " bg-gray-100 text-gray-700 hover:bg-gray-200";
  return /* @__PURE__ */ React.createElement("button", { type: "button", onClick, class: base + (active ? activeCls : inActiveCls) }, children);
}
function DivBoardTabs() {
  if (!isTabbedCommunityUrl(url)) {
    return null;
  }
  const activeTab = isTabbedCommunityUrl(url) ? url : "all";
  return /* @__PURE__ */ React.createElement("div", { class: "flex w-full flex-col gap-2 pt-2 lg:flex-row lg:items-center lg:justify-between" }, /* @__PURE__ */ React.createElement("div", { class: "flex flex-wrap items-center gap-2" }, /* @__PURE__ */ React.createElement(TabButton, { active: activeTab === "all", onClick: () => handleChangeTab("all") }, communityT("\uC804\uCCB4\uBCF4\uAE30")), /* @__PURE__ */ React.createElement(TabButton, { active: activeTab === "free", onClick: () => handleChangeTab("free") }, communityT("\uC790\uC720\uAC8C\uC2DC\uD310")), /* @__PURE__ */ React.createElement(TabButton, { active: activeTab === "rcommunity", onClick: () => handleChangeTab("rcommunity") }, "R Community"), /* @__PURE__ */ React.createElement(TabButton, { active: activeTab === "notebook", onClick: () => handleChangeTab("notebook") }, "Web-R Notebook")), /* @__PURE__ */ React.createElement("div", { class: "flex flex-wrap items-center justify-start gap-2 lg:justify-end" }, /* @__PURE__ */ React.createElement(TabButton, { active: activeTab === "mine", onClick: () => handleChangeTab("mine") }, communityT("\uB0B4\uAC00 \uC4F4 \uAE00")), /* @__PURE__ */ React.createElement(TabButton, { active: activeTab === "commented", onClick: () => handleChangeTab("commented") }, communityT("\uB0B4\uAC00 \uB313\uAE00\uC744 \uC4F4 \uAE00"))));
}
const SIDEBAR_CARD_CLASS = "flex h-full min-h-[220px] flex-col rounded-lg border border-slate-200 bg-white p-4 shadow-sm";
const COMMUNITY_SIDEBAR_ITEM_LIMIT = 3;
const COMMUNITY_SIDEBAR_RETRY_DELAY_MS = 800;
function stripHTMLText(raw) {
  return String(raw || "").replace(/<[^>]*>?/g, " ").replace(/\s+/g, " ").trim();
}
function cleanBoardTitle(raw) {
  return String(raw || "").replace(/\uFFFD+/g, "").replace(/\s+/g, " ").trim();
}
function compactDate(raw) {
  const value = String(raw || "").replace("T", " ").trim();
  if (!value) {
    return "";
  }
  return value.length > 16 ? value.slice(0, 16) : value;
}
function numberText(value) {
  const n = Number(value || 0);
  if (!Number.isFinite(n) || n <= 0) {
    return "";
  }
  return n.toLocaleString(communityDisplayLocale());
}
function communityCategoryInfo(categoryUrl) {
  const cu = String(categoryUrl || "").trim().toLowerCase();
  const map = {
    free: [communityT("\uC790\uC720\uAC8C\uC2DC\uD310"), "bg-blue-50 text-blue-700 border-blue-200"],
    visitor: [communityT("\uBC29\uBA85\uB85D"), "bg-orange-50 text-orange-700 border-orange-200"],
    rblogger: ["R-Blogger", "bg-violet-50 text-violet-700 border-violet-200"],
    rproject: ["R-Project", "bg-sky-50 text-sky-700 border-sky-200"],
    notebook: ["Notebook", "bg-emerald-50 text-emerald-700 border-emerald-200"],
    rcommunity: ["R Community", "bg-teal-50 text-teal-700 border-teal-200"]
  };
  const picked = map[cu] || [communityT("\uCEE4\uBBA4\uB2C8\uD2F0"), "bg-slate-50 text-slate-700 border-slate-200"];
  return { label: picked[0], className: picked[1], categoryUrl: cu };
}
function rCommunitySourceLabel(article) {
  if (!article || String(article.category_url || "").trim().toLowerCase() !== "rcommunity") {
    return "";
  }
  const sourceName = String(article.source_name || "").trim();
  const sourceID = String(article.source_id || "").trim();
  const sourceType = String(article.source_type || "").trim().toLowerCase();
  const platform = String(article.platform || "").trim().toLowerCase();
  const raw = (sourceName || platform || sourceType).toLowerCase();
  const mastodonTagMatch = sourceName.match(/^Mastodon\s+(#[A-Za-z0-9_]+)\s*@\s*([A-Za-z0-9.-]+)$/i);
  if (mastodonTagMatch) {
    return `${mastodonTagMatch[1]} @ ${mastodonTagMatch[2]}`;
  }
  const fediverseGroupMatch = sourceName.match(/\b([A-Za-z0-9_]+@[A-Za-z0-9.-]+)\b/);
  if (fediverseGroupMatch) {
    return fediverseGroupMatch[1];
  }
  if (raw.includes("stack overflow") || platform.includes("stackoverflow")) {
    return "Stack Overflow";
  }
  if (raw.includes("posit")) {
    return "Posit";
  }
  if (raw.includes("tidytuesday")) {
    return "#TidyTuesday";
  }
  if (raw.includes("r/rstudio")) {
    return "r/RStudio";
  }
  if (raw.includes("r/rprogramming")) {
    return "r/rprogramming";
  }
  const subredditMatch = `${sourceName} ${sourceID}`.match(/\br\/[A-Za-z0-9_]+\b/);
  if (subredditMatch) {
    return subredditMatch[0];
  }
  if (raw.includes("reddit") || raw.startsWith("r/")) {
    return "Reddit";
  }
  if (raw.includes("rstats@") || raw.includes("mastodon") || sourceType === "fediverse_group" || sourceType === "social_tag") {
    return "#rstats";
  }
  if (sourceType === "community_forum") {
    return communityT("\uD3EC\uB7FC");
  }
  if (sourceType === "qna_feed") {
    return "Q&A";
  }
  return "";
}
function RCommunitySourceChip(props) {
  const label = rCommunitySourceLabel(props.article);
  if (!label) {
    return null;
  }
  return /* @__PURE__ */ React.createElement("span", { class: "rounded-full border border-slate-200 bg-slate-50 px-2 py-0.5 text-xs font-semibold text-slate-600" }, label);
}
function communityNotebookViewHref(href) {
  try {
    const url = new URL(href, location.origin);
    if (url.origin === location.origin && url.pathname.indexOf("/webr/notebook/view/") === 0) {
      if (!url.searchParams.has("from")) {
        url.searchParams.set("from", "community");
      }
      return url.pathname + url.search + url.hash;
    }
  } catch (e) {
  }
  return href;
}
function articleHrefFromData(data) {
  if (!data) {
    return "/community/";
  }
  const uuid = String(data.uuid || data.uuid_article || "").trim();
  const cu = String(data.category_url || data.article_category_url || "free").trim().toLowerCase();
  if ((cu === "notebook" || cu === "rcommunity") && data.url) {
    return cu === "notebook" ? communityNotebookViewHref(data.url) : data.url;
  }
  if (uuid === "") {
    return "/community/";
  }
  if (cu && cu !== "free" && cu !== "all") {
    return "/community/" + cu + "/read/" + uuid + "/";
  }
  return "/community/read/" + uuid + "/";
}
function normalizedCommunityTag() {
  const raw = typeof window.url === "undefined" || window.url == null ? "all" : String(window.url).trim();
  if (raw === "" || raw === "None" || raw.toLowerCase() === "undefined" || raw.toLowerCase() === "null") {
    return "all";
  }
  return raw;
}
function normalizedCommunityTagSub() {
  const raw = typeof window.sub === "undefined" || window.sub == null ? "" : String(window.sub).trim();
  if (raw === "" || raw === "None" || raw.toLowerCase() === "undefined" || raw.toLowerCase() === "null") {
    return "";
  }
  return raw;
}
function normalizeCommunitySearchScope(value) {
  const key = String(value || "").trim().toLowerCase().replace(/[_\s]+/g, "-");
  if (key === "content" || key === "all" || key === "body" || key === "title-content" || key === "title+content") {
    return "content";
  }
  return "title";
}
function communitySearchScope() {
  communityState.searchScope = normalizeCommunitySearchScope(communityState.searchScope);
  return communityState.searchScope;
}
function normalizeRCommunitySourceGroup(value) {
  const key = String(value || "").trim().toLowerCase().replace(/[_\s]+/g, "-");
  if (key === "reddit") {
    return "reddit";
  }
  if (key === "stack" || key === "stack-overflow" || key === "stackoverflow") {
    return "stackoverflow";
  }
  if (key === "posit" || key === "posit-community") {
    return "posit";
  }
  if (key === "mastodon" || key === "fediverse" || key === "rstats" || key === "social-tag") {
    return "mastodon";
  }
  return "";
}
function sourceTypeToRCommunitySourceGroup(value) {
  const key = String(value || "").trim().toLowerCase();
  if (key === "qna_feed") {
    return "stackoverflow";
  }
  if (key === "social_tag" || key === "fediverse_group") {
    return "mastodon";
  }
  return "";
}
function communitySourceGroup() {
  if (normalizedCommunityTag() !== "rcommunity") {
    return "";
  }
  communityState.sourceGroup = normalizeRCommunitySourceGroup(communityState.sourceGroup);
  return communityState.sourceGroup;
}
function communitySearchText() {
  const input = document.getElementById("txt_search");
  const value = input ? input.value.trim() : String(communityState.searchText || "").trim();
  communityState.searchText = value;
  return value;
}
function communityArticlePageCacheKey(page, searchText, includeViewer = true) {
  const viewer = [
    typeof gv_username === "undefined" || gv_username == null ? "" : String(gv_username),
    !includeViewer || typeof window === "undefined" || window.gv_role == null ? "" : String(window.gv_role)
  ].join(":");
  return [communityDisplayLocale(), normalizedCommunityTag(), normalizedCommunityTagSub(), String(searchText || "").trim(), communitySearchScope(), communitySourceGroup(), viewer, String(page || 1)].join("|");
}
function readCommunityArticlePageCache(page, searchText) {
  // A translated snapshot can be withdrawn or invalidated by a source edit.
  if (communityDisplayLocale() !== "ko") return null;
  const key = communityArticlePageCacheKey(page, searchText);
  const cached = communityArticlePageCache[key];
  if (!cached || Date.now() - cached.at > COMMUNITY_PAGE_CACHE_TTL_MS) {
    delete communityArticlePageCache[key];
    return null;
  }
  if (isCommunityArticleListIncomplete(cached.data)) {
    delete communityArticlePageCache[key];
    return null;
  }
  return cached.data;
}
function writeCommunityArticlePageCache(page, searchText, data) {
  if (communityDisplayLocale() !== "ko") return;
  if (isCommunityArticleListIncomplete(data)) {
    return;
  }
  communityArticlePageCache[communityArticlePageCacheKey(page, searchText)] = { at: Date.now(), data };
}
function buildCommunityArticleListForm(page, searchText) {
  const requestData = new FormData();
  requestData.append("lang", communityDisplayLocale());
  requestData.append("tag", normalizedCommunityTag());
  const tagSub = normalizedCommunityTagSub();
  if (tagSub !== "") {
    requestData.append("tag_sub", tagSub);
  }
  if (String(searchText || "").trim() !== "") {
    requestData.append("txt_search", String(searchText || "").trim());
    requestData.append("search_scope", communitySearchScope());
  }
  const sourceGroup = communitySourceGroup();
  if (sourceGroup) {
    requestData.append("source_group", sourceGroup);
  }
  requestData.append("page", page);
  return requestData;
}
async function fetchCommunityArticlePage(page, searchText) {
  const localeEpoch = communityLocaleEpoch;
  const response = await fetch("/blank/ajax_board/get_article_list/", {
    method: "POST",
    headers: { "X-CSRFToken": getCookie("csrftoken") },
    body: buildCommunityArticleListForm(page, searchText)
  });
  const data = await response.json().catch(() => ({ ok: false, pending: true }));
  if (localeEpoch !== communityLocaleEpoch) throw new Error("language changed");
  if (!response.ok || isCommunityArticleListIncomplete(data)) {
    throw new Error(communityArticleListPendingMessage(data));
  }
  writeCommunityArticlePageCache(page, searchText, data);
  return data;
}
function prefetchCommunityArticlePages(currentPage, totalPages, searchText) {
  const activeTag = normalizedCommunityTag();
  if (activeTag === "mine" || activeTag === "commented") {
    return;
  }
  const pages = [];
  const addPage = (page) => {
    const n = Number(page);
    if (!Number.isFinite(n) || n < 1 || n > totalPages || n === currentPage || pages.includes(n)) {
      return;
    }
    if (readCommunityArticlePageCache(n, searchText)) {
      return;
    }
    pages.push(n);
  };
  addPage(currentPage + 1);
  addPage(currentPage + 2);
  addPage(currentPage - 1);
  addPage(1);
  pages.slice(0, 3).forEach((page) => {
    const key = communityArticlePageCacheKey(page, searchText);
    if (communityArticlePrefetching[key]) {
      return;
    }
    communityArticlePrefetching[key] = true;
    window.setTimeout(() => {
      fetchCommunityArticlePage(page, searchText).catch(() => null).finally(() => {
        delete communityArticlePrefetching[key];
      });
    }, 80);
  });
}
function latestArticleMetaParts(article) {
  const parts = [];
  const author = article.user_nickname || communityT("\uC791\uC131\uC790");
  parts.push(author);
  const date = compactDate(article.created_at);
  if (date) {
    parts.push(date);
  }
  const readText = numberText(article.cnt_read);
  if (readText) {
    parts.push(communityT("\uC870\uD68C ") + readText);
  }
  const commentText = numberText(article.cnt_comment);
  if (commentText) {
    parts.push(communityT("\uB313\uAE00 ") + commentText);
  }
  return parts;
}
function LatestArticleItem(props) {
  const article = props.data || {};
  const info = communityCategoryInfo(article.category_url);
  const meta = latestArticleMetaParts(article);
  const title = cleanBoardTitle(article.title) || communityT("\uC81C\uBAA9 \uC5C6\uC74C");
  const linkProps = { href: articleHrefFromData(article) };
  return /* @__PURE__ */ React.createElement("a", { ...linkProps, class: "group block w-full rounded-lg border border-transparent px-4 py-3 transition hover:border-blue-200 hover:bg-blue-50/70" }, /* @__PURE__ */ React.createElement("div", { class: "mb-1 flex flex-wrap items-center gap-2" }, /* @__PURE__ */ React.createElement("span", { class: "rounded-full border px-2 py-0.5 text-xs font-semibold " + info.className }, info.label), /* @__PURE__ */ React.createElement(RCommunitySourceChip, { article }), article.check_reader === "writer" && /* @__PURE__ */ React.createElement(WebRStatusBadge, { tone: "my", label: "MY" }), article.is_new === 1 && /* @__PURE__ */ React.createElement(WebRStatusBadge, { tone: "new", label: "NEW" })), /* @__PURE__ */ React.createElement("p", { lang: article.display_title_language || "ko", class: "whitespace-normal break-keep text-base font-bold leading-6 text-slate-950 group-hover:text-blue-800" }, title), /* @__PURE__ */ React.createElement("div", { class: "mt-1 flex flex-wrap items-center gap-x-3 gap-y-1 text-xs text-slate-500" }, meta.map((part, index) => /* @__PURE__ */ React.createElement("span", { key: "latest_meta_" + index }, part))));
}
function PaginationButton(props) {
  const disabled = !!props.disabled;
  const active = !!props.active;
  const base = "inline-flex min-w-9 items-center justify-center rounded-md px-3 py-2 text-sm font-semibold transition";
  const cls = disabled ? " cursor-not-allowed bg-slate-100 text-slate-400" : active ? " bg-blue-600 text-white shadow-sm" : " bg-white text-slate-700 ring-1 ring-inset ring-slate-200 hover:bg-blue-50 hover:text-blue-700";
  return /* @__PURE__ */ React.createElement("button", { type: "button", disabled, onClick: disabled ? void 0 : props.onClick, class: base + cls }, props.children);
}
function ArticlePagination(props) {
  const totalCount = Number(props.totalCount || 0);
  const currentPage = Math.max(1, Number(props.currentPage || 1));
  const pageSize = Math.max(1, Number(props.pageSize || COMMUNITY_PAGE_SIZE));
  const onPageChange = typeof props.onPageChange === "function" ? props.onPageChange : goToArticlePage;
  const totalPages = Math.max(1, Math.ceil(totalCount / pageSize));
  if (totalPages <= 1) {
    return null;
  }
  const pages = [];
  const addPage = (page) => {
    if (page >= 1 && page <= totalPages && !pages.includes(page)) {
      pages.push(page);
    }
  };
  addPage(1);
  addPage(currentPage - 1);
  addPage(currentPage);
  addPage(currentPage + 1);
  addPage(totalPages);
  pages.sort((a, b) => a - b);
  const nodes = [];
  pages.forEach((page, index) => {
    if (index > 0 && page - pages[index - 1] > 1) {
      nodes.push(/* @__PURE__ */ React.createElement("span", { key: "gap_" + page, class: "px-1 text-sm text-slate-400" }, "..."));
    }
    nodes.push(/* @__PURE__ */ React.createElement(PaginationButton, { key: "page_" + page, active: page === currentPage, onClick: () => onPageChange(page) }, page));
  });
  return /* @__PURE__ */ React.createElement("nav", { class: "flex flex-wrap items-center justify-between gap-3 border-t border-slate-200 pt-4" }, /* @__PURE__ */ React.createElement("p", { class: "text-sm text-slate-500" }, communityT("\uCD1D {total}\uAC74 / {page} / {pages}\uD398\uC774\uC9C0", { total: totalCount.toLocaleString(communityDisplayLocale()), page: currentPage.toLocaleString(communityDisplayLocale()), pages: totalPages.toLocaleString(communityDisplayLocale()) })), /* @__PURE__ */ React.createElement("div", { class: "flex flex-wrap items-center gap-2" }, /* @__PURE__ */ React.createElement(PaginationButton, { disabled: currentPage <= 1, onClick: () => onPageChange(currentPage - 1) }, communityT("\uC774\uC804")), nodes, /* @__PURE__ */ React.createElement(PaginationButton, { disabled: currentPage >= totalPages, onClick: () => onPageChange(currentPage + 1) }, communityT("\uB2E4\uC74C"))));
}
function SidebarCard(props) {
  if (props.data && props.data.sidebar_error) {
    const denied = props.data.access_denied === true;
    return React.createElement("div", { class: SIDEBAR_CARD_CLASS }, React.createElement(Div_box_header, { title: props.title }),
      React.createElement("div", { class: "flex min-h-[120px] flex-col items-center justify-center gap-3 text-center text-sm text-slate-500" },
        React.createElement("p", { role: "alert", "aria-live": "polite" }, denied ? communityT("이 목록을 볼 권한이 없습니다.") :
          communityT("목록을 일시적으로 불러오지 못했습니다."))));
  }
  const items = communitySidebarRows(props.data, props.limit);
  const emptyText = isCommunitySidebarPending(props.data) ? communityT("\uBD88\uB7EC\uC624\uB294 \uC911\uC785\uB2C8\uB2E4.") : props.empty || communityT("\uD45C\uC2DC\uD560 \uB0B4\uC6A9\uC774 \uC5C6\uC2B5\uB2C8\uB2E4.");
  return /* @__PURE__ */ React.createElement("div", { class: SIDEBAR_CARD_CLASS }, /* @__PURE__ */ React.createElement(Div_box_header, { title: props.title, count: items.length > 0 ? items.length : null }), items.length === 0 ? /* @__PURE__ */ React.createElement("div", { class: "flex min-h-[120px] items-center justify-center text-center text-sm text-slate-500" }, emptyText) : /* @__PURE__ */ React.createElement("div", { class: "mt-3 flex flex-col gap-2" }, items.map((item, index) => props.renderItem(item, index))));
}
function SidebarArticleItem(props) {
  const article = props.data || {};
  const info = communityCategoryInfo(article.category_url);
  const readText = numberText(article.cnt_read);
  const commentText = numberText(article.cnt_comment);
  const title = cleanBoardTitle(article.title) || communityT("\uC81C\uBAA9 \uC5C6\uC74C");
  return /* @__PURE__ */ React.createElement("a", { href: articleHrefFromData(article), class: "group block rounded-md border border-transparent px-2 py-2 transition hover:border-blue-200 hover:bg-blue-50/60" }, /* @__PURE__ */ React.createElement("div", { class: "mb-1 flex min-w-0 flex-wrap items-center gap-1.5" }, /* @__PURE__ */ React.createElement("span", { class: "shrink-0 rounded-full border px-2 py-0.5 text-[11px] font-semibold leading-4 " + info.className }, info.label), /* @__PURE__ */ React.createElement(RCommunitySourceChip, { article }), article.check_reader === "writer" && /* @__PURE__ */ React.createElement(WebRStatusBadge, { tone: "my", label: "MY" }), article.is_new === 1 && /* @__PURE__ */ React.createElement(WebRStatusBadge, { tone: "new", label: "NEW" })), /* @__PURE__ */ React.createElement("p", { lang: article.display_title_language || "ko", "data-webr-user-content": "title", class: "truncate text-sm font-semibold leading-5 text-slate-950 group-hover:text-blue-800" }, title), /* @__PURE__ */ React.createElement("div", { class: "mt-1 flex flex-wrap items-center gap-x-2 gap-y-1 text-xs text-slate-500" }, /* @__PURE__ */ React.createElement("span", { class: "max-w-[9rem] truncate font-medium text-slate-700" }, article.user_nickname || communityT("\uC791\uC131\uC790")), compactDate(article.created_at) && /* @__PURE__ */ React.createElement("span", null, compactDate(article.created_at)), readText && /* @__PURE__ */ React.createElement("span", null, communityT("\uC870\uD68C "), readText), commentText && /* @__PURE__ */ React.createElement("span", null, communityT("\uB313\uAE00 "), commentText)));
}
function SidebarCommentItem(props) {
  const comment = props.data || {};
  const href = articleHrefFromData({ uuid: comment.uuid_article, category_url: comment.article_category_url, url: comment.article_url });
  const content = stripHTMLText(comment.content) || communityT("\uB313\uAE00 \uB0B4\uC6A9");
  const articleTitle = cleanBoardTitle(comment.article_title) || communityT("\uC6D0\uAE00");
  return /* @__PURE__ */ React.createElement("a", { href, class: "group block rounded-md border border-transparent px-2 py-2 transition hover:border-blue-200 hover:bg-blue-50/60" }, /* @__PURE__ */ React.createElement("p", { lang: comment.display_content_language || "ko", "data-webr-user-content": "comment", class: "truncate text-sm font-semibold leading-5 text-slate-950 group-hover:text-blue-800" }, content), /* @__PURE__ */ React.createElement("p", { class: "mt-1 truncate rounded bg-slate-50 px-2 py-1 text-xs text-slate-500" }, communityT("\uC6D0\uAE00: "), /* @__PURE__ */ React.createElement("span", { lang: comment.display_article_title_language || "ko", "data-webr-user-content": "title" }, articleTitle)), /* @__PURE__ */ React.createElement("div", { class: "mt-1 flex flex-wrap items-center gap-x-2 gap-y-1 text-xs text-slate-500" }, /* @__PURE__ */ React.createElement("span", { class: "max-w-[9rem] truncate font-medium text-slate-700" }, comment.user_nickname || communityT("\uC791\uC131\uC790")), compactDate(comment.created_at) && /* @__PURE__ */ React.createElement("span", null, compactDate(comment.created_at))));
}
function indexedRowsFromArray(rows) {
  const out = {};
  rows.filter(Boolean).forEach((row, index) => {
    out[index] = row;
  });
  return out;
}
function pruneDeletedCommentTombstones(now = Date.now()) {
  const tombstones = communityState.deletedCommentIDs || {};
  Object.keys(tombstones).forEach((uuid) => {
    const age = now - Number(tombstones[uuid] || 0);
    if (!Number.isFinite(age) || age < 0 || age > COMMUNITY_COMMENT_DELETE_TOMBSTONE_MS) {
      delete tombstones[uuid];
    }
  });
  communityState.deletedCommentIDs = tombstones;
  return tombstones;
}
function markDeletedCommentUUIDs(uuids) {
  const now = Date.now();
  const tombstones = pruneDeletedCommentTombstones(now);
  (uuids || []).forEach((uuid) => {
    const key = String(uuid || "").trim();
    if (!key) {
      return;
    }
    tombstones[key] = now;
    delete communityState.commentEditors[key];
    delete communityState.commentFiles[key];
  });
}
function isCommentDeletedLocally(uuid) {
  const key = String(uuid || "").trim();
  if (!key) {
    return false;
  }
  return Object.prototype.hasOwnProperty.call(pruneDeletedCommentTombstones(), key);
}
function isActiveComment(comment) {
  return !!comment && Number(comment.active == null ? 1 : comment.active) === 1;
}
function isDeletedCommentShell(comment) {
  if (!comment) {
    return false;
  }
  if (isActiveComment(comment)) {
    return false;
  }
  return Number(comment.is_deleted_shell || 0) === 1 || Number(comment.visible || 0) === 1 || comment.__optimisticAction === "delete-shell" || comment.__syntheticDeletedShell === true;
}
function deletedCommentShellRow(uuid, seed) {
  const row = seed || {};
  return {
    ...row,
    uuid,
    active: 0,
    visible: 1,
    is_deleted_shell: 1,
    is_secret: 0,
    content: "",
    file_url: "",
    file_name: "",
    attachments: [],
    check_comment_reader: "user",
    __optimistic: row.__syntheticDeletedShell ? false : true,
    __owner: communityDraftOwnerKey(),
    __optimisticAt: Date.now(),
    __optimisticAction: row.__syntheticDeletedShell ? "" : "delete-shell"
  };
}
function ensureDeletedParentShells(comments) {
  const rows = (comments || []).filter(Boolean);
  const byID = new Map(rows.map((item) => [item.uuid, item]));
  rows.forEach((comment) => {
    const parentID = String(comment && comment.uuid_upper || "").trim();
    if (!parentID || byID.has(parentID) || !isActiveComment(comment) || isCommentDeletedLocally(parentID)) {
      return;
    }
    const shell = deletedCommentShellRow(parentID, {
      uuid_article: comment.uuid_article,
      uuid_upper: "",
      created_at: comment.created_at,
      updated_at: comment.updated_at,
      user_nickname: "",
      user_role: "",
      user_writer: 0,
      rereply: {},
      __syntheticDeletedShell: true
    });
    rows.push(shell);
    byID.set(parentID, shell);
  });
  return rows;
}
function countActiveCommentRows(comment) {
  if (!comment) {
    return 0;
  }
  const replyCount = Object.values(comment.rereply || {}).reduce((count, reply) => count + countActiveCommentRows(reply), 0);
  return (isActiveComment(comment) ? 1 : 0) + replyCount;
}
function collectCommentTreeUUIDs(uuid_comment) {
  const removeIDs = new Set([uuid_comment]);
  let changed = true;
  while (changed) {
    changed = false;
    Object.values(communityState.commentData || {}).filter(Boolean).forEach((comment) => {
      if (comment.uuid && comment.uuid_upper && removeIDs.has(comment.uuid_upper) && !removeIDs.has(comment.uuid)) {
        removeIDs.add(comment.uuid);
        changed = true;
      }
    });
  }
  return removeIDs;
}
function filterIndexedRows(data, searchText, searchScope = communitySearchScope()) {
  const needle = String(searchText || "").trim().toLowerCase();
  if (!needle) {
    return data || {};
  }
  return indexedRowsFromArray(Object.values(data || {}).filter((row) => {
    const values = [row.title];
    if (normalizeCommunitySearchScope(searchScope) === "content") {
      values.push(row.content, row.description);
    }
    const haystack = values.map((value) => String(value || "")).join(" ").toLowerCase();
    return haystack.includes(needle);
  }));
}
function commentsToCommentedArticleRows(data, searchText, searchScope = communitySearchScope()) {
  const needle = String(searchText || "").trim().toLowerCase();
  const rows = [];
  const seen = {};
  Object.values(data || {}).filter(Boolean).forEach((comment) => {
    const uuid = String(comment.uuid_article || "").trim();
    const title = cleanBoardTitle(comment.article_title) || communityT("\uC6D0\uAE00");
    const key = uuid || title;
    if (!key || seen[key]) {
      return;
    }
    const values = [title];
    if (normalizeCommunitySearchScope(searchScope) === "content") {
      values.push(stripHTMLText(comment.content));
    }
    const haystack = values.map((value) => String(value || "")).join(" ").toLowerCase();
    if (needle && !haystack.includes(needle)) {
      return;
    }
    seen[key] = true;
    rows.push({
      uuid,
      category_url: comment.article_category_url || "free",
      title,
      user_nickname: communityT("\uB0B4 \uB313\uAE00"),
      created_at: comment.created_at,
      cnt_read: 0,
      cnt_comment: 0,
      is_new: 0,
      check_reader: "user"
    });
  });
  return indexedRowsFromArray(rows);
}
function Div_new_article_list(props) {
  const cu = props.data.category_url;
  let href = "/community/read/" + props.data.uuid + "/";
  if (cu === "visitor") {
    href = "/community/visitor/read/" + props.data.uuid + "/";
  } else if (cu === "rproject") {
    href = "/community/rproject/read/" + props.data.uuid + "/";
  } else if (cu === "notebook" && props.data.url) {
    href = props.data.url;
  } else if (cu === "rcommunity" && props.data.url) {
    href = props.data.url;
  }
  let category_title = communityT("\uCEE4\uBBA4\uB2C8\uD2F0");
  let category_title_color = " bg-blue-100 text-blue-700 border-blue-300";
  if (cu === "free") {
    category_title = communityT("\uC790\uC720\uAC8C\uC2DC\uD310");
    category_title_color = " bg-blue-100 text-blue-700 border-blue-300";
  } else if (cu === "rblogger") {
    category_title = "R-Blogger";
    category_title_color = " bg-purple-100 text-purple-700 border-purple-300";
  } else if (cu === "rproject") {
    category_title = communityT("R Project 소식");
    category_title_color = " bg-sky-100 text-sky-700 border-sky-300";
  } else if (cu === "notebook") {
    category_title = "Web-R Notebook";
    category_title_color = " bg-emerald-100 text-emerald-700 border-emerald-300";
  } else if (cu === "rcommunity") {
    category_title = "R Community";
    category_title_color = " bg-teal-100 text-teal-700 border-teal-300";
  } else if (cu === "visitor") {
    category_title = communityT("\uBC29\uBA85\uB85D");
    category_title_color = " bg-orange-100 text-orange-700 border-orange-300";
  }
  const linkProps = { href };
  return /* @__PURE__ */ React.createElement("div", { class: "bg-white w-full" }, /* @__PURE__ */ React.createElement("a", { ...linkProps, class: "flex w-full flex-col px-6 py-4 space-y-1 cursor-pointer hover:bg-gray-50 rounded-lg mx-3 my-2" }, /* @__PURE__ */ React.createElement("div", { class: "flex flex-wrap items-center gap-2" }, /* @__PURE__ */ React.createElement("span", { class: "flex-shrink-0 whitespace-nowrap px-2 py-0.5 border rounded-full text-xs font-semibold" + category_title_color }, category_title), /* @__PURE__ */ React.createElement(RCommunitySourceChip, { article: props.data }), /* @__PURE__ */ React.createElement("span", { lang: props.data.display_title_language || "ko", class: "font-bold text-sm whitespace-normal break-keep" }, cleanBoardTitle(props.data.title) || communityT("\uC81C\uBAA9 \uC5C6\uC74C")), /* @__PURE__ */ React.createElement("div", { class: "flex-shrink-0 flex items-center gap-1" }, /* @__PURE__ */ React.createElement(Span_btn_article_new, { toggle: props.data.is_new }), /* @__PURE__ */ React.createElement(Span_btn_article_secret, { toggle: props.data.is_secret }), /* @__PURE__ */ React.createElement(Span_btn_my_article, { toggle: props.data.check_reader }))), /* @__PURE__ */ React.createElement("div", { class: "flex flex-wrap items-center space-x-2" }, /* @__PURE__ */ React.createElement(Span_btn_user, { user_nickname: props.data.user_nickname, role: props.data.user_role }), /* @__PURE__ */ React.createElement(Span_btn_date, { date: props.data.created_at }), /* @__PURE__ */ React.createElement(Span_btn_article_read, { cnt_read: props.data.cnt_read }), /* @__PURE__ */ React.createElement(Span_btn_article_comment, { cnt_comment: props.data.cnt_comment }))));
}
function Div_new_comment(props) {
  return /* @__PURE__ */ React.createElement(SidebarCommentItem, { data: props.data });
}
function Div_sidebar_notice(props) {
  return /* @__PURE__ */ React.createElement("div", { class: SIDEBAR_CARD_CLASS }, /* @__PURE__ */ React.createElement(Div_box_header, { title: props.title }), /* @__PURE__ */ React.createElement("div", { class: "flex min-h-[120px] items-center justify-center text-center text-sm text-slate-500" }, props.message));
}
async function get_article_famous_list() {
  return loadCommunitySidebarWidget("/blank/ajax_board/get_article_famous_list/", "div_article_famous_list",
    communityT("\uCD5C\uC2E0 \uC778\uAE30 \uAE00"), (article) => React.createElement(SidebarArticleItem, { key: article.id || article.uuid, data: article }));
}
async function get_my_article_list() {
  if (!gv_username) {
    ReactDOM.render(/* @__PURE__ */ React.createElement(Div_sidebar_notice, { title: communityT("\uB0B4\uAC00 \uC4F4 \uAE00"), message: communityT("\uB85C\uADF8\uC778\uC774 \uD544\uC694\uD569\uB2C8\uB2E4.") }), document.getElementById("div_my_article_list"));
    return;
  }
  function Div_article_list(props) {
    return /* @__PURE__ */ React.createElement(SidebarCard, { title: communityT("\uB0B4\uAC00 \uC4F4 \uAE00"), data: props.data, renderItem: (article) => /* @__PURE__ */ React.createElement(SidebarArticleItem, { key: article.id || article.uuid, data: article }) });
  }
  const request_data = new FormData();
  request_data.append("tag", getSidebarTag());
  const data = await fetch("/blank/ajax_board/get_my_article_list/", {
    method: "POST",
    headers: { "X-CSRFToken": getCookie("csrftoken") },
    body: request_data
  }).then((res) => res.json());
  ReactDOM.render(/* @__PURE__ */ React.createElement(Div_article_list, { data }), document.getElementById("div_my_article_list"));
}
async function get_my_comment_list() {
  if (!gv_username) {
    ReactDOM.render(/* @__PURE__ */ React.createElement(Div_sidebar_notice, { title: communityT("\uB0B4\uAC00 \uC4F4 \uB313\uAE00"), message: communityT("\uB85C\uADF8\uC778\uC774 \uD544\uC694\uD569\uB2C8\uB2E4.") }), document.getElementById("div_my_comment_list"));
    return;
  }
  function Div_comment_list(props) {
    return /* @__PURE__ */ React.createElement(SidebarCard, { title: communityT("\uB0B4\uAC00 \uC4F4 \uB313\uAE00"), data: props.data, renderItem: (comment) => /* @__PURE__ */ React.createElement(SidebarCommentItem, { key: comment.id || comment.uuid, data: comment }) });
  }
  const request_data = new FormData();
  request_data.append("tag", getSidebarTag());
  const data = await fetch("/blank/ajax_board/get_my_comment_list/", {
    method: "POST",
    headers: { "X-CSRFToken": getCookie("csrftoken") },
    body: request_data
  }).then((res) => res.json());
  ReactDOM.render(/* @__PURE__ */ React.createElement(Div_comment_list, { data }), document.getElementById("div_my_comment_list"));
}
async function get_new_comment_list() {
  return loadCommunitySidebarWidget("/blank/ajax_board/get_new_comment_list/", "div_new_comment_list",
    communityT("\uCD5C\uC2E0 \uB313\uAE00"), (comment) => React.createElement(SidebarCommentItem, { key: comment.id || comment.uuid, data: comment }),
    communityT("표시할 최근 댓글이 없습니다."));
}
function refreshSidebarWidgets() {
  get_article_famous_list();
  get_new_comment_list();
}
const R_COMMUNITY_SOURCE_FILTERS = [
  ["", "\uC804\uCCB4 \uCD9C\uCC98"],
  ["reddit", "Reddit"],
  ["stackoverflow", "Stack Overflow"],
  ["posit", "Posit"],
  ["mastodon", "Mastodon"]
];
function SourceFilterButton({ value, label }) {
  const active = communitySourceGroup() === normalizeRCommunitySourceGroup(value);
  const cls = active ? "border-blue-500 bg-blue-600 text-white shadow-sm" : "border-slate-200 bg-white text-slate-700 hover:border-blue-300 hover:bg-blue-50";
  return /* @__PURE__ */ React.createElement("button", { type: "button", onClick: () => handleChangeRCommunitySource(value), class: "rounded-full border px-3 py-1.5 text-xs font-bold transition " + cls }, communityT(label));
}
function RCommunitySourceFilters() {
  if (normalizedCommunityTag() !== "rcommunity") {
    return null;
  }
  return /* @__PURE__ */ React.createElement("div", { class: "flex w-full flex-wrap items-center gap-2 rounded-lg border border-teal-100 bg-teal-50/70 px-3 py-2" }, R_COMMUNITY_SOURCE_FILTERS.map(([value, label]) => /* @__PURE__ */ React.createElement(SourceFilterButton, { key: value || "all", value, label })));
}
function SearchScopeOption({ value, label }) {
  const checked = communitySearchScope() === normalizeCommunitySearchScope(value);
  return /* @__PURE__ */ React.createElement("label", { class: "inline-flex cursor-pointer items-center gap-1.5 rounded-full border border-slate-200 bg-white px-3 py-1.5 text-xs font-semibold text-slate-700 transition hover:bg-slate-50" }, /* @__PURE__ */ React.createElement("input", { type: "radio", name: "community_search_scope", value, checked, onChange: () => handleSearchScopeChange(value), class: "h-3.5 w-3.5 border-slate-300 text-blue-600 focus:ring-blue-500" }), label);
}
function SearchScopeOptions() {
  return /* @__PURE__ */ React.createElement("div", { class: "flex flex-wrap items-center gap-2" }, /* @__PURE__ */ React.createElement(SearchScopeOption, { value: "title", label: communityT("\uC81C\uBAA9\uB9CC") }), /* @__PURE__ */ React.createElement(SearchScopeOption, { value: "content", label: communityT("\uC81C\uBAA9+\uB0B4\uC6A9") }));
}
function DivCommunityTopTools() {
  return /* @__PURE__ */ React.createElement("div", { class: "w-full border border-gray-200 rounded-xl p-4 bg-white space-y-4" }, /* @__PURE__ */ React.createElement("div", { class: "flex flex-wrap items-center justify-between gap-3" }, /* @__PURE__ */ React.createElement(DivBoardTabs, null), /* @__PURE__ */ React.createElement(
    "button",
    {
      type: "button",
      onClick: () => gv_username === "" ? alert(communityT("\uB85C\uADF8\uC778\uC774 \uD544\uC694\uD569\uB2C8\uB2E4.")) : location.href = init_url + "write/",
      class: "text-white bg-gradient-to-r from-blue-500 via-blue-600 to-blue-700 font-medium rounded-lg text-sm px-5 py-2.5 text-center hover:bg-gradient-to-br focus:ring-4 focus:outline-none focus:ring-blue-300"
    },
    communityT("\uAE00\uC4F0\uAE30")
  )), /* @__PURE__ */ React.createElement(RCommunitySourceFilters, null), /* @__PURE__ */ React.createElement("form", { class: "flex flex-col gap-2", onSubmit: (event) => {
    event.preventDefault();
    click_btn_search();
  } }, /* @__PURE__ */ React.createElement(SearchScopeOptions, null), /* @__PURE__ */ React.createElement("div", { class: "flex flex-col gap-2 md:flex-row md:items-stretch" }, /* @__PURE__ */ React.createElement(
    "input",
    {
      type: "text",
      id: "txt_search",
      defaultValue: communityState.searchText,
      onChange: (event) => {
        communityState.searchText = event.currentTarget.value;
      },
      class: "bg-gray-50 border border-gray-300 text-gray-900 text-sm rounded-lg block w-full min-w-0 md:w-auto md:flex-1 p-2.5 focus:ring-blue-500 focus:border-blue-500",
      placeholder: communityT("\uCEE4\uBBA4\uB2C8\uD2F0 \uAE00 \uAC80\uC0C9")
    }
  ), /* @__PURE__ */ React.createElement(
    "button",
    {
      type: "submit",
      class: "w-full shrink-0 whitespace-nowrap text-white bg-gradient-to-r from-cyan-500 to-blue-500 font-medium rounded-lg text-sm px-5 py-2.5 text-center hover:bg-gradient-to-bl focus:ring-4 focus:outline-none focus:ring-cyan-300 md:w-auto"
    },
    communityT("\uAC80\uC0C9")
  ))));
}
function DivCommunityWidgetHeader() {
  return /* @__PURE__ */ React.createElement("div", { class: "grid w-full grid-cols-1 items-stretch gap-3 lg:grid-cols-2" }, /* @__PURE__ */ React.createElement(Div_sidelist_skeleton, { id: "div_article_famous_list", title: communityT("\uCD5C\uADFC \uC778\uAE30 \uAE00") }), /* @__PURE__ */ React.createElement(Div_sidelist_skeleton, { id: "div_new_comment_list", title: communityT("\uCD5C\uADFC \uB313\uAE00") }));
}
function communityCardDefinitions() {
  const empty = communityT("\uD45C\uC2DC\uD560 \uAE00\uC774 \uC5C6\uC2B5\uB2C8\uB2E4.");
  return [
    { tag: "free", title: communityT("\uC790\uC720\uAC8C\uC2DC\uD310"), empty },
    { tag: "notebook", title: "Web-R Notebook", empty },
    { tag: "rcommunity", title: "R Community", empty }
  ];
}
function isCommunityCardMode() {
  const activeTag = normalizedCommunityTag();
  return activeTag === "all" || COMMUNITY_BOARD_CARD_KEYS.includes(activeTag);
}
function activeCommunityCardDefinitions() {
  const activeTag = normalizedCommunityTag();
  const defs = communityCardDefinitions();
  if (COMMUNITY_BOARD_CARD_KEYS.includes(activeTag)) {
    return defs.filter((def) => def.tag === activeTag);
  }
  return defs;
}
function CommunityCardSkeleton(props) {
  return /* @__PURE__ */ React.createElement("div", { id: "div_community_card_" + props.tag, class: "w-full" }, /* @__PURE__ */ React.createElement(CommunityCardSkeletonBody, { tag: props.tag, title: props.title }));
}
function CommunityCardSkeletonBody(props) {
  return /* @__PURE__ */ React.createElement("section", { class: "flex min-h-[420px] flex-col rounded-lg border border-slate-200 bg-white p-5 shadow-sm" }, /* @__PURE__ */ React.createElement(Div_box_header, { title: props.title }), /* @__PURE__ */ React.createElement("div", { class: "mt-4 flex flex-col gap-3 animate-pulse" }, [0, 1, 2, 3, 4].map((index) => /* @__PURE__ */ React.createElement("div", { key: "card_skeleton_" + props.tag + "_" + index, class: "rounded-lg border border-slate-100 p-3" }, /* @__PURE__ */ React.createElement("div", { class: "mb-2 h-3 w-20 rounded-full bg-slate-100" }), /* @__PURE__ */ React.createElement("div", { class: "h-4 w-11/12 rounded-full bg-slate-200" }), /* @__PURE__ */ React.createElement("div", { class: "mt-2 h-3 w-7/12 rounded-full bg-slate-100" })))));
}
function CommunityCardShell() {
  const cards = activeCommunityCardDefinitions();
  const single = cards.length === 1;
  return /* @__PURE__ */ React.createElement("div", { id: "div_community_cards", class: "grid w-full grid-cols-1 gap-4 " + (single ? "xl:grid-cols-1" : "xl:grid-cols-3") }, cards.map((card) => /* @__PURE__ */ React.createElement(CommunityCardSkeleton, { key: card.tag, tag: card.tag, title: card.title })));
}
function CommunityArticlePendingNotice(props) {
  return /* @__PURE__ */ React.createElement(
    "div",
    {
      class: "flex min-h-[160px] w-full items-center justify-center rounded-lg border border-amber-200 bg-amber-50 px-4 text-center text-sm font-medium text-amber-800",
      role: "status"
    },
    communityArticleListPendingMessage(props.data)
  );
}
function CommunityArticlePartialNotice(props) {
  return /* @__PURE__ */ React.createElement(
    "div",
    {
      class: "w-full rounded-lg border border-amber-200 bg-amber-50 px-3 py-2 text-sm font-medium text-amber-800",
      role: "status"
    },
    communityArticleListPartialMessage(props.data)
  );
}
function CommunityBoardCard(props) {
  const def = props.def;
  const data = props.data || {};
  const pending = isCommunityArticleListPending(data);
  const partial = isCommunityArticleListPartial(data);
  const items = Object.values(data.list || {}).filter(Boolean);
  const totalCount = !pending && !partial && data.count ? Number(data.count.cnt || 0) : 0;
  const currentPage = Math.max(1, Number(communityState.cardPages[def.tag] || 1));
  if (def.tag && !pending && !partial) {
    communityState.cardCounters[def.tag] = totalCount;
  }
  const body = pending ? /* @__PURE__ */ React.createElement(CommunityArticlePendingNotice, { data }) : /* @__PURE__ */ React.createElement("div", { class: "flex flex-1 flex-col gap-3" }, partial ? /* @__PURE__ */ React.createElement(CommunityArticlePartialNotice, { data }) : null, items.length === 0 ? partial ? null : /* @__PURE__ */ React.createElement("div", { class: "flex min-h-[220px] flex-1 items-center justify-center rounded-lg bg-slate-50 px-4 text-center text-sm text-slate-500" }, def.empty) : /* @__PURE__ */ React.createElement("div", { class: "flex flex-1 flex-col justify-start divide-y divide-slate-100" }, items.map((article, index) => /* @__PURE__ */ React.createElement(LatestArticleItem, { key: article.uuid || article.id || def.tag + "_" + index, data: article }))));
  return /* @__PURE__ */ React.createElement("section", { class: "flex min-h-[420px] flex-col rounded-lg border border-slate-200 bg-white p-5 shadow-sm" }, /* @__PURE__ */ React.createElement(Div_box_header, { title: def.title, count: totalCount > 0 ? totalCount.toLocaleString("ko-KR") : null }), body, !pending && !partial ? /* @__PURE__ */ React.createElement("div", { class: "mt-4" }, /* @__PURE__ */ React.createElement(ArticlePagination, { currentPage, totalCount, pageSize: COMMUNITY_CARD_PAGE_SIZE, onPageChange: (page) => goToCommunityCardPage(def.tag, page) })) : null);
}
function ListMain() {
  return /* @__PURE__ */ React.createElement("div", { class: "flex flex-col justify-center items-center py-8 w-full max-w-screen-2xl mx-auto px-4 sm:px-6 lg:px-8" }, /* @__PURE__ */ React.createElement(Div_page_header, { title: header_title, subtitle: header_subtitle }), /* @__PURE__ */ React.createElement("div", { id: "div_community_list", class: "flex flex-col justify-center items-center w-full space-y-4" }, /* @__PURE__ */ React.createElement(DivCommunityTopTools, null), isCommunityCardMode() ? /* @__PURE__ */ React.createElement(CommunityCardShell, null) : /* @__PURE__ */ React.createElement("div", { id: "div_article_list", class: "w-full" }, /* @__PURE__ */ React.createElement("div", { class: "flex flex-col justify-center items-center border border-gray-300 rounded-xl space-y-4 w-full p-8" }, /* @__PURE__ */ React.createElement(Div_box_header, { title: communityT("\uCD5C\uC2E0 \uAE00") }))), /* @__PURE__ */ React.createElement(DivCommunityWidgetHeader, null)));
}
function renderListPageShell() {
  communityState.uiLocaleSignature = communityUILocaleSignature();
  ReactDOM.render(/* @__PURE__ */ React.createElement(ListMain, null), document.getElementById("div_main"));
}
function buildCommunityCardForm(tag, page) {
  const requestData = new FormData();
  requestData.append("lang", communityDisplayLocale());
  requestData.append("tag", tag);
  requestData.append("page", page);
  requestData.append("page_size", COMMUNITY_CARD_PAGE_SIZE);
  const searchText = communitySearchText();
  if (searchText !== "") {
    requestData.append("txt_search", searchText);
    requestData.append("search_scope", communitySearchScope());
  }
  if (tag === "rcommunity") {
    const sourceGroup = communitySourceGroup();
    if (sourceGroup) {
      requestData.append("source_group", sourceGroup);
    }
  }
  return requestData;
}
function communityCardRequestKey(tag, page, includeViewer = true) {
  const viewer = [typeof gv_username === "undefined" || gv_username == null ? "" : String(gv_username),
    !includeViewer || window.gv_role == null ? "" : String(window.gv_role)].join(":");
  return [communityDisplayLocale(), tag, normalizedCommunityTagSub(), String(page || 1), communitySearchText(),
    communitySearchScope(), tag === "rcommunity" ? communitySourceGroup() : "", viewer].join("|");
}
function sleepCommunityCardRetry(attempt) {
  const jitter = Math.floor(Math.random() * COMMUNITY_CARD_RETRY_BASE_MS);
  return new Promise((resolve) => window.setTimeout(resolve, COMMUNITY_CARD_RETRY_BASE_MS * attempt + jitter));
}
async function fetchCommunityCardData(tag, page, attempts = COMMUNITY_CARD_FETCH_ATTEMPTS, onPartial = () => {}, onViewerChange = () => {}) {
  let requestKey = communityCardRequestKey(tag, page);
  const scope = communityCardRequestKey(tag, page, false);
  const localeEpoch = communityLocaleEpoch;
  const result = await fetchCommunityArticleListResponse(buildCommunityCardForm(tag, page), attempts,
    () => localeEpoch === communityLocaleEpoch && communityState.cardPages[tag] === page &&
      requestKey === communityCardRequestKey(tag, page), onPartial, () => {
      if (localeEpoch !== communityLocaleEpoch || communityState.cardPages[tag] !== page ||
          scope !== communityCardRequestKey(tag, page, false) || requestKey === communityCardRequestKey(tag, page)) return false;
      if (onViewerChange() === false) return false;
      requestKey = communityCardRequestKey(tag, page);
      return true;
    });
  return result.data;
}
async function fetchCommunityArticleListResponse(requestData, pendingAttempts, isCurrent, onPartial = () => {}, handoffViewer = () => false) {
  let lastData = null;
  let lastPartial = null;
  let lastPartialResponse = null;
  let response = null;
  let cachePending = false;
  let cachePendingRecovery = false;
  let pendingFollowups = 0;
  let stopped = false;
  let controller = null;
  let timer = null;
  let wake = null;
  let settleRead = null;
  const deadline = performance.now() + COMMUNITY_PARTIAL_RECOVERY_MS;
  const stop = () => {
    stopped = true;
    if (controller) controller.abort();
    if (timer) window.clearTimeout(timer);
    if (wake) wake();
    if (settleRead) settleRead(null);
  };
  window.addEventListener("pagehide", stop, { once: true });
  try {
    for (let attempt = 1; attempt <= COMMUNITY_CARD_FETCH_ATTEMPTS;) {
      if (stopped || performance.now() >= deadline) break;
      if (!isCurrent()) {
        if (!handoffViewer()) break;
        lastData = lastPartial = lastPartialResponse = null;
        cachePendingRecovery = false;
      }
      cachePending = false;
      try {
        controller = new AbortController();
        const read = fetch("/blank/ajax_board/get_article_list/", {
          method: "POST",
          headers: { "X-CSRFToken": getCookie("csrftoken") },
          body: requestData,
          signal: controller.signal
        }).then(async (reply) => ({ response: reply, data: [401, 403].includes(reply.status) ? null :
          await reply.json().catch(() => ({ ok: false, pending: true })) }));
        const result = await Promise.race([read, new Promise((resolve) => {
          settleRead = resolve;
          timer = window.setTimeout(() => { controller.abort(); resolve(null); }, deadline - performance.now());
        })]);
        settleRead = null;
        if (!result || stopped || performance.now() >= deadline) break;
        response = result.response;
        const changedViewer = !isCurrent();
        if (changedViewer && !handoffViewer()) break;
        if (response.status === 401 || response.status === 403) {
          return { response, data: { ok: false, pending: true, access_denied: true } };
        }
        if (changedViewer) {
          lastData = lastPartial = lastPartialResponse = null;
          cachePendingRecovery = false;
          attempt += 1;
          continue;
        }
        const data = result.data;
        lastData = data;
        const cacheStatus = String(response.headers.get("X-WebR-Cache") || "").toLowerCase();
        cachePending = !lastPartial && requestData.get("tag") === "rcommunity" &&
          response.ok && cacheStatus === "pending" && isCommunityArticleListCachePending(data);
        if (cachePending) cachePendingRecovery = true;
        else if (cachePendingRecovery && (!response.ok || isCommunityArticleListPending(data))) break;
        if (response.ok && cacheStatus !== "pending" && !isCommunityArticleListPending(data)) {
          if (!isCommunityArticleListRetryablePartial(data)) return { response, data };
          lastPartial = data;
          lastPartialResponse = response;
          onPartial(data);
        }
      } catch (error) {
        if (!stopped) console.error("[fetchCommunityArticleListResponse] failed", error);
        if (cachePendingRecovery) break;
      } finally {
        if (timer) window.clearTimeout(timer);
        timer = null;
        controller = null;
      }
      if (stopped || !isCurrent() || (!cachePending && (attempt >= COMMUNITY_CARD_FETCH_ATTEMPTS ||
          (!lastPartial && attempt >= pendingAttempts)))) break;
      if (lastPartial || cachePending) {
        const gap = cachePending ? COMMUNITY_CACHE_PENDING_GAP_MS : COMMUNITY_PARTIAL_RETRY_MS;
        if (cachePending && pendingFollowups >= COMMUNITY_CACHE_PENDING_FOLLOWUPS) break;
        if (performance.now() + gap >= deadline) break;
        if (cachePending) pendingFollowups += 1;
        await new Promise((resolve) => {
          wake = resolve;
          timer = window.setTimeout(resolve, gap);
        });
        wake = null;
        timer = null;
      } else {
        await sleepCommunityCardRetry(attempt);
      }
      if (!cachePending) attempt += 1;
    }
    return { response: lastPartial ? lastPartialResponse : response, data: lastPartial || {
      ok: false,
      pending: true,
      message: communityArticleListPendingMessage(lastData),
      count: { cnt: 0 },
      list: {}
    } };
  } finally {
    window.removeEventListener("pagehide", stop);
    if (timer) window.clearTimeout(timer);
  }
}
async function loadCommunityBoardCard(def, page) {
  const localeEpoch = communityLocaleEpoch;
  const cardPage = Math.max(1, Number(page || 1));
  communityState.cardPages[def.tag] = cardPage;
  let requestKey = communityCardRequestKey(def.tag, cardPage);
  let previousData = communityDisplayLocale() === "ko" ? communityCardLastGood[requestKey] || null : null;
  const target = document.getElementById("div_community_card_" + def.tag);
  if (target && !previousData) {
    ReactDOM.render(/* @__PURE__ */ React.createElement(CommunityCardSkeletonBody, { tag: def.tag, title: def.title }), target);
  }
  const renderPartial = (data) => {
    const host = document.getElementById("div_community_card_" + def.tag);
    if (host) {
      const displayData = previousData ? { ...data, list: previousData.list } : data;
      ReactDOM.render(/* @__PURE__ */ React.createElement(CommunityBoardCard, { def, data: displayData }), host);
    }
  };
  const data = await fetchCommunityCardData(def.tag, cardPage, COMMUNITY_CARD_FETCH_ATTEMPTS, renderPartial, () => {
    if (document.getElementById("div_community_card_" + def.tag) !== target) return false;
    requestKey = communityCardRequestKey(def.tag, cardPage);
    previousData = null;
    if (target) ReactDOM.render(React.createElement(CommunityCardSkeletonBody, { tag: def.tag, title: def.title }), target);
    return true;
  });
  if (localeEpoch !== communityLocaleEpoch || communityState.cardPages[def.tag] !== cardPage ||
      requestKey !== communityCardRequestKey(def.tag, cardPage)) return;
  if (isCommunityArticleListPending(data)) {
    if (data.access_denied) delete communityCardLastGood[requestKey];
    const host = document.getElementById("div_community_card_" + def.tag);
    if (host) {
      ReactDOM.render(/* @__PURE__ */ React.createElement(CommunityBoardCard, { def, data: data.access_denied ? data : previousData || data }), host);
    }
    return;
  }
  if (isCommunityArticleListPartial(data)) {
    renderPartial(data);
    return;
  }
  if (communityDisplayLocale() === "ko") communityCardLastGood[requestKey] = data;
  const totalPages = Math.max(1, Math.ceil(Number(data && data.count ? data.count.cnt || 0 : 0) / COMMUNITY_CARD_PAGE_SIZE));
  if (Object.keys(data.list || {}).length === 0 && cardPage > totalPages) {
    return loadCommunityBoardCard(def, totalPages);
  }
  const host = document.getElementById("div_community_card_" + def.tag);
  if (host) {
    ReactDOM.render(/* @__PURE__ */ React.createElement(CommunityBoardCard, { def, data }), host);
  }
}
async function getCommunityBoardCards() {
  const cards = activeCommunityCardDefinitions();
  let nextCardIndex = 0;
  async function loadNextCard() {
    while (nextCardIndex < cards.length) {
      const def = cards[nextCardIndex];
      nextCardIndex += 1;
      await loadCommunityBoardCard(def, communityState.cardPages[def.tag] || 1);
    }
  }
  const workers = Array.from({ length: Math.min(COMMUNITY_CARD_MAX_CONCURRENCY, cards.length) }, () => loadNextCard());
  await Promise.all(workers);
}
async function goToCommunityCardPage(tag, page) {
  const def = communityCardDefinitions().find((item) => item.tag === tag);
  if (!def) {
    return;
  }
  await loadCommunityBoardCard(def, page);
  const target = document.getElementById("div_community_card_" + tag);
  if (target && typeof target.scrollIntoView === "function") {
    target.scrollIntoView({ behavior: "smooth", block: "start" });
  }
}
async function get_article_list(loadMode, requestedPage = 1) {
  const localeEpoch = communityLocaleEpoch;
  function ArticleList(props) {
    const article_list = Object.keys(props.data || {}).map((key) => /* @__PURE__ */ React.createElement(LatestArticleItem, { key, data: props.data[key] }));
    const listContent = article_list.length === 0 ? props.partialData ? null : /* @__PURE__ */ React.createElement("div", { class: "flex min-h-[160px] items-center justify-center rounded-lg bg-slate-50 text-sm text-slate-500" }, communityT("\uD45C\uC2DC\uD560 \uCD5C\uC2E0 \uAE00\uC774 \uC5C6\uC2B5\uB2C8\uB2E4.")) : /* @__PURE__ */ React.createElement("div", { class: "flex flex-col justify-center items-start w-full divide-y divide-slate-100" }, article_list);
    if (!props.isMain) {
      return props.partialData ? /* @__PURE__ */ React.createElement("div", { class: "flex w-full flex-col gap-3" }, /* @__PURE__ */ React.createElement(CommunityArticlePartialNotice, { data: props.partialData }), listContent) : listContent;
    }
    return /* @__PURE__ */ React.createElement("div", { class: "flex flex-col justify-center items-center border border-gray-300 rounded-xl space-y-4 w-full p-8" }, /* @__PURE__ */ React.createElement(Div_box_header, { title: props.title || communityT("\uCD5C\uC2E0 \uAE00"), count: communityState.article_counter > 0 ? communityState.article_counter.toLocaleString("ko-KR") : null }), props.partialData ? /* @__PURE__ */ React.createElement(CommunityArticlePartialNotice, { data: props.partialData }) : null, listContent, props.paginate !== false && /* @__PURE__ */ React.createElement(ArticlePagination, { currentPage: communityState.page_num, totalCount: communityState.article_counter }));
  }
  communityState.toggle_page = true;
  const request_data = new FormData();
  request_data.append("lang", communityDisplayLocale());
  const activeTag = normalizedCommunityTag();
  const privateFilter = activeTag === "mine" || activeTag === "commented";
  request_data.append("tag", privateFilter ? "all" : activeTag);
  const tagSub = privateFilter ? "" : normalizedCommunityTagSub();
  if (tagSub !== "") {
    request_data.append("tag_sub", tagSub);
  }
  const replaceMainList = loadMode === "init" || loadMode === "search" || loadMode === "page";
  if (replaceMainList) {
    const nextPage = Number(requestedPage);
    communityState.page_num = Number.isFinite(nextPage) && nextPage > 0 ? Math.floor(nextPage) : 1;
    ReactDOM.render(/* @__PURE__ */ React.createElement(Div_article_list_skeleton, null), document.getElementById("div_article_list"));
  } else {
    communityState.page_num += 1;
    ReactDOM.render(/* @__PURE__ */ React.createElement(Div_article_list_skeleton, null), document.getElementById(`div_article_list_${communityState.page_num}`));
  }
  const searchText = communitySearchText();
  if (searchText !== "") {
    request_data.append("txt_search", searchText);
    request_data.append("search_scope", communitySearchScope());
  }
  const sourceGroup = communitySourceGroup();
  if (sourceGroup) {
    request_data.append("source_group", sourceGroup);
  }
  if (privateFilter) {
    const targetId = replaceMainList ? "div_article_list" : `div_article_list_${communityState.page_num}`;
    if (!gv_username) {
      communityState.article_counter = 0;
      ReactDOM.render(/* @__PURE__ */ React.createElement("div", { class: "flex min-h-[180px] w-full items-center justify-center rounded-xl border border-gray-300 bg-white p-8 text-sm text-slate-500" }, communityT("\uB85C\uADF8\uC778\uC774 \uD544\uC694\uD569\uB2C8\uB2E4.")), document.getElementById(targetId));
      communityState.toggle_page = false;
      return;
    }
    const endpoint = activeTag === "mine" ? "/blank/ajax_board/get_my_article_list/" : "/blank/ajax_board/get_my_comment_list/";
    const privateData = await fetch(endpoint, {
      method: "POST",
      headers: { "X-CSRFToken": getCookie("csrftoken") },
      body: request_data
    }).then((res) => res.json());
    if (localeEpoch !== communityLocaleEpoch) return;
    const listData = activeTag === "mine" ? filterIndexedRows(privateData, searchText, communitySearchScope()) : commentsToCommentedArticleRows(privateData, searchText, communitySearchScope());
    communityState.article_counter = Object.keys(listData).length;
    ReactDOM.render(
      /* @__PURE__ */ React.createElement(ArticleList, { data: listData, isMain: true, title: activeTag === "mine" ? communityT("\uB0B4\uAC00 \uC4F4 \uAE00") : communityT("\uB0B4\uAC00 \uB313\uAE00\uC744 \uC4F4 \uAE00"), paginate: false }),
      document.getElementById(targetId)
    );
    communityState.toggle_page = false;
    return;
  }
  request_data.append("page", communityState.page_num);
  const targetId = replaceMainList ? "div_article_list" : `div_article_list_${communityState.page_num}`;
  const cachedData = replaceMainList ? readCommunityArticlePageCache(communityState.page_num, searchText) : null;
  if (cachedData) {
    communityState.article_counter = cachedData["count"] ? cachedData["count"].cnt : 0;
    const totalPages = Math.max(1, Math.ceil(Number(communityState.article_counter || 0) / COMMUNITY_PAGE_SIZE));
    const listData = cachedData && cachedData.list ? cachedData.list : {};
    if (replaceMainList && Object.keys(listData).length === 0 && communityState.page_num > totalPages) {
      await get_article_list("page", totalPages);
      return;
    }
    ReactDOM.render(
      /* @__PURE__ */ React.createElement(ArticleList, { data: listData, isMain: replaceMainList }),
      document.getElementById(targetId)
    );
    communityState.toggle_page = false;
    prefetchCommunityArticlePages(communityState.page_num, totalPages, searchText);
    return;
  }
  let response;
  let data;
  const capturedPage = communityState.page_num;
  let requestKey = communityArticlePageCacheKey(capturedPage, searchText);
  const requestScope = communityArticlePageCacheKey(capturedPage, searchText, false);
  const requestTarget = document.getElementById(targetId);
  try {
    ({ response, data } = await fetchCommunityArticleListResponse(request_data, 1,
      () => localeEpoch === communityLocaleEpoch && communityState.page_num === capturedPage &&
        requestKey === communityArticlePageCacheKey(capturedPage, communitySearchText()),
      (partialData) => {
        communityState.article_counter = 0;
        ReactDOM.render(
          /* @__PURE__ */ React.createElement(ArticleList, { data: partialData.list, isMain: replaceMainList, partialData, paginate: false }),
          document.getElementById(targetId)
        );
      }, () => {
        if (document.getElementById(targetId) !== requestTarget || localeEpoch !== communityLocaleEpoch || communityState.page_num !== capturedPage ||
            requestScope !== communityArticlePageCacheKey(capturedPage, communitySearchText(), false) ||
            requestKey === communityArticlePageCacheKey(capturedPage, communitySearchText())) return false;
        requestKey = communityArticlePageCacheKey(capturedPage, communitySearchText());
        communityState.article_counter = 0;
        ReactDOM.render(React.createElement(Div_article_list_skeleton, null), document.getElementById(targetId));
        return true;
      }));
    if (localeEpoch !== communityLocaleEpoch || communityState.page_num !== capturedPage ||
        requestKey !== communityArticlePageCacheKey(capturedPage, communitySearchText())) return;
  } catch (error) {
    console.error("[get_article_list] failed", error);
    data = { ok: false, pending: true };
  }
  if (!response || !response.ok || isCommunityArticleListPending(data)) {
    ReactDOM.render(
      /* @__PURE__ */ React.createElement(CommunityArticlePendingNotice, { data }),
      document.getElementById(targetId)
    );
    communityState.toggle_page = false;
    return;
  }
  if (isCommunityArticleListPartial(data)) {
    communityState.article_counter = 0;
    const listData = data && data.list ? data.list : {};
    ReactDOM.render(
      /* @__PURE__ */ React.createElement(ArticleList, { data: listData, isMain: replaceMainList, partialData: data, paginate: false }),
      document.getElementById(targetId)
    );
    communityState.toggle_page = false;
    return;
  }
  if (replaceMainList) {
    writeCommunityArticlePageCache(communityState.page_num, searchText, data);
  }
  communityState.article_counter = data["count"] ? data["count"].cnt : 0;
  const totalPages = Math.max(1, Math.ceil(Number(communityState.article_counter || 0) / COMMUNITY_PAGE_SIZE));
  const listData = data && data.list ? data.list : {};
  if (replaceMainList && Object.keys(listData).length === 0 && communityState.page_num > totalPages) {
    await get_article_list("page", totalPages);
    return;
  }
  ReactDOM.render(
    /* @__PURE__ */ React.createElement(ArticleList, { data: listData, isMain: replaceMainList }),
    document.getElementById(targetId)
  );
  communityState.toggle_page = false;
  prefetchCommunityArticlePages(communityState.page_num, totalPages, searchText);
}
async function goToArticlePage(page) {
  const nextPage = Math.max(1, Number(page || 1));
  await get_article_list("page", nextPage);
  const target = document.getElementById("div_article_list");
  if (target && typeof target.scrollIntoView === "function") {
    target.scrollIntoView({ behavior: "smooth", block: "start" });
  }
}
async function click_btn_search() {
  communitySearchText();
  resetListPagination();
  renderListPageShell();
  if (isCommunityCardMode()) {
    await getCommunityBoardCards();
  } else {
    await get_article_list("search");
  }
}
async function handleSearchScopeChange(value) {
  communityState.searchScope = normalizeCommunitySearchScope(value);
  const searchText = communitySearchText();
  renderListPageShell();
  if (searchText) {
    resetListPagination();
    if (isCommunityCardMode()) {
      await getCommunityBoardCards();
    } else {
      await get_article_list("search");
    }
  }
}
async function handleChangeRCommunitySource(value) {
  url = "rcommunity";
  sub = "";
  init_url = getCommunityBaseUrl("rcommunity");
  header_title = getCommunityHeaderTitle("rcommunity");
  communityState.sourceGroup = normalizeRCommunitySourceGroup(value);
  resetListPagination();
  renderListPageShell();
  const listPromise = getCommunityBoardCards();
  refreshSidebarWidgets();
  await listPromise;
}
async function handleChangeTab(tab) {
  if (!isTabbedCommunityUrl(tab)) {
    tab = "all";
  }
  url = tab;
  sub = "";
  if (tab !== "rcommunity") {
    communityState.sourceGroup = "";
  }
  init_url = getCommunityBaseUrl(tab);
  header_title = getCommunityHeaderTitle(tab);
  resetListPagination();
  renderListPageShell();
  const listPromise = isCommunityCardMode() ? getCommunityBoardCards() : get_article_list("init");
  refreshSidebarWidgets();
  await listPromise;
}
function ensureListScrollListener() {
  communityState.listScrollBound = true;
}
async function set_main_list() {
  resetListPagination();
  renderListPageShell();
  const listPromise = isCommunityCardMode() ? getCommunityBoardCards() : get_article_list("init");
  refreshSidebarWidgets();
  await listPromise;
}
function Div_article_read_buttons(props) {
  const btnClass = "font-medium rounded-lg text-sm px-5 py-2.5 text-center w-full";
  const writeBtn = `text-white bg-gradient-to-r from-blue-500 via-blue-600 to-blue-700 ${btnClass} hover:bg-gradient-to-br focus:ring-4 focus:outline-none focus:ring-blue-300`;
  const listBtn = `text-gray-900 bg-white border border-gray-900 ${btnClass} focus:outline-none hover:bg-gray-300 focus:ring-4 focus:ring-gray-100`;
  const editBtn = `text-green-700 border border-green-700 ${btnClass} py-1 hover:text-white hover:bg-green-800 focus:ring-4 focus:outline-none focus:ring-green-300`;
  const deleteBtn = `text-red-700 border border-red-700 ${btnClass} py-1 hover:text-white hover:bg-red-800 focus:ring-4 focus:outline-none focus:ring-red-300`;
  const blockBtn = `text-slate-700 border border-slate-700 ${btnClass} py-1 hover:text-white hover:bg-slate-800 focus:ring-4 focus:outline-none focus:ring-slate-300`;
  const showBlockAuthor = canAdminBlockAuthor(props.data);
  const adminGridClass = showBlockAuthor ? "grid grid-cols-1 sm:grid-cols-3 justify-center items-center gap-2 w-full" : "grid grid-cols-2 justify-center items-center gap-2 w-full";
  return /* @__PURE__ */ React.createElement("div", { class: "flex flex-col justify-center items-center w-full space-y-2" }, /* @__PURE__ */ React.createElement("div", { class: "flex flex-col justify-center items-center space-y-2 w-full" }, /* @__PURE__ */ React.createElement("button", { type: "button", onClick: () => gv_username ? location.href = init_url + "write/" : alert(communityT("\uB85C\uADF8\uC778\uC774 \uD544\uC694\uD569\uB2C8\uB2E4.")), class: writeBtn }, communityT("\uC0C8 \uAE00 \uC4F0\uAE30")), /* @__PURE__ */ React.createElement("a", { href: init_url, class: listBtn }, communityT("\uBAA9\uB85D\uC73C\uB85C"))), props.data.check_reader !== "user" && /* @__PURE__ */ React.createElement("div", { class: adminGridClass }, /* @__PURE__ */ React.createElement("button", { onClick: () => location.href = init_url + "edit/" + orderID + "/", class: editBtn }, communityT("\uC218\uC815")), /* @__PURE__ */ React.createElement("button", { onClick: click_btn_delete, class: deleteBtn }, communityT("\uC0AD\uC81C")), showBlockAuthor && /* @__PURE__ */ React.createElement("button", { onClick: () => adminBlockAuthor("article", orderID, props.data.user_nickname || communityT("\uC791\uC131\uC790")), class: blockBtn }, communityT("\uC791\uC131\uC790 \uCC28\uB2E8"))));
}
// Preserve the exact text and selection order. In Arabic prose the neutral
// parentheses of R calls and the separators of ISO dates can appear reversed.
function digestTechnicalRuns(text) {
  return text.split(/([A-Za-z_][A-Za-z0-9_.]*(?:::[A-Za-z_][A-Za-z0-9_.]*)?\(\)|[0-9]{4}[-‑][0-9]{2}[-‑][0-9]{2})/);
}
function digestReadTitle(data, title) {
  if (data.category_url !== "rcommunity" || data.display_title_language !== "ar") return title;
  return React.createElement("span", { dir: "rtl" },
    digestTechnicalRuns(title).map((part, i) => i % 2 ? React.createElement("bdi", { dir: "ltr", key: i }, part) : part));
}
function isolateDigestTechnicalRuns(root) {
  const walker = document.createTreeWalker(root, NodeFilter.SHOW_TEXT);
  const pending = [];
  for (let node = walker.nextNode(); node; node = walker.nextNode()) {
    if (node.parentElement.closest("a,bdi,code,pre,math,svg,[contenteditable]")) continue;
    const parts = digestTechnicalRuns(node.data);
    if (parts.length > 1) pending.push([node, parts]);
  }
  for (const [node, parts] of pending) {
    const fragment = document.createDocumentFragment();
    parts.forEach((part, i) => {
      if (!(i % 2)) { fragment.append(part); return; }
      const run = document.createElement("bdi");
      run.dir = "ltr";
      run.textContent = part;
      fragment.append(run);
    });
    node.replaceWith(fragment);
  }
}
function Div_article_read_header(props) {
  const title = cleanBoardTitle(props.data.title) || communityT("\uC81C\uBAA9 \uC5C6\uC74C");
  return /* @__PURE__ */ React.createElement("div", { class: "flex flex-col justify-center items-start py-4 border-t border-b border-gray-200 w-full" }, /* @__PURE__ */ React.createElement("div", { class: "flex flex-row justify-start items-end w-full" }, /* @__PURE__ */ React.createElement("span", { lang: props.data.display_title_language || "ko", class: "flex flex-row justify-start items-center text-lg font-extrabold w-full space-x-2" }, digestReadTitle(props.data, title), /* @__PURE__ */ React.createElement("div", null), /* @__PURE__ */ React.createElement(Span_btn_article_new, { toggle: props.data.is_new }), /* @__PURE__ */ React.createElement(Span_btn_article_secret, { toggle: props.data.is_secret }), /* @__PURE__ */ React.createElement(Span_btn_my_article, { toggle: props.data.check_reader }))), /* @__PURE__ */ React.createElement("div", { class: "flex flex-row justify-end items-center w-full" }, /* @__PURE__ */ React.createElement("span", { class: "flex flex-row justify-end items-center text-md font-normal w-full space-x-2" }, /* @__PURE__ */ React.createElement(Span_btn_user, { user_nickname: props.data.user_nickname, role: props.data.user_role }), /* @__PURE__ */ React.createElement(Span_btn_date, { date: props.data.created_at }), /* @__PURE__ */ React.createElement(Span_btn_article_read, { cnt_read: props.data.cnt_read }), /* @__PURE__ */ React.createElement(Span_btn_article_comment, { cnt_comment: props.data.cnt_comment }))));
}
function Div_article_read_file() {
  const data = communityState.articleData;
  if (!data)
    return null;
  const isExternalSource = data.category_url === "rblogger" || data.category_url === "rproject";
  const hasUrl = !!data.url;
  const attachments = normalizeAttachmentList(data);
  const hasFile = attachments.length > 0;
  if (data.is_secret === 1 && data.check_reader !== "admin" && data.check_reader !== "writer") {
    return null;
  }
  if (isExternalSource && !hasUrl) {
    return null;
  }
  if (!isExternalSource && !hasFile) {
    return null;
  }
  if (isExternalSource) {
    return /* @__PURE__ */ React.createElement("section", { class: "bg-white py-8 lg:py-16 antialiased" }, /* @__PURE__ */ React.createElement("div", { class: "w-full mx-auto px-4 space-y-2" }, /* @__PURE__ */ React.createElement("div", { class: "flex justify-between items-center mb-6" }, /* @__PURE__ */ React.createElement("h2", { class: "text-md lg:text-lg font-bold text-gray-900" }, communityT("\uC6D0\uBB38 \uB9C1\uD06C"))), /* @__PURE__ */ React.createElement("form", { class: "mb-3" }, /* @__PURE__ */ React.createElement("div", { class: "w-full bg-gray-50 rounded-lg border border-gray-200" })), /* @__PURE__ */ React.createElement("div", { class: "flex flex-row justify-start items-start w-full" }, /* @__PURE__ */ React.createElement(
      "a",
      {
        href: data.url,
        target: "_blank",
        rel: "noopener noreferrer",
        class: "text-blue-600 underline break-all text-md cursor-pointer hover:text-blue-800 hover:bg-gray-50 px-1 py-0.5 rounded"
      },
      data.url
    ))));
  }
  return /* @__PURE__ */ React.createElement("section", { class: "bg-white py-8 lg:py-16 antialiased" }, /* @__PURE__ */ React.createElement("div", { class: "w-full mx-auto px-4 space-y-2" }, /* @__PURE__ */ React.createElement("div", { class: "flex justify-between items-center mb-6" }, /* @__PURE__ */ React.createElement("h2", { class: "text-md lg:text-lg font-bold text-gray-900" }, communityT("\uCCA8\uBD80\uD30C\uC77C"))), /* @__PURE__ */ React.createElement("form", { class: "mb-3" }, /* @__PURE__ */ React.createElement("div", { class: "w-full bg-gray-50 rounded-lg border border-gray-200" })), /* @__PURE__ */ React.createElement("div", { class: "flex flex-col justify-start items-start w-full gap-2" }, attachments.map((file, index) => /* @__PURE__ */ React.createElement(
    "a",
    {
      key: "article_file_" + index,
      href: getFileHref(file.file_url || file.url_file),
      target: "_blank",
      class: "flex flex-row justify-end items-center text-md font-normal w-fit space-x-2 cursor-pointer hover:bg-gray-100"
    },
    file.file_name || file.origin_file_name || file.file_url
  )))));
}
function CommunityCommentPending() {
  return React.createElement("section", { "data-webr-comment-pending": "true", class: "w-full rounded-lg border border-gray-200 bg-white p-5 space-y-3" },
    React.createElement("h2", { class: "text-lg font-bold text-gray-900" }, communityT("댓글")),
    React.createElement("p", { role: "status", "aria-live": "polite", class: "text-sm text-gray-500" }, communityT("댓글을 불러오고 있습니다.")),
    React.createElement("div", { "aria-hidden": "true", class: "h-16 w-full rounded bg-gray-200 animate-pulse" }));
}
function beginCommunityCommentPending(target) {
  target.setAttribute("aria-busy", "true");
  target.setAttribute("data-webr-comment-state", "pending");
  document.getElementById(target.id + "_action_status")?.remove();
  if (target.querySelector("[data-webr-comment-pending],[data-webr-comment-pending-addon]")) return;
  if (!target.firstChild) {
    ReactDOM.render(React.createElement(CommunityCommentPending), target);
    return;
  }
  // A refresh leaves verified rows and the current editable draft in place.
  const pending = document.createElement("div");
  pending.setAttribute("data-webr-comment-pending-addon", "true");
  pending.className = "mt-3 space-y-2";
  const status = document.createElement("p");
  status.setAttribute("role", "status"); status.className = "text-sm text-gray-500";
  status.textContent = communityT("댓글을 불러오고 있습니다.");
  const pulse = document.createElement("div");
  pulse.setAttribute("aria-hidden", "true"); pulse.className = "h-4 w-full rounded bg-gray-200 animate-pulse";
  pending.append(status, pulse); target.appendChild(pending);
}
function finishCommunityCommentPending(target, state) {
  target.querySelectorAll("[data-webr-comment-pending-addon]").forEach(node => node.remove());
  target.setAttribute("aria-busy", "false");
  target.setAttribute("data-webr-comment-state", state);
  if (target.querySelector("[data-webr-comment-pending]"))
    ReactDOM.render(React.createElement("h2", { class: "text-lg font-bold text-gray-900" }, communityT("댓글")), target);
}
function ReadMain() {
  return /* @__PURE__ */ React.createElement("div", { class: "flex flex-col justify-center items-center py-8 w-full max-w-screen-2xl mx-auto px-4 sm:px-6 lg:px-8" }, /* @__PURE__ */ React.createElement("div", { id: "div_community_read_section", className: "w-full" }), /* @__PURE__ */ React.createElement("div", { class: "flex flex-col justify-center items-center w-full space-y-4" }, /* @__PURE__ */ React.createElement("div", { id: "div_article_read_buttons", class: "w-full max-w-5xl flex justify-end" }), /* @__PURE__ */ React.createElement("div", { class: "w-full max-w-5xl" }, /* @__PURE__ */ React.createElement("div", { class: "w-full", id: "div_community_read_header" }, /* @__PURE__ */ React.createElement("div", { class: "w-full h-12 bg-gray-300 mb-4 animate-pulse" })), /* @__PURE__ */ React.createElement("div", { class: "w-full", id: "div_community_read_content" }, /* @__PURE__ */ React.createElement("div", { class: "w-full h-48 bg-gray-300 mb-4 animate-pulse" })), /* @__PURE__ */ React.createElement("div", { id: "div_community_read_originals" }), React.createElement("div", { class: "w-full", id: "div_community_read_file" }, /* @__PURE__ */ React.createElement("div", { class: "w-full h-12 bg-gray-300 mb-4 animate-pulse" })), /* @__PURE__ */ React.createElement("div", { class: "w-full", id: "div_community_read_comment", "aria-busy": "true", "data-webr-comment-state": "pending" }, React.createElement(CommunityCommentPending)))));
}
// The shared detail URL starts without a board identity. Redraw just the
// section heading after the current parent is accepted. Leave comment controls,
// drafts and focus in their existing roots during a language change.
function renderReadSectionHeader(article) {
  const target = document.getElementById("div_community_read_section");
  if (!target) return;
  const title = getCommunityHeaderTitle(article ? url : "all");
  const section = communityT("커뮤니티");
  ReactDOM.render(React.createElement(Div_page_header, {
    title, subtitle: title === section ? "" : section
  }), target);
}
function renderReadPageShell() {
  ReactDOM.render(/* @__PURE__ */ React.createElement(ReadMain, null), document.getElementById("div_main"));
  renderReadSectionHeader(null);
}
// Only the accepted article response can supply these links. Keep the
// auxiliary view separate from rich text, editor state and comments.
function CommunityOriginals({ article }) {
  if (!article || article.source !== "rcommunity" || article.category_url !== "rcommunity" ||
      String(article.is_secret) !== "0" || !Array.isArray(article.original_links)) return null;
  const links = new Map();
  const sites = {
    "stackoverflow.com": "Stack Overflow", "forum.posit.co": "Posit Community",
    "stats.stackexchange.com": "Cross Validated", "www.reddit.com": "Reddit",
    "old.reddit.com": "Reddit", "www.mail-archive.com": "The Mail Archive",
    "bsky.app": "Bluesky", "cran.r-project.org": "CRAN"
  };
  for (const entry of article.original_links) {
    const value = entry?.url;
    if (typeof value !== "string" || !/^https?:\/\//.test(value) || /[\s\\]/.test(value)) continue;
    let link;
    try { link = new URL(value); } catch (_) { continue; }
    if (link.username || link.password || link.port || link.search || link.hash ||
        !/^([a-z0-9-]+\.)+[a-z]{2,63}$/.test(link.hostname) ||
        (link.protocol === "http:" && !["www.mail-archive.com", "bsky.brid.gy"].includes(link.host)) ||
        links.has(link.href)) continue;
    const name = sites[link.hostname] || link.hostname;
    const title = typeof entry.title === "string" ? entry.title.trim() : "";
    links.set(link.href, { href: link.href, name, title, status: entry.status });
  }
  if (!links.size) return null;

  const h = React.createElement;
  const icon = (d, kind) => h("svg", { className: "webr-ref-" + kind, width: 16, height: 16, viewBox: "0 0 24 24",
    stroke: "currentColor", fill: "none", strokeWidth: 1.8, strokeLinecap: "round", strokeLinejoin: "round",
    "aria-hidden": true, focusable: false }, h("path", { d }));
  const label = h("span", { className: "webr-ref-label" },
    icon("M10 13a5 5 0 0 0 7.5.5l3-3a5 5 0 0 0-7-7l-1.7 1.7 M14 11a5 5 0 0 0-7.5-.5l-3 3a5 5 0 0 0 7 7l1.7-1.7", "chain"),
    communityT("원문 링크"));
  const rows = Array.from(links.values());
  const many = rows.length > 1;
  const names = Array.from(new Set(rows.map(item => item.name)));
  const commonSite = many && names.length === 1 && rows.every(item => item.title);
  const anchor = ({ href, name, title, status }, i) => h("a", {
    title: communityT("원문 보기"),
    href, target: "_blank", rel: "noopener noreferrer", className: "webr-ref-link"
  }, many && h("span", {className: "webr-ref-number"}, String(i + 1).padStart(2, "0")),
    !commonSite && h("bdi", { className: "webr-ref-site" }, name),
    title && h("bdi", { className: "webr-ref-title", "data-webr-user-content": "" }, title),
    status === "gone" && h("span", {className: "webr-ref-note"}, communityT("원문이 삭제되었습니다.")),
    status === "unavailable" && h("span", {className: "webr-ref-note"}, communityT("현재 원문에 접근할 수 없습니다.")),
    icon("M6 18 18 6 M7 6h11v11", "arrow"));
  const box = {className: "webr-refs", lang: communityDisplayLocale(), dir: communityDisplayLocale() === "ar" ? "rtl" : "ltr"};
  const count = links.size.toLocaleString(box.lang);
  const sources = !many ? h("div", box, label, anchor(rows[0], 0)) :
    h("details", box,
      h("summary", { "aria-label": communityT("출처 {count}개", { count }) },
        label, h("span", {className: "webr-ref-count"}, count),
        h("bdi", {className: "webr-ref-preview"}, names.slice(0, 2).join(" · ") + (names.length > 2 ? " …" : "")),
        h("span", {className: "webr-ref-open"}, communityT("펼치기")),
        h("span", {className: "webr-ref-close"}, communityT("접기")),
        icon("m6 9 6 6 6-6", "toggle")),
      h("ol", null, rows.map((item, i) => h("li", { key: item.href }, anchor(item, i)))));
  const related = new Map();
  if (Array.isArray(article.related_packages)) {
    for (const item of article.related_packages.slice(0, 12)) {
      const name = item?.name;
      if (typeof name !== "string" || !/^[A-Za-z][A-Za-z0-9.]{0,99}$/.test(name)) continue;
      const query = item.locale === box.lang && box.lang !== "ko" ? "?lang=" + encodeURIComponent(box.lang) : "";
      related.set(name, "/r-ecosystem/packages/" + name + "/" + query);
    }
  }
  if (!related.size) return sources;
  return h(React.Fragment, null, sources,
    h("div", {className: "webr-ref-related", dir: box.dir, lang: box.lang},
      h("span", null, communityT("관련 패키지")),
      ...Array.from(related, ([name, href]) => h("a", {key: name, href, dir: "ltr"}, name))));
}

function set_article() {
  renderReadSectionHeader(communityState.articleData);
  const originals = document.getElementById("div_community_read_originals");
  if (originals) ReactDOM.render(React.createElement(CommunityOriginals, { article: communityState.articleData }), originals);
  ReactDOM.render(/* @__PURE__ */ React.createElement(Div_article_read_header, { data: communityState.articleData }), document.getElementById("div_community_read_header"));
  ReactDOM.render(/* @__PURE__ */ React.createElement(Div_article_read_buttons, { data: communityState.articleData }), document.getElementById("div_article_read_buttons"));
  ReactDOM.render(/* @__PURE__ */ React.createElement(Div_article_read_file, null), document.getElementById("div_community_read_file"));
  const contentEl = document.querySelector("#div_community_read_content");
  WebRSolidEdit.renderContent(contentEl, communityState.articleData.content);
  if (contentEl) {
    contentEl.lang = communityState.articleData.display_content_language || "ko";
    const categoryURL = String(communityState.articleData && communityState.articleData.category_url || "").trim().toLowerCase();
    contentEl.classList.toggle("webr-rcommunity-digest-viewer", categoryURL === "rcommunity");
    if (categoryURL === "rcommunity" && contentEl.lang === "ar") isolateDigestTechnicalRuns(contentEl);
  }
}
let communityDetailRead = null;
function communityDetailOwnerKey(includeRole = true) {
  return JSON.stringify([String(orderID || "").toLowerCase(), communityLocaleEpoch, communityDisplayLocale(),
    getCommunityMode(), window.location.pathname,
    typeof gv_username === "undefined" || gv_username == null ? "" : String(gv_username),
    !includeRole || window.gv_role == null ? "" : String(window.gv_role)]);
}
function sameCommunityDetailDocument(state) {
  return communityDetailRead === state && !state.cancelled && state.scope === communityDetailOwnerKey(false) &&
    document.getElementById("div_community_read_header") === state.target;
}
function currentCommunityDetail(state) {
  return sameCommunityDetailDocument(state) && state.key === communityDetailOwnerKey();
}
function handoffCommunityDetailRole(state) {
  if (!sameCommunityDetailDocument(state) || state.expired || performance.now() >= state.deadline) return false;
  state.key = communityDetailOwnerKey();
  return true;
}
function clearCommunityDetailBody() {
  communityState.articleData = null;
  communityState.commentData = null;
  for (const id of ["div_community_read_content", "div_community_read_originals", "div_community_read_file", "div_article_read_buttons", "div_community_read_comment"]) {
    const target = document.getElementById(id);
    if (target) {
      if (id === "div_community_read_content") target.replaceChildren();
      else ReactDOM.render(null, target);
    }
  }
}
function cancelCommunityDetail(state = communityDetailRead) {
  if (!state) return;
  state.cancelled = true;
  state.controller.abort();
  window.clearTimeout(state.timer);
  window.clearInterval(state.ownerTimer);
  if (state.retryTimer) window.clearTimeout(state.retryTimer);
  if (state.retryResolve) state.retryResolve();
  if (state.cancelResolve) state.cancelResolve();
  if (communityDetailRead === state && document.getElementById("div_community_read_header") === state.target) {
    clearCommunityDetailBody();
    ReactDOM.render(null, state.target);
    state.target.setAttribute("aria-busy", "false");
  }
}
window.addEventListener("pagehide", () => cancelCommunityDetail());
window.addEventListener("popstate", () => cancelCommunityDetail());
window.addEventListener("pageshow", (event) => {
  if (event.persisted && getCommunityMode() === "read" && typeof orderID === "string" && orderID &&
      window.location.pathname.toLowerCase().replace(/\/$/, "").endsWith("/read/" + orderID.toLowerCase()) &&
      document.getElementById("div_community_read_header")) void get_read_article("init");
});
function renderCommunityDetailStatus(state, pending, terminal = false) {
  if (!currentCommunityDetail(state)) {
    if (pending || !sameCommunityDetailDocument(state)) return;
    state.key = communityDetailOwnerKey(); // A role-only timeout may retire the old body, never accept it.
  }
  clearCommunityDetailBody();
  state.target.setAttribute("aria-busy", pending ? "true" : "false");
  const text = pending ? communityT("게시글을 불러오고 있습니다.") : terminal ?
    communityT("게시글을 찾을 수 없거나 읽을 수 없습니다.") :
    communityT("게시글을 불러오지 못했습니다.");
  ReactDOM.render(React.createElement("div", { class: "w-full py-4 space-y-3" },
    React.createElement("p", { role: pending ? "status" : "alert", "aria-live": "polite", class: "text-sm text-gray-600" }, text)), state.target);
  if (pending) {
    const content = document.getElementById("div_community_read_content");
    const motion = window.matchMedia && window.matchMedia("(prefers-reduced-motion: reduce)").matches ? "" : " animate-pulse";
    if (content) {
      const skeleton = document.createElement("div");
      skeleton.setAttribute("aria-hidden", "true");
      skeleton.className = "w-full h-48 bg-gray-200 rounded-lg" + motion;
      content.replaceChildren(skeleton);
    }
  }
}
function validCommunityDetail(data, id) {
  return data && typeof data === "object" && !Array.isArray(data) && data.ok !== false &&
    !data.pending && !data.partial && data.complete !== false && !data.error && !data.board_error &&
    !data.not_found && !data.access_denied && !data.denied && !data.withdrawn &&
    typeof data.uuid === "string" && data.uuid.toLowerCase() === id.toLowerCase() &&
    typeof data.title === "string" && typeof data.content === "string" &&
    typeof data.category_url === "string" && data.category_url.trim() !== "" &&
    ["user", "writer", "admin"].includes(data.check_reader) && [0, 1].includes(data.is_secret);
}
async function readCommunityDetail(state, loadMode) {
  for (let attempt = 1; attempt <= COMMUNITY_CARD_FETCH_ATTEMPTS && sameCommunityDetailDocument(state); attempt += 1) {
    if (performance.now() >= state.deadline) break;
    if (!currentCommunityDetail(state) && !handoffCommunityDetailRole(state)) break;
    try {
      const request_data = new FormData();
      request_data.append("orderID", state.id);
      request_data.append("lang", state.locale);
      const response = await fetch("/blank/ajax_board/get_read_article/", {
        method: "POST", headers: { "X-CSRFToken": getCookie("csrftoken") }, body: request_data, signal: state.controller.signal
      });
      if (!sameCommunityDetailDocument(state)) return;
      if (state.expired || performance.now() >= state.deadline) {
        state.expired = true;
        renderCommunityDetailStatus(state, false);
        return;
      }
      if ([401, 403, 404, 410].includes(response.status)) {
        if (!currentCommunityDetail(state) && !handoffCommunityDetailRole(state)) return;
        renderCommunityDetailStatus(state, false, true);
        return;
      }
      if (!response.ok) break;
      if (!currentCommunityDetail(state)) {
        if (response.body) void response.body.cancel().catch(() => {});
        if (handoffCommunityDetailRole(state)) continue;
        return;
      }
      const data = await response.json();
      if (!sameCommunityDetailDocument(state)) return;
      if (!currentCommunityDetail(state)) {
        if (handoffCommunityDetailRole(state)) continue;
        return;
      }
      if (state.expired || performance.now() >= state.deadline) {
        state.expired = true;
        renderCommunityDetailStatus(state, false);
        return;
      }
      if (data && (data.not_found === true || data.access_denied === true || data.denied === true || data.withdrawn === true)) {
        renderCommunityDetailStatus(state, false, true);
        return;
      }
      if (validCommunityDetail(data, state.id)) {
        communityState.articleData = data;
        syncCommunityReadContext(data);
        if (loadMode === "init" || loadMode === "locale") set_article();
        state.target.setAttribute("aria-busy", "false");
        void get_read_article_comment(state.id);
        if (data.category_url.trim().toLowerCase() === "rblogger" && loadMode === "init") void refresh_article_rblogger(state.id);
        return;
      }
      // Only the original typed pending envelope can trigger another fresh read.
      if (!data || data.ok !== false || data.pending !== true || data.partial || data.error || data.board_error ||
          data.not_found || data.access_denied || data.denied || data.withdrawn) break;
    } catch (_) {
      if (!currentCommunityDetail(state)) {
        if (handoffCommunityDetailRole(state)) continue;
        return;
      }
      break;
    }
    const delay = COMMUNITY_CARD_RETRY_BASE_MS * attempt;
    if (attempt >= COMMUNITY_CARD_FETCH_ATTEMPTS || performance.now() + delay >= state.deadline) break;
    await new Promise((resolve) => {
      state.retryResolve = resolve;
      state.retryTimer = window.setTimeout(resolve, delay);
    });
    state.retryResolve = null;
    state.retryTimer = null;
  }
  if (!currentCommunityDetail(state)) handoffCommunityDetailRole(state);
  renderCommunityDetailStatus(state, false);
}
async function get_read_article(loadMode) {
  const target = document.getElementById("div_community_read_header");
  if (!target || getCommunityMode() !== "read" || typeof orderID !== "string" || !orderID) return;
  const key = communityDetailOwnerKey();
  if (communityDetailRead && communityDetailRead.running && currentCommunityDetail(communityDetailRead)) return communityDetailRead.promise;
  cancelCommunityDetail();
  const state = { target, key, scope: communityDetailOwnerKey(false), id: orderID, locale: communityDisplayLocale(), controller: new AbortController(),
    deadline: performance.now() + COMMUNITY_PARTIAL_RECOVERY_MS, timer: null, ownerTimer: null,
    retryTimer: null, retryResolve: null, cancelResolve: null, cancelled: false, expired: false, running: true };
  communityDetailRead = state;
  renderCommunityDetailStatus(state, true);
  state.ownerTimer = window.setInterval(() => { if (!sameCommunityDetailDocument(state)) cancelCommunityDetail(state); }, 100);
  state.promise = Promise.race([readCommunityDetail(state, loadMode), new Promise((resolve) => { state.cancelResolve = resolve; }),
    new Promise((resolve) => { state.timer = window.setTimeout(() => {
      state.expired = true;
      state.controller.abort();
      renderCommunityDetailStatus(state, false);
      resolve();
    }, COMMUNITY_PARTIAL_RECOVERY_MS); })]).finally(() => {
    state.running = false;
    state.controller.abort();
    window.clearTimeout(state.timer);
    window.clearInterval(state.ownerTimer);
    if (state.retryTimer) window.clearTimeout(state.retryTimer);
    if (state.retryResolve) state.retryResolve();
  });
  return state.promise;
}
async function refresh_article_rblogger(articleId) {
  const request_data = new FormData();
  request_data.append("uuid", articleId);
  try {
    const res = await fetch("/blank/ajax_board/refresh_article_rblogger/", {
      method: "POST",
      headers: { "X-CSRFToken": getCookie("csrftoken") },
      body: request_data
    });
    if (!res.ok) {
      throw new Error(`refresh_article_rblogger HTTP error: ${res.status}`);
    }
    return await res.json();
  } catch (err) {
    console.error("[refresh_article_rblogger] error:", err);
    return null;
  }
}
async function click_btn_delete() {
  if (!confirm(communityT("정말로 삭제할까요?"))) return;
  const state = beginCommunityAction("article-delete", document.getElementById("div_article_read_buttons"));
  if (!state) return;
  const buttons = [...(state.target?.querySelectorAll("button") || [])];
  buttons.forEach((button) => { button.disabled = true; });
  let message = "";
  try {
    const body = new FormData(); body.append("uuid", orderID);
    const data = await articleMutationResponse(state, "delete", "/blank/ajax_board/delete_article/", body);
    if (!data) { message = articlePendingMessage(); return; }
    if (!data || data.checker !== "SUCCESS" || data.error) { message = data?.error || communityActionFailure(state); return; }
    location.href = init_url;
  } catch (_) { message = communityActionFailure(state); }
  finally {
    const owned = communityActionStillOwned(state); finishCommunityAction(state);
    if (owned) { buttons.forEach((button) => { button.disabled = false; }); if (message) communityActionMessage(state, message); }
  }
}

function isAdminViewer() {
  return !!window.gv_is_admin || String(window.gv_role || "").trim() === "\uAD00\uB9AC\uC790";
}
function isBotAuthor(data) {
  const role = String(data && (data.user_role || data.role || data.role_name) || "").trim().toLowerCase();
  const kind = String(data && (data.special_account_kind || data.user_special_account_kind) || "").trim().toLowerCase();
  return role === "bot" || role === "\uBD07" || kind === "bot" || kind === "bot_team" || kind === "internal_bot";
}
function canAdminBlockAuthor(data) {
  return isAdminViewer() && !!data && !isBotAuthor(data);
}
async function adminBlockAuthor(scope, uuid, label) {
  if (!isAdminViewer() || !uuid) return;
  if (!confirm(communityT("{author}님을 차단할까요?", { author: label || communityT("작성자") }))) return;
  const target = document.getElementById(scope === "comment" ? "div_comment_footer_" + uuid : "div_article_read_buttons");
  const state = beginCommunityAction(scope === "comment" ? "comment:" + uuid : "article-delete", target);
  if (!state) return;
  const buttons = [...(target?.querySelectorAll("button") || [])];
  buttons.forEach((button) => { button.disabled = true; });
  let message = "";
  try {
    const body = new FormData(); body.append("scope", scope); body.append("uuid", uuid);
    const data = await communityActionJSON(state, "/blank/ajax_board/admin_block_author/", body);
    if (!data || data.checker !== "SUCCESS" || data.error) { message = data?.error || communityActionFailure(state); return; }
    if (scope === "comment") {
      // A fresh denial must not be merged back from the acknowledged lag buffer.
      Object.values(communityState.commentData || {}).forEach((row) => { if (row.uuid === uuid) row.__optimistic = false; });
      await get_read_article_comment(orderID);
    } else location.href = init_url;
  } catch (_) { message = communityActionFailure(state); }
  finally {
    const owned = communityActionStillOwned(state); finishCommunityAction(state);
    if (owned) { buttons.forEach((button) => { button.disabled = false; }); if (message) communityActionMessage(state, message); }
  }
}

function Div_btn_comment_editor_footer_button(props) {
  const label = props.label || communityT("\uB4F1\uB85D");
  return /* @__PURE__ */ React.createElement(
    "button",
    {
      type: "button",
      onClick: props.function,
      class: "flex flex-row justify-center items-center text-white bg-gradient-to-r from-cyan-500 to-blue-500 font-medium rounded-lg text-sm px-5 py-1 text-center hover:bg-gradient-to-bl hover:bg-gray-300 focus:ring-4 focus:outline-none focus:ring-cyan-300"
    },
    label
  );
}
function Div_btn_comment_editor_footer_button_loading(props) {
  const label = props && props.label ? props.label : communityT("\uB4F1\uB85D");
  return /* @__PURE__ */ React.createElement(
    "button",
    {
      type: "button",
      disabled: true,
      "aria-busy": "true",
      class: "flex flex-row justify-center items-center text-white bg-gradient-to-r from-cyan-500 to-blue-500 font-medium rounded-lg text-sm px-5 py-1 text-center hover:bg-gradient-to-bl hover:bg-gray-300 focus:ring-4 focus:outline-none focus:ring-cyan-300 cursor-not-allowed"
    },
    /* @__PURE__ */ React.createElement("svg", { "aria-hidden": "true", role: "status", class: "inline w-4 h-4 mr-2 text-white animate-spin", viewBox: "0 0 100 101", fill: "none", xmlns: "http://www.w3.org/2000/svg" }, /* @__PURE__ */ React.createElement("path", { d: "M100 50.5908C100 78.2051 77.6142 100.591 50 100.591C22.3858 100.591 0 78.2051 0 50.5908C0 22.9766 22.3858 0.59082 50 0.59082C77.6142 0.59082 100 22.9766 100 50.5908Z", fill: "#E5E7EB" }), /* @__PURE__ */ React.createElement("path", { d: "M93.9676 39.0409C96.393 38.4038 97.8624 35.9116 97.0079 33.5539C95.2932 28.8227 92.871 24.3692 89.8167 20.348C85.8452 15.1192 80.8826 10.7238 75.2124 7.41289C69.5422 4.10194 63.2754 1.94025 56.7698 1.05124C51.7666 0.367541 46.6976 0.446843 41.7345 1.27873C39.2613 1.69328 37.813 4.19778 38.4501 6.62326C39.0873 9.04874 41.5694 10.4717 44.0505 10.1071C47.8511 9.54855 51.7191 9.52689 55.5402 10.0491C60.8642 10.7766 65.9928 12.5457 70.6331 15.2552C75.2735 17.9648 79.3347 21.5619 82.5849 25.841C84.9175 28.9121 86.7997 32.2913 88.1811 35.8758C89.083 38.2158 91.5421 39.6781 93.9676 39.0409Z", fill: "currentColor" })),
    label
  );
}
function Div_btn_comment_footer(props) {
  return /* @__PURE__ */ React.createElement("button", { type: "button", class: "flex justify-center items-center text-sm text-gray-500 hover:underline font-medium", onClick: props.function }, props.url_image && /* @__PURE__ */ React.createElement("img", { src: props.url_image, class: "w-4 h-4 mr-2" }), props.text);
}
function Div_btn_comment_footer_loading(props) {
  return /* @__PURE__ */ React.createElement("button", { type: "button", class: "flex justify-center items-center text-sm text-gray-400 font-medium cursor-not-allowed" }, /* @__PURE__ */ React.createElement("svg", { "aria-hidden": "true", class: "inline w-4 h-4 text-gray-200 animate-spin mr-2", viewBox: "0 0 100 101", fill: "none", xmlns: "http://www.w3.org/2000/svg" }, /* @__PURE__ */ React.createElement("path", { d: "M100 50.5908C100 78.2051 77.6142 100.591 50 100.591C22.3858 100.591 0 78.2051 0 50.5908C0 22.9766 22.3858 0.59082 50 0.59082C77.6142 0.59082 100 22.9766 100 50.5908Z", fill: "#E5E7EB" }), /* @__PURE__ */ React.createElement("path", { d: "M93.9676 39.0409C96.393 38.4038 97.8624 35.9116 97.0079 33.5539C95.2932 28.8227 92.871 24.3692 89.8167 20.348C85.8452 15.1192 80.8826 10.7238 75.2124 7.41289C69.5422 4.10194 63.2754 1.94025 56.7698 1.05124C51.7666 0.367541 46.6976 0.446843 41.7345 1.27873C39.2613 1.69328 37.813 4.19778 38.4501 6.62326C39.0873 9.04874 41.5694 10.4717 44.0505 10.1071C47.8511 9.54855 51.7191 9.52689 55.5402 10.0491C60.8642 10.7766 65.9928 12.5457 70.6331 15.2552C75.2735 17.9648 79.3347 21.5619 82.5849 25.841C84.9175 28.9121 86.7997 32.2913 88.1811 35.8758C89.083 38.2158 91.5421 39.6781 93.9676 39.0409Z", fill: "currentColor" })), props.text);
}
function Div_comment_button_list(props) {
  const { data, depth, loading } = props;
  const isDepth1 = depth === 1;
  const canActOnComment = data && isActiveComment(data) && !isDeletedCommentShell(data);
  const ButtonComp = loading ? Div_btn_comment_footer_loading : Div_btn_comment_footer;
  const showBlockAuthor = canActOnComment && canAdminBlockAuthor(data);
  return /* @__PURE__ */ React.createElement("div", { class: "flex flex-wrap items-center gap-x-4 gap-y-2" }, isDepth1 && !loading && gv_username !== "" && canActOnComment && /* @__PURE__ */ React.createElement(ButtonComp, { text: communityT("\uB300\uB313\uAE00"), function: () => click_btn_reply_comment(data.uuid), url_image: "https://cdn.jsdelivr.net/gh/statground/web-R_CDN@f3e464e95616fa13712baa6adbbb0b6cda7ee821/images/svg/comment_re_reply.svg" }), data && data.check_comment_reader !== "user" && canActOnComment && /* @__PURE__ */ React.createElement(
    ButtonComp,
    {
      text: communityT("\uC218\uC815"),
      function: !loading ? () => click_btn_edit_comment(data.uuid) : void 0,
      url_image: !loading ? "https://cdn.jsdelivr.net/gh/statground/web-R_CDN@f3e464e95616fa13712baa6adbbb0b6cda7ee821/images/svg/comment_modify.svg" : null
    }
  ), data && data.check_comment_reader !== "user" && canActOnComment && /* @__PURE__ */ React.createElement(
    ButtonComp,
    {
      text: communityT("\uC0AD\uC81C"),
      function: !loading ? () => comment_action("delete", data.uuid) : void 0,
      url_image: !loading ? "https://cdn.jsdelivr.net/gh/statground/web-R_CDN@f3e464e95616fa13712baa6adbbb0b6cda7ee821/images/svg/comment_delete.svg" : null
    }
  ), showBlockAuthor && /* @__PURE__ */ React.createElement(
    ButtonComp,
    {
      text: communityT("\uC791\uC131\uC790 \uCC28\uB2E8"),
      function: !loading ? () => adminBlockAuthor("comment", data.uuid, data.user_nickname || communityT("\uC791\uC131\uC790")) : void 0,
      url_image: null
    }
  ));
}
function Div_comment_form(props) {
  const isNewComment = props.uuid_comment == null;
  const commentId = isNewComment ? "new" : props.uuid_comment;
  return /* @__PURE__ */ React.createElement("div", { class: props.class }, /* @__PURE__ */ React.createElement("p", { class: "flex flex-row underline" }, props.title), /* @__PURE__ */ React.createElement("div", { id: "div_community_read_comment_new_" + (isNewComment ? "form" : commentId + "_form"), class: "w-full webr-comment-editor-host" }, /* @__PURE__ */ React.createElement("textarea", { id: "txt_content_comment_" + commentId + "_fallback", name: "txt_content_comment_" + commentId + "_fallback", "data-comment-editor-fallback": "1", class: "w-full min-h-[220px] rounded-lg border border-gray-300 p-3 text-sm", rows: "8", placeholder: communityT("\uB313\uAE00\uC744 \uC785\uB825\uD574\uC8FC\uC138\uC694.") })), /* @__PURE__ */ React.createElement("div", { class: "w-full", id: "div_comment_editor_footer_button_" + commentId }, /* @__PURE__ */ React.createElement("div", { class: "flex flex-col justify-between items-center w-full space-x-2 space-y-2" }, /* @__PURE__ */ React.createElement("div", { class: "w-full", id: "div_comment_file_control_" + commentId }, /* @__PURE__ */ React.createElement(AttachmentDropZone, { target: "comment", commentId, compact: true })), /* @__PURE__ */ React.createElement("div", { class: "flex flex-row justify-end items-center w-full space-x-2" }, /* @__PURE__ */ React.createElement(
    "input",
    {
      id: "chk_secret_" + commentId,
      type: "checkbox",
      value: "",
      class: "w-4 h-4 text-blue-600 bg-gray-100 border-gray-500 rounded focus:ring-blue-500 focus:ring-2"
    }
  ), /* @__PURE__ */ React.createElement("label", { for: "chk_secret_" + commentId, class: "ms-2 text-sm font-medium text-gray-900" }, /* @__PURE__ */ React.createElement("p", null, communityT("\uBE44\uBC00 \uB313\uAE00\uB85C \uC791\uC131\uD558\uAE30 (\uBCF8\uC778\uACFC \uAE00 \uC791\uC131\uC790, \uAD00\uB9AC\uC790\uB9CC \uC77D\uC744 \uC218 \uC788\uC2B5\uB2C8\uB2E4.)"))), /* @__PURE__ */ React.createElement("div", { class: "w-fit", id: "btn_comment_editor_footer_button" + (isNewComment ? "" : "_" + commentId) }, /* @__PURE__ */ React.createElement(Div_btn_comment_editor_footer_button, { uuid_comment: commentId, function: () => comment_action("submit", commentId) }))))));
}
function Div_article_read_comment(props) {
  function Div_comment_header(propsHeader) {
    return /* @__PURE__ */ React.createElement("div", { class: "flex flex-row justify-start items-center space-x-2" }, /* @__PURE__ */ React.createElement(Span_btn_user, { user_nickname: propsHeader.data.user_nickname, role: propsHeader.data.user_role }), /* @__PURE__ */ React.createElement(Span_btn_date, { date: propsHeader.data.created_at }), /* @__PURE__ */ React.createElement(Span_btn_comment_secret, { toggle: propsHeader.data.is_secret }), /* @__PURE__ */ React.createElement(Span_btn_my_comment, { toggle: propsHeader.data.check_comment_reader }));
  }
  function Div_comment(propsComment) {
    const isDepth2 = propsComment.depth === 2;
    const depthValue = isDepth2 ? 2 : 1;
    const deletedShell = isDeletedCommentShell(propsComment.data);
    const bgColorClass = deletedShell ? "bg-slate-50 border border-dashed border-slate-200" : propsComment.data.user_writer == 1 ? isDepth2 ? "bg-blue-100 border border-blue-700" : "bg-blue-50" : isDepth2 ? "bg-gray-50" : "bg-white";
    const comment_depth2_list = !isDepth2 && Object.keys(propsComment.data.rereply || {}).map((key) => /* @__PURE__ */ React.createElement(Div_comment, { key: propsComment.data.rereply[key].uuid, data: propsComment.data.rereply[key], depth: 2 }));
    const attachments = normalizeAttachmentList(propsComment.data);
    if (deletedShell) {
      return /* @__PURE__ */ React.createElement("article", { class: "px-6 py-4 " + (isDepth2 ? "ml-4 " : "") + "text-base " + bgColorClass + " rounded-xl w-full space-y-3" }, /* @__PURE__ */ React.createElement("div", { class: "text-sm text-slate-500", id: "div_comment_" + propsComment.data.uuid }, /* @__PURE__ */ React.createElement("p", { class: "font-medium text-slate-600" }, communityT("\uC0AD\uC81C\uB41C \uB313\uAE00\uC785\uB2C8\uB2E4."))), comment_depth2_list);
    }
    return /* @__PURE__ */ React.createElement("article", { class: "px-6 py-3 " + (isDepth2 ? "ml-4 " : "") + "text-base " + bgColorClass + " rounded-xl w-full space-y-2" }, /* @__PURE__ */ React.createElement("div", { class: "flex justify-between items-center space-x-2" }, /* @__PURE__ */ React.createElement(Div_comment_header, { data: propsComment.data })), /* @__PURE__ */ React.createElement("div", { class: "text-gray-500", id: "div_comment_" + propsComment.data.uuid }), attachments.length > 0 && /* @__PURE__ */ React.createElement("div", { class: "flex flex-col justify-start items-start gap-1 text-sm" }, attachments.map((file, index) => /* @__PURE__ */ React.createElement("div", { key: "comment_file_" + propsComment.data.uuid + "_" + index, class: "flex flex-row justify-start items-center space-x-2" }, /* @__PURE__ */ React.createElement("svg", { xmlns: "http://www.w3.org/2000/svg", fill: "none", viewBox: "0 0 24 24", "stroke-width": "1.8", stroke: "currentColor", class: "w-4 h-4 text-gray-600" }, /* @__PURE__ */ React.createElement("path", { "stroke-linecap": "round", "stroke-linejoin": "round", d: "M9 12h6m-6 4h6m2 5H7a2 2 0 01-2-2V5a2 2 0 012-2h6l5 5v12a2 2 0 01-2 2z" })), /* @__PURE__ */ React.createElement("a", { href: getFileHref(file.file_url || file.url_file), target: "_blank", class: "hover:underline" }, file.file_name || file.origin_file_name || file.file_url)))), /* @__PURE__ */ React.createElement("div", { class: "w-full", id: "div_comment_footer_" + propsComment.data.uuid }, /* @__PURE__ */ React.createElement(Div_comment_button_list, { data: propsComment.data, depth: depthValue, loading: false })), comment_depth2_list, !isDepth2 && /* @__PURE__ */ React.createElement("div", { id: "div_community_read_comment_new_" + propsComment.data.uuid, class: "hidden" }, /* @__PURE__ */ React.createElement(Div_comment_form, { title: communityT("\uB300\uB313\uAE00 \uC4F0\uAE30"), class: "mt-4 p-4 bg-white rounded-lg w-full space-y-2", uuid_comment: propsComment.data.uuid })));
  }
  const commentRows = Object.values(props.data || {}).filter(Boolean);
  const activeCommentCount = commentRows.reduce((count, comment) => count + countActiveCommentRows(comment), 0);
  const comment_list = commentRows.map((comment) => /* @__PURE__ */ React.createElement(Div_comment, { key: comment.uuid, data: comment, depth: 1, is_secret: props.is_secret, check_reader: props.check_reader }));
  return /* @__PURE__ */ React.createElement("section", { class: "bg-white py-8 lg:py-16 antialiased" }, /* @__PURE__ */ React.createElement("div", { class: "w-full mx-auto px-4 space-y-2" }, /* @__PURE__ */ React.createElement("div", { class: "flex justify-between items-center mb-6" }, /* @__PURE__ */ React.createElement("h2", { class: "text-lg lg:text-2xl font-bold text-gray-900" }, communityT("\uB313\uAE00 ({count})", { count: activeCommentCount.toLocaleString(communityDisplayLocale()) }))), /* @__PURE__ */ React.createElement("form", { class: "mb-6" }, /* @__PURE__ */ React.createElement("div", { class: "mb-4 w-full bg-gray-50 rounded-lg border border-gray-200" }, /* @__PURE__ */ React.createElement("div", { id: "div_comment_new", class: "w-full" }))), props.empty === true ? React.createElement("p", { "data-webr-comment-empty": "true", class: "py-4 text-sm text-gray-500" }, communityT("아직 등록된 댓글이 없습니다.")) : null, /* @__PURE__ */ React.createElement("div", { class: "flex flex-col justify-center items-end w-full space-y-0" }, comment_list), gv_username !== "" && /* @__PURE__ */ React.createElement("div", { class: "flex flex-row justify-center items-center p-6 text-base bg-gray-100 rounded-xl w-full", id: "div_community_read_comment_new" }, /* @__PURE__ */ React.createElement(Div_comment_form, { title: communityT("\uB313\uAE00 \uC4F0\uAE30"), class: "w-full space-y-2", uuid_comment: null }))));
}
async function click_btn_reply_comment(uuid_comment) {
  (communityState.commentUpper || []).forEach((c) => {
    const el = document.getElementById("div_community_read_comment_new_" + c.uuid);
    if (!el)
      return;
    if (c.uuid === uuid_comment) {
      el.className = "mt-4 p-4 bg-white rounded-lg w-full space-y-2";
    } else {
      el.className = "hidden";
    }
  });
  const replyForm = document.querySelector("#div_community_read_comment_new_" + uuid_comment + "_form");
  if (replyForm && !commentEditorHostHasSolidUI(replyForm)) {
    const owner = communityActionOwnerKey();
    const editor = await mountSolidCommentEditor(uuid_comment, "");
    if (!editor || owner !== communityActionOwnerKey() || document.getElementById(replyForm.id) !== replyForm) return;
    communityState.commentEditors[uuid_comment] = editor;
  }
}
async function click_btn_edit_comment(uuid_comment) {
  function Div_comment_editor_form(props) {
    return /* @__PURE__ */ React.createElement("div", { class: "w-full rounded-xl border border-blue-200 bg-white p-3 shadow-sm" }, /* @__PURE__ */ React.createElement("div", { class: "w-full", id: "div_comment_editor_main_" + props.uuid_comment }), /* @__PURE__ */ React.createElement("div", { class: "w-full mt-2", id: "div_comment_edit_file_control_" + props.uuid_comment }, /* @__PURE__ */ React.createElement(AttachmentDropZone, { target: "comment", commentId: props.uuid_comment, compact: true })), /* @__PURE__ */ React.createElement("div", { class: "flex flex-row justify-end items-center w-full space-x-2 mt-2" }, /* @__PURE__ */ React.createElement(
      "input",
      {
        id: "chk_secret_" + props.uuid_comment,
        type: "checkbox",
        value: "",
        class: "w-4 h-4 text-blue-600 bg-gray-100 border-gray-500 rounded focus:ring-blue-500 focus:ring-2"
      }
    ), /* @__PURE__ */ React.createElement("label", { for: "chk_secret_" + props.uuid_comment, class: "ms-2 text-sm font-medium text-gray-900" }, communityT("\uBE44\uBC00 \uB313\uAE00\uB85C \uC791\uC131\uD558\uAE30 (\uBCF8\uC778\uACFC \uAE00 \uC791\uC131\uC790, \uAD00\uB9AC\uC790\uB9CC \uC77D\uC744 \uC218 \uC788\uC2B5\uB2C8\uB2E4.)")), /* @__PURE__ */ React.createElement("div", { class: "w-fit", id: "btn_comment_editor_footer_button_" + props.uuid_comment }, /* @__PURE__ */ React.createElement(Div_btn_comment_editor_footer_button, { uuid_comment: props.uuid_comment, label: communityT("\uC218\uC815"), function: () => comment_action("edit", props.uuid_comment) }))));
  }
  const target = Object.values(communityState.commentData || {}).find((item) => item.uuid === uuid_comment);
  const targetEl = document.getElementById("div_comment_" + uuid_comment);
  if (!targetEl) {
    alert(communityT("\uC218\uC815\uD560 \uB313\uAE00\uC744 \uCC3E\uC9C0 \uBABB\uD588\uC2B5\uB2C8\uB2E4. \uC0C8\uB85C\uACE0\uCE68 \uD6C4 \uB2E4\uC2DC \uC2DC\uB3C4\uD574\uC8FC\uC138\uC694."));
    return;
  }
  ReactDOM.render(/* @__PURE__ */ React.createElement(Div_comment_editor_form, { uuid_comment }), targetEl);
  if (target) {
    const secretEl = document.getElementById("chk_secret_" + uuid_comment);
    if (secretEl) secretEl.checked = target.is_secret == 1;
  }
  const owner = communityActionOwnerKey();
  const editor = await mountSolidCommentEditor(uuid_comment, target ? target.content || "" : "", "div_comment_editor_main_" + uuid_comment);
  if (!editor || owner !== communityActionOwnerKey() || document.getElementById(targetEl.id) !== targetEl) return;
  communityState.commentEditors[uuid_comment] = editor;
}
function restoreCommentActionButtons(uuid_comment, isUpper, target) {
  const footerEl = document.getElementById("div_comment_footer_" + uuid_comment);
  if (!footerEl) {
    return;
  }
  ReactDOM.render(
    /* @__PURE__ */ React.createElement(Div_comment_button_list, { data: target || { active: 1, check_comment_reader: "" }, depth: isUpper ? 1 : 2, loading: false }),
    footerEl
  );
}
async function removeCommentTreeFromView(uuid_comment) {
  const rows = Object.values(communityState.commentData || {}).filter(Boolean);
  const activeChildren = rows.filter((comment) => comment && comment.uuid_upper === uuid_comment && isActiveComment(comment) && !isCommentDeletedLocally(comment.uuid));
  if (activeChildren.length > 0) {
    let found = false;
    const nextRows = rows.map((comment) => {
      if (!comment || comment.uuid !== uuid_comment) {
        return comment;
      }
      found = true;
      return deletedCommentShellRow(uuid_comment, comment);
    });
    if (!found) {
      nextRows.push(deletedCommentShellRow(uuid_comment, {
        uuid_article: activeChildren[0].uuid_article,
        uuid_upper: "",
        created_at: activeChildren[0].created_at,
        updated_at: activeChildren[0].updated_at,
        user_nickname: "",
        user_role: "",
        user_writer: 0,
        rereply: {}
      }));
    }
    communityState.commentData = indexedRowsFromArray(nextRows);
    await set_comment();
    return;
  }
  markDeletedCommentUUIDs([uuid_comment]);
  communityState.commentData = indexedRowsFromArray(rows.filter((comment) => comment && comment.uuid !== uuid_comment));
  await set_comment();
}
async function upsertCommentFromMutationResponse(comment, action = "submit") {
  if (!comment || !comment.uuid) {
    return;
  }
  const existing = Object.values(communityState.commentData || {}).find((item) => item && item.uuid === comment.uuid);
  const rows = Object.values(communityState.commentData || {}).filter((item) => item && item.uuid !== comment.uuid);
  const responseAttachments = normalizeAttachmentList(comment);
  const existingAttachments = normalizeAttachmentList(existing);
  rows.push({
    active: 1,
    visible: 1,
    ...(existing || {}),
    ...comment,
    attachments: responseAttachments.length > 0 ? responseAttachments : existingAttachments,
    rereply: comment.rereply || (existing && existing.rereply) || {},
    __optimistic: true,
    __owner: communityDraftOwnerKey(),
    __optimisticAt: Date.now(),
    __optimisticAction: action === "edit" ? "edit" : "insert"
  });
  communityState.commentData = indexedRowsFromArray(rows);
  await set_comment();
}
function mergeOptimisticComments(responseData) {
  const rawServerRows = Object.values(responseData || {}).filter(Boolean);
  const rawServerIDs = new Set(rawServerRows.map((item) => item && item.uuid).filter(Boolean));
  const now = Date.now();
  const optimisticRows = Object.values(communityState.commentData || {}).filter((item) => {
    if (!item || !item.uuid || !item.__optimistic || item.__owner !== communityDraftOwnerKey()) {
      return false;
    }
    if (isCommentDeletedLocally(item.uuid)) {
      return false;
    }
    if (rawServerIDs.has(item.uuid) && item.__optimisticAction !== "edit" && item.__optimisticAction !== "delete-shell") {
      return false;
    }
    const age = now - Number(item.__optimisticAt || 0);
    return age >= 0 && age < 6e4;
  });
  const optimisticByID = new Map(optimisticRows.map((item) => [item.uuid, item]));
  const serverRows = rawServerRows.filter((item) => item && !isCommentDeletedLocally(item.uuid)).map((item) => {
    const optimistic = optimisticByID.get(item.uuid);
    // Legacy lists carry no completeness/current-rights marker. Missing fields
    // cannot establish withdrawal; explicit current-row rights changes win.
    const sameRights = optimistic && ["active", "visible", "is_secret", "check_comment_reader", "uuid_article", "user_uuid", "uuid_upper"].every((key) =>
      item[key] == null || String(item[key]) === String(optimistic[key] ?? ""));
    if (sameRights && (optimistic.__optimisticAction === "edit" || optimistic.__optimisticAction === "delete-shell")) {
      return optimistic;
    }
    return item;
  });
  const serverIDs = new Set(serverRows.map((item) => item && item.uuid).filter(Boolean));
  const appendOptimisticRows = optimisticRows.filter((item) => !serverIDs.has(item.uuid));
  if (appendOptimisticRows.length === 0 && serverRows.length === rawServerRows.length && optimisticRows.every((item) => item.__optimisticAction !== "edit" && item.__optimisticAction !== "delete-shell")) {
    return responseData || {};
  }
  return indexedRowsFromArray(serverRows.concat(appendOptimisticRows));
}
function refreshCommentsQuietly() {
  get_read_article_comment(orderID).catch((error) => {
    console.error("[refreshCommentsQuietly] failed", error);
  });
}
function validPendingCommentReceipt(data, operation, targetID) {
  const receipt = data?.receipt;
  const uuid = value => typeof value === "string" && /^[0-9a-f]{8}(?:-[0-9a-f]{4}){3}-[0-9a-f]{12}$/i.test(value);
  return data?.pending === true && data.checker === "PENDING" && receipt &&
    Object.keys(receipt).sort().join(",") === "fingerprint,marker,operation,previous_version_ms,uuid" &&
    receipt.operation === operation && uuid(receipt.uuid) && receipt.uuid === data.uuid && uuid(receipt.marker) &&
    (operation === "insert" || receipt.uuid === targetID) && Number.isSafeInteger(receipt.previous_version_ms) &&
    (operation === "insert" ? receipt.previous_version_ms === 0 : receipt.previous_version_ms > 0) &&
    typeof receipt.fingerprint === "string" && /^[0-9a-f]{64}$/.test(receipt.fingerprint);
}
function articlePendingMessage() {
  return communityT("저장 상태를 아직 확인하지 못했습니다. 입력 내용은 유지됩니다. 같은 글을 다시 저장하지 마세요.");
}
function currentArticleMutationDraft(pending) {
  if (pending.operation === "delete") return true;
  return document.getElementById("txt_title")?.value.trim() === pending.title &&
    getArticleEditorHTML() === pending.content && !!document.getElementById("chk_secret")?.checked === pending.secret &&
    String(url || "") === pending.category && String(sub || "") === pending.subcategory &&
    queuedArticleFiles().length === pending.files.length && queuedArticleFiles().every((file, index) => file === pending.files[index]);
}
async function articleMutationResponse(state, operation, endpoint, body) {
  const key = state.draftOwner;
  // A different account/role must never inherit private receipt buffers.
  for (const owner of communityArticlePendingReceipts.keys()) if (owner !== key) communityArticlePendingReceipts.delete(owner);
  const fields = Array.from(body.entries());
  const files = queuedArticleFiles().slice();
  const signature = JSON.stringify([operation, fields]);
  let pending = communityArticlePendingReceipts.get(key);
  if (pending && pending.signature !== signature) throw new Error(articlePendingMessage());
  if (!pending) {
    // Reserve before dispatch: a lost HTTP/body receipt can still mean the write committed.
    pending = { operation, signature, fields, uuid: null, receipt: null, deadline: state.deadline, attempts: 0,
      title: fields.find(([name]) => name === "txt_title")?.[1], content: fields.find(([name]) => name === "txt_content")?.[1],
      secret: fields.find(([name]) => name === "chk_secret")?.[1] === "true", category: String(url || ""), subcategory: String(sub || ""), files };
    communityArticlePendingReceipts.set(key, pending);
    let data;
    try { data = await communityActionJSON(state, endpoint, body); }
    catch (error) {
      if (state.draftOwner !== communityDraftOwnerKey()) communityArticlePendingReceipts.delete(key);
      throw error;
    }
    const known = typeof data?.uuid === "string" && /^[0-9a-f]{8}(?:-[0-9a-f]{4}){3}-[0-9a-f]{12}$/i.test(data.uuid);
    if (data?.pending !== true) {
      const originalACK = data && !data.error && data.ok !== false && !data.partial &&
        (operation === "delete" ? data.checker === "SUCCESS" : known && (operation === "insert" || data.uuid === orderID));
      if (originalACK) communityArticlePendingReceipts.delete(key);
      return data;
    }
    if (known && (operation === "insert" || data.uuid === orderID)) {
      pending.uuid = data.uuid;
      if (validPendingCommentReceipt(data, operation, orderID)) pending.receipt = data.receipt;
    }
  }
  state.publicationPending = true;
  state.deadline = Math.min(state.deadline, pending.deadline);
  window.clearTimeout(state.timer);
  state.timer = window.setTimeout(() => cancelCommunityAction(state, true), Math.max(0, state.deadline - performance.now()));
  communityActionMessage(state, communityT("저장 상태를 확인 중입니다. 입력 내용은 유지됩니다."));
  if (!pending.receipt) return null;
  let delay;
  try {
    for (; pending.attempts < 3 && currentCommunityAction(state);) {
      if (pending.attempts) {
        await Promise.race([state.cancelPromise, new Promise(resolve => { delay = window.setTimeout(resolve, 1000); })]);
        window.clearTimeout(delay);
      }
      if (!currentCommunityAction(state)) break;
      const confirmation = new FormData();
      if (operation !== "delete") for (const [name, value] of pending.fields) confirmation.append(name, value);
      confirmation.append("receipt", JSON.stringify(pending.receipt));
      pending.attempts += 1;
      const data = await communityActionJSON(state, "/blank/ajax_board/get_article_mutation_receipt/", confirmation);
      if (data?.checker === "SUCCESS" && !data.error && !data.pending && !data.partial && data.ok !== false && data.receipt_verified === true && data.uuid === pending.uuid &&
          data.active === (operation === "delete" ? 0 : 1)) {
        if (!currentArticleMutationDraft(pending)) return null;
        communityArticlePendingReceipts.delete(key);
        return { checker: "SUCCESS", uuid: pending.uuid, receipt_verified: true, active: data.active };
      }
      if (!(data?.checker === "PENDING" && data.pending === true && data.uuid === pending.uuid)) break;
    }
  } finally {
    window.clearTimeout(delay);
    if (state.draftOwner !== communityDraftOwnerKey()) communityArticlePendingReceipts.delete(key);
  }
  return null;
}
async function confirmPendingCommentMutation(state, pending) {
  communityActionMessage(state, communityT("저장 상태를 확인 중입니다. 입력 내용은 유지됩니다."));
  let delay;
  try {
    for (; pending.attempts < 3 && currentCommunityAction(state);) {
      if (pending.attempts) {
        await Promise.race([state.cancelPromise, new Promise(resolve => { delay = window.setTimeout(resolve, 1000); })]);
        window.clearTimeout(delay);
      }
      if (!currentCommunityAction(state)) break;
      const body = new FormData();
      for (const [key, value] of pending.fields) body.append(key, value);
      body.append("receipt", JSON.stringify(pending.receipt));
      pending.attempts += 1;
      const data = await communityActionJSON(state, "/blank/ajax_board/get_comment_mutation_receipt/", body);
      if (data?.checker === "SUCCESS" && data.receipt_verified === true && data.uuid === pending.receipt.uuid) return data;
      if (!(data?.checker === "PENDING" && data.pending === true && data.uuid === pending.receipt.uuid)) break;
    }
  } finally { window.clearTimeout(delay); }
  return null;
}
async function comment_action(action, uuid_comment) {
  const isNew = uuid_comment === "new";
  const deleting = action === "delete";
  if (deleting && !confirm(communityT("정말로 삭제할까요?"))) return;
  const editorKey = isNew ? "new" : uuid_comment;
  const currentEditor = communityState.commentEditors[editorKey];
  if (!deleting && !currentEditor) return;
  const content = deleting ? "" : getCommentEditorHTML(currentEditor);
  const secretEl = document.getElementById(isNew ? "chk_secret_new" : "chk_secret_" + uuid_comment);
  const secret = !!secretEl?.checked;
  if (!deleting && isCommentContentEmpty(content)) { alert(communityT("내용을 입력해주세요.")); return; }
  const buttonID = deleting ? "div_comment_footer_" + uuid_comment :
    isNew ? "btn_comment_editor_footer_button" : "btn_comment_editor_footer_button_" + uuid_comment;
  const target = document.getElementById(buttonID);
  const state = beginCommunityAction("comment:" + editorKey, target);
  if (!state) return;
  const isUpper = (communityState.commentUpper || []).some((item) => item.uuid === uuid_comment);
  const row = Object.values(communityState.commentData || {}).find((item) => item.uuid === uuid_comment);
  const label = communityT(action === "edit" ? "수정" : "등록");
  if (target) ReactDOM.render(deleting ? React.createElement(Div_comment_button_list, { data: row, depth: isUpper ? 1 : 2, loading: true }) :
    React.createElement(Div_btn_comment_editor_footer_button_loading, { label }), target);
  let message = "";
  try {
    const body = new FormData();
    let endpoint;
    if (deleting) { endpoint = "/blank/ajax_board/delete_comment/"; body.append("uuid", uuid_comment); }
    else if (action === "submit") {
      endpoint = "/blank/ajax_board/insert_comment/"; body.append("uuid_article", orderID);
      if (!isNew) body.append("uuid_comment", uuid_comment);
      body.append("request_id", communityCommentRequestID(editorKey, content, secret));
    } else if (action === "edit") {
      endpoint = "/blank/ajax_board/update_comment/"; body.append("uuid_comment", uuid_comment);
    } else return;
    if (!deleting) { body.append("txt_content", content); body.append("chk_secret", secret); }
    const pendingKey = state.draftOwner + "|" + editorKey;
    const signature = JSON.stringify([action, uuid_comment, content, secret]);
    let pending = communityCommentPendingReceipts.get(pendingKey);
    if (pending && pending.signature !== signature) {
      message = communityT("이전 댓글의 저장 상태를 먼저 확인해 주세요. 입력 내용은 유지됩니다."); return;
    }
    let data;
    if (pending) {
      // A retained receipt never grants a fresh confirmation budget.
      state.deadline = Math.min(state.deadline, pending.deadline);
      window.clearTimeout(state.timer);
      state.timer = window.setTimeout(() => cancelCommunityAction(state, true), Math.max(0, state.deadline - performance.now()));
      data = await confirmPendingCommentMutation(state, pending);
    } else {
      data = await communityActionJSON(state, endpoint, body);
      const operation = deleting ? "delete" : action === "edit" ? "update" : "insert";
      if (validPendingCommentReceipt(data, operation, uuid_comment)) {
        pending = { signature, receipt: data.receipt, fields: Array.from(body.entries()), deadline: state.deadline, attempts: 0 };
        communityCommentPendingReceipts.set(pendingKey, pending);
        data = await confirmPendingCommentMutation(state, pending);
      }
    }
    if (!data && pending) { message = communityT("저장 상태를 아직 확인하지 못했습니다. 입력 내용은 유지됩니다. 같은 댓글을 다시 등록하지 마세요."); return; }
    const comment = data?.comment;
    const expectedReply = action === "submit" ? (isNew ? "" : uuid_comment) : String(row?.uuid_upper || "");
    const validACK = data?.checker === "SUCCESS" && typeof data.uuid === "string" && data.uuid !== "" &&
      (deleting ? data.uuid === uuid_comment : comment?.uuid === data.uuid && comment.uuid_article === orderID &&
        (action !== "edit" || data.uuid === uuid_comment) && String(comment.uuid_upper || "") === expectedReply &&
        typeof comment.content === "string" && comment.content === content.trim() && ["writer", "admin"].includes(comment.check_comment_reader) &&
        Number(comment.active) === 1 && Number(comment.is_secret) === Number(secret));
    if (!validACK || data.error) { message = data?.error || communityActionFailure(state); return; }
    state.acknowledged = true;
    communityCommentPendingReceipts.delete(pendingKey);
    if (deleting) await removeCommentTreeFromView(data.uuid);
    else {
      await uploadQueuedFiles(queuedCommentFiles(uuid_comment), { note: "Comment", scope: "comment", articleUUID: orderID,
        commentUUID: data.uuid, state });
      if (!currentCommunityAction(state)) return;
      // Clear only the submitted revision; text typed while saving remains a draft.
      const editor = communityState.commentEditors[editorKey];
      if (editor && getCommentEditorHTML(editor) === content && !!secretEl?.checked === secret) setCommentEditorHTML(editor, "");
      communityCommentCreateIDs.delete(state.draftOwner + "|" + editorKey);
      await upsertCommentFromMutationResponse(comment, action);
    }
    if (currentCommunityAction(state)) refreshCommentsQuietly();
  } catch (error) { message = error.message && error.message.includes("이전 댓글") ? error.message : communityActionFailure(state); }
  finally {
    const owned = communityActionStillOwned(state); finishCommunityAction(state);
    if (owned) {
      const nextTarget = document.getElementById(buttonID);
      if (deleting) restoreCommentActionButtons(uuid_comment, isUpper, row);
      else if (nextTarget) ReactDOM.render(React.createElement(Div_btn_comment_editor_footer_button,
        { uuid_comment, label, function: () => comment_action(action, uuid_comment) }), nextTarget);
      if (message) communityActionMessage(state, message);
    }
  }
}

async function comment_file_action(action, uuid_comment) {
  if (action === "delete") {
    clearQueuedCommentFiles(uuid_comment);
    return;
  }
  if (action === "upload") {
    const inputEl = document.getElementById("id_file_upload_" + uuid_comment);
    if (!inputEl || !inputEl.files || !inputEl.files[0]) {
      return;
    }
    queueCommentFiles(uuid_comment, inputEl.files);
    inputEl.value = "";
  }
}
let communityCommentRead = null;
window.addEventListener("pagehide", () => communityCommentRead?.cancel());
async function get_read_article_comment(orderID_param, primaryPromise = null) {
  const prefetch = primaryPromise !== null;
  if (prefetch && (!primaryPromise || typeof primaryPromise.then !== "function" ||
      typeof orderID_param !== "string" || !/^[0-9a-f]{8}(?:-[0-9a-f]{4}){3}-[0-9a-f]{12}$/i.test(orderID_param))) return;
  if (!prefetch && (!communityState.articleData || communityState.articleData.uuid !== orderID_param)) return;
  // The original primary callback joins its own first read even if that read
  // retired early. It must not silently create a fresh deadline or request.
  if (!prefetch && communityDetailRead?.running && communityDetailRead.commentPrefetch?.articleID === orderID_param)
    return communityDetailRead.commentPrefetch.promise;
  const readableParent = () => {
    const article = communityState.articleData;
    return validCommunityDetail(article, orderID_param) && (article.is_secret === 0 ||
      article.is_secret === 1 && ["writer", "admin"].includes(article.check_reader));
  };
  const target = document.getElementById("div_community_read_comment");
  if (!target) return;
  const query = location.search, primaryState = prefetch ? communityDetailRead : null;
  const scope = communityDetailOwnerKey(false), username = String(window.gv_username || ""), admin = !!window.gv_is_admin;
  const role = () => String(window.gv_role || "");
  const previous = communityCommentRead;
  if (previous && previous.running && !previous.cancelled && previous.scope === scope && previous.target === target && (!previous.initialPrefetch || prefetch)) return previous.promise;
  if (previous) previous.cancel();
  const state = { target, scope, initialPrefetch: prefetch, running: true, cancelled: false, expired: false, role: role(),
    controller: null, deadline: performance.now() + COMMUNITY_ACTION_WINDOW_MS, timer: null, ownerTimer: null };
  communityCommentRead = state;
  beginCommunityCommentPending(target);
  if (prefetch && primaryState) { state.articleID = orderID_param; primaryState.commentPrefetch = state; }
  const owns = () => communityCommentRead === state && !state.cancelled && scope === communityDetailOwnerKey(false) &&
    admin === !!window.gv_is_admin && document.getElementById(target.id) === target &&
    (!prefetch || query === location.search) && (prefetch || communityState.articleData?.uuid === orderID_param);
  const acceptedParent = async () => {
    if (!prefetch) return true;
    try { await primaryPromise; } catch (_) { state.cancel(); return false; }
    if (!owns() || !readableParent()) { state.cancel(); return false; }
    return true;
  };
  const failure = () => {
    if (!owns() || !target.parentElement || state.commentPainted || prefetch && !readableParent()) return;
    finishCommunityCommentPending(target, "unavailable");
    const id = target.id + "_action_status";
    let status = document.getElementById(id);
    if (!status) {
      status = document.createElement("p"); status.id = id;
      status.setAttribute("data-webr-community-action-status", "comment-read");
      status.setAttribute("role", "alert"); status.setAttribute("aria-live", "polite");
      status.className = "mt-2 text-sm text-gray-600"; target.insertAdjacentElement("afterend", status);
    }
    status.textContent = communityT("댓글을 확인하지 못했습니다. 입력 내용은 유지됩니다.");
  };
  const cancelled = new Promise((resolve) => { state.cancel = () => {
    state.cancelled = true; state.controller?.abort(); resolve();
  }; });
  if (prefetch) void primaryPromise.then(() => {
    if (!readableParent()) state.cancel();
  }, () => state.cancel());
  state.ownerTimer = window.setInterval(() => {
    if (!owns()) {
      if (prefetch && query !== location.search && communityDetailRead === primaryState) cancelCommunityDetail(primaryState);
      if ((username !== String(window.gv_username || "") || admin !== !!window.gv_is_admin) &&
          document.getElementById(target.id) === target) retireCommunityActionRights();
      state.cancel();
    } else if (state.role !== role()) {
      // Only this read's prior-role comments retire; mutation owners stay strict.
      if (!state.roleRetired) { state.roleRetired = true; state.commentPainted = false; communityState.commentData = null; ReactDOM.render(null, target); beginCommunityCommentPending(target); }
      state.controller?.abort();
    }
  }, 100);
  const read = async () => {
    for (let attempt = 0; attempt < 2 && owns() && performance.now() < state.deadline; attempt++) {
      state.role = role(); state.roleRetired = false; state.controller = new AbortController();
      try {
        const body = new FormData(); body.append("orderID", orderID_param); body.append("lang", communityDisplayLocale());
        const response = await fetch("/blank/ajax_board/get_read_article_comment/", { method: "POST",
          headers: { "X-CSRFToken": getCookie("csrftoken") }, body, signal: state.controller.signal });
        if (!owns() || state.expired) return;
        if ([401, 403, 404, 410].includes(response.status)) {
          if ((!prefetch || await acceptedParent()) && owns() && !state.expired) retireCommunityActionRights();
          return;
        }
        if (!response.ok) throw new Error("Comment read unavailable");
        if (state.role !== role()) {
          if (response.body) void response.body.cancel().catch(() => {});
          continue;
        }
        const data = await response.json();
        if (!owns() || state.expired) return;
        if (state.role !== role()) continue;
        if (data?.access_denied === true || data?.denied === true || data?.withdrawn === true) {
          if ((!prefetch || await acceptedParent()) && owns() && !state.expired) retireCommunityActionRights();
          return;
        }
        if (prefetch && (typeof data !== "object" || Array.isArray(data))) throw new Error("Comment map unavailable");
        if (!data || typeof data !== "object" || Array.isArray(data) || data.error || data.checker === "ERROR" || data.ok === false || data.pending || data.partial ||
            !Object.values(data).every((row) => row && typeof row.uuid === "string" && typeof row.content === "string")) throw new Error("Comment read unavailable");
        if (prefetch && !await acceptedParent() || !owns() || state.expired) return;
        if (state.role !== role()) continue;
        if (prefetch && (!readableParent() || !Object.values(data).every(row => typeof row.uuid_article === "string" &&
            row.uuid_article.toLowerCase() === communityState.articleData.uuid.toLowerCase() &&
            row.article_category_url === communityState.articleData.category_url &&
            typeof row.article_category_url_sub === "string" && row.article_category_url_sub === communityState.articleData.category_url_sub &&
            row.check_article_reader === communityState.articleData.check_reader))) throw new Error("Comment parent changed");
        communityState.commentData = mergeOptimisticComments(data);
        document.getElementById(target.id + "_action_status")?.remove();
        await set_comment(state); return;
      } catch (_) {
        if (prefetch && !await acceptedParent() || !owns() || state.expired) return;
        if (state.role !== role()) continue;
        failure(); return;
      }
    }
    if (!prefetch || await acceptedParent()) failure();
  };
  state.promise = Promise.race([read(), cancelled, new Promise((resolve) => {
    state.timer = window.setTimeout(() => { state.expired = true; state.controller?.abort(); failure(); resolve(); }, COMMUNITY_ACTION_WINDOW_MS);
  })]).finally(() => {
    if (communityCommentRead === state && document.getElementById(target.id) === target && target.getAttribute("data-webr-comment-state") === "pending")
      finishCommunityCommentPending(target, "unavailable");
    state.running = false; state.cancelled = true; state.controller?.abort();
    window.clearTimeout(state.timer); window.clearInterval(state.ownerTimer);
    if (communityCommentRead === state) communityCommentRead = null;
  });
  return state.promise;
}

function captureCommunityCommentDrafts() {
  const owner = communityDraftOwnerKey();
  const focus = document.activeElement;
  const drafts = {};
  Object.entries(communityState.commentEditors || {}).forEach(([key, editor]) => {
    const secret = document.getElementById("chk_secret_" + key);
    drafts[key] = { html: getCommentEditorHTML(editor), secret: !!secret?.checked,
      edit: !!document.getElementById("div_comment_editor_main_" + key) };
  });
  return { owner, drafts, focusID: focus?.id, start: focus?.selectionStart, end: focus?.selectionEnd };
}
async function restoreCommunityCommentDrafts(snapshot) {
  if (snapshot.owner !== communityDraftOwnerKey()) return;
  for (const [key, draft] of Object.entries(snapshot.drafts)) {
    if (key !== "new" && draft.html) {
      const row = Object.values(communityState.commentData || {}).find((item) => item.uuid === key);
      if (!row || !isActiveComment(row)) continue;
      if (draft.edit) {
        if (!["writer", "admin"].includes(row.check_comment_reader)) continue;
        await click_btn_edit_comment(key);
      } else await click_btn_reply_comment(key);
    }
    if (snapshot.owner !== communityDraftOwnerKey()) return;
    const editor = communityState.commentEditors[key];
    if (editor) setCommentEditorHTML(editor, draft.html);
    const secret = document.getElementById("chk_secret_" + key);
    if (secret) secret.checked = draft.secret;
  }
  const focus = snapshot.focusID && document.getElementById(snapshot.focusID);
  if (focus) {
    focus.focus({ preventScroll: true });
    if (typeof focus.setSelectionRange === "function" && Number.isInteger(snapshot.start)) focus.setSelectionRange(snapshot.start, snapshot.end);
  }
}
async function set_comment(readState = null) {
  const draftSnapshot = captureCommunityCommentDrafts();
  if (!communityState.commentData) {
    return;
  }
  const rawRows = Object.values(communityState.commentData).filter((c) => c && !isCommentDeletedLocally(c.uuid) && (isActiveComment(c) || isDeletedCommentShell(c)));
  const activeReplyParentIDs = new Set(rawRows.filter((c) => isActiveComment(c) && String(c.uuid_upper || "").trim()).map((c) => String(c.uuid_upper || "").trim()));
  const visibleRows = rawRows.filter((c) => isActiveComment(c) || activeReplyParentIDs.has(String(c.uuid || "").trim()));
  const allComments = ensureDeletedParentShells(visibleRows);
  communityState.commentUpper = allComments.filter((item) => !item.uuid_upper);
  const list_comment = communityState.commentUpper.map((comment) => ({
    ...comment,
    rereply: allComments.filter((item) => item.uuid_upper === comment.uuid && isActiveComment(item))
  }));
  const commentContainer = document.getElementById("div_community_read_comment");
  if (!commentContainer) {
    return;
  }
  let uuid_article = null;
  let is_secret = 0;
  let check_reader = "guest";
  if (communityState.articleData) {
    uuid_article = communityState.articleData.uuid;
    is_secret = communityState.articleData.is_secret;
    check_reader = communityState.articleData.check_reader;
  }
  ReactDOM.render(
    /* @__PURE__ */ React.createElement(Div_article_read_comment, { data: list_comment, empty: Object.keys(communityState.commentData).length === 0, uuid_article, is_secret, check_reader }),
    commentContainer
  );
  allComments.forEach((comment) => {
    if (!comment || !comment.uuid)
      return;
    if (isDeletedCommentShell(comment))
      return;
    const el = document.querySelector("#div_comment_" + comment.uuid);
    if (!el)
      return;
    el.lang = comment.display_content_language || "ko";
    WebRSolidEdit.renderContent(el, comment.content || "");
  });
  if (readState) readState.commentPainted = true;
  finishCommunityCommentPending(commentContainer, Object.keys(communityState.commentData).length === 0 ? "empty" : "ready");
  communityState.commentEditors = {};
  const newFormEl = document.querySelector("#div_community_read_comment_new_form");
  const owner = communityActionOwnerKey();
  if (newFormEl) {
    const secret = document.getElementById("chk_secret_new");
    if (secret && draftSnapshot.drafts.new) secret.checked = draftSnapshot.drafts.new.secret;
    const editor = await mountSolidCommentEditor("new", draftSnapshot.drafts.new?.html || "");
    if (!editor || owner !== communityActionOwnerKey() || document.getElementById(commentContainer.id) !== commentContainer ||
        document.getElementById(newFormEl.id) !== newFormEl) return;
    communityState.commentEditors["new"] = editor;
    // The immediate fallback may have been edited while scripts were loading.
    // Promotion already copied its current value; do not restore an older draft.
    delete draftSnapshot.drafts.new;
  }
  if (owner !== communityActionOwnerKey() || document.getElementById(commentContainer.id) !== commentContainer) return;
  await restoreCommunityCommentDrafts(draftSnapshot);
}
async function set_main_read() {
  resetEditorState();
  renderReadPageShell();
  const primary = get_read_article("init");
  // Same two reads, overlapped. Comments stay action-local until the accepted
  // current parent permits rendering; the primary never waits on comments.
  if (String(typeof url === "undefined" ? "" : url).trim().toLowerCase() === "free")
    void get_read_article_comment(orderID, primary);
  await primary;
}
function Div_main() {
  return /* @__PURE__ */ React.createElement("div", { class: "max-w-screen-2xl px-4 py-8 mx-auto space-y-4 sm:px-6 lg:px-8" }, /* @__PURE__ */ React.createElement("div", { id: "div_title", class: "w-full" }, /* @__PURE__ */ React.createElement(
    "input",
    {
      type: "text",
      placeholder: communityT("\uC81C\uBAA9\uC744 \uC785\uB825\uD574\uC8FC\uC138\uC694."),
      id: "txt_title",
      name: "txt_title",
      class: "w-full h-[48px] rounded-lg resize-none scroll-hide text-start text-[14px] font-[500] border-gray-500 focus:ring-gray-700 focus:border-gray-700"
    }
  )), /* @__PURE__ */ React.createElement("div", { id: "div_checker", class: "flex flex-row justify-end items-center w-full" }, /* @__PURE__ */ React.createElement("div", { class: "flex items-center mb-4" }, /* @__PURE__ */ React.createElement(
    "input",
    {
      id: "chk_secret",
      type: "checkbox",
      value: "",
      class: "w-4 h-4 text-blue-600 bg-gray-100 border-gray-300 rounded focus:ring-blue-500 dark:focus:ring-blue-600 focus:ring-2"
    }
  ), /* @__PURE__ */ React.createElement("label", { for: "chk_secret", class: "ms-2 text-sm font-medium text-gray-900" }, communityT("\uBE44\uBC00\uAE00\uB85C \uC791\uC131\uD558\uAE30 (\uBCF8\uC778\uACFC \uAD00\uB9AC\uC790\uB9CC \uC77D\uC744 \uC218 \uC788\uC2B5\uB2C8\uB2E4.)")))), /* @__PURE__ */ React.createElement("div", { id: "div_editor", class: "webr-solid-editor-shell w-full" }), /* @__PURE__ */ React.createElement("div", { class: "w-full", id: "div_article_file_control" }, /* @__PURE__ */ React.createElement(AttachmentDropZone, { target: "article", existing: communityState.articleData ? normalizeAttachmentList(communityState.articleData) : [] })), /* @__PURE__ */ React.createElement("div", { class: "w-full", id: "div_button_list" }, /* @__PURE__ */ React.createElement(Div_button, null)));
}
function Div_button() {
  return /* @__PURE__ */ React.createElement("div", { class: "grid grid-cols-2 justify-center items-center gap-2 w-full" }, /* @__PURE__ */ React.createElement(
    "button",
    {
      type: "button",
      onClick: () => click_btn_submit(),
      class: "text-white bg-gradient-to-r from-blue-500 via-blue-600 to-blue-700 font-medium rounded-lg text-sm px-5 py-2.5 text-center w-full hover:bg-gradient-to-br focus:ring-4 focus:outline-none focus:ring-blue-300"
    },
    communityT("\uC644\uB8CC")
  ), /* @__PURE__ */ React.createElement(
    "a",
    {
      href: init_url,
      class: "text-gray-900 text-center bg-white border border-gray-700 font-medium rounded-lg text-sm px-5 py-2.5 focus:outline-none hover:bg-gray-100 focus:ring-4 focus:ring-gray-100"
    },
    communityT("\uBAA9\uB85D\uC73C\uB85C")
  ));
}
function Div_button_loading() {
  return /* @__PURE__ */ React.createElement("div", { class: "grid grid-cols-2 justify-center items-center gap-2 w-full" }, /* @__PURE__ */ React.createElement("button", { type: "button", disabled: true, "aria-busy": "true", class: "text-white bg-gradient-to-r from-blue-500 via-blue-600 to-blue-700 font-medium rounded-lg text-sm px-5 py-2.5 text-center w-full cursor-not-allowed hover:bg-gradient-to-br focus:ring-4 focus:outline-none focus:ring-blue-300" }, /* @__PURE__ */ React.createElement("svg", { "aria-hidden": "true", role: "status", class: "inline w-4 h-4 me-3 text-gray-200 animate-spin dark:text-gray-600", viewBox: "0 0 100 101", fill: "none", xmlns: "http://www.w3.org/2000/svg" }, /* @__PURE__ */ React.createElement("path", { d: "M100 50.5908C100 78.2051 77.6142 100.591 50 100.591C22.3858 100.591 0 78.2051 0 50.5908C0 22.9766 22.3858 0.59082 50 0.59082C77.6142 0.59082 100 22.9766 100 50.5908ZM9.08144 50.5908C9.08144 73.1895 27.4013 91.5094 50 91.5094C72.5987 91.5094 90.9186 73.1895 90.9186 50.5908C90.9186 27.9921 72.5987 9.67226 50 9.67226C27.4013 9.67226 9.08144 27.9921 9.08144 50.5908Z", fill: "currentColor" }), /* @__PURE__ */ React.createElement("path", { d: "M93.9676 39.0409C96.393 38.4038 97.8624 35.9116 97.0079 33.5539C95.2932 28.8227 92.871 24.3692 89.8167 20.348C85.8452 15.1192 80.8826 10.7238 75.2124 7.41289C69.5422 4.10194 63.2754 1.94025 56.7698 1.05124C51.7666 0.367541 46.6976 0.446843 41.7345 1.27873C39.2613 1.69328 37.813 4.19778 38.4501 6.62326C39.0873 9.04874 41.5694 10.4717 44.0505 10.1071C47.8511 9.54855 51.7191 9.52689 55.5402 10.0491C60.8642 10.7766 65.9928 12.5457 70.6331 15.2552C75.2735 17.9648 79.3347 21.5619 82.5849 25.841C84.9175 28.9121 86.7997 32.2913 88.1811 35.8758C89.083 38.2158 91.5421 39.6781 93.9676 39.0409Z", fill: "#1C64F2" })), communityT("\uC644\uB8CC")), /* @__PURE__ */ React.createElement("button", { type: "button", disabled: true, "aria-busy": "true", class: "text-gray-900 bg-white border border-gray-700 font-medium rounded-lg text-sm px-5 py-2.5 cursor-not-allowed focus:outline-none hover:bg-gray-100 focus:ring-4 focus:ring-gray-100" }, /* @__PURE__ */ React.createElement("svg", { "aria-hidden": "true", role: "status", class: "inline w-4 h-4 me-3 text-gray-200 animate-spin dark:text-gray-600", viewBox: "0 0 100 101", fill: "none", xmlns: "http://www.w3.org/2000/svg" }, /* @__PURE__ */ React.createElement("path", { d: "M100 50.5908C100 78.2051 77.6142 100.591 50 100.591C22.3858 100.591 0 78.2051 0 50.5908C0 22.9766 22.3858 0.59082 50 0.59082C77.6142 0.59082 100 22.9766 100 50.5908ZM9.08144 50.5908C9.08144 73.1895 27.4013 91.5094 50 91.5094C72.5987 91.5094 90.9186 73.1895 90.9186 50.5908C90.9186 27.9921 72.5987 9.67226 50 9.67226C27.4013 9.67226 9.08144 27.9921 9.08144 50.5908Z", fill: "currentColor" }), /* @__PURE__ */ React.createElement("path", { d: "M93.9676 39.0409C96.393 38.4038 97.8624 35.9116 97.0079 33.5539C95.2932 28.8227 92.871 24.3692 89.8167 20.348C85.8452 15.1192 80.8826 10.7238 75.2124 7.41289C69.5422 4.10194 63.2754 1.94025 56.7698 1.05124C51.7666 0.367541 46.6976 0.446843 41.7345 1.27873C39.2613 1.69328 37.813 4.19778 38.4501 6.62326C39.0873 9.04874 41.5694 10.4717 44.0505 10.1071C47.8511 9.54855 51.7191 9.52689 55.5402 10.0491C60.8642 10.7766 65.9928 12.5457 70.6331 15.2552C75.2735 17.9648 79.3347 21.5619 82.5849 25.841C84.9175 28.9121 86.7997 32.2913 88.1811 35.8758C89.083 38.2158 91.5421 39.6781 93.9676 39.0409Z", fill: "#1C64F2" })), communityT("\uBAA9\uB85D\uC73C\uB85C")));
}
async function check_file_upload() {
  const inputEl = document.getElementById("id_file_upload");
  if (!inputEl || !inputEl.files || !inputEl.files[0]) {
    return;
  }
  queueArticleFiles(inputEl.files);
  inputEl.value = "";
}
function click_delete_file() {
  clearQueuedArticleFiles();
}
async function mountArticleEditor(initialHTML = null) {
  communityState.articleEditor = await mountSolidArticleEditor(initialHTML);
  return communityState.articleEditor;
}
function Div_check_writer() {
  return /* @__PURE__ */ React.createElement("div", { class: "max-w-screen-2xl px-4 py-8 mx-auto space-y-4 sm:px-6 lg:px-8" }, /* @__PURE__ */ React.createElement("div", { class: "flex flex-col justify-center items-center w-full space-y-4" }, /* @__PURE__ */ React.createElement("svg", { "aria-hidden": "true", class: "w-8 h-8 animate-spin text-gray-200 fill-blue-600", viewBox: "0 0 100 101" }, /* @__PURE__ */ React.createElement("circle", { cx: "50", cy: "50", r: "45", stroke: "currentColor", "stroke-width": "10", fill: "none" }), /* @__PURE__ */ React.createElement("path", { d: "M95 50a45 45 0 0 1-45 45", stroke: "currentColor", "stroke-width": "10" })), /* @__PURE__ */ React.createElement("p", null, communityT("\uC791\uC131\uC790 \uC5EC\uBD80\uB97C \uD655\uC778\uD558\uACE0 \uC788\uC2B5\uB2C8\uB2E4."))));
}
function Div_main_stop() {
  return /* @__PURE__ */ React.createElement("div", { class: "max-w-screen-2xl px-4 py-8 mx-auto space-y-4 sm:px-6 lg:px-8" }, /* @__PURE__ */ React.createElement("div", { class: "flex flex-col justify-center items-center w-full space-y-4" }, /* @__PURE__ */ React.createElement("img", { src: "https://cdn.jsdelivr.net/gh/statground/web-R_CDN@f3e464e95616fa13712baa6adbbb0b6cda7ee821/images/svg/stop.svg", class: "size-16" }), /* @__PURE__ */ React.createElement("p", null, communityT("\uC791\uC131\uC790\uB9CC \uAE00\uC744 \uC218\uC815\uD560 \uC218 \uC788\uC2B5\uB2C8\uB2E4.")), /* @__PURE__ */ React.createElement(
    "a",
    {
      href: init_url,
      class: "text-gray-900 text-center bg-white border border-gray-700 font-medium rounded-lg text-sm px-5 py-2.5 w-[150px] focus:outline-none hover:bg-gray-100 focus:ring-4 focus:ring-gray-100"
    },
    communityT("\uBAA9\uB85D\uC73C\uB85C")
  )));
}
async function showPendingArticlePublication(uuid, state, expected) {
  // Called only after a canonical write ACK with publication_pending. This
  // checks visibility; an uncertain service receipt uses the receipt endpoint.
  state.publicationPending = true;
  const panel = document.createElement("div");
  panel.setAttribute("role", "status");
  panel.setAttribute("aria-live", "polite");
  panel.setAttribute("aria-busy", "true");
  panel.className = "w-full rounded-lg border border-blue-200 bg-blue-50 p-4 text-sm text-slate-800";
  const heading = document.createElement("strong");
  heading.className = "block text-base text-slate-900";
  heading.textContent = communityT("저장 상태를 확인하고 있습니다");
  const explanation = document.createElement("p");
  explanation.className = "mt-2";
  explanation.textContent = communityT("같은 글을 다시 등록하지 마세요. 입력 내용은 이 화면에 유지됩니다.");
  const result = document.createElement("p");
  result.className = "mt-2 text-slate-600";
  result.textContent = communityT("게시 상태를 확인하고 있습니다.");
  panel.append(heading, explanation, result);
  state.target.replaceChildren(panel);
  let delay = null;
  let confirmed = false;
  try {
    for (let attempt = 0; attempt < 3 && currentCommunityAction(state); attempt += 1) {
      if (attempt) {
        await Promise.race([state.cancelPromise, new Promise(resolve => { delay = window.setTimeout(resolve, 1000); })]);
        window.clearTimeout(delay);
      }
      if (!currentCommunityAction(state)) return false;
      const body = new FormData();
      body.append("orderID", uuid);
      const response = await communityActionJSON(state, "/blank/ajax_board/get_read_article/", body);
      if (validCommunityDetail(response, uuid) && ["writer", "admin"].includes(response.check_reader) &&
          response.title === expected.title && response.content === expected.content &&
          response.is_secret === expected.secret && response.category_url === expected.category &&
          String(response.category_url_sub || "") === expected.subcategory) {
        confirmed = true;
        return true;
      }
      if (!response || typeof response !== "object" || Array.isArray(response) ||
          !(response.pending === true || response.publication_pending === true || response.not_found === true)) break;
    }
  } catch (_) {
    // Unknown/error/denial is never permission to submit the article again.
  } finally {
    window.clearTimeout(delay);
    if (communityActionStillOwned(state) && (!state.cancelled || state.expired)) {
      panel.setAttribute("aria-busy", "false");
      result.textContent = communityT(confirmed ? "게시 상태를 확인했습니다." :
        "저장 상태를 아직 확인하지 못했습니다. 입력 내용은 유지됩니다. 같은 글을 다시 등록하지 마세요.");
    }
  }
  return false;
}
let communityCreateRequestID = "";
let communityCreateRequestOwner = "";
function communityCreateRequestStorageKey() { return "web-r:community:create:" + communityDraftOwnerKey(); }
function stableCommunityCreateRequestID() {
  if (communityCreateRequestOwner !== communityDraftOwnerKey()) { communityCreateRequestID = ""; communityCreateRequestOwner = communityDraftOwnerKey(); }
  if (!communityCreateRequestID) {
    try {
      communityCreateRequestID = sessionStorage.getItem(communityCreateRequestStorageKey()) || "";
    } catch (_) {
    }
  }
  if (!/^[0-9a-f]{8}(-[0-9a-f]{4}){3}-[0-9a-f]{12}$/i.test(communityCreateRequestID)) {
    communityCreateRequestID = globalThis.crypto && crypto.randomUUID ? crypto.randomUUID() : "";
    if (communityCreateRequestID) {
      try {
        sessionStorage.setItem(communityCreateRequestStorageKey(), communityCreateRequestID);
      } catch (_) {
      }
    }
  }
  return communityCreateRequestID;
}
function clearCommunityCreateRequestID() {
  communityCreateRequestID = "";
  try {
    sessionStorage.removeItem(communityCreateRequestStorageKey());
  } catch (_) {
  }
}
async function submit_write() {
  const txt_title = document.getElementById("txt_title").value.trim();
  const txt_content = getArticleEditorHTML();
  const chk_secret = document.getElementById("chk_secret").checked;
  if (!txt_title || isArticleContentEmpty(txt_content)) {
    alert(communityT(!txt_title ? "제목을 입력해주세요." : "내용을 입력해주세요.")); return;
  }
  const state = beginCommunityAction("article-save", document.getElementById("div_button_list"));
  if (!state) return;
  communityState.toggle_click_submit = true;
  ReactDOM.render(React.createElement(Div_button_loading), state.target);
  let message = "";
  try {
    const body = new FormData();
    body.append("tag", url); body.append("tag_sub", sub); body.append("txt_title", txt_title);
    body.append("txt_content", txt_content); body.append("chk_secret", chk_secret);
    const requestID = stableCommunityCreateRequestID();
    if (!requestID) throw new Error("Request identity unavailable");
    body.append("request_id", requestID);
    const data = await articleMutationResponse(state, "insert", "/blank/ajax_board/insert_article/", body);
    if (!data) { message = articlePendingMessage(); return; }
    const knownUUID = typeof data?.uuid === "string" && /^[0-9a-f]{8}(-[0-9a-f]{4}){3}-[0-9a-f]{12}$/i.test(data.uuid);
    const expected = { title: txt_title, content: txt_content.trim(), secret: chk_secret ? 1 : 0,
      category: String(url || "").trim(), subcategory: String(sub || "").trim() };
    if (!data || data.pending === true || data.error || !knownUUID) { message = data?.error || communityActionFailure(state); return; }
    state.acknowledged = true;
    await uploadQueuedFiles(queuedArticleFiles(), { note: "Article", scope: "article", articleUUID: data.uuid, state });
    if (!currentCommunityAction(state)) return;
    if (data.publication_pending === true && !await showPendingArticlePublication(data.uuid, state, expected)) return;
    clearCommunityCreateRequestID();
    location.href = init_url + "read/" + data.uuid + "/";
  } catch (_) { message = communityActionFailure(state); }
  finally {
    const owned = communityActionStillOwned(state);
    finishCommunityAction(state);
    if (owned) {
      communityState.toggle_click_submit = false;
      if ((!state.acknowledged && !state.publicationPending) || message) ReactDOM.render(React.createElement(Div_button), state.target);
      if (message) communityActionMessage(state, message);
    }
  }
}

async function submit_edit() {
  const txt_title = document.getElementById("txt_title").value.trim();
  const txt_content = getArticleEditorHTML();
  const chk_secret = document.getElementById("chk_secret").checked;
  if (!txt_title || isArticleContentEmpty(txt_content)) {
    alert(communityT(!txt_title ? "제목을 입력해주세요." : "내용을 입력해주세요.")); return;
  }
  const state = beginCommunityAction("article-save", document.getElementById("div_button_list"));
  if (!state) return;
  communityState.toggle_click_submit = true;
  ReactDOM.render(React.createElement(Div_button_loading), state.target);
  let message = "";
  try {
    const body = new FormData();
    body.append("tag", url); body.append("tag_sub", sub); body.append("uuid_article", orderID);
    body.append("txt_title", txt_title); body.append("txt_content", txt_content); body.append("chk_secret", chk_secret);
    if (communityState.articleData?.file_url != null) body.append("attached_file", communityState.articleData.file_url);
    const data = await articleMutationResponse(state, "update", "/blank/ajax_board/update_article/", body);
    if (!data) { message = articlePendingMessage(); return; }
    if (!data || data.error || data.uuid !== orderID) { message = data?.error || communityActionFailure(state); return; }
    state.acknowledged = true;
    await uploadQueuedFiles(queuedArticleFiles(), { note: "Article", scope: "article", articleUUID: data.uuid, state });
    if (currentCommunityAction(state)) location.href = init_url + "read/" + data.uuid + "/";
  } catch (_) { message = communityActionFailure(state); }
  finally {
    const owned = communityActionStillOwned(state); finishCommunityAction(state);
    if (owned) {
      communityState.toggle_click_submit = false;
      ReactDOM.render(React.createElement(Div_button), state.target);
      if (message) communityActionMessage(state, message);
    }
  }
}

async function click_btn_submit() {
  if (getCommunityMode() === "edit") {
    return submit_edit();
  }
  return submit_write();
}
async function set_main_write() {
  resetEditorState();
  if (gv_username !== "") {
    ReactDOM.render(/* @__PURE__ */ React.createElement(Div_main, null), document.getElementById("div_main"));
    await mountArticleEditor();
  } else {
    location.href = init_url;
  }
}
async function set_main_edit() {
  resetEditorState();
  if (!gv_username) { location.href = init_url; return; }
  const target = document.getElementById("div_main");
  const state = beginCommunityAction("article-edit-load", target);
  if (!state) return;
  ReactDOM.render(React.createElement(Div_check_writer), target);
  try {
    const body = new FormData(); body.append("orderID", orderID); body.append("source_only", "true");
    const data = await communityActionJSON(state, "/blank/ajax_board/get_read_article/", body);
    if (!validCommunityDetail(data, orderID) || !["writer", "admin"].includes(data.check_reader)) {
      ReactDOM.render(React.createElement(Div_main_stop), target); return;
    }
    communityState.articleData = data;
    ReactDOM.render(React.createElement(Div_main), target);
    document.getElementById("txt_title").value = data.title;
    await mountArticleEditor(data.content);
    if (!currentCommunityAction(state)) return;
    setArticleEditorHTML(data.content);
    document.getElementById("chk_secret").checked = data.is_secret === 1;
    renderArticleAttachmentControl();
  } catch (_) {
    if (communityActionStillOwned(state)) ReactDOM.render(React.createElement("div", { role: "alert", class: "py-4 text-sm" },
      communityT("수정할 내용을 확인하지 못했습니다. 다시 확인해 주세요.")), target);
  } finally { finishCommunityAction(state); }
}

function refreshCommunityEditingChrome() {
  const title = document.getElementById("txt_title");
  if (title) title.placeholder = communityT("제목을 입력해주세요.");
  const content = document.getElementById("txt_content");
  if (content) content.placeholder = communityT("내용을 입력해주세요.");
  const secret = document.getElementById("chk_secret");
  if (secret && secret.labels && secret.labels[0]) {
    secret.labels[0].textContent = communityT("비밀글로 작성하기 (본인과 관리자만 읽을 수 있습니다.)");
  }
  if (document.getElementById("div_article_file_control")) renderArticleAttachmentControl();
  const buttons = document.getElementById("div_button_list");
  if (buttons && !communityState.toggle_click_submit) {
    ReactDOM.render(/* @__PURE__ */ React.createElement(Div_button, null), buttons);
  }
}
async function set_main() {
  normalizeCommunityRoute();
  if (getCommunityMode() === "read") {
    await set_main_read();
  } else if (getCommunityMode() === "write") {
    await set_main_write();
  } else if (getCommunityMode() === "edit") {
    await set_main_edit();
  } else {
    await set_main_list();
  }
}
window.set_main = set_main;
window.addEventListener("webr:language-change", (event) => {
  const next = String(event.detail && event.detail.language || "ko");
  const signature = communityUILocaleSignature();
  if (next === communityState.displayLocale && signature === communityState.uiLocaleSignature) return;
  communityState.displayLocale = next;
  communityLocaleEpoch += 1;
  Object.keys(communityArticlePageCache).forEach((key) => delete communityArticlePageCache[key]);
  Object.keys(communityCardLastGood).forEach((key) => delete communityCardLastGood[key]);
  header_title = getCommunityHeaderTitle(url);
  header_subtitle = communityT("\uCEE4\uBBA4\uB2C8\uD2F0");
  const pageMode = getCommunityMode();
  if (pageMode === "read") {
    void get_read_article("locale");
  } else if (pageMode === "write" || pageMode === "edit") {
    refreshCommunityEditingChrome();
  } else if (pageMode !== "write" && pageMode !== "edit") {
    if (typeof ReactDOM !== "undefined" && document.getElementById("div_main")) {
      renderListPageShell();
      refreshSidebarWidgets();
    }
    if (isCommunityCardMode()) void getCommunityBoardCards();
    else void get_article_list("page", communityState.page_num || 1);
  }
});
window.check_file_upload = check_file_upload;
window.click_btn_search = click_btn_search;
window.handleChangeTab = handleChangeTab;
window.goToArticlePage = goToArticlePage;
window.click_btn_delete = click_btn_delete;
window.click_btn_reply_comment = click_btn_reply_comment;
window.click_btn_edit_comment = click_btn_edit_comment;
window.comment_action = comment_action;
window.comment_file_action = comment_file_action;
window.click_delete_file = click_delete_file;
window.click_btn_submit = click_btn_submit;
