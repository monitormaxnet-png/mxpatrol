import { defineConfig } from "vite";
import react from "@vitejs/plugin-react-swc";
import { fileURLToPath } from "node:url";
import { componentTagger } from "lovable-tagger";
import { VitePWA } from "vite-plugin-pwa";
import { createHash } from "node:crypto";
import { readFileSync, readdirSync, statSync } from "node:fs";
import { join } from "node:path";

function releaseVersion() {
  const hash = createHash("sha256");
  const add = (path: string) => {
    const normalized = path.replaceAll("\\", "/");
    if (normalized.startsWith("src/test/") || /\.test\.[jt]sx?$/.test(normalized)) return;
    if (statSync(path).isDirectory()) {
      for (const name of readdirSync(path).sort()) add(join(path, name));
      return;
    }
    hash.update(normalized);
    hash.update(readFileSync(path));
  };
  for (const path of ["src", "public", "index.html", "package-lock.json", "vite.config.ts"]) add(path);
  return hash.digest("hex").slice(0, 16);
}

export default defineConfig(({ mode }) => {
  const isCapacitorBuild = mode === "capacitor";
  const version = releaseVersion();

  return {
    server: {
      host: "::",
      port: 8080,
      hmr: {
        overlay: false,
      },
    },

    plugins: [
      react(),
      mode === "development" && componentTagger(),
      !isCapacitorBuild && {
        name: "mx-patrol-release-version",
        apply: "build" as const,
        transformIndexHtml: (html: string) => html.replace(
          "</head>",
          `<meta name="mx-patrol-version" content="${version}" /></head>`,
        ),
        generateBundle(this: { emitFile: (file: { type: "asset"; fileName: string; source: string }) => string }) {
          this.emitFile({ type: "asset", fileName: "app-version.json", source: JSON.stringify({ version }) });
        },
      },
      !isCapacitorBuild &&
        VitePWA({
          registerType: "autoUpdate",
          devOptions: { enabled: false },
          workbox: {
            maximumFileSizeToCacheInBytes: 5 * 1024 * 1024,
            navigateFallback: null,
            importScripts: ["sw-lifecycle.js"],
            globPatterns: ["**/*.{js,css,html,ico,png,svg,webp,woff2}"],
            runtimeCaching: [{
              urlPattern: ({ request, url }) => request.mode === "navigate" && url.origin === (globalThis as unknown as { location: { origin: string } }).location.origin && !url.pathname.startsWith("/~oauth"),
              handler: "NetworkFirst",
              options: {
                cacheName: "mxpatrol-pages",
                networkTimeoutSeconds: 4,
                cacheableResponse: { statuses: [200] },
                precacheFallback: { fallbackURL: "/index.html" },
                expiration: { maxEntries: 12, maxAgeSeconds: 7 * 24 * 60 * 60, purgeOnQuotaError: true },
              },
            }],
          },
          manifest: false,
        }),
    ].filter(Boolean),

    resolve: {
      alias: {
        "@": fileURLToPath(new URL("./src", import.meta.url)),
      },
      dedupe: ["react", "react-dom", "react/jsx-runtime", "react/jsx-dev-runtime"],
    },

    esbuild: {
      target: "es2017",
    },

    build: {
      target: "es2017",
      cssTarget: "chrome61",
      minify: isCapacitorBuild ? "esbuild" : false,
      rollupOptions: isCapacitorBuild
        ? {
            output: {
              inlineDynamicImports: true,
              manualChunks: undefined,
            },
          }
        : undefined,
    },
  };
});
