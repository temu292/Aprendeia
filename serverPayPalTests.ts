import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import {
  getServerBillingOverview,
  hasProcessedWebhookEvent,
  isTrustedPayPalCertUrl,
  markWebhookEventProcessed,
  parsePayPalWebhookEvent,
  recordServerBillingEvent,
  verifyPayPalWebhookSignature,
} from './serverBillingAdapter.ts';

interface TestCaseOutcome {
  id: string;
  nombre: string;
  estado: 'APROBADA' | 'FALLIDA' | 'PENDIENTE';
  detalle: string;
}

async function runSuite(): Promise<TestCaseOutcome[]> {
  const tmpDir = fs.mkdtempSync(path.join(os.tmpdir(), 'profesoria-paypal-test-'));
  const prevDir = process.env.SAAS_DATA_DIR;
  const prevPrem = process.env.PAYPAL_PLAN_ID_PREMIUM;
  const prevPro = process.env.PAYPAL_PLAN_ID_PRO;
  const prevClientId = process.env.PAYPAL_CLIENT_ID;
  const prevSecret = process.env.PAYPAL_CLIENT_SECRET;
  const prevWebhookId = process.env.PAYPAL_WEBHOOK_ID;
  const prevFetch = globalThis.fetch;

  process.env.SAAS_DATA_DIR = tmpDir;
  process.env.PAYPAL_PLAN_ID_PREMIUM = 'P-PREMIUM-LIVE-TEST';
  process.env.PAYPAL_PLAN_ID_PRO = 'P-PRO-LIVE-TEST';

  const outcomes: TestCaseOutcome[] = [];
  const check = async (id: string, nombre: string, fn: () => Promise<string> | string) => {
    try {
      const detalle = await fn();
      outcomes.push({ id, nombre, estado: 'APROBADA', detalle });
    } catch (err) {
      outcomes.push({
        id,
        nombre,
        estado: 'FALLIDA',
        detalle: err instanceof Error ? err.message : String(err),
      });
    }
  };

  try {
    await check('1_activacion', 'Activación de suscripción (PREMIUM y PRO)', () => {
      const prem = parsePayPalWebhookEvent(
        JSON.stringify({
          id: 'WH-ACT-PREM',
          event_type: 'BILLING.SUBSCRIPTION.ACTIVATED',
          create_time: '2026-12-24T10:00:00Z',
          resource: {
            id: 'I-SUB-PREM-01',
            plan_id: 'P-PREMIUM-LIVE-TEST',
            custom_id: 'uid_alumno_01',
            subscriber: { payer_id: 'PAYER-01' },
          },
        })
      );
      assert.ok(prem);
      assert.equal(prem.type, 'subscription.activated');
      assert.equal(prem.uid, 'uid_alumno_01');
      assert.equal(prem.planId, 'premium');
      assert.equal(prem.status, 'active');
      recordServerBillingEvent(prem);
      markWebhookEventProcessed(prem);

      const pro = parsePayPalWebhookEvent(
        JSON.stringify({
          id: 'WH-ACT-PRO',
          event_type: 'BILLING.SUBSCRIPTION.ACTIVATED',
          create_time: '2026-12-24T10:05:00Z',
          resource: {
            id: 'I-SUB-PRO-01',
            plan_id: 'P-PRO-LIVE-TEST',
            custom_id: 'uid_emprendedor_02',
          },
        })
      );
      assert.ok(pro);
      assert.equal(pro.planId, 'pro');
      recordServerBillingEvent(pro);
      markWebhookEventProcessed(pro);
      return 'PREMIUM y PRO mapeados únicamente mediante PAYPAL_PLAN_ID_* del servidor.';
    });

    await check('2_renovacion', 'Renovación mensual por billing_agreement_id', () => {
      const rawRenewal = parsePayPalWebhookEvent(
        JSON.stringify({
          id: 'WH-REN-01',
          event_type: 'PAYMENT.SALE.COMPLETED',
          create_time: '2027-01-24T10:00:00Z',
          resource: {
            id: 'SALE-REN-01',
            billing_agreement_id: 'I-SUB-PREM-01',
            amount: { total: '14.00', currency: 'EUR' },
          },
        })
      );
      assert.ok(rawRenewal);
      assert.equal(rawRenewal.uid, undefined);
      const resolved = recordServerBillingEvent(rawRenewal);
      assert.equal(resolved.uid, 'uid_alumno_01');
      assert.equal(resolved.planId, 'premium');
      assert.equal(resolved.amountCents, 1400);
      assert.equal(resolved.currency, 'EUR');
      markWebhookEventProcessed(resolved);
      return 'Renovación vinculada correctamente al uid_alumno_01 (plan premium, 14,00 EUR).';
    });

    await check('3_cancelacion', 'Cancelación de suscripción', () => {
      const cancel = parsePayPalWebhookEvent(
        JSON.stringify({
          id: 'WH-CAN-01',
          event_type: 'BILLING.SUBSCRIPTION.CANCELLED',
          create_time: '2027-02-01T09:00:00Z',
          resource: { id: 'I-SUB-PRO-01' },
        })
      );
      assert.ok(cancel);
      const resolved = recordServerBillingEvent(cancel);
      assert.equal(resolved.uid, 'uid_emprendedor_02');
      assert.equal(resolved.planId, 'free');
      assert.equal(resolved.status, 'canceled');
      assert.equal(resolved.cancelAtPeriodEnd, true);
      return 'Suscripción cancelada y plan degradado a FREE con cancelAtPeriodEnd=true.';
    });

    await check('4_pago_fallido', 'Pago fallido (past_due)', () => {
      const failed = parsePayPalWebhookEvent(
        JSON.stringify({
          id: 'WH-FAIL-01',
          event_type: 'BILLING.SUBSCRIPTION.PAYMENT.FAILED',
          create_time: '2027-02-24T11:00:00Z',
          resource: { id: 'I-SUB-PREM-01' },
        })
      );
      assert.ok(failed);
      const resolved = recordServerBillingEvent(failed);
      assert.equal(resolved.uid, 'uid_alumno_01');
      assert.equal(resolved.status, 'past_due');
      return 'Fallo de cobro registrado en estado past_due con fecha del fallo.';
    });

    await check('5_reembolso', 'Reembolso (PAYMENT.SALE.REFUNDED)', () => {
      const refund = parsePayPalWebhookEvent(
        JSON.stringify({
          id: 'WH-REF-01',
          event_type: 'PAYMENT.SALE.REFUNDED',
          create_time: '2027-02-25T12:00:00Z',
          resource: {
            id: 'REFUND-01',
            billing_agreement_id: 'I-SUB-PREM-01',
            amount: { total: '14.00', currency: 'EUR' },
          },
        })
      );
      assert.ok(refund);
      const resolved = recordServerBillingEvent(refund);
      assert.equal(resolved.uid, 'uid_alumno_01');
      assert.equal(resolved.type, 'payment.refunded');
      assert.equal(resolved.planId, 'free');
      assert.equal(resolved.status, 'canceled');
      return 'Reembolso procesado, registrado en historial y plan degradado a FREE.';
    });

    await check('6_duplicado', 'Protección de idempotencia ante eventos duplicados', () => {
      assert.equal(hasProcessedWebhookEvent('paypal', 'WH-ACT-PREM'), true);
      assert.equal(hasProcessedWebhookEvent('paypal', 'WH-NO-EXISTE'), false);
      const overview = getServerBillingOverview();
      assert.equal(overview.processedEventsCount, 3);
      return 'El mismo event.id se detecta como duplicado y no se vuelve a procesar.';
    });

    await check('7_plan_desconocido', 'Rechazo seguro de planes desconocidos', () => {
      const unknown = parsePayPalWebhookEvent(
        JSON.stringify({
          id: 'WH-UNK-01',
          event_type: 'BILLING.SUBSCRIPTION.ACTIVATED',
          resource: { id: 'I-SUB-FAKE', plan_id: 'P-UNMAPPED-999', custom_id: 'uid_attacker' },
        })
      );
      assert.ok(unknown);
      assert.equal(unknown.planId, undefined);
      return 'Un plan_id no registrado en el servidor queda en undefined y nunca escala privilegios.';
    });

    await check('8_cert_y_firma_sin_conexion', 'Pérdida de conexión con PayPal y cert_url no confiable', async () => {
      assert.equal(isTrustedPayPalCertUrl('https://evil.example.com/cert.pem'), false);
      assert.equal(isTrustedPayPalCertUrl('http://api.paypal.com/v1/notifications/certs/CERT'), false);
      assert.equal(isTrustedPayPalCertUrl('https://api.paypal.com/v1/notifications/certs/CERT'), true);

      process.env.PAYPAL_CLIENT_ID = 'test-client';
      process.env.PAYPAL_CLIENT_SECRET = 'test-secret';
      process.env.PAYPAL_WEBHOOK_ID = 'WH-ID-TEST';
      globalThis.fetch = async () => {
        throw new Error('Network unreachable simulated');
      };

      const verified = await verifyPayPalWebhookSignature('{"id":"WH-NET-FAIL"}', {
        paypalTransmissionId: 'tx-1',
        paypalTransmissionTime: '2026-12-24T12:00:00Z',
        paypalCertUrl: 'https://api.paypal.com/v1/notifications/certs/CERT',
        paypalAuthAlgo: 'SHA256withRSA',
        paypalTransmissionSig: 'sig-base64',
      });
      assert.equal(verified, false);
      return 'Ante caída de red o cert_url ajena, verifyPayPalWebhookSignature devuelve false (fail-closed).';
    });

    outcomes.push({
      id: '9_firestore_sync',
      nombre: 'Sincronización real de FREE/PREMIUM/PRO en Firestore desde Express',
      estado: 'PENDIENTE',
      detalle:
        'No ejecutada: requiere confirmar un proyecto Firebase propio (con facturación e IAM) y otorgar roles/datastore.user antes de añadir firebase-admin.',
    });
  } finally {
    globalThis.fetch = prevFetch;
    if (prevDir === undefined) delete process.env.SAAS_DATA_DIR;
    else process.env.SAAS_DATA_DIR = prevDir;
    if (prevPrem === undefined) delete process.env.PAYPAL_PLAN_ID_PREMIUM;
    else process.env.PAYPAL_PLAN_ID_PREMIUM = prevPrem;
    if (prevPro === undefined) delete process.env.PAYPAL_PLAN_ID_PRO;
    else process.env.PAYPAL_PLAN_ID_PRO = prevPro;
    if (prevClientId === undefined) delete process.env.PAYPAL_CLIENT_ID;
    else process.env.PAYPAL_CLIENT_ID = prevClientId;
    if (prevSecret === undefined) delete process.env.PAYPAL_CLIENT_SECRET;
    else process.env.PAYPAL_CLIENT_SECRET = prevSecret;
    if (prevWebhookId === undefined) delete process.env.PAYPAL_WEBHOOK_ID;
    else process.env.PAYPAL_WEBHOOK_ID = prevWebhookId;
    fs.rmSync(tmpDir, { recursive: true, force: true });
  }

  return outcomes;
}

runSuite().then((results) => {
  console.log(JSON.stringify(results, null, 2));
  const failed = results.filter((r) => r.estado === 'FALLIDA').length;
  if (failed > 0) process.exit(1);
});
