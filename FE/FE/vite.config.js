import { defineConfig, loadEnv } from "vite";
import react from "@vitejs/plugin-react";

export default defineConfig(({ mode }) => {
  const env = loadEnv(mode, process.cwd(), "");
  const backendTarget = env.VITE_BACKEND_URL || "http://127.0.0.1:8000";
  const wsTarget = backendTarget.replace(/^http/, "ws");

  return {
    plugins: [react()],
    server: {
      port: 5173,
      host: true,
      open: true,
      proxy: {
        "/api": {
          target: backendTarget,
          changeOrigin: true,
        },
        "/health": {
          target: backendTarget,
          changeOrigin: true,
        },
        "/captures": {
          target: backendTarget,
          changeOrigin: true,
        },
        "/ws": {
          target: wsTarget,
          ws: true,
          changeOrigin: true,
          configure: (proxy) => {
            proxy.on("error", (err) => {
              if (err?.code === "ECONNABORTED" || err?.code === "ECONNRESET") return;
              console.warn("[vite ws proxy]", err?.message || err);
            });
            proxy.on("proxyReqWs", (_proxyReq, _req, socket) => {
              socket.on("error", (err) => {
                if (err?.code === "ECONNABORTED" || err?.code === "ECONNRESET") return;
                console.warn("[vite ws socket]", err?.message || err);
              });
            });
          },
        },
      },
    },
  };
});
