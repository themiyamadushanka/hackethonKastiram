# PulseShield Firestore Security Specification

## 1. Data Invariants
1. **Strict PII Isolation (`users/{uid}`)**: A driver's medical profile (`name`, `bloodType`, `allergies`, `conditions`, `emergencyContact`, `webhookUrl`) may only be read, created, or updated by the verified authenticated user whose `uid` matches the document path (or a verified ER admin). No blanket `list` is permitted on `users`.
2. **Verified Ownership (`emergencies/{docId}`)**: Every emergency record must have `driverId == request.auth.uid` on creation, initial `status == "CRITICAL"`, `hospitalEta == null`, and server timestamp `timestamp == request.time`.
3. **Immutable Audit Fields**: `driverId`, `timestamp`, `snapshotBase64`, `gps`, `medicalProfile`, `driverName`, and `triageBrief` cannot be mutated after creation.
4. **Terminal State Locking**: Once an emergency reaches `status == "RESOLVED"`, non-admin updates are permanently blocked.
5. **Bounded Payload & Path Hardening**: Every document ID matches `^[a-zA-Z0-9_\-]+$` (`<= 128` chars), and every string enforces explicit `.size()` bounds matching `firebase-blueprint.json`.

## 2. The "Dirty Dozen" Adversarial Payloads (Must Return PERMISSION_DENIED)
1. **Unauthenticated Profile Read**: `GET /users/driver_1` without auth.
2. **Cross-User PII Leak**: `GET /users/driver_2` while authenticated as `driver_1`.
3. **Shadow Field Injection on Profile**: `SET /users/driver_1` with extra field `isAdmin: true`.
4. **Client Timestamp Forgery on Profile**: `SET /users/driver_1` with client-supplied `updatedAt` != `request.time`.
5. **Invalid Blood Type Enum**: `SET /users/driver_1` with `bloodType: "Z++"`.
6. **Oversized Webhook Poisoning**: `SET /users/driver_1` with `webhookUrl` > 500 chars.
7. **Emergency Driver Spoofing**: `CREATE /emergencies/em_1` with `driverId: "other_user"`.
8. **State Shortcutting on Create**: `CREATE /emergencies/em_2` with `status: "DISPATCHED"` instead of `"CRITICAL"`.
9. **Immutable Field Tampering**: `UPDATE /emergencies/em_1` attempting to alter `triageBrief` or `driverId`.
10. **Terminal State Violation**: `UPDATE /emergencies/em_resolved` by owner after `status == "RESOLVED"`.
11. **Unverified Admin Email Spoof**: Request with admin email claim where `email_verified == false`.
12. **Path ID Poisoning**: `CREATE /emergencies/../../bad$id` with invalid characters or length > 128.
