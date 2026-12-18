# Closet-v2

Wardrobe management app built with Next.js, TypeScript, Tailwind CSS, MySQL and Cloudinary. Garment background removal runs in the browser with `@imgly/background-removal`; transparent PNGs are uploaded to Cloudinary and only their URLs and wardrobe metadata are stored in MySQL.

## Local setup

1. Copy `.env.example` to `.env` and set unique local MySQL passwords and Cloudinary credentials. Do not commit `.env`.
2. Start MySQL:

   ```powershell
   docker compose up -d mysql
   ```

3. Install packages and run the app:

   ```powershell
   npm install
   npm run dev
   ```

4. Open `http://localhost:3000`. Check `http://localhost:3000/api/health` for the database connection.

The browser downloads the background-removal model on first use. Cloudinary credentials are required to save processed images. Camera/pose fitting is not part of this wardrobe starter; it can consume the transparent PNG URLs in a later feature.

## Docker

With `.env` configured, run the web app and MySQL together:

```powershell
docker compose up --build
```

The app is served at `http://localhost:3000`; host MySQL access uses port `3307`. Both ports bind only to localhost because the starter does not include sign-in. The initial schema and a local development user are created when MySQL initializes its data volume.

## Wardrobe API

- `GET /api/wardrobe?category=top&search=linen` — list the local user's active items; category and search are optional.
- `POST /api/wardrobe` — multipart form fields `name`, `category`, `styleTag`, and `image`; `image` must be a transparent PNG produced by the background-removal flow.
- `PATCH /api/wardrobe/:id` — update one or more of `name`, `category`, `styleTag`.
- `DELETE /api/wardrobe/:id` — soft-delete an item.
- `GET /api/health` — verify MySQL availability.

Categories are `top`, `bottom`, `shoes`, and `acc`. Item image binaries are stored in Cloudinary; MySQL stores URLs and metadata only.

## Development-only identity

This starter scopes requests to `WARDROBE_USER_ID`, defaulting to the seeded local account. It does not authenticate users. Do not expose it to the public internet or use it for production data until a real sign-in flow and authorization middleware are added. MongoDB and a vector database are not wired into this wardrobe feature; add them only for a concrete logging or semantic-search requirement.

## Validation

```powershell
npm run lint
npm run typecheck
npm run build
```
