# Temporary Oddmash UI package

`oddmash-ui-workspace-9eec8c4.tgz` is the published-package layout built with `pnpm build` and `pnpm pack` from [Oddmash UI source 9eec8c4](https://github.com/Oddmash/oddmash-ui/tree/9eec8c48321b05afc946a8ce6859184fcd300b3e). It includes the workspace appearance and the schedule calendar. It is an MIT-licensed upstream build, not a copy of a production app or database.

SHA-256 `f4c81717dda72aab94816f2021c4849ed466d7dff2579add15a077acadbd0b84`.

Using the package archive avoids running the Git dependency's prepare lifecycle in the consumer. The previous Git dependency failed at that step on the Windows runner. Once a registry release includes both changes, pin that version and remove this archive and README.
