/**
 * Minimal Markdown → HTML for the Manual / Acerca de windows (no dependencies).
 * Supports: headings, paragraphs, **bold**, *italic*, `code`, ``` fences, links, images,
 * ordered/unordered lists, > quotes, --- rules, tables and line breaks (two trailing spaces).
 */

const escapeHtml = (s) =>
  String(s).replace(/&/g, "&amp;").replace(/</g, "&lt;").replace(/>/g, "&gt;").replace(/"/g, "&quot;");

function slugify(text) {
  return (
    String(text)
      .toLowerCase()
      .normalize("NFD")
      .replace(/[̀-ͯ]/g, "")
      .replace(/[^a-z0-9\s-]/g, "")
      .trim()
      .replace(/\s+/g, "-") || "seccion"
  );
}

function inline(text) {
  const codes = [];
  let out = escapeHtml(text).replace(/`([^`]+)`/g, (_m, code) => {
    codes.push(code);
    return `\u0000${codes.length - 1}\u0000`;
  });
  out = out
    .replace(/!\[([^\]]*)\]\(([^)\s]+)\)/g, (_m, alt, src) => (/^(https?:|data:image\/)/i.test(src) ? `<img alt="${alt}" src="${src}">` : alt))
    .replace(/\[([^\]]+)\]\(([^)\s]+)\)/g, (_m, label, href) =>
      /^(https?:|mailto:|#)/i.test(href) ? `<a href="${href}">${label}</a>` : label
    )
    .replace(/\*\*([^*]+)\*\*/g, "<strong>$1</strong>")
    .replace(/(^|[^*])\*([^*\s][^*]*)\*/g, "$1<em>$2</em>")
    .replace(/ {2}$/g, "<br>");
  return out.replace(/\u0000(\d+)\u0000/g, (_m, i) => `<code>${codes[Number(i)]}</code>`);
}

export function renderMarkdown(md) {
  const lines = String(md || "").replace(/\r\n?/g, "\n").split("\n");
  const html = [];
  const toc = [];
  let i = 0;
  const usedIds = new Set();

  const uniqueId = (text) => {
    let id = slugify(text);
    let n = 2;
    while (usedIds.has(id)) id = `${slugify(text)}-${n++}`;
    usedIds.add(id);
    return id;
  };

  while (i < lines.length) {
    const line = lines[i];

    if (/^```/.test(line)) {
      const buf = [];
      i++;
      while (i < lines.length && !/^```/.test(lines[i])) buf.push(lines[i++]);
      i++;
      html.push(`<pre><code>${escapeHtml(buf.join("\n"))}</code></pre>`);
      continue;
    }

    const heading = line.match(/^(#{1,6})\s+(.*)$/);
    if (heading) {
      const level = heading[1].length;
      const id = uniqueId(heading[2]);
      if (level <= 3) toc.push({ level, id, text: heading[2] });
      html.push(`<h${level} id="${id}">${inline(heading[2])}</h${level}>`);
      i++;
      continue;
    }

    if (/^\s*(-{3,}|\*{3,})\s*$/.test(line)) {
      html.push("<hr>");
      i++;
      continue;
    }

    if (/^\s*>/.test(line)) {
      const buf = [];
      while (i < lines.length && /^\s*>/.test(lines[i])) buf.push(lines[i++].replace(/^\s*>\s?/, ""));
      html.push(`<blockquote>${renderMarkdown(buf.join("\n")).html}</blockquote>`);
      continue;
    }

    if (/^\s*\|.*\|\s*$/.test(line) && i + 1 < lines.length && /^\s*\|?\s*:?-{3,}/.test(lines[i + 1])) {
      const cells = (l) => l.trim().replace(/^\||\|$/g, "").split("|").map((c) => inline(c.trim()));
      const head = cells(line);
      i += 2;
      const rows = [];
      while (i < lines.length && /^\s*\|.*\|\s*$/.test(lines[i])) rows.push(cells(lines[i++]));
      html.push(
        `<table><thead><tr>${head.map((c) => `<th>${c}</th>`).join("")}</tr></thead><tbody>${rows
          .map((r) => `<tr>${r.map((c) => `<td>${c}</td>`).join("")}</tr>`)
          .join("")}</tbody></table>`
      );
      continue;
    }

    const listMatch = line.match(/^\s*([-*+]|\d+[.)])\s+/);
    if (listMatch) {
      const ordered = /\d/.test(listMatch[1]);
      const items = [];
      while (i < lines.length && /^\s*([-*+]|\d+[.)])\s+/.test(lines[i])) {
        items.push(inline(lines[i].replace(/^\s*([-*+]|\d+[.)])\s+/, "")));
        i++;
        while (i < lines.length && /^\s{2,}\S/.test(lines[i]) && !/^\s*([-*+]|\d+[.)])\s+/.test(lines[i])) {
          items[items.length - 1] += ` ${inline(lines[i].trim())}`;
          i++;
        }
      }
      const tag = ordered ? "ol" : "ul";
      html.push(`<${tag}>${items.map((it) => `<li>${it}</li>`).join("")}</${tag}>`);
      continue;
    }

    if (!line.trim()) {
      i++;
      continue;
    }

    const buf = [];
    while (
      i < lines.length &&
      lines[i].trim() &&
      !/^(#{1,6}\s|```|\s*>|\s*([-*+]|\d+[.)])\s+|\s*\|.*\|\s*$)/.test(lines[i]) &&
      !/^\s*(-{3,}|\*{3,})\s*$/.test(lines[i])
    ) {
      buf.push(inline(lines[i++]));
    }
    html.push(`<p>${buf.join(" ").replace(/<br> /g, "<br>")}</p>`);
  }

  return { html: html.join("\n"), toc };
}

/** Full HTML document (light/dark aware) for a child BrowserWindow. */
export function renderMarkdownPage(md, { title = "", toc: withToc = false, compact = false } = {}) {
  const { html, toc } = renderMarkdown(md);
  const nav =
    withToc && toc.length > 2
      ? `<nav class="toc"><strong>Contenido</strong><ul>${toc
          .map((t) => `<li class="l${t.level}"><a href="#${t.id}">${escapeHtml(t.text)}</a></li>`)
          .join("")}</ul></nav>`
      : "";
  return `<!doctype html>
<html lang="es"><head><meta charset="utf-8">
<meta http-equiv="Content-Security-Policy" content="default-src 'none'; img-src https: data:; style-src 'unsafe-inline'">
<title>${escapeHtml(title)}</title>
<style>
:root{color-scheme:light dark;--fg:#212121;--muted:#616161;--bg:#fafafa;--card:#fff;--line:#e0e0e0;--accent:#3f51b5;--code:#f1f3f4}
@media (prefers-color-scheme:dark){:root{--fg:#eceff1;--muted:#b0bec5;--bg:#121212;--card:#1e1e1e;--line:#333;--accent:#8c9eff;--code:#2a2a2a}}
*{box-sizing:border-box}body{margin:0;font:15px/1.6 Roboto,"Segoe UI",system-ui,sans-serif;color:var(--fg);background:var(--bg)}
.wrap{display:flex;gap:2rem;max-width:${compact ? "38rem" : "60rem"};margin:0 auto;padding:${compact ? "1.5rem" : "2rem 1.5rem"}}
main{flex:1;min-width:0}.toc{position:sticky;top:1rem;align-self:flex-start;width:14rem;font-size:13px;padding:1rem;background:var(--card);border:1px solid var(--line);border-radius:4px}
.toc ul{list-style:none;padding:0;margin:.5rem 0 0}.toc li{margin:.25rem 0}.toc .l2{padding-left:.75rem}.toc .l3{padding-left:1.5rem}
h1{font-weight:400;font-size:1.9rem;margin:.2em 0 .6em}h2{font-weight:500;font-size:1.35rem;margin:1.6em 0 .5em;padding-bottom:.3em;border-bottom:1px solid var(--line)}h3{font-size:1.1rem;margin:1.3em 0 .4em}
a{color:var(--accent)}p,li{color:var(--fg)}code{background:var(--code);padding:.1em .35em;border-radius:3px;font-size:.9em}
pre{background:var(--code);padding:1rem;border-radius:4px;overflow:auto}pre code{background:none;padding:0}
blockquote{margin:1em 0;padding:.5em 1em;border-left:4px solid var(--accent);background:var(--card);color:var(--muted)}
table{border-collapse:collapse;width:100%;margin:1em 0;font-size:14px}th,td{border:1px solid var(--line);padding:.45em .7em;text-align:left}th{background:var(--card)}
hr{border:0;border-top:1px solid var(--line);margin:1.5em 0}img{max-width:100%}
@media (max-width:720px){.toc{display:none}}
</style></head>
<body><div class="wrap">${nav}<main>${html}</main></div></body></html>`;
}

export default renderMarkdown;
