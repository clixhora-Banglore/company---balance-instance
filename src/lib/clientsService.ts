import {
  addDoc,
  collection,
  deleteDoc,
  doc,
  onSnapshot,
  query,
  serverTimestamp,
  updateDoc,
  where,
  type Unsubscribe,
} from 'firebase/firestore';
import { db, handleFirestoreError, OperationType } from './firebase';
import {
  CLIENT_VALIDATION,
  type ClientFormInput,
  type ClientRecord,
  type MetaAccountResponse,
} from '../types/client';
import { sanitizeDigits, sanitizeMetaAccountId } from './formatters';

const CLIENTS_COLLECTION = 'clients';

export function validateClientInput(input: ClientFormInput): {
  valid: boolean;
  errors: Partial<Record<keyof ClientFormInput, string>>;
  sanitized: ClientFormInput;
} {
  const businessName = input.businessName.trim().slice(0, CLIENT_VALIDATION.BUSINESS_NAME_MAX);
  const contactName = input.contactName.trim().slice(0, CLIENT_VALIDATION.CONTACT_NAME_MAX);
  const whatsappNumber = sanitizeDigits(input.whatsappNumber).slice(0, CLIENT_VALIDATION.WHATSAPP_MAX);
  const metaAccountId = sanitizeMetaAccountId(input.metaAccountId).slice(
    0,
    CLIENT_VALIDATION.META_ACCOUNT_ID_MAX
  );
  const alertThreshold = Number.isFinite(input.alertThreshold)
    ? Math.max(
        CLIENT_VALIDATION.ALERT_THRESHOLD_MIN,
        Math.min(CLIENT_VALIDATION.ALERT_THRESHOLD_MAX, Number(input.alertThreshold))
      )
    : CLIENT_VALIDATION.DEFAULT_ALERT_THRESHOLD;

  const errors: Partial<Record<keyof ClientFormInput, string>> = {};

  if (businessName.length < CLIENT_VALIDATION.BUSINESS_NAME_MIN) {
    errors.businessName = 'Enter the client business name.';
  }
  if (contactName.length < CLIENT_VALIDATION.CONTACT_NAME_MIN) {
    errors.contactName = 'Enter the primary contact name.';
  }
  if (!CLIENT_VALIDATION.WHATSAPP_REGEX.test(whatsappNumber)) {
    errors.whatsappNumber = 'Enter 7 to 20 digits (e.g. 9876543210 or 919876543210).';
  }
  if (!CLIENT_VALIDATION.META_ACCOUNT_ID_REGEX.test(metaAccountId)) {
    errors.metaAccountId = 'Enter 5 to 25 digits only (without act_).';
  }
  if (
    !Number.isFinite(input.alertThreshold) ||
    input.alertThreshold < CLIENT_VALIDATION.ALERT_THRESHOLD_MIN ||
    input.alertThreshold > CLIENT_VALIDATION.ALERT_THRESHOLD_MAX
  ) {
    errors.alertThreshold = 'Threshold must be between ₹0 and ₹1,00,00,000.';
  }

  return {
    valid: Object.keys(errors).length === 0,
    errors,
    sanitized: {
      businessName,
      contactName,
      whatsappNumber,
      metaAccountId,
      alertThreshold,
    },
  };
}

export function subscribeToClients(
  ownerId: string,
  onData: (clients: ClientRecord[]) => void,
  onError?: (err: Error) => void
): Unsubscribe {
  const q = query(collection(db, CLIENTS_COLLECTION), where('ownerId', '==', ownerId));
  return onSnapshot(
    q,
    (snapshot) => {
      const records: ClientRecord[] = snapshot.docs.map((docSnap) => {
        const data = docSnap.data();
        return {
          id: docSnap.id,
          ownerId: String(data.ownerId ?? ''),
          businessName: String(data.businessName ?? ''),
          contactName: String(data.contactName ?? ''),
          whatsappNumber: String(data.whatsappNumber ?? ''),
          metaAccountId: String(data.metaAccountId ?? ''),
          alertThreshold:
            typeof data.alertThreshold === 'number'
              ? data.alertThreshold
              : CLIENT_VALIDATION.DEFAULT_ALERT_THRESHOLD,
          metaAccountName:
            typeof data.metaAccountName === 'string' ? data.metaAccountName : undefined,
          balance: typeof data.balance === 'number' ? data.balance : undefined,
          balanceDisplayString:
            typeof data.balanceDisplayString === 'string' ? data.balanceDisplayString : undefined,
          spendCap: typeof data.spendCap === 'number' ? data.spendCap : undefined,
          amountSpent: typeof data.amountSpent === 'number' ? data.amountSpent : undefined,
          spend7d: typeof data.spend7d === 'number' ? data.spend7d : undefined,
          rawMetaResponse:
            typeof data.rawMetaResponse === 'string' ? data.rawMetaResponse : undefined,
          lastSyncedAt: data.lastSyncedAt ?? null,
          lastSyncError: typeof data.lastSyncError === 'string' ? data.lastSyncError : undefined,
          createdAt: data.createdAt ?? null,
          updatedAt: data.updatedAt ?? null,
        };
      });
      onData(records);
    },
    (error) => {
      if (onError) {
        onError(error);
      }
      handleFirestoreError(error, OperationType.LIST, CLIENTS_COLLECTION);
    }
  );
}

export async function createClient(ownerId: string, input: ClientFormInput): Promise<string> {
  const { valid, errors, sanitized } = validateClientInput(input);
  if (!valid) {
    throw new Error(Object.values(errors)[0] || 'Invalid client details.');
  }

  try {
    const docRef = await addDoc(collection(db, CLIENTS_COLLECTION), {
      ownerId,
      businessName: sanitized.businessName,
      contactName: sanitized.contactName,
      whatsappNumber: sanitized.whatsappNumber,
      metaAccountId: sanitized.metaAccountId,
      alertThreshold: sanitized.alertThreshold,
      createdAt: serverTimestamp(),
      updatedAt: serverTimestamp(),
    });
    return docRef.id;
  } catch (error) {
    handleFirestoreError(error, OperationType.CREATE, CLIENTS_COLLECTION);
  }
}

export async function updateClientDetails(clientId: string, input: ClientFormInput): Promise<void> {
  const { valid, errors, sanitized } = validateClientInput(input);
  if (!valid) {
    throw new Error(Object.values(errors)[0] || 'Invalid client details.');
  }

  const path = `${CLIENTS_COLLECTION}/${clientId}`;
  try {
    await updateDoc(doc(db, CLIENTS_COLLECTION, clientId), {
      businessName: sanitized.businessName,
      contactName: sanitized.contactName,
      whatsappNumber: sanitized.whatsappNumber,
      metaAccountId: sanitized.metaAccountId,
      alertThreshold: sanitized.alertThreshold,
      updatedAt: serverTimestamp(),
    });
  } catch (error) {
    handleFirestoreError(error, OperationType.UPDATE, path);
  }
}

export async function saveClientMetaSync(
  clientId: string,
  meta: MetaAccountResponse
): Promise<void> {
  const path = `${CLIENTS_COLLECTION}/${clientId}`;
  const clampedBalance =
    typeof meta.balance === 'number' && Number.isFinite(meta.balance)
      ? Math.max(-100000000, Math.min(1000000000, meta.balance))
      : undefined;

  const combinedErrors = [meta.balanceError, meta.insightsError]
    .filter((msg): msg is string => Boolean(msg))
    .join(' | ');

  const payload: Record<string, unknown> = {
    lastSyncedAt: serverTimestamp(),
    lastSyncError: combinedErrors.slice(0, CLIENT_VALIDATION.SYNC_ERROR_MAX),
    updatedAt: serverTimestamp(),
  };

  if (meta.name) {
    payload.metaAccountName = meta.name.slice(0, CLIENT_VALIDATION.META_ACCOUNT_NAME_MAX);
  }
  if (meta.displayString) {
    payload.balanceDisplayString = meta.displayString.slice(0, CLIENT_VALIDATION.DISPLAY_STRING_MAX);
  }
  if (meta.rawMetaResponse) {
    payload.rawMetaResponse = meta.rawMetaResponse.slice(0, CLIENT_VALIDATION.RAW_META_MAX);
  }
  if (clampedBalance !== undefined) {
    payload.balance = clampedBalance;
  }
  if (typeof meta.spendCap === 'number' && Number.isFinite(meta.spendCap)) {
    payload.spendCap = Math.max(0, Math.min(1000000000, meta.spendCap));
  }
  if (typeof meta.amountSpent === 'number' && Number.isFinite(meta.amountSpent)) {
    payload.amountSpent = Math.max(0, Math.min(1000000000, meta.amountSpent));
  }
  if (typeof meta.spend7d === 'number' && Number.isFinite(meta.spend7d)) {
    payload.spend7d = Math.max(0, Math.min(1000000000, meta.spend7d));
  }

  try {
    await updateDoc(doc(db, CLIENTS_COLLECTION, clientId), payload);
  } catch (error) {
    handleFirestoreError(error, OperationType.UPDATE, path);
  }
}

export async function saveClientMetaError(
  clientId: string,
  message: string,
  options?: { fallbackSpend7d?: number; rawMetaResponse?: string }
): Promise<void> {
  const path = `${CLIENTS_COLLECTION}/${clientId}`;
  const payload: Record<string, unknown> = {
    lastSyncError: message.slice(0, CLIENT_VALIDATION.SYNC_ERROR_MAX),
    lastSyncedAt: serverTimestamp(),
    updatedAt: serverTimestamp(),
  };
  if (typeof options?.fallbackSpend7d === 'number' && Number.isFinite(options.fallbackSpend7d)) {
    payload.spend7d = Math.max(0, Math.min(1000000000, options.fallbackSpend7d));
  }
  if (options?.rawMetaResponse) {
    payload.rawMetaResponse = options.rawMetaResponse.slice(0, CLIENT_VALIDATION.RAW_META_MAX);
  }
  try {
    await updateDoc(doc(db, CLIENTS_COLLECTION, clientId), payload);
  } catch (error) {
    handleFirestoreError(error, OperationType.UPDATE, path);
  }
}

export async function deleteClient(clientId: string): Promise<void> {
  const path = `${CLIENTS_COLLECTION}/${clientId}`;
  try {
    await deleteDoc(doc(db, CLIENTS_COLLECTION, clientId));
  } catch (error) {
    handleFirestoreError(error, OperationType.DELETE, path);
  }
}
