# Temporary Oddmash UI package

`oddmash-ui-workspace-78174b9.tgz` is the published-package layout built with `pnpm build` and `pnpm pack` from [Oddmash UI source 78174b9](https://github.com/Oddmash/oddmash-ui/tree/78174b91a45e7ec3f040e0c9a02a0a4cbeb2e114). It includes the workspace appearance and the schedule calendar. It is an MIT-licensed upstream build, not a copy of a production app or database.

SHA-256 `79aa51bee00ac5a3bb27fea492960f9d9ea859fb311c6c6691411d5d9c45b1f6`.

Using the package archive avoids running the Git dependency's prepare lifecycle in the consumer. The previous Git dependency failed at that step on the Windows runner. Once a registry release includes both changes, pin that version and remove this archive and README.
