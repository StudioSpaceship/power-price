# Power price

Shows the current all-in electricity price per kWh from Frank Energie, the coming hours, and the full hourly list for yesterday, today and tomorrow (once published). No login.

It is a plain web page (no build step): put these files on any https web host, open it on a phone and choose "Add to Home Screen".

- Prices: `https://graphql.frankenergie.nl/`, called directly from the phone.
- All-in price = market price + VAT on it + purchase costs + energy tax.
- Colour: green / yellow / coral = lowest / middle / highest third of today's price range.
- To change colours, edit the `--low`, `--mid` and `--high` values at the top of `style.css`.
