/**
 * FemmeFlo Mobile Application Domain & API Types
 */

export type AuthRole = 'SUPER_ADMIN' | 'MANAGER' | 'SELLER';

export type TargetPeriodType = 'DAILY' | 'WEEKLY' | 'MONTHLY';

export interface TargetPeriodBreakdownBucket {
  periodKey: string;
  periodLabel: string;
  packets: number;
  revenuePaise: number;
}

export interface TargetPeriodBreakdown {
  daily: TargetPeriodBreakdownBucket;
  weekly: TargetPeriodBreakdownBucket;
  monthly: TargetPeriodBreakdownBucket;
  lifetime: {
    packets: number;
    revenuePaise: number;
  };
}

export interface TargetHistoryEntry {
  period: TargetPeriodType;
  periodKey: string;
  periodLabel: string;
  targetPackets: number | null;
  completedPackets: number;
  remainingPackets: number;
  completedRevenuePaise: number;
  progressPercent: number;
  bonusPaise: number;
  earnedBonusPaise: number;
  isAchieved: boolean;
  isCurrentPeriod: boolean;
  status: 'ACHIEVED' | 'IN_PROGRESS' | 'MISSED' | 'NO_TARGET';
}

export interface TargetProgressSummary {
  hasTarget: boolean;
  period: TargetPeriodType;
  periodLabel: string;
  targetPackets: number | null;
  completedPackets: number;
  remainingPackets: number;
  completedRevenuePaise: number;
  progressPercent: number;
  bonusPaise: number;
  earnedBonusPaise: number;
  isAchieved: boolean;
  periodBreakdown?: TargetPeriodBreakdown;
}

export interface PublicUser {
  salesTargetPackets?: number | null;
  salesTargetPeriod?: TargetPeriodType;
  targetBonusPaise?: number | null;
  id: string;
  name: string;
  email: string;
  phone?: string | null;
  role: AuthRole;
  sessionRole?: AuthRole;
  isSeller?: boolean;
  active: boolean;
  state?: string | null;
  district?: string | null;
  village?: string | null;
  territory?: string | null;
  managerId?: string | null;
  employeeCode?: string | null;
  designation?: string | null;
  aadhaarNumber?: string | null;
  drivingLicenseNumber?: string | null;
  qualification?: string | null;
  alternatePhone?: string | null;
  address?: string | null;
  pincode?: string | null;
  facePhotoUrl?: string | null;
  hasFaceEnrolled?: boolean;
  permissions?: string[];
  createdAt?: string;
  updatedAt?: string;
}

export interface LoginPayload {
  identifier: string;
  password: string;
  roleHint?: 'admin' | 'manager' | 'seller';
}

export interface LoginResponseData {
  token: string;
  user: PublicUser;
}

export interface PaginationMeta {
  page: number;
  pageSize: number;
  total: number;
  totalPages: number;
}

export interface ApiResponse<T = unknown> {
  success: boolean;
  message?: string;
  data?: T;
  error?: string | {
    code?: string;
    message?: string;
    fieldErrors?: Record<string, string>;
  };
}

// ----------------------------------------------------
// Customer Types
// ----------------------------------------------------
export interface CategoryItem {
  id: string;
  name: string;
  description?: string | null;
  active: boolean;
  createdAt?: string;
}

export interface CustomerItem {
  id: string;
  name?: string;
  contactName?: string;
  shopName: string;
  ownerName: string;
  email: string;
  phone: string;
  categoryId?: string | null;
  category?: CategoryItem | null;
  sellerId?: string;
  seller?: { id: string; name: string } | null;
  address: string;
  pincode: string;
  state: string;
  district: string;
  village?: string | null;
  latitude?: number | null;
  longitude?: number | null;
  photoUrl?: string | null;
  photoPath?: string | null;
  noPhotoReason?: string | null;
  active: boolean;
  createdAt: string;
  updatedAt?: string;
}

export interface CreateCustomerPayload {
  shopName: string;
  ownerName: string;
  email?: string;
  phone: string;
  categoryId: string;
  shopNumber?: string;
  streetName?: string;
  landmark?: string;
  address: string;
  pincode?: string;
  state: string;
  district: string;
  village?: string;
  latitude?: number;
  longitude?: number;
  accuracy?: number;
  noPhotoReason?: string;
  photoSkipReason?: string;
  photoPath?: string;
  photoUri?: string;
  sellerId?: string;
}

export interface UpdateCustomerPayload {
  shopName?: string;
  ownerName?: string;
  contactName?: string;
  email?: string;
  phone?: string;
  categoryId?: string;
  address?: string;
  pincode?: string;
  state?: string;
  district?: string;
  village?: string;
  latitude?: number;
  longitude?: number;
  sellerId?: string;
  photoUrl?: string;
  noPhotoReason?: string;
  active?: boolean;
}

export interface BulkCustomerRow {
  shopName: string;
  contactName: string;
  phone: string;
  email?: string;
  categoryId?: string;
  sellerId?: string;
  shopNumber?: string;
  streetName?: string;
  pincode?: string;
  address?: string;
  state?: string;
  district?: string;
  village?: string;
  noPhotoReason?: string;
  photoPath?: string;
  latitude?: number | string;
  longitude?: number | string;
  accuracy?: number;
  createdAt?: string;
}

export interface CreateBulkCustomersPayload {
  customers: BulkCustomerRow[];
  defaultSellerId?: string;
  defaultCategoryId?: string;
  defaultState?: string;
  defaultDistrict?: string;
  defaultVillage?: string;
  defaultNoPhotoReason?: string;
}

export interface BulkCustomerResponse {
  success?: boolean;
  message?: string;
  count?: number;
  customers?: CustomerItem[];
  insertedCount?: number;
  failedCount?: number;
  errors?: Array<{ row: number; error: string }>;
}

export interface PincodeLookupResponse {
  pincode: string;
  state: string;
  district: string;
  village: string;
  villages: string[];
}

// ----------------------------------------------------
// Product & Inventory Types
// ----------------------------------------------------
export interface ProductItem {
  id: string;
  name: string;
  sku: string | null;
  basePricePaise: number;
  minimumPricePaise: number;
  description?: string | null;
  active?: boolean;
  createdAt?: string;
  updatedAt?: string;
}

export interface ProductStockItem {
  productId: string;
  productName: string;
  productSku?: string | null;
  balance: number;
  assigned: number;
  sold: number;
}

export interface SellerInventoryData {
  locationId?: string;
  balance: number;
  remaining?: number;
  assignedPackets: number;
  soldPackets: number;
  locationName: string;
  products?: ProductStockItem[];
}

export interface StockTransactionItem {
  id: string;
  productId: string;
  product?: { name: string; sku?: string };
  quantity: number;
  type: string;
  note?: string | null;
  reference?: string | null;
  sourceId?: string | null;
  destinationId?: string | null;
  source?: { id: string; name: string; type: string } | null;
  destination?: { id: string; name: string; type: string } | null;
  sourceLocation?: string | null;
  targetLocation?: string | null;
  createdAt: string;
}

export interface AdminInventoryTransactionItem {
  id: string;
  type: string;
  quantity: number;
  createdAt: string;
  sourceLocation?: string | null;
  destinationLocation?: string | null;
  targetLocation?: string | null;
  source?: {
    id?: string;
    name?: string;
    type?: string;
    code?: string;
  } | null;
  destination?: {
    id?: string;
    name?: string;
    type?: string;
    code?: string;
  } | null;
  product?: {
    id?: string;
    name?: string;
    sku?: string | null;
  } | null;
  productId?: string;
  productName?: string;
  productSku?: string | null;
  actor?: {
    id?: string;
    name?: string;
    email?: string;
    role?: string;
  } | null;
  user?: {
    id?: string;
    name?: string;
    role?: string;
  } | null;
  createdBy?: {
    id?: string;
    name?: string;
    role?: string;
  } | null;
  sale?: {
    id?: string;
    saleNumber?: string;
    customerName?: string;
    customer?: {
      id?: string;
      shopName?: string;
      ownerName?: string;
    } | null;
  } | null;
  reference?: string | null;
  notes?: string | null;
}

export interface WarehouseItem {
  id: string;
  name: string;
  code: string;
  state: string;
  district: string;
  address?: string;
  active: boolean;
  type?: string;
  balance?: number;
}

// ----------------------------------------------------
// Sale & POS Types
// ----------------------------------------------------
export type SaleStatus = 'PENDING' | 'PENDING_APPROVAL' | 'APPROVED' | 'CONFIRMED' | 'COMPLETED' | 'REJECTED';
export type PaymentMode = 'CASH' | 'BANK' | 'PENDING';

export interface InvoiceSummary {
  id: string;
  number: string;
  snapshot?: Record<string, unknown> | null;
}

export interface SaleLineItem {
  id?: string;
  productId: string;
  productName?: string;
  product?: { id: string; name: string; sku?: string | null };
  quantity: number;
  unitPricePaise: number;
  totalPricePaise?: number;
  totalPaise?: number;
}

export interface SaleItem {
  id: string;
  saleNumber?: string;
  customerId: string;
  customer?: CustomerItem & { contactName?: string };
  sellerId: string;
  seller?: { id: string; name: string; phone?: string | null };
  totalAmountPaise: number;
  totalPaise?: number;
  packetCount: number;
  quantity?: number;
  unitPricePaise?: number;
  status: SaleStatus;
  paymentMode: PaymentMode;
  paymentReference?: string | null;
  paidAt?: string | null;
  approvalReason?: string | null;
  rejectionReason?: string | null;
  items?: SaleLineItem[];
  lineItems?: SaleLineItem[];
  invoice?: InvoiceSummary | null;
  payments?: Array<{ id: string; amountPaise: number; mode: string; reference?: string | null }>;
  requestKey?: string | null;
  customerFeedback?: string | null;
  createdAt: string;
  requestedAt?: string;
  confirmedAt?: string | null;
  resubmittedAt?: string | null;
  isResubmitted?: boolean;
  resubmitForApproval?: boolean;
  paymentSentAt?: string | null;
  paymentSentRemark?: string | null;
  paymentSentBy?: { id: string; name: string } | null;
  paymentReceivedAt?: string | null;
  paymentReceivedRemark?: string | null;
  paymentReceivedBy?: { id: string; name: string } | null;
  updatedAt?: string;
}

export interface CreateSalePayload {
  customerId: string;
  paymentMode: PaymentMode;
  paymentReference?: string;
  idempotencyKey?: string;
  requestKey?: string;
  customerFeedback?: string;
  quantity?: number;
  unitPricePaise?: number;
  items?: Array<{
    productId: string;
    quantity: number;
    unitPricePaise: number;
  }>;
}

export interface UpdateSalePayload {
  customerId?: string;
  quantity?: number;
  unitPricePaise?: number;
  paymentMode?: PaymentMode;
  customerFeedback?: string;
}

export interface CollectPaymentPayload {
  paymentMode?: 'CASH' | 'BANK';
  mode?: 'CASH' | 'BANK';
  paymentReference?: string;
  amountPaise?: number;
}

// ----------------------------------------------------
// Shift & Duty Attendance Types
// ----------------------------------------------------
export type ShiftStatus = 'ACTIVE' | 'COMPLETED' | 'CANCELLED' | 'OPEN' | 'CLOSED';

export interface ShiftVisit {
  id: string;
  shiftId: string;
  customerId?: string | null;
  customer?: {
    id?: string;
    shopName: string;
    ownerName?: string;
    phone?: string;
    address?: string | null;
    district?: string | null;
    state?: string | null;
    village?: string | null;
    pincode?: string | null;
  } | null;
  shopName?: string;
  checkInTime: string;
  checkOutTime?: string | null;
  durationMins?: number | null;
  latitude?: number | null;
  longitude?: number | null;
  accuracy?: number | null;
  visitReason?: string | null;
  feedback?: string | null;
  orderPlaced?: boolean;
  saleDone?: boolean | null;
  customerFeedback?: string | null;
  saleId?: string | null;
  sale?: {
    id: string;
    totalPaise: number;
    quantity: number;
    paymentMode: string;
    status: string;
    customerFeedback?: string | null;
  } | null;
  summary?: string | null;
  notes?: string | null;
  createdAt?: string;
}

export interface Shift {
  id: string;
  sellerId: string;
  seller?: {
    id: string;
    name: string;
    phone?: string | null;
    employeeCode?: string | null;
    district?: string | null;
    state?: string | null;
    village?: string | null;
  };
  status: ShiftStatus;
  startTime: string;
  endTime?: string | null;
  startedAt?: string | null;
  endedAt?: string | null;
  durationMins?: number | null;
  startOdometerKm: number;
  endOdometerKm?: number | null;
  startOdometer?: number | null;
  endOdometer?: number | null;
  startLatitude?: number | null;
  startLongitude?: number | null;
  startAddress?: string | null;
  startFaceVerified?: boolean | null;
  startFacePhoto?: string | null;
  startFaceConfidence?: number | null;
  startFaceMethod?: string | null;
  endLatitude?: number | null;
  endLongitude?: number | null;
  endAddress?: string | null;
  endFaceVerified?: boolean | null;
  endFacePhoto?: string | null;
  endFaceConfidence?: number | null;
  endFaceMethod?: string | null;
  totalDistanceKm?: number;
  territory?: string | null;
  notes?: string | null;
  visits?: ShiftVisit[];
  timing?: {
    totalShiftMins?: number | null;
    totalVisitMins?: number;
    travelMins?: number | null;
    totalSeconds?: number | null;
    totalVisitSeconds?: number;
    travelSeconds?: number | null;
    visitCount?: number;
  };
}

export interface ShiftSummary {
  totalShifts: number;
  activeShifts: number;
  completedShifts: number;
  totalVisits: number;
  totalDistanceKm: number;
  totalDurationSeconds: number;
  totalDurationMins: number;
}

export interface VerifyShiftFaceResponse {
  verified: boolean;
  matched: boolean;
  noReferenceRegistered: boolean;
  confidence: number;
  method: string;
  photoUrl: string;
  verificationToken: string;
}

export interface StartShiftPayload {
  startOdometerKm?: number;
  startLatitude?: number;
  startLongitude?: number;
  latitude?: number;
  longitude?: number;
  address?: string;
  notes?: string;
  remarks?: string;
  faceVerified?: boolean;
  facePhoto?: string;
  faceConfidence?: number;
  faceMethod?: string;
  faceVerificationToken?: string;
  backupPassword?: string;
}

export interface CheckInPayload {
  shiftId?: string;
  customerId?: string;
  shopName?: string;
  latitude?: number;
  longitude?: number;
  notes?: string;
  summary?: string;
}

export interface CheckOutPayload {
  visitId: string;
  latitude?: number;
  longitude?: number;
  summary?: string;
  notes?: string;
  orderPlaced?: boolean;
  saleDone?: boolean;
  customerFeedback?: string;
  saleId?: string;
  outcome?: string;
}

export interface EndShiftPayload {
  shiftId?: string;
  endOdometerKm?: number;
  endLatitude?: number;
  endLongitude?: number;
  latitude?: number;
  longitude?: number;
  address?: string;
  notes?: string;
  remarks?: string;
  faceVerified?: boolean;
  facePhoto?: string;
  faceConfidence?: number;
  faceMethod?: string;
  faceVerificationToken?: string;
  backupPassword?: string;
}

// ----------------------------------------------------
// Incentives
// ----------------------------------------------------
export interface SellerIncentiveData {
  salesTargetPackets?: number | null;
  salesTargetPeriod?: TargetPeriodType;
  targetBonusPaise?: number | null;
  targetProgress?: TargetProgressSummary | null;
  targetHistory?: TargetHistoryEntry[];
  currentMonthEarnedPaise: number;
  totalPacketsSoldMonth: number;
  ratePerPacketPaise: number;
  pendingPayoutPaise: number;
  totalPaidPaise?: number;
  status?: string;
  payouts?: Array<{
    id?: string;
    amountPaise: number;
    paymentDate: string;
    paymentMethod: string;
    referenceId?: string | null;
    remarks?: string | null;
  }>;
  history?: Array<{
    month: string;
    packetsSold: number;
    earnedPaise: number;
    ratePerPacketPaise: number;
    status: string;
  }>;
  [key: string]: any;
}

// ----------------------------------------------------
// Notifications
// ----------------------------------------------------
export interface NotificationItem {
  id: string;
  userId: string;
  title: string;
  message: string;
  read: boolean;
  type?: string;
  categoryLabel?: string;
  actionUrl?: string;
  actionLabel?: string;
  createdAt: string;
}

// ----------------------------------------------------
// Dashboard Aggregates
// ----------------------------------------------------
export interface SellerDashboardData {
  todaySalesAmountPaise?: number;
  todaySalesPaise?: number;
  todayOrdersCount?: number;
  todayPacketsSold?: number;
  monthSalesPaise?: number;
  lowStockCount?: number;
  stockBalance?: number;
  pendingApprovalsCount?: number;
  activeShift?: Shift | null;
  metrics?: {
    assignedPackets: number;
    soldPackets: number;
    remainingPackets: number;
    totalIncentivePaise: number;
    totalIncentiveRupees: number;
  };
  recentSales?: SaleItem[];
}

export interface SalesReportQuery {
  startDate?: string;
  endDate?: string;
  from?: string;
  to?: string;
  state?: string;
  district?: string;
  village?: string;
  managerId?: string;
  sellerId?: string;
  paymentMode?: PaymentMode;
  status?: string;
  groupBy?: 'date' | 'seller' | 'manager' | 'state' | 'district' | 'village';
  format?: 'json' | 'csv' | 'xlsx';
}

export interface SalesReportGroupItem {
  label: string;
  count: number;
  quantity: number;
  totalPaise: number;
}

export interface SalesReportData {
  summary: {
    totalSalesCount: number;
    totalQuantitySold: number;
    grossSalesPaise: number;
    grossSalesRupees: number;
    netSalesPaise: number;
    netSalesRupees: number;
    averageOrderValueRupees: number;
  };
  groups?: SalesReportGroupItem[];
  items: SaleItem[];
}

export interface ManagerDashboardData {
  totalSellers: number;
  activeSellersCount: number;
  monthlyRevenuePaise: number;
  monthlyPacketsSold: number;
  totalCustomers: number;
  metrics?: {
    totalSellers?: number;
    activeSellersCount?: number;
    monthlyRevenuePaise?: number;
    monthlyPacketsSold?: number;
    totalCustomers?: number;
  };
}

export interface AdminDashboardData {
  totalRevenuePaise: number;
  totalPacketsSold: number;
  totalCustomers: number;
  activeSellers: number;
  pendingApprovalsCount: number;
  warehouseStockBalance: number;
  metrics?: {
    totalPacketsSold: number;
    totalEarningsPaise: number;
    totalEarningsRupees?: number;
    totalStates?: number;
    totalShops?: number;
    totalManagers?: number;
    totalSellers?: number;
    totalInventory?: number;
    hqStock?: number;
    warehouseStock?: number;
    sellerStock?: number;
    totalIncentivePaise?: number;
    totalIncentiveRupees?: number;
  };
  appliedFilters?: Record<string, unknown>;
}

export interface BusinessSettings {
  minimumPricePaise?: number;
  minimumSalePricePaise?: number;
  incentiveRatePaise?: number | null;
  lowStockThreshold?: number;
  companyName?: string;
  companyGst?: string;
  companyPan?: string;
  companyAddress?: string;
  companyPhone?: string;
  companyEmail?: string;
  invoiceTerms?: string;
}

export interface StockLocationItem {
  id: string;
  name: string;
  type: 'HQ' | 'WAREHOUSE' | 'SELLER';
  balance: number;
  sellerId?: string | null;
  seller?: { id: string; name: string; phone?: string | null } | null;
  productBalances?: Array<{ productId: string; productName: string; balance: number }>;
}

export interface InventorySummaryData {
  totalStock: number;
  hqStock: number;
  warehouseStock: number;
  sellerStock: number;
  totalReceived: number;
  totalTransferred: number;
  totalSold: number;
  products: Array<{ id: string; name: string; sku?: string | null; balance: number }>;
  locations: StockLocationItem[];
  warehouses: StockLocationItem[];
  sellers: StockLocationItem[];
}

export interface ManagerInventoryData {
  summary?: {
    totalSellers?: number;
    totalAssigned?: number;
    totalSold?: number;
    totalRemaining?: number;
  };
  sellers?: Array<{
    seller: {
      id: string;
      name: string;
      phone?: string | null;
      state?: string | null;
      district?: string | null;
      village?: string | null;
    };
    assigned: number;
    sold: number;
    remaining: number;
  }> | StockLocationItem[];
  locations?: StockLocationItem[];
  warehouses?: StockLocationItem[];
  totalStock?: number;
}

export interface IncentiveItem {
  id: string;
  userId: string;
  userName?: string;
  userRole?: string;
  periodYear: number;
  periodMonth: number;
  earnedPaise: number;
  adjustedPaise: number;
  paidPaise: number;
  netPayablePaise: number;
  status: 'UNPAID' | 'PARTIALLY_PAID' | 'PAID';
  updatedAt?: string;
}

export interface IncentiveSummaryItem {
  salesTargetPackets?: number | null;
  salesTargetPeriod?: TargetPeriodType;
  targetBonusPaise?: number | null;
  targetProgress?: TargetProgressSummary | null;
  targetHistory?: TargetHistoryEntry[];
  id: string;
  sellerId: string;
  sellerName?: string;
  name?: string;
  phone?: string | null;
  role?: string;
  isSeller?: boolean;
  ratePerPacketRupees?: number;
  effectiveRatePaise?: number;
  incentiveRatePaise?: number | null;
  confirmedPackets?: number;
  earnedPaise?: number;
  adjustedEntitlementPaise?: number;
  totalEarnedPaise: number;
  totalPaidPaise: number;
  outstandingPaise: number;
  netPayablePaise?: number;
  status: string;
  currentMonth?: any;
  previousMonth?: any;
}

export interface AdminIncentiveListResponse {
  summary?: {
    totalEarnedPaise: number;
    totalEarnedRupees?: number;
    totalPaidPaise: number;
    totalPaidRupees?: number;
    totalPendingPaise: number;
    totalPendingRupees?: number;
    totalAdditionsPaise?: number;
    totalDeductionsPaise?: number;
    pendingEmployeesCount?: number;
    targetsAssignedCount?: number;
    targetsAchievedCount?: number;
    currentMonth?: any;
    previousMonth?: any;
  };
  sellers?: IncentiveSummaryItem[];
  managers?: IncentiveSummaryItem[];
  items?: IncentiveSummaryItem[];
  users?: IncentiveSummaryItem[];
  currentRatePaise?: number;
  pagination?: PaginationMeta;
}

export interface ManagerIncentiveData {
  summary?: {
    totalEarnedPaise: number;
    totalPaidPaise: number;
    totalPendingPaise: number;
    sellerCount: number;
  };
  sellers?: Array<{
    id: string;
    name: string;
    phone?: string;
    totalEarnedPaise: number;
    totalPaidPaise: number;
    netPayablePaise: number;
    status: string;
  }>;
  ratePerPacketPaise?: number;
  effectiveRatePaise?: number;
  ratePerPacketRupees?: number;
  team?: {
    summary: Record<string, any>;
    members: Array<Record<string, any>>;
  };
  personal?: {
    summary: Record<string, any>;
    targetProgress?: TargetProgressSummary | null;
    targetHistory?: TargetHistoryEntry[];
    salesTargetPackets?: number | null;
    salesTargetPeriod?: TargetPeriodType;
    targetBonusPaise?: number | null;
    items?: Array<Record<string, any>>;
    adjustments?: Array<Record<string, any>>;
    payouts?: Array<Record<string, any>>;
    months?: Array<Record<string, any>>;
  };
}

export interface UpdateUserRatePayload {
  ratePaise: number;
  effectiveDate?: string;
  reason?: string;
  applyToUnpaid?: boolean;
}

export interface CreateAdjustmentPayload {
  type: 'ADD' | 'DEDUCT';
  amountPaise: number;
  reason: string;
  adjustmentDate?: string;
}

export interface CreatePayoutPayload {
  amountPaise: number;
  paymentMethod?: string;
  referenceId?: string;
  remarks?: string;
  paymentDate?: string;
  requestKey?: string;
  periodYear?: number;
  periodMonth?: number;
}

export interface CreateWarehousePayload {
  name: string;
  code?: string;
  state?: string;
  district?: string;
  address?: string;
  type?: 'HQ' | 'WAREHOUSE';
}

export interface CreateProductPayload {
  name: string;
  sku?: string;
  basePricePaise: number;
  minimumPricePaise: number;
  active?: boolean;
}

export interface UpdateProductPayload {
  name?: string;
  sku?: string | null;
  basePricePaise?: number;
  minimumPricePaise?: number;
  active?: boolean;
}

export interface ReverseGeocodeResult {
  latitude: number;
  longitude: number;
  formattedAddress: string;
  street?: string | null;
  state: string | null;
  district: string | null;
  sublocality: string | null;
  pincode: string | null;
  locationType?: string;
  confidence?: 'high' | 'medium' | 'low';
}

export interface InvoiceCompanyInfo {
  name: string;
  gst?: string | null;
  pan?: string | null;
  address?: string | null;
  phone?: string | null;
  email?: string | null;
  terms?: string | null;
}

export interface InvoiceSnapshot {
  invoiceNumber: string;
  saleId: string;
  date: string;
  company?: InvoiceCompanyInfo;
  customer: {
    shopName: string;
    contactName: string;
    phone: string;
    state?: string | null;
    district?: string | null;
    village?: string | null;
  };
  seller: {
    name: string;
    phone: string;
  };
  quantity: number;
  unitPricePaise: number;
  totalPaise: number;
  paymentMode: string;
  lineItems?: Array<{
    productName: string;
    productSku?: string | null;
    quantity: number;
    unitPricePaise: number;
    totalPaise: number;
  }>;
}

export interface InvoiceItem {
  id: string;
  number: string;
  saleId: string;
  pdfPath?: string | null;
  createdAt: string;
  updatedAt?: string;
  sale?: {
    id: string;
    saleNumber?: string;
    quantity: number;
    packetCount?: number;
    totalPaise: number;
    totalAmountPaise?: number;
    paymentMode: string;
    customer?: {
      id: string;
      shopName: string;
      contactName?: string;
      phone?: string;
      email?: string;
    } | null;
    seller?: {
      id: string;
      name: string;
      phone?: string | null;
    } | null;
  } | null;
  deliveries?: Array<{ channel: string; status: string; sentAt?: string }>;
}

export interface PendingApprovalItem extends SaleItem {
  requestedUnitPricePaise?: number;
  minimumPricePaise?: number;
}

export interface ManagerItem extends PublicUser {
  sellersCount?: number;
  customersCount?: number;
}

export interface ListSalesParams {
  page?: number;
  pageSize?: number;
  status?: 'PENDING_APPROVAL' | 'CONFIRMED' | 'COMPLETED' | 'REJECTED';
  paymentMode?: 'CASH' | 'BANK' | 'PENDING';
  period?: 'all' | 'this_month' | 'last_month';
  customerId?: string;
  sellerId?: string;
  search?: string;
}

export interface UserIncentiveDetails {
  targetProgress?: TargetProgressSummary | null;
  targetHistory?: TargetHistoryEntry[];
  user: {
    id: string;
    name: string;
    email: string;
    phone?: string | null;
    role: string;
    employeeCode?: string;
    designation?: string;
    state?: string | null;
    district?: string | null;
    village?: string | null;
    manager?: { id: string; name: string; phone?: string | null } | null;
    incentiveRatePaise?: number | null;
    effectiveRatePaise: number;
    effectiveRateRupees: number;
    isCustomRate: boolean;
    salesTargetPackets?: number | null;
    salesTargetPeriod?: TargetPeriodType;
    targetBonusPaise?: number | null;
  };
  summary: any;
  rateHistory?: any[];
  adjustments?: any[];
  payouts?: any[];
  sales?: any[];
}

export interface ManagerSellerItem extends PublicUser {
  sellerId?: string;
  customersCount?: number;
  totalSalesPaise?: number;
}

export type SellerItem = ManagerSellerItem;

// ----------------------------------------------------
// Seller Self Activity & Earnings Report
// ----------------------------------------------------
export type SellerReportPreset =
  | 'today'
  | '7days'
  | 'week'
  | 'weekend'
  | 'month'
  | 'all'
  | 'custom_range';

export interface SellerReportDailyVisitItem {
  id: string;
  shiftId: string;
  shopName: string;
  customerId: string | null;
  checkInTime: string;
  checkOutTime: string | null;
  durationMins: number | null;
  saleDone: boolean;
  saleId: string | null;
  saleTotalPaise: number | null;
  saleQuantity: number | null;
  notes: string | null;
}

export interface SellerReportDailySaleItem {
  id: string;
  shopName: string;
  customerId: string;
  quantity: number;
  unitPricePaise: number;
  totalPaise: number;
  paymentMode: string;
  status: string;
  incentivePaise: number;
  createdAt: string;
}

export interface SellerReportDailyAdjustmentItem {
  id: string;
  type: 'ADD' | 'DEDUCT';
  amountPaise: number;
  reason: string;
  adjustmentDate: string;
}

export interface SellerReportDailyRecord {
  date: string;
  shiftsCount: number;
  activeShiftsCount: number;
  shopsVisited: number;
  uniqueShopsVisited: number;
  salesDoneVisits: number;
  travelKm: number;
  durationSeconds: number;
  ordersCount: number;
  confirmedOrdersCount: number;
  pendingOrdersCount: number;
  rejectedOrdersCount: number;
  packetsSold: number;
  salesPaise: number;
  cashPaise: number;
  bankPaise: number;
  pendingPaise: number;
  baseCommissionPaise: number;
  additionsPaise: number;
  deductionsPaise: number;
  netIncentivePaise: number;
  visits: SellerReportDailyVisitItem[];
  sales: SellerReportDailySaleItem[];
  adjustments: SellerReportDailyAdjustmentItem[];
}

export interface SellerReportData {
  range: {
    from: string | null;
    to: string | null;
  };
  ratePerPacketPaise: number;
  summary: {
    activeDays: number;
    shiftsCount: number;
    activeShiftsCount: number;
    completedShiftsCount: number;
    shopsVisited: number;
    uniqueShopsVisited: number;
    salesDoneVisits: number;
    conversionRatePercent: number;
    totalDistanceKm: number;
    totalDurationSeconds: number;
    ordersCount: number;
    confirmedOrdersCount: number;
    pendingOrdersCount: number;
    rejectedOrdersCount: number;
    totalPacketsSold: number;
    totalSalesPaise: number;
    cashPaise: number;
    bankPaise: number;
    pendingPaise: number;
    baseCommissionPaise: number;
    additionsPaise: number;
    deductionsPaise: number;
    netIncentivePaise: number;
  };
  incentiveOverview: {
    ratePerPacketPaise: number;
    salesIncentivePaise: number;
    additionsPaise: number;
    deductionsPaise: number;
    totalEarnedPaise: number;
    totalPaidPaise: number;
    outstandingPaise: number;
    status: string;
  };
  targetProgress?: TargetProgressSummary | null;
  dailyRecords: SellerReportDailyRecord[];
}

export class ApiError extends Error {
  statusCode: number;
  status: number;
  data?: unknown;
  isNetworkError: boolean;

  constructor(message: string, statusCode = 500, data?: unknown, isNetworkError = false) {
    super(message);
    this.name = 'ApiError';
    this.statusCode = statusCode;
    this.status = statusCode;
    this.data = data;
    this.isNetworkError = isNetworkError;
  }
}

export interface RequestOptions extends RequestInit {
  params?: Record<string, string | number | boolean | undefined | null>;
  skipAuth?: boolean;
  timeoutMs?: number;
}
