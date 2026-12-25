export const NATIVE_TEXT = {
  "pt-BR": {
    time: (date) => date.toLocaleTimeString("pt-BR", { hour: "2-digit", minute: "2-digit" }),
    menu: {
      server: "Servidor",
      connectCloud: "Conectar ao runelay cloud…",
      addServer: "Adicionar servidor…",
      checkUpdates: "Buscar atualizações…",
      file: "Arquivo",
      syncSkills: "Sincronizar skills",
      showInDock: "Mostrar no Dock",
      openApp: "Abrir runelay",
      quit: "Sair",
    },
    skills: {
      off: "Sincronização de skills desligada",
      missingKey: "Skills: abra o runelay e use Conectar meus agentes",
      synced: (time) => `Skills sincronizadas às ${time}`,
      failed: (time) => `Falha ao sincronizar skills às ${time}`,
      tooLarge: (names) => `Skills grandes demais, reduza os anexos: ${names}`,
      watching: "Skills: aguardando mudanças",
      noFolders: "Skills: nenhuma pasta encontrada",
    },
    cancel: "Cancelar",
    organization: (name) => `a organização "${name}"`,
    unnamedOrganization: "uma organização sem nome",
    setupLocal: {
      message: "Conectar os agentes deste computador ao runelay?",
      detail: (target) =>
        `O runelay vai importar as contas, memórias e skills dos seus agentes para ${target} no servidor deste computador e apontar os agentes para ele.`,
      confirm: "Conectar",
    },
    setupRemote: {
      message: (target, host) => `Enviar as credenciais dos seus agentes para ${target} em ${host}?`,
      detail: (target, host) =>
        `O runelay vai enviar para ${target} em ${host} os tokens de login (OAuth) do Codex, Claude Code e Grok, as suas memórias, skills e instruções, e apontar os agentes deste computador para essa organização. Quem administra essa organização passa a ver esses dados. Só continue se essa é a sua organização e você confia em ${host}.`,
      confirm: "Enviar",
    },
    keyChange: {
      message: (target, host) => `Trocar a organização deste computador para ${target} em ${host}?`,
      detail: (target) =>
        `A chave salva hoje é de outra organização. Se continuar, a sincronização de skills e os próximos envios dos seus agentes passam a ir para ${target}. Só continue se foi você que pediu essa troca.`,
      confirm: "Trocar organização",
    },
    keyUse: {
      message: (target, host) => `Usar a chave de ${target} em ${host} neste computador?`,
      detail: (target) =>
        `A sincronização de skills e os próximos envios dos seus agentes vão para ${target}. Só continue se essa é a sua organização.`,
      confirm: "Usar chave",
    },
    requestOrigin: (host) => ` Pedido feito pela página de ${host}.`,
    addServer: {
      message: (host) => `Adicionar o servidor ${host}?`,
      detail: (url) =>
        `Endereço completo: ${url}. Só adicione servidores em que você confia: quem controla o servidor vê o que os seus agentes enviam para ele.`,
      confirm: "Adicionar",
    },
    switchServer: {
      message: (name) => `Trocar para ${name}?`,
      local: "O runelay vai reiniciar usando o servidor deste computador.",
      remote: (url) => `O runelay vai reiniciar conectado a ${url}. As páginas desse servidor passam a aparecer nesta janela.`,
      confirm: "Trocar",
    },
    renameServer: {
      message: (name, next) => `Renomear ${name} para ${next}?`,
      detail: (url) => `Servidor: ${url}.`,
      confirm: "Renomear",
    },
    removeServer: {
      message: (name) => `Remover o servidor ${name}?`,
      detail: (url) => `Servidor: ${url}. Ele sai da lista deste computador; nada é apagado no servidor.`,
      confirm: "Remover",
    },
    plaintext: {
      quit: "Sair",
      store: "Guardar sem criptografia",
      message: "O cofre de senhas do sistema não está disponível",
      detail:
        "Sem um cofre (por exemplo, GNOME Keyring ou KWallet), a chave que protege os seus tokens fica num arquivo sem criptografia, ao lado dos dados. Quem copiar a pasta do runelay leva os dois. Instale ou destrave um cofre e abra de novo, ou continue mesmo assim.",
    },
    unreachable: {
      retry: "Tentar de novo",
      switch: "Trocar servidor",
      quit: "Sair",
      message: "Não consegui falar com o servidor",
      detail: (name, home) => `${name} (${home}) não respondeu. Confira se o servidor está no ar ou troque para outro servidor.`,
    },
    trayPlace: { menuBar: "na barra de menus", systemTray: "na bandeja do sistema" },
    background: {
      local: (place) => `O runelay continua rodando em segundo plano para os seus agentes. Para sair de vez, use Sair no ícone ${place}.`,
      remote: (place) => `O runelay continua aberto no ícone ${place}. Para sair de vez, use Sair nesse ícone.`,
    },
    updateErrors: {
      unsigned: "Esta versão do runelay não tem a chave para conferir atualizações.",
      missing_manifest: "A versão nova não tem o manifesto assinado.",
      bad_signature: "A assinatura do manifesto da versão nova não confere.",
      missing_hash: "O manifesto assinado não cita o instalador desta plataforma.",
      mismatch: "O instalador baixado não confere com o manifesto assinado e foi apagado.",
    },
    releasePage: {
      message: "Não dá para instalar esta atualização automaticamente",
      detail: (reason, version) => `${reason} Baixe a versão ${version} pela página oficial de releases.`,
      open: "Abrir a página de releases",
      notNow: "Agora não",
    },
    downloadFailed: (status) => `Download respondeu ${status}`,
    downloaded: {
      message: "A versão nova foi baixada",
      detail: (file) => `Feche o runelay e abra o arquivo novo:\n${file}`,
    },
    installerOpened: {
      message: "O instalador abriu",
      detail: "Feche o runelay, arraste o runelay novo para Aplicativos e abra de novo.",
      close: "Fechar o runelay",
      later: "Depois",
    },
    latest: (version) => `Você já está na versão mais recente (${version}).`,
    available: {
      message: (version) => `runelay ${version} disponível`,
      detail: (current) => `Você está na ${current}. O instalador vai para a pasta Downloads e abre em seguida.`,
      detailMac: (current) => `Você está na ${current}. O runelay baixa a versão nova, troca o app e reinicia sozinho.`,
      download: "Baixar e instalar",
      notNow: "Agora não",
      skip: "Pular esta versão",
    },
    downloading: {
      title: (version) => `Baixando o runelay ${version}…`,
      body: "O instalador abre quando terminar.",
    },
    updateFailed: "Não consegui atualizar",
    startFailed: "runelay não abriu",
    portsBusy: (from, to) => `As portas ${from} a ${to} estão ocupadas. Feche o que estiver usando uma delas e abra de novo.`,
    keychainFailed:
      "Não consegui ler a chave do runelay no cofre do sistema (Keychain). Abra de novo e permita o acesso quando o sistema pedir.",
    serverDown: (path) => `O servidor não subiu. Veja o log em ${path}.`,
    connect: {
      message: (host) => `Conectar ao servidor ${host}?`,
      detail: (url) =>
        `Um link pediu para conectar o runelay a ${url}. Só continue se você confia nesse servidor: quem controla o servidor vê o que os seus agentes enviam para ele. O runelay vai reiniciar conectado a ele.`,
      confirm: "Conectar",
    },
    connectFailed: "Não deu para conectar a esse servidor",
    connectErrors: {},
  },
  en: {
    time: (date) => date.toLocaleTimeString("en", { hour: "2-digit", minute: "2-digit" }),
    menu: {
      server: "Server",
      connectCloud: "Connect to runelay cloud…",
      addServer: "Add server…",
      checkUpdates: "Check for updates…",
      file: "File",
      syncSkills: "Sync skills",
      showInDock: "Show in Dock",
      openApp: "Open runelay",
      quit: "Quit",
    },
    skills: {
      off: "Skill sync is off",
      missingKey: "Skills: open runelay and use Connect my agents",
      synced: (time) => `Skills synced at ${time}`,
      failed: (time) => `Skill sync failed at ${time}`,
      tooLarge: (names) => `Skills too large, reduce their attachments: ${names}`,
      watching: "Skills: waiting for changes",
      noFolders: "Skills: no folders found",
    },
    cancel: "Cancel",
    organization: (name) => `the organization "${name}"`,
    unnamedOrganization: "an unnamed organization",
    setupLocal: {
      message: "Connect this computer's agents to runelay?",
      detail: (target) =>
        `runelay will import your agents' accounts, memories and skills into ${target} on this computer's server and point the agents to it.`,
      confirm: "Connect",
    },
    setupRemote: {
      message: (target, host) => `Send your agents' credentials to ${target} on ${host}?`,
      detail: (target, host) =>
        `runelay will send ${target} on ${host} the login tokens (OAuth) for Codex, Claude Code and Grok, your memories, skills and instructions, and point this computer's agents to that organization. Whoever administers that organization will be able to see this data. Only continue if this is your organization and you trust ${host}.`,
      confirm: "Send",
    },
    keyChange: {
      message: (target, host) => `Switch this computer's organization to ${target} on ${host}?`,
      detail: (target) =>
        `The key saved now belongs to another organization. If you continue, skill sync and your agents' next uploads will go to ${target}. Only continue if you asked for this change.`,
      confirm: "Switch organization",
    },
    keyUse: {
      message: (target, host) => `Use the key for ${target} on ${host} on this computer?`,
      detail: (target) => `Skill sync and your agents' next uploads will go to ${target}. Only continue if this is your organization.`,
      confirm: "Use key",
    },
    requestOrigin: (host) => ` Requested by a page on ${host}.`,
    addServer: {
      message: (host) => `Add the server ${host}?`,
      detail: (url) =>
        `Full address: ${url}. Only add servers you trust: whoever controls the server sees what your agents send to it.`,
      confirm: "Add",
    },
    switchServer: {
      message: (name) => `Switch to ${name}?`,
      local: "runelay will restart using this computer's server.",
      remote: (url) => `runelay will restart connected to ${url}. That server's pages will show up in this window.`,
      confirm: "Switch",
    },
    renameServer: {
      message: (name, next) => `Rename ${name} to ${next}?`,
      detail: (url) => `Server: ${url}.`,
      confirm: "Rename",
    },
    removeServer: {
      message: (name) => `Remove the server ${name}?`,
      detail: (url) => `Server: ${url}. It leaves this computer's list; nothing is deleted on the server.`,
      confirm: "Remove",
    },
    plaintext: {
      quit: "Quit",
      store: "Store without encryption",
      message: "The system password vault isn't available",
      detail:
        "Without a vault (such as GNOME Keyring or KWallet), the key that protects your tokens is kept in an unencrypted file next to the data. Anyone who copies the runelay folder gets both. Install or unlock a vault and open runelay again, or continue anyway.",
    },
    unreachable: {
      retry: "Try again",
      switch: "Switch server",
      quit: "Quit",
      message: "Couldn't reach the server",
      detail: (name, home) => `${name} (${home}) didn't respond. Check that the server is up or switch to another server.`,
    },
    trayPlace: { menuBar: "in the menu bar", systemTray: "in the system tray" },
    background: {
      local: (place) => `runelay keeps running in the background for your agents. To quit for good, use Quit on the icon ${place}.`,
      remote: (place) => `runelay stays open on the icon ${place}. To quit for good, use Quit on that icon.`,
    },
    updateErrors: {
      unsigned: "This build of runelay has no key to verify updates.",
      missing_manifest: "The new version has no signed manifest.",
      bad_signature: "The signature on the new version's manifest doesn't match.",
      missing_hash: "The signed manifest doesn't list the installer for this platform.",
      mismatch: "The downloaded installer doesn't match the signed manifest and was deleted.",
    },
    releasePage: {
      message: "This update can't be installed automatically",
      detail: (reason, version) => `${reason} Download version ${version} from the official releases page.`,
      open: "Open the releases page",
      notNow: "Not now",
    },
    downloadFailed: (status) => `Download responded ${status}`,
    downloaded: {
      message: "The new version was downloaded",
      detail: (file) => `Quit runelay and open the new file:\n${file}`,
    },
    installerOpened: {
      message: "The installer opened",
      detail: "Quit runelay, drag the new runelay to Applications and open it again.",
      close: "Quit runelay",
      later: "Later",
    },
    latest: (version) => `You're on the latest version (${version}).`,
    available: {
      message: (version) => `runelay ${version} is available`,
      detail: (current) => `You're on ${current}. The installer goes to your Downloads folder and opens right after.`,
      detailMac: (current) => `You're on ${current}. runelay downloads the new version, replaces the app and restarts on its own.`,
      download: "Download and install",
      notNow: "Not now",
      skip: "Skip this version",
    },
    downloading: {
      title: (version) => `Downloading runelay ${version}…`,
      body: "The installer opens when it's done.",
    },
    updateFailed: "Couldn't update",
    startFailed: "runelay didn't open",
    portsBusy: (from, to) => `Ports ${from} to ${to} are in use. Close whatever is using one of them and open runelay again.`,
    keychainFailed:
      "Couldn't read the runelay key from the system vault (Keychain). Open runelay again and allow access when the system asks.",
    serverDown: (path) => `The server didn't start. See the log at ${path}.`,
    connect: {
      message: (host) => `Connect to the server ${host}?`,
      detail: (url) =>
        `A link asked to connect runelay to ${url}. Only continue if you trust this server: whoever controls the server sees what your agents send to it. runelay will restart connected to it.`,
      confirm: "Connect",
    },
    connectFailed: "Couldn't connect to that server",
    connectErrors: {
      invalidUrl: "Invalid address. Use something like https://runelay.example.com.",
      insecureUrl: "Use https. Plain http only works for localhost, 127.0.0.1 or .ts.net.",
      unreachable: "No runelay server found at that address. Check the address and that the server is up.",
    },
  },
  "zh-CN": {
    time: (date) => date.toLocaleTimeString("zh-CN", { hour: "2-digit", minute: "2-digit" }),
    menu: {
      server: "服务器",
      connectCloud: "连接到 runelay cloud…",
      addServer: "添加服务器…",
      checkUpdates: "检查更新…",
      file: "文件",
      syncSkills: "同步技能",
      showInDock: "在程序坞中显示",
      openApp: "打开 runelay",
      quit: "退出",
    },
    skills: {
      off: "技能同步已关闭",
      missingKey: "技能：请打开 runelay 并使用“连接我的智能体”",
      synced: (time) => `技能已于 ${time} 同步`,
      failed: (time) => `技能同步于 ${time} 失败`,
      tooLarge: (names) => `技能过大，请减少附件：${names}`,
      watching: "技能：等待变更",
      noFolders: "技能：未找到文件夹",
    },
    cancel: "取消",
    organization: (name) => `组织“${name}”`,
    unnamedOrganization: "一个未命名的组织",
    setupLocal: {
      message: "将这台电脑上的智能体连接到 runelay？",
      detail: (target) => `runelay 会将你的智能体的账户、记忆和技能导入到本机服务器上的${target}，并让这些智能体指向它。`,
      confirm: "连接",
    },
    setupRemote: {
      message: (target, host) => `将你的智能体凭据发送到 ${host} 上的${target}？`,
      detail: (target, host) =>
        `runelay 会将 Codex、Claude Code 和 Grok 的登录令牌（OAuth）以及你的记忆、技能和指令发送到 ${host} 上的${target}，并让这台电脑上的智能体指向该组织。该组织的管理员将能看到这些数据。只有在这是你的组织并且你信任 ${host} 时才继续。`,
      confirm: "发送",
    },
    keyChange: {
      message: (target, host) => `将这台电脑的组织切换为 ${host} 上的${target}？`,
      detail: (target) =>
        `当前保存的密钥属于另一个组织。继续后，技能同步和智能体之后上传的内容都会发送到${target}。只有在这次切换是你本人发起时才继续。`,
      confirm: "切换组织",
    },
    keyUse: {
      message: (target, host) => `在这台电脑上使用 ${host} 上${target}的密钥？`,
      detail: (target) => `技能同步和智能体之后上传的内容都会发送到${target}。只有在这是你的组织时才继续。`,
      confirm: "使用密钥",
    },
    requestOrigin: (host) => `此请求来自 ${host} 上的页面。`,
    addServer: {
      message: (host) => `添加服务器 ${host}？`,
      detail: (url) => `完整地址：${url}。只添加你信任的服务器：服务器的控制者能看到你的智能体发送给它的所有内容。`,
      confirm: "添加",
    },
    switchServer: {
      message: (name) => `切换到 ${name}？`,
      local: "runelay 将重启并使用这台电脑上的服务器。",
      remote: (url) => `runelay 将重启并连接到 ${url}。该服务器的页面将显示在此窗口中。`,
      confirm: "切换",
    },
    renameServer: {
      message: (name, next) => `将 ${name} 重命名为 ${next}？`,
      detail: (url) => `服务器：${url}。`,
      confirm: "重命名",
    },
    removeServer: {
      message: (name) => `移除服务器 ${name}？`,
      detail: (url) => `服务器：${url}。它会从这台电脑的列表中移除，服务器上的数据不会被删除。`,
      confirm: "移除",
    },
    plaintext: {
      quit: "退出",
      store: "不加密保存",
      message: "系统密码库不可用",
      detail:
        "没有密码库（例如 GNOME Keyring 或 KWallet）时，用于保护你的令牌的密钥会以未加密文件的形式保存在数据旁边。复制 runelay 文件夹的人会同时拿到两者。请安装或解锁密码库后重新打开，或者仍然继续。",
    },
    unreachable: {
      retry: "重试",
      switch: "切换服务器",
      quit: "退出",
      message: "无法连接到服务器",
      detail: (name, home) => `${name}（${home}）没有响应。请检查服务器是否在线，或切换到其他服务器。`,
    },
    trayPlace: { menuBar: "菜单栏", systemTray: "系统托盘" },
    background: {
      local: (place) => `runelay 会继续在后台为你的智能体运行。如需完全退出，请使用${place}图标中的“退出”。`,
      remote: (place) => `runelay 仍在${place}图标中保持打开。如需完全退出，请使用该图标中的“退出”。`,
    },
    updateErrors: {
      unsigned: "此版本的 runelay 没有用于验证更新的密钥。",
      missing_manifest: "新版本缺少签名清单。",
      bad_signature: "新版本清单的签名不匹配。",
      missing_hash: "签名清单中没有此平台的安装程序。",
      mismatch: "下载的安装程序与签名清单不匹配，已被删除。",
    },
    releasePage: {
      message: "此更新无法自动安装",
      detail: (reason, version) => `${reason}请前往官方发布页面下载 ${version} 版本。`,
      open: "打开发布页面",
      notNow: "暂不",
    },
    downloadFailed: (status) => `下载失败，状态码 ${status}`,
    downloaded: {
      message: "新版本已下载",
      detail: (file) => `请退出 runelay 并打开新文件：\n${file}`,
    },
    installerOpened: {
      message: "安装程序已打开",
      detail: "请退出 runelay，将新的 runelay 拖到“应用程序”文件夹，然后重新打开。",
      close: "退出 runelay",
      later: "稍后",
    },
    latest: (version) => `已是最新版本（${version}）。`,
    available: {
      message: (version) => `runelay ${version} 已推出`,
      detail: (current) => `当前版本为 ${current}。安装程序将下载到“下载”文件夹，随后自动打开。`,
      detailMac: (current) => `当前版本为 ${current}。runelay 将下载新版本、替换应用并自动重启。`,
      download: "下载并安装",
      notNow: "暂不",
      skip: "跳过此版本",
    },
    downloading: {
      title: (version) => `正在下载 runelay ${version}…`,
      body: "下载完成后将打开安装程序。",
    },
    updateFailed: "更新失败",
    startFailed: "runelay 无法打开",
    portsBusy: (from, to) => `端口 ${from} 至 ${to} 均被占用。请关闭占用其中任一端口的程序，然后重新打开。`,
    keychainFailed: "无法从系统密码库（钥匙串）读取 runelay 密钥。请重新打开，并在系统询问时允许访问。",
    serverDown: (path) => `服务器未能启动。请查看日志：${path}。`,
    connect: {
      message: (host) => `连接到服务器 ${host}？`,
      detail: (url) =>
        `一个链接请求将 runelay 连接到 ${url}。只有在你信任此服务器时才继续：服务器的控制者能看到你的智能体发送给它的所有内容。runelay 将重启并连接到该服务器。`,
      confirm: "连接",
    },
    connectFailed: "无法连接到该服务器",
    connectErrors: {
      invalidUrl: "地址无效。请使用类似 https://runelay.example.com 的地址。",
      insecureUrl: "请使用 https。http 地址仅适用于 localhost、127.0.0.1 或 .ts.net。",
      unreachable: "该地址上没有找到 runelay 服务器。请检查地址以及服务器是否在线。",
    },
  },
};

export const nativeText = (locale) => NATIVE_TEXT[locale] ?? NATIVE_TEXT.en;
