# Temporary Oddmash UI package

`oddmash-ui-workspace-3bb2b48.tgz` is the published-package layout built with `pnpm build` and `pnpm pack` from [Oddmash UI source 3bb2b48](https://github.com/Oddmash/oddmash-ui/tree/3bb2b48453d186d9d41aff68902fb6d14bcdfc45). It includes the workspace appearance and the schedule calendar. It is an MIT-licensed upstream build, not a copy of a production app or database.

SHA-256 `05703989c523f5f8d62864d68d9154ef39a7f4190e2a13fef44ca30bf62f9e98`.

Using the package archive avoids running the Git dependency's prepare lifecycle in the consumer. The previous Git dependency failed at that step on the Windows runner. Once a registry release includes both changes, pin that version and remove this archive and README.
