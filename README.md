# Alicia Pay (simulated)

A pure HTML / CSS / JS bank-app simulation. No build step, no server. The browser talks straight to a
Supabase (Postgres) database. **All money is pretend.**

```
index.html      markup
css/style.css   styles
js/config.js    your Supabase URL + public anon key
js/icons.js     SVG icons
js/api.js       data layer (Supabase Auth + database functions)
js/main.js      UI
sql/schema.sql  database tables, security rules and transfer functions
```

## Setup
1. **Database:** open Supabase -> SQL Editor, paste `sql/schema.sql`, Run. (Safe to re-run.)
2. **Key:** Supabase -> Project Settings -> API -> copy the **anon / publishable** key into `js/config.js`.
   Never use the `service_role` / secret key in the browser.
3. **Email + password only (no email code):** Supabase -> Authentication -> Providers -> Email ->
   turn **off** "Confirm email". Leave it on if you want people to verify their email first
   (the app then tells them to check their inbox).
4. **Run it:** open `index.html`, or host the folder anywhere static (GitHub Pages, Vercel, Netlify).

## How it stays safe
- The browser only has the public anon key. Row-level security lets a signed-in user *read* only their own
  profile and transactions; nobody can write balances directly.
- Sign-up bonus, top-ups and transfers happen inside database functions (`handle_new_user`, `topup`, `transfer`),
  which lock both accounts, check the balance and write the transaction in one atomic step.
- Transfers ask for the password again (checked with Supabase Auth) before the function is called.
- Receipts are drawn with a SIMULATED watermark and warning banner.
