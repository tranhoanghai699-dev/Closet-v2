# Migration plan: AI 2D try-on to real-time webcam overlay

## Goal

Replace the old server-rendered 2D virtual try-on flow with a browser-based experience: webcam video, MediaPipe Pose landmarks, and transparent garment PNGs composited in real time on Canvas. This is an inventory and migration plan only; no application code is changed by this document.

## Scope and review notes

- Reviewed the application source, route wiring, configuration and dependency manifests under `back-end` and `front-end`, plus the repository's `.claude` project notes.
- `.env` files were not opened or copied. Do not copy their credentials into Closet-v2.
- `node_modules` and `front-end/dist` are generated directories; do not migrate them. Reinstall dependencies and rebuild.
- The project includes `back-end/app.js` as an alternate/legacy entry point; the backend package scripts run `index.js`.
- The current source does not contain MediaPipe or a dedicated background-removal service for wardrobe uploads. The only active RMBG invocation found is in the old VTON worker. Catalog records have a `background_removed` flag, but that flag is metadata and does not itself remove an image background.

## 1. Keep unchanged or reuse

“Keep” means reuse the existing behavior or UI as a starting point. Review environment settings, endpoints and styles when integrating into the new project.

| Area | Files | Notes |
|---|---|---|
| Frontend app shell and styles | `front-end/src/App.jsx`, `front-end/src/main.jsx`, `front-end/src/App.css`, `front-end/src/index.css` | Reuse routing, providers and global styles; remove old fitting-specific integration when rebuilding the route. |
| Shared layout | `front-end/src/components/layout/Header.jsx`, `front-end/src/components/layout/Mainlayout.jsx`, `front-end/src/components/layout/Sidebar.jsx` | Reuse navigation and shell. Keep `/fittingroom` route/menu entry but point it at the rebuilt page. |
| API client | `front-end/src/utils/api.js` | Reuse authenticated Axios client; move its hard-coded API base URL to environment configuration in V2. |
| Auth and product screens | `front-end/src/pages/Dangnhap.jsx`, `front-end/src/pages/Home.jsx`, `front-end/src/pages/Mix&match.jsx`, `front-end/src/pages/History.jsx`, `front-end/src/pages/Pro.jsx`, `front-end/src/pages/Report.jsx`, `front-end/src/pages/Settings.jsx`, `front-end/src/pages/Social.jsx` | Reuse only the required screens and UI. Some call backend endpoints not present in the current route wiring; see “Integration cautions.” |
| Wardrobe and discovery | `front-end/src/pages/Wardrobe.jsx`, `front-end/src/pages/SearchItems.jsx` | Reuse wardrobe management, catalog search and add-from-catalog flow. Verify that garment image URLs point to transparent PNGs before using them as overlays. |
| Frontend build configuration | `front-end/vite.config.js`, `front-end/tailwind.config.cjs`, `front-end/postcss.config.cjs`, `front-end/index.html`, `front-end/.oxlintrc.json`, `front-end/.gitignore` | Carry forward only configuration needed by the chosen V2 setup. |
| Static public assets | `front-end/public/favicon.svg`, `front-end/public/icons.svg` | Keep if used by the new app; confirm whether `icons.svg` is referenced. |
| Backend entry point and database | `back-end/index.js`, `back-end/src/config/mysql.config.js`, `back-end/src/config/db.js` | Reuse Express/MySQL setup, user/profile/catalog/wardrobe/social tables and initialization as needed. Remove obsolete service startup imports from the new entry point. |
| Auth and application middleware | `back-end/src/middlewares/auth.middleware.js`, `back-end/src/controllers/auth.controller.js`, `back-end/src/controllers/user.controller.js`, `back-end/src/routes/auth.routes.js`, `back-end/src/routes/user.routes.js` | Reuse login, JWT, profile, measurement, avatar and settings behavior as required. |
| Wardrobe and catalog APIs | `back-end/src/controllers/wardrobe.controller.js`, `back-end/src/controllers/catalog.controller.js`, `back-end/src/routes/wardrobe.routes.js`, `back-end/src/routes/catalog.routes.js` | Reuse CRUD/catalog APIs and Cloudinary URL persistence. |
| Social API | `back-end/src/controllers/social.controller.esm.js`, `back-end/src/routes/social.routes.js` | This is the ESM controller currently imported by the active social route. Keep only if Social/OOTD remains in V2. |
| Upload storage | `back-end/src/config/cloudinary.js` | Reuse if uploads continue to go to Cloudinary and MySQL stores URLs only. |
| Backend package/config files | `back-end/package.json`, `back-end/docker-compose.yml` | Keep the manifests/config as a basis, then remove dependencies/services no longer used. The current Compose file includes MongoDB, Qdrant and Redis beyond MySQL. |

### Background removal decision

The wardrobe upload controller currently saves the uploaded image URL directly. Catalog ingestion expects preprocessed transparent images, but no standalone background-removal pipeline was found outside the old VTON worker. Before deleting that worker, decide whether Closet-v2:

1. accepts transparent PNG uploads/catalog images as a product requirement, or
2. retains/creates a separate background-removal flow.

If option 2 uses Replicate, keep its dependency and credentials only for that isolated task; do not retain the old garment try-on/render pipeline.

## 2. Remove from the old application

| File/component | Why |
|---|---|
| `back-end/src/controllers/fitting.controller.js` | Enqueues AI-rendered fitting jobs and checks their status. |
| `back-end/src/routes/fitting.routes.js` | Exposes the old AI try-on/status endpoints. |
| `back-end/src/models/virtualTryOn.model.js` | MongoDB schema for VTON jobs, measurements, cache and generated result URLs. |
| `back-end/workers/vton.worker.js` | Calls RMBG, Hugging Face IDM-VTON and OpenAI/Gemini insight generation, then stores rendered output. |
| `back-end/src/config/mongo.config.js` | Only observed application use is connecting MongoDB for the VTON logs/model. Remove if no other V2 feature needs MongoDB. |
| `back-end/src/controllers/social.controller.js` | Legacy CommonJS controller using old DB paths/schema. Active `social.routes.js` imports `social.controller.esm.js` instead. |
| `back-end/app.js` | Alternate/legacy server entry; current package scripts start `index.js`. Confirm no deployment script depends on it before removing. |
| `front-end/README.md` | Default Vite template instructions, not project-specific documentation. Replace with V2 setup docs if desired. |
| `front-end/src/assets/react.svg`, `front-end/src/assets/vite.svg` | Template assets with no observed application imports. |
| `front-end/src/assets/hero.png` | No observed import in the reviewed frontend source; verify whether any external/static reference needs it before removal. |
| `front-end/dist/`, both `node_modules/` directories | Generated build/dependency output; do not copy to V2. |

Remove the `/api/v1/fitting` mount and `./workers/vton.worker.js` import from the new `back-end/index.js` when removing the old fitting backend.

## 3. Rewrite for the new try-on experience

| File/area | Rewrite plan |
|---|---|
| `front-end/src/pages/FittingRoom.jsx` | Replace the current 2D AI job form/results, polling, measurements UI and render-specific PRO messaging with a webcam-first experience. Request camera permission, display the live video, run MediaPipe Pose, draw/position transparent PNG garment assets on a Canvas, and handle camera/device/model loading and errors. Stop media tracks and dispose the pose detector on unmount. |
| Route and navigation | Keep the `/fittingroom` route in `front-end/src/App.jsx` and the navigation entry in `front-end/src/components/layout/Sidebar.jsx`; update labels/access rules only if the product decision requires it. |
| Garment overlay mapping | Define how selected wardrobe items map to body landmarks and overlay anchors. Confirm image URLs are CORS-readable, have transparency, and provide suitable anchor/scale metadata or defaults. |
| MediaPipe runtime | No MediaPipe package is currently declared. Select and add a supported browser pose package to the V2 frontend manifest; `@mediapipe/tasks-vision` is a candidate. Canvas rendering can use the built-in browser Canvas API and does not require Konva. |

## Dependency cleanup

### Frontend

| Dependency | Recommendation | Evidence/condition |
|---|---|---|
| `konva`, `react-konva` | Remove | No source imports found. Not needed for direct Canvas API drawing. |
| `react-apple-login` | Remove | No source imports found. |
| `@react-oauth/google` | Review; likely remove if retaining current Google Identity script integration | `main.jsx` uses `GoogleOAuthProvider`, but `Dangnhap.jsx` loads the Google Identity script directly. Keep only if V2 standardizes on this package. |
| MediaPipe package | Add to V2, not remove | Not currently present. Choose the supported package/runtime and pin compatible versions during implementation. |

### Backend

| Dependency | Recommendation | Evidence/condition |
|---|---|---|
| `bullmq` | Remove if no other queued jobs remain | Current observed queue use is the VTON fitting controller/worker. |
| `mongoose` | Remove if no MongoDB-backed V2 feature remains | Current observed model use is `VirtualTryOn`. |
| `replicate` | Remove only if standalone background removal is not retained | Current worker uses Replicate for RMBG as well as the old rendering flow. |
| `@qdrant/js-client-rest` | Remove unless semantic/vector search is implemented in V2 | Current code connects/pings Qdrant, but no active search behavior was found in the reviewed application source. |
| `amqplib` | Remove | No application imports found. |
| `apple-signin-auth` | Remove | No application imports found. |
| `google-auth-library` | Remove | No application imports found. |
| `ioredis` | Remove if BullMQ/Redis use is removed | No direct application import found; it is queue infrastructure/dependency. |

Remove MongoDB, Qdrant and Redis services/volumes from `back-end/docker-compose.yml` only if no remaining V2 feature uses them. Retain MySQL. Do not remove runtime dependencies simply because they are transitive; update `package.json` and lockfiles with the package manager when implementing V2.

### Dependencies observed in active source; generally retain if their features remain

- Frontend: `react`, `react-dom`, `react-router-dom`, `@tanstack/react-query`, `axios`, `lucide-react`.
- Backend: `express`, `mysql2`, `cloudinary`, `multer`, `multer-storage-cloudinary`, `cors`, `dotenv`, `jsonwebtoken`, `uuid`, `zod`, `axios`.
- Backend development: `nodemon`.

`axios` remains used by frontend API calls and backend Facebook login; `zod` remains used for request validation; Cloudinary and Multer remain relevant to image upload if that flow is kept.

## Integration cautions

1. Frontend pages call `/api/v1/history`, `/api/v1/dashboard`, `/api/v1/outfits`, `/api/v1/billing/checkout` and `/api/v1/analytics/wardrobe`; corresponding routes were not found in the reviewed active backend route wiring. Verify whether these APIs exist elsewhere before migrating those screens as working features.
2. `back-end/index.js` currently imports/connects MongoDB and Qdrant and starts the VTON worker. Remove unused connections together with the dependencies/services; otherwise app startup can continue to depend on services V2 no longer needs.
3. `front-end/src/pages/FittingRoom.jsx` reads wardrobe image URLs, but does not prove that those images are transparent PNGs. Validate real data before relying on compositing.
4. `catalog_items.background_removed` is a database flag/constraint, not an image processor. Preserve an actual background-removal step only if product requirements still call for processing uploaded photos.
5. `back-end/src/controllers/social.controller.esm.js` and OOTD schema contain an IDM-VTON-related `model_version` default. If AI-rendered OOTD output is removed, update that metadata separately; it is not the active fitting worker itself.
6. Create fresh `.env` files for Closet-v2 from documented variable names. Never copy secrets from the old `.env` files.
