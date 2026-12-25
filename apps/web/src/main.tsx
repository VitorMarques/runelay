import { QueryClientProvider } from "@tanstack/react-query";
import { createRouter, RouterProvider } from "@tanstack/react-router";
import { LazyMotion, MotionConfig } from "motion/react";
import { StrictMode } from "react";
import { createRoot } from "react-dom/client";
import { loadDictionary } from "@/lib/i18n/dictionary";
import { getLocale } from "@/lib/i18n/locale";
import { translate } from "@/lib/i18n/translate";
import { listenOAuthTabs } from "@/lib/oauth-tab";
import { queryClient } from "@/lib/query-client";
import { startSound } from "@/lib/sound";
import { toast } from "@/lib/toast";
import { meQuery } from "@/modules/auth/api/session.api";
import { watchActiveOrganization } from "@/modules/organizations/utils/watch-active-organization";
import { routeTree } from "@/routeTree.gen";
import "slot-text/style.css";
import "@/styles.css";

const motionFeatures = () => import("@/lib/motion-features").then((module) => module.default);

const router = createRouter({
  routeTree,
  context: { queryClient },
  defaultPreload: "intent",
  defaultPreloadStaleTime: 0,
});

declare module "@tanstack/react-router" {
  interface Register {
    router: typeof router;
  }
}

startSound();
watchActiveOrganization(queryClient, async (me) => {
  if (router.state.matches.some(({ routeId }) => routeId === "/_app")) await router.navigate({ to: "/overview" });
  await queryClient.resetQueries({ predicate: (query) => query.queryKey[0] !== "me" });
  await router.invalidate();
  toast(translate("organizations.switcher.switched", { name: me.organization.name }));
});
listenOAuthTabs(({ name, error }) =>
  router.navigate({ to: "/connectors/$name", params: { name }, search: { oauth_error: error } }),
);

if (window.runelayDesktop?.platform === "darwin") document.documentElement.dataset.macWindow = "";

const root = document.getElementById("root");
if (root) {
  void queryClient.prefetchQuery(meQuery);
  await loadDictionary(getLocale());
  createRoot(root).render(
    <StrictMode>
      <QueryClientProvider client={queryClient}>
        <LazyMotion features={motionFeatures}>
          <MotionConfig reducedMotion="user">
            <RouterProvider router={router} />
          </MotionConfig>
        </LazyMotion>
      </QueryClientProvider>
    </StrictMode>,
  );
}
