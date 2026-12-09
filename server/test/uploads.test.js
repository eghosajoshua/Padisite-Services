/**
 * Stage C1 – image uploads over the real Express app (multer + sharp pipeline). No test covered them before.
 * Covers: a real image is re-encoded to WebP and served with nosniff; fake images (SVG/text with an image name or
 * mime), oversized, surplus and wrongly-named files are refused in the standard error shape; failed uploads leave
 * no file in tmp or in public storage; a bad file in a batch leaves NOTHING stored; auth/CSRF run before any file
 * is accepted; /uploads never serves anything but stored images.
 * The storage folder is the project's real one, so the test removes every file it created.
 */
import assert from "node:assert/strict";
import { after, test } from "node:test";
import { mkdtempSync, rmSync, readdirSync, readFileSync, existsSync } from "node:fs";
import { tmpdir } from "node:os";
import path from "node:path";
import net from "node:net";
import sharp from "sharp";

const testDir = mkdtempSync(path.join(tmpdir(), "padisite-uploads-test-"));
Object.assign(process.env, {
  NODE_ENV: "test",
  APP_URL: "http://localhost:5173",
  SESSION_SECRET: "uploads-test-session-secret-1234567890",
  SETTINGS_ENCRYPTION_KEY: "uploads-test-encryption-key-1234567890",
  BCRYPT_COST: "4",
  PADISITE_DATABASE_PATH: path.join(testDir, "test.sqlite"),
});

const { createApp } = await import("../src/app.js");
const { db } = await import("../src/db/connection.js");
const { initializeSchema } = await import("../src/db/initialize.js");
const { usersRepo } = await import("../src/repositories/users.repo.js");
const { storageDir } = await import("../src/config/env.js");
const { default: bcrypt } = await import("bcryptjs");
initializeSchema();

const imagesDir = path.join(storageDir, "public", "images");
const tmpUploadDir = path.join(storageDir, "uploads", "tmp");
const listing = () => ({ images: new Set(readdirSync(imagesDir)), tmp: new Set(readdirSync(tmpUploadDir)) });
const startFiles = listing();
const newFiles = (dir, key) => [...listing()[key]].filter((f) => !startFiles[key].has(f));

const server = createApp().listen(0);
const base = `http://127.0.0.1:${server.address().port}`;
after(() => {
  for (const f of newFiles(imagesDir, "images")) rmSync(path.join(imagesDir, f), { force: true });
  for (const f of newFiles(tmpUploadDir, "tmp")) rmSync(path.join(tmpUploadDir, f), { force: true });
  server.closeAllConnections();
  server.close();
  db.close();
  rmSync(testDir, { recursive: true, force: true });
});

const PASSWORD = "correct horse battery";
const one = (sql, ...v) => db.prepare(sql).get(...v);
const insert = (sql, ...v) => Number(db.prepare(sql).run(...v).lastInsertRowid);

async function signedIn(role, email) {
  usersRepo.create({ email, passwordHash: await bcrypt.hash(PASSWORD, 4), name: role, role, verified: true });
  const login = await fetch(base + "/api/auth/login", {
    method: "POST",
    headers: { "content-type": "application/json" },
    body: JSON.stringify({ email, password: PASSWORD }),
  });
  assert.equal(login.status, 200);
  const cookie = login.headers.get("set-cookie").split(";")[0];
  const { csrfToken } = await login.json();
  return async (url, form, { csrf = true } = {}) => {
    const res = await fetch(base + "/api" + url, {
      method: "POST",
      signal: AbortSignal.timeout(10000),
      headers: { cookie, ...(csrf ? { "x-csrf-token": csrfToken } : {}) },
      body: form,
    });
    const text = await res.text();
    return { status: res.status, body: text ? JSON.parse(text) : null };
  };
}
const admin = await signedIn("admin", "up-admin@example.com");
const customer = await signedIn("customer", "up-customer@example.com");

const png = await sharp({ create: { width: 12, height: 12, channels: 3, background: "#cc3300" } }).png().toBuffer();
const svg = Buffer.from('<svg xmlns="http://www.w3.org/2000/svg"><script>alert(1)</script></svg>');
const formOf = (parts, field = "images") => {
  const form = new FormData();
  for (const [buffer, name, type] of parts) form.append(field, new Blob([buffer], { type }), name);
  return form;
};

const categoryId = () => insert("INSERT INTO categories (name, slug) VALUES (?, ?)", `Cat ${Math.random()}`, `cat-${Math.random().toString(36).slice(2)}`);
const templateId = () => insert("INSERT INTO templates (name, slug, status) VALUES (?, ?, 'draft')", "T", `t-${Math.random().toString(36).slice(2)}`);
const noLeftovers = (where) => {
  assert.deepEqual(newFiles(tmpUploadDir, "tmp"), [], `${where}: nothing left in tmp`);
};

test("a real PNG is stored as WebP, recorded, and served with nosniff", async () => {
  const id = categoryId();
  const res = await admin(`/admin/categories/${id}/image`, formOf([[png, "pic.png", "image/png"]]));
  assert.equal(res.status, 201);
  assert.match(res.body.image_path, /^\/uploads\/images\/[A-Za-z0-9_-]+\.webp$/);
  assert.equal(one("SELECT image_path FROM categories WHERE id = ?", id).image_path, res.body.image_path);
  const served = await fetch(base + res.body.image_path);
  assert.equal(served.status, 200);
  assert.equal(served.headers.get("content-type"), "image/webp");
  assert.equal(served.headers.get("x-content-type-options"), "nosniff");
  const bytes = Buffer.from(await served.arrayBuffer());
  assert.equal(bytes.subarray(0, 4).toString(), "RIFF");
  assert.equal(bytes.subarray(8, 12).toString(), "WEBP");
  noLeftovers("after a good upload");
});

test("replacing an image removes the old file", async () => {
  const id = categoryId();
  const first = (await admin(`/admin/categories/${id}/image`, formOf([[png, "a.png", "image/png"]]))).body.image_path;
  const second = (await admin(`/admin/categories/${id}/image`, formOf([[png, "b.png", "image/png"]]))).body.image_path;
  assert.notEqual(first, second);
  assert.equal(existsSync(path.join(imagesDir, path.basename(first))), false, "old file deleted");
  assert.equal(existsSync(path.join(imagesDir, path.basename(second))), true);
});

test("SVG and text files are refused even when named .png with an image mime type", async () => {
  const id = categoryId();
  for (const [buffer, name] of [[svg, "evil.png"], [Buffer.from("just text"), "note.png"], [svg, "evil.svg"]]) {
    const before = newFiles(imagesDir, "images").length;
    const res = await admin(`/admin/categories/${id}/image`, formOf([[buffer, name, "image/png"]]));
    assert.equal(res.status, 400, name);
    assert.equal(res.body.error.code, "BAD_IMAGE");
    assert.equal(newFiles(imagesDir, "images").length, before, `${name}: nothing stored`);
  }
  assert.equal(one("SELECT image_path FROM categories WHERE id = ?", id).image_path, null);
  noLeftovers("after refused files");
});

test("a file over 5 MB answers 413 FILE_TOO_LARGE and leaves nothing behind", async () => {
  const id = categoryId();
  const big = Buffer.concat([png, Buffer.alloc(5 * 1024 * 1024 + 1)]);
  const res = await admin(`/admin/categories/${id}/image`, formOf([[big, "big.png", "image/png"]]));
  assert.equal(res.status, 413);
  assert.equal(res.body.error.code, "FILE_TOO_LARGE");
  noLeftovers("after an oversized file");
});

test("surplus files, a wrong field name and no file are refused in the standard shape", async () => {
  const id = categoryId();
  const two = await admin(`/admin/categories/${id}/image`, formOf([[png, "1.png", "image/png"], [png, "2.png", "image/png"]]));
  assert.equal(two.status, 400);
  assert.equal(two.body.error.code, "UPLOAD_ERROR");
  const wrong = await admin(`/admin/categories/${id}/image`, formOf([[png, "1.png", "image/png"]], "photo"));
  assert.equal(wrong.status, 400);
  assert.equal(wrong.body.error.code, "UPLOAD_ERROR");
  const none = await admin(`/admin/categories/${id}/image`, new FormData());
  assert.equal(none.status, 400);
  assert.equal(typeof none.body.error.message, "string");
  assert.equal(one("SELECT image_path FROM categories WHERE id = ?", id).image_path, null);
  noLeftovers("after refused requests");
});

test("an unknown category or template answers 404 and discards the file", async () => {
  assert.equal((await admin("/admin/categories/999999/image", formOf([[png, "a.png", "image/png"]]))).status, 404);
  assert.equal((await admin("/admin/templates/999999/images", formOf([[png, "a.png", "image/png"]]))).status, 404);
  noLeftovers("after 404s");
});

test("template images: a batch with one bad file stores NOTHING; a good batch stores all", async () => {
  const id = templateId();
  const count = () => one("SELECT COUNT(*) AS n FROM template_images WHERE template_id = ?", id).n;
  const filesBefore = newFiles(imagesDir, "images").length;
  const bad = await admin(`/admin/templates/${id}/images`, formOf([[png, "good.png", "image/png"], [svg, "bad.png", "image/png"]]));
  assert.equal(bad.status, 400);
  assert.equal(bad.body.error.code, "BAD_IMAGE");
  assert.equal(count(), 0, "no row for the good file");
  assert.equal(newFiles(imagesDir, "images").length, filesBefore, "no stored file for the good file");
  noLeftovers("after a mixed batch");

  const good = await admin(`/admin/templates/${id}/images`, formOf([[png, "a.png", "image/png"], [png, "b.png", "image/png"]]));
  assert.equal(good.status, 201);
  assert.equal(good.body.images.length, 2);
  assert.equal(count(), 2);
  assert.equal(one("SELECT COUNT(DISTINCT path) AS n FROM template_images WHERE template_id = ?", id).n, 2);
  noLeftovers("after a good batch");
});

test("sign-in, role and CSRF are checked before any file is accepted", async () => {
  const id = categoryId();
  const anon = await fetch(base + `/api/admin/categories/${id}/image`, { method: "POST", body: formOf([[png, "a.png", "image/png"]]) });
  assert.equal(anon.status, 401);
  assert.equal((await customer(`/admin/categories/${id}/image`, formOf([[png, "a.png", "image/png"]]))).status, 403);
  const noToken = await admin(`/admin/categories/${id}/image`, formOf([[png, "a.png", "image/png"]]), { csrf: false });
  assert.equal(noToken.status, 403);
  assert.equal(noToken.body.error.code, "BAD_CSRF");
  assert.equal(one("SELECT image_path FROM categories WHERE id = ?", id).image_path, null);
  noLeftovers("after refused callers");
});

/** Sends the path exactly as written; fetch() would quietly resolve "..", which hides what the server does. */
const rawGet = (target) =>
  new Promise((resolve) => {
    const socket = net.connect(server.address().port, "127.0.0.1");
    let data = "";
    socket.setTimeout(3000, () => socket.destroy());
    socket.on("data", (chunk) => (data += chunk));
    socket.on("close", () => resolve({ status: Number(data.split(" ")[1]), body: data.split("\r\n\r\n")[1] ?? "" }));
    socket.write(`GET ${target} HTTP/1.1\r\nHost: x\r\nConnection: close\r\n\r\n`);
  });

test("/uploads serves only stored images: no listing, traversal, dotfiles or SPA fallthrough", async () => {
  for (const url of [
    "/uploads/",
    "/uploads/images/",
    "/uploads/.env",
    "/uploads/images/missing.webp",
    "/uploads/../package.json",
    "/uploads/%2e%2e/%2e%2e/package.json",
    "/uploads/..%2f..%2fpackage.json",
    "/uploads/images/..%2f..%2f..%2fpackage.json",
    "/uploads/images/%2e%2e%2f%2e%2e%2f%2e%2e%2fpackage.json",
  ]) {
    const res = await rawGet(url);
    assert.equal(res.status, 404, `${url} -> ${res.status}`);
    assert.doesNotMatch(res.body, /SPA not built|"name":|SESSION_SECRET/, url);
  }
});
