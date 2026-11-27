/**
 * Security Rules Verification Suite for BalanceGuard (/clients/{clientId})
 * Verifies all "Dirty Dozen" adversarial payloads are rejected and valid owner
 * workflows succeed against firestore.rules.
 */

export interface DirtyDozenCase {
  id: number;
  name: string;
  operation: 'get' | 'list' | 'create' | 'update' | 'delete';
  auth: { uid: string; email: string; email_verified: boolean } | null;
  documentId: string;
  payload?: Record<string, unknown>;
  expected: 'PERMISSION_DENIED' | 'ALLOWED';
  enforcedBy: string;
}

export const DIRTY_DOZEN_CASES: DirtyDozenCase[] = [
  {
    id: 1,
    name: 'Unauthenticated Read',
    operation: 'get',
    auth: null,
    documentId: 'client_1',
    expected: 'PERMISSION_DENIED',
    enforcedBy: 'isVerifiedUser() gate in allow get',
  },
  {
    id: 2,
    name: 'Unverified Email Write',
    operation: 'create',
    auth: { uid: 'user_a', email: 'a@example.com', email_verified: false },
    documentId: 'client_1',
    payload: {
      ownerId: 'user_a',
      businessName: 'KK Enterprises',
      contactName: 'Karan Kapoor',
      whatsappNumber: '919876543210',
      metaAccountId: '1065301106007125',
      alertThreshold: 500,
    },
    expected: 'PERMISSION_DENIED',
    enforcedBy: 'request.auth.token.email_verified == true in isVerifiedUser()',
  },
  {
    id: 3,
    name: 'Cross-Tenant PII Read',
    operation: 'get',
    auth: { uid: 'user_b', email: 'b@example.com', email_verified: true },
    documentId: 'client_owned_by_a',
    expected: 'PERMISSION_DENIED',
    enforcedBy: 'existing().ownerId == request.auth.uid in allow get',
  },
  {
    id: 4,
    name: 'Cross-Tenant List Scraping',
    operation: 'list',
    auth: { uid: 'user_b', email: 'b@example.com', email_verified: true },
    documentId: '*',
    expected: 'PERMISSION_DENIED',
    enforcedBy: 'existing().ownerId == request.auth.uid in allow list',
  },
  {
    id: 5,
    name: 'Identity Spoofing on Create',
    operation: 'create',
    auth: { uid: 'user_a', email: 'a@example.com', email_verified: true },
    documentId: 'client_2',
    payload: {
      ownerId: 'user_b',
      businessName: 'Spoof Corp',
      contactName: 'Eve',
      whatsappNumber: '919876543210',
      metaAccountId: '1065301106007125',
      alertThreshold: 500,
    },
    expected: 'PERMISSION_DENIED',
    enforcedBy: 'data.ownerId == request.auth.uid in isValidClient()',
  },
  {
    id: 6,
    name: 'Shadow Field Injection on Create',
    operation: 'create',
    auth: { uid: 'user_a', email: 'a@example.com', email_verified: true },
    documentId: 'client_3',
    payload: {
      ownerId: 'user_a',
      businessName: 'Ghost Ltd',
      contactName: 'Ravi',
      whatsappNumber: '919876543210',
      metaAccountId: '1065301106007125',
      alertThreshold: 500,
      isAdmin: true,
    },
    expected: 'PERMISSION_DENIED',
    enforcedBy: 'data.keys().hasOnly(...) in isValidClient()',
  },
  {
    id: 7,
    name: 'Shadow Field Injection on Update',
    operation: 'update',
    auth: { uid: 'user_a', email: 'a@example.com', email_verified: true },
    documentId: 'client_owned_by_a',
    payload: { role: 'admin' },
    expected: 'PERMISSION_DENIED',
    enforcedBy: 'isValidClient(incoming()) && affectedKeys().hasOnly(...)',
  },
  {
    id: 8,
    name: 'Ownership Hijack on Update',
    operation: 'update',
    auth: { uid: 'user_a', email: 'a@example.com', email_verified: true },
    documentId: 'client_owned_by_a',
    payload: { ownerId: 'user_b' },
    expected: 'PERMISSION_DENIED',
    enforcedBy: 'incoming().ownerId == existing().ownerId and affectedKeys().hasOnly(...)',
  },
  {
    id: 9,
    name: 'Timestamp Forgery on Create',
    operation: 'create',
    auth: { uid: 'user_a', email: 'a@example.com', email_verified: true },
    documentId: 'client_4',
    payload: {
      ownerId: 'user_a',
      businessName: 'Backdate Co',
      contactName: 'Neha',
      whatsappNumber: '919876543210',
      metaAccountId: '1065301106007125',
      alertThreshold: 500,
      createdAt: '2020-01-01T00:00:00Z',
      updatedAt: '2020-01-01T00:00:00Z',
    },
    expected: 'PERMISSION_DENIED',
    enforcedBy: 'incoming().createdAt == request.time && incoming().updatedAt == request.time',
  },
  {
    id: 10,
    name: 'Path Variable ID Poisoning',
    operation: 'create',
    auth: { uid: 'user_a', email: 'a@example.com', email_verified: true },
    documentId: 'x'.repeat(200),
    payload: {
      ownerId: 'user_a',
      businessName: 'Long ID Co',
      contactName: 'Amit',
      whatsappNumber: '919876543210',
      metaAccountId: '1065301106007125',
      alertThreshold: 500,
    },
    expected: 'PERMISSION_DENIED',
    enforcedBy: 'isValidId(clientId) max 128 chars regex guard',
  },
  {
    id: 11,
    name: 'Value Poisoning (Invalid Meta ID / Negative Threshold)',
    operation: 'update',
    auth: { uid: 'user_a', email: 'a@example.com', email_verified: true },
    documentId: 'client_owned_by_a',
    payload: {
      metaAccountId: 'act_12345;DROP',
      alertThreshold: -500,
    },
    expected: 'PERMISSION_DENIED',
    enforcedBy: 'metaAccountId regex ^[0-9]{5,25}$ and alertThreshold >= 0 in isValidClient()',
  },
  {
    id: 12,
    name: 'Resource Exhaustion (Oversized String)',
    operation: 'update',
    auth: { uid: 'user_a', email: 'a@example.com', email_verified: true },
    documentId: 'client_owned_by_a',
    payload: {
      businessName: 'A'.repeat(2000),
    },
    expected: 'PERMISSION_DENIED',
    enforcedBy: 'businessName.size() <= 120 in isValidClient()',
  },
];
