# tmsbot (Netlify)

Drop a standalone HTML file into the admin page. It's published as the next number:
`tmsbot.com/1.html`, `tmsbot.com/2.html`, … The home page lists every page in order.

Runs entirely on Netlify: one Netlify Function serves every page, and uploads are stored
in **Netlify Blobs** (built in, no database to set up).

## Deploy

1. Put this folder in a GitHub repo. (Netlify's drag-and-drop deploy won't work, because
   the function needs a build step; use Git or the Netlify CLI.)
2. In Netlify: **Add new site → Import an existing project →** pick the repo.
   The build settings come from `netlify.toml`, so leave them as they are.
3. **Site configuration → Environment variables**, add:
   - `ADMIN_PASSWORD` = a strong password (required)
   - `ADMIN_USER` = optional, defaults to `admin`
   - `BRAND_NAME` = optional, defaults to `Personal Learning Management Platform`
     (don't use `SITE_NAME`: Netlify reserves it for the site's random subdomain)
4. Redeploy (Deploys → Trigger deploy) so the variables take effect.
5. **Domain management →** add `tmsbot.com`. Netlify gives you HTTPS automatically.

Or with the CLI:
```bash
npm install
npx netlify-cli login
npx netlify-cli init        # create/link the site
npx netlify-cli env:set ADMIN_PASSWORD "your-strong-password"
npx netlify-cli deploy --prod
```

## Use

- Go to your site: you'll see the login page. Username is `admin` (or your `ADMIN_USER`),
  password is your `ADMIN_PASSWORD`. You stay logged in for 7 days.
- After logging in you land on the **home page**, which lists every page in order.
- The **Admin** button on the home page opens the upload screen; its **Home** button takes you back.
- **Log out** is in the top bar. Changing `ADMIN_PASSWORD` logs out every existing session.
- Each page lives at `/1.html`, `/2.html`, … Those links stay public so you can share them;
  only the home page and admin need a login.

## Notes

- **Max ~5 MB per HTML file** (Netlify's function upload limit). Images embedded as
  base64 count toward that.
- Page titles on the list come from each file's `<title>` tag, or the file name.
- Deleted numbers are never reused, so links always point at the same page.
- Pages live in the site's Blobs store (Netlify UI → Blobs). They survive redeploys.
- Uploaded pages run on the same domain as `/admin`, so upload only HTML you trust.

## Local development

```bash
npm install
ADMIN_PASSWORD=test npx netlify-cli dev
```
