// Builds the static /blog/<slug>.html article pages from the full Markdown articles in blogs/*.md.
//
//   node scripts/generate-blog-pages.mjs
//
// Metadata (title, description, dates, category) comes from BLOG_SEO_DATA in src/seo-config.js.
// Output uses the shared site header/footer/CSS (scripts/lib/layout.mjs, public/css/site.css), so the
// full article text is in the served HTML and crawlers do not need to run JavaScript.
import { readFileSync, writeFileSync, readdirSync } from "node:fs";
import { dirname, join } from "node:path";
import { fileURLToPath } from "node:url";
import { SITE, esc, pageShell } from "./lib/layout.mjs";
import { BLOG_SEO_DATA } from "../src/seo-config.js";

const ROOT = join(dirname(fileURLToPath(import.meta.url)), "..");
const YEAR = new Date().getFullYear();

// ---- minimal Markdown -> HTML (headings, paragraphs, lists, tables, code, hr, bold/italic/code/links) ----
const inline = (s) =>
  esc(s)
    .replace(/`([^`]+)`/g, "<code>$1</code>")
    .replace(/\*\*([^*]+)\*\*/g, "<strong>$1</strong>")
    .replace(/(^|[^*])\*([^*\s][^*]*)\*/g, "$1<em>$2</em>")
    .replace(/\[([^\]]+)\]\(([^)\s]+)\)/g, (_, t, h) => `<a href="${h}">${t}</a>`);

function mdToHtml(md) {
  const lines = md.replace(/\r/g, "").split("\n");
  const out = [];
  let i = 0;
  const isBlockStart = (l) => /^(#{1,6} |\s*[-*] |\s*\d+\. |\|.*\||```|---+\s*$)/.test(l);

  while (i < lines.length) {
    const line = lines[i];
    if (!line.trim()) { i++; continue; }

    if (line.startsWith("```")) {
      const buf = [];
      i++;
      while (i < lines.length && !lines[i].startsWith("```")) buf.push(lines[i++]);
      i++;
      out.push(`<pre><code>${esc(buf.join("\n"))}</code></pre>`);
      continue;
    }
    const h = line.match(/^(#{1,6}) (.*)$/);
    if (h) {
      const level = Math.min(h[1].length, 3);
      out.push(`<h${level}>${inline(h[2])}</h${level}>`);
      i++;
      continue;
    }
    if (/^---+\s*$/.test(line)) { out.push("<hr>"); i++; continue; }

    if (/^\|.*\|\s*$/.test(line) && /^\|[\s:|-]+\|\s*$/.test(lines[i + 1] || "")) {
      const cells = (l) => l.trim().replace(/^\||\|$/g, "").split("|").map((c) => c.trim());
      const head = cells(line);
      i += 2;
      const rows = [];
      while (i < lines.length && /^\|.*\|\s*$/.test(lines[i])) rows.push(cells(lines[i++]));
      out.push(
        `<div class="table-scroll"><table><thead><tr>${head.map((c) => `<th>${inline(c)}</th>`).join("")}</tr></thead><tbody>${rows
          .map((r) => `<tr>${r.map((c) => `<td>${inline(c)}</td>`).join("")}</tr>`)
          .join("")}</tbody></table></div>`,
      );
      continue;
    }

    const li = line.match(/^(\s*)([-*]|\d+\.) (.*)$/);
    if (li) {
      const ordered = /\d/.test(li[2]);
      const items = [];
      while (i < lines.length) {
        const m = lines[i].match(/^(\s*)([-*]|\d+\.) (.*)$/);
        if (m) { items.push(m[3]); i++; continue; }
        // indented continuation of the previous item
        if (/^\s{2,}\S/.test(lines[i]) && items.length) { items[items.length - 1] += " " + lines[i].trim(); i++; continue; }
        break;
      }
      const tag = ordered ? "ol" : "ul";
      out.push(`<${tag}>${items.map((t) => `<li>${inline(t)}</li>`).join("")}</${tag}>`);
      continue;
    }

    const para = [line];
    i++;
    while (i < lines.length && lines[i].trim() && !isBlockStart(lines[i])) para.push(lines[i++]);
    out.push(`<p>${inline(para.join(" "))}</p>`);
  }
  return out.join("\n");
}

const files = readdirSync(join(ROOT, "blogs")).filter((f) => f.endsWith(".md"));
let built = 0;

for (const slug of Object.keys(BLOG_SEO_DATA)) {
  const file = files.find((f) => f.replace(/^\d+-/, "").replace(/\.md$/, "") === slug);
  if (!file) { console.warn(`No Markdown source for ${slug}; skipped.`); continue; }
  const meta = BLOG_SEO_DATA[slug];
  let md = readFileSync(join(ROOT, "blogs", file), "utf8");
  const h1 = md.match(/^# (.*)$/m);
  const heading = h1 ? h1[1].trim() : meta.title;
  md = md.replace(/^# .*\n/, "");
  // A bold first paragraph is the standfirst.
  let lead = "";
  md = md.replace(/^\s*\*\*([^\n]+)\*\*\s*\n/, (_, t) => { lead = t; return ""; });

  const path = `/blog/${slug}`;
  const date = new Date(meta.datePublished + "T00:00:00Z").toLocaleDateString("en-GB", { day: "numeric", month: "long", year: "numeric", timeZone: "UTC" });
  const body = `    <nav class="crumbs" aria-label="Breadcrumb"><a href="/">Home</a> / <a href="/blog">Blog</a> / ${esc(meta.category)}</nav>
    <article>
    <h1>${esc(heading)}</h1>
    <p class="meta">Published ${esc(date)} · ${esc(meta.readTime)} · ${esc(meta.category)} · By ${esc(meta.author)}</p>
${lead ? `    <p class="lead">${inline(lead)}</p>\n` : ""}${mdToHtml(md)}
    <p style="margin-top:32px"><a class="cta" href="${slug === "json-xml-soap-formatter" ? "/tools/formatter" : "/command-center"}">${slug === "json-xml-soap-formatter" ? "Open the Formatter" : "Open the Command Center"} →</a></p>
    </article>`;

  const html = pageShell(
    {
      title: `${meta.title} | GeoSyncX`,
      description: meta.description,
      path,
      schema: [
        {
          "@context": "https://schema.org",
          "@type": "Article",
          headline: heading,
          description: meta.description,
          author: { "@type": "Organization", name: meta.author },
          publisher: { "@type": "Organization", name: "GeoSyncX", url: SITE },
          datePublished: meta.datePublished,
          dateModified: meta.dateModified,
          mainEntityOfPage: `${SITE}${path}`,
          image: meta.image,
        },
        {
          "@context": "https://schema.org",
          "@type": "BreadcrumbList",
          itemListElement: [
            { "@type": "ListItem", position: 1, name: "Home", item: `${SITE}/` },
            { "@type": "ListItem", position: 2, name: "Blog", item: `${SITE}/blog` },
            { "@type": "ListItem", position: 3, name: heading, item: `${SITE}${path}` },
          ],
        },
      ],
      body,
    },
    YEAR,
  ).replace('<meta property="og:type" content="website">', '<meta property="og:type" content="article">');

  writeFileSync(join(ROOT, "public", "blog", `${slug}.html`), html);
  built++;
}
console.log(`Generated ${built} blog article pages from blogs/*.md.`);
