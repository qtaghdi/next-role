# Temporary Oddmash UI package

`oddmash-ui-workspace-2722317.tgz` is the published-package layout built with `pnpm build` and `pnpm pack` from [Oddmash UI source 2722317](https://github.com/Oddmash/oddmash-ui/tree/272231780a30cc0b6f1c666e3b96ef35bfb70c3b). It includes the workspace appearance and the schedule calendar. It is an MIT-licensed upstream build, not a copy of a production app or database.

SHA-256 `7125452e1e2fe918f1b153e23cfaa9c46946dc6034c75335e11dcc4c4809d6f1`.

Using the package archive avoids running the Git dependency's prepare lifecycle in the consumer. The previous Git dependency failed at that step on the Windows runner. Once a registry release includes both changes, pin that version and remove this archive and README.
