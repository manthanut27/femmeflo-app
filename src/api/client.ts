import * as SecureStore from 'expo-secure-store';
import { Platform } from 'react-native';
import { cacheManager, type CachePolicy } from '../utils/cacheManager.ts';
import { requestRateLimiter } from '../utils/rateLimiter.ts';
import { handleMockRequest } from './mockService';
import { ApiError, type AuthRole, type PublicUser } from './types';

export interface RequestOptions extends RequestInit {
  params?: Record<string, string | number | boolean | undefined | null>;
  skipAuth?: boolean;
  timeoutMs?: number;
  responseType?: 'json' | 'blob' | 'text' | 'arrayBuffer';
  retries?: number;
  // Rate limiting & Caching controls
  skipRateLimit?: boolean;
  cachePolicy?: CachePolicy;
  cacheTtlMs?: number;
  cacheTags?: string[];
  skipCache?: boolean;
}

export { ApiError, cacheManager, requestRateLimiter };

// Primary Render Production Backend URL
export const RENDER_BACKEND_API_URL = 'https://femmeflo-inventory.onrender.com/api/v1';
export const DEFAULT_PRODUCTION_API_URL = RENDER_BACKEND_API_URL;

const rawApiUrl = (
  process.env.EXPO_PUBLIC_API_URL || RENDER_BACKEND_API_URL
).trim().replace(/\/+$/, '');

let customApiBaseUrl: string | null = null;

export function getApiBaseUrl(): string {
  if (customApiBaseUrl) return customApiBaseUrl;
  return resolveApiBaseUrl(rawApiUrl);
}

export function setCustomApiBaseUrl(url: string | null): void {
  if (!url) {
    customApiBaseUrl = null;
    return;
  }
  let clean = url.trim().replace(/\/+$/, '');
  if (!clean.endsWith('/api/v1')) {
    clean += '/api/v1';
  }
  customApiBaseUrl = clean;
}

function resolveApiBaseUrl(url?: string | null): string {
  if (!url || !url.trim()) {
    return RENDER_BACKEND_API_URL;
  }
  const clean = url.trim().replace(/\/+$/, '');
  return clean.endsWith('/api/v1') ? clean : `${clean}/api/v1`;
}

export const API_BASE_URL = resolveApiBaseUrl(rawApiUrl);

export async function testBackendHealth(targetUrl?: string): Promise<{ ok: boolean; status: string; url: string }> {
  const currentBase = targetUrl || getApiBaseUrl();
  const healthUrl = `${currentBase.replace(/\/+$/, '')}/health`;
  try {
    const controller = new AbortController();
    const timer = setTimeout(() => controller.abort(), 15000);
    const res = await fetch(healthUrl, { signal: controller.signal });
    clearTimeout(timer);
    if (res.ok) {
      return { ok: true, status: 'Connected to live backend', url: currentBase };
    }
    return { ok: false, status: `HTTP ${res.status} from server`, url: currentBase };
  } catch (err: any) {
    return { ok: false, status: err.message || 'Host unreachable', url: currentBase };
  }
}

const TOKEN_KEY = 'femmeflo_mobile_auth_token';
const USER_KEY = 'femmeflo_mobile_auth_user';
const SESSION_ROLE_KEY = 'femmeflo_mobile_session_role';

function getAsyncStorageBackend() {
  if (Platform.OS === 'web') {
    return {
      async getItem(key: string) { return typeof localStorage !== 'undefined' ? localStorage.getItem(key) : null; },
      async setItem(key: string, val: string) { if (typeof localStorage !== 'undefined') localStorage.setItem(key, val); },
      async removeItem(key: string) { if (typeof localStorage !== 'undefined') localStorage.removeItem(key); },
    };
  }
  try {
    const mod = require('@react-native-async-storage/async-storage');
    const asyncStorage = mod?.default ?? mod;
    if (asyncStorage && typeof asyncStorage.getItem === 'function') {
      return asyncStorage;
    }
  } catch {
    // In-memory or native fallback
  }
  const memoryStore = new Map<string, string>();
  return {
    async getItem(key: string) { return memoryStore.get(key) ?? null; },
    async setItem(key: string, val: string) { memoryStore.set(key, val); },
    async removeItem(key: string) { memoryStore.delete(key); },
  };
}

const asyncProfileBackend = getAsyncStorageBackend();

/**
 * Non-sensitive profile storage using AsyncStorage.
 * Keeps user metadata separate from sensitive tokens in SecureStore.
 */
export const userProfileStorage = {
  async getCachedUser(): Promise<PublicUser | null> {
    try {
      const raw = await asyncProfileBackend.getItem(USER_KEY);
      if (raw) {
        const user = JSON.parse(raw);
        if (user && typeof user === 'object' && user.id && user.role) {
          return user;
        }
      }
      return null;
    } catch {
      return null;
    }
  },

  async setCachedUser(user: PublicUser): Promise<void> {
    try {
      if (!user || !user.id || !user.role) return;
      await asyncProfileBackend.setItem(USER_KEY, JSON.stringify(user));
    } catch (err) {
      console.warn('Failed to cache user profile in AsyncStorage', err);
    }
  },

  async clearCachedUser(): Promise<void> {
    try {
      await asyncProfileBackend.removeItem(USER_KEY);
    } catch (err) {
      console.warn('Failed to clear cached user profile', err);
    }
  },
};

// Native Secure Storage for authentication tokens
export const tokenStorage = {
  async getToken(): Promise<string | null> {
    try {
      if (Platform.OS === 'web') {
        return typeof localStorage !== 'undefined' ? localStorage.getItem(TOKEN_KEY) : null;
      }
      return await SecureStore.getItemAsync(TOKEN_KEY);
    } catch {
      return null;
    }
  },

  async setToken(token: string): Promise<void> {
    try {
      if (Platform.OS === 'web') {
        if (typeof localStorage !== 'undefined') localStorage.setItem(TOKEN_KEY, token);
      } else {
        await SecureStore.setItemAsync(TOKEN_KEY, token);
      }
    } catch (err) {
      console.warn('Failed to store auth token securely', err);
    }
  },

  async clearToken(): Promise<void> {
    try {
      if (Platform.OS === 'web') {
        if (typeof localStorage !== 'undefined') {
          localStorage.removeItem(TOKEN_KEY);
          localStorage.removeItem(USER_KEY);
          localStorage.removeItem(SESSION_ROLE_KEY);
        }
      } else {
        await SecureStore.deleteItemAsync(TOKEN_KEY);
        await SecureStore.deleteItemAsync(USER_KEY);
        await asyncProfileBackend.removeItem(SESSION_ROLE_KEY).catch(() => {});
      }
      await userProfileStorage.clearCachedUser();
      await cacheManager.clearAll();
    } catch (err) {
      console.warn('Failed to clear auth token', err);
    }
  },

  async getSessionRole(): Promise<AuthRole | null> {
    try {
      const raw = await asyncProfileBackend.getItem(SESSION_ROLE_KEY);
      if (raw === 'SUPER_ADMIN' || raw === 'MANAGER' || raw === 'SELLER') {
        return raw;
      }
      return null;
    } catch {
      return null;
    }
  },

  async setSessionRole(role: AuthRole | null): Promise<void> {
    try {
      if (!role) {
        await asyncProfileBackend.removeItem(SESSION_ROLE_KEY);
      } else {
        await asyncProfileBackend.setItem(SESSION_ROLE_KEY, role);
      }
    } catch (err) {
      console.warn('Failed to store active portal role', err);
    }
  },

  async getCachedUser(): Promise<PublicUser | null> {
    // 1. Check separate non-sensitive profile storage (AsyncStorage)
    const profile = await userProfileStorage.getCachedUser();
    if (profile && profile.id && profile.role) return profile;

    // 2. Fall back to SecureStore migration check
    try {
      let raw: string | null = null;
      if (Platform.OS === 'web') {
        raw = typeof localStorage !== 'undefined' ? localStorage.getItem(USER_KEY) : null;
      } else {
        raw = await SecureStore.getItemAsync(USER_KEY);
      }
      if (raw) {
        const legacyUser = JSON.parse(raw);
        if (legacyUser && legacyUser.id && legacyUser.role) {
          await userProfileStorage.setCachedUser(legacyUser);
          return legacyUser;
        }
      }
    } catch {
      // ignore
    }
    return null;
  },

  async setCachedUser(user: PublicUser): Promise<void> {
    await userProfileStorage.setCachedUser(user);
    try {
      if (Platform.OS === 'web') {
        if (typeof localStorage !== 'undefined') localStorage.setItem(USER_KEY, JSON.stringify(user));
      } else {
        await SecureStore.setItemAsync(USER_KEY, JSON.stringify(user));
      }
    } catch {
      // ignore SecureStore size limit if thrown
    }
  },
};

let onSessionExpiredCallback: (() => void) | null = null;

export function setSessionExpiredHandler(handler: () => void) {
  onSessionExpiredCallback = handler;
}

let mockModeEnabled = process.env.EXPO_PUBLIC_USE_MOCK_API === 'true';

export function isMockMode(): boolean {
  return mockModeEnabled;
}

export function setMockMode(enabled: boolean): void {
  mockModeEnabled = enabled;
}

export async function apiRequest<T>(endpoint: string, options: RequestOptions = {}): Promise<T> {
  if (mockModeEnabled) {
    return handleMockRequest<T>(endpoint, options);
  }

  const {
    params,
    skipAuth = false,
    timeoutMs = 20000,
    headers: customHeaders,
    responseType,
    retries = 0,
    skipRateLimit = true,
    cachePolicy = 'network-first',
    cacheTtlMs,
    cacheTags,
    skipCache = false,
    ...rest
  } = options;

  const cleanEndpoint = endpoint.replace(/^\/+/, '');
  let url = `${getApiBaseUrl()}/${cleanEndpoint}`;
  let qStr = '';

  if (params) {
    const query = new URLSearchParams();
    for (const [key, value] of Object.entries(params)) {
      if (value !== undefined && value !== null && value !== '') {
        query.append(key, String(value));
      }
    }
    qStr = query.toString();
    if (qStr) {
      url += (url.includes('?') ? '&' : '?') + qStr;
    }
  }

  const method = (rest.method || 'GET').toUpperCase();
  const cacheKey = `${cleanEndpoint}${qStr ? '?' + qStr : ''}`;

  // 1. Rate Limiting Evaluation
  if (!skipRateLimit) {
    const rateCategory = requestRateLimiter.getCategory(cleanEndpoint, method);
    const limitCheck = requestRateLimiter.checkLimit(cleanEndpoint, rateCategory);
    if (!limitCheck.allowed) {
      // For GET requests, gracefully serve from cache if available
      if (method === 'GET' && !skipCache) {
        const cached = await cacheManager.get<T>(cacheKey, { allowStale: true });
        if (cached) {
          console.warn(`[Client] Rate limit active. Serving cached fallback for '${cacheKey}'`);
          return cached.data;
        }
      }

      throw new ApiError(
        `Too many requests. Please wait ${limitCheck.retryAfterSeconds} seconds before trying again.`,
        429,
        { retryAfterSeconds: limitCheck.retryAfterSeconds }
      );
    }
    requestRateLimiter.recordRequest(cleanEndpoint);
  }

  // 2. Cache-First or Stale-While-Revalidate Evaluation (GET only)
  if (method === 'GET' && !skipCache && cachePolicy !== 'no-cache') {
    if (cachePolicy === 'cache-first') {
      const cached = await cacheManager.get<T>(cacheKey);
      if (cached) {
        return cached.data;
      }
    } else if (cachePolicy === 'stale-while-revalidate') {
      const cached = await cacheManager.get<T>(cacheKey, { allowStale: true });
      if (cached) {
        // Trigger background revalidation without blocking caller
        setTimeout(() => {
          apiRequest<T>(endpoint, {
            ...options,
            cachePolicy: 'network-first',
            skipRateLimit: true,
          }).catch(() => {});
        }, 0);
        return cached.data;
      }
    }
  }

  const headers = new Headers(customHeaders);
  if (responseType === 'blob' || responseType === 'arrayBuffer') {
    headers.set('Accept', 'application/pdf, application/octet-stream, */*');
  } else {
    headers.set('Accept', 'application/json');
  }

  if (!skipAuth) {
    const token = await tokenStorage.getToken();
    if (token) {
      headers.set('Authorization', `Bearer ${token}`);
    }
  }

  const isFormData = typeof FormData !== 'undefined' && rest.body instanceof FormData;
  if (!isFormData && !headers.has('Content-Type')) {
    headers.set('Content-Type', 'application/json');
  }

  const isIdempotent = method === 'GET' || method === 'HEAD';
  let attempts = 0;
  const maxAttempts = isIdempotent ? Math.max(1, 1 + retries) : 1;

  while (attempts < maxAttempts) {
    attempts++;
    const controller = new AbortController();
    const timer = setTimeout(() => controller.abort(), timeoutMs);

    try {
      const response = await fetch(url, {
        ...rest,
        headers,
        signal: controller.signal,
      });

      clearTimeout(timer);

      if (response.status === 401 && !skipAuth) {
        await tokenStorage.clearToken();
        if (onSessionExpiredCallback) {
          onSessionExpiredCallback();
        }
        throw new ApiError('Your session has expired. Please sign in again.', 401);
      }

      if (response.status === 429) {
        const retryHeader = response.headers.get('Retry-After');
        const parsedRetry = retryHeader ? parseInt(retryHeader, 10) || 10 : 10;
        const lockoutSeconds = Math.min(Math.max(parsedRetry, 1), 60);
        requestRateLimiter.setLockout(cleanEndpoint, lockoutSeconds);

        // Serve real cached GET data rather than showing empty screens or fake data
        if (method === 'GET' && !skipCache) {
          const cachedOnRateLimit = await cacheManager.get<T>(cacheKey, { allowStale: true });
          if (cachedOnRateLimit) {
            console.warn(`[Client] HTTP 429 on '${cacheKey}'. Serving cached real data.`);
            return cachedOnRateLimit.data;
          }
        }

        throw new ApiError(
          `Server is currently busy. Please wait ${parsedRetry} seconds before trying again.`,
          429,
          { retryAfterSeconds: parsedRetry }
        );
      }

      const contentType = response.headers.get('content-type') || '';
      let responseData: any = null;

      if (responseType === 'blob' || (!responseType && (contentType.includes('application/pdf') || contentType.includes('application/octet-stream')))) {
        responseData = await response.blob();
        if (!response.ok) {
          throw new ApiError(`Server returned status ${response.status}`, response.status);
        }
        return responseData as T;
      }

      if (responseType === 'arrayBuffer') {
        responseData = await response.arrayBuffer();
        if (!response.ok) {
          throw new ApiError(`Server returned status ${response.status}`, response.status);
        }
        return responseData as T;
      }

      if (responseType === 'text') {
        responseData = await response.text();
        if (!response.ok) {
          throw new ApiError(responseData || `Server returned status ${response.status}`, response.status);
        }
        return responseData as T;
      }

      if (contentType.includes('application/json')) {
        responseData = await response.json();
      } else {
        const text = await response.text();
        try {
          responseData = JSON.parse(text);
        } catch {
          responseData = text;
        }
      }

      if (!response.ok) {
        let errorMessage = 'An error occurred while connecting to server.';
        if (responseData && typeof responseData === 'object') {
          errorMessage =
            responseData.message ||
            responseData.error?.message ||
            (typeof responseData.error === 'string' ? responseData.error : null) ||
            `Server returned status ${response.status}`;
        }
        throw new ApiError(errorMessage, response.status, responseData);
      }

      // Support responses structured as { success: true, data: T } or directly T
      const finalResult = (responseData && typeof responseData === 'object' && 'data' in responseData)
        ? (responseData.data as T)
        : (responseData as T);

      // Cache successful GET responses
      if (method === 'GET' && !skipCache && cachePolicy !== 'no-cache') {
        cacheManager.set(cacheKey, finalResult, { ttlMs: cacheTtlMs, tags: cacheTags }).catch(() => {});
      }

      // Automatically invalidate related cache tags on mutations before resolving so immediate refetches see fresh data
      if (method !== 'GET' && method !== 'HEAD') {
        const tagsToInvalidate = cacheManager.resolveMutationInvalidationTags(cleanEndpoint, method);
        if (tagsToInvalidate.length > 0) {
          await cacheManager.invalidateByTags(tagsToInvalidate).catch(() => {});
        }
      }

      return finalResult;
    } catch (error: any) {
      clearTimeout(timer);

      if (error instanceof ApiError) {
        throw error;
      }

      const errorMsg = `${error?.name || ''} ${error?.message || ''}`.toLowerCase();
      const isTimeout =
        error.name === 'AbortError' ||
        errorMsg.includes('sockettimeoutexception') ||
        errorMsg.includes('timeout');
      const isNetworkOrAbort =
        isTimeout ||
        errorMsg.includes('network request failed') ||
        errorMsg.includes('failed to fetch') ||
        errorMsg.includes('fetch failed') ||
        errorMsg.includes('noroutetohost') ||
        errorMsg.includes('host unreachable') ||
        errorMsg.includes('connectexception') ||
        errorMsg.includes('networkerror') ||
        errorMsg.includes('failed to connect') ||
        errorMsg.includes('econnrefused') ||
        errorMsg.includes('enetunreach') ||
        errorMsg.includes('ehostunreach');

      if (isNetworkOrAbort && attempts < maxAttempts) {
        await new Promise((resolve) => setTimeout(resolve, 500 * attempts));
        continue;
      }

      if (isNetworkOrAbort) {
        // Transparent fallback to offline cache for GET requests
        if (method === 'GET' && !skipCache) {
          const cachedOffline = await cacheManager.get<T>(cacheKey, { allowStale: true });
          if (cachedOffline) {
            console.info(`[Client] Offline mode active. Serving cached data for '${cacheKey}'`);
            return cachedOffline.data;
          }
        }

        // Critical: Auth endpoints MUST NEVER silently fall back to mock data!
        const cleanEndpoint = endpoint.replace(/^\/+/, '').toLowerCase();
        const isAuthEndpoint =
          cleanEndpoint.startsWith('auth/') ||
          cleanEndpoint === 'auth' ||
          cleanEndpoint.includes('/auth/');
        if (isAuthEndpoint) {
          throw new ApiError(
            `Unable to reach authentication server. Please check your internet connection.`,
            0,
            null,
            true
          );
        }

        // Only serve mock responses when mock mode is explicitly enabled.
        // Never inject fake demo data (e.g. Pooja Sharma / Indore) into live production screens.
        if (isMockMode()) {
          console.warn(`[Client] Mock mode active. Serving '${endpoint}' from mock engine.`);
          return await handleMockRequest<T>(endpoint, options);
        }

        if (isTimeout) {
          throw new ApiError(
            `Backend server took too long to respond (> ${Math.round(timeoutMs / 1000)}s). Please refresh to verify status before retrying.`,
            0,
            null,
            true
          );
        }

        throw new ApiError(
          `Unable to reach backend server at ${getApiBaseUrl()}. Please check your internet connection and retry.`,
          0,
          null,
          true
        );
      }

      throw new ApiError(
        error.message || 'Network request failed. Please check your internet connection.',
        0,
        null,
        true
      );
    }
  }

  throw new ApiError('Request failed after maximum retry attempts.', 0, null, true);
}

/**
 * Robust multipart file uploader that works across Android, iOS, and Web.
 * Uses native FileSystem.uploadAsync on devices to avoid JavaScript WinterCG fetch
 * "Unsupported FormDataPart implementation" errors in modern Expo SDKs.
 */
export async function uploadFileMultipart<T = any>(
  endpoint: string,
  fileUri: string,
  fieldName: string = 'photo'
): Promise<T> {
  if (isMockMode()) {
    return { photoUrl: 'https://images.unsplash.com/photo-1578916171728-46686eac8d58?w=400' } as unknown as T;
  }

  const url = `${getApiBaseUrl()}/${endpoint.replace(/^\/+/, '')}`;
  const token = await tokenStorage.getToken();

  // 1. On Native (Android / iOS), use native FileSystem.uploadAsync
  if (Platform.OS !== 'web') {
    try {
      let FileSystem: any = null;
      try {
        FileSystem = require('expo-file-system');
      } catch {
        // Not available in current runtime environment
      }

      if (FileSystem && typeof FileSystem.uploadAsync === 'function') {
        const uploadType = FileSystem.UploadType?.MULTIPART ?? FileSystem.FileSystemUploadType?.MULTIPART ?? 1;
        const result = await FileSystem.uploadAsync(url, fileUri, {
          httpMethod: 'POST',
          uploadType,
          fieldName,
          headers: {
            Accept: 'application/json',
            ...(token ? { Authorization: `Bearer ${token}` } : {}),
          },
        });

        let parsed: any = null;
        try {
          parsed = JSON.parse(result.body);
        } catch {
          parsed = result.body;
        }

        if (result.status >= 200 && result.status < 300) {
          if (parsed && typeof parsed === 'object' && 'data' in parsed) {
            return parsed.data as T;
          }
          return parsed as T;
        }

        const errMsg = parsed?.message || parsed?.error || `Upload failed with HTTP ${result.status}`;
        throw new ApiError(errMsg, result.status, parsed);
      }
    } catch (nativeErr: any) {
      if (nativeErr instanceof ApiError) throw nativeErr;
      console.warn('Native FileSystem.uploadAsync failed or unavailable, attempting blob upload:', nativeErr);
    }
  }

  // 2. Web or Fallback: convert file URI to typed Blob and use standard FormData
  try {
    const filename = fileUri.split('/').pop() || 'photo.jpg';
    const match = /\.(\w+)$/.exec(filename);
    const ext = match ? match[1].toLowerCase() : 'jpg';
    const mimeType = ext === 'png' ? 'image/png' : ext === 'webp' ? 'image/webp' : 'image/jpeg';

    const blobRes = await fetch(fileUri);
    const rawBlob = await blobRes.blob();
    const typedBlob = new Blob([rawBlob], { type: mimeType });
    const formData = new FormData();
    formData.append(fieldName, typedBlob, filename);

    return await apiRequest<T>(endpoint, {
      method: 'POST',
      body: formData,
    });
  } catch (err: any) {
    if (err instanceof ApiError) throw err;
    console.error('Multipart upload failed:', err);
    throw new ApiError(err.message || 'Failed to upload photo', 500);
  }
}
