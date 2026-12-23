import { Injectable, computed, signal } from './reactivity-react';
import { createClient, type Session, type SupabaseClient } from '@supabase/supabase-js';
import { readRuntimeConfig } from './runtime-config';

type ReleaseRow = {
  id: string;
  version: string;
  sales_cutoff: string;
  stock_cutoff: string;
  generated_at: string;
  published_at: string;
};

type FileEncoding = 'identity' | 'gzip';
export type SavedTransferGroup = {
  id: string; destination: string; name: string; status: 'pendiente' | 'validado'; guide: string;
  createdAt: string; validatedAt: string | null; quantity: number;
  items: { id: string; productId: string; product: string; code: string; size: string;
    source: string; sourceName: string; quantity: number }[];
};
type FilePart = { path: string; bytes: number; sha256: string; encoding?: FileEncoding };
type DashboardFileRow = { logical_name: string; checksum_sha256: string; parts: FilePart[] };
export type DashboardFileSource = {
  urls: string[];
  encoding: FileEncoding;
  cacheKey: string;
  cacheVersion: string;
  cacheEnabled: boolean;
};
type SessionAction = 'claim' | 'ensure' | 'verify' | 'release';
type AccessScopeType = 'all' | 'store' | 'cluster' | 'none';
export type DashboardAccessProfile = {
  roleCode: string;
  roleName: string;
  canAccessDashboard: boolean;
  scopeType: AccessScopeType;
  stores: string[];
  clusters: string[];
  allowedStoreIds?: string[];
};
export type OperationalSummary = {
  stores?: { storeId: string; tiendaId?: number; store: string; alias: string; format: string; cluster: string; isStore: boolean;
    areaM2: number; capacity: number; normalStaff?: number; campaignStaff?: number; openingDate?: string; closingDate?: string; status: string }[];
  monthlyPersonnelArea?: { periodId: number; storeId: string; area: string; areaType: string; personnel: number }[];
  personnelProfiles?: { name: string; storeId: string; gender: 'M' | 'F' | 'N/A'; birthDate?: string; role: string; area: string;
    areaType: string; hireDate?: string; retirementDate?: string; retirementReason?: string; status: string }[];
  activeWorkers?: { storeId: string; role: string; name: string; gender: string; birthDate: string | null }[];
  courses: string[];
  training: { storeId: string; role: string; course: string; state: string }[];
  departures: { storeId: string; date: string; reason: string }[];
  incidents: { storeId: string; date: string; type: string }[];
};
export type CompanyRankingData = {
  stores: { storeId: string; store: string; alias: string; format: string; cluster: string; isStore: boolean;
    areaM2: number; capacity: number; status: string; openingDate?: string; closingDate?: string }[];
  monthlyStore: { periodId: number; storeId: string; gross: number; positiveReal: number; net: number; transactions: number; target?: number }[];
  monthlyCategoryTarget?: { periodId: number; storeId: string; category: string; target: number; source?: string }[];
  predictiveStore: { storeId: string; rotation: number | null; stockValue: number; sales30: number }[];
  salesCutoff?: string;
};
export type StoreGoal = { storeId: string; periodId: number; category?: string; target: number; updatedAt?: string };
export type AnnualGoal = { year: number; target: number; updatedAt?: string };
export type TrafficSummary = {
  cutoff: string | null;
  daily: { storeId: string; date: string; traffic: number }[];
  monthly: { storeId: string; periodId: number; traffic: number }[];
};
export type StockInsightFilters = {
  storeIds: string[]; rubros: string[]; lines: string[]; sublines: string[];
  windowDays: number; movementDays: number; healthyDays: number;
  overstockDays: number; mermaPct: number; horizonDays: number;
};
export type StockInsights = {
  rowCount: number;
  brandRows: { name: string; stockUnits: number; stockValue: number; demandUnits: number; movementUnits: number }[];
  healthRows: { status: string; value: number; products: number }[];
  projectionRows: { status: string; value: number; products: number }[];
  riskRows: { storeId: string; totalValue: number; riskValue: number; riskProducts: number; products: number }[];
  priorityProducts: { storeId: string; productCode: string; product: string; brand: string; stockUnits: number;
    vendibleValue: number; status: string; coverageDays: number | null }[];
};

const LOCAL_ACCESS: DashboardAccessProfile = {
  roleCode: 'gerente_comercial',
  roleName: 'Gerente comercial',
  canAccessDashboard: true,
  scopeType: 'all',
  stores: [],
  clusters: [],
};

const normalizeDashboardRole = (value: unknown): string => ({
  jefe_comercial: 'gerente_comercial',
  administrador_tienda: 'jefe_tienda',
  asistente_tienda: 'jefe_tienda',
  zonal: 'jefe_zonal',
}[String(value || '').trim().toLowerCase()] || String(value || '').trim().toLowerCase());

@Injectable({ providedIn: 'root' })
export class CloudDataService {
  private readonly config = readRuntimeConfig();
  private readonly portalMode = this.config.dataMode === 'portal';
  readonly portalEnabled = this.portalMode;
  private readonly client: SupabaseClient | null = this.config.dataMode === 'supabase'
    ? createClient(this.config.supabaseUrl, this.config.supabasePublishableKey, {
        auth: { persistSession: true, autoRefreshToken: true, detectSessionInUrl: true },
      })
    : null;
  private initializePromise?: Promise<void>;
  private fileManifest = new Map<string, DashboardFileRow>();
  private readonly portalGetRequests = new Map<string, Promise<unknown>>();
  private storeGoalsCache: { goals: StoreGoal[]; annualTargets: AnnualGoal[] } | null = null;
  private trafficSummaryCache: TrafficSummary | null = null;

  readonly authReady = signal(false);
  readonly session = signal<Session | null>(null);
  private readonly portalUser = signal<{ nombres?: string; apellidos?: string } | null>(null);
  readonly accessProfile = signal<DashboardAccessProfile | null>(this.client || this.portalMode ? null : LOCAL_ACCESS);
  readonly authError = signal('');
  readonly dataVersion = signal('LOCAL');
  readonly availableFiles = signal<string[]>([]);
  readonly remoteEnabled = computed(() => this.client !== null || this.portalMode);
  readonly hasAccess = computed(() => this.portalMode
    ? this.portalUser() !== null && this.accessProfile()?.canAccessDashboard === true
    : !this.remoteEnabled() || (this.session() !== null && this.accessProfile()?.canAccessDashboard === true));
  // La dirección interna de Auth no se expone nunca en la interfaz.
  readonly userName = computed(() => {
    if (this.portalMode) {
      const user = this.portalUser();
      return [user?.nombres, user?.apellidos].filter(Boolean).join(' ') || 'Usuario';
    }
    const value = this.session()?.user.user_metadata?.['display_name'];
    return typeof value === 'string' && value.trim() ? value.trim() : 'Usuario';
  });
  readonly assistantEnabled = true;

  initialize(): Promise<void> {
    if (this.initializePromise) return this.initializePromise;
    this.initializePromise = this.initializeAuth();
    return this.initializePromise;
  }

  private async initializeAuth(): Promise<void> {
    if (this.portalMode) {
      try {
        const [account, scope] = await Promise.all([
          this.config.portalUser
            ? Promise.resolve({ user: this.config.portalUser })
            : this.portalRequest<{ user: { nombres?: string; apellidos?: string } }>('/auth/me'),
          this.portalRequest<{ access: { role: string; scopeType: AccessScopeType; scopeValue: string | null; storeIds: string[] } }>('/commercial/access'),
        ]);
        const access = scope.access;
        const roleCode = normalizeDashboardRole(access.role);
        this.portalUser.set(account.user);
        this.accessProfile.set({
          roleCode,
          roleName: roleCode === 'gerencia_general' ? 'Gerencia general' : roleCode === 'coach' ? 'Coach comercial' : access.scopeType === 'all' ? 'Gerencia comercial' : access.scopeType === 'cluster' ? 'Jefatura zonal' : 'Administración de tienda',
          canAccessDashboard: true,
          scopeType: access.scopeType,
          stores: access.scopeType === 'store' ? [access.scopeValue || ''] : [],
          clusters: access.scopeType === 'cluster' ? [access.scopeValue || ''] : [],
          allowedStoreIds: access.storeIds,
        });
      } catch (error) {
        this.authError.set(error instanceof Error ? error.message : 'No tienes acceso al dashboard comercial.');
      } finally {
        this.authReady.set(true);
      }
      return;
    }
    if (!this.client) {
      this.authReady.set(true);
      return;
    }

    const { data, error } = await this.client.auth.getSession();
    if (error) this.authError.set('No se pudo validar la sesión guardada.');
    this.session.set(data.session);
    if (data.session) {
      try {
        const allowed = await this.loadAccessProfile();
        if (!allowed) {
          await this.endLocalSession('Tu rol no tiene acceso al dashboard comercial.');
          this.authReady.set(true);
          return;
        }
        const active = await this.controlSession('ensure', true);
        if (!active) await this.endLocalSession('Esta cuenta ya está abierta en otro dispositivo.');
      } catch {
        await this.endLocalSession('No se pudo validar este dispositivo. Vuelve a iniciar sesión.');
      }
    }
    this.client.auth.onAuthStateChange((_event, session) => {
      this.session.set(session);
      if (!session) this.accessProfile.set(null);
      this.clearManifest();
    });
    this.authReady.set(true);
  }

  async signIn(identity: string, password: string): Promise<boolean> {
    this.authError.set('');
    if (this.portalMode) {
      this.authError.set('Inicia sesión desde la página principal de Asiste.');
      return false;
    }
    if (!this.client) return true;
    const username = identity.trim();
    let accessToken = '';
    let refreshToken = '';
    try {
      const response = await fetch(`${this.config.supabaseUrl}/functions/v1/username-login`, {
        method: 'POST',
        headers: { apikey: this.config.supabasePublishableKey, 'Content-Type': 'application/json' },
        body: JSON.stringify({ username, password }),
      });
      const payload = await response.json().catch(() => ({})) as { access_token?: string; refresh_token?: string; error?: string };
      if (!response.ok || !payload.access_token || !payload.refresh_token) {
        if (response.status === 403 && payload.error) {
          this.authError.set(payload.error);
          return false;
        }
        throw new Error('Acceso denegado.');
      }
      accessToken = payload.access_token;
      refreshToken = payload.refresh_token;
    } catch {
      this.authError.set('Usuario o contraseña incorrectos.');
      return false;
    }
    const { data, error } = await this.client.auth.setSession({ access_token: accessToken, refresh_token: refreshToken });
    if (error || !data.session) {
      this.authError.set('No se pudo iniciar la sesión. Inténtalo nuevamente.');
      return false;
    }
    this.session.set(data.session);
    try {
      const allowed = await this.loadAccessProfile();
      if (!allowed) {
        await this.endLocalSession('Tu rol no tiene acceso al dashboard comercial.');
        return false;
      }
      const active = await this.controlSession('claim', true);
      if (!active) throw new Error('La sesión no quedó activa.');
    } catch {
      await this.endLocalSession('No se pudo registrar este dispositivo. Inténtalo nuevamente.');
      return false;
    }
    return true;
  }

  async signOut(): Promise<void> {
    if (this.portalMode) {
      await fetch('/api/auth/logout', { method: 'POST', credentials: 'same-origin' }).catch(() => undefined);
      window.top?.location.assign('/');
      return;
    }
    if (this.client && this.session()) {
      await this.controlSession('release', false);
      await this.client.auth.signOut({ scope: 'local' });
    }
    this.session.set(null);
    this.accessProfile.set(this.client ? null : LOCAL_ACCESS);
    this.clearManifest();
  }

  async jsonSource(logicalName: string): Promise<DashboardFileSource> {
    if (this.portalMode) {
      if (!this.availableFiles().length) await this.refreshManifest();
      const source = await this.portalRequest<DashboardFileSource>(`/commercial/files/${encodeURIComponent(logicalName)}`);
      this.dataVersion.set(source.cacheVersion);
      return source;
    }
    if (!this.client) {
      return {
        urls: [`assets/data/${logicalName}`],
        encoding: 'identity',
        cacheKey: logicalName,
        cacheVersion: 'LOCAL',
        cacheEnabled: false,
      };
    }
    if (!this.session()) throw new Error('La sesión venció. Vuelve a iniciar sesión.');
    if (!this.fileManifest.size) await this.loadPublishedManifest();

    const file = this.fileManifest.get(logicalName);
    if (!file?.parts?.length) throw new Error(`El archivo ${logicalName} no existe en la versión publicada.`);
    const paths = file.parts.map(part => part.path);
    const { data, error } = await this.client.storage.from('dashboard-data').createSignedUrls(paths, 5 * 60);
    if (error || !data) throw new Error(`No se pudo autorizar la descarga de ${logicalName}.`);
    const urls = data.map(item => item.signedUrl).filter((url): url is string => !!url);
    if (urls.length !== paths.length) throw new Error(`La versión publicada de ${logicalName} está incompleta.`);
    const encoding = file.parts.every(part => part.encoding === 'gzip') ? 'gzip' : 'identity';
    return {
      urls,
      encoding,
      cacheKey: `${logicalName}:${file.checksum_sha256 || paths.join('|')}`,
      cacheVersion: this.dataVersion(),
      cacheEnabled: true,
    };
  }

  async refreshManifest(): Promise<void> {
    this.clearManifest();
    if (this.portalMode) {
      const data = await this.portalRequest<{ release: { version: string }; files: string[] }>('/commercial/manifest');
      this.dataVersion.set(data.release.version);
      this.availableFiles.set(data.files || []);
      return;
    }
    if (this.client && this.session()) await this.loadPublishedManifest();
  }

  accessToken(): string {
    return this.session()?.access_token ?? '';
  }

  async operationalSummary(): Promise<OperationalSummary | null> {
    if (!this.portalMode) return null;
    return this.portalRequest<OperationalSummary>('/commercial/operational-summary');
  }

  async productCodes(productIds: string[], signal?: AbortSignal): Promise<Record<string, string>> {
    if (!this.portalMode) return {};
    const codes: Record<string, string> = {};
    const batches: string[][] = [];
    for (let offset = 0; offset < productIds.length; offset += 20_000) batches.push(productIds.slice(offset, offset + 20_000));
    let nextBatch = 0;
    await Promise.all(Array.from({ length: Math.min(3, batches.length) }, async () => {
      while (nextBatch < batches.length) {
        signal?.throwIfAborted();
        const batch = batches[nextBatch++];
        const result = await this.portalRequest<{ codes: Record<string, string> }>('/commercial/product-codes', {
          method: 'POST', signal,
          headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify({ productIds: batch }),
        });
        Object.assign(codes, result.codes);
      }
    }));
    return codes;
  }

  async stockInsights(filters: StockInsightFilters, signal?: AbortSignal): Promise<StockInsights> {
    if (!this.portalMode) throw new Error('La consulta de inventario requiere el portal.');
    return this.portalRequest<StockInsights>('/commercial/stock-insights', {
      method: 'POST', signal,
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify(filters),
    });
  }

  async stockBrandProducts(filters: StockInsightFilters & { brand: string }, signal?: AbortSignal): Promise<{ products: unknown[] }> {
    return this.portalRequest('/commercial/stock-brand-products', { method: 'POST', signal,
      headers: { 'Content-Type': 'application/json' }, body: JSON.stringify(filters) });
  }

  async transferSizeMatrix(signal?: AbortSignal): Promise<unknown> {
    return this.portalRequest('/commercial/store-transfers?view=sizes', { signal });
  }

  async storeTransfers(signal?: AbortSignal): Promise<{
    routes: import('./stock-transfers').StockTransferRoute[];
    products: import('./stock-transfers').TransferProduct[];
    stores: CompanyRankingData['stores'];
  } | null> {
    if (!this.portalMode) return null;
    return this.portalRequest('/commercial/store-transfers', { signal });
  }

  async transferGroups(): Promise<{ groups: SavedTransferGroup[]; canValidate: boolean }> {
    if (!this.portalMode) throw new Error('El guardado de traslados requiere iniciar sesión en el portal.');
    return this.portalRequest('/commercial/transfer-groups');
  }
  async saveTransferGroup(groupId: string, items: unknown[]): Promise<{ groupId: string }> {
    return this.portalRequest('/commercial/transfer-groups', { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ groupId, items }) });
  }
  async updateTransferGroup(groupId: string, action: 'validate' | 'guide', guide?: string): Promise<{ groupId: string }> {
    return this.portalRequest('/commercial/transfer-groups', { method: 'PATCH', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ groupId, action, guide }) });
  }

  async companyRanking(signal?: AbortSignal): Promise<CompanyRankingData | null> {
    if (!this.portalMode) return null;
    return this.portalRequest<CompanyRankingData>('/commercial/company-ranking', { signal });
  }

  async storeGoals(): Promise<{ goals: StoreGoal[]; annualTargets: AnnualGoal[] }> {
    if (!this.portalMode) return { goals: [], annualTargets: [] };
    if (this.storeGoalsCache) return this.storeGoalsCache;
    const data = await this.criticalPortalGet<{ goals: StoreGoal[]; annualTargets: AnnualGoal[] }>('/commercial/store-goals');
    this.storeGoalsCache = { goals: data.goals || [], annualTargets: data.annualTargets || [] };
    return this.storeGoalsCache;
  }

  async trafficSummary({ refresh = false } = {}): Promise<TrafficSummary | null> {
    if (!this.portalMode) return null;
    if (!refresh && this.trafficSummaryCache) return this.trafficSummaryCache;
    const summary = refresh
      ? await this.portalRequest<TrafficSummary>('/commercial/traffic-summary')
      : await this.criticalPortalGet<TrafficSummary>('/commercial/traffic-summary');
    this.trafficSummaryCache = summary;
    return summary;
  }

  async invokeFunction<T>(name: string, body: object | FormData): Promise<T> {
    if (this.portalMode) {
      if (name !== 'groq-chat' && name !== 'groq-transcribe') throw new Error('La función solicitada no está disponible en Asiste.');
      return this.portalRequest<T>(name === 'groq-chat' ? '/assistant/chat' : '/assistant/transcribe', {
        method: 'POST',
        body: body instanceof FormData ? body : JSON.stringify(body),
        headers: body instanceof FormData ? undefined : { 'Content-Type': 'application/json' },
      });
    }
    if (!this.client || !this.session()) throw new Error('Debes iniciar sesión para usar esta función.');
    const { data, error } = await this.client.functions.invoke<T>(name, { body });
    if (error) throw new Error(error.message || `No se pudo ejecutar ${name}.`);
    if (data === null) throw new Error(`${name} no devolvió una respuesta.`);
    return data;
  }

  async latestPublishedVersion(): Promise<string | null> {
    if (this.portalMode) {
      const data = await this.portalRequest<{ release: { version: string } }>('/commercial/manifest').catch(() => null);
      return data?.release.version ?? null;
    }
    if (!this.client || !this.session()) return null;
    const { data, error } = await this.client
      .from('dashboard_releases')
      .select('version')
      .eq('status', 'published')
      .order('published_at', { ascending: false })
      .limit(1)
      .maybeSingle();
    if (error) return null;
    return (data as { version?: string } | null)?.version ?? null;
  }

  private async loadPublishedManifest(): Promise<void> {
    if (!this.client) return;

    const userId = this.session()?.user.id;
    const { data: profile, error: profileError } = await this.client
      .from('dashboard_users')
      .select('is_active,active_session_id')
      .eq('user_id', userId ?? '')
      .maybeSingle();
    if (profileError || !profile || profile.is_active !== true) {
      throw new Error('Tu usuario todavía no está habilitado para ver este dashboard.');
    }

    const { data: releaseData, error: releaseError } = await this.client
      .from('dashboard_releases')
      .select('id,version,sales_cutoff,stock_cutoff,generated_at,published_at')
      .eq('status', 'published')
      .order('published_at', { ascending: false })
      .limit(1)
      .maybeSingle();
    if (releaseError) throw new Error('No se pudo consultar la versión vigente de los datos.');
    const release = releaseData as ReleaseRow | null;
    if (!release) throw new Error('Aún no existe una versión de datos publicada por el BAT 2.');

    const access = this.accessProfile();
    if (!access?.canAccessDashboard) throw new Error('Tu rol no tiene acceso al dashboard comercial.');
    const scoped = access.scopeType !== 'all';
    const values = access.scopeType === 'store' ? access.stores : access.clusters;
    if (scoped && (access.scopeType === 'none' || values.length !== 1)) {
      throw new Error('La asignación de tienda o clúster debe contener exactamente un ámbito.');
    }
    let filesQuery = this.client
      .from(scoped ? 'dashboard_scope_files' : 'dashboard_files')
      .select('logical_name,checksum_sha256,parts')
      .eq('release_id', release.id);
    if (scoped) filesQuery = filesQuery.eq('scope_type', access.scopeType).eq('scope_value', values[0]);
    const { data: filesData, error: filesError } = await filesQuery;
    if (filesError) throw new Error('No se pudo consultar el contenido de la versión vigente.');

    const rows = (filesData ?? []) as DashboardFileRow[];
    this.fileManifest = new Map(rows.map(row => [row.logical_name, row]));
    this.availableFiles.set(rows.map(row => row.logical_name));
    this.dataVersion.set(release.version);
  }

  private async loadAccessProfile(): Promise<boolean> {
    if (!this.client) {
      this.accessProfile.set(LOCAL_ACCESS);
      return true;
    }
    const userId = this.session()?.user.id;
    if (!userId) {
      this.accessProfile.set(null);
      return false;
    }

    const { data: user, error: userError } = await this.client
      .from('dashboard_users')
      .select('role,is_active')
      .eq('user_id', userId)
      .maybeSingle();
    if (userError || !user?.is_active || !user.role) {
      this.accessProfile.set(null);
      return false;
    }

    const rawRoleCode = String(user.role);
    const canonicalRoleCode = normalizeDashboardRole(rawRoleCode);
    const [{ data: roles, error: roleError }, { data: scopes, error: scopesError }] = await Promise.all([
      this.client
        .from('dashboard_roles')
        .select('code,name,can_access_dashboard,scope_type,is_active')
        .in('code', [...new Set([rawRoleCode, canonicalRoleCode])]),
      this.client
        .from('dashboard_user_scopes')
        .select('scope_type,scope_value')
        .eq('user_id', userId),
    ]);
    const role = (roles ?? []).find(item => String(item.code) === canonicalRoleCode)
      || (roles ?? []).find(item => String(item.code) === rawRoleCode);
    if (roleError || scopesError || !role?.is_active) {
      this.accessProfile.set(null);
      return false;
    }

    const scopeRows = (scopes ?? []) as Array<{ scope_type: 'store' | 'cluster'; scope_value: string }>;
    const access: DashboardAccessProfile = {
      roleCode: canonicalRoleCode,
      roleName: String(role.name),
      canAccessDashboard: role.can_access_dashboard === true,
      scopeType: role.scope_type as AccessScopeType,
      stores: scopeRows.filter(item => item.scope_type === 'store').map(item => item.scope_value),
      clusters: scopeRows.filter(item => item.scope_type === 'cluster').map(item => item.scope_value),
    };
    const requiredScopesPresent = access.scopeType === 'all'
      || (access.scopeType === 'store' && access.stores.length > 0)
      || (access.scopeType === 'cluster' && access.clusters.length > 0);
    access.canAccessDashboard = access.canAccessDashboard && requiredScopesPresent;
    this.accessProfile.set(access);
    return access.canAccessDashboard;
  }

  private async controlSession(action: SessionAction, strict: boolean): Promise<boolean> {
    if (!this.client || !this.session()) return false;
    const { data, error } = await this.client.functions.invoke<{ active?: boolean }>('session-control', { body: { action } });
    if (!error) return action === 'release' ? true : data?.active === true;
    const response = (error as { context?: Response }).context;
    if (response?.status === 409 || response?.status === 401 || response?.status === 403) return false;
    if (strict) throw error;
    // Una caída temporal del control no debe expulsar a un usuario válido.
    return true;
  }

  private async endLocalSession(message: string): Promise<void> {
    if (this.client) await this.client.auth.signOut({ scope: 'local' }).catch(() => undefined);
    this.session.set(null);
    this.accessProfile.set(this.client ? null : LOCAL_ACCESS);
    this.clearManifest();
    this.authError.set(message);
  }

  private clearManifest(): void {
    this.fileManifest.clear();
    this.availableFiles.set([]);
    this.dataVersion.set(this.client || this.portalMode ? 'SIN CARGAR' : 'LOCAL');
  }

  private async criticalPortalGet<T>(path: string): Promise<T> {
    let lastError: unknown;
    for (let attempt = 0; attempt < 2; attempt += 1) {
      const controller = new AbortController();
      const timeout = setTimeout(() => controller.abort(), 12_000);
      try {
        return await this.portalRequest<T>(path, { signal: controller.signal });
      } catch (error) {
        lastError = error;
        const message = error instanceof Error ? error.message.toLowerCase() : '';
        if (message.includes('sesión') || message.includes('acceso') || message.includes('http 401') || message.includes('http 403')) throw error;
        if (attempt === 0) await new Promise(resolve => setTimeout(resolve, 250));
      } finally {
        clearTimeout(timeout);
      }
    }
    throw lastError;
  }

  private async portalRequest<T>(path: string, options: RequestInit = {}): Promise<T> {
    const method = (options.method || 'GET').toUpperCase();
    const requestKey = `${this.config.storeContextId || ''}:${method}:${path}`;
    if (method === 'GET' && !options.signal) {
      const pending = this.portalGetRequests.get(requestKey);
      if (pending) return pending as Promise<T>;
    }
    const execute = async (): Promise<T> => {
      const controller = new AbortController();
      const sourceSignal = options.signal;
      const abortFromSource = (): void => controller.abort(sourceSignal?.reason);
      if (sourceSignal?.aborted) sourceSignal.throwIfAborted();
      sourceSignal?.addEventListener('abort', abortFromSource, { once: true });
      const timeout = setTimeout(() => controller.abort(new DOMException('Tiempo de espera agotado', 'TimeoutError')), 45_000);
      try {
        const requestHeaders = new Headers(options.headers);
        if (this.config.storeContextId) requestHeaders.set('X-Store-Context', String(this.config.storeContextId));
        const response = await fetch(`/api${path}`, { credentials: 'same-origin', cache: 'no-store', ...options, signal: controller.signal, headers: requestHeaders });
        const payload = await response.json().catch(() => ({})) as T & { error?: string; code?: string };
        if (payload.code === 'STORE_ACCESS_REVOKED' || payload.code === 'STORE_CONTEXT_CHANGED') {
          window.dispatchEvent(new CustomEvent('store-access-changed', { detail: payload.error }));
        }
        if (!response.ok) throw new Error(payload.error || `No se pudo consultar Asiste (HTTP ${response.status}).`);
        return payload;
      } catch (error) {
        if (controller.signal.aborted && !sourceSignal?.aborted) throw new Error('La consulta tardó demasiado. Intenta nuevamente.');
        throw error;
      } finally {
        clearTimeout(timeout);
        sourceSignal?.removeEventListener('abort', abortFromSource);
      }
    };
    const request = execute();
    if (method === 'GET' && !options.signal) {
      this.portalGetRequests.set(requestKey, request);
      void request.then(
        () => this.portalGetRequests.delete(requestKey),
        () => this.portalGetRequests.delete(requestKey),
      );
    }
    return request;
  }
}
