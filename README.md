# Project Zomboid server dashboard

A public, read-only dashboard for a Project Zomboid Build 42 server. It shows server status, connected characters and their stats, configured mods, and reported explored cells. The backend syncs every five minutes. A visible browser tab updates every minute.

## Tech stack

- **Frontend** — React, TypeScript, Vite, Tailwind CSS, and TanStack Query.
- **Backend** — Node.js 24, Express, and `basic-ftp`.
- **Shared contracts** — Zod schemas validate the data exchanged between the backend and frontend.

## Hosting requirements

- Run one persistent Node.js process with npm and outbound access to the game host’s FTP or explicit FTPS service. Express serves both the React page and the API.
- Enable the [zomboid-json-api mod](https://github.com/RoboJanus/zomboid-json-api) on the game server. The dashboard must be the only process submitting requests to the mod’s queue.
- Serve the public dashboard over HTTPS.

## Configure and run

Create a private `.env` in the repository root from [.env.example](.env.example). Fill in `FTPS_HOST`, `FTPS_PORT`, `FTPS_USER`, and `FTPS_PASSWORD`. Set the connection type with `FTPS_TLS_MODE` in that same file.

- `FTPS_TLS_MODE=explicit` uses encrypted FTPS with certificate verification. Use this when your game host supports it.
- `FTPS_TLS_MODE=none` uses plain FTP. G-Portal confirmed this is the only option for this project’s game server. Credentials and game data travel unencrypted between the backend and the game host.

Keep the workspaces and fixture files on the host. Build and start from the repository root. Restart the backend after changing `.env`.

```sh
npm ci --include=dev
npm run build
npm start -- --live
```

- **Port** defaults to `3000`. Set `PORT` to override it.
- **Health check** uses `GET /api/v1/health`. The Node console reports sync results and FTP errors.
- **Local preview** uses `npm start` after the build. It serves mock data at [localhost:3000](http://localhost:3000) without FTP credentials.
