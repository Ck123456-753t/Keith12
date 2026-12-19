# PrimeTask Founder HQ frontend

This is an independent static frontend intended for a separate Vercel project rooted at `founder-frontend/` (for example, `founder.primetaskworkspace.com`). It has its own login interface and uses only `/api/founder/*`; it does not embed or route through the operational Admin Dashboard.

## Deploy

1. Create a separate Vercel project with this directory as its root.
2. Configure the Founder hostname and keep the API rewrite to the existing PrimeTask backend.
3. Add the deployed Founder origin to backend `FRONTEND_ORIGINS` before deployment. The backend additionally permits `https://founder.primetaskworkspace.com`.
4. Ensure the Founder account is an existing active user whose canonical `role` is `founder`; no duplicate account is created by Founder HQ.
5. Verify HTTPS, cookies, sign-in, and database-backed reads after deployment.

The Founder session uses its own `ptw_founder_session` cookie, issuer/audience, CSRF token and server-side exact-role check. The interface is plain HTML/CSS/JavaScript and uses no added frontend runtime dependency.

See `../backend/docs/founder-hq.md` for endpoint/data boundaries and intentionally outstanding scope.