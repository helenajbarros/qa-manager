import { defineConfig } from "vite";
import react from "@vitejs/plugin-react";

export default defineConfig({
  plugins: [react()],
  // .tsx/.ts antes de .js: se sobrar um .js compilado de uma versão antiga na pasta, ele nunca vence o código-fonte
  resolve: { extensions: [".tsx", ".ts", ".jsx", ".mjs", ".js", ".json"] },
  server: { port: 5173 },
});
