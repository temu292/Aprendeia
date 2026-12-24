import {
  collection,
  deleteDoc,
  doc,
  getDoc,
  getDocs,
  limit,
  orderBy,
  query,
  serverTimestamp,
  setDoc,
  Timestamp,
  updateDoc,
  where,
} from 'firebase/firestore';
import { db, handleFirestoreError, OperationType } from './firebase';
import {
  BOOTSTRAP_ADMIN_EMAIL,
  DEFAULT_PLANS,
  PLAN_ORDER,
  sanitizeCourseId,
} from './saasDefaults';
import type {
  ActivityEvent,
  ActivityEventType,
  PaymentRecord,
  PlanConfig,
  PlanId,
  ProfileType,
  SavedCourseRecord,
  SubscriptionRecord,
  UserProfile,
} from '../types/saas';
import type { CourseProgressState, GeneratedCourse } from '../types/course';
import { calculateCourseProgressPercent } from './storage';

function toIso(value: unknown): string {
  if (value instanceof Timestamp) return value.toDate().toISOString();
  if (value && typeof value === 'object' && 'toDate' in value && typeof (value as { toDate: () => Date }).toDate === 'function') {
    return (value as { toDate: () => Date }).toDate().toISOString();
  }
  if (typeof value === 'string' && value.length > 0) return value;
  return new Date().toISOString();
}

function toOptionalIso(value: unknown): string | null {
  if (value == null) return null;
  return toIso(value);
}

/**
 * Strips undefined values recursively because Firestore rejects `undefined` properties.
 */
function stripUndefined<T>(input: T): T {
  if (Array.isArray(input)) {
    return input.map((item) => stripUndefined(item)) as unknown as T;
  }
  if (input && typeof input === 'object' && !(input instanceof Date) && !(input instanceof Timestamp)) {
    const out: Record<string, unknown> = {};
    for (const [k, v] of Object.entries(input as Record<string, unknown>)) {
      if (v !== undefined) {
        out[k] = stripUndefined(v);
      }
    }
    return out as T;
  }
  return input;
}

function mapUserProfile(data: Record<string, unknown>, uid: string): UserProfile {
  return {
    uid: String(data.uid ?? uid),
    email: String(data.email ?? ''),
    displayName: String(data.displayName ?? 'Usuario'),
    profileType: data.profileType === 'emprendedor' ? 'emprendedor' : 'estudiante',
    role: data.role === 'admin' ? 'admin' : 'user',
    planId: data.planId === 'premium' || data.planId === 'pro' ? data.planId : 'free',
    privacyAcceptedAt: toOptionalIso(data.privacyAcceptedAt),
    deletionRequestedAt: toOptionalIso(data.deletionRequestedAt),
    createdAt: toIso(data.createdAt),
    updatedAt: toIso(data.updatedAt),
  };
}

function mapSubscription(data: Record<string, unknown>, uid: string): SubscriptionRecord {
  const providerRaw = data.provider;
  const statusRaw = data.status;
  return {
    uid: String(data.uid ?? uid),
    planId: data.planId === 'premium' || data.planId === 'pro' ? data.planId : 'free',
    status:
      statusRaw === 'active' ||
      statusRaw === 'trialing' ||
      statusRaw === 'past_due' ||
      statusRaw === 'canceled'
        ? statusRaw
        : 'free',
    provider: providerRaw === 'stripe' || providerRaw === 'paypal' ? providerRaw : 'none',
    providerCustomerId:
      typeof data.providerCustomerId === 'string' ? data.providerCustomerId : undefined,
    providerSubscriptionId:
      typeof data.providerSubscriptionId === 'string' ? data.providerSubscriptionId : undefined,
    currentPeriodStart: toOptionalIso(data.currentPeriodStart) ?? undefined,
    currentPeriodEnd: toOptionalIso(data.currentPeriodEnd) ?? undefined,
    cancelAtPeriodEnd: Boolean(data.cancelAtPeriodEnd),
    lastPaymentFailureAt: toOptionalIso(data.lastPaymentFailureAt) ?? undefined,
    updatedAt: toIso(data.updatedAt),
  };
}

function mapPlanConfig(data: Record<string, unknown>, planId: PlanId): PlanConfig {
  const base = DEFAULT_PLANS[planId];
  const rawLim = (data.limites && typeof data.limites === 'object' ? data.limites : {}) as Record<string, unknown>;
  const rawCar = (data.caracteristicas && typeof data.caracteristicas === 'object'
    ? data.caracteristicas
    : {}) as Record<string, unknown>;
  return {
    id: planId,
    nombre: typeof data.nombre === 'string' ? data.nombre : base.nombre,
    descripcion: typeof data.descripcion === 'string' ? data.descripcion : base.descripcion,
    precioMensualEur:
      typeof data.precioMensualEur === 'number' ? data.precioMensualEur : base.precioMensualEur,
    destacado: typeof data.destacado === 'boolean' ? data.destacado : base.destacado,
    activo: typeof data.activo === 'boolean' ? data.activo : base.activo,
    limites: {
      cursosMes: typeof rawLim.cursosMes === 'number' ? rawLim.cursosMes : base.limites.cursosMes,
      maxCursosGuardados:
        typeof rawLim.maxCursosGuardados === 'number'
          ? rawLim.maxCursosGuardados
          : base.limites.maxCursosGuardados,
      mensajesTutorMes:
        typeof rawLim.mensajesTutorMes === 'number'
          ? rawLim.mensajesTutorMes
          : base.limites.mensajesTutorMes,
      evaluacionesMes:
        typeof rawLim.evaluacionesMes === 'number'
          ? rawLim.evaluacionesMes
          : base.limites.evaluacionesMes,
      auditoriasMes:
        typeof rawLim.auditoriasMes === 'number' ? rawLim.auditoriasMes : base.limites.auditoriasMes,
      presentacionesMes:
        typeof rawLim.presentacionesMes === 'number'
          ? rawLim.presentacionesMes
          : base.limites.presentacionesMes,
      entradasPortfolioVisibles:
        typeof rawLim.entradasPortfolioVisibles === 'number'
          ? rawLim.entradasPortfolioVisibles
          : base.limites.entradasPortfolioVisibles,
    },
    caracteristicas: {
      cursosPersonalizados:
        typeof rawCar.cursosPersonalizados === 'boolean'
          ? rawCar.cursosPersonalizados
          : base.caracteristicas.cursosPersonalizados,
      cursosDemo:
        typeof rawCar.cursosDemo === 'boolean' ? rawCar.cursosDemo : base.caracteristicas.cursosDemo,
      evaluacionesAvanzadas:
        typeof rawCar.evaluacionesAvanzadas === 'boolean'
          ? rawCar.evaluacionesAvanzadas
          : base.caracteristicas.evaluacionesAvanzadas,
      portfolioCompleto:
        typeof rawCar.portfolioCompleto === 'boolean'
          ? rawCar.portfolioCompleto
          : base.caracteristicas.portfolioCompleto,
      auditoriaCursos:
        typeof rawCar.auditoriaCursos === 'boolean'
          ? rawCar.auditoriaCursos
          : base.caracteristicas.auditoriaCursos,
      exportacionCursos:
        typeof rawCar.exportacionCursos === 'boolean'
          ? rawCar.exportacionCursos
          : base.caracteristicas.exportacionCursos,
      informesAdicionales:
        typeof rawCar.informesAdicionales === 'boolean'
          ? rawCar.informesAdicionales
          : base.caracteristicas.informesAdicionales,
    },
    updatedAt: toOptionalIso(data.updatedAt) ?? undefined,
  };
}

export async function ensureUserDocuments(params: {
  uid: string;
  email: string;
  displayName: string;
  emailVerified: boolean;
  defaultProfileType?: ProfileType;
}): Promise<{ profile: UserProfile; subscription: SubscriptionRecord }> {
  const userPath = `users/${params.uid}`;
  const subPath = `subscriptions/${params.uid}`;
  const userRef = doc(db, 'users', params.uid);
  const subRef = doc(db, 'subscriptions', params.uid);

  let profile: UserProfile;
  try {
    const snap = await getDoc(userRef);
    if (snap.exists()) {
      profile = mapUserProfile(snap.data() as Record<string, unknown>, params.uid);
    } else {
      const safeName = (params.displayName || params.email.split('@')[0] || 'Usuario')
        .trim()
        .slice(0, 120);
      const isBootstrapAdmin =
        params.emailVerified && params.email.toLowerCase() === BOOTSTRAP_ADMIN_EMAIL.toLowerCase();
      await setDoc(userRef, {
        uid: params.uid,
        email: params.email,
        displayName: safeName,
        profileType: params.defaultProfileType ?? 'estudiante',
        role: isBootstrapAdmin ? 'admin' : 'user',
        planId: 'free',
        privacyAcceptedAt: serverTimestamp(),
        deletionRequestedAt: null,
        createdAt: serverTimestamp(),
        updatedAt: serverTimestamp(),
      });
      const createdSnap = await getDoc(userRef);
      profile = mapUserProfile((createdSnap.data() ?? {}) as Record<string, unknown>, params.uid);
    }
  } catch (error) {
    handleFirestoreError(error, OperationType.WRITE, userPath);
  }

  let subscription: SubscriptionRecord;
  try {
    const subSnap = await getDoc(subRef);
    if (subSnap.exists()) {
      subscription = mapSubscription(subSnap.data() as Record<string, unknown>, params.uid);
    } else {
      await setDoc(subRef, {
        uid: params.uid,
        planId: 'free',
        status: 'free',
        provider: 'none',
        cancelAtPeriodEnd: false,
        updatedAt: serverTimestamp(),
      });
      const createdSub = await getDoc(subRef);
      subscription = mapSubscription((createdSub.data() ?? {}) as Record<string, unknown>, params.uid);
    }
  } catch (error) {
    handleFirestoreError(error, OperationType.WRITE, subPath);
  }

  return { profile, subscription };
}

export async function updateUserProfileBasics(
  uid: string,
  updates: {
    displayName?: string;
    profileType?: ProfileType;
    acceptPrivacy?: boolean;
    requestDeletion?: boolean;
  }
): Promise<void> {
  const path = `users/${uid}`;
  try {
    const payload: Record<string, unknown> = {
      updatedAt: serverTimestamp(),
    };
    if (typeof updates.displayName === 'string' && updates.displayName.trim()) {
      payload.displayName = updates.displayName.trim().slice(0, 120);
    }
    if (updates.profileType === 'estudiante' || updates.profileType === 'emprendedor') {
      payload.profileType = updates.profileType;
    }
    if (updates.acceptPrivacy) {
      payload.privacyAcceptedAt = serverTimestamp();
    }
    if (updates.requestDeletion === true) {
      payload.deletionRequestedAt = serverTimestamp();
    } else if (updates.requestDeletion === false) {
      payload.deletionRequestedAt = null;
    }
    await updateDoc(doc(db, 'users', uid), payload);
  } catch (error) {
    handleFirestoreError(error, OperationType.UPDATE, path);
  }
}

export async function fetchPlansCatalog(): Promise<Record<PlanId, PlanConfig>> {
  const result: Record<PlanId, PlanConfig> = {
    free: { ...DEFAULT_PLANS.free },
    premium: { ...DEFAULT_PLANS.premium },
    pro: { ...DEFAULT_PLANS.pro },
  };
  try {
    const snap = await getDocs(query(collection(db, 'plans'), limit(10)));
    snap.forEach((docSnap) => {
      const id = docSnap.id as PlanId;
      if (PLAN_ORDER.includes(id)) {
        result[id] = mapPlanConfig(docSnap.data() as Record<string, unknown>, id);
      }
    });
  } catch (error) {
    // Graceful fallback to defaults on public pricing read if rules/offline fail temporarily
    console.warn('No se pudo leer catálogo de planes en Firestore, usando valores base:', error);
  }
  return result;
}

export async function savePlanConfig(plan: PlanConfig): Promise<void> {
  const path = `plans/${plan.id}`;
  try {
    await setDoc(doc(db, 'plans', plan.id), {
      id: plan.id,
      nombre: plan.nombre.trim().slice(0, 60),
      descripcion: plan.descripcion.trim().slice(0, 280),
      precioMensualEur: Math.max(0, Math.min(9999, Number(plan.precioMensualEur) || 0)),
      destacado: Boolean(plan.destacado),
      activo: Boolean(plan.activo),
      limites: {
        cursosMes: Math.max(0, Math.min(10000, Math.round(Number(plan.limites.cursosMes) || 0))),
        maxCursosGuardados: Math.max(
          0,
          Math.min(10000, Math.round(Number(plan.limites.maxCursosGuardados) || 0))
        ),
        mensajesTutorMes: Math.max(
          0,
          Math.min(100000, Math.round(Number(plan.limites.mensajesTutorMes) || 0))
        ),
        evaluacionesMes: Math.max(
          0,
          Math.min(100000, Math.round(Number(plan.limites.evaluacionesMes) || 0))
        ),
        auditoriasMes: Math.max(
          0,
          Math.min(10000, Math.round(Number(plan.limites.auditoriasMes) || 0))
        ),
        presentacionesMes: Math.max(
          0,
          Math.min(10000, Math.round(Number(plan.limites.presentacionesMes) || 0))
        ),
        entradasPortfolioVisibles: Math.max(
          0,
          Math.min(10000, Math.round(Number(plan.limites.entradasPortfolioVisibles) || 0))
        ),
      },
      caracteristicas: {
        cursosPersonalizados: Boolean(plan.caracteristicas.cursosPersonalizados),
        cursosDemo: Boolean(plan.caracteristicas.cursosDemo),
        evaluacionesAvanzadas: Boolean(plan.caracteristicas.evaluacionesAvanzadas),
        portfolioCompleto: Boolean(plan.caracteristicas.portfolioCompleto),
        auditoriaCursos: Boolean(plan.caracteristicas.auditoriaCursos),
        exportacionCursos: Boolean(plan.caracteristicas.exportacionCursos),
        informesAdicionales: Boolean(plan.caracteristicas.informesAdicionales),
      },
      updatedAt: serverTimestamp(),
    });
  } catch (error) {
    handleFirestoreError(error, OperationType.WRITE, path);
  }
}

export async function listUserCourses(uid: string): Promise<SavedCourseRecord[]> {
  const path = `users/${uid}/courses`;
  try {
    const q = query(collection(db, 'users', uid, 'courses'), orderBy('updatedAt', 'desc'), limit(50));
    const snap = await getDocs(q);
    return snap.docs.map((d) => {
      const data = d.data() as Record<string, unknown>;
      return {
        courseId: String(data.courseId ?? d.id),
        ownerUid: String(data.ownerUid ?? uid),
        titulo: String(data.titulo ?? 'Curso sin título'),
        subtitulo: typeof data.subtitulo === 'string' ? data.subtitulo : '',
        nivel: typeof data.nivel === 'string' ? data.nivel : '',
        duracionEstimada: typeof data.duracionEstimada === 'string' ? data.duracionEstimada : '',
        proyectoTitulo: typeof data.proyectoTitulo === 'string' ? data.proyectoTitulo : '',
        esDemo: Boolean(data.esDemo),
        percent: typeof data.percent === 'number' ? data.percent : 0,
        completedLessons: typeof data.completedLessons === 'number' ? data.completedLessons : 0,
        totalLessons: typeof data.totalLessons === 'number' ? data.totalLessons : 0,
        payload: data.payload as GeneratedCourse,
        progress: data.progress as CourseProgressState,
        createdAt: toIso(data.createdAt),
        updatedAt: toIso(data.updatedAt),
      };
    });
  } catch (error) {
    handleFirestoreError(error, OperationType.LIST, path);
  }
}

export async function upsertUserCourse(params: {
  uid: string;
  courseId: string;
  course: GeneratedCourse;
  progress: CourseProgressState;
  esDemo: boolean;
  isNew?: boolean;
}): Promise<string> {
  const safeId = sanitizeCourseId(params.courseId);
  const path = `users/${params.uid}/courses/${safeId}`;
  const docRef = doc(db, 'users', params.uid, 'courses', safeId);
  const stats = calculateCourseProgressPercent(params.course, params.progress);

  const commonFields = {
    titulo: (params.course.titulo || 'Curso').slice(0, 220),
    subtitulo: (params.course.subtitulo || '').slice(0, 360),
    nivel: (params.course.nivel || '').slice(0, 60),
    duracionEstimada: (params.course.duracionEstimada || '').slice(0, 80),
    proyectoTitulo: (params.course.proyectoIntegrador?.titulo || '').slice(0, 220),
    percent: stats.percent,
    completedLessons: stats.completedLessons,
    totalLessons: stats.totalLessons,
    payload: stripUndefined(params.course),
    progress: stripUndefined(params.progress),
    updatedAt: serverTimestamp(),
  };

  try {
    const existing = params.isNew ? null : await getDoc(docRef);
    if (existing && existing.exists()) {
      await updateDoc(docRef, commonFields);
    } else {
      await setDoc(docRef, {
        courseId: safeId,
        ownerUid: params.uid,
        esDemo: Boolean(params.esDemo),
        ...commonFields,
        createdAt: serverTimestamp(),
      });
    }
    return safeId;
  } catch (error) {
    handleFirestoreError(error, OperationType.WRITE, path);
  }
}

export async function deleteUserCourse(uid: string, courseId: string): Promise<void> {
  const safeId = sanitizeCourseId(courseId);
  const path = `users/${uid}/courses/${safeId}`;
  try {
    await deleteDoc(doc(db, 'users', uid, 'courses', safeId));
  } catch (error) {
    handleFirestoreError(error, OperationType.DELETE, path);
  }
}

export async function recordActivityEvent(
  uid: string,
  tipo: ActivityEventType,
  titulo: string,
  detalle?: string
): Promise<void> {
  const eventId = `ev_${Date.now()}_${Math.random().toString(36).slice(2, 8)}`;
  const path = `users/${uid}/activity/${eventId}`;
  try {
    await setDoc(doc(db, 'users', uid, 'activity', eventId), {
      eventId,
      ownerUid: uid,
      tipo,
      titulo: titulo.slice(0, 180),
      detalle: detalle ? detalle.slice(0, 400) : '',
      createdAt: serverTimestamp(),
    });
  } catch (error) {
    // Do not interrupt user learning flows if logging encounters a transient error
    console.warn(`No se pudo registrar evento de actividad (${path}):`, error);
  }
}

export async function listUserActivity(uid: string, maxItems = 30): Promise<ActivityEvent[]> {
  const path = `users/${uid}/activity`;
  try {
    const q = query(
      collection(db, 'users', uid, 'activity'),
      orderBy('createdAt', 'desc'),
      limit(Math.min(maxItems, 50))
    );
    const snap = await getDocs(q);
    return snap.docs.map((d) => {
      const data = d.data() as Record<string, unknown>;
      return {
        eventId: String(data.eventId ?? d.id),
        ownerUid: String(data.ownerUid ?? uid),
        tipo: data.tipo as ActivityEventType,
        titulo: String(data.titulo ?? ''),
        detalle: typeof data.detalle === 'string' ? data.detalle : undefined,
        createdAt: toIso(data.createdAt),
      };
    });
  } catch (error) {
    handleFirestoreError(error, OperationType.LIST, path);
  }
}

export async function listUserPayments(uid: string): Promise<PaymentRecord[]> {
  const path = 'payments';
  try {
    const q = query(collection(db, 'payments'), where('uid', '==', uid), limit(50));
    const snap = await getDocs(q);
    return snap.docs
      .map((d) => {
        const data = d.data() as Record<string, unknown>;
        return {
          paymentId: String(data.paymentId ?? d.id),
          uid: String(data.uid ?? uid),
          planId: (data.planId === 'premium' || data.planId === 'pro' ? data.planId : 'free') as PlanId,
          amountCents: Number(data.amountCents ?? 0),
          currency: data.currency === 'USD' ? 'USD' : 'EUR',
          status:
            data.status === 'succeeded' ||
            data.status === 'failed' ||
            data.status === 'refunded'
              ? data.status
              : 'pending',
          provider: data.provider === 'paypal' ? 'paypal' : 'stripe',
          providerRef: typeof data.providerRef === 'string' ? data.providerRef : undefined,
          occurredAt: toIso(data.occurredAt),
        } satisfies PaymentRecord;
      })
      .sort((a, b) => new Date(b.occurredAt).getTime() - new Date(a.occurredAt).getTime());
  } catch (error) {
    handleFirestoreError(error, OperationType.LIST, path);
  }
}

export async function exportPersonalDataBundle(uid: string): Promise<Record<string, unknown>> {
  const [userSnap, subSnap, courses, activity, payments] = await Promise.all([
    getDoc(doc(db, 'users', uid)),
    getDoc(doc(db, 'subscriptions', uid)),
    listUserCourses(uid),
    listUserActivity(uid, 50),
    listUserPayments(uid),
  ]);
  return {
    exportadoEn: new Date().toISOString(),
    perfil: userSnap.exists() ? mapUserProfile(userSnap.data() as Record<string, unknown>, uid) : null,
    suscripcion: subSnap.exists() ? mapSubscription(subSnap.data() as Record<string, unknown>, uid) : null,
    cursos: courses,
    actividad: activity,
    pagos: payments,
  };
}

export async function deletePersonalAccountData(uid: string): Promise<void> {
  const [courses, activity] = await Promise.all([
    listUserCourses(uid),
    listUserActivity(uid, 50),
  ]);
  await Promise.all([
    ...courses.map((c) => deleteUserCourse(uid, c.courseId)),
    ...activity.map((ev) => deleteDoc(doc(db, 'users', uid, 'activity', ev.eventId))),
  ]);
  await deleteDoc(doc(db, 'users', uid));
}

// ---------------------------------------------------------------------------
// Admin Operations (protected by firestore.rules isAdmin())
// ---------------------------------------------------------------------------
export async function adminListAllUsers(): Promise<UserProfile[]> {
  const path = 'users';
  try {
    const snap = await getDocs(query(collection(db, 'users'), limit(100)));
    return snap.docs.map((d) => mapUserProfile(d.data() as Record<string, unknown>, d.id));
  } catch (error) {
    handleFirestoreError(error, OperationType.LIST, path);
  }
}

export async function adminListAllSubscriptions(): Promise<SubscriptionRecord[]> {
  const path = 'subscriptions';
  try {
    const snap = await getDocs(query(collection(db, 'subscriptions'), limit(100)));
    return snap.docs.map((d) => mapSubscription(d.data() as Record<string, unknown>, d.id));
  } catch (error) {
    handleFirestoreError(error, OperationType.LIST, path);
  }
}

export async function adminUpdateUserPlan(uid: string, planId: PlanId): Promise<void> {
  const userPath = `users/${uid}`;
  const subPath = `subscriptions/${uid}`;
  try {
    await updateDoc(doc(db, 'users', uid), {
      planId,
      updatedAt: serverTimestamp(),
    });
  } catch (error) {
    handleFirestoreError(error, OperationType.UPDATE, userPath);
  }
  try {
    const subRef = doc(db, 'subscriptions', uid);
    const snap = await getDoc(subRef);
    const status = planId === 'free' ? 'free' : 'active';
    if (snap.exists()) {
      await updateDoc(subRef, {
        planId,
        status,
        updatedAt: serverTimestamp(),
      });
    } else {
      await setDoc(subRef, {
        uid,
        planId,
        status,
        provider: 'none',
        cancelAtPeriodEnd: false,
        updatedAt: serverTimestamp(),
      });
    }
  } catch (error) {
    handleFirestoreError(error, OperationType.WRITE, subPath);
  }
}
