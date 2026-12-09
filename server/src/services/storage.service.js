/**
 * Image upload pipeline (multer + sharp) and public/private storage paths.
 */
import fs from "node:fs";
import path from "node:path";
import multer from "multer";
import sharp from "sharp";
import { storageDir } from "../config/env.js";
import { randomToken } from "../utils/crypto.js";
import { badRequest } from "../utils/errors.js";

const dirs = {
  tmp: path.join(storageDir, "uploads", "tmp"),
  email: path.join(storageDir, "uploads", "email"),
  images: path.join(storageDir, "public", "images"), // served publicly at /uploads/images (random names)
};
Object.values(dirs).forEach((d) => fs.mkdirSync(d, { recursive: true }));
export const publicDir = path.join(storageDir, "public");

const disk = multer.diskStorage({
  destination: dirs.tmp,
  filename: (req, f, cb) => cb(null, randomToken(16)),
});
export const imageUpload = multer({
  storage: disk,
  limits: { fileSize: 5 * 1024 * 1024, files: 10 },
});
function readHead(file, n = 16) {
  const fd = fs.openSync(file, "r");
  try {
    const b = Buffer.alloc(n);
    fs.readSync(fd, b, 0, n, 0);
    return b;
  } finally {
    fs.closeSync(fd);
  }
}
const cleanup = (...files) =>
  files
    .flat()
    .filter(Boolean)
    .forEach((f) => fs.rmSync(f.path ?? f, { force: true }));
export const discardUploads = cleanup;

function imageExt(h) {
  if (
    h
      .subarray(0, 8)
      .equals(Buffer.from([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a]))
  )
    return "png";
  if (h[0] === 0xff && h[1] === 0xd8 && h[2] === 0xff) return "jpg";
  if (
    h.subarray(0, 4).toString() === "RIFF" &&
    h.subarray(8, 12).toString() === "WEBP"
  )
    return "webp";
  return null;
}

/** Validates by magic bytes (never trusts client mime/extension). SVG is rejected on purpose (script risk). */
export async function storeImage(file) {
  const ext = imageExt(readHead(file.path));
  if (!ext) {
    cleanup(file);
    throw badRequest("Only PNG, JPG or WebP images are allowed.", "BAD_IMAGE");
  }
  const name = `${randomToken(18)}.webp`;
  await sharp(file.path)
    .rotate()
    .resize({
      width: 1920,
      height: 1920,
      fit: "inside",
      withoutEnlargement: true,
    })
    .webp({ quality: 80, effort: 6 })
    .toFile(path.join(dirs.images, name));
  return `/uploads/images/${name}`;
}
export function deleteImage(p) {
  if (p?.startsWith("/uploads/images/"))
    fs.rmSync(path.join(dirs.images, path.basename(p)), { force: true });
}

export function storeQuotePdf(buffer) {
  if (
    !Buffer.isBuffer(buffer) ||
    buffer.length > 600_000 ||
    !buffer.subarray(0, 5).equals(Buffer.from("%PDF-"))
  )
    throw badRequest("The quote PDF is invalid or too large.", "BAD_PDF");
  const file = path.join(dirs.email, `quote-${randomToken(18)}.pdf`);
  fs.writeFileSync(file, buffer, { flag: "wx", mode: 0o600 });
  return file;
}
