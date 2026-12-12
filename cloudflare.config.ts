/// <reference types="node" />
// The specimen at https://prelum.dustinedwards.info: an assets Worker serving specimen/dist, which `npm run specimen` builds
// (wrangler.config.ts names that folder). Deploy with `npm run deploy:specimen`.
// No account id here: cf takes it from the login or from CLOUDFLARE_ACCOUNT_ID.
// The custom domain below is created by the first deploy; adding it is Dustin's step (conventions 1.7).
import { bindings, defineConfig } from "cf/config";

export default defineConfig({
  worker: {
    name: "prelum",
    compatibilityDate: "2026-09-28",
    compatibilityFlags: ["enable_request_signal"],
    entrypoint: "./specimen/worker.mjs",
    workersDev: false,
    previewUrls: false,
    // Workers Logs keep the Worker's own lines, which are the violation reports. Invocation logs (one per request) stay off.
    observability: { logs: { enabled: true, invocationLogs: false } },
    assets: {
      notFoundHandling: "404-page",
      // The Worker (specimen/worker.mjs) answers every page; the static folders go straight to the asset server.
      runWorkerFirst: ["/*", "!/fonts/*", "!/katex/*", "!/images/*", "!/diagrams/*"],
    },
    domains: ["prelum.dustinedwards.info"],
    env: {
      // The deployed commit for /health's `sha`: the deploy job's build reads GITHUB_SHA. Empty for a local build.
      DEPLOY_SHA: bindings.text<string>(process.env.GITHUB_SHA ?? ""),
      // At most 60 violation reports a minute from one address reach the log; the rest still get 204.
      // namespace is this site's own: sites sharing one share counters.
      CSP_REPORT_RATE_LIMIT: bindings.rateLimit({
        namespace: "7701",
        simple: { limit: 60, period: 60 },
      }),
      ASSETS: bindings.assets(),
    },
  },
});
