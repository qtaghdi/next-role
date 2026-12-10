# Temporary Oddmash UI package

`oddmash-ui-workspace-0788acc.tgz` is the published-package layout built with `pnpm build` and `pnpm pack` from [Oddmash UI source 0788acc](https://github.com/Oddmash/oddmash-ui/tree/0788acc0dcb1cc9b670ebe741655912b6c011e17). It includes the workspace appearance and the schedule calendar. It is an MIT-licensed upstream build, not a copy of a production app or database.

SHA-256 `50af1a2178f889ab471b2759328d112f5c5fac3ee233d00ccba871d9e6902aff`.

Using the package archive avoids running the Git dependency's prepare lifecycle in the consumer. The previous Git dependency failed at that step on the Windows runner. Once a registry release includes both changes, pin that version and remove this archive and README.
