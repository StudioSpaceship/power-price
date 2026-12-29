# Power price

Shows the current all-in electricity price per kWh from Frank Energie in one hourly list: the current price very large, the last 3 hours above it and the rest of the day below. Swipe for yesterday and tomorrow (once published). No login.

It is a plain web page (no build step): put these files on any https web host, open it on a phone and choose "Add to Home Screen".

- Prices: `https://graphql.frankenergie.nl/`, called directly from the phone.
- All-in price = market price + VAT on it + purchase costs + energy tax.
- Colour: green / yellow / coral = lowest / middle / highest third of today's price range.
- To change colours, edit the `--low`, `--mid` and `--high` values at the top of `style.css`.
- With every release, raise the number in `CACHE` in `sw.js` and the `?v=` numbers in `index.html`, so phones switch to the new version straight away.
