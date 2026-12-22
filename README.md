# Crater Club

Crater Club is a turn-based artillery game for a high school computer information technology (CIT) class. Students open the game in Chrome or Edge on the classroom network. They need a nickname and a tank colour. There are no student accounts.

![A three-player match showing the terrain, wind, scores and aiming controls](docs/match.png)

## What is in it

| | |
|---|---|
| Rooms | Up to eight players on separate computers or one shared keyboard. Add computer players at three difficulty levels. |
| Match settings | Choose 1 to 20 rounds, starting cash, wind, gravity, terrain and a turn limit of 5 to 180 seconds. |
| Battlefield | Eight weapons can carve craters, build mounds or hit tanks directly. A fall can damage a tank. |
| Shop | Buy ammunition, armour, parachutes and fuel between rounds. Pick from 16 upgrades across firepower, armour, mobility and tactics. |
| Teacher controls | View rooms, nicknames and IP addresses, remove a player or close a room. |

## Quick start

Install Node.js 24.2 or newer. From the project directory, run the following commands.

```sh
npm ci
LOG_DIR=./logs npm start
```

Open <http://localhost:8000>. The server listens on all network interfaces. Use a trusted network. Teacher controls stay locked until you set a password.

1. Enter a nickname, pick a colour and choose **Create room**. Give students the server address and four-letter room code. They can also join from the list of open rooms.
2. Choose the match settings. To try a match on your own, select **Add computer**. Choose **Start match**.
3. Drag away from your tank to aim, or use the left and right arrows for angle and the up and down arrows for power. Press W to change weapons and Space to fire. Use A and D to drive when you have fuel.
4. Earn a point and a dollar for each point of enemy health lost, plus 50 of each for a knockout. The last tank standing earns 100 points and $150. Spend cash in the shop and choose **Ready**. The highest total score wins.

For a shared keyboard, choose **Play on one PC** and add players in turn. Refreshing the tab ends that game.

## Configuration

Copy `.env.example` to `.env` for a new installation. Set `ADMIN_PASSWORD` to a long, unique password inside the single quotes. Compose reads this file automatically. To load it when running Node directly, use `node --env-file=.env server.js`.

| Variable | Default | Purpose |
|---|---|---|
| `ADMIN_PASSWORD` | Unset | Password for the `admin` user. Compose requires it. |
| `PROXY_NETWORK` | `crater-proxy` | Existing Docker network shared with the reverse proxy. |
| `PORT` | `8000` | HTTP and WebSocket port when running Node directly. |
| `LOG_DIR` | `/data/logs` | Writable log directory. The example uses `./logs` for Node outside Docker. |
| `CHROME_PATH` | Playwright's browser | Optional browser executable for the smoke test. Export it in the shell running the test. |

## Running with Docker

Set the password in `.env`. If your reverse proxy already has a Docker network, set `PROXY_NETWORK` to its name. Otherwise, create the default network with `docker network create crater-proxy` and attach the proxy to it.

```sh
docker compose up -d --build
docker compose ps
```

Compose publishes no host port. Point the HTTPS reverse proxy at `http://crater:8000` and allow WebSocket upgrades. For example, a Caddy site on the same network can use this configuration.

```caddyfile
crater.example.org {
    reverse_proxy crater:8000
}
```

For a test on the Docker host, uncomment the two port lines in `compose.yaml` and open <http://127.0.0.1:8400>. Run `docker compose down` to stop the game.

## Managing a class

Open `/admin` at the game's HTTPS address. Sign in as `admin`. Choose **Refresh** to update the list, **Kick** to remove a player or **Close room** to end a game. On a shared computer, use a private window and close it afterwards.

A disconnected player can return in the same tab within two minutes. Chat is limited to preset messages. To change the nickname filter, edit the lowercase words in `public/words.json` and restart Node or rebuild the container between classes.

## Data and backups

Network rooms live in memory. Restarting the server ends all matches. A shared-keyboard match stays in the browser. The browser remembers the sound setting and keeps a network player's reconnect token in the tab.

The server keeps 90 UTC calendar days of daily `YYYY-MM-DD.jsonl` files. They include nicknames, IP addresses, room activity, preset messages, results and teacher actions. Restrict logs and backups to staff.

Docker stores logs in the `logs` volume at `/data/logs`. To copy them between classes, run the following commands from the project directory.

```sh
mkdir -p backups
docker compose cp crater:/data/logs "./backups/logs-$(date +%Y%m%d-%H%M%S)"
```

For Node, copy the directory named by `LOG_DIR`. Keep backups in protected storage and apply your retention policy separately. You can read archived logs directly. They cannot restore a match. A normal Compose shutdown keeps the volume. `docker compose down -v` deletes it.

## Security notes

- Limit access to the classroom network. Anyone who can reach the game can see open rooms and join them. Use nicknames instead of student names.
- Use HTTPS for administration. The browser sends the administrator credentials with each authenticated request. Keep `.env` private.
- Allow only the trusted proxy to reach the container. It should set `X-Forwarded-For` from the client connection because the game uses the last address in that header for logs and the five-room limit per IP.

## Tests

Run `npm test` after `npm ci`. For a browser playthrough, run `npx playwright-core install chromium --only-shell` followed by `npm run smoke`. The test starts a temporary local server.

## License

[MIT](LICENSE)
