# AcademyNotesManager

## Render deployment

Create two Render services from this repository:

### Frontend (Static Site)

- Root directory: `client`
- Build command: `npm run build`
- Publish directory: `dist`
- Add a rewrite rule: source `/*`, destination `/index.html`, action `Rewrite`.
- Set these environment variables before building:
  - `VITE_API_URL`: backend service origin, for example `https://academy-notes-api.onrender.com` (do not include `/api`).
  - `VITE_GOOGLE_CLIENT_ID`: Google OAuth Web client ID. Add the frontend's Render URL to its authorized JavaScript origins.

Vite embeds `VITE_*` values into the frontend build, so redeploy after changing them. Do not put database credentials or JWT secrets in frontend variables.

### Backend (Web Service)

- Root directory: `server`
- Build command: `npm install`
- Start command: `npm start`
- Set:
  - `MONGO_URI`: MongoDB Atlas connection string.
  - `JWT_SECRET`: a strong, private signing secret.
  - `GOOGLE_CLIENT_ID`: same Google OAuth Web client ID used by the frontend.
  - `GOOGLE_DRIVE_CLIENT_ID` and `GOOGLE_DRIVE_CLIENT_SECRET`: credentials for a separate Google OAuth Web client used only for the administrator's Drive connection.
  - `GOOGLE_DRIVE_REDIRECT_URI`: exact backend callback URL, for example `https://academy-notes-api.onrender.com/api/admin/drive/callback`.
  - `GOOGLE_DRIVE_TOKEN_KEY`: a private 32-byte encryption key encoded as 64 hexadecimal characters. Generate one with `openssl rand -hex 32`; do not reuse `JWT_SECRET`.
  - `ADMIN_EMAIL`: email address that should receive the admin role.
  - `CLIENT_URL`: exact frontend origin, such as `https://academy-notes-portal.onrender.com` (no trailing slash). The existing `CLIENT_ORIGIN` name remains supported for compatibility.
  - `NODE_ENV`: `production`.
  - `UPLOAD_DIR`: optional legacy path used to migrate existing PDF files into MongoDB GridFS on startup. New PDF uploads are stored in MongoDB.
  - `PORT`: Render supplies this automatically; the application defaults to `5000` for local development.

The backend exposes `GET /api/health`. MongoDB must be reachable from the Render service through the Atlas network access configuration. PDF files are stored in the `academyPdfs` GridFS bucket in the same MongoDB database as application data. Existing files are migrated automatically at startup when they are present in `UPLOAD_DIR` (default: `server/private_uploads`); files already lost from ephemeral server storage cannot be migrated and must be uploaded again. MongoDB Atlas storage limits and billing apply.

### Private Google Drive video storage

The admin Videos section connects one Google account using the separate Drive OAuth client. Enable the Google Drive API, add the backend callback URL above to that client's authorized redirect URIs, and allow the administrator account as a test user while the OAuth app is in Testing. The app requests the limited `drive.file` scope and creates an `Academy Videos` folder in the connected Drive. Uploaded videos stay private; MongoDB stores their metadata and the encrypted OAuth refresh token, not the video bytes.

Set the Drive OAuth environment variables on the backend service only, deploy the backend, then use **Videos → Google Drive जोड़ें** as an administrator. Do not put the Drive client secret, refresh token, or encryption key in frontend variables or source control. The callback URL must match exactly in Google Cloud and the backend environment.

Google OAuth refresh tokens for apps left in Testing can expire after seven days when Drive scopes are requested. For long-term use, publish the OAuth app and complete any Google verification steps shown for the selected scopes.

Video uploads use 8 MiB resumable chunks and are sent through the backend to Google Drive. An interrupted upload can continue by selecting the same file again in the Videos section; pending upload sessions expire after six days. Students can stream and seek videos only after login and course/part authorization. The backend proxies byte-range requests from Drive, so playback consumes backend bandwidth as well as Google Drive capacity. Deleting a video from the admin panel also deletes its Drive file; disconnecting Drive does not delete videos but prevents playback until it is reconnected.

For local development, set `CLIENT_URL` (or `CLIENT_ORIGIN`) to `http://localhost:5173`, and run the frontend and backend from their respective directories with `npm run dev`.

If the backend reports `querySrv ECONNREFUSED` for MongoDB while Windows can resolve the Atlas SRV record, set `MONGO_DNS_SERVERS` in the server environment to one or more comma-separated DNS resolver addresses available on your network. This overrides Node.js DNS for the backend and database seed scripts; leaving it unset uses the system default.

### Initial course catalog

The initial catalog includes **Digital Marketing** and **Performance Marketing**. After deployment, run `npm run seed-courses` from the backend service environment (with its production `MONGO_URI`) to create or activate these courses. This command is safe to rerun and does not replace existing course descriptions.

Students must select an active course when they first sign in. The account identified by `ADMIN_EMAIL` can sign in without selecting a course.

### Admin account setup

From the `server` directory, preview the account and proposed role/status without changing the database:

```sh
npm run seed-admin -- --dry-run
```

Run `npm run seed-admin` to grant the configured email the approved admin role. Existing account names are preserved; a new account is created with the name `Academy Admin`.

Each Google account has one active browser/device session. Signing in on another device replaces the previous session; the previous browser is signed out on its next API request. The session token is saved in that browser to maintain login across reloads, and is also sent as a bearer token so browsers that block cross-site cookies can still authenticate API requests. Signing in again after deploying this change is required to save the token in an existing browser. Logout invalidates only the session used to log out, so an older browser cannot invalidate a newer login. Sessions expire after seven days. Announcements are stored in the shared MongoDB database and are shown to approved students when they sign in, based on the announcement's course audience.