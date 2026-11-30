# Deploying to DCISM

Hosts the API and the admin dashboard at `https://taletradeadmin.dcism.org`, listening on port `20344`.
Run the PowerShell commands from the repository root on your PC. Replace `your-username`.

| On the server | Contents |
|---|---|
| `~/taletrade-api/` | Code, dependencies and `.env` |
| `~/taletrade-secrets/` | The Firebase service-account key |

Both are outside `~/taletradeadmin.dcism.org`, the web folder. Do not put either inside it.

## Once

1. Publish `firestore.rules` in the Firebase console.
2. Copy `server/.env.production.example` to `server/.env.production` and fill it in. Use a long admin
   password. The copy is ignored by git.
3. Create the folders, readable only by you:

   ```powershell
   ssh -p 22072 your-username@ver.dcism.org "mkdir -p ~/taletrade-api ~/taletrade-secrets && chmod 700 ~/taletrade-api ~/taletrade-secrets"
   ```

4. Upload the settings and the key:

   ```powershell
   scp -P 22072 server\.env.production your-username@ver.dcism.org:taletrade-api/.env
   ```

   ```powershell
   scp -P 22072 C:\path\to\serviceAccount.json your-username@ver.dcism.org:taletrade-secrets/serviceAccount.json
   ```

## Every deploy

```powershell
.\scripts\deploy-server.ps1 -User your-username
```

If PowerShell blocks scripts:

```powershell
powershell -ExecutionPolicy Bypass -File .\scripts\deploy-server.ps1 -User your-username
```

It ends with `{"status":"ok"}` and `Deployed.` when the app answers on the server. Then open
`https://taletradeadmin.dcism.org`, which redirects to the dashboard.

## If something is wrong

Run these on the server:

| Need | Command |
|---|---|
| Is it running? | `pm2 status` |
| Errors | `pm2 logs taletrade-api --lines 50` |
| Restart after editing `.env` | `cd ~/taletrade-api && pm2 restart taletrade-api` |
| Stop it | `pm2 stop taletrade-api` |

- **Health check passes but the website does not load:** the subdomain is not forwarding to port
  20344. Check the subdomain's settings in the admin panel.
- **Down after a server reboot:** run `pm2 resurrect`, or deploy again.

## The phone app

Add `GOOGLE_BOOKS_API_KEY` and `MAPTILER_API_KEY` to the server's `.env` if the phone app will use this
server, then restart it. Release builds are covered in the [root README](../README.md#2-android-release-apk).

Set `TALETRADE_API_URL=https://taletradeadmin.dcism.org` in the root `.env`, then restart Metro with
`--reset-cache`. Release builds need to be rebuilt.

## Security

The service-account key gives full access to the Firebase project, and server administrators can read
files on a shared server. Consider a key made only for this server, and delete it in the Firebase
console when you stop hosting.
