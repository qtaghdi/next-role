# Temporary Oddmash UI package

`oddmash-ui-workspace-684972a.tgz` is the published-package layout built with `pnpm build` and `pnpm pack` from [Oddmash UI source 684972a](https://github.com/Oddmash/oddmash-ui/tree/684972aa6e5a52efe9870d058d8f2a192ab863f1). It includes the workspace appearance and the schedule calendar. It is an MIT-licensed upstream build, not a copy of a production app or database.

SHA-256 `18c4025554c9ec17dbaff0676e14bc6e12ba6d42e23cd3dc47d92cdb159d6747`.

Using the package archive avoids running the Git dependency's prepare lifecycle in the consumer. The previous Git dependency failed at that step on the Windows runner. Once a registry release includes both changes, pin that version and remove this archive and README.
