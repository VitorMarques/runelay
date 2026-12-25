import { fileURLToPath } from "node:url";
import tailwindcss from "@tailwindcss/vite";
import { tanstackRouter } from "@tanstack/router-plugin/vite";
import react from "@vitejs/plugin-react";
import { defineConfig } from "vite";

export default defineConfig({
  plugins: [tanstackRouter({ target: "react", autoCodeSplitting: true }), react(), tailwindcss()],
  build: {
    rolldownOptions: {
      output: {
        codeSplitting: {
          groups: [
            { name: "vendor", tags: ["$initial"], test: /node_modules/ },
            {
              name: "core",
              tags: ["$initial"],
              test: /^(?!.*(index\.html|src[\\/](main\.tsx|routes[\\/]|routeTree)))/,
            },
            { name: "routes", tags: ["$initial"], test: /src[\\/](routes[\\/]|routeTree)/ },
            { name: "ui-vendor", minShareCount: 3, test: /node_modules/ },
            { name: "shared", minShareCount: 3 },
          ],
        },
      },
    },
  },
  resolve: { alias: { "@": fileURLToPath(new URL("./src", import.meta.url)) } },
  server: {
    port: 5173,
    proxy: Object.fromEntries(
      ["/v1", "/health"].map((path) => [
        path,
        { target: process.env.RUNELAY_API_URL ?? "http://localhost:4312", changeOrigin: false },
      ]),
    ),
  },
});
