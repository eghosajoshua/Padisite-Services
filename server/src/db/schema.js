/**
 * Schema constants, kept free of config/connection imports so tooling (rebuild, tests) can use them
 * without loading the application environment.
 *
 * SCHEMA_VERSION history
 *   2  phase-1 baseline (checkout tables, payments triggers)
 *   3  stage B1: indexes backing foreign keys and hot lookups (no table changes)
 *   4  stage E4a: refunds as bookkeeping – `invoice_refunds` table; `request_refunds.status_before` /
 *      `access_before` so a reversal restores exactly what the refund changed
 */
import path from "node:path";
import { fileURLToPath } from "node:url";

export const SCHEMA_VERSION = 4;

export const schemaPath = path.join(
  path.dirname(fileURLToPath(import.meta.url)),
  "schema.sql",
);
