import test from "node:test";
import assert from "node:assert/strict";
import { extractNikFromOcrText } from "@/lib/ktp-ocr";

test("extractNikFromOcrText extracts clean 16-digit NIK from multiline KTP text", () => {
  const raw = [
    "PROVINSI JAWA TIMUR",
    "KOTA SURABAYA",
    "NIK : 3578012345670001",
    "Nama : BUDI SANTOSO",
    "Tempat/Tgl Lahir : SURABAYA, 17-08-1995",
  ].join("\n");

  assert.equal(extractNikFromOcrText(raw), "3578012345670001");
});

test("extractNikFromOcrText handles spaces, dashes, and dots between NIK digits", () => {
  assert.equal(
    extractNikFromOcrText("NIK 3578 0123 4567 0001"),
    "3578012345670001",
  );
  assert.equal(
    extractNikFromOcrText("3578-0123-4567-0001"),
    "3578012345670001",
  );
  assert.equal(
    extractNikFromOcrText("3578.0123.4567.0001"),
    "3578012345670001",
  );
});

test("extractNikFromOcrText normalizes common OCR digit confusions", () => {
  assert.equal(
    extractNikFromOcrText("3578O1234567OOO1"),
    "3578012345670001",
  );
  assert.equal(
    extractNikFromOcrText("I578 0l23 4S67 89B0"),
    "1578012345678980",
  );
  assert.equal(
    extractNikFromOcrText("3578-D1Z3-G567-Q00!"),
    "3578012365670001",
  );
});

test("extractNikFromOcrText skips invalid 16-digit noise and prefers valid NIK", () => {
  const raw = [
    "1111111111111111",
    "0000001234567890",
    "NIK: 3174051208980003",
  ].join("\n");

  assert.equal(extractNikFromOcrText(raw), "3174051208980003");
});

test("extractNikFromOcrText ignores shorter numbers and returns null when absent", () => {
  const raw = [
    "PROVINSI DKI JAKARTA",
    "RT/RW : 003/007",
    "Tgl Lahir : 17-08-1995",
    "Berlaku Hingga : SEUMUR HIDUP",
    "GOLONGAN DARAH AB",
  ].join("\n");

  assert.equal(extractNikFromOcrText(raw), null);
  assert.equal(extractNikFromOcrText(""), null);
  assert.equal(extractNikFromOcrText("0000000000000000"), null);
});

test("extractNikFromOcrText handles NIK label and stray leading digits", () => {
  assert.equal(
    extractNikFromOcrText("NIK : 3578012345670001"),
    "3578012345670001",
  );
  assert.equal(
    extractNikFromOcrText("1 3578012345670001"),
    "3578012345670001",
  );
  assert.equal(
    extractNikFromOcrText("00003578012345670001"),
    "3578012345670001",
  );
});
