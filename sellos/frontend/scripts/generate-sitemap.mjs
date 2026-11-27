// Genera public/sitemap.xml a partir de backend/products.json.
// Se ejecuta automáticamente antes de `npm run build` (script "prebuild").
import { readFileSync, writeFileSync } from "node:fs";
import { fileURLToPath } from "node:url";

const BASE = "https://www.sellospro.com.ar";
const products = JSON.parse(
  readFileSync(
    fileURLToPath(new URL("../../backend/products.json", import.meta.url)),
    "utf-8"
  )
);
const today = new Date().toISOString().slice(0, 10);

const pages = [
  { path: "/", changefreq: "daily", priority: "1.0" },
  { path: "/catalog", changefreq: "daily", priority: "0.9" },
  { path: "/nosotros", changefreq: "monthly", priority: "0.7" },
  { path: "/contacto", changefreq: "monthly", priority: "0.7" },
  ...products.map((p) => ({
    path: `/product/${p.id}`,
    changefreq: "weekly",
    priority: "0.8",
  })),
];

const xml = `<?xml version="1.0" encoding="UTF-8"?>
<urlset xmlns="http://www.sitemaps.org/schemas/sitemap/0.9">
${pages
  .map(
    (u) => `  <url>
    <loc>${BASE}${u.path}</loc>
    <lastmod>${today}</lastmod>
    <changefreq>${u.changefreq}</changefreq>
    <priority>${u.priority}</priority>
  </url>`
  )
  .join("\n")}
</urlset>
`;

writeFileSync(
  fileURLToPath(new URL("../public/sitemap.xml", import.meta.url)),
  xml
);
console.log(`sitemap.xml generado: ${pages.length} URLs`);
