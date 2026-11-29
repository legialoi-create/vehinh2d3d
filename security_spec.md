# Firestore Security Specification (Phase 0 TDD)

## 1. Data Invariants
1. **Strict Ownership**: Every document in `/learned_rules/{ruleId}` and `/golden_examples/{exampleId}` MUST belong to a verified authenticated user (`request.auth != null && request.auth.token.email_verified == true && ownerId == request.auth.uid`).
2. **No Cross-User Access or Blanket Reads**: Users can only `get`, `list`, `create`, `update`, or `delete` documents where `resource.data.ownerId == request.auth.uid`. Unauthenticated users have zero access.
3. **Immutable Ownership & Creation Time**: `ownerId` and `createdAt` can NEVER be changed after document creation.
4. **Server-Authoritative Timestamps**: `createdAt` (on create) and `updatedAt` (on create and update) MUST equal `request.time`.
5. **Bounded Payload & Anti-Shadow-Field**: Exact key allowlists (`hasAll` + `hasOnly`), strict string `.size()` caps, enum checks, bounded array sizes (`.size() <= 10` / `<= 12`) with element-type verification, and `isValidId()` regex validation on single-document operations.
6. **Native Structured Storage**: `geometrySummary` is stored as a native Firestore `map` with strict key and array bounds (no JSON string dumping).

## 2. The "Dirty Dozen" Adversarial Payloads (Must All Return PERMISSION_DENIED)
1. **Unauthenticated Read/List**: `list /learned_rules` with `auth == null`.
2. **Unverified Email Write**: `create /learned_rules/rule_1` with `email_verified: false`.
3. **Cross-User Spoofed Owner**: `create /learned_rules/rule_2` with `ownerId: "other_uid"`.
4. **Cross-User Read**: `get /golden_examples/ex_other` where `resource.data.ownerId != request.auth.uid`.
5. **Blanket List Without Owner Filter**: `list /learned_rules` attempting to read another user's doc.
6. **Shadow Field Injection**: `create /learned_rules/rule_3` including extra field `isAdmin: true`.
7. **ID Poisoning**: `create /learned_rules/../../../bad$id` or 200-char document ID.
8. **Oversized String Exhaustion**: `create /learned_rules/rule_4` with `ruleText` length 5,000 (> 500).
9. **Array Poisoning**: `create /learned_rules/rule_5` with 25 keywords (> 10) or `keywords: [123]`.
10. **Client Timestamp Forgery**: `create /learned_rules/rule_6` with client-supplied past `createdAt != request.time`.
11. **Immutable Field Tampering**: `update /learned_rules/rule_1` changing `ownerId` or `createdAt`.
12. **Value Poisoning on Allowed Update Field**: `update /learned_rules/rule_1` setting `hits: "999"` or `ruleText: ""` or `hits: 999999`.
