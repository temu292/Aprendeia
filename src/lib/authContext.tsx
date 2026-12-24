import React, { createContext, useCallback, useContext, useEffect, useMemo, useState } from 'react';
import {
  onAuthStateChanged,
  signInWithPopup,
  signOut as firebaseSignOut,
  type User,
} from 'firebase/auth';
import { auth, googleProvider } from './firebase';
import { BOOTSTRAP_ADMIN_EMAIL, DEFAULT_PLANS } from './saasDefaults';
import {
  ensureUserDocuments,
  fetchPlansCatalog,
  updateUserProfileBasics,
} from './saasService';
import type {
  PlanConfig,
  PlanId,
  ProfileType,
  ServerPaymentView,
  ServerSubscriptionView,
  ServerUserBillingResponse,
  SubscriptionRecord,
  UsageCounters,
  UserProfile,
} from '../types/saas';

interface AuthContextValue {
  authReady: boolean;
  firebaseUser: User | null;
  profile: UserProfile | null;
  subscription: SubscriptionRecord | null;
  serverSubscription: ServerSubscriptionView | null;
  serverPayments: ServerPaymentView[];
  serverStorageEngine: 'cloudflare-d1' | 'local-json' | null;
  plans: Record<PlanId, PlanConfig>;
  usage: UsageCounters | null;
  effectivePlan: PlanConfig;
  isAdmin: boolean;
  authLoading: boolean;
  authError: string | null;
  signInWithGoogle: (preferredProfileType?: ProfileType) => Promise<void>;
  signOut: () => Promise<void>;
  updateProfile: (updates: {
    displayName?: string;
    profileType?: ProfileType;
    acceptPrivacy?: boolean;
    requestDeletion?: boolean;
  }) => Promise<void>;
  refreshPlans: () => Promise<void>;
  refreshUsage: () => Promise<void>;
  refreshProfileState: () => Promise<void>;
  getIdToken: () => Promise<string | null>;
  apiFetch: (input: string, init?: RequestInit) => Promise<Response>;
  clearAuthError: () => void;
}

const AuthContext = createContext<AuthContextValue | null>(null);

export function AuthProvider({ children }: { children: React.ReactNode }) {
  const [authReady, setAuthReady] = useState(false);
  const [firebaseUser, setFirebaseUser] = useState<User | null>(null);
  const [profile, setProfile] = useState<UserProfile | null>(null);
  const [subscription, setSubscription] = useState<SubscriptionRecord | null>(null);
  const [plans, setPlans] = useState<Record<PlanId, PlanConfig>>(DEFAULT_PLANS);
  const [usage, setUsage] = useState<UsageCounters | null>(null);
  const [serverPlanId, setServerPlanId] = useState<PlanId | null>(null);
  const [serverSubscription, setServerSubscription] = useState<ServerSubscriptionView | null>(null);
  const [serverPayments, setServerPayments] = useState<ServerPaymentView[]>([]);
  const [serverStorageEngine, setServerStorageEngine] = useState<
    'cloudflare-d1' | 'local-json' | null
  >(null);
  const [authLoading, setAuthLoading] = useState(false);
  const [authError, setAuthError] = useState<string | null>(null);

  const pendingProfileTypeRef = React.useRef<ProfileType | undefined>(undefined);

  const refreshPlans = useCallback(async () => {
    const loaded = await fetchPlansCatalog();
    setPlans(loaded);
  }, []);

  const getIdToken = useCallback(async (): Promise<string | null> => {
    const current = auth.currentUser;
    if (!current) return null;
    try {
      return await current.getIdToken();
    } catch {
      return null;
    }
  }, []);

  const apiFetch = useCallback(
    async (input: string, init: RequestInit = {}): Promise<Response> => {
      const headers = new Headers(init.headers);
      if (!headers.has('Content-Type') && init.body && typeof init.body === 'string') {
        headers.set('Content-Type', 'application/json');
      }
      const token = await getIdToken();
      if (token) {
        headers.set('Authorization', `Bearer ${token}`);
      }
      return fetch(input, { ...init, headers });
    },
    [getIdToken]
  );

  const refreshUsage = useCallback(async () => {
    if (!auth.currentUser) {
      setUsage(null);
      setServerPlanId(null);
      setServerSubscription(null);
      setServerPayments([]);
      setServerStorageEngine(null);
      return;
    }
    try {
      const [usageRes, billingRes] = await Promise.all([
        apiFetch('/api/saas/me/usage'),
        apiFetch('/api/saas/me/billing'),
      ]);
      if (usageRes.ok) {
        const data = (await usageRes.json()) as { counters?: UsageCounters; planId?: PlanId };
        if (data.counters) setUsage(data.counters);
        if (data.planId === 'free' || data.planId === 'premium' || data.planId === 'pro') {
          setServerPlanId(data.planId);
        }
      }
      if (billingRes.ok) {
        const billingData = (await billingRes.json()) as ServerUserBillingResponse;
        setServerSubscription(billingData.subscription ?? null);
        setServerPayments(Array.isArray(billingData.payments) ? billingData.payments : []);
        setServerStorageEngine(billingData.storageEngine ?? 'local-json');
        if (
          billingData.planId === 'free' ||
          billingData.planId === 'premium' ||
          billingData.planId === 'pro'
        ) {
          setServerPlanId(billingData.planId);
        }
      }
    } catch {
      // Non-blocking usage/billing fetch
    }
  }, [apiFetch]);

  const syncUserDocs = useCallback(async (user: User) => {
    const email = user.email ?? '';
    const { profile: p, subscription: s } = await ensureUserDocuments({
      uid: user.uid,
      email,
      displayName: user.displayName ?? email.split('@')[0] ?? 'Usuario',
      emailVerified: Boolean(user.emailVerified),
      defaultProfileType: pendingProfileTypeRef.current,
    });
    pendingProfileTypeRef.current = undefined;
    setProfile(p);
    setSubscription(s);
  }, []);

  const refreshProfileState = useCallback(async () => {
    if (!auth.currentUser) return;
    await syncUserDocs(auth.currentUser);
    await refreshUsage();
  }, [syncUserDocs, refreshUsage]);

  useEffect(() => {
    void refreshPlans();
  }, [refreshPlans]);

  useEffect(() => {
    const unsubscribe = onAuthStateChanged(auth, async (user) => {
      setFirebaseUser(user);
      if (user) {
        try {
          await syncUserDocs(user);
        } catch (err) {
          console.error('Error cargando perfil SaaS:', err);
          setAuthError('No se pudo cargar tu perfil en la nube. Intenta iniciar sesión de nuevo.');
        }
      } else {
        setProfile(null);
        setSubscription(null);
        setServerPlanId(null);
        setServerSubscription(null);
        setServerPayments([]);
        setServerStorageEngine(null);
        setUsage(null);
      }
      setAuthReady(true);
    });
    return () => unsubscribe();
  }, [syncUserDocs]);

  useEffect(() => {
    if (authReady && firebaseUser) {
      void refreshUsage();
    }
  }, [authReady, firebaseUser, refreshUsage]);

  const signInWithGoogle = useCallback(async (preferredProfileType?: ProfileType) => {
    setAuthError(null);
    setAuthLoading(true);
    pendingProfileTypeRef.current = preferredProfileType;
    try {
      await signInWithPopup(auth, googleProvider);
    } catch (err) {
      const message =
        err instanceof Error ? err.message : 'No se pudo completar el inicio de sesión.';
      if (message.includes('popup-closed-by-user')) {
        setAuthError('Se cerró la ventana de acceso antes de completar el inicio de sesión.');
      } else if (message.includes('popup-blocked')) {
        setAuthError('El navegador bloqueó la ventana de Google. Permite ventanas emergentes e inténtalo de nuevo.');
      } else {
        setAuthError('No se pudo iniciar sesión con Google. Vuelve a intentarlo.');
      }
    } finally {
      setAuthLoading(false);
    }
  }, []);

  const signOut = useCallback(async () => {
    setAuthError(null);
    await firebaseSignOut(auth);
    setProfile(null);
    setSubscription(null);
    setServerPlanId(null);
    setServerSubscription(null);
    setServerPayments([]);
    setServerStorageEngine(null);
    setUsage(null);
  }, []);

  const updateProfile = useCallback(
    async (updates: {
      displayName?: string;
      profileType?: ProfileType;
      acceptPrivacy?: boolean;
      requestDeletion?: boolean;
    }) => {
      if (!auth.currentUser) return;
      await updateUserProfileBasics(auth.currentUser.uid, updates);
      await syncUserDocs(auth.currentUser);
    },
    [syncUserDocs]
  );

  const isAdmin = useMemo(() => {
    if (!firebaseUser || !firebaseUser.emailVerified) return false;
    return (
      profile?.role === 'admin' ||
      (firebaseUser.email ?? '').toLowerCase() === BOOTSTRAP_ADMIN_EMAIL.toLowerCase()
    );
  }, [firebaseUser, profile]);

  const effectivePlanId: PlanId = useMemo(() => {
    if (isAdmin) return 'pro';
    if (serverPlanId) return serverPlanId;
    if (subscription && (subscription.status === 'active' || subscription.status === 'trialing')) {
      return subscription.planId;
    }
    return profile?.planId ?? 'free';
  }, [isAdmin, serverPlanId, profile, subscription]);

  const effectivePlan = plans[effectivePlanId] ?? DEFAULT_PLANS.free;

  const value: AuthContextValue = {
    authReady,
    firebaseUser,
    profile,
    subscription,
    serverSubscription,
    serverPayments,
    serverStorageEngine,
    plans,
    usage,
    effectivePlan,
    isAdmin,
    authLoading,
    authError,
    signInWithGoogle,
    signOut,
    updateProfile,
    refreshPlans,
    refreshUsage,
    refreshProfileState,
    getIdToken,
    apiFetch,
    clearAuthError: () => setAuthError(null),
  };

  return <AuthContext.Provider value={value}>{children}</AuthContext.Provider>;
}

export function useAuth(): AuthContextValue {
  const ctx = useContext(AuthContext);
  if (!ctx) {
    throw new Error('useAuth debe utilizarse dentro de AuthProvider');
  }
  return ctx;
}
