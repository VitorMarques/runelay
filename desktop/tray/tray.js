const bridge = window.runelayTray;
const byId = (id) => document.getElementById(id);
const panel = byId("panel");
const ring = byId("ring");
const spark = byId("spark");
const input = byId("query");
const resultsList = byId("results");
const searchStatus = byId("search-status");
const savedOpen = byId("saved-open");
const copyButton = byId("copy");
const field = byId("field");
const explore = byId("explore");
const reconnect = byId("reconnect");
const MAX_AVATARS = 5;
const COPIED_MS = 1500;
const SEARCH_DEBOUNCE_MS = 250;
const MIN_LOADING_MS = 400;
const SKELETON_ROWS = 3;
const SEARCH_MIN_LENGTH = 2;

const DICTIONARY = {
  "pt-BR": {
    openApp: "Abrir runelay",
    settings: "Configurações",
    quit: "Encerrar",
    online: "Online",
    offline: "Offline",
    callsToday: { one: "chamada hoje", other: "chamadas hoje" },
    rate: (value) => `${value}% ok`,
    deltaUp: (value) => `+${value}% vs ontem`,
    deltaDown: (value) => `−${value}% vs ontem`,
    deltaSame: "igual a ontem",
    deltaNone: "ontem: nenhuma",
    emptyTitle: "Nenhuma chamada hoje",
    emptyHint: "Seus agentes aparecem aqui quando usarem o runelay",
    signedOut: "Entre no runelay para ver seus dados",
    offlineTitle: "Não consegui falar com o servidor",
    offlineHint: "Confira se o runelay está rodando",
    accounts: "Contas",
    recent: "Chamadas recentes",
    reconnect: { one: "conta precisa reconectar", other: "contas precisam reconectar" },
    memory: "Memória",
    skill: "Skill",
    tools: {
      search_context: "Busca no contexto",
      list_connections: "Contas conectadas",
      import_memory: "Importação de memórias",
    },
    calls: { one: "chamada", other: "chamadas" },
    placeholder: "Procurar ou anotar…",
    hint: "Enter anota como memória",
    hintOpen: "Enter abre o item selecionado",
    saving: "Anotando…",
    saved: "Anotado",
    open: "Abrir",
    saveFailed: "Não consegui anotar. Tente de novo.",
    noResults: "Nada encontrado · Enter para anotar",
    explore: "Explorar conectores",
    available: { one: "disponível", other: "disponíveis" },
    memories: { one: "memória", other: "memórias" },
    skills: { one: "skill", other: "skills" },
    copy: "Copiar URL",
    copied: "Copiado",
    sync: {
      missing_key: "Skills paradas: conecte seus agentes",
      failed: "Falha ao sincronizar skills",
    },
  },
  en: {
    openApp: "Open runelay",
    settings: "Settings",
    quit: "Quit",
    online: "Online",
    offline: "Offline",
    callsToday: { one: "call today", other: "calls today" },
    rate: (value) => `${value}% ok`,
    deltaUp: (value) => `+${value}% vs yesterday`,
    deltaDown: (value) => `−${value}% vs yesterday`,
    deltaSame: "same as yesterday",
    deltaNone: "none yesterday",
    emptyTitle: "No calls today",
    emptyHint: "Your agents show up here once they use runelay",
    signedOut: "Sign in to runelay to see your data",
    offlineTitle: "Couldn't reach the server",
    offlineHint: "Check that runelay is running",
    accounts: "Accounts",
    recent: "Recent calls",
    reconnect: { one: "account needs reconnecting", other: "accounts need reconnecting" },
    memory: "Memory",
    skill: "Skill",
    tools: {
      search_context: "Context search",
      list_connections: "Connected accounts",
      import_memory: "Memory import",
    },
    calls: { one: "call", other: "calls" },
    placeholder: "Search or jot down…",
    hint: "Enter saves as a memory",
    hintOpen: "Enter opens the selected item",
    saving: "Saving…",
    saved: "Saved",
    open: "Open",
    saveFailed: "Couldn't save it. Try again.",
    noResults: "Nothing found · Enter to save",
    explore: "Explore connectors",
    available: { one: "available", other: "available" },
    memories: { one: "memory", other: "memories" },
    skills: { one: "skill", other: "skills" },
    copy: "Copy URL",
    copied: "Copied",
    sync: {
      missing_key: "Skills paused: connect your agents",
      failed: "Skill sync failed",
    },
  },
  "zh-CN": {
    openApp: "打开 runelay",
    settings: "设置",
    quit: "退出",
    online: "在线",
    offline: "离线",
    callsToday: { one: "今日调用", other: "今日调用" },
    rate: (value) => `${value}% 成功`,
    deltaUp: (value) => `较昨日 +${value}%`,
    deltaDown: (value) => `较昨日 −${value}%`,
    deltaSame: "与昨日持平",
    deltaNone: "昨日无调用",
    emptyTitle: "今日暂无调用",
    emptyHint: "你的智能体使用 runelay 后会显示在这里",
    signedOut: "登录 runelay 以查看你的数据",
    offlineTitle: "无法连接到服务器",
    offlineHint: "请检查 runelay 是否正在运行",
    accounts: "账户",
    recent: "最近调用",
    reconnect: { one: "个账户需要重新连接", other: "个账户需要重新连接" },
    memory: "记忆",
    skill: "技能",
    tools: {
      search_context: "上下文搜索",
      list_connections: "已连接账户",
      import_memory: "记忆导入",
    },
    calls: { one: "次调用", other: "次调用" },
    placeholder: "搜索或记一笔…",
    hint: "按 Enter 保存为记忆",
    hintOpen: "按 Enter 打开所选项",
    saving: "正在保存…",
    saved: "已保存",
    open: "打开",
    saveFailed: "保存失败，请重试。",
    noResults: "未找到结果 · 按 Enter 保存",
    explore: "浏览连接器",
    available: { one: "个可用", other: "个可用" },
    memories: { one: "条记忆", other: "条记忆" },
    skills: { one: "个技能", other: "个技能" },
    copy: "复制 URL",
    copied: "已复制",
    sync: {
      missing_key: "技能同步已暂停：请连接你的智能体",
      failed: "技能同步失败",
    },
  },
};

let locale = null;
let t = DICTIONARY.en;
let formats = null;
let snapshot = null;
let copyTimer = null;
let refreshId = 0;
let searchTimer = null;
let searchId = 0;
let results = [];
let active = -1;
let status = null;
let savedSlug = null;
let saving = false;
let pending = false;
let inFlight = false;
let loadingSince = 0;
let rendered = null;
let empty = false;

const setLocale = (next) => {
  const resolved = Object.hasOwn(DICTIONARY, next) ? next : "en";
  if (resolved === locale) return;
  locale = resolved;
  t = DICTIONARY[resolved];
  formats = {
    plain: new Intl.NumberFormat(resolved),
    compact: new Intl.NumberFormat(resolved, { notation: "compact", maximumFractionDigits: 1 }),
    relative: new Intl.RelativeTimeFormat(resolved, { numeric: "auto", style: "short" }),
    weekday: new Intl.DateTimeFormat(resolved, { weekday: "narrow", timeZone: "UTC" }),
  };
  document.documentElement.lang = resolved;
  for (const node of document.querySelectorAll("[data-i18n]")) node.textContent = t[node.dataset.i18n];
  for (const node of document.querySelectorAll("[data-i18n-label]")) {
    node.title = t[node.dataset.i18nLabel];
    node.setAttribute("aria-label", t[node.dataset.i18nLabel]);
  }
  for (const node of document.querySelectorAll("[data-i18n-placeholder]")) node.placeholder = t[node.dataset.i18nPlaceholder];
  if (!copyButton.classList.contains("copied")) byId("copy-label").textContent = t.copy;
  if (snapshot) renderSnapshot(snapshot);
  renderSearch(true);
};

const formatCount = (value) => (value >= 10_000 ? formats.compact : formats.plain).format(value);

const countOf = (count, forms) => `${formatCount(count)} ${count === 1 ? forms.one : forms.other}`;

const humanize = (value) => value.replaceAll("_", " ");

const syncSize = () => requestAnimationFrame(() => bridge.resize(Math.ceil(document.body.getBoundingClientRect().height)));

const wait = (ms) => new Promise((resolve) => setTimeout(resolve, ms));

const element = (tag, className, text) => {
  const node = document.createElement(tag);
  if (className) node.className = className;
  if (text !== undefined) node.textContent = text;
  return node;
};

const toggle = (node, attribute, on) => {
  if (on) node.dataset[attribute] = "";
  else delete node.dataset[attribute];
};

const markIcon = () => {
  const svg = document.createElementNS("http://www.w3.org/2000/svg", "svg");
  const use = document.createElementNS("http://www.w3.org/2000/svg", "use");
  use.setAttribute("href", "#mark");
  svg.setAttribute("aria-hidden", "true");
  svg.append(use);
  return svg;
};

const avatar = ({ name, icon, runelay }) => {
  const node = element("span", "avatar");
  node.title = name;
  if (runelay) {
    node.append(markIcon());
    return node;
  }
  if (icon) {
    const image = new Image();
    image.alt = "";
    image.addEventListener("error", () => {
      delete node.dataset.bleed;
      delete node.dataset.tint;
      image.replaceWith(name.charAt(0));
    });
    image.src = icon.url;
    toggle(node, "bleed", icon.bleed);
    toggle(node, "tint", icon.tint);
    node.append(image);
    return node;
  }
  node.textContent = name.charAt(0);
  return node;
};

const relativeTime = (iso) => {
  const minutes = Math.floor(Math.max(0, Date.now() - Date.parse(iso)) / 60_000);
  if (minutes < 1) return formats.relative.format(0, "second");
  if (minutes < 60) return formats.relative.format(-minutes, "minute");
  const hours = Math.floor(minutes / 60);
  if (hours < 24) return formats.relative.format(-hours, "hour");
  return formats.relative.format(-Math.floor(hours / 24), "day");
};

const callLabel = ({ source, tool }) => {
  if (source === "memories") return `${t.memory} · ${tool}`;
  if (source === "skills") return `${t.skill} · ${tool}`;
  if (source === "runelay") return t.tools[tool] ?? humanize(tool);
  return `${humanize(source)} · ${humanize(tool)}`;
};

const renderServer = ({ name, online }) => {
  const server = byId("server");
  byId("server-name").textContent = name;
  if (online === undefined) return;
  server.dataset.state = online ? "online" : "offline";
  server.title = `${name} · ${online ? t.online : t.offline}`;
};

const deltaOf = (today, yesterday) => {
  if (yesterday === 0) return { text: t.deltaNone, tone: null };
  const change = Math.round(((today - yesterday) / yesterday) * 100);
  if (change === 0) return { text: t.deltaSame, tone: null };
  return change > 0 ? { text: t.deltaUp(change), tone: "up" } : { text: t.deltaDown(Math.abs(change)), tone: null };
};

const renderRing = (calls, errors) => {
  ring.style.setProperty("--ok", calls ? String(((calls - errors) / calls) * 100) : "0");
  ring.style.setProperty("--error", calls ? String((errors / calls) * 100) : "0");
  ring.dataset.errors = errors > 0 ? "some" : "none";
  toggle(ring, "empty", calls === 0);
};

const heroOf = (view, today, yesterday) => {
  if (view === "ready") {
    const rate = Math.round(((today.calls - today.errors) / today.calls) * 100);
    const delta = deltaOf(today.calls, yesterday.calls);
    const label = today.calls === 1 ? t.callsToday.one : t.callsToday.other;
    return { value: formatCount(today.calls), title: `${label} · ${t.rate(rate)}`, detail: delta.text, tone: delta.tone };
  }
  if (view === "empty") return { value: "", title: t.emptyTitle, detail: t.emptyHint };
  if (view === "signed-out") return { value: "", title: t.signedOut, detail: "" };
  return { value: "", title: t.offlineTitle, detail: t.offlineHint };
};

const renderHero = (view, week) => {
  const today = week?.at(-1) ?? { calls: 0, errors: 0 };
  const yesterday = week?.at(-2) ?? { calls: 0 };
  const hero = heroOf(view, today, yesterday);
  const detail = byId("hero-detail");
  renderRing(view === "ready" ? today.calls : 0, view === "ready" ? today.errors : 0);
  byId("hero-value").textContent = hero.value;
  byId("hero-title").textContent = hero.title;
  detail.textContent = hero.detail;
  if (hero.tone) detail.dataset.tone = hero.tone;
  else delete detail.dataset.tone;
};

const renderSpark = (week, visible) => {
  spark.hidden = !visible || !week?.some(({ calls }) => calls > 0);
  if (spark.hidden) return;
  const peak = Math.max(...week.map(({ calls }) => calls));
  if (spark.children.length !== week.length) {
    spark.replaceChildren(
      ...week.map((_, index) => {
        const day = element("div", "spark-day");
        const slot = element("div", "spark-slot");
        const bar = element("div", "spark-bar");
        bar.style.setProperty("--index", String(index));
        slot.append(bar);
        day.append(slot, element("span", "spark-label"));
        return day;
      }),
    );
  }
  week.forEach(({ day, calls }, index) => {
    const node = spark.children[index];
    node.querySelector(".spark-bar").style.height = `${(calls / peak) * 100}%`;
    node.querySelector(".spark-label").textContent = formats.weekday.format(new Date(`${day}T12:00:00Z`));
    node.title = countOf(calls, t.calls);
    toggle(node, "today", index === week.length - 1);
  });
};

const renderAccounts = (accounts, visible) => {
  const section = byId("accounts");
  section.hidden = !visible || !accounts?.length;
  if (section.hidden) return;
  const ordered = [...accounts].sort((left, right) => Number(right.needsAuth) - Number(left.needsAuth));
  const shown = ordered.slice(0, MAX_AVATARS).map((account) => {
    const node = avatar(account);
    toggle(node, "alert", account.needsAuth);
    return node;
  });
  const extra = ordered.length - MAX_AVATARS;
  if (extra > 0) {
    const more = element("span", "avatar", `+${extra}`);
    more.dataset.more = "";
    shown.push(more);
  }
  byId("avatars").replaceChildren(...shown);
  byId("accounts-count").textContent = formatCount(accounts.length);
  const pending = accounts.filter(({ needsAuth }) => needsAuth).length;
  reconnect.hidden = pending === 0;
  reconnect.textContent = countOf(pending, t.reconnect);
};

const renderRecent = (recent, visible) => {
  const section = byId("recent");
  section.hidden = !visible || !recent?.length;
  if (section.hidden) return;
  byId("recent-list").replaceChildren(
    ...recent.map((call) => {
      const { source, ok, at, icon, runelay } = call;
      const row = element("li", "call");
      row.setAttribute("role", "button");
      const label = callLabel(call);
      const name = element("span", "call-name", label);
      name.title = label;
      toggle(row, "error", !ok);
      row.append(avatar({ name: source, icon, runelay }), name, element("span", "call-time", relativeTime(at)), element("span", "call-dot"));
      return row;
    }),
  );
};

const renderFooter = (memories, skills, skillSync, visible) => {
  const parts = visible
    ? [memories === null ? null : countOf(memories, t.memories), skills === null ? null : countOf(skills, t.skills)]
    : [];
  byId("totals").textContent = parts.filter(Boolean).join(" · ");
  const sync = byId("sync");
  const issue = skillSync.detail ?? t.sync[skillSync.state];
  sync.hidden = !issue;
  sync.textContent = issue ?? "";
};

const gridIcon = () => {
  const svg = document.createElementNS("http://www.w3.org/2000/svg", "svg");
  svg.setAttribute("viewBox", "0 0 24 24");
  svg.setAttribute("aria-hidden", "true");
  for (const [x, y] of [[4, 4], [13, 4], [4, 13], [13, 13]]) {
    const rect = document.createElementNS("http://www.w3.org/2000/svg", "rect");
    for (const [name, value] of Object.entries({ x, y, width: 7, height: 7, rx: 2 })) rect.setAttribute(name, String(value));
    svg.append(rect);
  }
  return svg;
};

const renderExplore = (catalog) => {
  const icons = catalog?.icons ?? [];
  byId("explore-icons").replaceChildren(...(icons.length ? icons.map(avatar) : [gridIcon()]));
  byId("explore-count").textContent = catalog?.available ? countOf(catalog.available, t.available) : "";
};

const viewOf = ({ server, signedIn, week }) => {
  if (!server.online) return "offline";
  if (!signedIn) return "signed-out";
  return week?.at(-1)?.calls > 0 ? "ready" : "empty";
};

function renderSnapshot(next) {
  const { server, memories, skills, accounts, week, recent, catalog, skillSync } = next;
  const view = viewOf(next);
  const visible = view === "ready" || view === "empty";
  panel.dataset.view = view;
  renderServer(server);
  renderHero(view, week);
  renderSpark(week, visible);
  renderAccounts(accounts, visible);
  renderRecent(recent, visible);
  renderFooter(memories, skills, skillSync, visible);
  renderExplore(catalog);
  syncSize();
}

const statusText = () => {
  if (status) return t[status.key];
  if (!input.value.trim()) return null;
  if (active >= 0) return t.hintOpen;
  return empty ? t.noResults : t.hint;
};

const skeletonRow = () => {
  const item = element("li", "result");
  item.dataset.skeleton = "";
  item.setAttribute("aria-hidden", "true");
  item.append(element("span", "skeleton-line"), element("span", "skeleton-line"));
  return item;
};

const renderBusy = () => toggle(field, "busy", pending || saving);

const markActive = () => {
  [...resultsList.children].forEach((node, index) => node.setAttribute("aria-selected", String(index === active)));
};

function renderSearch(force = false) {
  const skeleton = pending && results.length === 0;
  const listed = results.length > 0 || skeleton;
  const content = skeleton ? "skeleton" : results;
  resultsList.hidden = !listed;
  input.setAttribute("aria-expanded", String(results.length > 0));
  toggle(panel, "searching", listed);
  toggle(resultsList, "stale", pending && results.length > 0);
  renderBusy();
  renderStatus();
  syncSize();
  if (content === rendered && !force) return markActive();
  rendered = content;
  if (skeleton) return resultsList.replaceChildren(...Array.from({ length: SKELETON_ROWS }, skeletonRow));
  resultsList.replaceChildren(
    ...results.map(({ kind, name, text }, index) => {
      const item = element("li", "result");
      item.setAttribute("role", "option");
      item.dataset.kind = kind;
      const head = element("div", "result-head");
      const title = element("span", "result-name", name);
      title.title = name;
      head.append(element("span", "result-kind", t[kind]), title);
      item.append(head);
      if (text) item.append(element("span", "result-text", text));
      item.addEventListener("mouseenter", () => {
        active = index;
        markActive();
        renderStatus();
      });
      item.addEventListener("click", () => openResult(index));
      return item;
    }),
  );
  markActive();
}

function renderStatus() {
  const text = statusText();
  searchStatus.hidden = !text;
  byId("search-message").textContent = text ?? "";
  if (status?.tone) searchStatus.dataset.tone = status.tone;
  else delete searchStatus.dataset.tone;
  savedOpen.hidden = !(status?.key === "saved" && savedSlug);
}

const cancelSearch = () => {
  searchId += 1;
  clearTimeout(searchTimer);
  if (inFlight) bridge.cancelSearch().catch(() => null);
  inFlight = false;
  pending = false;
};

const clearResults = () => {
  cancelSearch();
  results = [];
  active = -1;
  empty = false;
};

const openResult = (index) => {
  const result = results[index];
  if (result) bridge.open(result.kind, result.slug);
};

const scheduleSearch = () => {
  const query = input.value.trim();
  if (query.length < SEARCH_MIN_LENGTH) {
    clearResults();
    return renderSearch();
  }
  const continuing = pending;
  cancelSearch();
  pending = true;
  if (!continuing) loadingSince = Date.now();
  empty = false;
  renderSearch();
  const id = searchId;
  searchTimer = setTimeout(async () => {
    inFlight = true;
    const found = await bridge.search(query).catch(() => null);
    if (id !== searchId || found?.error === "aborted") return;
    inFlight = false;
    const remaining = MIN_LOADING_MS - (Date.now() - loadingSince);
    if (remaining > 0) await wait(remaining);
    if (id !== searchId) return;
    pending = false;
    results = found?.results ?? [];
    active = -1;
    empty = !found?.error && results.length === 0;
    renderSearch();
  }, SEARCH_DEBOUNCE_MS);
};

const errorKey = (error) => ({ unauthorized: "signedOut", offline: "offlineTitle" })[error] ?? "saveFailed";

const capture = async () => {
  const text = input.value.trim();
  if (!text || saving) return;
  cancelSearch();
  saving = true;
  savedSlug = null;
  status = { key: "saving", tone: null };
  input.disabled = true;
  renderSearch();
  const { error, slug } = await bridge.capture(text).catch(() => ({ error: "failed", slug: null }));
  saving = false;
  input.disabled = false;
  input.focus({ preventScroll: true });
  if (error) {
    status = { key: errorKey(error), tone: "error" };
    return renderSearch();
  }
  input.value = "";
  clearResults();
  savedSlug = slug;
  status = { key: "saved", tone: "success" };
  renderSearch();
  refresh();
};

const refresh = async () => {
  const id = ++refreshId;
  panel.dataset.loading = "";
  const next = await bridge.snapshot().catch(() => null);
  if (id !== refreshId) return;
  delete panel.dataset.loading;
  if (!next) return;
  snapshot = next;
  if (next.locale !== locale) setLocale(next.locale);
  else renderSnapshot(next);
};

const resetCopy = () => {
  clearTimeout(copyTimer);
  copyButton.classList.remove("copied");
  byId("copy-label").textContent = t.copy;
};

input.addEventListener("input", () => {
  status = null;
  savedSlug = null;
  scheduleSearch();
  renderStatus();
});

input.addEventListener("keydown", (event) => {
  if (event.isComposing) return;
  if ((event.key === "ArrowDown" || event.key === "ArrowUp") && results.length) {
    event.preventDefault();
    const step = event.key === "ArrowDown" ? 1 : -1;
    active = active < 0 && step < 0 ? results.length - 1 : (active + step + results.length) % results.length;
    markActive();
    renderStatus();
    return;
  }
  if (event.key !== "Enter") return;
  event.preventDefault();
  if (active >= 0) openResult(active);
  else capture();
});

document.addEventListener("keydown", (event) => {
  if (event.key !== "Escape") return;
  event.preventDefault();
  if (!input.value && !status) return bridge.hide();
  input.value = "";
  status = null;
  savedSlug = null;
  clearResults();
  renderSearch();
});

bridge.onShown(({ placement, server, locale: next }) => {
  setLocale(next);
  panel.dataset.placement = placement;
  panel.classList.remove("open", "drawn");
  void panel.offsetWidth;
  input.focus({ preventScroll: true });
  requestAnimationFrame(() => panel.classList.add("open", "drawn"));
  renderServer(server);
  refresh();
});

bridge.onHidden(() => {
  panel.classList.remove("open", "drawn");
  status = null;
  savedSlug = null;
  renderStatus();
  resetCopy();
});

new ResizeObserver(syncSize).observe(panel);
panel.addEventListener("transitionend", syncSize);

byId("open").addEventListener("click", () => bridge.open("home"));
byId("settings").addEventListener("click", () => bridge.open("settings"));
byId("quit").addEventListener("click", () => bridge.quit());
byId("accounts-row").addEventListener("click", () => bridge.open("connectors"));
reconnect.addEventListener("click", () => bridge.open("reconnect"));
byId("recent").addEventListener("click", (event) => {
  if (event.target.closest(".call")) bridge.open("activity");
});
explore.addEventListener("click", () => bridge.open("connectors"));
savedOpen.addEventListener("click", () => {
  if (savedSlug) bridge.open("memory", savedSlug);
});

copyButton.addEventListener("click", async () => {
  const { error } = await bridge.copyEndpoint();
  if (error) return;
  resetCopy();
  copyButton.classList.add("copied");
  byId("copy-label").textContent = t.copied;
  copyTimer = setTimeout(resetCopy, COPIED_MS);
});

setLocale(document.documentElement.lang);
