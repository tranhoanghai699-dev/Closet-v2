# Closet-v2

Wardrobe and virtual try-on app built with Next.js, TypeScript, Tailwind CSS, MySQL, Cloudinary and BullMQ/Redis. Garment background removal runs in the browser with `@imgly/background-removal`; transparent PNGs and person photos are uploaded to Cloudinary, while MySQL stores URLs, metadata and user-owned try-on history. Try-on rendering currently uses a clearly labeled mock provider; no production image-generation provider is configured.

Hướng dẫn tiếng Việt để cài đặt, khởi chạy và dùng thử: [HUONG_DAN_CHAY_VA_DUNG_THU.md](./HUONG_DAN_CHAY_VA_DUNG_THU.md).

## Local setup

1. Copy `.env.example` to `.env`. Set unique MySQL passwords, Cloudinary credentials, and the initial administrator email and password. Use a random password of at least 12 characters. Do not commit `.env`.
2. Start MySQL, Redis and the public CA export helper:

   ```powershell
   docker compose up -d mysql mysql-ca-export redis
   ```

   The helper exports only MySQL's public CA certificate to the ignored `.local-certs` folder so both the Docker app and local development server can use verified TLS.

3. Install packages and run the app:

   ```powershell
   npm install
   npm run dev
   ```

4. Open `http://localhost:3000`. Check `http://localhost:3000/api/health` for the database connection.

The browser downloads the background-removal model and WASM from same-origin static assets on first use; `npm run dev` and `npm run build` prepare these assets from the installed package. Cloudinary credentials are required for processed garments and person photos. Redis runs the asynchronous try-on queue. Set `USE_MOCK_AI=true` and choose `TRYON_STRATEGY=SEQUENTIAL_CHAIN` or `SINGLE_PASS_MULTI` to exercise the UI and task progress without an AI API key.

## Docker

With `.env` configured, run the web app and MySQL together:

```powershell
docker compose up --build
```

The app is served at `http://localhost:3000`; host MySQL access uses port `3307`. Both ports bind only to localhost, and Redis is available only to Compose services. MySQL initializes its schema when the data volume is created; authentication and Try-On tables/columns are also migrated idempotently when the first auth request runs.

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
- `/try-on` — select or upload a person photo, build a multi-slot outfit, submit an asynchronous mock task, inspect its progress, compare the before/after preview, save history, and download a PNG. `/fitting-room` redirects to this studio.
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

Wardrobe categories are `top`, `bottom`, `outerwear`, `full_body`, `shoes`, and `acc`. Try-On slots are `top`, `bottom`, `outerwear`, and `full_body`. Item and person image binaries are stored in Cloudinary; MySQL stores URLs and metadata only. The mock provider's overlay/download is for workflow testing only, not a photorealistic try-on result.

Try-On API endpoints: `GET|POST /api/person-images`; `POST /api/try-on`; `GET|PATCH /api/try-on/tasks/:id`; `GET /api/try-on/history`. Requests are authenticated and scoped to the current user. The queue is backed by Redis and configured through `REDIS_HOST`/`REDIS_PORT`.

Authentication and administrator credentials must be configured before exposing the app publicly. Use HTTPS in production; the session cookie is marked `Secure` in production mode. Configure backups, email verification/password recovery, and a production-grade shared rate limiter before operating a public multi-tenant service. MongoDB and a vector database are not wired into this wardrobe feature; add them only for a concrete logging or semantic-search requirement.

## Validation

```powershell
npm run lint
npm run typecheck
npm run build
```
