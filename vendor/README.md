# Temporary Oddmash UI package

`oddmash-ui-workspace-afc3e4d.tgz` is the published-package layout built with `pnpm build` and `pnpm pack` from [Oddmash UI source afc3e4d](https://github.com/Oddmash/oddmash-ui/tree/afc3e4d2b8b69adb07f58eb8dc0dd0ded5d77202). It includes the workspace appearance and the schedule calendar. It is an MIT-licensed upstream build, not a copy of a production app or database.

SHA-256 `3e8776e295d1349c3b7bd5f5eed99773775b78bdf28c92d14fb35feb4b1a7fb1`.

Using the package archive avoids running the Git dependency's prepare lifecycle in the consumer. The previous Git dependency failed at that step on the Windows runner. Once a registry release includes both changes, pin that version and remove this archive and README.
