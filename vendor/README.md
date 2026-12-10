# Temporary Oddmash UI package

`oddmash-ui-workspace-8b60963.tgz` is the published-package layout built with `pnpm build` and `pnpm pack` from [Oddmash UI source 8b60963](https://github.com/Oddmash/oddmash-ui/tree/8b609632787113e9251f3bdc5034264b9928ff44). It includes the workspace appearance and the schedule calendar. It is an MIT-licensed upstream build, not a copy of a production app or database.

SHA-256 `3528ba476714ec360d1b080cfb08f9d868785acf2a55a079f118e3c01b02f381`.

Using the package archive avoids running the Git dependency's prepare lifecycle in the consumer. The previous Git dependency failed at that step on the Windows runner. Once a registry release includes both changes, pin that version and remove this archive and README.
