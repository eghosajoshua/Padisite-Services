/**
 * Dependency-free "screenshot this element" helper.
 * Clones the element, inlines every computed style and image, wraps it in an SVG <foreignObject>,
 * paints that onto a canvas and downloads a PNG. Everything stays in the browser.
 *
 * Mark anything that should not appear in the picture with `data-no-capture`.
 */

const FONT_CSS_URL =
  "https://fonts.googleapis.com/css2?family=Manrope:wght@400;500;600;700;800&display=swap";

let fontCssPromise: Promise<string> | null = null;

const toDataUrl = (blob: Blob) =>
  new Promise<string>((resolve, reject) => {
    const r = new FileReader();
    r.onload = () => resolve(String(r.result));
    r.onerror = () => reject(r.error);
    r.readAsDataURL(blob);
  });

/** Embeds the Latin subset of the site font so text keeps its look inside the SVG. Best effort. */
function embeddedFontCss(): Promise<string> {
  if (!fontCssPromise) {
    fontCssPromise = (async () => {
      try {
        const css = await (await fetch(FONT_CSS_URL)).text();
        const blocks = css.match(/\/\*[^*]*\*\/\s*@font-face\s*{[^}]*}/g) ?? [];
        const wanted = blocks.filter((b) =>
          /\/\*\s*latin(-ext)?\s*\*\//.test(b),
        );
        const out: string[] = [];
        for (const block of wanted) {
          const url = block.match(/url\((https:[^)]+)\)/)?.[1];
          if (!url) continue;
          const data = await toDataUrl(await (await fetch(url)).blob());
          out.push(block.replace(/\/\*[^*]*\*\//, "").replace(url, data));
        }
        return out.join("\n");
      } catch {
        return "";
      }
    })();
  }
  return fontCssPromise;
}

function inlineStyles(source: Element, target: Element) {
  const cs = getComputedStyle(source);
  let text = "";
  for (let i = 0; i < cs.length; i++) {
    const name = cs[i];
    text += `${name}:${cs.getPropertyValue(name)};`;
  }
  (target as HTMLElement).setAttribute("style", text);
  for (let i = 0; i < source.children.length; i++)
    inlineStyles(source.children[i], target.children[i]);
}

async function inlineImages(root: Element) {
  const imgs = Array.from(root.querySelectorAll("img"));
  await Promise.all(
    imgs.map(async (img) => {
      try {
        const res = await fetch(img.currentSrc || img.src, {
          credentials: "same-origin",
        });
        img.setAttribute("src", await toDataUrl(await res.blob()));
        img.removeAttribute("srcset");
      } catch {
        img.remove();
      }
    }),
  );
}

async function elementToCanvas(
  el: HTMLElement,
  {
    scale = 2,
    background = "#ffffff",
  }: { scale?: number; background?: string } = {},
): Promise<HTMLCanvasElement> {
  if (document.fonts?.ready) await document.fonts.ready;
  const width = Math.ceil(el.scrollWidth);
  const height = Math.ceil(el.scrollHeight);

  const clone = el.cloneNode(true) as HTMLElement;
  inlineStyles(el, clone);
  clone.querySelectorAll("[data-no-capture]").forEach((n) => n.remove());
  // Pin the clone to the measured box so it lays out exactly like the original.
  clone.style.margin = "0";
  clone.style.width = `${width}px`;
  clone.style.maxWidth = "none";
  clone.style.height = "auto";
  await inlineImages(clone);

  const fonts = await embeddedFontCss();
  const xhtml = new XMLSerializer().serializeToString(clone);
  const svg =
    `<svg xmlns="http://www.w3.org/2000/svg" width="${width}" height="${height}" viewBox="0 0 ${width} ${height}">` +
    (fonts ? `<defs><style>${fonts}</style></defs>` : "") +
    `<foreignObject x="0" y="0" width="100%" height="100%"><div xmlns="http://www.w3.org/1999/xhtml">${xhtml}</div></foreignObject></svg>`;

  const img = new Image();
  img.decoding = "sync";
  const loaded = new Promise<void>((resolve, reject) => {
    img.onload = () => resolve();
    img.onerror = () =>
      reject(new Error("Could not render the page to an image."));
  });
  img.src = `data:image/svg+xml;charset=utf-8,${encodeURIComponent(svg)}`;
  await loaded;

  // Very tall pages: lower the scale so the canvas stays inside browser limits (~16k px).
  const safeScale = Math.min(scale, 16000 / Math.max(width, height));
  const canvas = document.createElement("canvas");
  canvas.width = Math.round(width * safeScale);
  canvas.height = Math.round(height * safeScale);
  const ctx = canvas.getContext("2d");
  if (!ctx) throw new Error("Your browser could not create an image.");
  ctx.fillStyle = background;
  ctx.fillRect(0, 0, canvas.width, canvas.height);
  ctx.scale(safeScale, safeScale);
  ctx.drawImage(img, 0, 0);
  return canvas;
}

async function elementToPngBlob(
  el: HTMLElement,
  opts: { scale?: number; background?: string } = {},
): Promise<Blob> {
  const canvas = await elementToCanvas(el, opts);
  return new Promise<Blob>((resolve, reject) =>
    canvas.toBlob(
      (b) =>
        b ? resolve(b) : reject(new Error("Could not create the image.")),
      "image/png",
    ),
  );
}

function saveBlob(blob: Blob, filename: string) {
  const url = URL.createObjectURL(blob);
  const a = document.createElement("a");
  a.href = url;
  a.download = filename;
  document.body.appendChild(a);
  a.click();
  a.remove();
  setTimeout(() => URL.revokeObjectURL(url), 10_000);
}

const dataUrlToBytes = (dataUrl: string) => {
  const bin = atob(dataUrl.slice(dataUrl.indexOf(",") + 1));
  const out = new Uint8Array(bin.length);
  for (let i = 0; i < bin.length; i++) out[i] = bin.charCodeAt(i);
  return out;
};

/** Renders an element as an A4 PDF and keeps its HTTP(S) links clickable. */
export async function elementToPdfBlob(el: HTMLElement): Promise<Blob> {
  const canvas = await elementToCanvas(el, { scale: 2 });
  const bounds = el.getBoundingClientRect();
  const scale = canvas.width / bounds.width;
  const links = Array.from(el.querySelectorAll<HTMLAnchorElement>("a[href]"))
    .map((anchor) => {
      const rect = anchor.getBoundingClientRect();
      let url: URL;
      try {
        url = new URL(anchor.href);
      } catch {
        return null;
      }
      if (url.protocol !== "https:" && url.protocol !== "http:") return null;
      return {
        x: (rect.left - bounds.left) * scale,
        y: (rect.top - bounds.top) * scale,
        width: rect.width * scale,
        height: rect.height * scale,
        url: encodeURI(url.href),
      };
    })
    .filter((link): link is NonNullable<typeof link> => !!link);
  const PAGE_W = 595.28;
  const PAGE_H = 841.89;
  const MARGIN = 28;
  const contentW = PAGE_W - MARGIN * 2;
  const contentH = PAGE_H - MARGIN * 2;
  const ptPerPx = contentW / canvas.width;
  const sliceH = Math.floor(contentH / ptPerPx); // canvas pixels that fit on one page

  const pages: { jpeg: Uint8Array; w: number; h: number; top: number }[] = [];
  for (let y = 0; y < canvas.height; y += sliceH) {
    const h = Math.min(sliceH, canvas.height - y);
    const part = document.createElement("canvas");
    part.width = canvas.width;
    part.height = h;
    const ctx = part.getContext("2d");
    if (!ctx) throw new Error("Your browser could not create the PDF.");
    ctx.fillStyle = "#ffffff";
    ctx.fillRect(0, 0, part.width, part.height);
    ctx.drawImage(canvas, 0, y, canvas.width, h, 0, 0, canvas.width, h);
    pages.push({
      jpeg: dataUrlToBytes(part.toDataURL("image/jpeg", 0.92)),
      w: part.width,
      h,
      top: y,
    });
  }

  // Minimal PDF 1.4 writer: catalog, page tree, then (page, content stream, image) per page.
  const enc = new TextEncoder();
  const chunks: Uint8Array[] = [];
  const offsets: number[] = [];
  let length = 0;
  const push = (b: Uint8Array | string) => {
    const bytes = typeof b === "string" ? enc.encode(b) : b;
    chunks.push(bytes);
    length += bytes.length;
  };
  const obj = (n: number, body: Uint8Array | string, head?: string) => {
    offsets[n] = length;
    push(`${n} 0 obj\n`);
    if (head !== undefined) push(head);
    push(body);
    push("\nendobj\n");
  };

  push("%PDF-1.4\n");
  const kids = pages.map((_, i) => `${3 + i * 3} 0 R`).join(" ");
  obj(1, "<< /Type /Catalog /Pages 2 0 R >>");
  obj(2, `<< /Type /Pages /Kids [${kids}] /Count ${pages.length} >>`);
  let nextObject = 2 + pages.length * 3;
  const pageLinks = pages.map((page) => {
    const pageBottom = page.top + page.h;
    return links
      .map((link) => {
        const top = Math.max(link.y, page.top);
        const bottom = Math.min(link.y + link.height, pageBottom);
        const left = Math.max(0, link.x);
        const right = Math.min(canvas.width, link.x + link.width);
        if (bottom <= top || right <= left) return null;
        return {
          id: ++nextObject,
          url: link.url,
          rect: [
            MARGIN + left * ptPerPx,
            PAGE_H - MARGIN - (bottom - page.top) * ptPerPx,
            MARGIN + right * ptPerPx,
            PAGE_H - MARGIN - (top - page.top) * ptPerPx,
          ],
        };
      })
      .filter((link): link is NonNullable<typeof link> => !!link);
  });
  pages.forEach((pg, i) => {
    const pageN = 3 + i * 3;
    const contentN = pageN + 1;
    const imageN = pageN + 2;
    const hPt = pg.h * ptPerPx;
    const stream = `q ${contentW.toFixed(2)} 0 0 ${hPt.toFixed(2)} ${MARGIN} ${(PAGE_H - MARGIN - hPt).toFixed(2)} cm /Im0 Do Q`;
    const annotations = pageLinks[i].length
      ? ` /Annots [${pageLinks[i].map((link) => `${link.id} 0 R`).join(" ")}]`
      : "";
    obj(
      pageN,
      `<< /Type /Page /Parent 2 0 R /MediaBox [0 0 ${PAGE_W} ${PAGE_H}] /Resources << /XObject << /Im0 ${imageN} 0 R >> >> /Contents ${contentN} 0 R${annotations} >>`,
    );
    obj(
      contentN,
      `<< /Length ${stream.length} >>\nstream\n${stream}\nendstream`,
    );
    offsets[imageN] = length;
    push(
      `${imageN} 0 obj\n<< /Type /XObject /Subtype /Image /Width ${pg.w} /Height ${pg.h} /ColorSpace /DeviceRGB /BitsPerComponent 8 /Filter /DCTDecode /Length ${pg.jpeg.length} >>\nstream\n`,
    );
    push(pg.jpeg);
    push("\nendstream\nendobj\n");
  });
  const pdfString = (value: string) =>
    value.replace(/\\/g, "\\\\").replace(/\(/g, "\\(").replace(/\)/g, "\\)");
  for (const annotations of pageLinks)
    for (const annotation of annotations)
      obj(
        annotation.id,
        `<< /Type /Annot /Subtype /Link /Rect [${annotation.rect.map((value) => value.toFixed(2)).join(" ")}] /Border [0 0 0] /A << /S /URI /URI (${pdfString(annotation.url)}) >> >>`,
      );

  const count = nextObject + 1;
  const xrefAt = length;
  push(`xref\n0 ${count}\n0000000000 65535 f \n`);
  for (let n = 1; n < count; n++)
    push(`${String(offsets[n]).padStart(10, "0")} 00000 n \n`);
  push(
    `trailer\n<< /Size ${count} /Root 1 0 R >>\nstartxref\n${xrefAt}\n%%EOF`,
  );

  return new Blob(chunks as BlobPart[], { type: "application/pdf" });
}

/** Renders an element and saves it as an A4 PDF file straight to downloads. */
export async function downloadElementAsPdf(el: HTMLElement, filename: string) {
  saveBlob(await elementToPdfBlob(el), filename);
}

export async function downloadElementAsPng(el: HTMLElement, filename: string) {
  saveBlob(await elementToPngBlob(el), filename);
}
