import type { PendingApprovalItem } from './admin';
import type { ManagerSellerItem } from './manager';
import {
  ALL_BACKEND_PERMISSIONS,
  canMonitorStock,
  canOnboardCustomers,
  canOnboardSellers,
  canViewCustomers,
  canViewSellers,
  syncPermissionAliases,
} from '../utils/permissions.ts';
import { resolveKnownUserRole } from '../utils/roleLoginValidator.ts';
import { composeFallbackSellerReport } from '../utils/reportFilterUtils.ts';
import {
  findDuplicateCustomerMatch,
  formatDuplicateCustomerMessage,
} from '../utils/customerDuplicateCheck.ts';
import {
  MOCK_ADMIN_DASHBOARD,
  MOCK_ALL_MANAGERS,
  MOCK_ALL_SELLERS,
  MOCK_CATEGORIES,
  MOCK_CURRENT_SHIFT,
  MOCK_CUSTOMERS,
  MOCK_MANAGER_DASHBOARD,
  MOCK_NOTIFICATIONS,
  MOCK_PRODUCTS,
  MOCK_SALES,
  MOCK_SELLER_INCENTIVES,
  MOCK_SELLER_INVENTORY,
  MOCK_SETTINGS,
  MOCK_SHIFT_HISTORY,
  MOCK_STOCK_TRANSACTIONS,
  MOCK_USERS,
  MOCK_WAREHOUSES,
} from './mockData.ts';
import {
  ApiError,
  type AdminDashboardData,
  type BusinessSettings,
  type CategoryItem,
  type CheckInPayload,
  type CheckOutPayload,
  type CustomerItem,
  type EndShiftPayload,
  type ManagerDashboardData,
  type NotificationItem,
  type PincodeLookupResponse,
  type ProductItem,
  type PublicUser,
  type RequestOptions,
  type SaleItem,
  type SellerDashboardData,
  type Shift,
  type ShiftVisit,
  type StartShiftPayload,
  type StockTransactionItem,
  type WarehouseItem,
} from './types.ts';

// ====================================================
// Stateful In-Memory Mock Database
// ====================================================
class MockDatabase {
  currentUser: PublicUser = MOCK_USERS.seller;
  customers: CustomerItem[] = JSON.parse(JSON.stringify(MOCK_CUSTOMERS));
  sales: SaleItem[] = JSON.parse(JSON.stringify(MOCK_SALES));
  products: ProductItem[] = JSON.parse(JSON.stringify(MOCK_PRODUCTS));
  warehouses: WarehouseItem[] = JSON.parse(JSON.stringify(MOCK_WAREHOUSES));
  categories: CategoryItem[] = JSON.parse(JSON.stringify(MOCK_CATEGORIES));
  sellers: ManagerSellerItem[] = JSON.parse(JSON.stringify(MOCK_ALL_SELLERS));
  managers: PublicUser[] = JSON.parse(JSON.stringify(MOCK_ALL_MANAGERS));
  transactions: StockTransactionItem[] = JSON.parse(JSON.stringify(MOCK_STOCK_TRANSACTIONS));
  inventory = JSON.parse(JSON.stringify(MOCK_SELLER_INVENTORY));
  currentShift: Shift | null = JSON.parse(JSON.stringify(MOCK_CURRENT_SHIFT));
  shiftHistory: Shift[] = JSON.parse(JSON.stringify(MOCK_SHIFT_HISTORY));
  incentives = JSON.parse(JSON.stringify(MOCK_SELLER_INCENTIVES));
  notifications: NotificationItem[] = JSON.parse(JSON.stringify(MOCK_NOTIFICATIONS));
  settings: BusinessSettings = JSON.parse(JSON.stringify(MOCK_SETTINGS));
  processedIdempotencyKeys = new Map<string, { userId: string; fingerprint: string; sale: SaleItem }>();

  setCurrentUser(user: PublicUser) {
    this.currentUser = user;
  }
}

export const mockDb = new MockDatabase();

/**
 * Synchronize authenticated user identity into mock database
 * so fallback responses strictly match the user's authentic role and permissions.
 */
export function syncMockServiceUser(user: PublicUser | null): void {
  if (user && user.id && user.role) {
    mockDb.setCurrentUser(user);
  }
}

/**
 * Helper to simulate realistic slight latency (50-150ms) for UI responsiveness
 */
function sleep(ms = 80): Promise<void> {
  return new Promise((resolve) => setTimeout(resolve, ms));
}

/**
 * Handle incoming API requests in offline UI mock mode
 */
function matchesLoginIdentifier(u: { email?: string | null; phone?: string | null }, rawId: string): boolean {
  if (u.email && u.email.toLowerCase() === rawId) return true;
  const rawDigits = rawId.replace(/\D/g, '').slice(-10);
  if (rawDigits.length === 10 && u.phone) {
    const userDigits = u.phone.replace(/\D/g, '').slice(-10);
    if (userDigits.length === 10 && userDigits === rawDigits) return true;
  }
  return false;
}

export async function handleMockRequest<T>(endpoint: string, options: RequestOptions = {}): Promise<T> {
  await sleep(60);

  const cleanEndpoint = endpoint.replace(/^\/+/, '').split('?')[0];
  const method = (options.method || 'GET').toUpperCase();
  let body: any = {};
  if (options.body) {
    if (typeof options.body === 'string') {
      try {
        body = JSON.parse(options.body);
      } catch {
        body = {};
      }
    } else if (typeof FormData !== 'undefined' && options.body instanceof FormData) {
      body = {};
      try {
        const fd = options.body as any;
        if (typeof fd.get === 'function') {
          for (const key of ['shopName', 'ownerName', 'contactName', 'phone', 'email', 'categoryId', 'address', 'pincode', 'state', 'district', 'village', 'latitude', 'longitude', 'accuracy', 'noPhotoReason']) {
            const val = fd.get(key);
            if (val != null) body[key] = val;
          }
        } else if (Array.isArray(fd._parts)) {
          for (const [key, val] of fd._parts) {
            body[key] = val;
          }
        }
      } catch {
        body = {};
      }
    } else {
      body = options.body;
    }
  }

  // Role-Based Access Control (RBAC) in mock service
  if (cleanEndpoint.startsWith('admin/') && !cleanEndpoint.endsWith('auth/login')) {
    if (mockDb.currentUser.role !== 'SUPER_ADMIN') {
      throw new ApiError('Forbidden: Action requires Super Admin authority.', 403);
    }
  }

  if (cleanEndpoint.startsWith('manager/') && !cleanEndpoint.endsWith('auth/login')) {
    if (mockDb.currentUser.role !== 'MANAGER' && mockDb.currentUser.role !== 'SUPER_ADMIN') {
      throw new ApiError('Forbidden: Action requires Manager or Super Admin authority.', 403);
    }
  }

  // ----------------------------------------------------
  // Auth endpoints
  // ----------------------------------------------------
  if (cleanEndpoint.endsWith('auth/login')) {
    const rawId = (body.login || body.identifier || '').trim().toLowerCase();
    const roleHint = (body.roleHint || '').trim().toLowerCase();
    let selectedUser: PublicUser | null = null;

    const customMgr = mockDb.managers.find((m) => matchesLoginIdentifier(m, rawId));
    const customSeller = mockDb.sellers.find((s) => matchesLoginIdentifier(s, rawId));

    // Resolve true user identity from rawId matching FIRST, avoiding blind roleHint override
    const knownRole = resolveKnownUserRole(rawId, [
      ...mockDb.managers,
      ...mockDb.sellers.map((s) => ({ ...s, isSeller: true })),
      MOCK_USERS.admin,
    ]);

    if (customMgr && (!customSeller || knownRole?.role === 'MANAGER')) {
      selectedUser = customMgr;
    } else if (customSeller) {
      selectedUser = customSeller as unknown as PublicUser;
    } else if (knownRole) {
      if (knownRole.role === 'SUPER_ADMIN') {
        selectedUser = MOCK_USERS.admin;
      } else if (knownRole.role === 'MANAGER') {
        selectedUser = MOCK_USERS.manager;
      } else if (knownRole.role === 'SELLER') {
        selectedUser = MOCK_USERS.seller;
      }
    } else if (
      roleHint === 'admin' ||
      cleanEndpoint.startsWith('admin')
    ) {
      selectedUser = MOCK_USERS.admin;
    } else if (
      roleHint === 'manager' ||
      cleanEndpoint.startsWith('manager')
    ) {
      selectedUser = MOCK_USERS.manager;
    } else if (
      roleHint === 'seller' ||
      cleanEndpoint.startsWith('seller')
    ) {
      selectedUser = MOCK_USERS.seller;
    } else {
      throw new ApiError('Invalid login credentials.', 401);
    }

    if (!selectedUser) {
      throw new ApiError('Invalid login credentials.', 401);
    }

    mockDb.setCurrentUser(selectedUser);
    return {
      token: `mock_jwt_token_${selectedUser.role.toLowerCase()}_${Date.now()}`,
      user: selectedUser,
    } as unknown as T;
  }

  if (
    (cleanEndpoint === 'auth/me' ||
      cleanEndpoint === 'seller/profile' ||
      cleanEndpoint === 'manager/profile' ||
      cleanEndpoint === 'admin/profile') &&
    method === 'PATCH'
  ) {
    if (mockDb.currentUser) {
      if (body.name !== undefined) mockDb.currentUser.name = body.name;
      if (body.email !== undefined) mockDb.currentUser.email = body.email;
      if (body.phone !== undefined) mockDb.currentUser.phone = body.phone;
      if (body.alternatePhone !== undefined) mockDb.currentUser.alternatePhone = body.alternatePhone;
      if (body.state !== undefined) mockDb.currentUser.state = body.state;
      if (body.district !== undefined) mockDb.currentUser.district = body.district;
      if (body.village !== undefined) mockDb.currentUser.village = body.village;
      if (body.address !== undefined) mockDb.currentUser.address = body.address;
      if (body.pincode !== undefined) mockDb.currentUser.pincode = body.pincode;
      if (body.isSeller !== undefined) mockDb.currentUser.isSeller = Boolean(body.isSeller);

      const s = mockDb.sellers.find((x) => x.id === mockDb.currentUser.id);
      if (s) Object.assign(s, body);
      const m = mockDb.managers.find((x) => x.id === mockDb.currentUser.id);
      if (m) Object.assign(m, body);
    }
    return { user: mockDb.currentUser, success: true } as unknown as T;
  }

  if (cleanEndpoint === 'auth/me') {
    if (!mockDb.currentUser || !mockDb.currentUser.id) {
      throw new ApiError('Unauthenticated in mock engine', 401);
    }
    return { user: mockDb.currentUser } as unknown as T;
  }

  if (cleanEndpoint === 'auth/password') {
    return { success: true, message: 'Password updated successfully in demo mode.' } as unknown as T;
  }

  if (cleanEndpoint === 'auth/forgot-password') {
    return { success: true, message: 'Password recovery email sent (demo mode).' } as unknown as T;
  }

  if (cleanEndpoint === 'auth/reset-password') {
    return { success: true, message: 'Password reset successful.' } as unknown as T;
  }

  if (cleanEndpoint === 'health') {
    return { status: 'ok', database: 'in-memory mock UI engine' } as unknown as T;
  }

  // ----------------------------------------------------
  // Seller: Dashboard
  // ----------------------------------------------------
  if (cleanEndpoint === 'seller/dashboard') {
    const todaySales = mockDb.sales.filter((s) => s.status === 'CONFIRMED');
    const todayAmountPaise = todaySales.reduce((acc, s) => acc + s.totalAmountPaise, 0);
    const todayPackets = todaySales.reduce((acc, s) => acc + s.packetCount, 0);
    const pendingApprovalsCount = mockDb.sales.filter((s) => s.status === 'PENDING').length;

    const data: SellerDashboardData = {
      todaySalesPaise: todayAmountPaise,
      todaySalesAmountPaise: todayAmountPaise,
      todayOrdersCount: todaySales.length,
      todayPacketsSold: todayPackets,
      monthSalesPaise: todayAmountPaise * 4,
      lowStockCount: mockDb.inventory.balance < 50 ? 1 : 0,
      stockBalance: mockDb.inventory.balance,
      pendingApprovalsCount,
      activeShift: mockDb.currentShift,
      metrics: {
        assignedPackets: 250,
        soldPackets: todayPackets,
        remainingPackets: mockDb.inventory.balance,
        totalIncentivePaise: todayPackets * 200,
        totalIncentiveRupees: (todayPackets * 200) / 100,
      },
      recentSales: mockDb.sales.slice(0, 5),
    };
    return data as unknown as T;
  }

  // ----------------------------------------------------
  // Seller: Customers
  // ----------------------------------------------------
  if (cleanEndpoint === 'seller/customers' && method === 'GET') {
    let list = [...mockDb.customers];
    const search = options.params?.search;
    if (search && typeof search === 'string') {
      const q = search.toLowerCase();
      list = list.filter(
        (c) =>
          c.shopName.toLowerCase().includes(q) ||
          c.ownerName.toLowerCase().includes(q) ||
          c.phone.includes(q)
      );
    }
    return {
      items: list,
      pagination: { page: 1, pageSize: 50, total: list.length, totalPages: 1 },
    } as unknown as T;
  }

  if (
    (cleanEndpoint.startsWith('seller/customers/') ||
      cleanEndpoint.startsWith('manager/customers/') ||
      cleanEndpoint.startsWith('admin/customers/')) &&
    method === 'GET'
  ) {
    const id = cleanEndpoint.replace(/^(?:seller|manager|admin)\/customers\//, '');
    if (id.startsWith('pincode/')) {
      const pincode = id.replace('pincode/', '');
      const response: PincodeLookupResponse = {
        pincode,
        state: 'Madhya Pradesh',
        district: 'Indore',
        village: 'Rau',
        villages: ['Rau', 'Pithampur', 'Mhow', 'Hatod', 'Sanwer', 'Indore City'],
      };
      return response as unknown as T;
    }
    const customer = mockDb.customers.find((c) => c.id === id) || mockDb.customers[0];
    return { customer } as unknown as T;
  }

  if ((cleanEndpoint === 'seller/customers' || cleanEndpoint === 'manager/customers' || cleanEndpoint === 'admin/customers') && method === 'POST') {
    if (cleanEndpoint === 'manager/customers' && mockDb.currentUser.role === 'MANAGER' && !canOnboardCustomers(mockDb.currentUser)) {
      throw new ApiError('Forbidden: Your territory manager account does not have permission to onboard customers.', 403);
    }
    const dupMatch = findDuplicateCustomerMatch(mockDb.customers, {
      phone: body.phone,
      latitude: body.latitude != null ? Number(body.latitude) : null,
      longitude: body.longitude != null ? Number(body.longitude) : null,
    });
    if (dupMatch) {
      throw new ApiError(formatDuplicateCustomerMessage(dupMatch), 409);
    }
    const category = mockDb.categories.find((cat) => cat.id === body.categoryId) || mockDb.categories[0];
    const newCustomer: CustomerItem = {
      id: `cust_${Date.now()}`,
      shopName: body.shopName || 'Retail Shop',
      ownerName: body.ownerName || body.contactName || 'Store Owner',
      email: body.email,
      phone: body.phone || '+919876543210',
      categoryId: body.categoryId || category?.id,
      category,
      sellerId: mockDb.currentUser.id,
      seller: { id: mockDb.currentUser.id, name: mockDb.currentUser.name },
      address: body.address || 'Market Road',
      pincode: body.pincode || '452001',
      state: body.state || 'Madhya Pradesh',
      district: body.district || 'Indore',
      village: body.village || null,
      latitude: Number(body.latitude) || 22.7196,
      longitude: Number(body.longitude) || 75.8577,
      photoUrl: 'https://images.unsplash.com/photo-1586015555751-63bb77f4322a?w=400',
      active: true,
      createdAt: new Date().toISOString(),
    };
    mockDb.customers.unshift(newCustomer);
    return { customer: newCustomer } as unknown as T;
  }

  // ----------------------------------------------------
  // Customer: PATCH Update
  // ----------------------------------------------------
  if (
    (cleanEndpoint.startsWith('seller/customers/') ||
      cleanEndpoint.startsWith('manager/customers/') ||
      cleanEndpoint.startsWith('admin/customers/')) &&
    method === 'PATCH' &&
    !cleanEndpoint.endsWith('/photo')
  ) {
    const customerId = cleanEndpoint.replace(/^(?:seller|manager|admin)\/customers\//, '');
    let customer = mockDb.customers.find((c) => c.id === customerId);

    let matchedCategory: CategoryItem | undefined;
    if (body.categoryId) {
      matchedCategory = mockDb.categories.find((cat) => cat.id === body.categoryId);
    }

    if (customer) {
      if (body.shopName !== undefined) {
        customer.shopName = body.shopName;
        customer.name = body.shopName;
      }
      if (body.ownerName !== undefined) {
        customer.ownerName = body.ownerName;
        customer.contactName = body.ownerName;
      } else if (body.contactName !== undefined) {
        customer.ownerName = body.contactName;
        customer.contactName = body.contactName;
      }
      if (body.email !== undefined) customer.email = body.email;
      if (body.phone !== undefined) customer.phone = body.phone;
      if (body.categoryId !== undefined) {
        customer.categoryId = body.categoryId;
        if (matchedCategory) {
          customer.category = matchedCategory;
        } else if (body.categoryId) {
          customer.category = {
            id: body.categoryId,
            name: (body as any).category?.name || (body as any).categoryName || 'General Store',
            active: true,
          };
        }
      }
      if (body.address !== undefined) customer.address = body.address;
      if (body.pincode !== undefined) customer.pincode = body.pincode;
      if (body.state !== undefined) customer.state = body.state;
      if (body.district !== undefined) customer.district = body.district;
      if (body.village !== undefined) customer.village = body.village;
      if (body.latitude !== undefined) customer.latitude = Number(body.latitude);
      if (body.longitude !== undefined) customer.longitude = Number(body.longitude);
      if (body.sellerId !== undefined) {
        customer.sellerId = body.sellerId;
        const matchedSeller = mockDb.sellers.find((s) => s.id === body.sellerId || (s as any).sellerId === body.sellerId);
        if (matchedSeller) {
          customer.seller = { id: matchedSeller.id, name: matchedSeller.name };
        }
      }
      if (body.photoUrl !== undefined) customer.photoUrl = body.photoUrl;
      if (body.photoPath !== undefined) customer.photoPath = body.photoPath;
      if (body.noPhotoReason !== undefined) customer.noPhotoReason = body.noPhotoReason;
      if (body.active !== undefined) customer.active = Boolean(body.active);
      customer.updatedAt = new Date().toISOString();
    } else {
      const category =
        matchedCategory ||
        (body.categoryId ? mockDb.categories.find((cat) => cat.id === body.categoryId) : undefined) ||
        mockDb.categories[0];
      const sellerId = body.sellerId || mockDb.currentUser?.id || 'usr_seller_default';
      const matchedSeller = mockDb.sellers.find((s) => s.id === sellerId || (s as any).sellerId === sellerId);
      const sellerInfo = matchedSeller
        ? { id: matchedSeller.id, name: matchedSeller.name }
        : { id: mockDb.currentUser?.id || 'usr_seller_default', name: mockDb.currentUser?.name || 'Assigned Seller' };

      customer = {
        id: customerId,
        shopName: body.shopName || body.name || 'Retail Shop',
        ownerName: body.ownerName || body.contactName || 'Store Owner',
        contactName: body.ownerName || body.contactName || 'Store Owner',
        name: body.shopName || body.name || 'Retail Shop',
        email: body.email || '',
        phone: body.phone || '+91 98765 00000',
        categoryId: body.categoryId || category?.id || 'cat_kirana',
        category: category || { id: body.categoryId || 'cat_kirana', name: 'Kirana', active: true },
        sellerId,
        seller: sellerInfo,
        address: body.address || 'Market Road',
        pincode: body.pincode || '452001',
        state: body.state || 'Madhya Pradesh',
        district: body.district || 'Indore',
        village: body.village || null,
        latitude: body.latitude != null ? Number(body.latitude) : 22.7196,
        longitude: body.longitude != null ? Number(body.longitude) : 75.8577,
        photoUrl: body.photoUrl || body.photoPath || 'https://images.unsplash.com/photo-1586015555751-63bb77f4322a?w=400',
        photoPath: body.photoPath || null,
        noPhotoReason: body.noPhotoReason || null,
        active: body.active !== undefined ? Boolean(body.active) : true,
        createdAt: new Date().toISOString(),
        updatedAt: new Date().toISOString(),
      };
      mockDb.customers.unshift(customer);
    }

    return { customer } as unknown as T;
  }

  if (cleanEndpoint.includes('/photo') && method === 'POST') {
    return { photoUrl: 'https://images.unsplash.com/photo-1578916171728-46686eac8d58?w=400' } as unknown as T;
  }

  // ----------------------------------------------------
  // Seller: Products & Inventory
  // ----------------------------------------------------
  if (cleanEndpoint === 'seller/products' || cleanEndpoint === 'manager/products' || cleanEndpoint === 'admin/products') {
    return { items: mockDb.products } as unknown as T;
  }

  if (cleanEndpoint === 'seller/inventory') {
    return mockDb.inventory as unknown as T;
  }

  if (cleanEndpoint === 'seller/inventory/transactions') {
    return {
      items: mockDb.transactions,
      pagination: { page: 1, pageSize: 50, total: mockDb.transactions.length, totalPages: 1 },
    } as unknown as T;
  }

  // ----------------------------------------------------
  // Seller: Sales
  // ----------------------------------------------------
  if (cleanEndpoint === 'seller/sales' && method === 'GET') {
    let list = mockDb.sales;
    const filterCustomerId = options?.params?.customerId;
    const filterStatus = options?.params?.status;
    if (filterCustomerId) {
      list = list.filter((s: any) => (s.customer?.id || s.customerId) === filterCustomerId);
    }
    if (filterStatus) {
      list = list.filter((s: any) => s.status === filterStatus);
    }
    return {
      items: list,
      pagination: { page: 1, pageSize: 50, total: list.length, totalPages: 1 },
    } as unknown as T;
  }

  if (cleanEndpoint === 'seller/sales' && method === 'POST') {
    const rawHeaders = (options.headers || {}) as any;
    let headerKey: string | null = null;
    if (typeof rawHeaders.get === 'function') {
      headerKey = rawHeaders.get('X-Idempotency-Key') || rawHeaders.get('x-idempotency-key');
    } else if (rawHeaders && typeof rawHeaders === 'object') {
      const matchKey = Object.keys(rawHeaders).find(
        (k) => k.toLowerCase() === 'x-idempotency-key'
      );
      if (matchKey) {
        headerKey = rawHeaders[matchKey];
      }
    }
    const idempotencyKey = headerKey || body.requestKey || body.idempotencyKey;
    const requestingUserId = mockDb.currentUser?.id || 'anonymous';
    const requestFingerprint = `${body.customerId || ''}#${body.paymentMode || ''}#${body.paymentReference || ''}#${JSON.stringify(body.items || [])}`;

    if (idempotencyKey && mockDb.processedIdempotencyKeys.has(idempotencyKey)) {
      const existing = mockDb.processedIdempotencyKeys.get(idempotencyKey)!;
      if (existing.userId === requestingUserId && existing.fingerprint === requestFingerprint) {
        return { sale: existing.sale } as unknown as T;
      }
      throw new ApiError('Conflict: Idempotency key already used with different request parameters', 409);
    }

    const customer = mockDb.customers.find((c) => c.id === body.customerId) || mockDb.customers[0];
    const items = body.items || [];
    let totalAmountPaise = 0;
    let packetCount = 0;
    let isBelowMinimum = false;

    const lineItems = items.map((it: any, idx: number) => {
      const prod = mockDb.products.find((p) => p.id === it.productId);
      const unitPrice = it.unitPricePaise;
      const minPrice = prod?.minimumPricePaise || mockDb.settings.minimumSalePricePaise || 2500;
      if (unitPrice < minPrice) {
        isBelowMinimum = true;
      }
      const itemTotal = unitPrice * it.quantity;
      totalAmountPaise += itemTotal;
      packetCount += it.quantity;
      return {
        id: `sli_${Date.now()}_${idx}`,
        productId: it.productId,
        productName: prod?.name || 'FemmeFlo Product',
        quantity: it.quantity,
        unitPricePaise: unitPrice,
        totalPricePaise: itemTotal,
      };
    });

    const status = isBelowMinimum ? 'PENDING' : 'CONFIRMED';
    const newSale: SaleItem = {
      id: `sale_${Date.now()}`,
      saleNumber: `FF-2026-${String(mockDb.sales.length + 420).padStart(5, '0')}`,
      customerId: body.customerId,
      customer,
      sellerId: mockDb.currentUser.id,
      seller: { id: mockDb.currentUser.id, name: mockDb.currentUser.name },
      totalAmountPaise,
      packetCount,
      status,
      paymentMode: body.paymentMode || 'CASH',
      paymentReference: body.paymentReference || null,
      paidAt: status === 'CONFIRMED' && body.paymentMode !== 'PENDING' ? new Date().toISOString() : null,
      approvalReason: isBelowMinimum ? 'Unit price requested below standard floor price.' : null,
      items: lineItems,
      createdAt: new Date().toISOString(),
      confirmedAt: status === 'CONFIRMED' ? new Date().toISOString() : null,
    };

    mockDb.sales.unshift(newSale);

    if (idempotencyKey) {
      mockDb.processedIdempotencyKeys.set(idempotencyKey, {
        userId: requestingUserId,
        fingerprint: requestFingerprint,
        sale: newSale,
      });
    }

    // If confirmed, update stock
    if (status === 'CONFIRMED') {
      mockDb.inventory.balance = Math.max(0, mockDb.inventory.balance - packetCount);
      mockDb.inventory.soldPackets += packetCount;
      mockDb.transactions.unshift({
        id: `st_${Date.now()}`,
        productId: items[0]?.productId || 'prod_01',
        product: { name: lineItems[0]?.productName || 'FemmeFlo Sanitary Napkins' },
        quantity: packetCount,
        type: 'SALE',
        reference: newSale.saleNumber,
        sourceLocation: mockDb.inventory.locationName,
        targetLocation: customer.shopName,
        createdAt: new Date().toISOString(),
      });
    }

    return { sale: newSale } as unknown as T;
  }

  if (cleanEndpoint.startsWith('seller/sales/') && method === 'GET') {
    const id = cleanEndpoint.replace('seller/sales/', '');
    const sale = mockDb.sales.find((s) => s.id === id) || mockDb.sales[0];
    return { sale } as unknown as T;
  }

  if (cleanEndpoint.startsWith('seller/sales/') && cleanEndpoint.endsWith('/payment') && method === 'PATCH') {
    const id = cleanEndpoint.replace('seller/sales/', '').replace('/payment', '');
    const sale = mockDb.sales.find((s) => s.id === id);
    if (sale) {
      sale.paymentMode = (body.mode || body.paymentMode || 'CASH');
      sale.paymentReference = body.paymentReference || 'COLLECTED-IN-PERSON';
      sale.paidAt = new Date().toISOString();
      return { sale } as unknown as T;
    }
    return { sale: mockDb.sales[0] } as unknown as T;
  }

  if (cleanEndpoint.startsWith('seller/sales/') && cleanEndpoint.endsWith('/payment-sent') && method === 'PATCH') {
    const id = cleanEndpoint.replace('seller/sales/', '').replace('/payment-sent', '');
    const sale = mockDb.sales.find((s) => s.id === id) || mockDb.sales[0];
    if (sale) {
      sale.paymentSentAt = body.sentAt || new Date().toISOString();
      sale.paymentSentRemark = body.remark || null;
      return { sale } as unknown as T;
    }
    return { sale: mockDb.sales[0] } as unknown as T;
  }

  // Seller / Manager: Update Sale Price & Resubmit for Reapproval
  if (
    (cleanEndpoint.startsWith('seller/sales/') || cleanEndpoint.startsWith('manager/sales/')) &&
    !cleanEndpoint.endsWith('/payment') &&
    !cleanEndpoint.endsWith('/payment-sent') &&
    method === 'PATCH'
  ) {
    const segments = cleanEndpoint.split('/');
    const id = segments[2];
    const sale = mockDb.sales.find((s) => s.id === id) || mockDb.sales[0];
    if (sale) {
      if (body.unitPricePaise) {
        const unitPrice = Number(body.unitPricePaise);
        sale.unitPricePaise = unitPrice;
        const qty = sale.packetCount || sale.quantity || 1;
        sale.totalAmountPaise = qty * unitPrice;
        sale.totalPaise = sale.totalAmountPaise;
        if (sale.items && sale.items.length > 0) {
          sale.items.forEach((it: any) => {
            it.unitPricePaise = unitPrice;
            it.totalPricePaise = (it.quantity || 1) * unitPrice;
          });
        }
        if (sale.lineItems && sale.lineItems.length > 0) {
          sale.lineItems.forEach((it: any) => {
            it.unitPricePaise = unitPrice;
            it.totalPricePaise = (it.quantity || 1) * unitPrice;
          });
        }
        // If sale was rejected or below threshold, revising unit price transitions it to PENDING_APPROVAL
        if (sale.status === 'REJECTED' || !sale.status) {
          sale.status = 'PENDING_APPROVAL';
          sale.rejectionReason = undefined;
          sale.approvalReason = `Price revised to ₹${(unitPrice / 100).toFixed(2)} for reapproval.`;
          sale.resubmittedAt = new Date().toISOString();
        }
      }
      if (body.customerFeedback) {
        sale.customerFeedback = body.customerFeedback;
      }
      return { sale } as unknown as T;
    }
    return { sale: mockDb.sales[0] } as unknown as T;
  }

  // ----------------------------------------------------
  // Seller: Incentives & Reports
  // ----------------------------------------------------
  if (cleanEndpoint === 'seller/incentives') {
    return mockDb.incentives as unknown as T;
  }

  if (cleanEndpoint === 'seller/reports' && method === 'GET') {
    const combinedShifts = mockDb.currentShift
      ? [mockDb.currentShift, ...mockDb.shiftHistory.filter((s) => s.id !== mockDb.currentShift?.id)]
      : mockDb.shiftHistory;
    return composeFallbackSellerReport({
      shifts: combinedShifts,
      sales: mockDb.sales,
      incentives: mockDb.incentives,
      fromDateKey: options.params?.from ? String(options.params.from) : undefined,
      toDateKey: options.params?.to ? String(options.params.to) : undefined,
    }) as unknown as T;
  }

  // ----------------------------------------------------
  // Seller: Shifts & Attendance
  // ----------------------------------------------------
  if (cleanEndpoint === 'seller/shifts/current') {
    return { shift: mockDb.currentShift } as unknown as T;
  }

  if (cleanEndpoint === 'seller/shifts/start' && method === 'POST') {
    const payload = body as StartShiftPayload;
    const newShift: Shift = {
      id: `shift_${Date.now()}`,
      sellerId: mockDb.currentUser.id,
      status: 'ACTIVE',
      startTime: new Date().toISOString(),
      startOdometerKm: payload.startOdometerKm ?? 0,
      startLatitude: payload.startLatitude || 22.7196,
      startLongitude: payload.startLongitude || 75.8577,
      visits: [],
    };
    mockDb.currentShift = newShift;
    return { shift: newShift } as unknown as T;
  }

  if (cleanEndpoint === 'seller/shifts/check-in' && method === 'POST') {
    const payload = body as CheckInPayload;
    const customer = mockDb.customers.find((c) => c.id === payload.customerId) || mockDb.customers[0];
    const visit: ShiftVisit = {
      id: `visit_${Date.now()}`,
      shiftId: mockDb.currentShift?.id || 'shift_active',
      customerId: payload.customerId || customer?.id || 'c_default',
      customer: customer ? { shopName: customer.shopName, ownerName: customer.ownerName } : undefined,
      checkInTime: new Date().toISOString(),
      latitude: payload.latitude || customer?.latitude,
      longitude: payload.longitude || customer?.longitude,
      orderPlaced: false,
    };
    if (mockDb.currentShift) {
      mockDb.currentShift.visits = mockDb.currentShift.visits || [];
      mockDb.currentShift.visits.push(visit);
    }
    return { visit } as unknown as T;
  }

  if (cleanEndpoint === 'seller/shifts/check-out' && method === 'POST') {
    const payload = body as CheckOutPayload;
    let visit: ShiftVisit | undefined;
    if (mockDb.currentShift?.visits) {
      visit = mockDb.currentShift.visits.find((v) => v.id === payload.visitId);
      if (visit) {
        visit.checkOutTime = new Date().toISOString();
        visit.summary = payload.summary || 'Visit completed.';
        visit.orderPlaced = payload.orderPlaced ?? false;
      }
    }
    return { visit: visit || { id: payload.visitId, shiftId: 's', customerId: 'c', checkInTime: '' } } as unknown as T;
  }

  if (cleanEndpoint === 'seller/shifts/end' && method === 'POST') {
    const payload = body as EndShiftPayload;
    if (mockDb.currentShift) {
      mockDb.currentShift.status = 'COMPLETED';
      mockDb.currentShift.endTime = new Date().toISOString();
      mockDb.currentShift.endOdometerKm = payload.endOdometerKm ?? 0;
      mockDb.currentShift.endLatitude = payload.endLatitude || 22.7196;
      mockDb.currentShift.endLongitude = payload.endLongitude || 75.8577;
      mockDb.shiftHistory.unshift(mockDb.currentShift);
      const finishedShift = mockDb.currentShift;
      mockDb.currentShift = null;
      return { shift: finishedShift } as unknown as T;
    }
    return {
      shift: {
        id: `shift_${Date.now()}`,
        sellerId: mockDb.currentUser.id,
        status: 'COMPLETED',
        startTime: new Date().toISOString(),
        startOdometerKm: payload.endOdometerKm,
        endOdometerKm: payload.endOdometerKm,
      },
    } as unknown as T;
  }

  if (cleanEndpoint === 'seller/shifts/history') {
    const page = Number(options.params?.page || 1);
    const pageSize = options.params?.pageSize ? Number(options.params.pageSize) : 20;
    const fromMs = options.params?.from ? new Date(String(options.params.from)).getTime() : null;
    const toMs = options.params?.to ? new Date(String(options.params.to)).getTime() : null;
    const statusFilter = options.params?.status ? String(options.params.status) : null;
    const all = mockDb.shiftHistory.filter((s) => {
      if (statusFilter && statusFilter !== 'ALL' && s.status !== statusFilter) return false;
      const startMs = new Date(s.startTime).getTime();
      if (fromMs !== null && !Number.isNaN(fromMs) && startMs < fromMs) return false;
      if (toMs !== null && !Number.isNaN(toMs) && startMs > toMs) return false;
      return true;
    });
    const startIndex = (page - 1) * pageSize;
    const items = options.params?.pageSize ? all.slice(startIndex, startIndex + pageSize) : all;
    return {
      items,
      pagination: {
        page,
        pageSize,
        total: all.length,
        totalPages: Math.ceil(all.length / pageSize) || 1,
      },
    } as unknown as T;
  }

  // ----------------------------------------------------
  // Manager Endpoints
  // ----------------------------------------------------
  if (cleanEndpoint === 'manager/dashboard') {
    const managerDash: ManagerDashboardData = {
      ...MOCK_MANAGER_DASHBOARD,
      totalCustomers: mockDb.customers.length,
      totalSellers: mockDb.sellers.length,
    };
    return managerDash as unknown as T;
  }

  if (cleanEndpoint === 'manager/sellers' && method === 'GET') {
    if (mockDb.currentUser.role === 'MANAGER' && !canViewSellers(mockDb.currentUser)) {
      throw new ApiError('Forbidden: Your territory manager account does not have permission to view field officers.', 403);
    }
    return {
      items: mockDb.sellers,
      pagination: { page: 1, pageSize: 50, total: mockDb.sellers.length, totalPages: 1 },
    } as unknown as T;
  }

  if (cleanEndpoint === 'manager/sellers' && method === 'POST') {
    if (mockDb.currentUser.role === 'MANAGER' && !canOnboardSellers(mockDb.currentUser)) {
      throw new ApiError('Forbidden: Your territory manager account does not have permission to onboard field officers.', 403);
    }
    const newSeller: ManagerSellerItem = {
      id: `usr_seller_${Date.now()}`,
      sellerId: `usr_seller_${Date.now()}`,
      name: body.name,
      email: body.email,
      phone: body.phone || '+91 98765 00000',
      role: 'SELLER',
      active: body.active !== undefined ? Boolean(body.active) : true,
      designation: body.designation || 'Field Sales Officer',
      employeeCode: body.employeeCode || `FF-FO-${Date.now().toString().slice(-3)}`,
      alternatePhone: body.alternatePhone,
      aadhaarNumber: body.aadhaarNumber,
      drivingLicenseNumber: body.drivingLicenseNumber,
      qualification: body.qualification,
      address: body.address,
      pincode: body.pincode,
      state: body.state || 'Maharashtra',
      district: body.district || 'Thane',
      village: body.village || 'Diva',
      managerId: mockDb.currentUser.id,
      customersCount: 0,
      totalSalesPaise: 0,
      createdAt: new Date().toISOString(),
    };
    mockDb.sellers.unshift(newSeller);
    return { seller: newSeller } as unknown as T;
  }

  if (cleanEndpoint.startsWith('manager/sellers/') && method === 'GET') {
    if (mockDb.currentUser.role === 'MANAGER' && !canViewSellers(mockDb.currentUser)) {
      throw new ApiError('Forbidden: Your territory manager account does not have permission to view field officers.', 403);
    }
    const id = cleanEndpoint.replace('manager/sellers/', '');
    const seller = mockDb.sellers.find((s) => s.id === id || s.sellerId === id) || mockDb.sellers[0];
    return { seller } as unknown as T;
  }

  if (cleanEndpoint === 'manager/customers' || cleanEndpoint === 'admin/customers') {
    if (mockDb.currentUser.role === 'MANAGER' && !canViewCustomers(mockDb.currentUser)) {
      throw new ApiError('Forbidden: Your territory manager account does not have permission to view customer directory.', 403);
    }
    return {
      items: mockDb.customers,
      pagination: { page: 1, pageSize: 50, total: mockDb.customers.length, totalPages: 1 },
    } as unknown as T;
  }

  if ((cleanEndpoint === 'manager/customers/bulk' || cleanEndpoint === 'seller/customers/bulk' || cleanEndpoint === 'admin/customers/bulk') && method === 'POST') {
    if (cleanEndpoint === 'manager/customers/bulk' && mockDb.currentUser.role === 'MANAGER' && !canOnboardCustomers(mockDb.currentUser)) {
      throw new ApiError('Forbidden: Your territory manager account does not have permission to onboard customers.', 403);
    }
    const rows = (body.customers || []) as any[];
    const created: CustomerItem[] = [];
    for (const r of rows) {
      const categoryId = r.categoryId || body.defaultCategoryId;
      const matchedCategory = mockDb.categories.find(
        (cat) => cat.id === categoryId || cat.name?.toLowerCase() === (r.category || '').toLowerCase()
      ) || mockDb.categories[0];

      const sellerId = r.sellerId || body.defaultSellerId || mockDb.currentUser.id;
      const assignedSeller = mockDb.sellers.find((s) => s.id === sellerId || (s as any).sellerId === sellerId);
      const sellerInfo = assignedSeller
        ? { id: assignedSeller.id, name: assignedSeller.name }
        : { id: mockDb.currentUser.id, name: mockDb.currentUser.name };

      const cust: CustomerItem = {
        id: `cust_${Date.now()}_${Math.random().toString(36).substring(2, 6)}`,
        shopName: r.shopName || 'Retail Shop',
        ownerName: r.ownerName || r.contactName || 'Owner',
        phone: r.phone || '+91 98765 00000',
        email: r.email,
        categoryId: matchedCategory?.id || categoryId,
        category: matchedCategory || r.category || 'Retail Store',
        sellerId,
        seller: sellerInfo,
        address: r.address || r.streetName || '',
        district: r.district || body.defaultDistrict || 'Indore',
        village: r.village || body.defaultVillage || undefined,
        state: r.state || body.defaultState || 'Madhya Pradesh',
        pincode: r.pincode || body.defaultPincode || '452001',
        active: true,
        createdAt: new Date().toISOString(),
      };
      mockDb.customers.unshift(cust);
      created.push(cust);
    }
    return {
      success: true,
      createdCount: created.length,
      failedCount: 0,
      errors: [],
    } as unknown as T;
  }

  if (cleanEndpoint === 'manager/inventory') {
    if (mockDb.currentUser.role === 'MANAGER' && !canMonitorStock(mockDb.currentUser)) {
      throw new ApiError('Forbidden: Your territory manager account does not have permission to monitor territory stock.', 403);
    }
    const sellersList = [...mockDb.sellers];
    // If the manager is a dual-role seller or manager themselves
    if (!sellersList.some((s) => s.id === mockDb.currentUser.id)) {
      sellersList.unshift({
        id: mockDb.currentUser.id,
        name: `${mockDb.currentUser.name} (You / Manager)`,
        phone: mockDb.currentUser.phone,
        state: mockDb.currentUser.state,
        district: mockDb.currentUser.district,
        village: mockDb.currentUser.village,
        active: true,
        isSeller: true,
        balance: mockDb.inventory.balance,
        assignedPackets: 250 + Math.max(0, mockDb.inventory.balance - 180),
      } as any);
    }

    const sellerItems = sellersList.map((s) => {
      const isCurrent = s.id === mockDb.currentUser.id;
      const assigned = isCurrent
        ? 250 + Math.max(0, mockDb.inventory.balance - 180)
        : ((s as any).assignedPackets ?? 100);
      const remaining = isCurrent
        ? mockDb.inventory.balance
        : ((s as any).balance ?? Math.max(0, 100 - (s.totalSalesPaise ? Math.floor(s.totalSalesPaise / 2500) : 10)));
      const sold = Math.max(0, assigned - remaining);

      return {
        seller: s,
        assigned,
        sold,
        remaining,
      };
    });

    const totalAssigned = sellerItems.reduce((acc, item) => acc + item.assigned, 0);
    const totalSold = sellerItems.reduce((acc, item) => acc + item.sold, 0);
    const totalRemaining = sellerItems.reduce((acc, item) => acc + item.remaining, 0);

    return {
      summary: {
        totalSellers: sellersList.length,
        totalAssigned,
        totalSold,
        totalRemaining,
      },
      sellers: sellerItems,
      products: mockDb.products,
    } as unknown as T;
  }

  if (cleanEndpoint === 'manager/shifts') {
    const fromMs = options.params?.from ? new Date(String(options.params.from)).getTime() : null;
    const toMs = options.params?.to ? new Date(String(options.params.to)).getTime() : null;
    const statusFilter = options.params?.status ? String(options.params.status) : null;
    const allShifts = ([mockDb.currentShift, ...mockDb.shiftHistory].filter(Boolean) as Shift[]).filter((s) => {
      if (statusFilter && statusFilter !== 'ALL' && s.status !== statusFilter) return false;
      const startMs = new Date(s.startTime).getTime();
      if (fromMs !== null && !Number.isNaN(fromMs) && startMs < fromMs) return false;
      if (toMs !== null && !Number.isNaN(toMs) && startMs > toMs) return false;
      return true;
    });
    return {
      items: allShifts,
      shifts: allShifts,
      pagination: { page: 1, pageSize: 50, total: allShifts.length, totalPages: 1 },
    } as unknown as T;
  }

  if (cleanEndpoint === 'manager/sales') {
    return {
      items: mockDb.sales,
      pagination: { page: 1, pageSize: 50, total: mockDb.sales.length, totalPages: 1 },
    } as unknown as T;
  }

  // ----------------------------------------------------
  // Admin Endpoints
  // ----------------------------------------------------
  if (cleanEndpoint === 'admin/dashboard') {
    let sales = mockDb.sales.filter((s) => s.status === 'CONFIRMED');
    if (options.params?.sellerId) {
      sales = sales.filter((s) => s.sellerId === options.params?.sellerId);
    }
    if (options.params?.district) {
      sales = sales.filter((s) => s.customer?.district?.toLowerCase() === String(options.params?.district).toLowerCase());
    }
    if (options.params?.state) {
      sales = sales.filter((s) => s.customer?.state?.toLowerCase() === String(options.params?.state).toLowerCase());
    }

    const totalRevenuePaise = sales.reduce((acc, s) => acc + (s.totalAmountPaise || s.totalPaise || 0), 0);
    const totalPacketsSold = sales.reduce((acc, s) => acc + (s.packetCount || s.quantity || 0), 0);
    const pendingCount = mockDb.sales.filter((s) => s.status === 'PENDING').length;

    const adminDash: AdminDashboardData = {
      totalRevenuePaise: totalRevenuePaise || MOCK_ADMIN_DASHBOARD.totalRevenuePaise,
      totalPacketsSold: totalPacketsSold || MOCK_ADMIN_DASHBOARD.totalPacketsSold,
      totalCustomers: mockDb.customers.length,
      activeSellers: mockDb.sellers.length,
      pendingApprovalsCount: pendingCount,
      warehouseStockBalance: MOCK_ADMIN_DASHBOARD.warehouseStockBalance,
      metrics: {
        totalPacketsSold: totalPacketsSold || MOCK_ADMIN_DASHBOARD.totalPacketsSold,
        totalEarningsPaise: totalRevenuePaise || MOCK_ADMIN_DASHBOARD.totalRevenuePaise,
        totalEarningsRupees: (totalRevenuePaise || MOCK_ADMIN_DASHBOARD.totalRevenuePaise) / 100,
        totalStates: 4,
        totalShops: mockDb.customers.length,
        totalManagers: mockDb.managers.length,
        totalSellers: mockDb.sellers.length,
        totalInventory: 15000,
        hqStock: 10000,
        warehouseStock: 3500,
        sellerStock: 1500,
      },
    };
    return adminDash as unknown as T;
  }

  if (cleanEndpoint === 'admin/dashboard/filters') {
    const custLocs = mockDb.customers.map((c) => ({
      state: (c.state || '').trim(),
      district: (c.district || '').trim(),
      village: (c.village || '').trim(),
    })).filter((loc) => loc.state || loc.district || loc.village);

    const states = Array.from(new Set(custLocs.map((c) => c.state).filter(Boolean))).sort();
    const districts = Array.from(new Set(custLocs.map((c) => c.district).filter(Boolean))).sort();
    const villages = Array.from(new Set(custLocs.map((c) => c.village).filter(Boolean))).sort();

    return {
      categories: mockDb.categories,
      customerLocations: custLocs,
      managers: mockDb.managers,
      sellers: mockDb.sellers,
      states,
      districts,
      villages,
    } as unknown as T;
  }

  if (cleanEndpoint === 'admin/invoices' && method === 'GET') {
    const list = mockDb.sales.map((s, idx) => ({
      id: `inv_${s.id}`,
      number: s.invoice?.number || s.saleNumber || `INV-${String(idx + 1).padStart(3, '0')}`,
      saleId: s.id,
      createdAt: s.createdAt,
      sale: {
        id: s.id,
        quantity: s.packetCount || s.quantity || 0,
        totalPaise: s.totalAmountPaise || s.totalPaise || 0,
        paymentMode: s.paymentMode,
        customer: s.customer,
        seller: s.seller,
      },
    }));
    return {
      items: list,
      invoices: list,
      pagination: { page: 1, pageSize: 20, total: list.length, totalPages: 1 },
    } as unknown as T;
  }

  if (cleanEndpoint.startsWith('admin/invoices/') && method === 'GET') {
    const id = cleanEndpoint.replace('admin/invoices/', '');
    const sale = mockDb.sales[0];
    return {
      invoice: {
        id,
        number: sale.invoice?.number || sale.saleNumber || 'INV-001',
        saleId: sale.id,
        createdAt: sale.createdAt,
        sale,
      },
    } as unknown as T;
  }

  if (cleanEndpoint === 'admin/approvals' && method === 'GET') {
    const pendingSales = mockDb.sales.filter((s) => s.status === 'PENDING' || s.status === 'PENDING_APPROVAL');
    const items: PendingApprovalItem[] = pendingSales.map((sale) => {
      const totalPaise = sale.totalPaise ?? sale.totalAmountPaise ?? 0;
      const quantity = sale.quantity ?? sale.packetCount ?? 0;
      const unitPricePaise = sale.unitPricePaise || sale.items?.[0]?.unitPricePaise || (quantity > 0 ? Math.round(totalPaise / quantity) : 2200);
      const lineItems = sale.items || sale.lineItems || [];
      return {
        ...sale,
        totalPaise,
        totalAmountPaise: totalPaise,
        quantity,
        packetCount: quantity,
        unitPricePaise,
        lineItems,
        items: lineItems,
        saleNumber: sale.saleNumber || `#${sale.id.slice(0, 8).toUpperCase()}`,
        requestedUnitPricePaise: unitPricePaise,
        minimumPricePaise: mockDb.settings.minimumSalePricePaise,
        isResubmitted: Boolean(sale.resubmittedAt || (sale as any).isResubmitted || (sale as any).resubmitForApproval || (typeof sale.customerFeedback === 'string' && sale.customerFeedback.includes('Price Revised'))),
        resubmitForApproval: Boolean(sale.resubmittedAt || (sale as any).isResubmitted || (sale as any).resubmitForApproval || (typeof sale.customerFeedback === 'string' && sale.customerFeedback.includes('Price Revised'))),
      };
    });
    return {
      items,
      pendingSales: items,
      pagination: { page: 1, pageSize: 20, total: items.length, totalPages: 1 },
    } as unknown as T;
  }

  if (cleanEndpoint.startsWith('admin/approvals/') && cleanEndpoint.endsWith('/approve') && method === 'POST') {
    const saleId = cleanEndpoint.split('/')[2];
    const sale = mockDb.sales.find((s) => s.id === saleId);
    if (sale) {
      sale.status = 'CONFIRMED';
      sale.confirmedAt = new Date().toISOString();

      // Deduct stock balance and record stock ledger transaction upon admin approval
      mockDb.inventory.balance = Math.max(0, mockDb.inventory.balance - sale.packetCount);
      mockDb.inventory.soldPackets += sale.packetCount;
      mockDb.transactions.unshift({
        id: `st_${Date.now()}`,
        productId: sale.items?.[0]?.productId || 'prod_01',
        product: { name: sale.items?.[0]?.productName || 'FemmeFlo Sanitary Napkins' },
        quantity: sale.packetCount,
        type: 'SALE',
        reference: sale.saleNumber,
        sourceLocation: mockDb.inventory.locationName,
        targetLocation: sale.customer?.shopName || 'Retail Customer',
        createdAt: new Date().toISOString(),
      });

      return { sale } as unknown as T;
    }
    return { sale: mockDb.sales[0] } as unknown as T;
  }

  if (cleanEndpoint.startsWith('admin/approvals/') && cleanEndpoint.endsWith('/reject') && method === 'POST') {
    const saleId = cleanEndpoint.split('/')[2];
    const sale = mockDb.sales.find((s) => s.id === saleId);
    if (sale) {
      sale.status = 'REJECTED';
      sale.rejectionReason = body.reason || 'Price discount rejected by Super Admin';
      return { sale } as unknown as T;
    }
    return { sale: mockDb.sales[0] } as unknown as T;
  }

  if (cleanEndpoint === 'admin/warehouses' || cleanEndpoint === 'admin/inventory/warehouses') {
    if (method === 'POST') {
      const newWh: WarehouseItem = {
        id: `wh_${Date.now()}_${Math.random().toString(36).substring(2, 6)}`,
        name: body.name || 'New Regional Warehouse',
        code: body.code ? body.code.toUpperCase() : `WH-${Math.floor(100 + Math.random() * 900)}`,
        state: body.state || 'Uttar Pradesh',
        district: body.district || 'Varanasi',
        address: body.address || '',
        active: true,
        type: body.type || 'WAREHOUSE',
        balance: 0,
      };
      mockDb.warehouses.unshift(newWh);
      return {
        success: true,
        warehouse: newWh,
        item: newWh,
        message: 'Warehouse facility registered successfully.',
      } as unknown as T;
    }
    return { items: mockDb.warehouses, warehouses: mockDb.warehouses } as unknown as T;
  }

  if (cleanEndpoint === 'admin/inventory/transactions' && method === 'GET') {
    let list = [...mockDb.transactions];
    const filterType = options?.params?.type ? String(options.params.type).trim().toUpperCase() : '';
    if (filterType && filterType !== 'ALL') {
      if (filterType === 'INWARD' || filterType === 'RECEIPT') {
        list = list.filter((t) => t.type === 'INWARD' || t.type === 'RECEIPT');
      } else if (filterType === 'TRANSFER' || filterType === 'DISPATCH') {
        list = list.filter((t) => t.type === 'TRANSFER' || t.type === 'DISPATCH');
      } else if (filterType === 'SALE' || filterType === 'SALES') {
        list = list.filter((t) => t.type === 'SALE' || t.type === 'SALES');
      } else {
        list = list.filter((t) => t.type === filterType);
      }
    }
    const filterLoc = options?.params?.locationId;
    if (filterLoc) {
      list = list.filter(
        (t: any) =>
          t.sourceLocation === filterLoc ||
          t.targetLocation === filterLoc ||
          t.destinationLocation === filterLoc ||
          t.source?.id === filterLoc ||
          t.destination?.id === filterLoc
      );
    }
    list.sort((a, b) => new Date(b.createdAt).getTime() - new Date(a.createdAt).getTime());

    const page = Number(options?.params?.page) || 1;
    const pageSize = Number(options?.params?.pageSize) || 20;
    const start = (page - 1) * pageSize;
    const paginated = list.slice(start, start + pageSize);

    return {
      items: paginated,
      transactions: paginated,
      pagination: {
        page,
        pageSize,
        total: list.length,
        totalPages: Math.ceil(list.length / pageSize) || 1,
      },
    } as unknown as T;
  }

  if (cleanEndpoint === 'admin/inventory/receipts' && method === 'POST') {
    const items =
      body?.items && body.items.length > 0
        ? body.items
        : [{ productId: body?.productId, quantity: body?.quantity || 0 }];
    for (const item of items) {
      const prod = mockDb.products.find((p) => p.id === item.productId);
      const newTx: any = {
        id: `tx_rcpt_${Date.now()}_${Math.random().toString(36).substring(2, 6)}`,
        type: 'INWARD',
        quantity: Number(item.quantity) || 0,
        productId: item.productId,
        productName: prod?.name || 'Sanitary Napkins',
        productSku: prod?.sku || 'SKU',
        product: prod ? { id: prod.id, name: prod.name, sku: prod.sku } : undefined,
        sourceLocation: 'Factory / Supplier',
        destinationLocation: 'Headquarters (HQ)',
        targetLocation: 'Headquarters (HQ)',
        source: { name: 'Factory / Supplier', type: 'FACTORY' },
        destination: { name: 'Headquarters (HQ)', type: 'HQ' },
        actor: { name: mockDb.currentUser?.name || 'Super Admin', email: mockDb.currentUser?.email || 'admin@femmeflo.in' },
        createdAt: new Date().toISOString(),
      };
      mockDb.transactions.unshift(newTx);
    }
    return { success: true, message: 'Stock receipt recorded successfully in warehouse inventory.' } as unknown as T;
  }

  if (cleanEndpoint === 'admin/inventory/transfers' && method === 'POST') {
    const items =
      body?.items && body.items.length > 0
        ? body.items
        : [{ productId: body?.productId, quantity: body?.quantity || 0 }];
    const sourceLoc =
      (mockDb as any).locations?.find((l: any) => l.id === body?.sourceId) ||
      mockDb.warehouses.find((w) => w.id === body?.sourceId);
    const destLoc =
      (mockDb as any).locations?.find((l: any) => l.id === body?.destinationId) ||
      mockDb.sellers.find((s) => s.id === body?.destinationId) ||
      mockDb.warehouses.find((w) => w.id === body?.destinationId);

    const totalTransferred = items.reduce((sum: number, it: any) => sum + (Number(it.quantity) || 0), 0);
    for (const item of items) {
      const prod = mockDb.products.find((p) => p.id === item.productId);
      const newTx: any = {
        id: `tx_trf_${Date.now()}_${Math.random().toString(36).substring(2, 6)}`,
        type: 'TRANSFER',
        quantity: Number(item.quantity) || 0,
        productId: item.productId,
        productName: prod?.name || 'Sanitary Napkins',
        productSku: prod?.sku || 'SKU',
        product: prod ? { id: prod.id, name: prod.name, sku: prod.sku } : undefined,
        sourceLocation: sourceLoc?.name || 'Headquarters (HQ)',
        destinationLocation: destLoc?.name || 'Regional Depot',
        targetLocation: destLoc?.name || 'Regional Depot',
        source: { name: sourceLoc?.name || 'Headquarters (HQ)', type: 'WAREHOUSE' },
        destination: { name: destLoc?.name || 'Regional Depot', type: 'WAREHOUSE' },
        actor: { name: mockDb.currentUser?.name || 'Super Admin', email: mockDb.currentUser?.email || 'admin@femmeflo.in' },
        reference: body?.requestKey,
        createdAt: new Date().toISOString(),
      };
      mockDb.transactions.unshift(newTx);
    }

    // Reflect inventory across dual-role seller and manager
    if (
      body?.destinationId === mockDb.currentUser.id ||
      body?.destinationId === 'usr_manager_1' ||
      body?.destinationId === 'usr_seller_1' ||
      destLoc?.id === mockDb.currentUser.id ||
      destLoc?.id === 'usr_manager_1' ||
      destLoc?.id === 'usr_seller_1'
    ) {
      mockDb.inventory.balance = (mockDb.inventory.balance || 0) + totalTransferred;
    }
    const matchedSeller = mockDb.sellers.find((s) => s.id === body?.destinationId || s.id === destLoc?.id);
    if (matchedSeller) {
      (matchedSeller as any).balance = ((matchedSeller as any).balance || 0) + totalTransferred;
      (matchedSeller as any).assignedPackets = ((matchedSeller as any).assignedPackets || 100) + totalTransferred;
    }

    return { success: true, message: 'Stock transfer recorded and dispatched.' } as unknown as T;
  }

  if (cleanEndpoint === 'admin/reports/sales') {
    const totalQuantity = mockDb.sales.reduce((acc, s) => acc + (s.quantity || s.packetCount || 0), 0);
    const grossPaise = mockDb.sales.reduce((acc, s) => acc + (s.totalPaise || s.totalAmountPaise || 0), 0);
    return {
      summary: {
        totalSalesCount: mockDb.sales.length,
        totalQuantitySold: totalQuantity,
        grossSalesPaise: grossPaise,
        grossSalesRupees: grossPaise / 100,
        netSalesPaise: grossPaise,
        netSalesRupees: grossPaise / 100,
        averageOrderValueRupees: mockDb.sales.length > 0 ? (grossPaise / 100) / mockDb.sales.length : 0,
      },
      items: mockDb.sales,
    } as unknown as T;
  }

  if (cleanEndpoint === 'admin/managers' && method === 'GET') {
    return {
      items: mockDb.managers,
      pagination: { page: 1, pageSize: 50, total: mockDb.managers.length, totalPages: 1 },
    } as unknown as T;
  }

  if (cleanEndpoint === 'admin/managers' && method === 'POST') {
    const newManager: PublicUser = {
      id: `usr_manager_${Date.now()}`,
      name: body.name,
      email: body.email,
      phone: body.phone || '+91 98765 00000',
      role: 'MANAGER',
      active: true,
      isSeller: Boolean(body.isSeller),
      state: body.state || 'Maharashtra',
      district: body.district || 'Thane',
      village: body.village,
      employeeCode: body.employeeCode,
      aadhaarNumber: body.aadhaarNumber,
      drivingLicenseNumber: body.drivingLicenseNumber,
      qualification: body.qualification,
      alternatePhone: body.alternatePhone,
      address: body.address,
      pincode: body.pincode,
      permissions: body.permissions,
      createdAt: new Date().toISOString(),
    };
    mockDb.managers.unshift(newManager);
    return { manager: newManager, user: newManager } as unknown as T;
  }

  if (cleanEndpoint.startsWith('admin/managers/') && method === 'PATCH' && !cleanEndpoint.includes('/permissions')) {
    const targetId = cleanEndpoint.replace('admin/managers/', '');
    const mgr = mockDb.managers.find((m) => m.id === targetId);
    if (mgr) {
      if (body.isSeller !== undefined) mgr.isSeller = Boolean(body.isSeller);
      if (body.name !== undefined) mgr.name = body.name;
      if (body.email !== undefined) mgr.email = body.email;
      if (body.phone !== undefined) mgr.phone = body.phone;
      if (body.state !== undefined) mgr.state = body.state;
      if (body.district !== undefined) mgr.district = body.district;
      if (body.village !== undefined) mgr.village = body.village;
      if (body.address !== undefined) mgr.address = body.address;
      if (body.pincode !== undefined) mgr.pincode = body.pincode;
      if (body.alternatePhone !== undefined) mgr.alternatePhone = body.alternatePhone;
      if (body.active !== undefined) mgr.active = Boolean(body.active);
      return { manager: mgr, user: mgr } as unknown as T;
    }
    return { success: true } as unknown as T;
  }

  if ((cleanEndpoint.startsWith('admin/sellers/') || cleanEndpoint.startsWith('manager/sellers/')) && method === 'PATCH') {
    const targetId = cleanEndpoint.replace('admin/sellers/', '').replace('manager/sellers/', '');
    const s = mockDb.sellers.find((x) => x.id === targetId || (x as any).sellerId === targetId);
    if (s) {
      if (body.name !== undefined) s.name = body.name;
      if (body.email !== undefined) s.email = body.email;
      if (body.phone !== undefined) s.phone = body.phone;
      if (body.alternatePhone !== undefined) s.alternatePhone = body.alternatePhone;
      if (body.state !== undefined) s.state = body.state;
      if (body.district !== undefined) s.district = body.district;
      if (body.village !== undefined) s.village = body.village;
      if (body.address !== undefined) s.address = body.address;
      if (body.pincode !== undefined) s.pincode = body.pincode;
      if (body.active !== undefined) s.active = Boolean(body.active);
      if (body.dailyTarget !== undefined) (s as any).dailyTarget = body.dailyTarget;
      if (body.salesTargetPackets !== undefined) s.salesTargetPackets = body.salesTargetPackets;
      if (body.salesTargetPeriod !== undefined) s.salesTargetPeriod = body.salesTargetPeriod;
      if (body.targetBonusPaise !== undefined) s.targetBonusPaise = body.targetBonusPaise;
      if (body.managerId !== undefined) s.managerId = body.managerId;
      return { seller: s, user: s, success: true } as unknown as T;
    }
    return { success: true } as unknown as T;
  }

  if (cleanEndpoint === 'admin/sellers' && method === 'GET') {
    return {
      items: mockDb.sellers,
      pagination: { page: 1, pageSize: 50, total: mockDb.sellers.length, totalPages: 1 },
    } as unknown as T;
  }

  if (cleanEndpoint === 'admin/sellers' && method === 'POST') {
    const newSeller: ManagerSellerItem = {
      id: `usr_seller_${Date.now()}`,
      sellerId: `usr_seller_${Date.now()}`,
      name: body.name,
      email: body.email,
      phone: body.phone || '+91 98765 00000',
      role: 'SELLER',
      active: body.active !== undefined ? Boolean(body.active) : true,
      designation: body.designation || 'Field Sales Officer',
      employeeCode: body.employeeCode || `FF-FO-${Date.now().toString().slice(-3)}`,
      alternatePhone: body.alternatePhone,
      aadhaarNumber: body.aadhaarNumber,
      drivingLicenseNumber: body.drivingLicenseNumber,
      qualification: body.qualification,
      address: body.address,
      pincode: body.pincode,
      state: body.state || 'Maharashtra',
      district: body.district || 'Thane',
      village: body.village || 'Diva',
      managerId: body.managerId || mockDb.managers[0]?.id,
      customersCount: 0,
      totalSalesPaise: 0,
      createdAt: new Date().toISOString(),
    };
    mockDb.sellers.unshift(newSeller);
    return { seller: newSeller } as unknown as T;
  }

  if ((cleanEndpoint === 'admin/settings' || cleanEndpoint === 'admin/incentives/settings') && method === 'GET') {
    return { settings: mockDb.settings, ...mockDb.settings } as unknown as T;
  }

  if ((cleanEndpoint === 'admin/settings' || cleanEndpoint === 'admin/incentives/settings') && method === 'PATCH') {
    mockDb.settings = { ...mockDb.settings, ...body };
    return { settings: mockDb.settings, ...mockDb.settings } as unknown as T;
  }

  // ----------------------------------------------------
  // Admin: Products
  // ----------------------------------------------------
  if (cleanEndpoint === 'admin/products' && method === 'POST') {
    const newProduct: ProductItem = {
      id: `prod_${Date.now()}`,
      name: body.name,
      sku: body.sku || `FF-SKU-${Math.floor(100 + Math.random() * 900)}`,
      basePricePaise: body.basePricePaise || 3500,
      minimumPricePaise: body.minimumPricePaise || body.basePricePaise || 2500,
      active: body.active !== undefined ? body.active : true,
      createdAt: new Date().toISOString(),
      updatedAt: new Date().toISOString(),
    };
    mockDb.products.unshift(newProduct);
    return { product: newProduct } as unknown as T;
  }

  if (cleanEndpoint.startsWith('admin/products/') && cleanEndpoint.endsWith('/toggle') && method === 'PATCH') {
    const id = cleanEndpoint.replace('admin/products/', '').replace('/toggle', '');
    const product = mockDb.products.find((p) => p.id === id);
    if (product) {
      product.active = !product.active;
      return { product } as unknown as T;
    }
    return { product: mockDb.products[0] } as unknown as T;
  }

  if (cleanEndpoint.startsWith('admin/products/') && method === 'PATCH') {
    const id = cleanEndpoint.replace('admin/products/', '');
    const product = mockDb.products.find((p) => p.id === id);
    if (product) {
      Object.assign(product, body);
      return { product } as unknown as T;
    }
    return { product: mockDb.products[0] } as unknown as T;
  }

  // ----------------------------------------------------
  // Admin: Permissions
  // ----------------------------------------------------
  if (cleanEndpoint === 'admin/permissions' && method === 'GET') {
    return { permissions: ALL_BACKEND_PERMISSIONS } as unknown as T;
  }

  if (cleanEndpoint.startsWith('admin/permissions/managers/') && cleanEndpoint.endsWith('/permissions') && method === 'PATCH') {
    const managerId = cleanEndpoint.replace('admin/permissions/managers/', '').replace('/permissions', '');
    const manager = mockDb.managers.find((m) => m.id === managerId);
    if (manager) {
      manager.permissions = body.permissions || [];
      return { manager } as unknown as T;
    }
    return { manager: mockDb.managers[0] } as unknown as T;
  }

  if ((cleanEndpoint === 'admin/permissions/overall' || cleanEndpoint === 'admin/permissions/managers/all/permissions') && method === 'PATCH') {
    for (const m of mockDb.managers) {
      m.permissions = body.permissions || [];
    }
    return {
      count: mockDb.managers.length,
      message: `Permissions updated across all ${mockDb.managers.length} managers successfully`,
    } as unknown as T;
  }

  // ----------------------------------------------------
  // Admin: Shifts
  // ----------------------------------------------------
  if (cleanEndpoint === 'admin/shifts' && method === 'GET') {
    const fromMs = options.params?.from ? new Date(String(options.params.from)).getTime() : null;
    const toMs = options.params?.to ? new Date(String(options.params.to)).getTime() : null;
    let list = [...mockDb.shiftHistory];
    if (options.params?.status && options.params.status !== 'ALL') {
      list = list.filter((s) => s.status === options.params?.status);
    }
    if (options.params?.sellerId) {
      list = list.filter((s) => s.sellerId === options.params?.sellerId);
    }
    if (fromMs !== null && !Number.isNaN(fromMs)) {
      list = list.filter((s) => new Date(s.startTime).getTime() >= fromMs);
    }
    if (toMs !== null && !Number.isNaN(toMs)) {
      list = list.filter((s) => new Date(s.startTime).getTime() <= toMs);
    }
    return {
      items: list,
      shifts: list,
      pagination: { page: 1, pageSize: 20, total: list.length, totalPages: 1 },
    } as unknown as T;
  }

  // ----------------------------------------------------
  // Admin: Incentives
  // ----------------------------------------------------
  if (cleanEndpoint === 'admin/incentives' && method === 'GET') {
    return {
      summary: {
        totalEarnedPaise: 4500000,
        totalPaidPaise: 3800000,
        totalPendingPaise: 700000,
        totalAdditionsPaise: 50000,
        totalDeductionsPaise: 20000,
        pendingEmployeesCount: 2,
        currentMonth: {
          year: 2026,
          month: 10,
          earnedPaise: 150000,
          paidPaise: 120000,
          pendingPaise: 30000,
        },
      },
      sellers: mockDb.sellers.map((s) => ({
        id: s.id,
        sellerId: s.id,
        name: s.name,
        phone: s.phone,
        totalEarnedPaise: 150000,
        totalPaidPaise: 120000,
        netPayablePaise: 30000,
        outstandingPaise: 30000,
        ratePerPacketRupees: 15,
        status: 'PARTIALLY_PAID',
        currentMonth: { salesIncentivePaise: 50000, allocatedPaidPaise: 40000, outstandingPaise: 10000 },
        previousMonth: { salesIncentivePaise: 60000, allocatedPaidPaise: 50000, outstandingPaise: 10000 },
        salesTargetPackets: s.salesTargetPackets ?? 150,
        salesTargetPeriod: s.salesTargetPeriod ?? 'MONTHLY',
        targetBonusPaise: s.targetBonusPaise ?? 50000,
        targetProgress: {
          hasTarget: (s.salesTargetPackets ?? 150) > 0,
          period: s.salesTargetPeriod ?? 'MONTHLY',
          periodLabel: 'Nov 2026',
          targetPackets: s.salesTargetPackets ?? 150,
          completedPackets: 112,
          remainingPackets: Math.max(0, (s.salesTargetPackets ?? 150) - 112),
          completedRevenuePaise: 1680000,
          progressPercent: Math.min(100, Math.round((112 / (s.salesTargetPackets ?? 150)) * 100)),
          bonusPaise: s.targetBonusPaise ?? 50000,
          earnedBonusPaise: 112 >= (s.salesTargetPackets ?? 150) ? (s.targetBonusPaise ?? 50000) : 0,
          isAchieved: 112 >= (s.salesTargetPackets ?? 150),
        },
      })),
      managers: mockDb.managers.map((m) => ({
        id: m.id,
        sellerId: m.id,
        name: m.name,
        phone: m.phone,
        totalEarnedPaise: 300000,
        totalPaidPaise: 260000,
        netPayablePaise: 40000,
        outstandingPaise: 40000,
        ratePerPacketRupees: 20,
        status: 'PARTIALLY_PAID',
        currentMonth: { salesIncentivePaise: 100000, allocatedPaidPaise: 80000, outstandingPaise: 20000 },
        previousMonth: { salesIncentivePaise: 120000, allocatedPaidPaise: 100000, outstandingPaise: 20000 },
      })),
    } as unknown as T;
  }

  if (cleanEndpoint.startsWith('admin/incentives/users/') && cleanEndpoint.endsWith('/rate') && method === 'PATCH') {
    return { success: true, message: 'Incentive rate updated successfully' } as unknown as T;
  }

  if (cleanEndpoint.startsWith('admin/incentives/users/') && cleanEndpoint.endsWith('/target') && method === 'PATCH') {
    const userId = cleanEndpoint.replace('admin/incentives/users/', '').replace('/target', '');
    const targetUser = mockDb.sellers.find((u) => u.id === userId) || mockDb.managers.find((u) => u.id === userId);
    if (targetUser) {
      targetUser.salesTargetPackets = body.salesTargetPackets ?? null;
      targetUser.salesTargetPeriod = body.salesTargetPeriod ?? 'MONTHLY';
      targetUser.targetBonusPaise = body.targetBonusPaise ?? null;
    }
    return { success: true, message: 'Sales target updated successfully' } as unknown as T;
  }

  if (cleanEndpoint.startsWith('admin/incentives/users/') && cleanEndpoint.endsWith('/adjustments') && method === 'POST') {
    return { success: true, message: 'Adjustment recorded successfully' } as unknown as T;
  }

  if (cleanEndpoint.startsWith('admin/incentives/users/') && cleanEndpoint.endsWith('/payouts') && method === 'POST') {
    return { success: true, message: 'Payout recorded successfully' } as unknown as T;
  }

  if (cleanEndpoint.startsWith('admin/incentives/users/') && method === 'GET') {
    const userId = cleanEndpoint.replace('admin/incentives/users/', '');
    const user = mockDb.sellers.find((s) => s.id === userId) || mockDb.managers.find((m) => m.id === userId) || mockDb.currentUser;
    return {
      user: {
        id: user.id,
        name: user.name,
        email: user.email,
        phone: user.phone,
        role: user.role,
        effectiveRatePaise: 1500,
        effectiveRateRupees: 15,
        isCustomRate: false,
      },
      summary: {
        earnedPaise: 150000,
        paidPaise: 120000,
        outstandingPaise: 30000,
      },
      rateHistory: [],
      adjustments: [],
      payouts: [],
      sales: [],
    } as unknown as T;
  }

  // ----------------------------------------------------
  // Admin: Sales
  // ----------------------------------------------------
  if (cleanEndpoint === 'admin/sales' && method === 'GET') {
    let list = [...mockDb.sales];
    if (options.params?.status) {
      list = list.filter((s) => s.status === options.params?.status);
    }
    if (options.params?.paymentMode) {
      list = list.filter((s) => s.paymentMode === options.params?.paymentMode);
    }
    if (options.params?.search) {
      const q = String(options.params.search).toLowerCase();
      list = list.filter((s) =>
        s.customer?.shopName?.toLowerCase().includes(q) ||
        s.seller?.name?.toLowerCase().includes(q) ||
        s.id.toLowerCase().includes(q)
      );
    }
    return {
      items: list,
      sales: list,
      pagination: { page: 1, pageSize: 20, total: list.length, totalPages: 1 },
    } as unknown as T;
  }

  if (cleanEndpoint === 'admin/sales/bulk-complete' && method === 'POST') {
    const ids = Array.isArray(body?.saleIds) ? body.saleIds : [];
    const nowIso = body?.receivedAt || new Date().toISOString();
    const updatedList: SaleItem[] = [];
    for (const sid of ids) {
      const target = mockDb.sales.find((s) => s.id === sid);
      if (target) {
        target.status = 'COMPLETED';
        target.paymentReceivedAt = nowIso;
        target.paymentReceivedRemark = body?.remark || null;
        updatedList.push(target);
      }
    }
    return { sales: updatedList, completedCount: updatedList.length } as unknown as T;
  }

  if (cleanEndpoint.startsWith('admin/sales/') && cleanEndpoint.endsWith('/receive-payment') && method === 'PATCH') {
    const id = cleanEndpoint.replace('admin/sales/', '').replace('/receive-payment', '');
    const sale = mockDb.sales.find((s) => s.id === id) || mockDb.sales[0];
    if (sale) {
      sale.status = 'COMPLETED';
      sale.paymentReceivedAt = body?.receivedAt || new Date().toISOString();
      sale.paymentReceivedRemark = body?.remark || null;
    }
    return { sale } as unknown as T;
  }

  if (cleanEndpoint.startsWith('admin/sales/') && method === 'GET') {
    const id = cleanEndpoint.replace('admin/sales/', '');
    const sale = mockDb.sales.find((s) => s.id === id) || mockDb.sales[0];
    return { sale } as unknown as T;
  }

  if (
    cleanEndpoint.startsWith('admin/sales/') &&
    !cleanEndpoint.endsWith('/receive-payment') &&
    method === 'PATCH'
  ) {
    const id = cleanEndpoint.replace('admin/sales/', '');
    const sale = mockDb.sales.find((s) => s.id === id) || mockDb.sales[0];
    Object.assign(sale, body);
    return { sale } as unknown as T;
  }

  // ----------------------------------------------------
  // Shared: Categories
  // ----------------------------------------------------
  if (cleanEndpoint === 'categories' && method === 'GET') {
    return { items: mockDb.categories } as unknown as T;
  }

  if (cleanEndpoint === 'categories' && method === 'POST') {
    const newCat: CategoryItem = {
      id: `cat_${Date.now()}`,
      name: body.name,
      description: body.description || '',
      active: true,
      createdAt: new Date().toISOString(),
    };
    mockDb.categories.push(newCat);
    return { category: newCat } as unknown as T;
  }

  if (cleanEndpoint.startsWith('categories/') && method === 'PATCH') {
    const id = cleanEndpoint.replace('categories/', '');
    const cat = mockDb.categories.find((c) => c.id === id);
    if (cat) {
      Object.assign(cat, body);
      return { category: cat } as unknown as T;
    }
    return { category: mockDb.categories[0] } as unknown as T;
  }

  // ----------------------------------------------------
  // Shared: Notifications
  // ----------------------------------------------------
  if (cleanEndpoint === 'notifications' && method === 'GET') {
    const unreadCount = mockDb.notifications.filter((n) => !n.read).length;
    return { items: mockDb.notifications, unreadCount } as unknown as T;
  }

  if (cleanEndpoint.startsWith('notifications/') && cleanEndpoint.endsWith('/read') && method === 'PATCH') {
    const id = cleanEndpoint.replace('notifications/', '').replace('/read', '');
    const notif = mockDb.notifications.find((n) => n.id === id);
    if (notif) notif.read = true;
    return { success: true, message: 'Notification marked as read.' } as unknown as T;
  }

  if (cleanEndpoint === 'notifications/read-all' && method === 'POST') {
    mockDb.notifications.forEach((n) => (n.read = true));
    return { success: true, message: 'All notifications marked as read.' } as unknown as T;
  }

  // Fallback for unhandled endpoints
  console.warn(`[MockApi] Unhandled mock endpoint: ${method} ${cleanEndpoint}`);
  return {} as unknown as T;
}
