<div align="center">

# Tide 🌙

*a gentle little cycle tracker*

**[tide.belle.fyi](https://tide.belle.fyi)**

</div>

---

Tide is a period and cycle tracker dressed in the deep navy of
*Cuiviénen Night*, the lake where the elves first woke under the stars.

It runs in your browser and keeps your data there. No ads, no one peeking.
If you turn on sync, your data is encrypted on your device with a passphrase
only you know before it goes anywhere, so the sync server only ever stores
scrambled bytes. Exports are encrypted the same way.

## Run it yourself

```sh
npm install
npm run dev     
npm test        
npm run build  
```

It's a static site (React + Vite), so `dist/` can go on any static host.
Sync talks to the server in the [sync](https://github.com/1sabelle/sync) repo;
in development it is off unless `VITE_SYNC_URL` points at one.
Tide lives on Cloudflare Pages and redeploys on every push to `main`. 

<div align="center">

---

🌑 🌒 🌓 🌔 🌕 🌖 🌗 🌘 🌑

</div>
