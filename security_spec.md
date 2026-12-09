# PulseShield Firestore Security Specification

## 1. Data Invariants
1. **Strict PII Isolation (`users/{uid}`)**: A driver's medical profile (`name`, `bloodType`, `allergies`, `conditions`, `emergencyContact`, `webhookUrl`) may only be read, created, or updated by the verified authenticated user whose `uid` matches the document path (or a verified ER admin). No blanket `list` is permitted on `users`.
2. **Permanent Per-Driver Activity History (`users/{uid}/activities/{activityId}`)**:
   - Only the verified owner `{uid}` may `list` or `create` documents under `users/{uid}/activities`, and `allow list` strictly enforces `resource.data.driverId == request.auth.uid`.
   - Every created activity must bind `driverId == uid && driverId == request.auth.uid`, use a valid `emergencyId` and `activityId` (`^[a-zA-Z0-9_\-]+$`, `<= 128` chars), enforce strict enum/type/size bounds matching `firebase-blueprint.json`, and stamp `createdAt == request.time`.
   - Cloud activity records are permanent audit logs: `allow update: if false;` and `allow delete: if false;`.
3. **Verified Ownership (`emergencies/{docId}`)**: Every emergency record must have `driverId == request.auth.uid` on creation, initial `status == "CRITICAL"`, `hospitalEta == null`, and server timestamp `timestamp == request.time`.
4. **Immutable Audit Fields & ER Compatibility**: `driverId`, `timestamp`, `snapshotBase64`, `gps`, `medicalProfile`, `driverName`, and `triageBrief` cannot be mutated after creation. Verified ER admins may update dispatch status, `hospitalEta`, and `assignedAmbulanceId` (and optional mirrored ambulance telemetry fields).
5. **Terminal State Locking**: Once an emergency reaches `status == "RESOLVED"`, non-admin updates are permanently blocked.
6. **Bounded Payload & Path Hardening**: Every document ID matches `^[a-zA-Z0-9_\-]+$` (`<= 128` chars), and every string enforces explicit `.size()` bounds matching `firebase-blueprint.json`.

## 2. The "Dirty Dozen" Adversarial Payloads (Must Return PERMISSION_DENIED)
1. **Unauthenticated Profile Read**: `GET /users/driver_1` without auth.
2. **Cross-User PII & Activity Leak**: `GET /users/driver_2/activities/act_1` or `LIST /users/driver_2/activities` while authenticated as `driver_1`.
3. **Shadow Field Injection on Profile**: `SET /users/driver_1` with extra field `isAdmin: true`.
4. **Shadow Field Injection on Activity**: `CREATE /users/driver_1/activities/act_1` with extra field `verifiedByAdmin: true`.
5. **Client Timestamp Forgery on Activity**: `CREATE /users/driver_1/activities/act_1` with client-supplied `createdAt != request.time`.
6. **Activity Owner Spoofing**: `CREATE /users/driver_1/activities/act_1` with `driverId: "driver_2"`.
7. **Activity Tampering / Deletion Attempt**: `UPDATE` or `DELETE /users/driver_1/activities/act_1` by the owner (must fail because cloud history is permanent).
8. **Invalid Activity Enum or Oversized Title**: `CREATE /users/driver_1/activities/act_2` with `type: "FAKE_EVENT"` or `title.length > 160`.
9. **Emergency Driver Spoofing**: `CREATE /emergencies/em_1` with `driverId: "other_user"`.
10. **State Shortcutting on Create**: `CREATE /emergencies/em_2` with `status: "DISPATCHED"` instead of `"CRITICAL"`.
11. **Terminal State Violation**: `UPDATE /emergencies/em_resolved` by owner after `status == "RESOLVED"`.
12. **Unverified Admin Email Spoof & Path ID Poisoning**: Request with admin email claim where `email_verified == false`, or `CREATE /users/driver_1/activities/../../bad$id`.
