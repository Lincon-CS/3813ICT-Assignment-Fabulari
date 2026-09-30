# Fabulari

Real-time community chat (MEAN + Socket.IO). See **[Phase2.md](Phase2.md)** for the full specification, API/socket documentation, architecture and testing instructions.

```bash
cd server && npm install && npm start          # API + sockets on :3000 (needs MongoDB)
cd fabulari-client && npm install && npm start  # Angular app on :4200
```

Super Admin on first start: `admin@fabulari.com` / `SuperAdmin1`. Optional demo data: `cd server && npm run seed`.
