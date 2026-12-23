# Free deployment: GitHub + Neon + Render

## 1. Put the code on GitHub
Unzip the project. In its folder run `npm install` once (this creates `package-lock.json`), then:

```bash
git init
git add .
git commit -m "Globe Logistics"
git branch -M main
git remote add origin https://github.com/YOUR-NAME/globe-logistics.git
git push -u origin main
```
Use a **private** repository. `.env` is excluded by `.gitignore`.

## 2. Create the database on Neon
1. Sign up at https://neon.com and create a project in a region near your Render region.
2. Copy the connection string (it includes `sslmode=require`).

## 3. Create the web service on Render
1. At https://render.com choose **New > Blueprint** and select your repository (`render.yaml` is read).
2. Enter `DATABASE_URL`, `ADMIN_EMAIL`, `ADMIN_PASSWORD` (12+ characters).
3. Deploy, open the site, sign in, change the password.
4. **Delete `ADMIN_EMAIL` and `ADMIN_PASSWORD`** from the service's environment.

`APP_URL` is taken from Render automatically until you set your own domain.

## 4. Check client IP addresses
Sign in, make any change (for example edit a rate) and open **Audit log** in the database (`audit_logs.ip`).
It should match your own public IP. If it shows a proxy address, raise `TRUST_PROXY` to 2, or rate limits
will be shared between visitors.

```sql
SELECT action, ip, created_at FROM audit_logs ORDER BY id DESC LIMIT 5;
```

## 5. Your own domain
1. Render service > Settings > Custom Domains: add the domain and create the DNS records shown.
2. Set `APP_URL=https://yourdomain.com` and redeploy (share links, emails and payment callbacks use it).
3. Update the Paystack webhook URL.

## Free-tier restrictions (checked December 2026; confirm on the providers' pages)
Render free web service ([docs](https://render.com/docs/free)):
- Sleeps after 15 minutes without traffic; the next visit takes about a minute.
- 750 instance hours per month, one instance, no shell access, may restart at any time.
- Outbound SMTP ports are blocked. This app sends email over HTTPS, so it is unaffected.
- Render says free instances are not meant for production.
- Do **not** use Render's free Postgres: it expires after 30 days.

Neon free plan ([plans](https://neon.com/docs/introduction/plans)):
- 1 GB storage and 100 compute-hours per project per month, 5 GB egress.
- The database sleeps after 5 minutes idle, adding a short delay to the next request.
- GPS history is the fastest-growing data. Prune it periodically:
  `DELETE FROM gps_locations WHERE recorded_at < now() - interval '30 days';`

## Upgrading
Change the Render instance type and the Neon plan. No code changes are needed. Take database backups
(`pg_dump "$DATABASE_URL" > backup.sql`) before upgrades and on a regular schedule. Any host that runs
Node and PostgreSQL works with the same environment variables.
