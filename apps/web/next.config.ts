import type { NextConfig } from "next";

const nextConfig: NextConfig = {
  output: "standalone",
  reactCompiler: false,
  transpilePackages: ["@restai/ui", "@restai/validators", "@restai/types", "@restai/config"],
};

export default nextConfig;

// Habilita el contexto de Cloudflare (bindings, env) SOLO en `next dev`.
// En `next build` (p.ej. dentro de Docker sobre Alpine) no existe binario
// workerd para musl y el build entero revienta.
if (process.env.NEXT_PHASE === "phase-development-server") {
  void import("@opennextjs/cloudflare").then((m) =>
    m.initOpenNextCloudflareForDev(),
  );
}
