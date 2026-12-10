# Temporary Oddmash UI package

`oddmash-ui-workspace.tgz` is the published-package layout built with `pnpm build` and `pnpm pack` from [Oddmash UI source 81a9eef](https://github.com/Oddmash/oddmash-ui/tree/81a9eefa4829781c4312525a468627e1e4df2e38). It includes the workspace appearance and the schedule calendar. It is an MIT-licensed upstream build, not a copy of a production app or database.

SHA-256 `9d3f7e7c29ff8cb8f1a3c4e0fb59bb966a3853bcdc1833735350792039007b79`.

Using the package archive avoids running the Git dependency's prepare lifecycle in the consumer. The previous Git dependency failed at that step on the Windows runner. Once a registry release includes both changes, pin that version and remove this archive and README.
