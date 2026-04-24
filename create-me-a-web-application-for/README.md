# TruthLoop

TruthLoop is a lightweight multiplayer truth or dare web app that runs on a tiny Node server with no external dependencies.

## Run it

```powershell
node server.js
```

Then open [http://localhost:3000](http://localhost:3000).

## What it does

- Create a room and share a five-character invite code
- Join from multiple browsers or devices on the same server
- Take turns choosing truth or dare in real time
- Add custom prompts for inside jokes and friend-group chaos
- Keep a live feed of recent rounds

## Notes

- Room state is kept in memory, so restarting the server clears active rooms.
- To play over the internet, deploy the folder to any Node-friendly host and share that public URL with friends.
