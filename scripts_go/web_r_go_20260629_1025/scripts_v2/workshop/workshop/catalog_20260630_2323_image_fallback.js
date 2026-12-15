const WorkshopCatalogPage = (() => {
  const globals = window.__webr_globals__ || {};
  const workshopStaticScriptURL = document.currentScript && document.currentScript.src || "";
  const query = new URLSearchParams(window.location.search || "");
  function emptyDraft() {
    return {
      uuid: "",
      slug: "",
      title: "",
      subtitle: "",
      summary: "",
      description: "",
      cover_image_url: "",
      venue: "",
      starts_at: "",
      ends_at: "",
      capacity: "",
      status: "published",
      registration_mode: "admin",
      member_product_uuid: "",
      nonmember_product_uuid: "",
      active: "1",
      sort_order: "0"
    };
  }
  function emptyBoardDraft(workshopKey) {
    return {
      uuid: "",
      workshop_key: workshopKey || "",
      title: "",
      content: "",
      is_secret: "0"
    };
  }
  function normalizeMode(value) {
    value = String(value || "list").trim();
    if (value === "write" || value === "edit" || value === "read")
      return value;
    return "list";
  }
  function initialEditTarget() {
    return String(query.get("uuid") || query.get("slug") || globals.workshop_uuid || globals.orderID || "").trim();
  }
  let state = {
    loading: true,
    saving: false,
    uploadingImage: false,
    deletingUUID: "",
    error: "",
    listNotice: "",
    listReady: false,
    listComplete: false,
    listLoading: false,
    isAdmin: false,
    isLoggedIn: false,
    currentUserUUID: "",
    workshops: [],
    selectedWorkshop: null,
    readCanRetry: false,
    draft: emptyDraft(),
    boardLoading: false,
    boardPosts: [],
    boardError: "",
    boardCanRetry: false,
    boardDraft: emptyBoardDraft(""),
    boardSaving: false,
    boardDeletingUUID: "",
    mode: normalizeMode(globals.mode),
    editTarget: initialEditTarget(),
    readTarget: initialEditTarget(),
    search: "",
    statusFilter: "",
    costFilter: "",
    periodFilter: "",
    lifecycleFilter: "all",
    listPage: 1,
    listPageSize: workshopPageSize()
  };
  let resizePaginationBound = false;
  // Same 45s content deadline as the native catalog loader, including body read.
  const listBudget = 45000;
  const listPendingGap = 1000, listPendingLimit = 32;
  const listRoot = document.getElementById("div_main");
  const listAddress = location.pathname + location.search;
  let listEpoch = 0, listController = null, listStopped = false;
  function ownsList(attempt) {
    return !listStopped && attempt === listEpoch && listRoot && listRoot.isConnected &&
      document.getElementById("div_main") === listRoot && location.pathname + location.search === listAddress;
  }
  async function loadListData(attempt) {
    const controller = new AbortController();
    listController = controller;
    let timer, cancel, pendingTimer;
    const cancelled = new Promise((_, reject) => {
      cancel = () => reject(new Error("workshop list cancelled"));
      controller.signal.addEventListener("abort", cancel, { once: true });
    });
    const operation = (async () => {
      for (let followup = 0; ; followup++) {
        if (!ownsList(attempt) || controller.signal.aborted) throw new Error("workshop list cancelled");
        const response = await fetch("/workshop/ajax_list/", { method: "POST", signal: controller.signal });
        if (!ownsList(attempt) || controller.signal.aborted) throw new Error("workshop list cancelled");
        if (!response.ok) throw new Error("workshop list unavailable");
        const data = await response.json();
        if (!ownsList(attempt) || controller.signal.aborted) throw new Error("workshop list cancelled");
        // Only the exact empty backend pending shape may follow the same
        // bounded fill. Real errors, partials and terminal denials never retry.
        const pending = data && !Array.isArray(data) && data.ok === false &&
          data.complete === false && data.pending === true && Array.isArray(data.workshops) &&
          data.workshops.length === 0 && Object.keys(data).sort().join(",") === "complete,ok,pending,workshops";
        if (!pending) return data;
        if (followup >= listPendingLimit) throw new Error("workshop list pending");
        await new Promise(resolve => { pendingTimer = window.setTimeout(resolve, listPendingGap); });
      }
    })();
    const deadline = new Promise((_, reject) => {
      timer = window.setTimeout(() => { controller.abort(); reject(new Error("workshop list timeout")); }, listBudget);
    });
    try { return await Promise.race([operation, deadline, cancelled]); }
    finally {
      window.clearTimeout(timer);
      window.clearTimeout(pendingTimer);
      controller.signal.removeEventListener("abort", cancel);
      if (attempt === listEpoch) listController = null;
    }
  }
  let listOwnerObserver = null;
  function stopList() {
    listStopped = true; ++listEpoch;
    if (listController) listController.abort();
    listController = null;
    if (listOwnerObserver) listOwnerObserver.disconnect();
  }
  if (state.mode === "list") {
    window.addEventListener("pagehide", stopList);
    window.addEventListener("popstate", () => { if (location.pathname + location.search !== listAddress) stopList(); });
    window.addEventListener("pageshow", event => { if (event.persisted) location.reload(); });
    if (listRoot && listRoot.parentNode) {
      listOwnerObserver = new MutationObserver(() => {
        if (!listRoot.isConnected || document.getElementById("div_main") !== listRoot) stopList();
      });
      listOwnerObserver.observe(listRoot.parentNode, { childList: true, subtree: true });
    }
  }
  // Detail and its secondary board have separate bounded owners. A late body
  // from an old document, identity or locale must never update the new page.
  const readBudget = 45000;
  let readOwner = null, boardOwner = null, readStopped = false;
  const readRoot = document.getElementById("div_main");
  const readAddress = location.pathname + location.search;
  const viewerKey = () => [window.gv_username || "", window.gv_role || ""].join("\u0000");
  const readLanguage = () => document.documentElement.lang || "ko";
  function readText(key) {
    const en = readLanguage().toLowerCase().split("-")[0] === "en";
    return {
      pending: en ? "Loading workshop details." : "워크샵 상세 내용을 불러오고 있습니다.",
      unavailable: en ? "Workshop details are temporarily unavailable." : "워크샵 상세 내용을 잠시 불러오지 못했습니다.",
      missing: en ? "Workshop not found." : "워크샵을 찾을 수 없습니다.",
      denied: en ? "You do not have permission to view this workshop." : "이 워크샵을 볼 권한이 없습니다.",
      board: en ? "Workshop posts are temporarily unavailable." : "워크샵 게시글을 잠시 불러오지 못했습니다.",
      retry: en ? "Try again" : "다시 시도"
    }[key];
  }
  function ownsReadDocument(owner) {
    return !readStopped && owner && readRoot && readRoot.isConnected &&
      document.getElementById("div_main") === readRoot &&
      location.pathname + location.search === readAddress &&
      owner.target === state.readTarget && owner.username === String(window.gv_username || "") && owner.language === readLanguage();
  }
  function ownsRead(owner) {
    return ownsReadDocument(owner) && owner.viewer === viewerKey();
  }
  function handoffReadRole(owner) {
    if (!ownsReadDocument(owner) || owner.roleHandoff || performance.now() >= owner.deadline) return false;
    owner.roleHandoff = true;
    owner.viewer = viewerKey();
    return true;
  }
  function newReadOwner() {
    return { target: state.readTarget, viewer: viewerKey(), username: String(window.gv_username || ""), language: readLanguage(),
      deadline: performance.now() + readBudget, roleHandoff: false, controller: new AbortController() };
  }
  function cancelBoardRead() {
    if (boardOwner) boardOwner.controller.abort();
    boardOwner = null;
  }
  function stopRead() {
    readStopped = true;
    if (readOwner) readOwner.controller.abort();
    readOwner = null;
    cancelBoardRead();
    if (readOwnerObserver) readOwnerObserver.disconnect();
  }
  let readOwnerObserver = null;
  if (state.mode === "read") {
    window.addEventListener("pagehide", stopRead);
    window.addEventListener("popstate", () => { if (location.pathname + location.search !== readAddress) stopRead(); });
    window.addEventListener("pageshow", event => { if (event.persisted) location.reload(); });
    if (readRoot && readRoot.parentNode) {
      readOwnerObserver = new MutationObserver(() => {
        if (!readRoot.isConnected || document.getElementById("div_main") !== readRoot) stopRead();
      });
      readOwnerObserver.observe(readRoot.parentNode, { childList: true, subtree: true });
    }
  }
  async function readJSON(path, form, owner) {
    let timer, cancel;
    const cancelled = new Promise((_, reject) => {
      cancel = () => reject(new Error("workshop read cancelled"));
      owner.controller.signal.addEventListener("abort", cancel, { once: true });
    });
    const operation = (async () => {
      for (let attempt = 0; attempt < 2; attempt++) {
      if (!ownsRead(owner)) throw new Error("workshop read cancelled");
      const response = await fetch(path, {
        method: "POST", headers: { "Content-Type": "application/x-www-form-urlencoded; charset=UTF-8" },
        body: form.toString(), signal: owner.controller.signal
      });
      if (!ownsReadDocument(owner) || owner.controller.signal.aborted) throw new Error("workshop read cancelled");
      if (!response.ok) {
        const error = new Error("workshop read unavailable");
        error.status = response.status;
        throw error;
      }
      if (!ownsRead(owner)) {
        if (response.body) void response.body.cancel().catch(() => {});
        if (handoffReadRole(owner)) continue;
        throw new Error("workshop read cancelled");
      }
      const data = await response.json();
      if (!ownsReadDocument(owner) || owner.controller.signal.aborted) throw new Error("workshop read cancelled");
      if (!ownsRead(owner)) {
        if (handoffReadRole(owner)) continue;
        throw new Error("workshop read cancelled");
      }
      return data;
      }
      throw new Error("workshop read cancelled");
    })();
    const deadline = new Promise((_, reject) => {
      timer = window.setTimeout(() => { owner.controller.abort(); reject(new Error("workshop read timeout")); }, Math.max(0, owner.deadline - performance.now()));
    });
    try { return await Promise.race([operation, deadline, cancelled]); }
    finally { window.clearTimeout(timer); owner.controller.signal.removeEventListener("abort", cancel); }
  }
  function matchesReadTarget(item, target) {
    const normalize = value => String(value || "").trim().replace(/^\/+|\/+$/g, "").toLowerCase();
    return item && !Array.isArray(item) && typeof item === "object" && typeof item.title === "string" &&
      [item.uuid, item.slug, item.board_key, item.external_id].some(value => normalize(value) && normalize(value) === normalize(target));
  }
  const h = React.createElement;
  const money = (value) => (Number(value) || 0).toLocaleString("ko-KR");
  function currentCDN2Base() {
    try {
      const script = new URL(workshopStaticScriptURL, window.location.href);
      const cdn = script.href.match(/^https:\/\/cdn\.jsdelivr\.net\/gh\/statground\/web-r_CDN2@([0-9a-f]{40})\//);
      if (cdn) return "/_webr/assets/" + cdn[1] + "/";
      const installed = script.pathname.match(/^\/_webr\/assets\/([0-9a-f]{40})\//);
      if (script.origin === window.location.origin && installed) return "/_webr/assets/" + installed[1] + "/";
    } catch (_) { /* A missing immutable script identity cannot select assets. */ }
    return "";
  }
  const workshopStaticBase = currentCDN2Base();
  const conferenceFallbackImage = workshopStaticBase ? workshopStaticBase + "images/banner/r_conference_external_20261010.webp" : "";
  const workshopFallbackImage = workshopStaticBase ? workshopStaticBase + "images/banner/r_workshop_external_20261010.webp" : "";
  function workshopGenericCoverKind(value) {
    try {
      const raw = String(value || "").trim(), asset = new URL(raw, window.location.href);
      if (asset.username || asset.password) return "";
      const path = asset.pathname;
      const ownedCDN = asset.protocol === "https:" && asset.host === "cdn.jsdelivr.net" && /^\/gh\/statground\/web-r_CDN2@[0-9a-f]{40}\/images\/banner\/[^/]+$/.test(path);
      const installed = asset.origin === window.location.origin && /^\/_webr\/assets\/[0-9a-f]{40}\/images\/banner\/[^/]+$/.test(path);
      const legacy = /^\/?images\/banner\/[^/?#]+(?:[?#].*)?$/.test(raw);
      if (!ownedCDN && !installed && !legacy) return "";
      if (/\/images\/banner\/(?:r_conference_fallback_20260526\.svg|r_conference_external_20261010\.webp)$/.test(path)) return "conference";
      if (/\/images\/banner\/(?:r_workshop_fallback_20260526\.svg|r_workshop_external_20261010\.webp)$/.test(path)) return "workshop";
    } catch (_) { /* Preserve arbitrary organizer URLs without rewriting them. */ }
    return "";
  }
  function normalizeFallbackImageURL(value) {
    const raw = String(value || "").trim();
    const kind = workshopGenericCoverKind(raw);
    return kind === "conference" ? conferenceFallbackImage : kind === "workshop" ? workshopFallbackImage : raw;
  }
  function fallbackImageForItem(item) {
    if (!item || !item.external) return workshopFallbackImage;
    const text = String([item.source_id, item.source_name, item.title].join(" ")).toLowerCase();
    return text.indexOf("posit") >= 0 ? workshopFallbackImage : conferenceFallbackImage;
  }
  function recoverWorkshopCover(event, item) {
    const node = event.currentTarget;
    if (node.dataset.webrFallbackApplied === "1") { node.style.display = "none"; return; }
    node.dataset.webrFallbackApplied = "1";
    const fallback = fallbackImageForItem(item);
    const installed = fallback && typeof window.__webrCDNFallbackURL === "function" ? window.__webrCDNFallbackURL(fallback) : "";
    const next = installed || fallback;
    if (!next || new URL(next, window.location.href).href === node.src) { node.style.display = "none"; return; }
    node.style.aspectRatio = "1672 / 941";
    node.style.objectFit = "cover";
    node.style.objectPosition = "center";
    node.src = next;
  }
  const inputClass = () => "w-full rounded border border-gray-300 px-3 py-2 text-sm focus:border-blue-500 focus:outline-none focus:ring-1 focus:ring-blue-500";
  const buttonClass = (kind) => {
    if (kind === "secondary")
      return "rounded bg-gray-700 px-4 py-2 text-sm font-semibold text-white hover:bg-gray-800 disabled:opacity-50";
    if (kind === "ghost")
      return "rounded border border-gray-300 px-4 py-2 text-sm font-semibold text-gray-700 hover:bg-gray-50";
    return "rounded bg-blue-700 px-4 py-2 text-sm font-semibold text-white hover:bg-blue-800 disabled:opacity-50";
  };
  const statusBadgeBase = "inline-flex h-[24px] min-w-[44px] items-center justify-center rounded-md px-2 text-[12px] font-extrabold leading-none";
  const statusBadgeTones = {
    new: "bg-red-50 text-red-600",
    status: "bg-blue-50 text-blue-700",
    free: "bg-green-50 text-green-700",
    paid: "bg-red-50 text-red-700",
    external: "bg-blue-50 text-blue-700",
    hidden: "bg-slate-100 text-slate-700",
    source: "bg-slate-50 text-slate-600"
  };
  function StatusBadge(props) {
    return h("span", { className: statusBadgeBase + " " + (statusBadgeTones[props.tone] || statusBadgeTones.source) }, props.label);
  }
  function workshopPageSize() {
    const width = window.innerWidth || document.documentElement && document.documentElement.clientWidth || 0;
    if (width >= 1280)
      return 12;
    if (width >= 1024)
      return 9;
    if (width >= 768)
      return 6;
    return 3;
  }
  function setupResponsivePagination() {
    if (resizePaginationBound)
      return;
    resizePaginationBound = true;
    let resizeTimer = 0;
    window.addEventListener("resize", () => {
      if (resizeTimer)
        window.clearTimeout(resizeTimer);
      resizeTimer = window.setTimeout(() => {
        const nextPageSize = workshopPageSize();
        if (nextPageSize !== state.listPageSize) {
          state = Object.assign({}, state, { listPageSize: nextPageSize, listPage: 1 });
          render();
        }
      }, 120);
    });
  }
  function toDateInput(value) {
    if (!value)
      return "";
    return String(value).replace(" ", "T").slice(0, 16);
  }
  function fromWorkshop(item) {
    return {
      uuid: item.uuid || "",
      slug: item.slug || "",
      title: item.title || "",
      subtitle: item.subtitle || "",
      summary: item.summary || "",
      description: item.description || "",
      cover_image_url: item.cover_image_url || "",
      venue: item.venue || "",
      starts_at: toDateInput(item.starts_at),
      ends_at: toDateInput(item.ends_at),
      capacity: item.capacity ? String(item.capacity) : "",
      status: item.status || "published",
      registration_mode: item.registration_mode || "admin",
      member_product_uuid: item.member_product_uuid || "",
      nonmember_product_uuid: item.nonmember_product_uuid || "",
      active: item.active ? "1" : "0",
      sort_order: String(item.sort_order || 0)
    };
  }
  function findWorkshop(items, target) {
    const normalized = String(target || "").trim().toLowerCase();
    if (!normalized)
      return null;
    return (items || []).find((item) => {
      return String(item.uuid || "").toLowerCase() === normalized || String(item.slug || "").toLowerCase() === normalized;
    }) || null;
  }
  function setState(patch) {
    state = Object.assign({}, state, patch);
    render();
  }
  function updateDraft(name, value) {
    state.draft = Object.assign({}, state.draft, { [name]: value });
    render();
  }
  function updateFilter(name, value) {
    state = Object.assign({}, state, { [name]: value, listPage: 1 });
    render();
  }
  function workshopListNotice(data) {
    const unavailable = Array.isArray(data.unavailable_sections) && data.unavailable_sections.length > 0;
    if (data.complete !== false && data.partial !== true && !unavailable)
      return "";
    const language = String(document.documentElement && document.documentElement.lang || "ko").toLowerCase().split("-")[0];
    return language === "en" ? "Some collected workshop information is temporarily unavailable. Available workshops are shown below." : "수집된 워크샵 정보를 일시적으로 불러오지 못했습니다. 현재 확인할 수 있는 워크샵을 표시합니다.";
  }
  async function load() {
    setupResponsivePagination();
    if (state.mode === "list" && (state.listLoading || listStopped))
      return;
    if (state.mode === "read" && (readOwner || readStopped)) return;
    const listAttempt = state.mode === "list" ? ++listEpoch : 0;
    setState({ loading: state.mode !== "list" || (!state.listReady && !state.error), listLoading: state.mode === "list", error: "", listNotice: "" });
    if (state.mode === "read" && state.readTarget) {
      await loadRead();
      return;
    }
    try {
      const data = listAttempt ? await loadListData(listAttempt) : await fetch("/workshop/ajax_list/", { method: "POST" }).then(response => {
        if (!response.ok) throw new Error("workshop list unavailable");
        return response.json();
      });
      if (listAttempt && !ownsList(listAttempt)) return;
      if (!data || data.ok !== true || !Array.isArray(data.workshops)) {
        if (state.mode !== "list") {
          setState({ loading: false, error: data && data.error || "워크샵 목록을 불러올 수 없습니다.", workshops: [], isAdmin: !!(data && data.is_admin) });
          return;
        }
        throw new Error("workshop list unavailable");
      }
      const complete = data.complete === true && data.partial !== true && !(Array.isArray(data.unavailable_sections) && data.unavailable_sections.length);
      if (state.mode === "list" && !complete && data.workshops.length === 0)
        throw new Error("workshop list incomplete");
      const workshops = data.workshops;
      const patch = { loading: false, listLoading: false, listReady: true, listComplete: complete, workshops, isAdmin: !!data.is_admin, isLoggedIn: !!data.is_logged_in, currentUserUUID: data.current_user_uuid || "", error: "", listNotice: workshopListNotice(data) };
      let selectedForBoard = null;
      if (state.mode === "write") {
        patch.draft = emptyDraft();
      }
      if (state.mode === "read") {
        const item = findWorkshop(workshops, state.readTarget);
        if (item) {
          patch.selectedWorkshop = item;
          selectedForBoard = item;
          patch.boardDraft = emptyBoardDraft(workshopKey(item));
        } else {
          patch.selectedWorkshop = null;
          patch.error = "\uC6CC\uD06C\uC0F5\uC744 \uCC3E\uC744 \uC218 \uC5C6\uC2B5\uB2C8\uB2E4.";
        }
      }
      if (state.mode === "edit" && state.editTarget) {
        const item = findWorkshop(workshops, state.editTarget);
        if (item) {
          patch.draft = fromWorkshop(item);
        } else {
          patch.draft = emptyDraft();
          patch.error = "\uC218\uC815\uD560 \uC6CC\uD06C\uC0F5\uC744 \uCC3E\uC744 \uC218 \uC5C6\uC2B5\uB2C8\uB2E4.";
        }
      }
      setState(patch);
      if (selectedForBoard) {
        loadBoard(selectedForBoard);
      }
    } catch (error) {
      if (listAttempt && !ownsList(listAttempt)) return;
      if (state.mode === "list")
        setState({ loading: false, listLoading: false, error: "워크샵 목록을 잠시 불러오지 못했습니다." });
      else
        setState({ loading: false, error: error.message || "워크샵 목록을 불러올 수 없습니다.", workshops: [] });
    }
  }
  async function loadRead() {
    if (readOwner || readStopped) return;
    const owner = newReadOwner();
    readOwner = owner;
    cancelBoardRead();
    setState({ readCanRetry: false, selectedWorkshop: null, workshops: [], boardPosts: [], boardError: "", boardCanRetry: false,
      isAdmin: false, isLoggedIn: false, currentUserUUID: "" });
    try {
      const form = new URLSearchParams();
      form.append("uuid", owner.target);
      const data = await readJSON("/workshop/ajax_read/", form, owner);
      if (!ownsRead(owner) || readOwner !== owner) return;
      if (data && data.ok === false && data.error === "워크샵을 찾을 수 없습니다.") {
        setState({ loading: false, error: readText("missing"), readCanRetry: false });
        return;
      }
      if (!data || data.ok !== true || !matchesReadTarget(data.workshop, owner.target)) throw new Error("workshop read unavailable");
      const item = data.workshop;
      const hasInitialPosts = Array.isArray(data.posts);
      setState({
        loading: false,
        workshops: [item],
        selectedWorkshop: item,
        isAdmin: !!data.is_admin,
        isLoggedIn: !!data.is_logged_in,
        currentUserUUID: data.current_user_uuid || "",
        boardPosts: hasInitialPosts ? data.posts : [],
        boardLoading: !hasInitialPosts,
        boardError: data.board_error || "",
        boardDraft: emptyBoardDraft(workshopKey(item)),
        error: ""
      });
      if (!hasInitialPosts || data.board_error) {
        loadBoard(item);
      }
    } catch (error) {
      if (!ownsReadDocument(owner) || readOwner !== owner) return;
      const terminal = error.status === 401 || error.status === 403 || error.status === 404;
      setState({ loading: false, error: readText(error.status === 404 ? "missing" : terminal ? "denied" : "unavailable"),
        readCanRetry: !terminal, workshops: [], selectedWorkshop: null });
    } finally {
      if (readOwner === owner) readOwner = null;
    }
  }
  async function saveWorkshop() {
    if (state.saving)
      return;
    if (!String(state.draft.title || "").trim()) {
      setState({ error: "\uC6CC\uD06C\uC0F5 \uC81C\uBAA9\uC744 \uC785\uB825\uD574\uC8FC\uC138\uC694." });
      return;
    }
    setState({ saving: true, error: "" });
    try {
      const form = new URLSearchParams();
      Object.keys(state.draft).forEach((key) => form.append(key, state.draft[key] || ""));
      const data = await fetch("/workshop/ajax_admin_save/", {
        method: "POST",
        headers: { "Content-Type": "application/x-www-form-urlencoded; charset=UTF-8" },
        body: form.toString()
      }).then((res) => res.json());
      if (!data.ok) {
        setState({ saving: false, error: data.error || "\uC800\uC7A5\uD560 \uC218 \uC5C6\uC2B5\uB2C8\uB2E4." });
        return;
      }
      window.location.href = "/workshop/";
    } catch (error) {
      setState({ saving: false, error: error.message || "\uC800\uC7A5\uD560 \uC218 \uC5C6\uC2B5\uB2C8\uB2E4." });
    }
  }
  async function deleteWorkshop(item) {
    const uuid = String(item && item.uuid || "").trim();
    if (!uuid || state.deletingUUID)
      return;
    if (!window.confirm(`"${item.title}" \uC6CC\uD06C\uC0F5\uC744 \uBAA9\uB85D\uC5D0\uC11C \uC228\uAE40 \uCC98\uB9AC\uD560\uAE4C\uC694?`))
      return;
    setState({ deletingUUID: uuid, error: "" });
    try {
      const form = new URLSearchParams();
      form.append("uuid", uuid);
      const data = await fetch("/workshop/ajax_admin_delete/", {
        method: "POST",
        headers: { "Content-Type": "application/x-www-form-urlencoded; charset=UTF-8" },
        body: form.toString()
      }).then((res) => res.json());
      if (!data.ok) {
        setState({ deletingUUID: "", error: data.error || "\uC0AD\uC81C\uD560 \uC218 \uC5C6\uC2B5\uB2C8\uB2E4." });
        return;
      }
      await load();
      setState({ deletingUUID: "" });
    } catch (error) {
      setState({ deletingUUID: "", error: error.message || "\uC0AD\uC81C\uD560 \uC218 \uC5C6\uC2B5\uB2C8\uB2E4." });
    }
  }
  function updateBoardDraft(name, value) {
    state.boardDraft = Object.assign({}, state.boardDraft, { [name]: value });
    render();
  }
  async function loadBoard(item) {
    const key = workshopKey(item);
    if (!key || readStopped || boardOwner)
      return;
    const owner = newReadOwner();
    boardOwner = owner;
    setState({ boardLoading: true, boardError: "", boardCanRetry: false, boardDraft: Object.assign({}, state.boardDraft, { workshop_key: key }) });
    try {
      const form = new URLSearchParams();
      form.append("workshop_key", key);
      form.append("limit", "80");
      const data = await readJSON("/workshop/ajax_board/list/", form, owner);
      if (!ownsRead(owner) || boardOwner !== owner || workshopKey(state.selectedWorkshop) !== key) return;
      if (!data || data.ok !== true || !Array.isArray(data.posts)) throw new Error("workshop board unavailable");
      setState({ boardLoading: false, boardPosts: data.posts, boardError: "", boardCanRetry: false,
        isLoggedIn: !!data.is_logged_in, currentUserUUID: data.current_user_uuid || "" });
    } catch (error) {
      if (!ownsReadDocument(owner) || boardOwner !== owner || workshopKey(state.selectedWorkshop) !== key) return;
      const terminal = error.status === 401 || error.status === 403 || error.status === 404;
      setState({ boardLoading: false, boardError: readText("board"), boardCanRetry: !terminal, boardPosts: [],
        ...(terminal ? { isLoggedIn: false, currentUserUUID: "" } : {}) });
    } finally {
      if (boardOwner === owner) boardOwner = null;
    }
  }
  async function saveBoardPost() {
    if (state.boardSaving)
      return;
    const item = state.selectedWorkshop || findWorkshop(state.workshops, state.readTarget);
    const key = workshopKey(item);
    if (!state.isLoggedIn) {
      setState({ boardError: "로그인 후 글을 쓸 수 있습니다." });
      return;
    }
    if (!String(state.boardDraft.title || "").trim() && !String(state.boardDraft.content || "").trim()) {
      setState({ boardError: "제목 또는 내용을 입력해주세요." });
      return;
    }
    cancelBoardRead();
    setState({ boardSaving: true, boardError: "" });
    try {
      const form = new URLSearchParams();
      form.append("uuid", state.boardDraft.uuid || "");
      form.append("workshop_key", key || state.boardDraft.workshop_key || "");
      form.append("title", state.boardDraft.title || "");
      form.append("content", state.boardDraft.content || "");
      form.append("is_secret", state.boardDraft.is_secret || "0");
      const data = await fetch("/workshop/ajax_board/save/", {
        method: "POST",
        headers: { "Content-Type": "application/x-www-form-urlencoded; charset=UTF-8" },
        body: form.toString()
      }).then((res) => res.json());
      if (!data.ok) {
        setState({ boardSaving: false, boardLoading: false, boardCanRetry: true, boardError: data.error || "저장할 수 없습니다." });
        return;
      }
      setState({ boardSaving: false, boardDraft: emptyBoardDraft(key), boardError: "" });
      await loadBoard(item);
    } catch (error) {
      setState({ boardSaving: false, boardLoading: false, boardCanRetry: true, boardError: error.message || "저장할 수 없습니다." });
    }
  }
  function editBoardPost(post) {
    setState({
      boardDraft: {
        uuid: post.uuid || "",
        workshop_key: post.workshop_key || workshopKey(state.selectedWorkshop),
        title: post.title || "",
        content: post.content || "",
        is_secret: "0"
      },
      boardError: ""
    });
  }
  function cancelBoardEdit() {
    setState({ boardDraft: emptyBoardDraft(workshopKey(state.selectedWorkshop)), boardError: "" });
  }
  async function deleteBoardPost(post) {
    const uuid = String(post && post.uuid || "").trim();
    const item = state.selectedWorkshop || findWorkshop(state.workshops, state.readTarget);
    if (!uuid || state.boardDeletingUUID)
      return;
    if (!window.confirm("이 게시글을 삭제할까요?"))
      return;
    cancelBoardRead();
    setState({ boardDeletingUUID: uuid, boardError: "" });
    try {
      const form = new URLSearchParams();
      form.append("uuid", uuid);
      const data = await fetch("/workshop/ajax_board/delete/", {
        method: "POST",
        headers: { "Content-Type": "application/x-www-form-urlencoded; charset=UTF-8" },
        body: form.toString()
      }).then((res) => res.json());
      if (!data.ok) {
        setState({ boardDeletingUUID: "", boardLoading: false, boardCanRetry: true, boardError: data.error || "삭제할 수 없습니다." });
        return;
      }
      setState({ boardDeletingUUID: "" });
      await loadBoard(item);
    } catch (error) {
      setState({ boardDeletingUUID: "", boardLoading: false, boardCanRetry: true, boardError: error.message || "삭제할 수 없습니다." });
    }
  }
  function displayImageURL(value) {
    value = String(value || "").trim();
    if (!value)
      return "";
    if (/^https?:\/\//i.test(value) || value.startsWith("/"))
      return value;
    return `/${value}`;
  }
  function workshopCoverImageURL(item) {
    const cover = normalizeFallbackImageURL(displayImageURL(item && item.cover_image_url));
    return cover || fallbackImageForItem(item);
  }
  async function uploadCoverImage(file) {
    if (!file || state.uploadingImage)
      return;
    if (!file.type || !file.type.startsWith("image/")) {
      setState({ error: "\uB300\uD45C \uC774\uBBF8\uC9C0\uB294 \uC774\uBBF8\uC9C0 \uD30C\uC77C\uB9CC \uC5C5\uB85C\uB4DC\uD560 \uC218 \uC788\uC2B5\uB2C8\uB2E4." });
      return;
    }
    setState({ uploadingImage: true, error: "" });
    try {
      const form = new FormData();
      form.append("file_input", file);
      form.append("host", window.location.href);
      form.append("note", "workshop_cover_image");
      form.append("active", "1");
      const data = await fetch("/blank/ajax_file_upload/", {
        method: "POST",
        body: form
      }).then((res) => res.json());
      if (data.error) {
        setState({ uploadingImage: false, error: data.error || "\uB300\uD45C \uC774\uBBF8\uC9C0\uB97C \uC5C5\uB85C\uB4DC\uD560 \uC218 \uC5C6\uC2B5\uB2C8\uB2E4." });
        return;
      }
      const uploadedURL = data.url_file || data.file_url || "";
      if (!uploadedURL) {
        setState({ uploadingImage: false, error: "\uC5C5\uB85C\uB4DC\uB41C \uC774\uBBF8\uC9C0 URL\uC744 \uD655\uC778\uD560 \uC218 \uC5C6\uC2B5\uB2C8\uB2E4." });
        return;
      }
      state.draft = Object.assign({}, state.draft, { cover_image_url: uploadedURL });
      setState({ uploadingImage: false, error: "" });
    } catch (error) {
      setState({ uploadingImage: false, error: error.message || "\uB300\uD45C \uC774\uBBF8\uC9C0\uB97C \uC5C5\uB85C\uB4DC\uD560 \uC218 \uC5C6\uC2B5\uB2C8\uB2E4." });
    }
  }
  function PageHeader() {
    const title = state.mode === "write" ? "\uC6CC\uD06C\uC0F5 \uB4F1\uB85D" : state.mode === "edit" ? "\uC6CC\uD06C\uC0F5 \uC218\uC815" : "\uC6CC\uD06C\uC0F5";
    const subtitle = state.mode === "list" ? "\uC6CC\uD06C\uC0F5" : "\uAD00\uB9AC\uC790";
    return /* @__PURE__ */ React.createElement("div", { className: "mx-auto flex w-full max-w-screen-xl flex-col items-start justify-start px-6 pt-10 text-start md:flex-row md:items-end" }, /* @__PURE__ */ React.createElement("h1", { className: "mb-4 mr-4 text-4xl font-extrabold leading-none tracking-normal text-gray-900 sm:text-3xl" }, /* @__PURE__ */ React.createElement("span", { className: "underline underline-offset-3 decoration-8 decoration-blue-400" }, title)), /* @__PURE__ */ React.createElement("p", { className: "pb-2 text-lg font-normal text-gray-500 sm:text-base" }, subtitle));
  }
  function editHref(item) {
    return `/workshop/edit/${encodeURIComponent(item.uuid || "")}/`;
  }
  function readHref(item) {
    return `/workshop/read/${encodeURIComponent(item.uuid || item.slug || item.board_key || item.external_id || "")}/`;
  }
  function workshopKey(item) {
    return String(item && (item.board_key || item.uuid || item.slug) || "").trim();
  }
  function displayDateTime(value) {
    if (!value)
      return "\uC77C\uC815 \uBBF8\uC815";
    const text = String(value).slice(0, 16);
    if (text.endsWith(" 00:00"))
      return text.slice(0, 10);
    return text;
  }
  function displayDateRange(item) {
    const start = displayDateTime(item.starts_at);
    const end = displayDateTime(item.ends_at);
    if (!item.ends_at || start === end || end === "\uC77C\uC815 \uBBF8\uC815")
      return start;
    return `${start} ~ ${end}`;
  }
  function statusLabel(value) {
    return { draft: "\uCD08\uC548", published: "\uC811\uC218", closed: "\uB9C8\uAC10", archived: "\uC885\uB8CC" }[value] || value || "\uC811\uC218";
  }
  function priceKind(item) {
    if (item.external)
      return "external";
    const member = Number(item.member_price) || 0;
    const nonmember = Number(item.nonmember_price) || 0;
    if (member > 0 || nonmember > 0)
      return "paid";
    return "free";
  }
  function priceLabel(item) {
    if (priceKind(item) === "external")
      return "\uC678\uBD80 \uD589\uC0AC";
    if (priceKind(item) === "free")
      return "\uBB34\uB8CC";
    const prices = [Number(item.member_price) || 0, Number(item.nonmember_price) || 0].filter((value) => value > 0);
    const minPrice = prices.length ? Math.min.apply(null, prices) : 0;
    return minPrice > 0 ? `${money(minPrice)}\uC6D0` : "\uC720\uB8CC";
  }
  function priceKindLabel(item) {
    if (priceKind(item) === "external")
      return "\uC678\uBD80 \uD589\uC0AC";
    if (priceKind(item) === "free")
      return "\uBB34\uB8CC";
    return "\uC720\uB8CC";
  }
  function cardText(item) {
    return String([item.title, item.subtitle, item.summary, item.description, item.venue, item.source_name, item.source_note].join(" ")).toLowerCase();
  }
  function parseWorkshopDate(value) {
    value = String(value || "").trim();
    if (!value)
      return null;
    const parsed = new Date(value.replace(" ", "T"));
    if (Number.isNaN(parsed.getTime()))
      return null;
    return parsed;
  }
  function workshopYear(item) {
    const text = String([item.title, item.slug, item.summary, item.canonical_url].join(" "));
    const match = text.match(/([12][0-9]{3})/);
    if (!match)
      return 0;
    return Number(match[1]) || 0;
  }
  function workshopLifecycleEnd(item) {
    const endDate = parseWorkshopDate(item.ends_at);
    if (endDate)
      return endDate;
    const startDate = parseWorkshopDate(item.starts_at);
    if (startDate)
      return startDate;
    const year = workshopYear(item);
    if (year)
      return new Date(year, 11, 31, 23, 59, 59);
    return null;
  }
  function isWorkshopEnded(item, now) {
    if (item.status === "archived" || item.status === "closed")
      return true;
    const endDate = workshopLifecycleEnd(item);
    return !!endDate && endDate < now;
  }
  function filteredWorkshops() {
    const search = String(state.search || "").trim().toLowerCase();
    const now = /* @__PURE__ */ new Date();
    return (state.workshops || []).filter((item) => {
      const ended = isWorkshopEnded(item, now);
      if (state.lifecycleFilter === "open" && ended)
        return false;
      if (state.lifecycleFilter === "ended" && !ended)
        return false;
      if (search && !cardText(item).includes(search))
        return false;
      if (state.statusFilter && item.status !== state.statusFilter)
        return false;
      if (state.costFilter && priceKind(item) !== state.costFilter)
        return false;
      if (state.periodFilter) {
        const startsAt = parseWorkshopDate(item.starts_at);
        const isValidDate = !!startsAt;
        if (state.periodFilter === "upcoming" && (!isValidDate || startsAt < now))
          return false;
        if (state.periodFilter === "past" && (!isValidDate || startsAt >= now))
          return false;
        if (state.periodFilter === "unscheduled" && isValidDate)
          return false;
      }
      return true;
    });
  }
  function WorkshopVisual({ item }) {
    const imageURL = workshopCoverImageURL(item);
    return h("div", { className: "w-full" },
      h("div", { className: "relative flex w-full items-center justify-center overflow-hidden bg-gray-100", style: { aspectRatio: "1672 / 941" }, "data-workshop-cover-frame": "true" },
        imageURL ? h("img", { className: "h-full w-full object-cover", style: { objectPosition: "center" }, src: imageURL, alt: item.cover_image_alt || item.title, loading: "lazy", onError: event => recoverWorkshopCover(event, item) }) :
        h("div", { className: "flex h-full w-full items-center justify-center bg-gray-50", "aria-hidden": "true" })),
      h("div", { className: "flex min-h-[48px] flex-row flex-wrap items-center gap-1 px-5 py-3", style: { minHeight: "48px" }, "data-workshop-cover-badges": "true" },
        item.is_new && h(StatusBadge, { tone: "new", label: "NEW" }),
        h(StatusBadge, { tone: item.external ? "external" : "status", label: item.external ? "\uC678\uBD80 \uD589\uC0AC" : statusLabel(item.status) }),
        !item.active && h(StatusBadge, { tone: "hidden", label: "\uC228\uAE40" })));
  }
  function WorkshopCard({ item }) {
    const deleting = state.deletingUUID === item.uuid;
    const href = readHref(item);
    return h("article", { className: "group flex min-h-[570px] w-full flex-col border border-gray-200 bg-white transition hover:border-blue-500", style: { minHeight: "570px" } }, h("a", { href, className: "block focus:outline-none focus:ring-2 focus:ring-blue-500" }, h(WorkshopVisual, { item })), h("div", { className: "flex flex-1 flex-col px-5 py-5" }, h("a", { href, className: "block focus:outline-none focus:ring-2 focus:ring-blue-500" }, h("h2", { className: "min-h-[3.25rem] text-lg font-normal leading-7 text-gray-900 group-hover:text-blue-700" }, item.title)), item.subtitle && h("p", { className: "mt-2 min-h-[1.25rem] truncate text-sm text-gray-600" }, item.subtitle), !item.subtitle && h("p", { className: "mt-2 min-h-[1.25rem] text-sm text-gray-400" }, item.venue || "Web-R"), h("div", { className: "mt-auto flex flex-row items-end justify-between gap-3 pt-6 text-sm" }, h("span", { style: { flexShrink: 0, whiteSpace: "nowrap" }, className: priceKind(item) === "free" ? "font-semibold text-green-600" : priceKind(item) === "external" ? "font-semibold text-blue-700" : "font-semibold text-red-600" }, priceKindLabel(item)), h("span", { className: "min-w-0 text-right text-gray-500", style: { minWidth: 0 } }, displayDateRange(item))), h("div", { className: "mt-3 flex flex-row items-center justify-between border-t border-gray-100 pt-3 text-xs text-gray-500" }, h("span", null, item.external ? item.source_name || "\uC678\uBD80 \uCD9C\uCC98" : item.paid_count ? `${money(item.paid_count)}\uBA85 \uC2E0\uCCAD` : "\uC2E0\uCCAD \uB300\uAE30"), h("span", null, item.venue || "\uC628\uB77C\uC778/\uBCC4\uB3C4 \uC548\uB0B4")), h("div", { className: "mt-4 flex flex-row items-center justify-between gap-2 border-t border-gray-100 pt-4" }, h("a", { className: buttonClass("ghost"), href }, "\uC790\uC138\uD788 \uBCF4\uAE30"), state.isAdmin && !item.external && h("div", { className: "flex flex-row gap-2" }, h("a", { className: buttonClass("ghost"), href: editHref(item) }, "\uC218\uC815"), h("button", { type: "button", disabled: deleting, className: "rounded border border-red-200 px-4 py-2 text-sm font-semibold text-red-600 hover:bg-red-50 disabled:opacity-50", onClick: () => deleteWorkshop(item) }, deleting ? "\uCC98\uB9AC \uC911..." : "\uC0AD\uC81C")))));
  }
  function registrationLabel(value) {
    return { admin: "\uAD00\uB9AC\uC790 \uB4F1\uB85D", payment: "\uACB0\uC81C \uC5F0\uB3D9", closed: "\uC2E0\uCCAD \uB9C8\uAC10", external: "\uC678\uBD80 \uB9C1\uD06C \uC548\uB0B4" }[value] || value || "\uBCC4\uB3C4 \uC548\uB0B4";
  }
  function textParagraphs(value) {
    return String(value || "").split(/\r?\n+/).map((line) => line.trim()).filter(Boolean);
  }
  function DetailStat({ label, value }) {
    return h("div", { className: "border-b border-gray-100 py-4" }, h("p", { className: "text-xs font-semibold uppercase text-gray-400" }, label), h("p", { className: "mt-1 text-base font-semibold text-gray-900" }, value || "-"));
  }
  function ProductPlan({ label, title, price }) {
    const numericPrice = Number(price) || 0;
    const displayTitle = title || (numericPrice > 0 ? label : "\uC548\uB0B4 \uC608\uC815");
    return h("div", { className: "border border-gray-200 bg-white px-4 py-4" }, h("p", { className: "text-xs font-semibold text-gray-500" }, label), h("p", { className: "mt-2 text-sm font-semibold text-gray-900" }, displayTitle), h("p", { className: numericPrice > 0 ? "mt-2 text-lg font-extrabold text-red-600" : "mt-2 text-lg font-extrabold text-green-600" }, numericPrice > 0 ? `${money(numericPrice)}\uC6D0` : "\uBB34\uB8CC"));
  }
  function displayPostDate(value) {
    if (!value)
      return "";
    return String(value).slice(0, 16);
  }
  function BoardPost({ post }) {
    const canEdit = !!post.can_edit;
    const deleting = state.boardDeletingUUID === post.uuid;
    const contentLines = textParagraphs(post.content);
    return h("article", { className: "border-b border-gray-200 py-5" }, h("div", { className: "flex flex-col gap-2 md:flex-row md:items-start md:justify-between" }, h("div", { className: "min-w-0" }, h("div", { className: "mb-2 flex flex-row flex-wrap items-center gap-2" }, post.is_new && h(StatusBadge, { tone: "new", label: "NEW" }), post.imported && h(StatusBadge, { tone: "status", label: "수집 글" }), post.source_name && h(StatusBadge, { tone: "source", label: post.source_name })), h("h3", { className: "break-words text-lg font-extrabold leading-7 text-gray-900" }, post.title || "제목 없음"), h("p", { className: "mt-1 text-xs text-gray-500" }, [post.author_name || "사용자", displayPostDate(post.created_at)].filter(Boolean).join(" · "))), canEdit && h("div", { className: "flex flex-row gap-2" }, h("button", { type: "button", className: "rounded border border-gray-300 px-3 py-2 text-xs font-semibold text-gray-700 hover:bg-gray-50", onClick: () => editBoardPost(post) }, "수정"), h("button", { type: "button", disabled: deleting, className: "rounded border border-red-200 px-3 py-2 text-xs font-semibold text-red-600 hover:bg-red-50 disabled:opacity-50", onClick: () => deleteBoardPost(post) }, deleting ? "삭제 중..." : "삭제"))), contentLines.length ? h("div", { className: "mt-3 space-y-3 text-sm leading-7 text-gray-700" }, contentLines.map((line, index) => h("p", { key: index, className: "break-words" }, line))) : null, post.canonical_url && h("a", { className: "mt-3 inline-flex text-sm font-semibold text-blue-700 hover:text-blue-900", href: post.canonical_url, target: "_blank", rel: "noopener noreferrer" }, "원문 보기"));
  }
  function WorkshopBoard({ item }) {
    const editing = !!state.boardDraft.uuid;
    return h("section", { className: "mx-auto w-full max-w-screen-xl px-6 pb-16" }, h("div", { className: "border-t border-gray-200 pt-8" }, h("div", { className: "flex flex-col gap-2 md:flex-row md:items-end md:justify-between" }, h("div", null, h("h2", { className: "text-2xl font-extrabold text-gray-900" }, "게시판"), h("p", { className: "mt-2 text-sm text-gray-500" }, item.title, " 관련 글")), state.boardLoading && h("span", { role: "status", className: "webr-catalog-assistive-status" }, "게시글을 불러오고 있습니다.")), state.boardError && h("div", { role: "alert", "data-workshop-board-error": "", className: "mt-4 border-y border-red-100 bg-red-50 px-4 py-3 text-sm font-semibold text-red-700" }, h("p", null, state.boardError)), state.isLoggedIn ? h("div", { className: "mt-6 border-y border-gray-200 py-5" }, h("div", { className: "grid grid-cols-1 gap-3" }, h("input", { className: inputClass(), placeholder: "제목", value: state.boardDraft.title || "", onChange: (event) => updateBoardDraft("title", event.target.value) }), h("textarea", { className: inputClass() + " min-h-[120px]", placeholder: "내용", value: state.boardDraft.content || "", onChange: (event) => updateBoardDraft("content", event.target.value) })), h("div", { className: "mt-4 flex flex-row flex-wrap items-center justify-between gap-3" }, h("label", { className: "flex flex-row items-center gap-2 text-sm font-semibold text-gray-600" }, h("input", { type: "checkbox", checked: state.boardDraft.is_secret === "1", onChange: (event) => updateBoardDraft("is_secret", event.target.checked ? "1" : "0") }), "비밀글"), h("div", { className: "flex flex-row gap-2" }, editing && h("button", { type: "button", className: buttonClass("ghost"), onClick: cancelBoardEdit }, "취소"), h("button", { type: "button", disabled: state.boardSaving, className: buttonClass(), onClick: saveBoardPost }, state.boardSaving ? "저장 중..." : editing ? "수정" : "글쓰기")))) : h("div", { className: "mt-6 border-y border-gray-200 py-5 text-sm text-gray-600" }, h("a", { className: "font-semibold text-blue-700 hover:text-blue-900", href: "/account/" }, "로그인"), " 후 게시글을 작성할 수 있습니다."), h("div", { className: "mt-6" }, state.boardPosts.length ? state.boardPosts.map((post) => h(BoardPost, { key: post.uuid, post })) : state.boardLoading ? h("div", { "data-workshop-board-progress": "", "aria-hidden": "true", className: "space-y-4 border-y border-gray-200 py-10" }, [0, 1, 2].map(index => h("div", { key: index, className: "h-3 w-3/4 rounded bg-slate-100 animate-pulse motion-reduce:animate-none" }))) : !state.boardError && h("div", { className: "border-y border-gray-200 py-10 text-center text-gray-500" }, "게시글이 없습니다."))));
  }
  function WorkshopDetail({ item }) {
    const imageURL = workshopCoverImageURL(item);
    const descriptionLines = textParagraphs(item.description || item.summary);
    const hasMemberPlan = item.member_product_uuid || item.member_product_title || Number(item.member_price) > 0;
    const hasNonmemberPlan = item.nonmember_product_uuid || item.nonmember_product_title || Number(item.nonmember_price) > 0;
    return h("div", { className: "w-full" }, h("section", { className: "mx-auto grid w-full max-w-screen-xl grid-cols-1 gap-8 px-6 py-10 lg:grid-cols-2" }, h("div", { className: "order-2 lg:order-1" }, h("a", { href: "/workshop/", className: "mb-6 inline-flex items-center text-sm font-semibold text-blue-700 hover:text-blue-900" }, "\uBAA9\uB85D\uC73C\uB85C"), h("div", { className: "mb-4 flex flex-row flex-wrap gap-2" }, item.is_new && h(StatusBadge, { tone: "new", label: "NEW" }), h(StatusBadge, { tone: item.external ? "external" : "status", label: item.external ? "\uC678\uBD80 \uD589\uC0AC" : statusLabel(item.status) }), !item.external && h(StatusBadge, { tone: priceKind(item), label: priceLabel(item) })), h("h1", { className: "text-4xl font-extrabold leading-tight text-gray-900 sm:text-3xl" }, item.title), item.subtitle && h("p", { className: "mt-4 text-xl font-semibold text-gray-700 sm:text-lg" }, item.subtitle), item.summary && h("p", { className: "mt-5 text-base leading-7 text-gray-600" }, item.summary), item.source_note && h("p", { className: "mt-4 border-l-4 border-blue-500 bg-blue-50 px-4 py-3 text-sm leading-6 text-blue-800" }, item.source_note), h("div", { className: "mt-8 grid grid-cols-1 gap-x-6 md:grid-cols-2" }, h(DetailStat, { label: "\uC77C\uC815", value: displayDateRange(item) }), h(DetailStat, { label: "\uC7A5\uC18C", value: item.venue || "\uC628\uB77C\uC778/\uBCC4\uB3C4 \uC548\uB0B4" }), h(DetailStat, { label: item.external ? "\uCD9C\uCC98" : "\uC815\uC6D0", value: item.external ? item.source_name || "\uC678\uBD80 \uCD9C\uCC98" : item.capacity ? `${money(item.capacity)}\uBA85` : "\uBCC4\uB3C4 \uC548\uB0B4" }), h(DetailStat, { label: "\uB4F1\uB85D \uBC29\uC2DD", value: registrationLabel(item.registration_mode) }))), h("div", { className: "order-1 lg:order-2" }, imageURL ? h("img", { className: "aspect-[16/10] w-full border border-gray-200 object-cover", style: workshopGenericCoverKind(imageURL) ? { aspectRatio: "1672 / 941", objectPosition: "center" } : undefined, src: imageURL, alt: item.cover_image_alt || item.title, loading: "lazy", onError: event => recoverWorkshopCover(event, item) }) : h("div", { className: "flex aspect-[16/10] w-full flex-col items-center justify-center border border-gray-200 bg-gray-50 text-center" }, h("img", { className: "mb-4 h-20 w-20 opacity-80", src: "https://cdn.jsdelivr.net/gh/statground/web-R_CDN@f3e464e95616fa13712baa6adbbb0b6cda7ee821/images/svg/R_logo.svg", alt: "", loading: "lazy" }), h("p", { className: "px-6 text-xl font-extrabold text-gray-900" }, item.external ? "R Conference" : "Web-R Workshop")))), h("section", { className: "mx-auto grid w-full max-w-screen-xl grid-cols-1 gap-8 px-6 pb-12 lg:grid-cols-[minmax(0,1fr)_360px]" }, h("article", { className: "border-y border-gray-200 py-8" }, h("h2", { className: "text-2xl font-extrabold text-gray-900" }, "\uC0C1\uC138 \uB0B4\uC6A9"), descriptionLines.length ? h("div", { className: "mt-5 space-y-4 text-base leading-8 text-gray-700" }, descriptionLines.map((line, index) => h("p", { key: index }, line))) : h("p", { className: "mt-5 text-base leading-8 text-gray-500" }, "\uC0C1\uC138 \uB0B4\uC6A9\uC740 \uC900\uBE44 \uC911\uC785\uB2C8\uB2E4.")), h("aside", { className: "border-y border-gray-200 py-8" }, h("h2", { className: "text-xl font-extrabold text-gray-900" }, item.external ? "\uC678\uBD80 \uD589\uC0AC \uC815\uBCF4" : "\uC2E0\uCCAD \uC815\uBCF4"), h("p", { className: "mt-3 text-sm leading-6 text-gray-600" }, registrationLabel(item.registration_mode)), item.external && item.canonical_url && h("a", { className: "mt-5 inline-flex w-full justify-center rounded bg-blue-700 px-4 py-2 text-sm font-semibold text-white hover:bg-blue-800", href: item.canonical_url, target: "_blank", rel: "noopener noreferrer" }, "\uC6D0\uBB38 \uBCF4\uAE30"), item.external && item.source_url && h("a", { className: "mt-3 inline-flex w-full justify-center rounded border border-gray-300 px-4 py-2 text-sm font-semibold text-gray-700 hover:bg-gray-50", href: item.source_url, target: "_blank", rel: "noopener noreferrer" }, "\uCD9C\uCC98 \uD648"), !item.external && h("div", { className: "mt-5 space-y-3" }, hasMemberPlan && h(ProductPlan, { label: "\uD68C\uC6D0", title: item.member_product_title, price: item.member_price }), hasNonmemberPlan && h(ProductPlan, { label: "\uBE44\uD68C\uC6D0", title: item.nonmember_product_title, price: item.nonmember_price }), !hasMemberPlan && !hasNonmemberPlan && h(ProductPlan, { label: "\uCC38\uAC00\uBE44", title: priceLabel(item), price: priceKind(item) === "free" ? 0 : item.member_price || item.nonmember_price })), !item.external && h("div", { className: "mt-6 border-t border-gray-100 pt-4 text-sm text-gray-500" }, item.paid_count ? `${money(item.paid_count)}\uBA85\uC774 \uC2E0\uCCAD\uD588\uC2B5\uB2C8\uB2E4.` : "\uC2E0\uCCAD \uD604\uD669\uC740 \uC900\uBE44 \uC911\uC785\uB2C8\uB2E4."), state.isAdmin && !item.external && h("a", { className: "mt-5 inline-flex w-full justify-center rounded border border-gray-300 px-4 py-2 text-sm font-semibold text-gray-700 hover:bg-gray-50", href: editHref(item) }, "\uC6CC\uD06C\uC0F5 \uC218\uC815"))), h(WorkshopBoard, { item }));
  }
  function ReadPage() {
    const item = state.selectedWorkshop || findWorkshop(state.workshops, state.readTarget);
    if (!item) {
      return h("div", { className: "w-full" }, h(PageHeader, null), h("section", { className: "mx-auto w-full max-w-screen-lg px-6 py-16 text-center" }, h("div", { role: "alert", "data-workshop-read-error": "" }, h("p", { className: "text-base font-semibold text-gray-600" }, state.error || readText("missing"))), h("a", { className: "mt-6 inline-flex rounded bg-blue-700 px-4 py-2 text-sm font-semibold text-white hover:bg-blue-800", href: "/workshop/" }, "\uBAA9\uB85D\uC73C\uB85C")));
    }
    return h(WorkshopDetail, { item });
  }
  function Field({ label, name, children }) {
    return /* @__PURE__ */ React.createElement("label", { className: "flex flex-col gap-1 text-sm font-semibold text-gray-700" }, label, children || /* @__PURE__ */ React.createElement("input", { className: inputClass(), value: state.draft[name] || "", onChange: (event) => updateDraft(name, event.target.value) }));
  }
  function Select({ name, options }) {
    return /* @__PURE__ */ React.createElement("select", { className: inputClass(), value: state.draft[name], onChange: (event) => updateDraft(name, event.target.value) }, options.map(([value, label]) => /* @__PURE__ */ React.createElement("option", { key: value, value }, label)));
  }
  function CoverImageField() {
    const previewURL = displayImageURL(state.draft.cover_image_url);
    return /* @__PURE__ */ React.createElement("div", { className: "md:col-span-2 flex flex-col gap-2" }, /* @__PURE__ */ React.createElement("span", { className: "text-sm font-semibold text-gray-700" }, "\uB300\uD45C \uC774\uBBF8\uC9C0"), previewURL && /* @__PURE__ */ React.createElement("img", { className: "h-44 w-full max-w-md rounded border border-gray-200 object-cover", src: previewURL, alt: "\uB300\uD45C \uC774\uBBF8\uC9C0 \uBBF8\uB9AC\uBCF4\uAE30" }), /* @__PURE__ */ React.createElement(
      "input",
      {
        type: "file",
        accept: "image/*",
        className: inputClass(),
        disabled: state.uploadingImage,
        onChange: (event) => {
          const file = event.target.files && event.target.files[0];
          uploadCoverImage(file);
          event.target.value = "";
        }
      }
    ), /* @__PURE__ */ React.createElement(
      "input",
      {
        className: inputClass(),
        placeholder: "\uB300\uD45C \uC774\uBBF8\uC9C0 URL",
        value: state.draft.cover_image_url || "",
        onChange: (event) => updateDraft("cover_image_url", event.target.value)
      }
    ), state.uploadingImage && /* @__PURE__ */ React.createElement("span", { className: "text-sm font-semibold text-blue-700" }, "\uC5C5\uB85C\uB4DC \uC911..."));
  }
  function WorkshopForm() {
    return /* @__PURE__ */ React.createElement("section", { className: "mx-auto mt-8 w-full max-w-screen-lg border-y border-gray-200 px-6 py-8" }, state.error && /* @__PURE__ */ React.createElement("p", { className: "mb-4 rounded bg-red-50 px-3 py-2 text-sm font-semibold text-red-700" }, state.error), /* @__PURE__ */ React.createElement("div", { className: "grid grid-cols-1 gap-4 md:grid-cols-2" }, /* @__PURE__ */ React.createElement(CoverImageField, null), /* @__PURE__ */ React.createElement(Field, { label: "\uC81C\uBAA9", name: "title" }), /* @__PURE__ */ React.createElement(Field, { label: "slug", name: "slug" }), /* @__PURE__ */ React.createElement(Field, { label: "\uBD80\uC81C", name: "subtitle" }), /* @__PURE__ */ React.createElement(Field, { label: "\uC694\uC57D", name: "summary" }), /* @__PURE__ */ React.createElement(Field, { label: "\uC7A5\uC18C", name: "venue" }), /* @__PURE__ */ React.createElement(Field, { label: "\uC2DC\uC791 \uC77C\uC2DC", name: "starts_at" }, /* @__PURE__ */ React.createElement("input", { type: "datetime-local", className: inputClass(), value: state.draft.starts_at || "", onChange: (event) => updateDraft("starts_at", event.target.value) })), /* @__PURE__ */ React.createElement(Field, { label: "\uC885\uB8CC \uC77C\uC2DC", name: "ends_at" }, /* @__PURE__ */ React.createElement("input", { type: "datetime-local", className: inputClass(), value: state.draft.ends_at || "", onChange: (event) => updateDraft("ends_at", event.target.value) })), /* @__PURE__ */ React.createElement(Field, { label: "\uC815\uC6D0", name: "capacity" }, /* @__PURE__ */ React.createElement("input", { type: "number", min: "0", className: inputClass(), value: state.draft.capacity || "", onChange: (event) => updateDraft("capacity", event.target.value) })), /* @__PURE__ */ React.createElement(Field, { label: "\uC0C1\uD0DC", name: "status" }, /* @__PURE__ */ React.createElement(Select, { name: "status", options: [["published", "\uC811\uC218"], ["draft", "\uCD08\uC548"], ["closed", "\uB9C8\uAC10"], ["archived", "\uC885\uB8CC"]] })), /* @__PURE__ */ React.createElement(Field, { label: "\uB4F1\uB85D \uBC29\uC2DD", name: "registration_mode" }, /* @__PURE__ */ React.createElement(Select, { name: "registration_mode", options: [["admin", "\uAD00\uB9AC\uC790 \uB4F1\uB85D"], ["payment", "\uACB0\uC81C \uC5F0\uB3D9"], ["closed", "\uB2EB\uD798"]] })), /* @__PURE__ */ React.createElement(Field, { label: "\uD68C\uC6D0 \uC0C1\uD488 UUID", name: "member_product_uuid" }), /* @__PURE__ */ React.createElement(Field, { label: "\uBE44\uD68C\uC6D0 \uC0C1\uD488 UUID", name: "nonmember_product_uuid" }), /* @__PURE__ */ React.createElement(Field, { label: "\uC815\uB82C", name: "sort_order" }, /* @__PURE__ */ React.createElement("input", { type: "number", className: inputClass(), value: state.draft.sort_order || "0", onChange: (event) => updateDraft("sort_order", event.target.value) })), /* @__PURE__ */ React.createElement(Field, { label: "\uB178\uCD9C", name: "active" }, /* @__PURE__ */ React.createElement(Select, { name: "active", options: [["1", "\uB178\uCD9C"], ["0", "\uC228\uAE40"]] })), /* @__PURE__ */ React.createElement("label", { className: "md:col-span-2 flex flex-col gap-1 text-sm font-semibold text-gray-700" }, "\uC0C1\uC138 \uC124\uBA85", /* @__PURE__ */ React.createElement("textarea", { className: inputClass() + " min-h-[130px]", value: state.draft.description || "", onChange: (event) => updateDraft("description", event.target.value) }))), /* @__PURE__ */ React.createElement("div", { className: "mt-5 flex flex-row justify-end gap-3" }, /* @__PURE__ */ React.createElement("a", { className: buttonClass("ghost"), href: state.mode === "edit" ? "/workshop/edit/" : "/workshop/" }, "\uCDE8\uC18C"), /* @__PURE__ */ React.createElement("button", { type: "button", disabled: state.saving || state.uploadingImage, className: buttonClass(), onClick: saveWorkshop }, state.saving ? "\uC800\uC7A5 \uC911..." : "\uC800\uC7A5")));
  }
  function EditChooser() {
    const editable = (state.workshops || []).filter((item) => !item.external);
    return /* @__PURE__ */ React.createElement("section", { className: "mx-auto w-full max-w-screen-lg px-6 py-8" }, state.error && /* @__PURE__ */ React.createElement("div", { className: "mb-5 border-y border-red-100 bg-red-50 px-4 py-3 text-sm font-semibold text-red-700" }, state.error), editable.length === 0 ? /* @__PURE__ */ React.createElement("div", { className: "border-y border-gray-200 py-12 text-center text-gray-500" }, "\uC218\uC815\uD560 \uC6CC\uD06C\uC0F5\uC774 \uC5C6\uC2B5\uB2C8\uB2E4.") : editable.map((item) => /* @__PURE__ */ React.createElement("article", { className: "flex flex-col items-start gap-4 border-b border-gray-200 py-5 md:flex-row md:items-center md:justify-between", key: item.uuid }, /* @__PURE__ */ React.createElement("div", null, /* @__PURE__ */ React.createElement("h2", { className: "text-lg font-extrabold text-gray-900" }, item.title), /* @__PURE__ */ React.createElement("p", { className: "mt-1 text-sm text-gray-500" }, item.slug || item.uuid)), /* @__PURE__ */ React.createElement("a", { className: buttonClass("ghost"), href: editHref(item) }, "\uC218\uC815"))));
  }
  function AdminToolbar() {
    if (!state.isAdmin)
      return null;
    return /* @__PURE__ */ React.createElement("div", { className: "flex flex-row items-center gap-2 md:w-full md:justify-start" }, /* @__PURE__ */ React.createElement("span", { className: "border border-blue-200 bg-blue-50 px-3 py-2 text-sm font-semibold text-blue-700" }, "\uAD00\uB9AC \uBAA8\uB4DC"), /* @__PURE__ */ React.createElement("a", { className: buttonClass(), href: "/workshop/write/" }, "\uC6CC\uD06C\uC0F5 \uB4F1\uB85D"));
  }
  function SearchFilters() {
    const lifecycleOptions = [
      ["all", "\uC804\uCCB4"],
      ["open", "\uC9C4\uD589\uC911/\uC608\uC815"],
      ["ended", "\uC885\uB8CC"]
    ];
    return /* @__PURE__ */ React.createElement("section", { className: "mx-auto mt-6 w-full max-w-screen-xl px-6" }, /* @__PURE__ */ React.createElement("div", { className: "border border-gray-200 bg-gray-50 px-8 py-7 lg:px-8" }, /* @__PURE__ */ React.createElement("div", { className: "mb-5 flex flex-col items-start gap-4 md:flex-row md:items-center md:justify-between" }, /* @__PURE__ */ React.createElement("h2", { className: "text-base font-semibold text-gray-800" }, "\uC0C1\uC138\uAC80\uC0C9"), /* @__PURE__ */ React.createElement("div", { className: "flex flex-row flex-wrap items-center gap-2 text-sm text-gray-700" }, lifecycleOptions.map(([value, label]) => /* @__PURE__ */ React.createElement("label", { key: value, className: (state.lifecycleFilter === value ? "border-blue-500 bg-white text-blue-700" : "border-gray-200 bg-white text-gray-600") + " flex cursor-pointer flex-row items-center gap-2 border px-3 py-2", onClick: () => updateFilter("lifecycleFilter", value) }, /* @__PURE__ */ React.createElement(
      "input",
      {
        type: "radio",
        name: "workshop_lifecycle_filter",
        value,
        checked: state.lifecycleFilter === value,
        onChange: (event) => updateFilter("lifecycleFilter", event.target.value)
      }
    ), label)))), /* @__PURE__ */ React.createElement("div", { className: "grid grid-cols-1 gap-3 md:grid-cols-2 lg:grid-cols-4" }, /* @__PURE__ */ React.createElement(
      "input",
      {
        className: inputClass(),
        placeholder: "\uAC80\uC0C9\uC5B4",
        value: state.search,
        onChange: (event) => updateFilter("search", event.target.value)
      }
    ), /* @__PURE__ */ React.createElement("select", { className: inputClass(), value: state.statusFilter, onChange: (event) => updateFilter("statusFilter", event.target.value) }, /* @__PURE__ */ React.createElement("option", { value: "" }, "\uC0C1\uD0DC"), /* @__PURE__ */ React.createElement("option", { value: "published" }, "\uC811\uC218"), /* @__PURE__ */ React.createElement("option", { value: "closed" }, "\uB9C8\uAC10"), /* @__PURE__ */ React.createElement("option", { value: "archived" }, "\uC885\uB8CC"), /* @__PURE__ */ React.createElement("option", { value: "draft" }, "\uCD08\uC548")), /* @__PURE__ */ React.createElement("select", { className: inputClass(), value: state.costFilter, onChange: (event) => updateFilter("costFilter", event.target.value) }, /* @__PURE__ */ React.createElement("option", { value: "" }, "\uBE44\uC6A9/\uBD84\uB958"), /* @__PURE__ */ React.createElement("option", { value: "free" }, "\uBB34\uB8CC"), /* @__PURE__ */ React.createElement("option", { value: "paid" }, "\uC720\uB8CC"), /* @__PURE__ */ React.createElement("option", { value: "external" }, "\uC678\uBD80 \uD589\uC0AC")), /* @__PURE__ */ React.createElement("select", { className: inputClass(), value: state.periodFilter, onChange: (event) => updateFilter("periodFilter", event.target.value) }, /* @__PURE__ */ React.createElement("option", { value: "" }, "\uC774\uBCA4\uD2B8\uAE30\uAC04"), /* @__PURE__ */ React.createElement("option", { value: "upcoming" }, "\uC608\uC815"), /* @__PURE__ */ React.createElement("option", { value: "past" }, "\uC9C0\uB09C \uC77C\uC815"), /* @__PURE__ */ React.createElement("option", { value: "unscheduled" }, "\uC77C\uC815 \uBBF8\uC815")))));
  }
  function setListPage(page, pageCount) {
    const nextPage = Math.max(1, Math.min(Number(page) || 1, pageCount || 1));
    if (nextPage === state.listPage)
      return;
    setState({ listPage: nextPage });
  }
  function paginationPages(page, pageCount) {
    const start = Math.max(1, Math.min(page - 2, pageCount - 4));
    const end = Math.min(pageCount, start + 4);
    const pages = [];
    for (let number = start; number <= end; number += 1)
      pages.push(number);
    return pages;
  }
  function WorkshopPagination({ page, pageCount, startIndex, endIndex, total, showCount }) {
    if (pageCount <= 1)
      return null;
    const pageButton = (number) => h("button", {
      key: number,
      type: "button",
      className: (number === page ? "border-blue-700 bg-blue-700 text-white" : "border-gray-300 bg-white text-gray-700 hover:bg-gray-50") + " h-10 min-w-[2.5rem] rounded border px-3 text-sm font-semibold",
      "aria-current": number === page ? "page" : void 0,
      onClick: () => setListPage(number, pageCount)
    }, number);
    const navButton = (label, targetPage, disabled) => h("button", {
      type: "button",
      disabled,
      className: (disabled ? "cursor-not-allowed border-gray-200 bg-gray-50 text-gray-300" : "border-gray-300 bg-white text-gray-700 hover:bg-gray-50") + " h-10 rounded border px-4 text-sm font-semibold",
      onClick: () => setListPage(targetPage, pageCount)
    }, label);
    return h("nav", { className: "mt-8 flex flex-col gap-3 border-t border-gray-100 pt-5 md:flex-row md:items-center md:justify-between", "aria-label": "워크샵 목록 페이지" }, showCount && h("p", { className: "text-sm text-gray-500" }, startIndex + 1, "-", endIndex, " / ", total), h("div", { className: "flex flex-row flex-wrap items-center gap-2" }, navButton("이전", page - 1, page <= 1), paginationPages(page, pageCount).map(pageButton), navButton("다음", page + 1, page >= pageCount)));
  }
  function ListPage() {
    const items = filteredWorkshops();
    const pageSize = Math.max(1, Number(state.listPageSize) || workshopPageSize());
    const pageCount = Math.max(1, Math.ceil(items.length / pageSize));
    const currentPage = Math.max(1, Math.min(Number(state.listPage) || 1, pageCount));
    const startIndex = (currentPage - 1) * pageSize;
    const pageItems = items.slice(startIndex, startIndex + pageSize);
    const endIndex = Math.min(items.length, startIndex + pageItems.length);
    const countReady = state.listReady && state.listComplete && !state.error && !state.listLoading;
    return h("div", { className: "w-full" }, h(PageHeader, null),
      h("section", { className: "mx-auto flex min-h-[84px] w-full max-w-screen-xl flex-col items-start gap-4 px-6 pt-8 md:flex-row md:items-center md:justify-between", style: { minHeight: "84px" } },
        h("div", null, countReady && h("p", { className: "text-xl font-normal text-gray-900", "data-workshop-count": "complete" }, items.length, "개의 워크샵이 검색되었습니다."),
          countReady && pageCount > 1 && h("p", { className: "mt-1 text-sm text-gray-500" }, currentPage, " / ", pageCount, " 페이지")), h(AdminToolbar, null)),
      h(SearchFilters, null), h("section", { className: "mx-auto w-full max-w-screen-xl px-6 py-8" },
        state.listNotice && h("p", { role: "status", "data-workshop-list-status": "partial", className: "mb-5 border-l-4 border-blue-500 bg-blue-50 px-4 py-3 text-sm leading-6 text-blue-800" }, state.listNotice),
        state.listLoading && h("p", { role: "status", className: "webr-catalog-assistive-status" }, "워크샵 목록을 불러오고 있습니다."),
        state.error && h("div", { role: "alert", className: "mb-5 border-y border-red-100 bg-red-50 px-4 py-3 text-sm font-semibold text-red-700" },
          h("p", null, state.error)),
        items.length === 0 ? state.listLoading ? h(WorkshopLoadingCards, null) : countReady && h("div", { "data-workshop-empty": "complete", className: "border-y border-gray-200 py-12 text-center text-gray-500" }, "등록된 워크샵이 없습니다.") :
          h(React.Fragment, null, h("div", { className: "grid grid-cols-1 gap-x-6 gap-y-8 md:grid-cols-2 lg:grid-cols-3 xl:grid-cols-4" }, pageItems.map((item) => h(WorkshopCard, { key: item.uuid, item }))),
            h(WorkshopPagination, { page: currentPage, pageCount, startIndex, endIndex, total: items.length, showCount: countReady }))));
  }
  function WorkshopLoadingCards() {
    return h("div", { className: "webr-catalog-placeholders webr-workshop-placeholders", "aria-hidden": "true", "data-workshop-catalog-progress": "" },
      Array.from({length: Math.min(4, workshopPageSize())}, (_, index) => h("div", { key: index, className: "webr-catalog-placeholder-card" },
        h("div", { className: "webr-catalog-placeholder-cover" }),
        h("div", { className: "webr-workshop-placeholder-badges" }, h("i"), h("i")),
        h("div", { className: "webr-catalog-placeholder-copy" }, h("i"), h("i"), h("i"),
          h("div", { className: "webr-catalog-placeholder-meta" }, h("i"), h("i")), h("div", { className: "webr-catalog-placeholder-action" })))));
  }
  function FormPage() {
    const missingEditTarget = state.mode === "edit" && !state.editTarget;
    const failedEditTarget = state.mode === "edit" && state.editTarget && !state.draft.uuid;
    return /* @__PURE__ */ React.createElement("div", { className: "w-full" }, /* @__PURE__ */ React.createElement(PageHeader, null), missingEditTarget || failedEditTarget ? /* @__PURE__ */ React.createElement(EditChooser, null) : /* @__PURE__ */ React.createElement(WorkshopForm, null));
  }
  function Main() {
    // The real filters are usable as soon as the renderer arrives. Data remains
    // pending inside its own card grid, without replacing the catalog layout.
    if (state.mode === "list")
      return h(ListPage, null);
    if (state.mode === "read" && state.loading)
      return h("div", { "aria-busy": "true", "data-workshop-read-progress": "" }, h(PageHeader, null), h("p", { role: "status", className: "webr-catalog-assistive-status" }, readText("pending")), h("section", { "aria-hidden": "true", className: "mx-auto grid w-full max-w-screen-xl gap-8 px-6 py-12 md:grid-cols-2" }, h("div", { className: "aspect-[16/10] bg-slate-100 animate-pulse motion-reduce:animate-none" }), h("div", { className: "space-y-6 py-4" }, [0, 1, 2, 3].map(index => h("div", { key: index, className: "h-4 w-3/4 rounded bg-slate-100 animate-pulse motion-reduce:animate-none" })))));
    if (state.loading) {
      return /* @__PURE__ */ React.createElement(React.Fragment, null, /* @__PURE__ */ React.createElement(PageHeader, null), /* @__PURE__ */ React.createElement("div", { className: "mx-auto flex w-full max-w-screen-lg justify-center px-6 py-16 text-gray-500" }, "\uBD88\uB7EC\uC624\uB294 \uC911\uC785\uB2C8\uB2E4."));
    }
    if (state.mode === "write" || state.mode === "edit")
      return /* @__PURE__ */ React.createElement(FormPage, null);
    if (state.mode === "read")
      return h(ReadPage, null);
    return /* @__PURE__ */ React.createElement(ListPage, null);
  }
  function render() {
    const root = document.getElementById("div_main");
    if (root)
      ReactDOM.render(/* @__PURE__ */ React.createElement(Main, null), root);
  }
  return { load };
})();
function set_main() {
  WorkshopCatalogPage.load();
}
