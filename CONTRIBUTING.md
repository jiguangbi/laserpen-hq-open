# Contributing

Thanks for your interest in LASERPEN AI Headquarters.

## Ground rules
- **Never commit secrets**: no API tokens, webhook URLs, cloud account IDs, wallet/trading/VPS credentials, personal emails or production hostnames. Use `.env.example` placeholders; real values belong in Worker secrets / GitHub secrets.
- The front end has no build step; keep it plain static files plus the bundled `vendor/` three.js.
- Anything that sends data out (news scan, webhooks, sync) must stay **off by default**.

## Run locally
```sh
python3 tools/run_portable.py 8772 --host 127.0.0.1
# open http://127.0.0.1:8772/  (demo mode without live data)
```

## Tests (optional back end, Node 22+)
```sh
cd backend/intelligence && npm ci && npm test
cd ../panel && npm ci && npm test
```

## Pull requests
1. Fork, branch, keep the change focused.
2. Add or update tests for back-end behaviour (task claim/lease, idempotency, rate limits, auth).
3. Describe what you tested. Do not paste real tokens or hostnames.

## GitHub Actions
The workflows in `.github/workflows/` deploy to a private Cloudflare account and need repository secrets, so they are **disabled** in this public repo. If you fork it, enable them only after adding your own secrets.

## Security
Please use GitHub's "Report a vulnerability" (Security tab) instead of a public issue. See also `backend/intelligence/SECURITY.md`.

## License
Contributions are licensed under MIT.
