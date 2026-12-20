# Closet-v2

Wardrobe management app built with Next.js, TypeScript, Tailwind CSS, MySQL and Cloudinary. Garment background removal runs in the browser with `@imgly/background-removal`; transparent PNGs are uploaded to Cloudinary and only their URLs and wardrobe metadata are stored in MySQL.

Hướng dẫn tiếng Việt để cài đặt, khởi chạy và dùng thử: [HUONG_DAN_CHAY_VA_DUNG_THU.md](./HUONG_DAN_CHAY_VA_DUNG_THU.md).

## Local setup

1. Copy `.env.example` to `.env`. Set unique MySQL passwords, Cloudinary credentials, and the initial administrator email and password. Use a random password of at least 12 characters. Do not commit `.env`.
2. Start MySQL:

   ```powershell
   docker compose up -d mysql mysql-ca-export
   ```

   The helper exports only MySQL's public CA certificate to the ignored `.local-certs` folder so both the Docker app and local development server can use verified TLS.

3. Install packages and run the app:

   ```powershell
   npm install
   npm run dev
   ```

4. Open `http://localhost:3000`. Check `http://localhost:3000/api/health` for the database connection.

The browser downloads the background-removal model and WASM from same-origin static assets on first use; `npm run dev` and `npm run build` prepare these assets from the installed package. Cloudinary credentials are required to save processed images. The camera fitting room uses MediaPipe Pose locally in the browser and requires camera permission plus HTTPS (localhost is allowed).

## Docker

With `.env` configured, run the web app and MySQL together:

```powershell
docker compose up --build
```

The app is served at `http://localhost:3000`; host MySQL access uses port `3307`. Both ports bind only to localhost. MySQL initializes its schema when the data volume is created; authentication tables and any missing columns are also migrated idempotently when the first auth request runs.

## Authentication and permissions

- Register with an email and a password of at least 12 characters, then sign in at `/`.
- The first administrator is provisioned from `INITIAL_ADMIN_EMAIL` and `INITIAL_ADMIN_PASSWORD`. These credentials are used only when no active administrator exists; changing the environment values later does not reset an existing admin's password.
- New registrations receive the `user` role. Administrators can list accounts, promote/demote users, and disable/enable accounts from **Quản lý tài khoản**. The API prevents an administrator from disabling or demoting themselves and prevents removal of the last active administrator.
- Sessions use random opaque tokens in `HttpOnly`, `SameSite=Lax` cookies. Only a SHA-256 token hash is stored in MySQL. Passwords are stored as salted scrypt hashes. Login attempts are limited per account; password changes revoke other sessions.
- All wardrobe endpoints require an active session and scope rows to that session's user ID. Mutating requests also require a same-origin `Origin` header.
- Legacy wardrobe rows owned by the starter's local account are transferred to the first administrator when that account is provisioned.

## Workspace pages

- `/` — Home overview with the signed-in user's recent wardrobe items and saved outfits.
- `/wardrobe` — add, background-remove, search, edit, and delete personal garments.
- `/mix-match` — assign wardrobe items to outfit slots, randomize by enabled category/style, and save or remove outfits.
- `/fitting-room` — select a transparent PNG top and overlay it on the live camera view using MediaPipe Pose and Canvas; camera frames stay in the browser.
- `/search` — search and add preprocessed images from the shared catalog. A new database starts with an empty catalog; an administrator can publish an already processed item from their wardrobe at `/admin/catalog`.
- `/settings` — update display name, username, bio, Cloudinary avatar, password, and local light/dark theme.
- `/admin/users` and `/admin/catalog` — administrator-only account and shared-catalog management.

## Wardrobe API

- `GET /api/wardrobe?category=top&search=linen` — list the signed-in user's active items; category and search are optional.
- `POST /api/wardrobe` — authenticated multipart fields `name`, `category`, `styleTag`, and `image`; `image` must be a transparent PNG produced by the background-removal flow.
- `PATCH /api/wardrobe/:id` — authenticated update of one or more of `name`, `category`, `styleTag`.
- `DELETE /api/wardrobe/:id` — authenticated soft-delete.
- `GET /api/catalog`, `POST /api/wardrobe/add-from-catalog` — search shared, preprocessed garments and copy one into the signed-in user's wardrobe.
- `GET|POST /api/outfits`, `DELETE /api/outfits/:id` — list, save, and delete outfits; every referenced item is checked against the signed-in user's active wardrobe and matching category.
- `POST /api/auth/register`, `POST /api/auth/login`, `GET|DELETE /api/auth/session`, `PATCH /api/auth/password`, `GET|PATCH /api/auth/profile`, `POST /api/auth/avatar`.
- `GET|POST /api/admin/catalog`, `DELETE /api/admin/catalog/:id`, `GET /api/admin/users`, `PATCH /api/admin/users/:id` — administrator-only catalog and account management.
- `GET /api/health` — verify MySQL availability.

Categories are `top`, `bottom`, `shoes`, and `acc`. Item image binaries are stored in Cloudinary; MySQL stores URLs and metadata only.

Authentication and administrator credentials must be configured before exposing the app publicly. Use HTTPS in production; the session cookie is marked `Secure` in production mode. Configure backups, email verification/password recovery, and a production-grade shared rate limiter before operating a public multi-tenant service. MongoDB and a vector database are not wired into this wardrobe feature; add them only for a concrete logging or semantic-search requirement.

## Validation

```powershell
npm run lint
npm run typecheck
npm run build
```
