# Reemoat

**Development happens on the `team` branch, not here.** `main` holds the released
version. Before changing anything:

```sh
git fetch https://github.com/rends-east/reemoat.git team
git switch -c <your-branch> FETCH_HEAD
```

Then read that branch's own `CLAUDE.md`: its code and rules differ from the ones here.
Open the pull request against `team`:

```sh
gh pr create --repo rends-east/reemoat --base team
```

Work on `main` only when a maintainer asks for it. The rules for `main` itself are in
[`CLAUDE.md`](CLAUDE.md).
