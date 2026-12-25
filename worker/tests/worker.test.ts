import assert from 'node:assert/strict';
import { execFileSync } from 'node:child_process';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { DatabaseSync } from 'node:sqlite';
import worker from '../index.ts';
import { getUserBillingFromD1, getBillingOverviewFromD1 } from '../db.ts';
import {
  upsertPublishedCourseInD1,
  getPublishedCourseDetailForViewerInD1,
  listSharedCoursesForUserInD1,
  updatePublishedCourseAccessInD1,
  deletePublishedCourseInD1,
  recordExportLogInD1,
  listUserExportLogsInD1,
} from '../studio.ts';
import { checkExportPermission, EXPORT_FORMATS } from '../../shared/exportPermissions.ts';
import { generateCourseExport } from '../../shared/courseExporter.ts';
import { DEMO_COURSES } from '../../src/lib/demoCourses.ts';
import { DEFAULT_PLANS } from '../../src/lib/saasDefaults.ts';
import type { D1Database, D1PreparedStatement, D1Result, Env } from '../types.ts';

function createSqliteD1(sqlMigrationPaths: string[]): { db: D1Database; raw: DatabaseSync } {
  const raw = new DatabaseSync(':memory:');
  for (const sqlPath of sqlMigrationPaths) {
    const migrationSql = fs.readFileSync(sqlPath, 'utf8');
    raw.exec(migrationSql);
  }

  const makeStatement = (query: string, bound: unknown[] = []): D1PreparedStatement => ({
    bind(...values: unknown[]) {
      return makeStatement(query, values);
    },
    async first<T = Record<string, unknown>>(colName?: string): Promise<T | null> {
      const stmt = raw.prepare(query);
      const row = stmt.get(...(bound as any[])) as Record<string, unknown> | undefined;
      if (!row) return null;
      if (colName) return (row[colName] as T) ?? null;
      return row as T;
    },
    async all<T = Record<string, unknown>>(): Promise<D1Result<T>> {
      const stmt = raw.prepare(query);
      const rows = stmt.all(...(bound as any[])) as T[];
      return { results: rows, success: true, meta: { changes: 0 } };
    },
    async run(): Promise<D1Result> {
      const stmt = raw.prepare(query);
      const info = stmt.run(...(bound as any[])) as {
        changes?: number;
        lastInsertRowid?: number | bigint;
      };
      return {
        results: [],
        success: true,
        meta: {
          changes: Number(info.changes ?? 0),
          last_row_id: Number(info.lastInsertRowid ?? 0),
        },
      };
    },
  });

  const db: D1Database = {
    prepare(query: string) {
      return makeStatement(query);
    },
    async batch<T = unknown>(statements: D1PreparedStatement[]): Promise<D1Result<T>[]> {
      const out: D1Result<T>[] = [];
      for (const s of statements) {
        out.push((await s.run()) as D1Result<T>);
      }
      return out;
    },
    async exec(query: string) {
      raw.exec(query);
      return { count: 1, duration: 0 };
    },
  };

  return { db, raw };
}

function createEnv(db: D1Database, overrides: Partial<Env> = {}): Env {
  return {
    DB: db,
    ASSETS: {
      async fetch() {
        return new Response('<!doctype html><title>ProfesorIA – Aula Virtual</title>', {
          status: 200,
          headers: { 'content-type': 'text/html; charset=utf-8' },
        });
      },
    },
    BILLING_LIVE_ENABLED: 'false',
    BILLING_PROVIDER: 'paypal',
    PAYPAL_ENV: 'sandbox',
    FIREBASE_PROJECT_ID: 'gen-lang-client-0630217237',
    ...overrides,
  };
}

interface TestResult {
  name: string;
  passed: boolean;
  detail: string;
}

async function main() {
  const migrationPaths = [
    path.resolve(process.cwd(), 'migrations/0001_init.sql'),
    path.resolve(process.cwd(), 'migrations/0002_course_studio.sql'),
  ];
  const { db } = createSqliteD1(migrationPaths);
  const results: TestResult[] = [];

  const runCase = async (name: string, fn: () => Promise<string>) => {
    try {
      const detail = await fn();
      results.push({ name, passed: true, detail });
    } catch (err: any) {
      results.push({ name, passed: false, detail: err?.message || String(err) });
    }
  };

  const baseEnv = createEnv(db);
  const req = (pathStr: string, init?: RequestInit) =>
    new Request(`https://aprendeia.minicraftdiscord803.workers.dev${pathStr}`, init);

  // 1. GET /api/health
  await runCase('1_health_endpoint', async () => {
    const res = await worker.fetch(req('/api/health'), baseEnv);
    assert.equal(res.status, 200);
    assert.ok((res.headers.get('content-type') || '').includes('application/json'));
    const data = (await res.json()) as any;
    assert.equal(data.ok, true);
    assert.equal(data.d1Connected, true);
    assert.equal(data.runtime, 'cloudflare-workers');
    assert.equal(data.billingLiveEnabled, false);
    return `HTTP 200 JSON, d1Connected=true, billingLiveEnabled=false`;
  });

  // 2. GET /api/saas/plans from D1
  await runCase('2_saas_plans_from_d1', async () => {
    const res = await worker.fetch(req('/api/saas/plans'), baseEnv);
    assert.equal(res.status, 200);
    assert.ok((res.headers.get('content-type') || '').includes('application/json'));
    const data = (await res.json()) as any;
    assert.equal(data.plans.free.precioMensualEur, 0);
    assert.equal(data.plans.premium.precioMensualEur, 14);
    assert.equal(data.plans.pro.precioMensualEur, 29);
    return `HTTP 200 JSON, planes cargados desde D1: free/premium/pro`;
  });

  // 3. Frontend fallback vs /api/* strict JSON isolation
  await runCase('3_api_never_returns_html', async () => {
    const rootRes = await worker.fetch(req('/'), baseEnv);
    assert.equal(rootRes.status, 200);
    assert.ok((rootRes.headers.get('content-type') || '').includes('text/html'));

    for (const p of ['/api/no-existe', '/api/saas/me/usage', '/api/saas/me/billing', '/api/admin/metrics', '/api/admin/billing/overview']) {
      const r = await worker.fetch(req(p), baseEnv);
      const ct = r.headers.get('content-type') || '';
      assert.ok(ct.includes('application/json'), `${p} devolvió ${ct}`);
      assert.ok(r.status === 401 || r.status === 404, `${p} devolvió ${r.status}`);
    }

    const getWebhook = await worker.fetch(req('/api/billing/webhook/paypal'), baseEnv);
    assert.equal(getWebhook.status, 405);
    assert.ok((getWebhook.headers.get('content-type') || '').includes('application/json'));

    for (const p of ['/api/courses/generate', '/api/tutor/chat', '/api/activities/evaluate', '/api/projects/presentation', '/api/courses/audit', '/api/courses/export', '/api/studio/courses/publish']) {
      const r = await worker.fetch(req(p, { method: 'POST', body: '{}', headers: { 'content-type': 'application/json' } }), baseEnv);
      assert.equal(r.status, 401, `${p} devolvió ${r.status}`);
      assert.ok((r.headers.get('content-type') || '').includes('application/json'));
    }
    for (const p of ['/api/courses/exports/history', '/api/studio/courses/mine', '/api/studio/courses/shared', '/api/studio/courses/abc123']) {
      const r = await worker.fetch(req(p), baseEnv);
      assert.equal(r.status, 401, `${p} devolvió ${r.status}`);
      assert.ok((r.headers.get('content-type') || '').includes('application/json'));
    }
    return `GET / sirve HTML; todas las rutas /api/* devuelven JSON (nunca index.html)`;
  });

  // 4. Webhook disabled while BILLING_LIVE_ENABLED=false
  await runCase('4_webhook_disabled_by_default', async () => {
    const res = await worker.fetch(
      req('/api/billing/webhook/paypal', {
        method: 'POST',
        headers: { 'content-type': 'application/json' },
        body: '{}',
      }),
      baseEnv
    );
    assert.equal(res.status, 503);
    const data = (await res.json()) as any;
    assert.equal(data.code, 'BILLING_DISABLED');
    return `HTTP 503 BILLING_DISABLED con BILLING_LIVE_ENABLED=false`;
  });

  // 5. Reject unsigned, untrusted cert URL, forged sig, and network outage (fail-closed)
  await runCase('5_webhook_rejects_invalid_signatures', async () => {
    const liveTestEnv = createEnv(db, {
      BILLING_LIVE_ENABLED: 'true',
      PAYPAL_CLIENT_ID: 'test-client',
      PAYPAL_CLIENT_SECRET: 'test-secret',
      PAYPAL_WEBHOOK_ID: 'WH-ID-TEST',
      PAYPAL_PLAN_ID_PREMIUM: 'P-PREM-TEST',
      PAYPAL_PLAN_ID_PRO: 'P-PRO-TEST',
    });

    // Empty body
    const emptyRes = await worker.fetch(
      req('/api/billing/webhook/paypal', { method: 'POST', body: '' }),
      liveTestEnv
    );
    assert.equal(emptyRes.status, 400);

    // No signature headers
    const unsignedRes = await worker.fetch(
      req('/api/billing/webhook/paypal', {
        method: 'POST',
        headers: { 'content-type': 'application/json' },
        body: JSON.stringify({ id: 'WH-UNSIGNED', event_type: 'BILLING.SUBSCRIPTION.ACTIVATED' }),
      }),
      liveTestEnv
    );
    assert.equal(unsignedRes.status, 400);

    // Untrusted cert URL
    const untrustedRes = await worker.fetch(
      req('/api/billing/webhook/paypal', {
        method: 'POST',
        headers: {
          'content-type': 'application/json',
          'paypal-transmission-id': 'tx-1',
          'paypal-transmission-time': new Date().toISOString(),
          'paypal-cert-url': 'https://evil.example.com/cert.pem',
          'paypal-auth-algo': 'SHA256withRSA',
          'paypal-transmission-sig': 'fake',
        },
        body: JSON.stringify({ id: 'WH-EVIL', event_type: 'BILLING.SUBSCRIPTION.ACTIVATED' }),
      }),
      liveTestEnv
    );
    assert.equal(untrustedRes.status, 400);

    // Mock PayPal API returning FAILURE
    const origFetch = globalThis.fetch;
    globalThis.fetch = async (url: RequestInfo | URL) => {
      const s = String(url);
      if (s.includes('/v1/oauth2/token')) {
        return new Response(JSON.stringify({ access_token: 'tok-mock' }), { status: 200 });
      }
      if (s.includes('/v1/notifications/verify-webhook-signature')) {
        return new Response(JSON.stringify({ verification_status: 'FAILURE' }), { status: 200 });
      }
      throw new Error('Unexpected fetch ' + s);
    };
    try {
      const failRes = await worker.fetch(
        req('/api/billing/webhook/paypal', {
          method: 'POST',
          headers: {
            'content-type': 'application/json',
            'paypal-transmission-id': 'tx-2',
            'paypal-transmission-time': new Date().toISOString(),
            'paypal-cert-url': 'https://api.sandbox.paypal.com/v1/notifications/certs/CERT-1',
            'paypal-auth-algo': 'SHA256withRSA',
            'paypal-transmission-sig': 'fake-sig',
          },
          body: JSON.stringify({ id: 'WH-FAIL-SIG', event_type: 'BILLING.SUBSCRIPTION.ACTIVATED' }),
        }),
        liveTestEnv
      );
      assert.equal(failRes.status, 400);
    } finally {
      globalThis.fetch = origFetch;
    }

    return `Rechazados con HTTP 400: cuerpo vacío, sin firma, cert_url no confiable y FAILURE`;
  });

  // 6. Verified PayPal lifecycle + idempotency + unknown plan + D1 persistence
  await runCase('6_d1_lifecycle_and_idempotency', async () => {
    const liveTestEnv = createEnv(db, {
      BILLING_LIVE_ENABLED: 'true',
      PAYPAL_CLIENT_ID: 'test-client',
      PAYPAL_CLIENT_SECRET: 'test-secret',
      PAYPAL_WEBHOOK_ID: 'WH-ID-TEST',
      PAYPAL_PLAN_ID_PREMIUM: 'P-PREM-TEST',
      PAYPAL_PLAN_ID_PRO: 'P-PRO-TEST',
    });

    const origFetch = globalThis.fetch;
    globalThis.fetch = async (url: RequestInfo | URL) => {
      const s = String(url);
      if (s.includes('/v1/oauth2/token')) {
        return new Response(JSON.stringify({ access_token: 'tok-mock' }), { status: 200 });
      }
      if (s.includes('/v1/notifications/verify-webhook-signature')) {
        return new Response(JSON.stringify({ verification_status: 'SUCCESS' }), { status: 200 });
      }
      throw new Error('Unexpected fetch ' + s);
    };

    const sendSigned = (payload: Record<string, unknown>) =>
      worker.fetch(
        req('/api/billing/webhook/paypal', {
          method: 'POST',
          headers: {
            'content-type': 'application/json',
            'paypal-transmission-id': 'tx-ok',
            'paypal-transmission-time': new Date().toISOString(),
            'paypal-cert-url': 'https://api.sandbox.paypal.com/v1/notifications/certs/CERT-OK',
            'paypal-auth-algo': 'SHA256withRSA',
            'paypal-transmission-sig': 'valid-mock-sig',
          },
          body: JSON.stringify(payload),
        }),
        liveTestEnv
      );

    try {
      // Activation PREMIUM for user_alpha
      const actRes = await sendSigned({
        id: 'EVT-ACT-1',
        event_type: 'BILLING.SUBSCRIPTION.ACTIVATED',
        create_time: '2026-12-24T12:00:00Z',
        resource: {
          id: 'I-SUB-ALPHA',
          custom_id: 'user_alpha',
          plan_id: 'P-PREM-TEST',
          subscriber: { payer_id: 'PAYER-A' },
        },
      });
      assert.equal(actRes.status, 200);
      const actBody = (await actRes.json()) as any;
      assert.equal(actBody.processed, true);
      assert.equal(actBody.storageEngine, 'cloudflare-d1');

      // Duplicate event must NOT reprocess or duplicate records
      const dupRes = await sendSigned({
        id: 'EVT-ACT-1',
        event_type: 'BILLING.SUBSCRIPTION.ACTIVATED',
        create_time: '2026-12-24T12:00:00Z',
        resource: { id: 'I-SUB-ALPHA', custom_id: 'user_alpha', plan_id: 'P-PREM-TEST' },
      });
      assert.equal(dupRes.status, 200);
      const dupBody = (await dupRes.json()) as any;
      assert.equal(dupBody.duplicate, true);

      // Renewal matched by billing_agreement_id only
      const renRes = await sendSigned({
        id: 'EVT-REN-1',
        event_type: 'PAYMENT.SALE.COMPLETED',
        create_time: '2027-01-24T12:00:00Z',
        resource: {
          id: 'SALE-001',
          billing_agreement_id: 'I-SUB-ALPHA',
          amount: { total: '14.00', currency: 'EUR' },
        },
      });
      assert.equal(renRes.status, 200);

      // Unknown plan_id for user_beta must NOT escalate
      await sendSigned({
        id: 'EVT-UNKNOWN-1',
        event_type: 'BILLING.SUBSCRIPTION.ACTIVATED',
        resource: { id: 'I-SUB-BETA', custom_id: 'user_beta', plan_id: 'P-UNKNOWN-999' },
      });

      const billingAlpha = await getUserBillingFromD1(db, 'user_alpha');
      assert.equal(billingAlpha.subscription?.planId, 'premium');
      assert.equal(billingAlpha.subscription?.status, 'active');
      assert.equal(billingAlpha.payments.length, 1);
      assert.equal(billingAlpha.payments[0].amountCents, 1400);

      const billingBeta = await getUserBillingFromD1(db, 'user_beta');
      assert.equal(billingBeta.subscription?.planId, 'free');
      assert.equal(billingBeta.payments.length, 0);

      const badUid = await getUserBillingFromD1(db, '../admin');
      assert.equal(badUid.subscription, null);
      assert.equal(badUid.payments.length, 0);

      // Cancellation downgrades user_alpha back to free
      await sendSigned({
        id: 'EVT-CANCEL-1',
        event_type: 'BILLING.SUBSCRIPTION.CANCELLED',
        resource: { id: 'I-SUB-ALPHA' },
      });
      const afterCancel = await getUserBillingFromD1(db, 'user_alpha');
      assert.equal(afterCancel.subscription?.planId, 'free');
      assert.equal(afterCancel.subscription?.status, 'canceled');
      assert.equal(afterCancel.subscription?.cancelAtPeriodEnd, true);

      const overview = await getBillingOverviewFromD1(db);
      assert.equal(overview.processedEventsCount, 4); // duplicate NOT counted!
      assert.equal(overview.paymentsCount, 1);
      assert.equal(overview.subscriptionsCount, 2);

      return `D1 ok: ${overview.subscriptionsCount} subs, ${overview.paymentsCount} pagos, ${overview.processedEventsCount} eventos únicos (duplicado ignorado, plan desconocido -> free, cancelación -> free)`;
    } finally {
      globalThis.fetch = origFetch;
    }
  });

  // 7. Audit test suite running inside Worker
  await runCase('7_worker_audit_suite', async () => {
    const res = await worker.fetch(
      req('/api/courses/audit/run-tests', { method: 'POST', body: '{}' }),
      baseEnv
    );
    assert.equal(res.status, 200);
    const data = (await res.json()) as any;
    assert.equal(data.total, 6);
    assert.equal(data.aprobados, 6);
    assert.equal(data.fallidos, 0);
    return `POST /api/courses/audit/run-tests -> ${data.aprobados}/${data.total} aprobadas`;
  });

  // 8. Export permission matrix (FREE / PREMIUM / PRO / ADMIN)
  await runCase('8_export_permissions_matrix', async () => {
    for (const fmt of EXPORT_FORMATS) {
      assert.equal(
        checkExportPermission({ planId: 'free', plan: DEFAULT_PLANS.free, isAdmin: false, format: fmt }).allowed,
        false,
        `FREE no debe permitir ${fmt}`
      );
      assert.equal(
        checkExportPermission({ planId: 'pro', plan: DEFAULT_PLANS.pro, isAdmin: false, format: fmt }).allowed,
        true,
        `PRO debe permitir ${fmt}`
      );
      assert.equal(
        checkExportPermission({ planId: 'free', plan: DEFAULT_PLANS.free, isAdmin: true, format: fmt }).allowed,
        true,
        `Admin debe permitir ${fmt}`
      );
    }
    for (const fmt of ['pdf', 'docx', 'pptx'] as const) {
      assert.equal(
        checkExportPermission({ planId: 'premium', plan: DEFAULT_PLANS.premium, isAdmin: false, format: fmt }).allowed,
        true,
        `PREMIUM debe permitir ${fmt}`
      );
    }
    assert.equal(
      checkExportPermission({ planId: 'premium', plan: DEFAULT_PLANS.premium, isAdmin: false, format: 'scorm' }).allowed,
      false,
      'PREMIUM no debe permitir SCORM'
    );
    return 'Matriz verificada: FREE ninguno, PREMIUM PDF/DOCX/PPTX, PRO/Admin PDF/DOCX/PPTX/SCORM';
  });

  // 9. Studio D1 ownership, restricted email access, non-leakage & export logs
  await runCase('9_studio_ownership_and_access', async () => {
    const sample = JSON.parse(JSON.stringify(DEMO_COURSES[0].course));
    sample.estudio = {
      modalidad: 'corporativo',
      organizacion: 'Equipo Demo',
      alumnosAutorizados: ['alumno@empresa.com'],
    };

    const created = await upsertPublishedCourseInD1(db, {
      id: 'pub_test_001',
      ownerUid: 'owner_uid_1',
      ownerEmail: 'profe@empresa.com',
      ownerName: 'Profe Uno',
      isAdmin: false,
      course: sample,
      modalidad: 'corporativo',
      organizacion: 'Equipo Demo',
      status: 'published',
      accessMode: 'restricted',
      allowedEmails: ['alumno@empresa.com'],
    });
    assert.equal(created.ok, true);

    // Non-owner cannot overwrite or change access or delete
    const steal = await upsertPublishedCourseInD1(db, {
      id: 'pub_test_001',
      ownerUid: 'intruder_uid',
      ownerEmail: 'intruder@empresa.com',
      isAdmin: false,
      course: sample,
      modalidad: 'corporativo',
      organizacion: 'Intruder',
      status: 'published',
      accessMode: 'link',
      allowedEmails: [],
    });
    assert.equal(steal.ok, false);
    if (!steal.ok) assert.equal(steal.status, 403);

    const badAccess = await updatePublishedCourseAccessInD1(db, {
      courseId: 'pub_test_001',
      requesterUid: 'intruder_uid',
      isAdmin: false,
      status: 'archived',
      accessMode: 'private',
      allowedEmails: [],
    });
    assert.equal(badAccess.ok, false);

    // Unauthorized user denied read
    const denied = await getPublishedCourseDetailForViewerInD1(
      db,
      'pub_test_001',
      'stranger_uid',
      'ajeno@empresa.com',
      true,
      false
    );
    assert.equal(denied.ok, false);
    if (!denied.ok) assert.equal(denied.status, 403);

    // Authorized student can read BUT NEVER sees allowedEmails list
    const allowed = await getPublishedCourseDetailForViewerInD1(
      db,
      'pub_test_001',
      'student_uid',
      'alumno@empresa.com',
      true,
      false
    );
    assert.equal(allowed.ok, true);
    if (allowed.ok) {
      assert.equal(allowed.detail.isOwner, false);
      assert.equal(allowed.detail.allowedEmails, undefined);
      assert.equal(allowed.detail.course.estudio?.alumnosAutorizados, undefined);
    }

    const sharedList = await listSharedCoursesForUserInD1(db, 'student_uid', 'alumno@empresa.com', true, false);
    assert.equal(sharedList.length, 1);
    assert.equal(sharedList[0].allowedEmails, undefined);

    // Export logs persistence
    await recordExportLogInD1(db, {
      uid: 'owner_uid_1',
      email: 'profe@empresa.com',
      planId: 'pro',
      courseId: 'pub_test_001',
      courseTitle: sample.titulo,
      format: 'pdf',
      status: 'ok',
      sizeBytes: 12345,
    });
    const logs = await listUserExportLogsInD1(db, 'owner_uid_1');
    assert.equal(logs.length, 1);
    assert.equal(logs[0].format, 'pdf');

    // Clean delete by owner only
    const delDenied = await deletePublishedCourseInD1(db, 'pub_test_001', 'intruder_uid', false);
    assert.equal(delDenied.ok, false);
    const delOk = await deletePublishedCourseInD1(db, 'pub_test_001', 'owner_uid_1', false);
    assert.equal(delOk.ok, true);
    return 'Aislamiento D1 verificado: propiedad 403, allowlist sin fugas y registro export_logs ok';
  });

  // 10. Real binary generation and structural validation for PDF, DOCX, PPTX, SCORM
  await runCase('10_real_export_binaries', async () => {
    const tmpDir = fs.mkdtempSync(path.join(os.tmpdir(), 'profesoria-exp-'));
    try {
      const course = DEMO_COURSES[0].course;

      // PDF
      const pdf = await generateCourseExport(course, 'pdf', { ownerName: 'Docente Test', includeAnswerKey: true });
      assert.ok(pdf.bytes.byteLength > 5000, `PDF demasiado pequeño: ${pdf.bytes.byteLength}`);
      const pdfHead = new TextDecoder().decode(pdf.bytes.slice(0, 5));
      assert.equal(pdfHead, '%PDF-');

      // DOCX, PPTX, SCORM ZIP validation + XML well-formedness + SCORM JS syntax check
      const summary: string[] = [`PDF=${pdf.bytes.byteLength}B`];
      for (const fmt of ['docx', 'pptx', 'scorm'] as const) {
        const exp = await generateCourseExport(course, fmt, { ownerName: 'Docente Test', includeAnswerKey: true });
        assert.ok(exp.bytes.byteLength > 1000, `${fmt} demasiado pequeño`);
        const filePath = path.join(tmpDir, `out.${exp.extension}`);
        fs.writeFileSync(filePath, exp.bytes);

        // Verify zip integrity
        execFileSync('unzip', ['-t', filePath], { stdio: 'pipe' });

        // Verify every .xml file inside parses cleanly with Python ElementTree
        execFileSync(
          'python3',
          [
            '-c',
            `import sys, zipfile, xml.etree.ElementTree as ET\nz = zipfile.ZipFile(sys.argv[1])\nxmls = [n for n in z.namelist() if n.endswith('.xml')]\nassert len(xmls) > 0\nfor n in xmls:\n    ET.fromstring(z.read(n))\n`,
            filePath,
          ],
          { stdio: 'pipe' }
        );

        if (fmt === 'scorm') {
          const extractDir = path.join(tmpDir, 'scorm');
          fs.mkdirSync(extractDir, { recursive: true });
          execFileSync('unzip', ['-o', filePath, '-d', extractDir], { stdio: 'pipe' });
          assert.ok(fs.existsSync(path.join(extractDir, 'imsmanifest.xml')));
          assert.ok(fs.existsSync(path.join(extractDir, 'scorm-api.js')));
          execFileSync(process.execPath, ['--check', path.join(extractDir, 'scorm-api.js')], { stdio: 'pipe' });
          const html = fs.readFileSync(path.join(extractDir, 'index.html'), 'utf8');
          const scriptMatches = [...html.matchAll(/<script(?:\s[^>]*)?>([\s\S]*?)<\/script>/gi)].filter(
            (m) => m[1] && m[1].trim().length > 0 && !/application\/json/i.test(m[0])
          );
          for (let i = 0; i < scriptMatches.length; i++) {
            const jsFile = path.join(tmpDir, `scorm-inline-${i}.js`);
            fs.writeFileSync(jsFile, scriptMatches[i][1]);
            execFileSync(process.execPath, ['--check', jsFile], { stdio: 'pipe' });
          }
        }
        summary.push(`${fmt.toUpperCase()}=${exp.bytes.byteLength}B`);
      }

      return `Binarios reales válidos (${summary.join(', ')}) + unzip/XML/JS checks ok`;
    } finally {
      fs.rmSync(tmpDir, { recursive: true, force: true });
    }
  });

  console.log(JSON.stringify(results, null, 2));
  const failed = results.filter((r) => !r.passed).length;
  if (failed > 0) process.exit(1);
}

main().catch((err) => {
  console.error(err);
  process.exit(1);
});
