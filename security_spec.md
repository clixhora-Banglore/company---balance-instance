# BalanceGuard Firestore Security Specification

## Data Invariants

1. **Strict Owner Isolation (PII Protection)**: Every document in `/clients/{clientId}` contains client contact PII (`contactName`, `whatsappNumber`) and private agency ad account details (`metaAccountId`). Only the authenticated, email-verified user whose `request.auth.uid` matches `resource.data.ownerId` can `get`, `list`, `create`, `update`, or `delete` their client documents.
2. **Verified Identity Mandate**: Unauthenticated requests and users with `request.auth.token.email_verified != true` are strictly denied on all operations.
3. **Immutable Ownership & Creation Time**: Once created, `ownerId` and `createdAt` can never be modified.
4. **Server-Enforced Temporal Integrity**: `createdAt` on create, `updatedAt` on create/update, and `lastSyncedAt` on sync updates must strictly equal `request.time`.
5. **Blueprint Validation Synchronicity**: Every string field enforces explicit type and `.size()` bounds matching `firebase-blueprint.json` (`businessName` 1–120, `contactName` 1–100, `whatsappNumber` `^[0-9]{7,20}$`, `metaAccountId` `^[0-9]{5,25}$`, `metaAccountName` <= 150, `balanceDisplayString` <= 200, `lastSyncError` <= 500). Numeric fields enforce explicit type and range bounds (`alertThreshold` 0–10,000,000, `spend7d` 0–1,000,000,000, `balance` -100,000,000–1,000,000,000).
6. **Zero Shadow Fields**: `create` enforces `hasAll` + `hasOnly`; `update` enforces `isValidClient(incoming())` plus action-specific `affectedKeys().hasOnly(...)` allowlists.
7. **Path Variable Hardening**: Single-document operations (`get`, `create`, `update`, `delete`) require `isValidId(clientId)` (`^[a-zA-Z0-9_\-]+$`, max 128 chars).

## The "Dirty Dozen" Adversarial Payloads

1. **Unauthenticated Read (`get` / `list`)**: Request without `request.auth` attempting to read `/clients/client_1` -> `PERMISSION_DENIED`.
2. **Unverified Email Write**: Authenticated user with `email_verified: false` creating a client -> `PERMISSION_DENIED`.
3. **Cross-Tenant PII Read (`get`)**: User B attempting to `get` User A's client document -> `PERMISSION_DENIED`.
4. **Cross-Tenant List Scraping (`list`)**: User B querying `/clients` without `where('ownerId', '==', uidB)` -> `PERMISSION_DENIED`.
5. **Identity Spoofing on Create**: User A creating a client with `ownerId: "user_b"` -> `PERMISSION_DENIED`.
6. **Shadow / Ghost Field Injection on Create**: User A creating a client with extra field `isAdmin: true` -> `PERMISSION_DENIED`.
7. **Shadow / Ghost Field Injection on Update**: User A updating their client and injecting `role: "admin"` -> `PERMISSION_DENIED`.
8. **Ownership Hijack on Update**: User A attempting to change `ownerId` to `"user_b"` -> `PERMISSION_DENIED`.
9. **Timestamp Forgery on Create/Update**: User A passing a client-forged timestamp (`new Date('2020-01-01')`) instead of `serverTimestamp()` for `createdAt` or `updatedAt` -> `PERMISSION_DENIED`.
10. **Path Variable ID Poisoning**: User A creating a document with a 200-char or invalid-char ID (`../evil$id`) -> `PERMISSION_DENIED`.
11. **Value Poisoning (Invalid Type / Format)**: User A setting `metaAccountId: "act_12345; DROP"` or `whatsappNumber: "javascript:alert(1)"` or `alertThreshold: -500` -> `PERMISSION_DENIED`.
12. **Resource Exhaustion (Oversized String)**: User A writing a 2000-char `businessName` or 1000-char `lastSyncError` -> `PERMISSION_DENIED`.
