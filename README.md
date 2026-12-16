# AcademyNotesManager

## Render deployment

### Run the local backend and tunnel on Windows

After installing Cloudflare `cloudflared`, double-click `start-local-stack.bat` from the
repository root. It starts the backend on port `5000` and creates a public Cloudflare
Tunnel to that port.

Keep both opened terminal windows running. For a single restart, use:

```bat
start-local-server.bat
start-cloudflare-tunnel.bat
```

Check the backend through `http://127.0.0.1:5000/api/health`. For production, use the
backend's stable public URL as `VITE_API_URL`. A Cloudflare Quick Tunnel URL can be
used temporarily, but it changes whenever the tunnel is restarted; update
`VITE_API_URL` and rebuild/redeploy the frontend whenever it changes.

Create two Render services from this repository:

### Frontend (Static Site)

- Root directory: `client`
- Build command: `npm run build`
- Publish directory: `dist`
- Add a rewrite rule: source `/*`, destination `/index.html`, action `Rewrite`.
- `render.yaml` supplies `VITE_API_URL` and `VITE_GOOGLE_CLIENT_ID` from the backend Render service. If configuring the frontend outside the Blueprint, set `VITE_API_URL` to the backend's stable public origin (do not include `/api`) and set `VITE_GOOGLE_CLIENT_ID` to the same Google OAuth Web client ID as the backend.
- Add the frontend's Render URL to the Google OAuth Web client's authorized JavaScript origins.

Vite embeds `VITE_*` values into the frontend build, so redeploy after changing them. Do not put database credentials or JWT secrets in frontend variables.

### Backend (Web Service)

- Root directory: `server`
- Build command: `npm install`
- Start command: `npm start`
- Set:
  - `MONGO_URI`: MongoDB Atlas connection string.
  - `JWT_SECRET`: a strong, private signing secret.
  - `GOOGLE_CLIENT_ID`: same Google OAuth Web client ID used by the frontend.
  - `ADMIN_EMAIL`: email address that should receive the admin role.
  - `CLIENT_URL`: exact frontend origin, such as `https://academy-notes-portal.onrender.com` (no trailing slash). The existing `CLIENT_ORIGIN` name remains supported for compatibility.
  - `NODE_ENV`: `production`.
  - `UPLOAD_DIR`: optional legacy path used to migrate existing PDF files into MongoDB GridFS on startup. New PDF uploads are stored in MongoDB.
  - `PORT`: Render supplies this automatically; the application defaults to `5000` for local development.

The backend exposes `GET /api/health`. MongoDB must be reachable from the Render service through the Atlas network access configuration. PDF files are stored in the `academyPdfs` GridFS bucket in the same MongoDB database as application data. Existing files are migrated automatically at startup when they are present in `UPLOAD_DIR` (default: `server/private_uploads`); files already lost from ephemeral server storage cannot be migrated and must be uploaded again. MongoDB Atlas storage limits and billing apply.

### Docker Compose video queue

The Docker Compose stack runs the frontend, API, Redis, and a separate BullMQ worker. The API and worker share a persistent Docker volume for uploaded chunks, source videos, and HLS output. Redis uses append-only persistence for queued jobs.

1. Ensure `server/.env` exists and has the MongoDB, JWT, Google OAuth, admin email, and frontend origin values. Use `server/.env.example` as a template if needed; do not overwrite an existing secrets file.
2. From the repository root, run `docker compose up --build -d`.
3. Open the app at `http://localhost:5174`. Check services with `docker compose ps` and logs with `docker compose logs -f client api worker redis`.

Completed chunk uploads are queued for transcoding. Failed jobs retry up to three times with exponential backoff; processing progress and final status are saved in MongoDB. The worker defaults to one video at a time; set `VIDEO_WORKER_CONCURRENCY` in the repository-root `.env` file or worker service to adjust it, keeping CPU and memory capacity in mind. `docker compose down` preserves both named volumes. Do not remove the volumes if you need to keep video files or queued Redis jobs.

The Render Node service described above is still supported without Redis and keeps its in-process video processing behavior. Use the Compose stack when you need the persistent Redis queue and separate worker.

### Video hosting on a local PC

The Videos feature stores uploaded source files and generated HLS segments on the PC running the backend.

- Set `VIDEO_DIR` to a persistent external disk/folder, for example `D:\AcademyVideos`.
- FFmpeg must be installed and available in `PATH`, or set `FFMPEG_PATH` to the FFmpeg executable.
- Keep the backend process running continuously. The frontend can be hosted locally or through a tunnel/VPN.
- Uploads are converted into 360p, 720p, and 1080p HLS streams. Processing continues in the background after the upload returns.
- Large chunked uploads may take a few minutes to finalize before transcoding begins.
- HLS playlist and segment requests require an approved authenticated session and verify course/course-part access.
- Forward/route public traffic to the backend and frontend through a static IP, DDNS, reverse proxy, or tunnel. Your PC's internet speed and firewall/router determine student streaming speed.

For local development, set `CLIENT_URL` (or `CLIENT_ORIGIN`) to `http://localhost:5174`, and run the frontend and backend from their respective directories with `npm run dev`. The frontend uses port `5174` from `client/.env` (`VITE_PORT=5174`).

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