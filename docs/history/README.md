# History rewrites

## 2026-12-24: TK5 passwords removed

The public default passwords for TK5's stock accounts had been committed in scripts, tests and
docs. On 2026-12-24 `git filter-repo --replace-text --replace-message` replaced each one in
every commit, as text with `<password>` and as EBCDIC hex with `<password in EBCDIC>`. Then
`main`, the tags `v0.1.0` through `v0.2.0` and `paste-modes` were force-pushed. **Every commit
SHA from before that date changed.**

[`2026-12-24-commit-map.txt`](2026-12-24-commit-map.txt) is filter-repo's map, one
`old new` pair per line, for translating an old SHA that is quoted in an issue, a log or a
document. A line whose old and new SHAs are equal is a commit the rewrite left unchanged.

Not covered by the rewrite: the npm package `@tn3270/gui@0.2.0` and the v0.2.0 installers,
which were built before it, and any clone made before it. Re-clone, or
`git fetch && git reset --hard origin/main`. Live tests take the password from the
`TN3270_PASSWORD` environment variable, which CI holds as a repository secret.
