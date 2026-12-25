# Adventure Buddy 2.0

Adventure Buddy turns **“I'm bored!”** into a real-world adventure for children aged 4–8.
A friendly dragon guides them through short missions with spoken instructions, pictures and
big buttons. Children can put the device down, explore with a grown-up and come back to share
what they found.

![Adventure Buddy home screen with a waving dragon and the orange “I'm Bored!” button](docs/images/home.png)

## Try Colour Hunt

Tap **I'm Bored!** to play the included **Colour Hunt** demo. Pick a colour, find something
that matches it in the room, then tap **I found it!** to continue. Children can replay
instructions, pause, skip a task or stop at any time.

No account is needed. Grown-ups can hold the button at the bottom of the home screen to
choose an age group or sign in to save progress and adjust narration and motion settings.

## History

Adventure Buddy started as a small project for the Kanz AI hackathon. You can find the
original entry on the [Kanz AI portfolio page](https://ka.nz/ai/fikrymaulana). The
hackathon was a chance to try out an idea: helping children trade some screen time for
exploring the world around them. Version 2.0 is a rebuild from scratch that grew from what
that first version taught. It still has a lot to learn.

## Run it locally

Install [Git](https://git-scm.com/downloads) and start [Docker Desktop](https://www.docker.com/products/docker-desktop/)
or Docker Engine with Compose. Download the app once, then choose one option below.

```bash
git clone https://github.com/fikrymaulana/adventurebuddy.git
cd adventurebuddy
```

### Option 1 — Docker Compose (recommended)

```bash
docker compose up --build -d
```

Docker builds the app, starts PostgreSQL and loads Colour Hunt automatically. You don't need
Node.js, pnpm or an environment file. The first build may take a few minutes.

Open **[Adventure Buddy at localhost:8080](http://localhost:8080/)** and tap **I'm Bored!**

- Stop the app with `docker compose down`. Your demo data stays in a Docker volume.
- Start it again with `docker compose up -d`.
- If the page doesn't load, check `docker compose logs api`.

### Option 2 — Node.js for development

Install [Node.js 26](https://nodejs.org/) and [pnpm 12](https://pnpm.io/installation).
This option uses Docker or Podman with Compose for PostgreSQL only.

On the first run, install the dependencies and set up the database.

```bash
pnpm install
cp .env.example .env
pnpm db:up
pnpm db:migrate
pnpm content:publish
pnpm dev
```

Open **[Adventure Buddy at 127.0.0.1:5173](http://127.0.0.1:5173/)**.
Keep the terminal open while you play. Next time, run `pnpm db:up` followed by `pnpm dev`.

To stop the app, press **Ctrl+C** and run `pnpm db:down`.

## Licence

The code is licensed under [Apache 2.0](LICENSE). The dragon character and artwork are
© Adventure Buddy, all rights reserved. See the [content notice](CONTENT-NOTICE.md).
