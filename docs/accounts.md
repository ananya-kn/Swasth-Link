# Accounts, roles and data (phase 1)

## Roles
| Role | How it is created | Can do |
|---|---|---|
| admin | seeded from `ADMIN_PHONE` / `ADMIN_PASSWORD` env (or `npm run seed`) | create PHCs, approve doctors |
| doctor | registers on `/login.html`, **admin approves** | see cases/alerts/patients of own PHC, approve ASHAs of own PHC, acknowledge, send advice, arrange ambulance |
| asha | registers, **a doctor of the same PHC approves** | register patients, send cases, see own cases and patients |
| patient | **ASHA registers the patient**, gives a patient code + 6-digit activation code; patient activates on `/login.html` | see own readings and doctor advice only |

Privacy rules enforced by the server: no patient names are stored; doctors never see a patient phone number; alerts carry no name; a PHC's data is invisible to other PHCs; PHC and worker on a case come from the login, not from the request.

## Flows
1. Admin signs in, adds PHCs (`POST /api/phcs`), approves doctors.
2. ASHA registers, doctor approves, ASHA signs in.
3. ASHA registers a patient with consent (`POST /api/patients`); the response shows the activation code once.
4. Patient activates (`/api/auth/patient/activate`), signs in, sees own readings.
5. Cases: ASHA (or the legacy device key) posts `POST /api/cases`; urgent cases start the escalation ladder; the doctor acknowledges, advises or arranges an ambulance; the patient sees the advice.

## API summary
`POST /api/auth/register | login | patient/activate` | `GET /api/me` | `GET /api/phcs`, `POST /api/phcs` (admin) | `GET /api/users?status=pending`, `POST /api/users/:id/status` | `POST/GET /api/patients`, `POST /api/patients/:ref/activation`, `GET /api/patients/:ref/trend` | `POST/GET /api/cases`, `GET /api/cases/:id`, `POST /api/cases/:id/ack | advice | ambulance` | `GET /api/alerts`, `GET /api/stream` (live, `?token=`).
Send `Authorization: Bearer <token>`. Passwords are bcrypt-hashed; sessions are JWT (12 h); login and activation are rate-limited.

## Database
Default: JSON file `server/data/db.json` (zero setup). MongoDB: set `MONGODB_URI` (and optionally `MONGODB_DB`); collections `users, patients, cases, alerts, phcs, audit`. The Mongo adapter has **not been run in this build environment**: test it against your Atlas/local URI and run `npm test` with `MONGODB_URI` unset for the file backend.

## Security notes for deployment
Set `JWT_SECRET`, `LEGACY_KEYS=off` (disables the demo keys used by the old pages and the device), serve over HTTPS, change the seed passwords, keep `server/data/` private. The live stream takes the token in the URL (browser EventSource limitation); use short-lived tokens behind HTTPS.

## What is built
1. Database, accounts, roles, approvals, patient registration, scoped APIs, tests.
2. ASHA app (`/worker.html`): login, patient list and registration with consent, 4-step visit flow (patient, vitals by Bluetooth or by hand, danger signs, result), offline queue, case tracking, English/Hindi/Kannada.
3. Doctor dashboard (`/doctor.html`) with live queue, vitals, reasons, trend, timeline, pinned respond bar, ASHA approvals; admin console (`/admin.html`): approvals, PHCs, staff, audit log.
4. Patient portal (`/patient.html`): plain-language status, trend, history, doctor advice, "get help now" list, three languages.
5. Deployment files (`server/Dockerfile`, `render.yaml`), demo-video script (`docs/demo_video_script.md`), submission checklist (`docs/stage3_checklist.md`).

## Not verified here (be honest with the panel)
Bluetooth from the real firmware, the MongoDB adapter, Hindi/Kannada wording by a native speaker, and real SMS delivery (alerts go to the dashboard and an optional webhook).
