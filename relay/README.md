# Live relay

The public ADS-B APIs (adsb.fi, adsb.lol) send no CORS headers, so the page can't read them from GitHub Pages.
`worker.js` is a small Cloudflare Worker that fetches the aircraft around HYD, LHR or DFW, adds a CORS header
for the site, and serves the same answer to every visitor for about 3 seconds. It serves only these three
airports.

| Request | Answer |
| --- | --- |
| `GET /airport/HYD`, `/airport/LHR`, `/airport/DFW` | `{ ac: [...], source, now, age, stale }` |
| `GET /point/{lat}/{lon}/{nm}` | Same as above, but only for the three airports' coordinates |
| `GET /health` | `{ ok: true }` |

Built-in limits:

- At most one upstream request every ~1.1 s, per Cloudflare location.
- After a 403 or 429 from an upstream, the worker leaves it alone for 60 s and uses the other one.
- 40 requests per minute per visitor IP. One open page polls about 12 times a minute.
- CORS is limited to the origins in `ALLOWED_ORIGINS` in `wrangler.toml`.

## Deploy (free Cloudflare plan)

You need Node 18 or newer and a Cloudflare account.

1. **Sign in.** Use one of these:
   - Run `npx wrangler@latest login`. It opens a browser to approve access.
   - Or create an API token in the Cloudflare dashboard: My Profile → API Tokens → *Edit Cloudflare Workers* template. Then set:
     ```sh
     export CLOUDFLARE_API_TOKEN=...      # keep it out of the repo and shell history
     export CLOUDFLARE_ACCOUNT_ID=...     # dashboard → Workers & Pages → Account ID
     ```
2. **Deploy.**
   ```sh
   cd relay
   npx wrangler@latest deploy
   ```
   The first time, Wrangler may ask you to choose a `workers.dev` subdomain. It then prints the URL, for example
   `https://tiny-runways-relay.<your-subdomain>.workers.dev`.
3. **Check it.**
   ```sh
   curl -s https://tiny-runways-relay.<sub>.workers.dev/health
   curl -s -D - -o /dev/null -H "Origin: https://shaikbasha1437.github.io" https://tiny-runways-relay.<sub>.workers.dev/airport/LHR
   # expect: HTTP 200 and access-control-allow-origin: https://shaikbasha1437.github.io
   ```
4. **Try it on the site before changing anything.** Open
   `https://shaikbasha1437.github.io/tiny-runways/?relay=https://tiny-runways-relay.<sub>.workers.dev#LHR`.
   The status card should say `Live · adsb.fi · 2 s ago`.
5. **Turn it on for everyone.** Set `RELAY_URL` in `js/config.js` to the worker URL and push.

If the site moves to another origin, add it to `ALLOWED_ORIGINS` and run `npx wrangler deploy` again.

## Cost and limits

The free Workers plan allows 100,000 requests a day. Each open page makes about 720 requests an hour, so the
free plan covers roughly 130 viewer-hours a day. Caching saves upstream calls, not Worker requests. Beyond the
limit, requests fail until the next day, and the page falls back to the recorded replay.

## Test locally without an account

```sh
node relay/dev-server.mjs          # serves worker.js on http://localhost:8787
python3 -m http.server 8765        # in another terminal, from the repo root
```

Then open `http://localhost:8765/?relay=http://localhost:8787#LHR`.

`space/` is the same relay as a FastAPI app for hosts that run Docker. Hugging Face now needs a paid plan for
Docker Spaces.
