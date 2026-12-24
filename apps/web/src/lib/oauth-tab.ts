import { translate } from "./i18n";
import { queryClient } from "./query-client";
import { toast } from "./toast";

interface OAuthDone {
  name: string;
  error?: string;
}

const channel = typeof BroadcastChannel === "undefined" ? null : new BroadcastChannel("runelay-oauth");

let startedHere = false;

export const listenOAuthTabs = (openConnector: (done: OAuthDone) => void) =>
  channel?.addEventListener("message", ({ data }: MessageEvent<OAuthDone>) => {
    queryClient.invalidateQueries();
    if (data.error) toast(`${data.name}: ${translate("sources.loginFailed", { error: data.error })}`, "error");
    else toast(translate("sources.toasts.connected", { name: data.name }));
    if (startedHere && window.location.pathname.startsWith("/connectors")) openConnector(data);
    startedHere = false;
  });

export const openPendingTab = () => {
  const tab = window.open("", "_blank");
  if (tab) tab.opener = null;
  return tab;
};

export const sendTab = (tab: Window | null, url: string | null) => {
  if (!url) {
    tab?.close();
    return false;
  }
  startedHere = true;
  if (tab) tab.location.href = url;
  else window.location.assign(url);
  return true;
};

export const finishOAuthTab = (done: OAuthDone) => {
  channel?.postMessage(done);
  window.close();
};
