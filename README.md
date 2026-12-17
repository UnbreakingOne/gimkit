# Gimmick on Vercel

## Deploy

1. Upload this folder to a new GitHub repository (or import the ZIP contents into an existing repository).
2. In Vercel, choose **Add New → Project**, import that repository, and deploy.
3. Framework preset: **Other**. Build command: leave blank. Output directory: leave blank. Install command: leave blank.
4. After deployment, open the Vercel URL. The landing page is served from `public/`; `/join` is handled by the serverless proxy and `/login` by the login handler.

## Important limitations

This is a serverless conversion of the supplied Express project, not a guarantee that the third-party service will always work. Gimmick depends on Gimkit's private endpoints, cookie behavior, asset paths, and the external cheat bundle. Any upstream change can break it. Vercel also has serverless execution and response-size/time limits; this is not equivalent to a persistent Express server.

The supplied app forwards sign-in requests to Gimkit. Do not deploy this as a public shared login service or enter credentials on a deployment you do not control. Anyone able to change the deployed source could alter how credentials are handled. The project does not intentionally save passwords.

## Project layout

- `public/` — original static landing page and icons
- `api/[...path].js` — Vercel serverless route replacing the Express routing layer
- `vercel.json` — routes non-static paths to the function
