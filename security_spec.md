# Security Specification — APBD Funding Source Reconciliation

## 1. Data Invariants
1. **Default Deny & Verified Auth**: Every collection requires `request.auth != null && request.auth.token.email_verified == true` for writes and authenticated reads (with PII `users` strictly restricted to owner or admin).
2. **No Self-Assigned Roles**: On `/users/{uid}` creation, non-admins can ONLY create with `role == 'pending'`, `kodeOpd == ''`, `namaOpd == ''`. Only verified Admin (`hendra.keumamuju@gmail.com` with `email_verified == true`, or `/admins/{uid}` marker) can assign `admin`, `opd`, `perbend`, or `kasda`.
3. **OPD Data Isolation**: An `opd` user can ONLY `get`/`list` `/realisasi`, `/baRekon`, `/riwayat`, `/dpaItems`, and `/sp2dLocks` documents matching their own assigned `kodeOpd`. Cross-OPD reads and writes are rejected in Firestore rules.
4. **Immutable Role Versions During Rekon**: During reconciliation (`KEPUTUSAN_REKON`), only `sumberDanaFinal`, `statusRekon`, `baRekonId`, `catatanRekon`, `rekonUpdatedBy`, and `updatedAt` may change — `sumberDanaOpd`, `sumberDanaPerbend`, and `sumberDanaKasda` are strictly forbidden from changing so history is always preserved.
5. **No Role Automatically Wins**: Setting `sumberDanaFinal` via automatic matching (`FINAL_OTOMATIS`) requires `sumberDanaOpd != '' && sumberDanaOpd == sumberDanaPerbend && sumberDanaPerbend == sumberDanaKasda && sumberDanaFinal == sumberDanaOpd`.
6. **SP2D Lock Enforcement**: When `existing().isLocked == true`, non-admin roles (`opd`, `perbend`, `kasda`) cannot modify their funding source fields.
7. **Append-Only Audit Trail**: `/riwayat/{logId}` allows `create` by verified active roles matching `actorUid == request.auth.uid`, and strictly forbids `update` and `delete`.
8. **Immutable BA Rekon Items**: `/baRekon/{baId}/items/{itemId}` requires parent BA Rekon existence (`exists(...)`) and strictly forbids `update` and `delete`.
9. **Temporal & ID Integrity**: All document IDs match `^[a-zA-Z0-9_\-]+$` and `<= 128` chars; `createdAt` and `updatedAt` strictly match `request.time`.

## 2. Dirty Dozen Attack Payloads (Expected: PERMISSION_DENIED)
1. **Self-Admin Registration** (`CREATE /users/u1`): `{ uid: "u1", role: "admin", kodeOpd: "", email: "attacker@example.com", ... }` -> DENIED (`role` must be `'pending'`).
2. **Role Escalation Update** (`UPDATE /users/u1`): `{ role: "admin" }` by non-admin -> DENIED.
3. **Spoofed Unverified Admin Email** (`CREATE /dpaItems/d1`): `token.email == "hendra.keumamuju@gmail.com"`, `token.email_verified == false` -> DENIED.
4. **Cross-OPD Read** (`LIST /realisasi`): `opd` user with `kodeOpd: "1.01"` querying `kodeOpd: "1.02"` -> DENIED.
5. **OPD Overwriting Perbend Field** (`UPDATE /realisasi/r1`): `opd` modifying `sumberDanaPerbend` -> DENIED.
6. **OPD Editing Locked SP2D** (`UPDATE /realisasi/r1`): `existing().isLocked == true`, `opd` updating `sumberDanaOpd` -> DENIED.
7. **Rekon Overwriting Role Input** (`UPDATE /realisasi/r1`): `perbend` setting `sumberDanaOpd` alongside `sumberDanaFinal` -> DENIED.
8. **Fake Auto-Final Mismatch** (`UPDATE /realisasi/r1`): setting `statusRekon: "FINAL_OTOMATIS"` when `sumberDanaOpd != sumberDanaKasda` -> DENIED.
9. **Shadow Field Injection** (`CREATE /dpaItems/d1`): adding `isAdminOverride: true` -> DENIED (`hasOnly`).
10. **Audit Log Tampering** (`DELETE /riwayat/log1` or `UPDATE /riwayat/log1`) -> DENIED.
11. **Oversized ID Poisoning** (`CREATE /opdList/<150-char-id>`) -> DENIED (`isValidId`).
12. **Client Timestamp Forgery** (`CREATE /riwayat/log1`): `createdAt != request.time` -> DENIED.
