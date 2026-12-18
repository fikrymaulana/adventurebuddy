# Running Adventure Buddy on a home server

For personal use only, over Tailscale ([ADR 0009](../../docs/adr/0009-hosting-and-object-storage.md)).
Run every command from the repository root on the server, unless it says otherwise.

You need Docker with Compose, Tailscale with HTTPS certificates enabled, and a user allowed to run
`docker`.

## First start

1. Create the settings file and fill it in. It stays outside the repository.

   ```sh
   mkdir -p ~/adventure-buddy
   cp infra/home/home.env.example ~/adventure-buddy/home.env
   chmod 600 ~/adventure-buddy/home.env
   ```

2. Build and start. Migrations run before the API starts.

   ```sh
   ./infra/home/compose.sh up -d --build --wait
   ```

3. Publish the content packs found in `CONTENT_DIR`. Repeat this after adding a version.

   ```sh
   ./infra/home/compose.sh run --rm api node dist/content/publish-cli.js
   ```

4. Give it HTTPS on its own port. Check the existing routes first: this adds one and leaves the
   others alone. Never run `tailscale serve reset`, which removes every app's routes, and never use
   `tailscale funnel`, which would publish the app to the internet.

   ```sh
   tailscale serve status
   sudo tailscale serve --bg --https=8443 http://127.0.0.1:8088
   tailscale serve status
   ```

5. On each device, install Tailscale and sign in, open the `WEB_ORIGIN` address, then install the
   app from the browser menu.

## Backups

Dumps contain account and child data and are not encrypted, so choose a folder only you can read.
The folder must already exist; the script never creates it, so an unmounted drive fails loudly.

```sh
./infra/home/backup.sh /path/to/backups
```

Nightly at 03:30, with `crontab -e` (use absolute paths):

```
30 3 * * * /path/to/repository/infra/home/backup.sh /path/to/backups >> $HOME/adventure-buddy/backup.log 2>&1
```

The newest 14 dumps are kept. Nothing alerts you if a backup fails, so check the folder now and
then. To restore, replacing **all** current data:

```sh
./infra/home/restore.sh /path/to/backups/adventure-buddy-<time>.dump --replace-all-data
```

## Updating

Back up, update the code, then run step 2 again. Rebuild monthly with
`./infra/home/compose.sh build --pull` to pick up base image fixes, and raise the pinned versions in
`Dockerfile` and `compose.yaml` from time to time.

## Everyday commands

| Command                                 | What it does                                                    |
| --------------------------------------- | --------------------------------------------------------------- |
| `./infra/home/compose.sh ps`            | Show status                                                     |
| `./infra/home/compose.sh logs -f api`   | Follow the API log                                              |
| `./infra/home/compose.sh down`          | Stop; data is kept. Adding `--volumes` **deletes the database** |
| `sudo tailscale serve --https=8443 off` | Remove only this app's HTTPS address                            |
