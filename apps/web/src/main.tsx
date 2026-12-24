import { QueryClientProvider } from "@tanstack/react-query";
import { createRouter, RouterProvider } from "@tanstack/react-router";
import { LazyMotion, MotionConfig } from "motion/react";
import { StrictMode } from "react";
import { createRoot } from "react-dom/client";
import { loadDictionary } from "@/lib/i18n/dictionary";
import { getLocale } from "@/lib/i18n/locale";
import { listenOAuthTabs } from "@/lib/oauth-tab";
import { queryClient } from "@/lib/query-client";
import { startSound } from "@/lib/sound";
import { meQuery } from "@/modules/auth/api/session.api";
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
