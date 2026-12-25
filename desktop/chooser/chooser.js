const MESSAGES = {
  "pt-BR": {
    title: "Onde o runelay vai rodar?",
    subtitle: "Dá para adicionar outros e trocar depois pelo menu Servidor.",
    localTitle: "Rodar neste computador",
    localDescription: "O servidor roda aqui mesmo, sem nada para configurar.",
    remoteTitle: "Conectar a um servidor",
    remoteDescription: "Use um runelay que já roda em outra máquina ou na nuvem.",
    cloudTitle: "runelay cloud",
    cloudDescription: "Entre no seu workspace na nuvem só com o nome dele.",
    slugPlaceholder: "seu-workspace",
    slugLabel: "Nome do workspace",
    invalidSlug: "Use só letras, números e hífen, como no endereço do seu workspace.",
    placeholder: "https://runelay.exemplo.com",
    urlLabel: "Endereço do servidor",
    continue: "Continuar",
    connecting: "Conectando…",
    starting: "Iniciando…",
    successLocal: "Pronto",
    successRemote: "Conectado",
    localName: "Este computador",
    failed: "Algo deu errado. Tente de novo.",
    addTitle: "Adicionar um servidor",
    addSubtitle: "O runelay reinicia conectado a ele. Os outros continuam no menu Servidor.",
    switchTitle: "Trocar de servidor",
    switchSubtitle: "Escolha um servidor que você já usa ou conecte outro.",
    cancel: "Cancelar",
  },
  en: {
    title: "Where should runelay run?",
    subtitle: "You can add more and switch later from the Server menu.",
    localTitle: "Run on this computer",
    localDescription: "The server runs right here, nothing to set up.",
    remoteTitle: "Connect to a server",
    remoteDescription: "Use a runelay already running on another machine or in the cloud.",
    cloudTitle: "runelay cloud",
    cloudDescription: "Open your cloud workspace with just its name.",
    slugPlaceholder: "your-workspace",
    slugLabel: "Workspace name",
    invalidSlug: "Use only letters, numbers and hyphens, as in your workspace address.",
    placeholder: "https://runelay.example.com",
    urlLabel: "Server address",
    continue: "Continue",
    connecting: "Connecting…",
    starting: "Starting…",
    successLocal: "Ready",
    successRemote: "Connected",
    localName: "This computer",
    failed: "Something went wrong. Try again.",
    addTitle: "Add a server",
    addSubtitle: "runelay restarts connected to it. The others stay in the Server menu.",
    switchTitle: "Switch server",
    switchSubtitle: "Pick a server you already use or connect another one.",
    cancel: "Cancel",
  },
  "zh-CN": {
    title: "runelay 要在哪里运行？",
    subtitle: "之后可以在“服务器”菜单中添加更多服务器并切换。",
    localTitle: "在这台电脑上运行",
    localDescription: "服务器直接在本机运行，无需任何配置。",
    remoteTitle: "连接到服务器",
    remoteDescription: "使用已在其他机器或云端运行的 runelay。",
    cloudTitle: "runelay cloud",
    cloudDescription: "只需输入名称即可打开你的云端工作区。",
    slugPlaceholder: "your-workspace",
    slugLabel: "工作区名称",
    invalidSlug: "只能使用字母、数字和连字符，与工作区地址中的一致。",
    placeholder: "https://runelay.example.com",
    urlLabel: "服务器地址",
    continue: "继续",
    connecting: "正在连接…",
    starting: "正在启动…",
    successLocal: "已就绪",
    successRemote: "已连接",
    localName: "这台电脑",
    failed: "出了点问题，请重试。",
    addTitle: "添加服务器",
    addSubtitle: "runelay 将重启并连接到该服务器。其他服务器仍保留在“服务器”菜单中。",
    switchTitle: "切换服务器",
    switchSubtitle: "选择一个已使用的服务器，或连接新的服务器。",
    cancel: "取消",
  },
};

const SERVER_ERRORS = {
  en: {
    "Endereço inválido. Use algo como https://runelay.exemplo.com.":
      "Invalid address. Use something like https://runelay.example.com.",
    "Use https. Endereço http só vale para localhost, 127.0.0.1 ou .ts.net.":
      "Use https. Plain http only works for localhost, 127.0.0.1 or .ts.net.",
    "Não achei um servidor runelay nesse endereço. Confira o endereço e se o servidor está no ar.":
      "No runelay server found at that address. Check the address and that the server is up.",
    "Pedido inválido.": "Invalid request.",
    "Servidor não encontrado.": "Server not found.",
    "Já tem um pedido igual esperando resposta.": "A request like this is already waiting for an answer.",
    "Cancelado.": "Cancelled.",
  },
  "zh-CN": {
    "Endereço inválido. Use algo como https://runelay.exemplo.com.": "地址无效。请使用类似 https://runelay.example.com 的地址。",
    "Use https. Endereço http só vale para localhost, 127.0.0.1 ou .ts.net.":
      "请使用 https。http 地址仅适用于 localhost、127.0.0.1 或 .ts.net。",
    "Não achei um servidor runelay nesse endereço. Confira o endereço e se o servidor está no ar.":
      "该地址上没有找到 runelay 服务器。请检查地址以及服务器是否在线。",
    "Pedido inválido.": "请求无效。",
    "Servidor não encontrado.": "未找到服务器。",
    "Já tem um pedido igual esperando resposta.": "已有相同的请求正在等待响应。",
    "Cancelado.": "已取消。",
  },
};

const CLOUD_DOMAIN = "runelay.cloud";
const SLUG_PATTERN = /^[a-z0-9](?:[a-z0-9-]{0,61}[a-z0-9])?$/;

const language = navigator.language.toLowerCase();
const locale = language.startsWith("pt") ? "pt-BR" : language.startsWith("zh") ? "zh-CN" : "en";
const text = MESSAGES[locale];
const serverError = (message) => SERVER_ERRORS[locale]?.[message] ?? message;

const local = document.getElementById("local");
const options = document.querySelector(".options");
const remoteCard = document.getElementById("remote-card");
const toggle = document.getElementById("remote-toggle");
const panel = document.getElementById("remote-panel");
const form = document.getElementById("remote");
const input = document.getElementById("url");
const error = document.getElementById("error");
const generalError = document.getElementById("general-error");
const cloudCard = document.getElementById("cloud-card");
const cloudToggle = document.getElementById("cloud-toggle");
const cloudPanel = document.getElementById("cloud-panel");
const cloudForm = document.getElementById("cloud");
const slugInput = document.getElementById("slug");
const cloudError = document.getElementById("cloud-error");
const proceed = document.getElementById("continue");
const cancel = document.getElementById("cancel");
const title = document.querySelector("[data-i18n='title']");
const subtitle = document.querySelector("[data-i18n='subtitle']");
const proceedLabel = document.getElementById("continue-label");
const successTitle = document.getElementById("success-title");
const successDetail = document.getElementById("success-detail");
const reducedMotion = window.matchMedia("(prefers-reduced-motion: reduce)");

let selected = null;
let busy = false;
let canCancel = false;
const serverCards = new Map();
const SERVER_PREFIX = "server:";

document.documentElement.lang = locale;
for (const element of document.querySelectorAll("[data-i18n]")) {
  element.textContent = text[element.dataset.i18n];
}
input.placeholder = text.placeholder;
input.setAttribute("aria-label", text.urlLabel);
slugInput.placeholder = text.slugPlaceholder;
slugInput.setAttribute("aria-label", text.slugLabel);

const wait = (ms) => new Promise((resolve) => setTimeout(resolve, ms));

const slug = () => slugInput.value.trim().toLowerCase();

const clearErrors = () => {
  error.textContent = "";
  cloudError.textContent = "";
  generalError.textContent = "";
  input.removeAttribute("aria-invalid");
  slugInput.removeAttribute("aria-invalid");
};

const showError = (message) => {
  const field = selected === "remote" ? { output: error, target: input } : selected === "cloud" ? { output: cloudError, target: slugInput } : null;
  if (!field) {
    generalError.textContent = message;
    return;
  }
  field.output.textContent = message;
  field.target.setAttribute("aria-invalid", "true");
  field.target.focus();
};

const canContinue = () =>
  selected === "local" ||
  serverCards.has(selected) ||
  (selected === "remote" && input.value.trim().length > 0) ||
  (selected === "cloud" && slug().length > 0);

const render = () => {
  const remote = selected === "remote";
  const cloud = selected === "cloud";
  local.toggleAttribute("data-selected", selected === "local");
  remoteCard.toggleAttribute("data-selected", remote);
  cloudCard.toggleAttribute("data-selected", cloud);
  local.setAttribute("aria-pressed", String(selected === "local"));
  toggle.setAttribute("aria-pressed", String(remote));
  cloudToggle.setAttribute("aria-pressed", String(cloud));
  remoteCard.dataset.open = String(remote);
  cloudCard.dataset.open = String(cloud);
  toggle.setAttribute("aria-expanded", String(remote));
  cloudToggle.setAttribute("aria-expanded", String(cloud));
  panel.inert = !remote;
  cloudPanel.inert = !cloud;
  options.toggleAttribute("data-busy", busy);
  local.disabled = busy;
  toggle.disabled = busy;
  cloudToggle.disabled = busy;
  for (const [key, { card }] of serverCards) {
    card.toggleAttribute("data-selected", selected === key);
    card.setAttribute("aria-pressed", String(selected === key));
    card.disabled = busy;
  }
  cancel.disabled = busy;
  input.disabled = busy;
  slugInput.disabled = busy;
  proceed.disabled = busy || !canContinue();
  proceed.toggleAttribute("data-loading", busy);
  proceed.setAttribute("aria-busy", String(busy));
  const starting = selected === "local" || serverCards.get(selected)?.server.kind === "local";
  proceedLabel.textContent = busy ? (starting ? text.starting : text.connecting) : text.continue;
};

const select = (choice) => {
  if (busy) return;
  selected = choice;
  clearErrors();
  render();
  if (choice === "remote") input.focus({ preventScroll: true });
  if (choice === "cloud") slugInput.focus({ preventScroll: true });
};

const celebrate = async (result) => {
  const remote = result.kind === "remote";
  successTitle.textContent = remote ? text.successRemote : text.successLocal;
  successDetail.textContent = remote ? result.host : text.localName;
  document.body.dataset.state = "success";
  await wait(reducedMotion.matches ? 300 : 900);
  document.body.dataset.state = "leaving";
  await wait(reducedMotion.matches ? 100 : 200);
  window.runelayChooser.done();
};

const submit = async () => {
  if (busy || !canContinue()) return;
  clearErrors();
  if (selected === "cloud" && !SLUG_PATTERN.test(slug())) return showError(text.invalidSlug);
  const request = serverCards.has(selected)
    ? { mode: "server", id: selected.slice(SERVER_PREFIX.length) }
    : selected === "remote"
      ? { mode: "remote", url: input.value.trim() }
      : selected === "cloud"
        ? { mode: "remote", url: `https://${slug()}.${CLOUD_DOMAIN}` }
        : { mode: "local" };
  busy = true;
  render();
  const result = await window.runelayChooser.choose(request).catch(() => ({ error: text.failed }));
  if (!result?.error) return celebrate(result);
  busy = false;
  render();
  showError(serverError(result.error));
};

local.addEventListener("click", () => select("local"));

toggle.addEventListener("click", () => select("remote"));

cloudToggle.addEventListener("click", () => select("cloud"));

proceed.addEventListener("click", submit);

form.addEventListener("submit", (event) => {
  event.preventDefault();
  submit();
});

input.addEventListener("input", () => {
  clearErrors();
  render();
});

cloudForm.addEventListener("submit", (event) => {
  event.preventDefault();
  submit();
});

slugInput.addEventListener("input", () => {
  clearErrors();
  render();
});

cancel.addEventListener("click", () => {
  if (!busy) window.runelayChooser.cancel();
});

document.addEventListener("keydown", (event) => {
  if (event.key === "Escape" && canCancel && !busy) window.runelayChooser.cancel();
});

const iconTiles = { local: local.querySelector(".icon-tile"), remote: toggle.querySelector(".icon-tile") };

const addServerCard = (server) => {
  const key = `${SERVER_PREFIX}${server.id}`;
  const card = local.cloneNode(true);
  card.removeAttribute("id");
  card.hidden = false;
  card.querySelector(".icon-tile").replaceWith(iconTiles[server.kind === "local" ? "local" : "remote"].cloneNode(true));
  const [name, detail] = card.querySelectorAll(".copy > *");
  name.removeAttribute("data-i18n");
  detail.removeAttribute("data-i18n");
  name.textContent = server.kind === "local" ? text.localName : server.name;
  detail.textContent = server.kind === "local" ? text.localDescription : server.host;
  card.addEventListener("click", () => select(key));
  cloudCard.before(card);
  serverCards.set(key, { card, server });
};

const applyContext = (context) => {
  const mode = context?.mode;
  if (mode === "add" || mode === "switch") {
    title.textContent = mode === "add" ? text.addTitle : text.switchTitle;
    subtitle.textContent = mode === "add" ? text.addSubtitle : text.switchSubtitle;
  }
  local.hidden = context?.options?.local === false;
  canCancel = context?.options?.cancel === true;
  cancel.hidden = !canCancel;
  for (const server of context?.servers ?? []) addServerCard(server);
};

window.runelayChooser
  .context()
  .catch(() => null)
  .then((context) => {
    applyContext(context);
    render();
    requestAnimationFrame(() => requestAnimationFrame(() => document.body.classList.add("ready")));
    if (context?.focus === "cloud" || context?.focus === "remote") select(context.focus);
  });
